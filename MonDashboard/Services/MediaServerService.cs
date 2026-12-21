using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using MonDashboard.Models;
using Renci.SshNet;

namespace MonDashboard.Services;

public interface IMediaServerService : IDisposable
{
    event EventHandler<MediaServerSnapshot>? SnapshotUpdated;

    bool IsMonitoringEnabled { get; }

    MediaServerConfig CurrentConfig { get; }

    MediaServerSnapshot LatestSnapshot { get; }

    void Start();

    void Stop();

    Task<MediaServerSnapshot> RefreshNowAsync(CancellationToken cancellationToken = default);

    Task<MediaConnectionTestResult> TestConnectionAsync(MediaServerConfig config, CancellationToken cancellationToken = default);

    Task<bool> WakeServerAsync(CancellationToken cancellationToken = default);

    Task<bool> RestartVideoServiceAsync(CancellationToken cancellationToken = default);

    Task<bool> ShutdownServerAsync(CancellationToken cancellationToken = default);

    Task<bool> RestartServerAsync(CancellationToken cancellationToken = default);
}

public sealed class MediaServerService : IMediaServerService
{
    private readonly IAlertService _alertService;
    private readonly ISettingsService _settingsService;
    private readonly HttpClient _httpClient;
    private readonly object _timerLock = new();
    private readonly SemaphoreSlim _pollLock = new(1, 1);
    private readonly HashSet<string> _alertedHighUsageDisks = new(StringComparer.OrdinalIgnoreCase);
    private readonly HashSet<string> _alertedUnhealthySmartDisks = new(StringComparer.OrdinalIgnoreCase);

    private volatile int _pollingIntervalSeconds;
    private volatile int _diskWarningThresholdPercent;

    private CancellationTokenSource? _cts;
    private Task? _pollingTask;
    private bool? _lastOnlineState;
    private bool? _lastAppRespondingState;
    private bool _disposed;

    public event EventHandler<MediaServerSnapshot>? SnapshotUpdated;

    public bool IsMonitoringEnabled =>
        _settingsService.CurrentSettings.EnableMediaServer
        && !string.IsNullOrWhiteSpace(_settingsService.CurrentSettings.MediaServer.IpAddress);

    public MediaServerConfig CurrentConfig => _settingsService.CurrentSettings.MediaServer;

    public MediaServerSnapshot LatestSnapshot { get; private set; } = new();

    public MediaServerService(IAlertService alertService, ISettingsService settingsService)
    {
        _alertService = alertService;
        _settingsService = settingsService;
        _httpClient = new HttpClient
        {
            Timeout = TimeSpan.FromSeconds(5)
        };
        _httpClient.DefaultRequestHeaders.UserAgent.ParseAdd("MonDashboard");

        var initial = _settingsService.CurrentSettings;
        _pollingIntervalSeconds = Math.Clamp(initial.MediaRefreshSeconds, 5, 120);
        _diskWarningThresholdPercent = initial.DiskWarningThresholdPercent;

        _settingsService.SettingsChanged += OnSettingsChanged;
    }

    private void OnSettingsChanged(object? sender, AppSettings settings)
    {
        var previousInterval = _pollingIntervalSeconds;
        _pollingIntervalSeconds = Math.Clamp(settings.MediaRefreshSeconds, 5, 120);
        _diskWarningThresholdPercent = settings.DiskWarningThresholdPercent;

        // Réinitialise l'état des disques et alertes si les seuils, l'activation ou l'IP ont changé
        _alertedHighUsageDisks.Clear();
        _alertedUnhealthySmartDisks.Clear();
        _lastOnlineState = null;
        _lastAppRespondingState = null;

        if (!IsMonitoringEnabled)
        {
            PublishDisabledSnapshot();
            return;
        }

        if (previousInterval != _pollingIntervalSeconds && _pollingTask is not null)
        {
            Stop();
            Start();
        }
        else if (!_disposed)
        {
            _ = Task.Run(() => RefreshNowAsync());
        }
    }

    private MediaServerSnapshot PublishDisabledSnapshot()
    {
        var snapshot = new MediaServerSnapshot
        {
            Status = new MediaServerStatus
            {
                IsOnline = false,
                IsAppResponding = false,
                LatencyMs = 0,
                CpuUsage = 0,
                RamUsagePercent = 0,
                Uptime = "Désactivé"
            },
            ActiveStreams = Array.Empty<ActiveStreamInfo>(),
            RecentMovies = Array.Empty<RecentMovieItem>(),
            RemoteDisks = Array.Empty<DiskInfo>(),
            LastUpdatedUtc = DateTime.UtcNow,
            DiagnosticMessage = null
        };

        LatestSnapshot = snapshot;
        SnapshotUpdated?.Invoke(this, snapshot);
        return snapshot;
    }

    public void Start()
    {
        lock (_timerLock)
        {
            if (_disposed || _pollingTask is not null)
            {
                return;
            }

            _cts = new CancellationTokenSource();
            var token = _cts.Token;
            _pollingTask = Task.Run(() => RunPollingLoopAsync(token), token);
        }
    }

    public void Stop()
    {
        CancellationTokenSource? ctsToCancel;
        lock (_timerLock)
        {
            ctsToCancel = _cts;
            _cts = null;
            _pollingTask = null;
        }

        if (ctsToCancel is not null)
        {
            try
            {
                ctsToCancel.Cancel();
            }
            catch
            {
                // Ignoré lors de l'arrêt propre
            }
            finally
            {
                ctsToCancel.Dispose();
            }
        }
    }

    private async Task RunPollingLoopAsync(CancellationToken cancellationToken)
    {
        var interval = Math.Clamp(_pollingIntervalSeconds, 5, 120);
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(interval));

        try
        {
            if (IsMonitoringEnabled)
            {
                await RefreshNowAsync(cancellationToken).ConfigureAwait(false);
            }
            else
            {
                PublishDisabledSnapshot();
            }

            while (await timer.WaitForNextTickAsync(cancellationToken).ConfigureAwait(false))
            {
                if (!IsMonitoringEnabled)
                {
                    continue;
                }

                await RefreshNowAsync(cancellationToken).ConfigureAwait(false);
            }
        }
        catch (OperationCanceledException)
        {
            // Arrêt normal du service lors de la fermeture
        }
        catch (Exception ex)
        {
            _alertService.AddWarning(
                $"Erreur de surveillance Serveur Média : {ex.Message}",
                "Serveur Média");
        }
    }

    public async Task<MediaServerSnapshot> RefreshNowAsync(CancellationToken cancellationToken = default)
    {
        await _pollLock.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            // Opt-in strict : aucun ping, aucune connexion SSH et aucune alerte hors ligne si désactivé ou IP vide
            if (!IsMonitoringEnabled)
            {
                return PublishDisabledSnapshot();
            }

            var config = CurrentConfig.Clone();
            var (isOnline, latencyMs) = await PingServerAsync(config.IpAddress, cancellationToken).ConfigureAwait(false);
            var isAppResponding = isOnline && await CheckMediaAppAsync(config.MediaAppUrl, cancellationToken).ConfigureAwait(false);

            EvaluateAvailabilityAlerts(config, isOnline, isAppResponding);

            double cpuUsage = 0;
            double ramUsagePercent = 0;
            string uptime = isOnline ? "SSH non configuré" : "Hors ligne";
            var remoteDisks = new List<DiskInfo>();
            var activeStreams = new List<ActiveStreamInfo>();
            var recentMovies = new List<RecentMovieItem>();
            string? diagnostic = null;

            if (isOnline)
            {
                if (CanUseSsh(config))
                {
                    try
                    {
                        var sshMetrics = await Task.Run(() => QuerySshMetricsAndDisks(config), cancellationToken).ConfigureAwait(false);
                        cpuUsage = sshMetrics.CpuUsage;
                        ramUsagePercent = sshMetrics.RamUsagePercent;
                        uptime = sshMetrics.Uptime;
                        remoteDisks = sshMetrics.Disks;
                        EvaluateRemoteDiskAlerts(remoteDisks);
                    }
                    catch (Exception ex)
                    {
                        uptime = "SSH indisponible";
                        diagnostic = $"SSH : {ex.Message}";
                    }
                }

                if (isAppResponding)
                {
                    var (apiStreams, apiMovies) = await QueryMediaApiAsync(config, cancellationToken).ConfigureAwait(false);
                    activeStreams.AddRange(apiStreams);
                    recentMovies.AddRange(apiMovies);
                }

                // Fallback universel via SSH si l'API n'a pas renvoyé de films récents
                if (recentMovies.Count == 0 && CanUseSsh(config) && !string.IsNullOrWhiteSpace(config.MoviesFolderPath))
                {
                    try
                    {
                        var sshMovies = await Task.Run(() => QueryRecentMoviesViaSsh(config), cancellationToken).ConfigureAwait(false);
                        recentMovies.AddRange(sshMovies);
                    }
                    catch
                    {
                        // Dossier inaccessible ou OpenSSH hors ligne
                    }
                }
            }

            var snapshot = new MediaServerSnapshot
            {
                Status = new MediaServerStatus
                {
                    IsOnline = isOnline,
                    IsAppResponding = isAppResponding,
                    LatencyMs = latencyMs,
                    CpuUsage = cpuUsage,
                    RamUsagePercent = ramUsagePercent,
                    Uptime = uptime
                },
                ActiveStreams = activeStreams,
                RecentMovies = recentMovies,
                RemoteDisks = remoteDisks,
                LastUpdatedUtc = DateTime.UtcNow,
                DiagnosticMessage = diagnostic
            };

            LatestSnapshot = snapshot;
            SnapshotUpdated?.Invoke(this, snapshot);
            return snapshot;
        }
        finally
        {
            _pollLock.Release();
        }
    }

    public async Task<MediaConnectionTestResult> TestConnectionAsync(
        MediaServerConfig config,
        CancellationToken cancellationToken = default)
    {
        var (pingOk, latencyMs) = await PingServerAsync(config.IpAddress, cancellationToken).ConfigureAwait(false);
        if (!pingOk)
        {
            return new MediaConnectionTestResult(
                PingSuccess: false,
                PingLatencyMs: 0,
                SshSuccess: false,
                Summary: $"Échec du ping vers {config.IpAddress}. Vérifiez que le PC 2 est allumé et joignable.");
        }

        if (!CanUseSsh(config))
        {
            return new MediaConnectionTestResult(
                PingSuccess: true,
                PingLatencyMs: latencyMs,
                SshSuccess: false,
                Summary: $"Ping OK ({latencyMs} ms), mais l'utilisateur ou le mot de passe SSH est manquant.");
        }

        try
        {
            await Task.Run(() => RunSshCommand(config, "echo OK"), cancellationToken).ConfigureAwait(false);
            return new MediaConnectionTestResult(
                PingSuccess: true,
                PingLatencyMs: latencyMs,
                SshSuccess: true,
                Summary: $"Connexion réussie — Ping OK ({latencyMs} ms) et OpenSSH authentifié ({config.SshUsername}@{config.IpAddress}).");
        }
        catch (Exception ex)
        {
            return new MediaConnectionTestResult(
                PingSuccess: true,
                PingLatencyMs: latencyMs,
                SshSuccess: false,
                Summary: $"Ping OK ({latencyMs} ms), mais échec OpenSSH : {ex.Message}");
        }
    }

    public async Task<bool> WakeServerAsync(CancellationToken cancellationToken = default)
    {
        try
        {
            var macBytes = ParseMacAddress(CurrentConfig.MacAddress);
            var magicPacket = BuildMagicPacket(macBytes);

            using var udpClient = new UdpClient();
            udpClient.EnableBroadcast = true;
            var endpoint = new IPEndPoint(IPAddress.Broadcast, 9);
            await udpClient.SendAsync(magicPacket, magicPacket.Length, endpoint).WaitAsync(cancellationToken).ConfigureAwait(false);

            _alertService.AddInfo(
                $"Paquet magique Wake-on-LAN envoyé vers {CurrentConfig.MacAddress} (255.255.255.255:9).",
                "Serveur Média");
            return true;
        }
        catch (Exception ex)
        {
            _alertService.AddWarning(
                $"Échec de l'envoi Wake-on-LAN ({CurrentConfig.MacAddress}) : {ex.Message}",
                "Serveur Média");
            return false;
        }
    }

    public async Task<bool> RestartVideoServiceAsync(CancellationToken cancellationToken = default)
    {
        var config = CurrentConfig.Clone();
        if (!CanUseSsh(config))
        {
            _alertService.AddWarning(
                "Impossible de redémarrer le service vidéo : identifiants SSH non renseignés dans Paramètres.",
                "Serveur Média");
            return false;
        }

        var escapedService = EscapePowerShellSingleQuoted(config.VideoServiceName.Trim());
        var script =
            $"$svc = Get-Service -Name '{escapedService}' -ErrorAction SilentlyContinue; " +
            $"if ($svc) {{ Restart-Service -Name '{escapedService}' -Force; 'SERVICE_RESTARTED' }} " +
            $"else {{ Stop-Process -Name '{escapedService}' -Force -ErrorAction SilentlyContinue; Start-Sleep -Seconds 1; Start-Process -FilePath '{escapedService}' -ErrorAction SilentlyContinue; 'PROCESS_RESTARTED' }}";

        try
        {
            await Task.Run(() => RunSshPowerShell(config, script), cancellationToken).ConfigureAwait(false);
            _alertService.AddInfo(
                $"Service/processus vidéo « {config.VideoServiceName} » redémarré sur {config.IpAddress}.",
                "Serveur Média");
            return true;
        }
        catch (Exception ex)
        {
            _alertService.AddAlert(
                AlertLevel.Critical,
                $"Échec du redémarrage du service vidéo ({config.VideoServiceName}) : {ex.Message}",
                "Serveur Média");
            return false;
        }
    }

    public async Task<bool> ShutdownServerAsync(CancellationToken cancellationToken = default)
    {
        var config = CurrentConfig.Clone();
        if (!CanUseSsh(config))
        {
            _alertService.AddWarning(
                "Impossible d'éteindre le PC 2 : identifiants SSH non renseignés dans Paramètres.",
                "Serveur Média");
            return false;
        }

        try
        {
            await Task.Run(() => RunSshCommand(config, "shutdown /s /t 5"), cancellationToken).ConfigureAwait(false);
            _alertService.AddWarning(
                $"Extinction propre envoyée au Serveur Média ({config.IpAddress}) — arrêt dans 5 secondes.",
                "Serveur Média");
            return true;
        }
        catch (Exception ex)
        {
            _alertService.AddAlert(
                AlertLevel.Critical,
                $"Échec de l'extinction du PC 2 ({config.IpAddress}) : {ex.Message}",
                "Serveur Média");
            return false;
        }
    }

    public async Task<bool> RestartServerAsync(CancellationToken cancellationToken = default)
    {
        var config = CurrentConfig.Clone();
        if (!CanUseSsh(config))
        {
            _alertService.AddWarning(
                "Impossible de redémarrer le PC 2 : identifiants SSH non renseignés dans Paramètres.",
                "Serveur Média");
            return false;
        }

        try
        {
            await Task.Run(() => RunSshCommand(config, "shutdown /r /t 5"), cancellationToken).ConfigureAwait(false);
            _alertService.AddWarning(
                $"Redémarrage envoyé au Serveur Média ({config.IpAddress}) — redémarrage dans 5 secondes.",
                "Serveur Média");
            return true;
        }
        catch (Exception ex)
        {
            _alertService.AddAlert(
                AlertLevel.Critical,
                $"Échec du redémarrage du PC 2 ({config.IpAddress}) : {ex.Message}",
                "Serveur Média");
            return false;
        }
    }

    private async Task<(bool IsOnline, long LatencyMs)> PingServerAsync(string ipAddress, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(ipAddress))
        {
            return (false, 0);
        }

        try
        {
            using var ping = new Ping();
            var reply = await ping.SendPingAsync(ipAddress.Trim(), 2000).WaitAsync(cancellationToken).ConfigureAwait(false);
            return reply.Status == IPStatus.Success
                ? (true, reply.RoundtripTime)
                : (false, 0);
        }
        catch
        {
            return (false, 0);
        }
    }

    private async Task<bool> CheckMediaAppAsync(string url, CancellationToken cancellationToken)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri) ||
            (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps))
        {
            return false;
        }

        try
        {
            using var response = await _httpClient.GetAsync(uri, HttpCompletionOption.ResponseHeadersRead, cancellationToken).ConfigureAwait(false);
            return (int)response.StatusCode < 500;
        }
        catch
        {
            return false;
        }
    }

    private void EvaluateAvailabilityAlerts(MediaServerConfig config, bool isOnline, bool isAppResponding)
    {
        if (_lastOnlineState == true && !isOnline)
        {
            _alertService.AddAlert(
                AlertLevel.Critical,
                $"Serveur média hors ligne ({config.IpAddress} ne répond plus au ping).",
                "Serveur Média");
        }
        else if (_lastOnlineState == false && isOnline)
        {
            _alertService.AddInfo(
                $"Serveur média de nouveau en ligne ({config.IpAddress}).",
                "Serveur Média");
        }

        if (isOnline && _lastAppRespondingState == true && !isAppResponding)
        {
            _alertService.AddAlert(
                AlertLevel.Critical,
                $"Application serveur média hors ligne ({config.MediaAppUrl}).",
                "Serveur Média");
        }
        else if (isOnline && _lastAppRespondingState == false && isAppResponding)
        {
            _alertService.AddInfo(
                $"Application serveur média de nouveau accessible ({config.MediaAppUrl}).",
                "Serveur Média");
        }

        _lastOnlineState = isOnline;
        _lastAppRespondingState = isAppResponding;
    }

    private void EvaluateRemoteDiskAlerts(IEnumerable<DiskInfo> remoteDisks)
    {
        var threshold = _diskWarningThresholdPercent;
        foreach (var disk in remoteDisks)
        {
            var key = $"PC2:{disk.DriveLetter}";

            if (disk.UsagePercent > threshold && _alertedHighUsageDisks.Add(key))
            {
                _alertService.AddWarning(
                    $"Disque distant PC 2 {disk.DisplayName} occupé à {disk.UsagePercent:F0} % ({disk.FreeSpaceGb:F1} Go libres, seuil {threshold} %).",
                    "Serveur Média");
            }

            if (disk.HealthStatus != DiskHealthStatus.Healthy && _alertedUnhealthySmartDisks.Add(key))
            {
                var level = disk.HealthStatus == DiskHealthStatus.Critical ? AlertLevel.Critical : AlertLevel.Warning;
                _alertService.AddAlert(
                    level,
                    $"Santé SMART dégradée sur le disque PC 2 {disk.DisplayName} ({disk.HealthLabel}) : {disk.SmartSummary}.",
                    "Serveur Média");
            }
        }
    }

    private async Task<(List<ActiveStreamInfo> Streams, List<RecentMovieItem> Movies)> QueryMediaApiAsync(
        MediaServerConfig config,
        CancellationToken cancellationToken)
    {
        var streams = new List<ActiveStreamInfo>();
        var movies = new List<RecentMovieItem>();

        if (!Uri.TryCreate(config.MediaAppUrl, UriKind.Absolute, out var baseUri))
        {
            return (streams, movies);
        }

        var trimmedBase = config.MediaAppUrl.TrimEnd('/');

        // 1. Endpoints compatibles Jellyfin / Emby si MediaApiKey est renseignée
        if (!string.IsNullOrWhiteSpace(config.MediaApiKey))
        {
            try
            {
                using var sessionsReq = new HttpRequestMessage(HttpMethod.Get, $"{trimmedBase}/Sessions");
                sessionsReq.Headers.Add("X-Emby-Token", config.MediaApiKey.Trim());
                using var sessionsResp = await _httpClient.SendAsync(sessionsReq, cancellationToken).ConfigureAwait(false);
                if (sessionsResp.IsSuccessStatusCode)
                {
                    var json = await sessionsResp.Content.ReadAsStringAsync(cancellationToken).ConfigureAwait(false);
                    using var doc = JsonDocument.Parse(json);
                    if (doc.RootElement.ValueKind == JsonValueKind.Array)
                    {
                        foreach (var session in doc.RootElement.EnumerateArray())
                        {
                            if (!session.TryGetProperty("NowPlayingItem", out var nowPlaying) ||
                                nowPlaying.ValueKind != JsonValueKind.Object)
                            {
                                continue;
                            }

                            var title = nowPlaying.TryGetProperty("Name", out var nameEl) ? nameEl.GetString() ?? "Lecture en cours" : "Lecture en cours";
                            var user = session.TryGetProperty("UserName", out var userEl) ? userEl.GetString() ?? "Utilisateur" : "Utilisateur";

                            double progress = 0;
                            if (nowPlaying.TryGetProperty("RunTimeTicks", out var runtimeEl) &&
                                runtimeEl.TryGetInt64(out var totalTicks) && totalTicks > 0 &&
                                session.TryGetProperty("PlayState", out var playStateEl) &&
                                playStateEl.TryGetProperty("PositionTicks", out var posEl) &&
                                posEl.TryGetInt64(out var posTicks))
                            {
                                progress = Math.Clamp((double)posTicks / totalTicks * 100.0, 0, 100);
                            }

                            var quality = "Direct Play";
                            if (session.TryGetProperty("TranscodingInfo", out var transcodeEl) &&
                                transcodeEl.ValueKind == JsonValueKind.Object)
                            {
                                var height = transcodeEl.TryGetProperty("Height", out var hEl) && hEl.TryGetInt32(out var h) ? $"{h}p" : "1080p";
                                quality = $"Transcodage -> {height}";
                            }
                            else if (nowPlaying.TryGetProperty("Height", out var srcHeight) && srcHeight.TryGetInt32(out var sh))
                            {
                                quality = sh >= 2160 ? "4K - Direct Play" : $"{sh}p - Direct Play";
                            }

                            streams.Add(new ActiveStreamInfo
                            {
                                Title = title,
                                User = user,
                                ResolutionOrQuality = quality,
                                ProgressPercent = progress
                            });
                        }
                    }
                }
            }
            catch
            {
                // API /Sessions indisponible
            }

            try
            {
                using var latestReq = new HttpRequestMessage(
                    HttpMethod.Get,
                    $"{trimmedBase}/Items/Latest?IncludeItemTypes=Movie&Limit=5&Fields=DateCreated,MediaSources");
                latestReq.Headers.Add("X-Emby-Token", config.MediaApiKey.Trim());
                using var latestResp = await _httpClient.SendAsync(latestReq, cancellationToken).ConfigureAwait(false);
                if (latestResp.IsSuccessStatusCode)
                {
                    var json = await latestResp.Content.ReadAsStringAsync(cancellationToken).ConfigureAwait(false);
                    using var doc = JsonDocument.Parse(json);
                    if (doc.RootElement.ValueKind == JsonValueKind.Array)
                    {
                        foreach (var item in doc.RootElement.EnumerateArray().Take(5))
                        {
                            var title = item.TryGetProperty("Name", out var nameEl) ? nameEl.GetString() ?? "Film" : "Film";
                            var added = item.TryGetProperty("DateCreated", out var dateEl) &&
                                        DateTime.TryParse(dateEl.GetString(), CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var parsedDate)
                                ? parsedDate.ToLocalTime()
                                : DateTime.Now;

                            double? sizeGb = null;
                            if (item.TryGetProperty("MediaSources", out var sourcesEl) &&
                                sourcesEl.ValueKind == JsonValueKind.Array &&
                                sourcesEl.GetArrayLength() > 0 &&
                                sourcesEl[0].TryGetProperty("Size", out var sizeEl) &&
                                sizeEl.TryGetInt64(out var bytes))
                            {
                                sizeGb = Math.Round(bytes / (1024.0 * 1024.0 * 1024.0), 2);
                            }

                            movies.Add(new RecentMovieItem
                            {
                                Title = title,
                                AddedDate = added,
                                FileSizeGb = sizeGb
                            });
                        }
                    }
                }
            }
            catch
            {
                // API /Items/Latest indisponible
            }

            return (streams, movies);
        }

        // 2. Endpoint maison optionnel /api/status
        try
        {
            using var customResp = await _httpClient.GetAsync($"{trimmedBase}/api/status", cancellationToken).ConfigureAwait(false);
            if (customResp.IsSuccessStatusCode)
            {
                var json = await customResp.Content.ReadAsStringAsync(cancellationToken).ConfigureAwait(false);
                using var doc = JsonDocument.Parse(json);
                if (doc.RootElement.TryGetProperty("activeStreams", out var streamsEl) &&
                    streamsEl.ValueKind == JsonValueKind.Array)
                {
                    foreach (var s in streamsEl.EnumerateArray())
                    {
                        streams.Add(new ActiveStreamInfo
                        {
                            Title = s.TryGetProperty("title", out var t) ? t.GetString() ?? "Flux actif" : "Flux actif",
                            User = s.TryGetProperty("user", out var u) ? u.GetString() ?? "Client" : "Client",
                            ResolutionOrQuality = s.TryGetProperty("quality", out var q) ? q.GetString() ?? "Direct Play" : "Direct Play",
                            ProgressPercent = s.TryGetProperty("progressPercent", out var p) && p.TryGetDouble(out var pv) ? pv : 0
                        });
                    }
                }
            }
        }
        catch
        {
            // Pas d'endpoint /api/status custom
        }

        return (streams, movies);
    }

    private (double CpuUsage, double RamUsagePercent, string Uptime, List<DiskInfo> Disks) QuerySshMetricsAndDisks(MediaServerConfig config)
    {
        const string script = @"
$cpu = (Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average
$os = Get-CimInstance Win32_OperatingSystem
$ramPct = if ($os.TotalVisibleMemorySize -gt 0) { [math]::Round((($os.TotalVisibleMemorySize - $os.FreePhysicalMemory) / $os.TotalVisibleMemorySize) * 100, 1) } else { 0 }
$up = (Get-Date) - $os.LastBootUpTime
$uptimeStr = '{0}j {1:D2}h {2:D2}m' -f $up.Days, $up.Hours, $up.Minutes
$phys = @(Get-PhysicalDisk | Select-Object DeviceId, FriendlyName, HealthStatus, OperationalStatus)
$vols = @(Get-Volume | Where-Object { $_.DriveLetter -and $_.Size -gt 0 } | ForEach-Object {
    $letter = $_.DriveLetter + ':'
    $totalGb = [math]::Round($_.Size / 1GB, 1)
    $freeGb = [math]::Round($_.SizeRemaining / 1GB, 1)
    $usedGb = [math]::Round($totalGb - $freeGb, 1)
    $pct = if ($totalGb -gt 0) { [math]::Round(($usedGb / $totalGb) * 100, 1) } else { 0 }
    $health = 'Healthy'
    $model = 'Disque PC 2'
    try {
        $part = Get-Partition -DriveLetter $_.DriveLetter -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($part) {
            $match = $phys | Where-Object { $_.DeviceId -eq [string]$part.DiskNumber } | Select-Object -First 1
            if ($match) {
                $health = [string]$match.HealthStatus
                $model = [string]$match.FriendlyName
            }
        }
    } catch {}
    [PSCustomObject]@{
        DriveLetter = $letter
        VolumeLabel = [string]$_.FileSystemLabel
        ModelName = $model
        UsedSpaceGb = $usedGb
        FreeSpaceGb = $freeGb
        TotalSpaceGb = $totalGb
        UsagePercent = $pct
        HealthStatus = $health
    }
})
[PSCustomObject]@{
    CpuUsage = [math]::Round([double]($cpu ?? 0), 1)
    RamUsagePercent = $ramPct
    Uptime = $uptimeStr
    Disks = $vols
} | ConvertTo-Json -Depth 4 -Compress
";

        var output = RunSshPowerShell(config, script);
        using var doc = JsonDocument.Parse(output);
        var root = doc.RootElement;

        var cpu = root.TryGetProperty("CpuUsage", out var cpuEl) && cpuEl.TryGetDouble(out var c) ? c : 0;
        var ram = root.TryGetProperty("RamUsagePercent", out var ramEl) && ramEl.TryGetDouble(out var r) ? r : 0;
        var uptime = root.TryGetProperty("Uptime", out var upEl) ? upEl.GetString() ?? "En ligne" : "En ligne";
        var disks = new List<DiskInfo>();

        if (root.TryGetProperty("Disks", out var disksEl))
        {
            var elements = disksEl.ValueKind == JsonValueKind.Array
                ? disksEl.EnumerateArray().ToList()
                : disksEl.ValueKind == JsonValueKind.Object
                    ? new List<JsonElement> { disksEl }
                    : new List<JsonElement>();

            foreach (var d in elements)
            {
                var healthRaw = d.TryGetProperty("HealthStatus", out var hEl) ? hEl.GetString() ?? "Healthy" : "Healthy";
                var usagePct = d.TryGetProperty("UsagePercent", out var pEl) && pEl.TryGetDouble(out var pv) ? pv : 0;
                var healthStatus = ParseSmartHealth(healthRaw);

                disks.Add(new DiskInfo
                {
                    DriveLetter = d.TryGetProperty("DriveLetter", out var lEl) ? lEl.GetString() ?? string.Empty : string.Empty,
                    VolumeLabel = d.TryGetProperty("VolumeLabel", out var vEl) ? vEl.GetString() ?? "Volume" : "Volume",
                    ModelName = d.TryGetProperty("ModelName", out var mEl) ? mEl.GetString() ?? "Disque PC 2" : "Disque PC 2",
                    UsedSpaceGb = d.TryGetProperty("UsedSpaceGb", out var uEl) && uEl.TryGetDouble(out var uv) ? uv : 0,
                    FreeSpaceGb = d.TryGetProperty("FreeSpaceGb", out var fEl) && fEl.TryGetDouble(out var fv) ? fv : 0,
                    TotalSpaceGb = d.TryGetProperty("TotalSpaceGb", out var tEl) && tEl.TryGetDouble(out var tv) ? tv : 0,
                    UsagePercent = usagePct,
                    HealthStatus = healthStatus,
                    SmartSummary = healthStatus == DiskHealthStatus.Healthy
                        ? "SMART Healthy (Get-PhysicalDisk)"
                        : $"État SMART distant : {healthRaw}"
                });
            }
        }

        return (cpu, ram, uptime, disks);
    }

    private List<RecentMovieItem> QueryRecentMoviesViaSsh(MediaServerConfig config)
    {
        var escapedPath = EscapePowerShellSingleQuoted(config.MoviesFolderPath.Trim());
        var script = $@"
if (Test-Path -LiteralPath '{escapedPath}') {{
    $files = @(Get-ChildItem -LiteralPath '{escapedPath}' -File -Recurse -ErrorAction SilentlyContinue |
        Where-Object {{ $_.Extension -match '^\.(mkv|mp4|avi)$' }} |
        Sort-Object CreationTime -Descending |
        Select-Object -First 5 |
        ForEach-Object {{
            [PSCustomObject]@{{
                Title = $_.BaseName
                AddedDate = $_.CreationTime.ToString('o')
                FileSizeGb = [math]::Round($_.Length / 1GB, 2)
            }}
        }})
    $files | ConvertTo-Json -Compress
}} else {{ '[]' }}
";

        var output = RunSshPowerShell(config, script);
        if (string.IsNullOrWhiteSpace(output))
        {
            return new List<RecentMovieItem>();
        }

        using var doc = JsonDocument.Parse(output);
        var elements = doc.RootElement.ValueKind == JsonValueKind.Array
            ? doc.RootElement.EnumerateArray().ToList()
            : doc.RootElement.ValueKind == JsonValueKind.Object
                ? new List<JsonElement> { doc.RootElement }
                : new List<JsonElement>();

        var movies = new List<RecentMovieItem>();
        foreach (var item in elements)
        {
            var title = item.TryGetProperty("Title", out var tEl) ? tEl.GetString() ?? "Film" : "Film";
            var added = item.TryGetProperty("AddedDate", out var dEl) &&
                        DateTime.TryParse(dEl.GetString(), CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out var dt)
                ? dt.ToLocalTime()
                : DateTime.Now;
            double? size = item.TryGetProperty("FileSizeGb", out var sEl) && sEl.TryGetDouble(out var sv) ? sv : null;

            movies.Add(new RecentMovieItem
            {
                Title = title,
                AddedDate = added,
                FileSizeGb = size
            });
        }

        return movies;
    }

    private static string RunSshPowerShell(MediaServerConfig config, string script)
    {
        var encodedCommand = Convert.ToBase64String(Encoding.Unicode.GetBytes(script));
        return RunSshCommand(config, $"powershell -NoProfile -NonInteractive -EncodedCommand {encodedCommand}");
    }

    private static string RunSshCommand(MediaServerConfig config, string commandText)
    {
        var connectionInfo = new ConnectionInfo(
            config.IpAddress.Trim(),
            22,
            config.SshUsername.Trim(),
            new PasswordAuthenticationMethod(config.SshUsername.Trim(), config.SshPassword ?? string.Empty))
        {
            Timeout = TimeSpan.FromSeconds(6)
        };

        using var client = new SshClient(connectionInfo);
        client.Connect();
        try
        {
            using var cmd = client.CreateCommand(commandText);
            cmd.CommandTimeout = TimeSpan.FromSeconds(10);
            var result = cmd.Execute();
            if (cmd.ExitStatus != 0 && !string.IsNullOrWhiteSpace(cmd.Error))
            {
                throw new InvalidOperationException(cmd.Error.Trim());
            }

            return result.Trim();
        }
        finally
        {
            if (client.IsConnected)
            {
                client.Disconnect();
            }
        }
    }

    private static bool CanUseSsh(MediaServerConfig config) =>
        !string.IsNullOrWhiteSpace(config.IpAddress) &&
        !string.IsNullOrWhiteSpace(config.SshUsername) &&
        !string.IsNullOrWhiteSpace(config.SshPassword);

    private static string EscapePowerShellSingleQuoted(string value) =>
        value.Replace("'", "''");

    private static DiskHealthStatus ParseSmartHealth(string healthStatus)
    {
        if (healthStatus.Equals("Unhealthy", StringComparison.OrdinalIgnoreCase) ||
            healthStatus.Equals("Critical", StringComparison.OrdinalIgnoreCase))
        {
            return DiskHealthStatus.Critical;
        }

        if (healthStatus.Equals("Warning", StringComparison.OrdinalIgnoreCase))
        {
            return DiskHealthStatus.Warning;
        }

        return DiskHealthStatus.Healthy;
    }

    public static byte[] ParseMacAddress(string macAddress)
    {
        var cleaned = new string((macAddress ?? string.Empty).Where(Uri.IsHexDigit).ToArray());
        if (cleaned.Length != 12)
        {
            throw new FormatException("Format d'adresse MAC invalide (attendu : 12 chiffres hexadécimaux, ex. AA:BB:CC:DD:EE:FF).");
        }

        var bytes = new byte[6];
        for (var i = 0; i < 6; i++)
        {
            bytes[i] = Convert.ToByte(cleaned.Substring(i * 2, 2), 16);
        }

        return bytes;
    }

    public static byte[] BuildMagicPacket(byte[] macBytes)
    {
        if (macBytes.Length != 6)
        {
            throw new ArgumentException("Une adresse MAC doit contenir exactement 6 octets.", nameof(macBytes));
        }

        var packet = new byte[6 + 16 * 6];
        Array.Fill(packet, (byte)0xFF, 0, 6);

        for (var i = 0; i < 16; i++)
        {
            Buffer.BlockCopy(macBytes, 0, packet, 6 + i * 6, 6);
        }

        return packet;
    }

    public void Dispose()
    {
        if (_disposed)
        {
            return;
        }

        _disposed = true;
        _settingsService.SettingsChanged -= OnSettingsChanged;
        Stop();
        _pollLock.Dispose();
        _httpClient.Dispose();
    }
}
