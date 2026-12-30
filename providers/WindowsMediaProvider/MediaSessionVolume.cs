using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

internal static class MediaSessionVolume
{
    private const int ClsctxAll = 23;
    private const int AudioSessionStateExpired = 2;
    private const int ErrorInsufficientBuffer = 122;
    private const uint TokenQuery = 0x0008;

    public static double? GetPercent(string? sourceAppUserModelId, out string diagnostics)
    {
        var observedSessions = new List<string>();
        var value = WithMatchingSessions<double?>(sourceAppUserModelId, sessions =>
        {
            foreach (var session in sessions)
            {
                Marshal.ThrowExceptionForHR(session.Volume.GetMasterVolume(out var current));
                return Math.Clamp(current * 100d, 0, 100);
            }
            return null;
        }, observedSessions);
        diagnostics = $"source={sourceAppUserModelId ?? "(empty)"}; sessions={FormatObservedSessions(observedSessions)}";
        return value;
    }

    public static double SetPercent(string? sourceAppUserModelId, double percent) => WithMatchingSessions<double>(sourceAppUserModelId, sessions =>
    {
        if (sessions.Count == 0) throw new InvalidOperationException("The current media app has no matching Windows audio session.");
        var value = (float)(Math.Clamp(percent, 0, 100) / 100d);
        var eventContext = Guid.Empty;
        double? actual = null;
        foreach (var session in sessions)
        {
            Marshal.ThrowExceptionForHR(session.Volume.SetMasterVolume(value, ref eventContext));
            if (actual is null)
            {
                Marshal.ThrowExceptionForHR(session.Volume.GetMasterVolume(out var current));
                actual = Math.Clamp(current * 100d, 0, 100);
            }
        }
        return actual ?? throw new InvalidOperationException("Could not set the current media app volume.");
    });

    private static T WithMatchingSessions<T>(string? sourceAppUserModelId, Func<List<MatchedSession>, T> action, List<string>? observedSessions = null)
    {
        var matches = new List<MatchedSession>();
        IMMDeviceEnumerator? deviceEnumerator = null;
        var visitedEndpoints = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        try
        {
            if (!string.IsNullOrWhiteSpace(sourceAppUserModelId))
            {
                deviceEnumerator = (IMMDeviceEnumerator)new MMDeviceEnumerator();
                // Windows can resolve an app's default route against different endpoint roles.
                // Search each distinct default render endpoint, not only eMultimedia.
                for (var role = 0; role <= 2; role++)
                {
                    IMMDevice? device = null;
                    IAudioSessionManager2? manager = null;
                    IAudioSessionEnumerator? sessionEnumerator = null;
                    try
                    {
                        Marshal.ThrowExceptionForHR(deviceEnumerator.GetDefaultAudioEndpoint(0, role, out device));
                        Marshal.ThrowExceptionForHR(device.GetId(out var endpointIdPointer));
                        string endpointId;
                        try { endpointId = Marshal.PtrToStringUni(endpointIdPointer) ?? $"role:{role}"; }
                        finally { Marshal.FreeCoTaskMem(endpointIdPointer); }
                        if (!visitedEndpoints.Add(endpointId)) continue;

                        var interfaceId = typeof(IAudioSessionManager2).GUID;
                        Marshal.ThrowExceptionForHR(device.Activate(ref interfaceId, ClsctxAll, IntPtr.Zero, out var managerObject));
                        manager = (IAudioSessionManager2)managerObject;
                        Marshal.ThrowExceptionForHR(manager.GetSessionEnumerator(out sessionEnumerator));
                        Marshal.ThrowExceptionForHR(sessionEnumerator.GetCount(out var count));

                        for (var index = 0; index < count; index++)
                        {
                            IAudioSessionControl? control = null;
                            try
                            {
                                Marshal.ThrowExceptionForHR(sessionEnumerator.GetSession(index, out control));
                                var control2 = (IAudioSessionControl2)control;
                                Marshal.ThrowExceptionForHR(control2.GetState(out var state));
                                Marshal.ThrowExceptionForHR(control2.GetProcessId(out var processId));
                                var isMatch = MatchesSource(sourceAppUserModelId, processId);
                                if (observedSessions is { Count: < 12 })
                                    observedSessions.Add($"{GetProcessName(processId)}#{processId}:{(state == AudioSessionStateExpired ? "expired" : state == 0 ? "active" : "inactive")}{(isMatch ? "*" : string.Empty)}");
                                if (state == AudioSessionStateExpired || !isMatch) continue;
                                matches.Add(new MatchedSession(control!, (ISimpleAudioVolume)control!, state));
                                control = null; // The matched control is released after the operation.
                            }
                            catch
                            {
                                // One inaccessible/expired audio session must not hide other app sessions.
                            }
                            finally
                            {
                                Release(control);
                            }
                        }
                    }
                    catch
                    {
                        // A missing default role or unavailable endpoint must not hide sessions on another endpoint.
                    }
                    finally
                    {
                        Release(sessionEnumerator);
                        Release(manager);
                        Release(device);
                    }
                }
            }

            // Prefer an active stream; when paused, retain its inactive-but-not-expired volume.
            matches.Sort((left, right) => left.State.CompareTo(right.State));
            return action(matches);
        }
        finally
        {
            foreach (var session in matches) Release(session.Control);
            Release(deviceEnumerator);
        }
    }

    private static bool MatchesSource(string sourceAppUserModelId, uint processId)
    {
        if (processId == 0) return false;
        try
        {
            using var process = Process.GetProcessById((int)processId);
            if (process.HasExited) return false;

            var source = Normalize(sourceAppUserModelId);
            if (source.Length == 0) return false;
            var processName = Normalize(process.ProcessName);
            if (source == processName || source.EndsWith(processName, StringComparison.Ordinal)) return true;

            try
            {
                var executableName = Normalize(Path.GetFileNameWithoutExtension(process.MainModule?.FileName));
                if (source == executableName || source.EndsWith(executableName, StringComparison.Ordinal)) return true;
            }
            catch { /* Some processes do not expose their executable path. */ }

            var appUserModelId = GetApplicationUserModelId(process);
            if (!string.IsNullOrWhiteSpace(appUserModelId))
            {
                var normalizedAppId = Normalize(appUserModelId);
                if (normalizedAppId == source) return true;
            }

            // Some Windows builds expose a package AUMID while the corresponding audio
            // session belongs to the conventional browser process name.
            return (source.Contains("spotify", StringComparison.Ordinal) && processName.StartsWith("spotify", StringComparison.Ordinal))
                || (source.Contains("microsoftedge", StringComparison.Ordinal) && processName == "msedge")
                || (source.Contains("googlechrome", StringComparison.Ordinal) && processName == "chrome")
                || (source.Contains("mozilla", StringComparison.Ordinal) && processName == "firefox");
        }
        catch { return false; }
    }

    private static string? GetApplicationUserModelId(Process process)
    {
        IntPtr token = IntPtr.Zero;
        try
        {
            if (!OpenProcessToken(process.Handle, TokenQuery, out token)) return null;
            uint length = 0;
            var result = GetApplicationUserModelId(token, ref length, null);
            if (result != ErrorInsufficientBuffer || length == 0) return null;
            var value = new StringBuilder((int)length);
            result = GetApplicationUserModelId(token, ref length, value);
            return result == 0 ? value.ToString() : null;
        }
        catch { return null; }
        finally { if (token != IntPtr.Zero) CloseHandle(token); }
    }

    private static string GetProcessName(uint processId)
    {
        if (processId == 0) return "system";
        try
        {
            using var process = Process.GetProcessById((int)processId);
            return process.ProcessName;
        }
        catch { return "unknown"; }
    }

    private static string FormatObservedSessions(List<string> sessions)
    {
        if (sessions.Count == 0) return "none found";
        var suffix = sessions.Count == 12 ? ", …" : string.Empty;
        return string.Join(", ", sessions) + suffix;
    }

    private static string Normalize(string? value) => string.IsNullOrWhiteSpace(value)
        ? string.Empty
        : new string(value.Where(char.IsLetterOrDigit).Select(char.ToLowerInvariant).ToArray());

    private static void Release(object? value)
    {
        if (value is not null && Marshal.IsComObject(value)) Marshal.ReleaseComObject(value);
    }

    private sealed record MatchedSession(IAudioSessionControl Control, ISimpleAudioVolume Volume, int State);

    [DllImport("advapi32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool OpenProcessToken(IntPtr processHandle, uint desiredAccess, out IntPtr tokenHandle);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
    private static extern int GetApplicationUserModelId(IntPtr token, ref uint applicationUserModelIdLength, StringBuilder? applicationUserModelId);

    [DllImport("kernel32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool CloseHandle(IntPtr handle);

    [ComImport]
    [Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    private class MMDeviceEnumerator { }

    [ComImport]
    [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDeviceEnumerator
    {
        [PreserveSig] int EnumAudioEndpoints(int dataFlow, int stateMask, IntPtr devices);
        [PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint);
        [PreserveSig] int GetDevice([MarshalAs(UnmanagedType.LPWStr)] string id, out IMMDevice device);
        [PreserveSig] int RegisterEndpointNotificationCallback(IntPtr notify);
        [PreserveSig] int UnregisterEndpointNotificationCallback(IntPtr notify);
    }

    [ComImport]
    [Guid("D666063F-1587-4E43-81F1-B948E807363F")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDevice
    {
        [PreserveSig] int Activate(ref Guid interfaceId, int classContext, IntPtr activationParameters, [MarshalAs(UnmanagedType.IUnknown)] out object result);
        [PreserveSig] int OpenPropertyStore(int accessMode, out IntPtr properties);
        [PreserveSig] int GetId(out IntPtr id);
        [PreserveSig] int GetState(out int state);
    }

    [ComImport]
    [Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioSessionManager2
    {
        [PreserveSig] int GetAudioSessionControl(ref Guid sessionGuid, uint streamFlags, out IAudioSessionControl sessionControl);
        [PreserveSig] int GetSimpleAudioVolume(ref Guid sessionGuid, uint streamFlags, out ISimpleAudioVolume audioVolume);
        [PreserveSig] int GetSessionEnumerator(out IAudioSessionEnumerator sessionEnumerator);
        [PreserveSig] int RegisterSessionNotification(IntPtr notification);
        [PreserveSig] int UnregisterSessionNotification(IntPtr notification);
        [PreserveSig] int RegisterDuckNotification([MarshalAs(UnmanagedType.LPWStr)] string sessionId, IntPtr notification);
        [PreserveSig] int UnregisterDuckNotification(IntPtr notification);
    }

    [ComImport]
    [Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioSessionEnumerator
    {
        [PreserveSig] int GetCount(out int count);
        [PreserveSig] int GetSession(int index, out IAudioSessionControl sessionControl);
    }

    [ComImport]
    [Guid("F4B1A599-7266-4319-A8CA-E70ACB11E8CD")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioSessionControl
    {
        [PreserveSig] int GetState(out int state);
        [PreserveSig] int GetDisplayName(out IntPtr displayName);
        [PreserveSig] int SetDisplayName([MarshalAs(UnmanagedType.LPWStr)] string displayName, ref Guid eventContext);
        [PreserveSig] int GetIconPath(out IntPtr iconPath);
        [PreserveSig] int SetIconPath([MarshalAs(UnmanagedType.LPWStr)] string iconPath, ref Guid eventContext);
        [PreserveSig] int GetGroupingParam(out Guid groupingId);
        [PreserveSig] int SetGroupingParam(ref Guid groupingId, ref Guid eventContext);
        [PreserveSig] int RegisterAudioSessionNotification(IntPtr notification);
        [PreserveSig] int UnregisterAudioSessionNotification(IntPtr notification);
    }

    [ComImport]
    [Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioSessionControl2
    {
        [PreserveSig] int GetState(out int state);
        [PreserveSig] int GetDisplayName(out IntPtr displayName);
        [PreserveSig] int SetDisplayName([MarshalAs(UnmanagedType.LPWStr)] string displayName, ref Guid eventContext);
        [PreserveSig] int GetIconPath(out IntPtr iconPath);
        [PreserveSig] int SetIconPath([MarshalAs(UnmanagedType.LPWStr)] string iconPath, ref Guid eventContext);
        [PreserveSig] int GetGroupingParam(out Guid groupingId);
        [PreserveSig] int SetGroupingParam(ref Guid groupingId, ref Guid eventContext);
        [PreserveSig] int RegisterAudioSessionNotification(IntPtr notification);
        [PreserveSig] int UnregisterAudioSessionNotification(IntPtr notification);
        [PreserveSig] int GetSessionIdentifier(out IntPtr identifier);
        [PreserveSig] int GetSessionInstanceIdentifier(out IntPtr identifier);
        [PreserveSig] int GetProcessId(out uint processId);
        [PreserveSig] int IsSystemSoundsSession();
        [PreserveSig] int SetDuckingPreference([MarshalAs(UnmanagedType.Bool)] bool optOut);
    }

    [ComImport]
    [Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface ISimpleAudioVolume
    {
        [PreserveSig] int SetMasterVolume(float level, ref Guid eventContext);
        [PreserveSig] int GetMasterVolume(out float level);
        [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid eventContext);
        [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
    }
}
