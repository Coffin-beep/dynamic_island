using System.Diagnostics;
using System.Management;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Threading.Channels;
using Windows.Media.Control;
using Windows.Storage.Streams;

internal static class Program
{
    private static readonly JsonSerializerOptions JsonOptions = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };
    private static readonly Channel<string> Commands = Channel.CreateUnbounded<string>();
    private static readonly SemaphoreSlim MediaUpdateLock = new(1, 1);
    private static readonly SemaphoreSlim VolumeLock = new(1, 1);
    private static readonly SemaphoreSlim OutputLock = new(1, 1);
    private static readonly string[] BrowserMediaTokens = { "arc", "brave", "browser", "chrome", "chromium", "firefox", "librewolf", "msedge", "microsoftedge", "opera", "vivaldi", "waterfox", "yandex", "vkontakte", "vk" };
    private static readonly string[] MusicServiceTokens = { "music.yandex", "yandex.music", "yandex music", "yandexmusic", "яндекс музыка", "vk.com/music", "vk.com/audio", "music.vk", "vk.music", "vk_music", "vkmusic", "vk music", "vkontakte music", "вк музыка", "вконтакте музыка" };
    private static readonly string[] VideoPlatformTokens = { "youtube", "youtu.be", "netflix", "disney+", "disneyplus", "prime video", "amazon video", "hulu", "hbo", "max.com", "paramount+", "peacock", "crunchyroll", "vimeo", "dailymotion", "tubi", "plex", "twitch", "apple tv", "ivi", "okko", "kinopoisk", "rutube", "wink", "vk video", "vkvideo", "video.vk.com", "vk.com/video", "вк видео", "вконтакте видео" };
    private static readonly string[] VideoTitleTokens = { "official video", "music video", "video clip", "trailer", "full movie", "full film", "episode", "season ", "s01e", "s02e", "фильм", "трейлер", "эпизод", "серия", "сезон", "видеоклип", "смотреть онлайн", "полная версия" };
    private static ulong _lastIdle, _lastKernel, _lastUser;
    private static double? _cpu;
    private static double? _gpu;
    private static double? _ping;
    private static DateTime _lastPing = DateTime.MinValue;
    private static volatile bool _gameMode;
    private static int _metricTick;
    private static int _volumeTick;
    private static double? _lastVolume;
    private static int _foregroundPid = -1;
    private static bool _hasMediaState;
    private static string _lastMediaKey = string.Empty;
    private static bool _lastPlaying;
    private static string? _lastArtwork;
    private static GlobalSystemMediaTransportControlsSession? _selectedMediaSession;
    private const byte VkMediaNextTrack = 0xB0;
    private const byte VkMediaPreviousTrack = 0xB1;
    private const uint KeyEventKeyUp = 0x0002;

    private static async Task Main()
    {
        GlobalSystemMediaTransportControlsSessionManager? manager = null;
        try { manager = await GlobalSystemMediaTransportControlsSessionManager.RequestAsync(); }
        catch (Exception ex) { await Emit(new { type = "provider", mediaAvailable = false, message = ex.Message }); }
        await Emit(new { type = "provider", mediaAvailable = manager is not null, metricsAvailable = true });
        try
        {
            _lastVolume = AudioEndpointVolume.GetPercent();
            await Emit(new { type = "volume", value = _lastVolume, available = true });
        }
        catch { await Emit(new { type = "volume", available = false }); }

        _ = Task.Run(ReadCommands);
        _ = Task.Run(() => ProcessCommands(manager));
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(1));
        do
        {
            await UpdateMedia(manager);
            await UpdateForegroundApp();
            if (_gameMode)
            {
                await UpdateMetrics(++_metricTick % 2 == 0);
                await Emit(new { type = "metrics", cpu = _cpu, gpu = _gpu, ram = GetRamUsage(), ping = _ping, fps = (double?)null, fpsAvailable = false, foregroundPid = _foregroundPid });
            }
            if (++_volumeTick % 3 == 0) await UpdateVolume();
        } while (await timer.WaitForNextTickAsync());
    }

    private static async Task ProcessCommands(GlobalSystemMediaTransportControlsSessionManager? manager)
    {
        await foreach (var command in Commands.Reader.ReadAllAsync()) await HandleCommand(manager, command);
    }

    private static async Task UpdateVolume()
    {
        await VolumeLock.WaitAsync();
        try
        {
            var value = AudioEndpointVolume.GetPercent();
            if (_lastVolume is null || Math.Abs(value - _lastVolume.Value) >= 1)
            {
                _lastVolume = value;
                await Emit(new { type = "volume", value, available = true });
            }
        }
        catch { /* Audio devices can change while the app is running. */ }
        finally { VolumeLock.Release(); }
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
            var root = json.RootElement;
            var action = root.GetProperty("action").GetString();
            if (action == "setGameMode")
            {
                _gameMode = root.GetProperty("enabled").GetBoolean();
                return;
            }
            if (action == "setVolume")
            {
                await VolumeLock.WaitAsync();
                try
                {
                    _lastVolume = AudioEndpointVolume.SetPercent(root.GetProperty("value").GetDouble());
                    await Emit(new { type = "volume", value = _lastVolume, available = true });
                }
                catch (Exception ex)
                {
                    await Emit(new { type = "volume", value = _lastVolume, available = false, message = ex.Message });
                }
                finally { VolumeLock.Release(); }
                return;
            }
            var session = _selectedMediaSession ?? await GetPreferredMediaSessionAsync(manager);
            if (session is null) return;
            switch (action)
            {
                case "playPause": await session.TryTogglePlayPauseAsync(); break;
                case "next": await SkipBrowserTrackAsync(session, next: true); break;
                case "previous": await SkipBrowserTrackAsync(session, next: false); break;
                case "seek":
                {
                    var requestedPosition = root.GetProperty("position").GetDouble();
                    var playback = session.GetPlaybackInfo();
                    if (!double.IsFinite(requestedPosition) || requestedPosition < 0 || !playback.Controls.IsPlaybackPositionEnabled) return;
                    var timeline = session.GetTimelineProperties();
                    var timelineStart = timeline.StartTime.TotalSeconds;
                    var timelineEnd = timeline.EndTime.TotalSeconds;
                    var minPosition = Math.Max(timelineStart, timeline.MinSeekTime.TotalSeconds);
                    var maxPosition = timeline.MaxSeekTime.TotalSeconds;
                    if (!double.IsFinite(maxPosition) || maxPosition <= minPosition) maxPosition = timelineEnd;
                    if (!double.IsFinite(maxPosition) || maxPosition <= minPosition || !double.IsFinite(timelineStart)) return;
                    var targetPosition = Math.Clamp(timelineStart + requestedPosition, minPosition, maxPosition);
                    if (await session.TryChangePlaybackPositionAsync(TimeSpan.FromSeconds(targetPosition).Ticks))
                    {
                        await UpdateMedia(manager);
                        var updatedTimeline = session.GetTimelineProperties();
                        var updatedPlayback = session.GetPlaybackInfo();
                        var updatedStart = updatedTimeline.StartTime.TotalSeconds;
                        var updatedEnd = updatedTimeline.EndTime.TotalSeconds;
                        await Emit(new
                        {
                            type = "media-timeline",
                            position = Math.Clamp(updatedTimeline.Position.TotalSeconds - updatedStart, 0, Math.Max(0, updatedEnd - updatedStart)),
                            duration = Math.Max(0, updatedEnd - updatedStart),
                            isPlaying = updatedPlayback.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing,
                            canSeek = updatedPlayback.Controls.IsPlaybackPositionEnabled, seekCompleted = true
                        });
                    }
                    return;
                }
            }
            await UpdateMedia(manager);
        }
        catch { /* A missing or suspended media session is a normal fallback case. */ }
    }

    private static async Task SkipBrowserTrackAsync(GlobalSystemMediaTransportControlsSession session, bool next)
    {
        var skipped = next ? await session.TrySkipNextAsync() : await session.TrySkipPreviousAsync();
        if (skipped || !IsBrowserMediaSource(session.SourceAppUserModelId)) return;

        // Some browser sessions do not implement the GSMTC skip callback even though the
        // active page listens for the standard Windows media key. Use it only as a fallback.
        var key = next ? VkMediaNextTrack : VkMediaPreviousTrack;
        keybd_event(key, 0, 0, UIntPtr.Zero);
        keybd_event(key, 0, KeyEventKeyUp, UIntPtr.Zero);
    }

    private static async Task UpdateMedia(GlobalSystemMediaTransportControlsSessionManager? manager)
    {
        await MediaUpdateLock.WaitAsync();
        try { await UpdateMediaCore(manager); }
        finally { MediaUpdateLock.Release(); }
    }

    private static async Task UpdateMediaCore(GlobalSystemMediaTransportControlsSessionManager? manager)
    {
        var session = await GetPreferredMediaSessionAsync(manager);
        _selectedMediaSession = session;
        if (session is null)
        {
            if (_hasMediaState) await Emit(new { type = "media", available = false });
            _hasMediaState = false;
            _lastMediaKey = string.Empty;
            _lastArtwork = null;
            return;
        }
        try
        {
            var properties = await session.TryGetMediaPropertiesAsync();
            var playback = session.GetPlaybackInfo();
            var timeline = session.GetTimelineProperties();
            var timelineStart = timeline.StartTime.TotalSeconds;
            var timelineEnd = timeline.EndTime.TotalSeconds;
            var duration = Math.Max(0, timelineEnd - timelineStart);
            var position = Math.Clamp(timeline.Position.TotalSeconds - timelineStart, 0, duration);
            var isPlaying = playback.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing;
            var key = string.Join("\u001f", session.SourceAppUserModelId, properties.Title, properties.Artist, properties.AlbumTitle);
            var trackChanged = !_hasMediaState || key != _lastMediaKey;
            var metadataChanged = trackChanged || isPlaying != _lastPlaying;

            if (metadataChanged)
            {
                _lastMediaKey = key;
                _lastPlaying = isPlaying;
                _hasMediaState = true;
                if (trackChanged) _lastArtwork = null;
                await Emit(new
                {
                    type = "media", available = true, sourceAppUserModelId = session.SourceAppUserModelId,
                    title = properties.Title, artist = properties.Artist, album = properties.AlbumTitle,
                    artwork = _lastArtwork, isPlaying, position, duration, canSeek = playback.Controls.IsPlaybackPositionEnabled
                });
                if (trackChanged)
                {
                    try
                    {
                        var artwork = await ReadThumbnailAsync(properties.Thumbnail);
                        if (_lastMediaKey == key && artwork is not null)
                        {
                            _lastArtwork = artwork;
                            await Emit(new
                            {
                                type = "media", available = true, sourceAppUserModelId = session.SourceAppUserModelId,
                                title = properties.Title, artist = properties.Artist, album = properties.AlbumTitle,
                                artwork, isPlaying, position, duration, canSeek = playback.Controls.IsPlaybackPositionEnabled
                            });
                        }
                    }
                    catch { _lastArtwork = null; }
                }
            }
            else
            {
                await Emit(new { type = "media-timeline", position, duration, isPlaying, canSeek = playback.Controls.IsPlaybackPositionEnabled });
            }
        }
        catch
        {
            _selectedMediaSession = null;
            if (_hasMediaState) await Emit(new { type = "media", available = false });
            _hasMediaState = false;
            _lastMediaKey = string.Empty;
            _lastArtwork = null;
        }
    }

    private static async Task<GlobalSystemMediaTransportControlsSession?> GetPreferredMediaSessionAsync(GlobalSystemMediaTransportControlsSessionManager? manager)
    {
        if (manager is null) return null;
        GlobalSystemMediaTransportControlsSession? current = null;
        List<GlobalSystemMediaTransportControlsSession> sessions = new();
        try
        {
            current = manager.GetCurrentSession();
            sessions = manager.GetSessions().ToList();
        }
        catch { /* Session manager can disappear during shutdown. */ }
        if (current is not null && !sessions.Contains(current)) sessions.Insert(0, current);
        if (current is not null) sessions = sessions.OrderByDescending(session => ReferenceEquals(session, current)).ToList();

        // Windows marks the media session currently controlling system playback as current.
        // Prefer it before unrelated stale sessions so browser music is not hidden by another player.
        if (current is not null && IsSessionPlaying(current))
        {
            if (IsBrowserMediaSource(current.SourceAppUserModelId))
            {
                if (await IsBrowserMusicSessionAsync(current)) return current;
            }
            else if (!await IsVideoLikeSessionAsync(current)) return current;
        }

        foreach (var session in sessions)
        {
            if (IsBrowserMediaSource(session.SourceAppUserModelId) || !IsSessionPlaying(session)) continue;
            if (!await IsVideoLikeSessionAsync(session)) return session;
        }
        foreach (var session in sessions)
        {
            if (!IsBrowserMediaSource(session.SourceAppUserModelId) || !IsSessionPlaying(session)) continue;
            if (await IsBrowserMusicSessionAsync(session)) return session;
        }
        foreach (var session in sessions)
        {
            if (IsBrowserMediaSource(session.SourceAppUserModelId)) continue;
            if (!await IsVideoLikeSessionAsync(session)) return session;
        }
        foreach (var session in sessions)
        {
            if (IsBrowserMediaSource(session.SourceAppUserModelId) && await IsBrowserMusicSessionAsync(session)) return session;
        }
        return null;
    }

    private static bool IsSessionPlaying(GlobalSystemMediaTransportControlsSession session)
    {
        try { return session.GetPlaybackInfo().PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing; }
        catch { return false; }
    }

    private static async Task<bool> IsVideoLikeSessionAsync(GlobalSystemMediaTransportControlsSession session)
    {
        try
        {
            var properties = await session.TryGetMediaPropertiesAsync();
            var duration = Math.Max(0, session.GetTimelineProperties().EndTime.TotalSeconds);
            return IsVideoLikeMetadata(session.SourceAppUserModelId, properties.Title, properties.Artist, properties.AlbumTitle, duration);
        }
        catch { return false; }
    }

    private static async Task<bool> IsBrowserMusicSessionAsync(GlobalSystemMediaTransportControlsSession session)
    {
        try
        {
            var properties = await session.TryGetMediaPropertiesAsync();
            var duration = Math.Max(0, session.GetTimelineProperties().EndTime.TotalSeconds);
            var source = session.SourceAppUserModelId;
            if (IsVideoLikeMetadata(source, properties.Title, properties.Artist, properties.AlbumTitle, duration)) return false;

            // Some web players publish only artist/album at startup, or omit duration entirely.
            var hasMetadata = !string.IsNullOrWhiteSpace(properties.Title)
                || !string.IsNullOrWhiteSpace(properties.Artist)
                || !string.IsNullOrWhiteSpace(properties.AlbumTitle);
            if (!hasMetadata) return false;

            var searchable = string.Join(" ", source, properties.Title, properties.Artist, properties.AlbumTitle);
            if (MusicServiceTokens.Any(token => searchable.Contains(token, StringComparison.OrdinalIgnoreCase))) return true;
            return (duration <= 0 || duration >= 15) && duration <= 45 * 60;
        }
        catch { return false; }
    }

    private static bool IsVideoLikeMetadata(string? source, string? title, string? artist, string? album, double durationSeconds)
    {
        var searchable = string.Join(" ", source, title, artist, album);
        // Prefer an explicit music-service identity over generic duration/title video heuristics.
        if (MusicServiceTokens.Any(token => searchable.Contains(token, StringComparison.OrdinalIgnoreCase))) return false;
        if (durationSeconds > 45 * 60) return true;
        return VideoPlatformTokens.Any(token => searchable.Contains(token, StringComparison.OrdinalIgnoreCase))
            || VideoTitleTokens.Any(token => searchable.Contains(token, StringComparison.OrdinalIgnoreCase));
    }

    private static bool IsBrowserMediaSource(string? sourceAppUserModelId)
    {
        if (string.IsNullOrWhiteSpace(sourceAppUserModelId)) return false;
        return BrowserMediaTokens.Any(token => sourceAppUserModelId.Contains(token, StringComparison.OrdinalIgnoreCase));
    }

    private static async Task<string?> ReadThumbnailAsync(IRandomAccessStreamReference? thumbnail)
    {
        if (thumbnail is null) return null;
        using var stream = await thumbnail.OpenReadAsync();
        if (stream.Size == 0 || stream.Size > 1024 * 1024) return null;
        using var reader = new DataReader(stream.GetInputStreamAt(0));
        await reader.LoadAsync((uint)stream.Size);
        var bytes = new byte[(int)stream.Size];
        reader.ReadBytes(bytes);
        return $"data:{stream.ContentType};base64,{Convert.ToBase64String(bytes)}";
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

    private static async Task UpdateForegroundApp()
    {
        var pid = GetForegroundPid();
        if (pid == _foregroundPid) return;
        _foregroundPid = pid;
        string? name = null;
        try { using var process = Process.GetProcessById(pid); name = process.ProcessName; }
        catch { /* The foreground window may close while its process is being queried. */ }
        await Emit(new { type = "foreground-app", pid, name });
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
        await OutputLock.WaitAsync();
        try
        {
            await Console.Out.WriteLineAsync(JsonSerializer.Serialize(value, JsonOptions));
            await Console.Out.FlushAsync();
        }
        finally { OutputLock.Release(); }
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
    [DllImport("user32.dll", SetLastError = true)] private static extern void keybd_event(byte virtualKey, byte scanCode, uint flags, UIntPtr extraInfo);
}
