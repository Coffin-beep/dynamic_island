using System.Management;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Threading.Channels;
using Windows.Media.Control;

internal static class Program
{
    private static readonly JsonSerializerOptions JsonOptions = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };
    private static readonly Channel<string> Commands = Channel.CreateUnbounded<string>();
    private static ulong _lastIdle, _lastKernel, _lastUser;
    private static double? _cpu;
    private static double? _gpu;
    private static double? _ping;
    private static DateTime _lastPing = DateTime.MinValue;
    private static bool _gameMode;
    private static int _metricTick;

    private static async Task Main()
    {
        _ = Task.Run(ReadCommands);
        GlobalSystemMediaTransportControlsSessionManager? manager = null;
        try { manager = await GlobalSystemMediaTransportControlsSessionManager.RequestAsync(); }
        catch (Exception ex) { await Emit(new { type = "provider", mediaAvailable = false, message = ex.Message }); }
        await Emit(new { type = "provider", mediaAvailable = manager is not null, metricsAvailable = true });

        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(1));
        do
        {
            while (Commands.Reader.TryRead(out var command)) await HandleCommand(manager, command);
            await UpdateMedia(manager);
            if (_gameMode)
            {
                await UpdateMetrics(++_metricTick % 2 == 0);
                await Emit(new { type = "metrics", cpu = _cpu, gpu = _gpu, ram = GetRamUsage(), ping = _ping, fps = (double?)null, fpsAvailable = false, foregroundPid = GetForegroundPid() });
            }
            else
            {
                await Emit(new { type = "metrics", cpu = (double?)null, gpu = (double?)null, ram = (double?)null, ping = (double?)null, fps = (double?)null, fpsAvailable = false, foregroundPid = GetForegroundPid() });
            }
        } while (await timer.WaitForNextTickAsync());
    }

    private static async Task ReadCommands()
    {
        while (await Console.In.ReadLineAsync() is { } line)
            await Commands.Writer.WriteAsync(line);
    }

    private static async Task HandleCommand(GlobalSystemMediaTransportControlsSessionManager? manager, string line)
    {
        try
        {
            using var json = JsonDocument.Parse(line);
            var action = json.RootElement.GetProperty("action").GetString();
            if (action == "setGameMode")
            {
                _gameMode = json.RootElement.GetProperty("enabled").GetBoolean();
                return;
            }
            var session = manager?.GetCurrentSession();
            if (session is null) return;
            switch (action)
            {
                case "playPause": await session.TryTogglePlayPauseAsync(); break;
                case "next": await session.TrySkipNextAsync(); break;
                case "previous": await session.TrySkipPreviousAsync(); break;
            }
        }
        catch { /* A missing or suspended media session is a normal fallback case. */ }
    }

    private static async Task UpdateMedia(GlobalSystemMediaTransportControlsSessionManager? manager)
    {
        var session = manager?.GetCurrentSession();
        if (session is null)
        {
            await Emit(new { type = "media", available = false });
            return;
        }
        try
        {
            var properties = await session.TryGetMediaPropertiesAsync();
            var playback = session.GetPlaybackInfo();
            var timeline = session.GetTimelineProperties();
            var duration = timeline.EndTime.TotalSeconds;
            await Emit(new
            {
                type = "media", available = true,
                title = properties.Title, artist = properties.Artist, album = properties.AlbumTitle,
                isPlaying = playback.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing,
                position = Math.Max(0, timeline.Position.TotalSeconds), duration = Math.Max(0, duration)
            });
        }
        catch { await Emit(new { type = "media", available = false }); }
    }

    private static async Task UpdateMetrics(bool pollGpu)
    {
        try
        {
            if (GetSystemTimes(out var idle, out var kernel, out var user))
            {
                var i = ToUInt64(idle); var k = ToUInt64(kernel); var u = ToUInt64(user);
                if (_lastKernel != 0)
                {
                    var total = (k - _lastKernel) + (u - _lastUser);
                    var idleDelta = i - _lastIdle;
                    if (total > 0) _cpu = Math.Clamp(100.0 * (total - idleDelta) / total, 0, 100);
                }
                _lastIdle = i; _lastKernel = k; _lastUser = u;
            }
        }
        catch { _cpu = null; }

        if (pollGpu)
        {
            try
            {
                using var searcher = new ManagementObjectSearcher("SELECT UtilizationPercentage FROM Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine");
                using var rows = searcher.Get();
                var sum = 0d;
                var found = false;
                foreach (ManagementObject row in rows)
                {
                    if (double.TryParse(row["UtilizationPercentage"]?.ToString(), out var value)) { sum += value; found = true; }
                    row.Dispose();
                }
                _gpu = found ? Math.Clamp(sum, 0, 100) : null;
            }
            catch { _gpu = null; }
        }

        if ((DateTime.UtcNow - _lastPing).TotalSeconds >= 10)
        {
            _lastPing = DateTime.UtcNow;
            try
            {
                using var ping = new Ping();
                var result = await ping.SendPingAsync("1.1.1.1", 700);
                _ping = result.Status == IPStatus.Success ? result.RoundtripTime : null;
            }
            catch { _ping = null; }
        }
    }

    private static int GetForegroundPid()
    {
        var handle = GetForegroundWindow();
        return handle == IntPtr.Zero ? 0 : GetWindowThreadProcessId(handle, out var processId) == 0 ? 0 : unchecked((int)processId);
    }

    private static double? GetRamUsage()
    {
        var status = new MemoryStatus { Length = (uint)Marshal.SizeOf<MemoryStatus>() };
        return GlobalMemoryStatusEx(ref status) && status.TotalPhysical > 0
            ? Math.Round((double)(status.TotalPhysical - status.AvailablePhysical) / status.TotalPhysical * 100, 1)
            : null;
    }

    private static ulong ToUInt64(System.Runtime.InteropServices.ComTypes.FILETIME value) =>
        ((ulong)(uint)value.dwHighDateTime << 32) | (uint)value.dwLowDateTime;

    private static async Task Emit(object value)
    {
        await Console.Out.WriteLineAsync(JsonSerializer.Serialize(value, JsonOptions));
        await Console.Out.FlushAsync();
    }

    [StructLayout(LayoutKind.Sequential)] private struct MemoryStatus
    {
        public uint Length, MemoryLoad;
        public ulong TotalPhysical, AvailablePhysical, TotalPageFile, AvailablePageFile, TotalVirtual, AvailableVirtual, AvailableExtendedVirtual;
    }
    [DllImport("kernel32.dll", SetLastError = true)] private static extern bool GlobalMemoryStatusEx(ref MemoryStatus buffer);
    [DllImport("kernel32.dll", SetLastError = true)] private static extern bool GetSystemTimes(out System.Runtime.InteropServices.ComTypes.FILETIME idleTime, out System.Runtime.InteropServices.ComTypes.FILETIME kernelTime, out System.Runtime.InteropServices.ComTypes.FILETIME userTime);
    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll", SetLastError = true)] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);
}
