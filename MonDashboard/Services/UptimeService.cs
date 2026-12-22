using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using MonDashboard.Models;

namespace MonDashboard.Services;

public sealed record MonitorCheckedEventArgs(
    string MonitorId,
    MonitorCheckResult Result,
    CheckStatus PreviousStatus);

public interface IUptimeService : IDisposable
{
    string MonitorsFilePath { get; }

    event EventHandler<MonitorCheckedEventArgs>? MonitorChecked;

    event EventHandler? MonitorsListChanged;

    IReadOnlyList<MonitorConfig> GetMonitors();

    MonitorCheckResult? GetLatestResult(string monitorId);

    IReadOnlyList<MonitorHistoryEntry> GetHistory(string monitorId);

    void Start();

    void Stop();

    MonitorConfig AddMonitor(MonitorConfig config);

    bool RemoveMonitor(string monitorId);

    Task CheckAllNowAsync(CancellationToken cancellationToken = default);

    Task<MonitorCheckResult?> CheckMonitorAsync(string monitorId, CancellationToken cancellationToken = default);

    Task<bool> SendWakeOnLanAsync(string macAddress, CancellationToken cancellationToken = default);

    string ResolveBrowserUrl(string target, string type);
}

/// <summary>
/// Service léger de supervision façon Uptime Kuma : HTTP, /api/health (JSON tolérant), Ping, TCP et Wake-on-LAN.
/// Persiste la configuration dans %AppData%\MonDashboard\monitors.json.
/// </summary>
public sealed class UptimeService : IUptimeService
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        WriteIndented = true,
        PropertyNameCaseInsensitive = true
    };

    private static readonly TimeSpan HttpTimeout = TimeSpan.FromSeconds(6);
    private static readonly TimeSpan PingTcpTimeout = TimeSpan.FromSeconds(3);

    private readonly IAlertService _alertService;
    private readonly ISettingsService _settingsService;
    private readonly HttpClient _httpClient;
    private readonly object _syncRoot = new();
    private readonly SemaphoreSlim _probeConcurrency = new(6, 6);

    private readonly List<MonitorConfig> _monitors = new();
    private readonly Dictionary<string, CheckStatus> _lastStatuses = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string, MonitorCheckResult> _latestResults = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string, List<MonitorHistoryEntry>> _histories = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string, DateTime> _nextCheckUtc = new(StringComparer.OrdinalIgnoreCase);

    private CancellationTokenSource? _loopCts;
    private Task? _loopTask;
    private bool _disposed;

    public string MonitorsFilePath { get; }

    public event EventHandler<MonitorCheckedEventArgs>? MonitorChecked;

    public event EventHandler? MonitorsListChanged;

    public UptimeService(IAlertService alertService, ISettingsService settingsService)
    {
        _alertService = alertService;
        _settingsService = settingsService;

        var configDir = _settingsService.ConfigDirectoryPath;
        Directory.CreateDirectory(configDir);
        MonitorsFilePath = Path.Combine(configDir, "monitors.json");

        _httpClient = new HttpClient
        {
            Timeout = HttpTimeout
        };
        _httpClient.DefaultRequestHeaders.UserAgent.ParseAdd("MonDashboard-Uptime/1.3");

        LoadFromDisk();
        _settingsService.SettingsChanged += OnSettingsChanged;
    }

    public IReadOnlyList<MonitorConfig> GetMonitors()
    {
        lock (_syncRoot)
        {
            return _monitors.Select(m => m.Clone()).ToList();
        }
    }

    public MonitorCheckResult? GetLatestResult(string monitorId)
    {
        lock (_syncRoot)
        {
            return _latestResults.TryGetValue(monitorId, out var res) ? res : null;
        }
    }

    public IReadOnlyList<MonitorHistoryEntry> GetHistory(string monitorId)
    {
        lock (_syncRoot)
        {
            if (_histories.TryGetValue(monitorId, out var list))
            {
                return list.ToList();
            }

            return Array.Empty<MonitorHistoryEntry>();
        }
    }

    public void Start()
    {
        if (_disposed || _loopCts is not null)
        {
            return;
        }

        _loopCts = new CancellationTokenSource();
        var token = _loopCts.Token;

        _loopTask = Task.Run(() => RunSchedulerLoopAsync(token), token);
    }

    public void Stop()
    {
        if (_loopCts is null)
        {
            return;
        }

        try
        {
            _loopCts.Cancel();
        }
        catch
        {
            // Ignore lors de l'arrêt
        }

        _loopCts.Dispose();
        _loopCts = null;
        _loopTask = null;
    }

    public MonitorConfig AddMonitor(MonitorConfig config)
    {
        var copy = config.Clone();
        if (copy.IntervalSeconds <= 0)
        {
            copy.IntervalSeconds = _settingsService.CurrentSettings.UptimeCheckIntervalSeconds;
        }

        copy.Normalize();

        lock (_syncRoot)
        {
            _monitors.Add(copy);
            _lastStatuses[copy.Id] = CheckStatus.Pending;
            _histories[copy.Id] = CreateEmptyHistory();
            _nextCheckUtc[copy.Id] = DateTime.UtcNow;
            SaveToDiskLocked();
        }

        MonitorsListChanged?.Invoke(this, EventArgs.Empty);

        // Lance un premier contrôle immédiat en arrière-plan
        _ = Task.Run(() => CheckMonitorAsync(copy.Id));
        return copy.Clone();
    }

    public bool RemoveMonitor(string monitorId)
    {
        bool removed;
        lock (_syncRoot)
        {
            removed = _monitors.RemoveAll(m => string.Equals(m.Id, monitorId, StringComparison.OrdinalIgnoreCase)) > 0;
            if (removed)
            {
                _lastStatuses.Remove(monitorId);
                _latestResults.Remove(monitorId);
                _histories.Remove(monitorId);
                _nextCheckUtc.Remove(monitorId);
                SaveToDiskLocked();
            }
        }

        if (removed)
        {
            MonitorsListChanged?.Invoke(this, EventArgs.Empty);
        }

        return removed;
    }

    public async Task CheckAllNowAsync(CancellationToken cancellationToken = default)
    {
        var snapshot = GetMonitors();
        if (snapshot.Count == 0)
        {
            return;
        }

        var tasks = snapshot.Select(m => ExecuteAndRecordAsync(m, cancellationToken));
        await Task.WhenAll(tasks).ConfigureAwait(false);
    }

    public async Task<MonitorCheckResult?> CheckMonitorAsync(
        string monitorId,
        CancellationToken cancellationToken = default)
    {
        MonitorConfig? target;
        lock (_syncRoot)
        {
            target = _monitors.FirstOrDefault(m =>
                string.Equals(m.Id, monitorId, StringComparison.OrdinalIgnoreCase))?.Clone();
        }

        if (target is null)
        {
            return null;
        }

        return await ExecuteAndRecordAsync(target, cancellationToken).ConfigureAwait(false);
    }

    public async Task<bool> SendWakeOnLanAsync(string macAddress, CancellationToken cancellationToken = default)
    {
        var macBytes = ParseMacAddress(macAddress);
        if (macBytes is null)
        {
            _alertService.AddWarning(
                $"Adresse MAC invalide pour Wake-on-LAN : « {macAddress} ».",
                "Supervision");
            return false;
        }

        try
        {
            var packet = new byte[102];
            for (var i = 0; i < 6; i++)
            {
                packet[i] = 0xFF;
            }

            for (var i = 0; i < 16; i++)
            {
                Buffer.BlockCopy(macBytes, 0, packet, 6 + (i * 6), 6);
            }

            using var udpClient = new UdpClient();
            udpClient.EnableBroadcast = true;
            await udpClient
                .SendAsync(packet, packet.Length, new IPEndPoint(IPAddress.Broadcast, 9))
                .WaitAsync(cancellationToken)
                .ConfigureAwait(false);

            _alertService.AddInfo(
                $"Paquet magique Wake-on-LAN envoyé vers {macAddress.Trim().ToUpperInvariant()} (UDP port 9).",
                "Supervision");
            return true;
        }
        catch (Exception ex)
        {
            _alertService.AddWarning(
                $"Échec de l'envoi Wake-on-LAN vers {macAddress} : {ex.Message}",
                "Supervision");
            return false;
        }
    }

    public string ResolveBrowserUrl(string target, string type)
    {
        var trimmed = (target ?? string.Empty).Trim();
        if (string.IsNullOrWhiteSpace(trimmed))
        {
            return string.Empty;
        }

        if (!trimmed.StartsWith("http://", StringComparison.OrdinalIgnoreCase)
            && !trimmed.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
        {
            trimmed = $"https://{trimmed}";
        }

        if (!Uri.TryCreate(trimmed, UriKind.Absolute, out var uri))
        {
            return string.Empty;
        }

        if (string.Equals(type, "HealthApi", StringComparison.OrdinalIgnoreCase))
        {
            var normalizedPath = uri.AbsolutePath.TrimEnd('/');
            if (normalizedPath.EndsWith("/api/health", StringComparison.OrdinalIgnoreCase))
            {
                return uri.GetLeftPart(UriPartial.Authority) + "/";
            }
        }

        return uri.ToString();
    }

    private async Task RunSchedulerLoopAsync(CancellationToken ct)
    {
        // Premier passage immédiat au démarrage
        try
        {
            await CheckAllNowAsync(ct).ConfigureAwait(false);
        }
        catch (OperationCanceledException)
        {
            return;
        }
        catch
        {
            // Ignore les erreurs transitoires au démarrage
        }

        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(1));
        while (!ct.IsCancellationRequested)
        {
            try
            {
                if (!await timer.WaitForNextTickAsync(ct).ConfigureAwait(false))
                {
                    break;
                }

                var now = DateTime.UtcNow;
                List<MonitorConfig> dueMonitors;

                lock (_syncRoot)
                {
                    dueMonitors = _monitors
                        .Where(m => !_nextCheckUtc.TryGetValue(m.Id, out var dueAt) || dueAt <= now)
                        .Select(m => m.Clone())
                        .ToList();

                    var defaultInterval = _settingsService.CurrentSettings.UptimeCheckIntervalSeconds;
                    foreach (var due in dueMonitors)
                    {
                        var interval = Math.Clamp(due.IntervalSeconds > 0 ? due.IntervalSeconds : defaultInterval, 5, 3600);
                        _nextCheckUtc[due.Id] = now.AddSeconds(interval);
                    }
                }

                if (dueMonitors.Count > 0)
                {
                    var tasks = dueMonitors.Select(m => ExecuteAndRecordAsync(m, ct));
                    await Task.WhenAll(tasks).ConfigureAwait(false);
                }
            }
            catch (OperationCanceledException)
            {
                break;
            }
            catch
            {
                // Maintient la boucle de supervision active
            }
        }
    }

    private async Task<MonitorCheckResult> ExecuteAndRecordAsync(
        MonitorConfig monitor,
        CancellationToken cancellationToken)
    {
        await _probeConcurrency.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            var result = monitor.Type switch
            {
                "HealthApi" => await ProbeHealthApiAsync(monitor.Target, cancellationToken).ConfigureAwait(false),
                "Ping" => await ProbePingAsync(monitor.Target, cancellationToken).ConfigureAwait(false),
                "Tcp" => await ProbeTcpAsync(monitor.Target, cancellationToken).ConfigureAwait(false),
                _ => await ProbeHttpAsync(monitor.Target, cancellationToken).ConfigureAwait(false)
            };

            CheckStatus previousStatus;
            lock (_syncRoot)
            {
                // Ignore si la sonde a été supprimée pendant l'exécution
                if (!_monitors.Any(m => string.Equals(m.Id, monitor.Id, StringComparison.OrdinalIgnoreCase)))
                {
                    return result;
                }

                previousStatus = _lastStatuses.TryGetValue(monitor.Id, out var prev)
                    ? prev
                    : CheckStatus.Pending;

                _lastStatuses[monitor.Id] = result.Status;
                _latestResults[monitor.Id] = result;

                if (!_histories.TryGetValue(monitor.Id, out var history))
                {
                    history = CreateEmptyHistory();
                    _histories[monitor.Id] = history;
                }

                if (history.Count >= MonitorItem.MaxHistoryCount)
                {
                    history.RemoveAt(0);
                }

                history.Add(new MonitorHistoryEntry
                {
                    Status = result.Status,
                    CheckedAt = result.CheckedAt,
                    LatencyMs = result.LatencyMs,
                    Badge = result.StatusBadge
                });

                var interval = Math.Clamp(
                    monitor.IntervalSeconds > 0
                        ? monitor.IntervalSeconds
                        : _settingsService.CurrentSettings.UptimeCheckIntervalSeconds,
                    5,
                    3600);
                _nextCheckUtc[monitor.Id] = DateTime.UtcNow.AddSeconds(interval);
            }

            EmitTransitionAlertIfNeeded(monitor, previousStatus, result);
            MonitorChecked?.Invoke(this, new MonitorCheckedEventArgs(monitor.Id, result, previousStatus));
            return result;
        }
        finally
        {
            _probeConcurrency.Release();
        }
    }

    private async Task<MonitorCheckResult> ProbeHttpAsync(string target, CancellationToken ct)
    {
        var url = NormalizeHttpUrl(target);
        if (string.IsNullOrEmpty(url))
        {
            return new MonitorCheckResult
            {
                Status = CheckStatus.Down,
                StatusBadge = "URL invalide",
                CheckedAt = DateTime.Now
            };
        }

        var sw = Stopwatch.StartNew();
        try
        {
            using var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeoutCts.CancelAfter(HttpTimeout);

            using var request = new HttpRequestMessage(HttpMethod.Get, url);
            using var response = await _httpClient
                .SendAsync(request, HttpCompletionOption.ResponseHeadersRead, timeoutCts.Token)
                .ConfigureAwait(false);
            sw.Stop();

            var code = (int)response.StatusCode;
            var isUp = code is >= 200 and <= 399;
            var badge = isUp ? $"{code} OK" : $"{code} KO";

            return new MonitorCheckResult
            {
                Status = isUp ? CheckStatus.Up : CheckStatus.Down,
                LatencyMs = sw.ElapsedMilliseconds,
                StatusBadge = badge,
                CheckedAt = DateTime.Now
            };
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            return new MonitorCheckResult
            {
                Status = CheckStatus.Down,
                StatusBadge = "Timeout",
                CheckedAt = DateTime.Now
            };
        }
        catch
        {
            return new MonitorCheckResult
            {
                Status = CheckStatus.Down,
                StatusBadge = "Hors ligne",
                CheckedAt = DateTime.Now
            };
        }
    }

    private async Task<MonitorCheckResult> ProbeHealthApiAsync(string target, CancellationToken ct)
    {
        var url = NormalizeHttpUrl(target);
        if (string.IsNullOrEmpty(url))
        {
            return new MonitorCheckResult
            {
                Status = CheckStatus.Down,
                StatusBadge = "URL invalide",
                CheckedAt = DateTime.Now
            };
        }

        var sw = Stopwatch.StartNew();
        try
        {
            using var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeoutCts.CancelAfter(HttpTimeout);

            using var request = new HttpRequestMessage(HttpMethod.Get, url);
            request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));

            using var response = await _httpClient
                .SendAsync(request, HttpCompletionOption.ResponseContentRead, timeoutCts.Token)
                .ConfigureAwait(false);
            var body = await response.Content.ReadAsStringAsync(timeoutCts.Token).ConfigureAwait(false);
            sw.Stop();

            return ParseHealthApiPayload((int)response.StatusCode, body, sw.ElapsedMilliseconds);
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            return new MonitorCheckResult
            {
                Status = CheckStatus.Down,
                StatusBadge = "Timeout",
                CheckedAt = DateTime.Now
            };
        }
        catch
        {
            return new MonitorCheckResult
            {
                Status = CheckStatus.Down,
                StatusBadge = "Hors ligne",
                CheckedAt = DateTime.Now
            };
        }
    }

    /// <summary>
    /// Analyse tolérante d'une réponse /api/health (JSON varié ou texte brut) sans jamais lever d'exception.
    /// </summary>
    public static MonitorCheckResult ParseHealthApiPayload(int httpStatusCode, string? rawBody, long latencyMs)
    {
        var isHttp2xx = httpStatusCode is >= 200 and <= 299;
        var body = (rawBody ?? string.Empty).Trim();
        var details = new List<HealthDetailItem>();
        var summaryParts = new List<string>();

        if (!string.IsNullOrEmpty(body) && (body.StartsWith('{') || body.StartsWith('[')))
        {
            try
            {
                using var doc = JsonDocument.Parse(body);
                if (doc.RootElement.ValueKind == JsonValueKind.Object)
                {
                    var root = doc.RootElement;
                    CheckStatus? parsedStatus = null;

                    if (TryGetPropertyIgnoreCase(root, out var statusElem, "status", "state", "health", "overallStatus"))
                    {
                        parsedStatus = InterpretHealthToken(ExtractScalarText(statusElem));
                    }

                    if (TryGetPropertyIgnoreCase(root, out var versionElem, "version", "appVersion", "release"))
                    {
                        var ver = ExtractScalarText(versionElem);
                        if (!string.IsNullOrWhiteSpace(ver))
                        {
                            summaryParts.Add(ver.StartsWith('v') || ver.StartsWith('V') ? ver : $"v{ver}");
                        }
                    }

                    if (TryGetPropertyIgnoreCase(root, out var uptimeElem, "uptime", "uptimeSeconds", "uptime_seconds"))
                    {
                        var formattedUptime = FormatUptimeToken(uptimeElem);
                        if (!string.IsNullOrWhiteSpace(formattedUptime))
                        {
                            summaryParts.Add($"Uptime {formattedUptime}");
                        }
                    }

                    if (TryGetPropertyIgnoreCase(root, out var messageElem, "message", "summary", "description"))
                    {
                        var msg = ExtractScalarText(messageElem);
                        if (!string.IsNullOrWhiteSpace(msg))
                        {
                            summaryParts.Add(msg.Length > 48 ? msg[..45] + "..." : msg);
                        }
                    }

                    if (TryGetPropertyIgnoreCase(root, out var checksElem, "checks", "services", "components", "details", "entries"))
                    {
                        ExtractSubChecks(checksElem, details);
                    }

                    // Ajoute jusqu'à 2 sous-contrôles courts dans le résumé si de la place reste
                    foreach (var check in details.Take(2))
                    {
                        if (summaryParts.Count < 3)
                        {
                            summaryParts.Add($"{check.Name} {check.Status}");
                        }
                    }

                    CheckStatus finalStatus;
                    if (!isHttp2xx)
                    {
                        finalStatus = parsedStatus == CheckStatus.Degraded
                            ? CheckStatus.Degraded
                            : CheckStatus.Down;
                    }
                    else if (parsedStatus.HasValue)
                    {
                        finalStatus = parsedStatus.Value;
                    }
                    else if (details.Any(d => d.Level == CheckStatus.Down))
                    {
                        finalStatus = CheckStatus.Down;
                    }
                    else if (details.Any(d => d.Level == CheckStatus.Degraded))
                    {
                        finalStatus = CheckStatus.Degraded;
                    }
                    else
                    {
                        finalStatus = CheckStatus.Up;
                    }

                    var badge = finalStatus switch
                    {
                        CheckStatus.Up => "Healthy",
                        CheckStatus.Degraded => "Degraded",
                        CheckStatus.Down => isHttp2xx ? "Unhealthy" : $"{httpStatusCode} KO",
                        _ => "En attente"
                    };

                    return new MonitorCheckResult
                    {
                        Status = finalStatus,
                        LatencyMs = latencyMs,
                        StatusBadge = badge,
                        HealthSummary = string.Join(" · ", summaryParts),
                        HealthDetails = details,
                        CheckedAt = DateTime.Now
                    };
                }
            }
            catch
            {
                // JSON malformé : repli propre sur l'analyse texte brut
            }
        }

        // Repli texte brut ou réponse vide
        var lower = body.ToLowerInvariant();
        CheckStatus fallbackStatus;
        if (!isHttp2xx)
        {
            fallbackStatus = lower.Contains("degraded") ? CheckStatus.Degraded : CheckStatus.Down;
        }
        else if (lower.Contains("unhealthy") || lower.Contains("error") || lower.Contains("down") || lower.Contains("fail"))
        {
            fallbackStatus = CheckStatus.Down;
        }
        else if (lower.Contains("degraded") || lower.Contains("warning"))
        {
            fallbackStatus = CheckStatus.Degraded;
        }
        else
        {
            fallbackStatus = CheckStatus.Up;
        }

        var fallbackBadge = fallbackStatus switch
        {
            CheckStatus.Up => "Healthy",
            CheckStatus.Degraded => "Degraded",
            CheckStatus.Down => isHttp2xx ? "Unhealthy" : $"{httpStatusCode} KO",
            _ => "En attente"
        };

        return new MonitorCheckResult
        {
            Status = fallbackStatus,
            LatencyMs = latencyMs,
            StatusBadge = fallbackBadge,
            HealthSummary = body.Length is > 0 and <= 60 ? body : string.Empty,
            HealthDetails = details,
            CheckedAt = DateTime.Now
        };
    }

    private async Task<MonitorCheckResult> ProbePingAsync(string target, CancellationToken ct)
    {
        var host = ExtractHostOnly(target);
        if (string.IsNullOrWhiteSpace(host))
        {
            return new MonitorCheckResult
            {
                Status = CheckStatus.Down,
                StatusBadge = "Hôte invalide",
                CheckedAt = DateTime.Now
            };
        }

        try
        {
            using var ping = new Ping();
            var reply = await ping
                .SendPingAsync(host, (int)PingTcpTimeout.TotalMilliseconds)
                .WaitAsync(ct)
                .ConfigureAwait(false);

            if (reply.Status == IPStatus.Success)
            {
                return new MonitorCheckResult
                {
                    Status = CheckStatus.Up,
                    LatencyMs = reply.RoundtripTime,
                    StatusBadge = "En ligne",
                    CheckedAt = DateTime.Now
                };
            }

            return new MonitorCheckResult
            {
                Status = CheckStatus.Down,
                StatusBadge = reply.Status == IPStatus.TimedOut ? "Timeout" : "Hors ligne",
                CheckedAt = DateTime.Now
            };
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            return new MonitorCheckResult
            {
                Status = CheckStatus.Down,
                StatusBadge = "Timeout",
                CheckedAt = DateTime.Now
            };
        }
        catch
        {
            return new MonitorCheckResult
            {
                Status = CheckStatus.Down,
                StatusBadge = "Hors ligne",
                CheckedAt = DateTime.Now
            };
        }
    }

    private async Task<MonitorCheckResult> ProbeTcpAsync(string target, CancellationToken ct)
    {
        if (!TryParseHostAndPort(target, out var host, out var port))
        {
            return new MonitorCheckResult
            {
                Status = CheckStatus.Down,
                StatusBadge = "Format hôte:port",
                CheckedAt = DateTime.Now
            };
        }

        var sw = Stopwatch.StartNew();
        try
        {
            using var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeoutCts.CancelAfter(PingTcpTimeout);

            using var client = new TcpClient();
            await client.ConnectAsync(host, port, timeoutCts.Token).ConfigureAwait(false);
            sw.Stop();

            return new MonitorCheckResult
            {
                Status = CheckStatus.Up,
                LatencyMs = sw.ElapsedMilliseconds,
                StatusBadge = $"Port {port} OK",
                CheckedAt = DateTime.Now
            };
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            return new MonitorCheckResult
            {
                Status = CheckStatus.Down,
                StatusBadge = "Timeout",
                CheckedAt = DateTime.Now
            };
        }
        catch
        {
            return new MonitorCheckResult
            {
                Status = CheckStatus.Down,
                StatusBadge = "Hors ligne",
                CheckedAt = DateTime.Now
            };
        }
    }

    private void EmitTransitionAlertIfNeeded(
        MonitorConfig monitor,
        CheckStatus previousStatus,
        MonitorCheckResult current)
    {
        if (!monitor.NotifyOnDown || !_settingsService.CurrentSettings.NotifyOnMonitorDown)
        {
            return;
        }

        if (previousStatus == current.Status)
        {
            return;
        }

        // Premier relevé nominal : ne spamme pas le journal
        if (previousStatus == CheckStatus.Pending && current.Status == CheckStatus.Up)
        {
            return;
        }

        switch (current.Status)
        {
            case CheckStatus.Down:
                _alertService.AddCritical(
                    $"Cible « {monitor.Name} » ({monitor.Target}) hors ligne — {current.StatusBadge}.",
                    "Supervision");
                break;

            case CheckStatus.Degraded:
                var detail = string.IsNullOrWhiteSpace(current.HealthSummary)
                    ? current.StatusBadge
                    : $"{current.StatusBadge} ({current.HealthSummary})";
                _alertService.AddWarning(
                    $"Cible « {monitor.Name} » en état dégradé — {detail}.",
                    "Supervision");
                break;

            case CheckStatus.Up when previousStatus is CheckStatus.Down or CheckStatus.Degraded:
                var latency = current.LatencyMs.HasValue ? $" ({current.LatencyMs.Value} ms)" : string.Empty;
                _alertService.AddInfo(
                    $"Cible « {monitor.Name} » de nouveau opérationnelle — {current.StatusBadge}{latency}.",
                    "Supervision");
                break;
        }
    }

    private void OnSettingsChanged(object? sender, AppSettings settings)
    {
        lock (_syncRoot)
        {
            foreach (var monitor in _monitors)
            {
                monitor.IntervalSeconds = settings.UptimeCheckIntervalSeconds;
            }

            SaveToDiskLocked();
        }
    }

    private void LoadFromDisk()
    {
        lock (_syncRoot)
        {
            _monitors.Clear();
            _lastStatuses.Clear();
            _histories.Clear();
            _nextCheckUtc.Clear();

            try
            {
                if (File.Exists(MonitorsFilePath))
                {
                    var json = File.ReadAllText(MonitorsFilePath, Encoding.UTF8);
                    var loaded = JsonSerializer.Deserialize<List<MonitorConfig>>(json, JsonOptions);
                    if (loaded is not null)
                    {
                        foreach (var item in loaded)
                        {
                            item.Normalize();
                            if (!string.IsNullOrWhiteSpace(item.Name) && !string.IsNullOrWhiteSpace(item.Target))
                            {
                                _monitors.Add(item);
                                _lastStatuses[item.Id] = CheckStatus.Pending;
                                _histories[item.Id] = CreateEmptyHistory();
                                _nextCheckUtc[item.Id] = DateTime.UtcNow;
                            }
                        }
                    }
                }
            }
            catch
            {
                // Fichier absent ou corrompu : démarre proprement avec une liste vide
            }
        }
    }

    private void SaveToDiskLocked()
    {
        try
        {
            var dir = Path.GetDirectoryName(MonitorsFilePath);
            if (!string.IsNullOrWhiteSpace(dir))
            {
                Directory.CreateDirectory(dir);
            }

            var json = JsonSerializer.Serialize(_monitors, JsonOptions);
            File.WriteAllText(MonitorsFilePath, json, Encoding.UTF8);
        }
        catch
        {
            // Ignore erreur disque ponctuelle
        }
    }

    private static List<MonitorHistoryEntry> CreateEmptyHistory() =>
        Enumerable.Range(0, MonitorItem.MaxHistoryCount)
            .Select(_ => new MonitorHistoryEntry())
            .ToList();

    private static bool TryGetPropertyIgnoreCase(
        JsonElement obj,
        out JsonElement value,
        params string[] names)
    {
        if (obj.ValueKind == JsonValueKind.Object)
        {
            foreach (var prop in obj.EnumerateObject())
            {
                foreach (var name in names)
                {
                    if (string.Equals(prop.Name, name, StringComparison.OrdinalIgnoreCase))
                    {
                        value = prop.Value;
                        return true;
                    }
                }
            }
        }

        value = default;
        return false;
    }

    private static string ExtractScalarText(JsonElement elem) => elem.ValueKind switch
    {
        JsonValueKind.String => (elem.GetString() ?? string.Empty).Trim(),
        JsonValueKind.Number => elem.ToString(),
        JsonValueKind.True => "ok",
        JsonValueKind.False => "error",
        _ => string.Empty
    };

    private static CheckStatus? InterpretHealthToken(string token)
    {
        var normalized = (token ?? string.Empty).Trim().ToLowerInvariant();
        if (string.IsNullOrEmpty(normalized))
        {
            return null;
        }

        return normalized switch
        {
            "ok" or "healthy" or "up" or "pass" or "passed" or "online" or "true" => CheckStatus.Up,
            "degraded" or "warning" or "warn" or "partial" => CheckStatus.Degraded,
            "error" or "unhealthy" or "down" or "fail" or "failed" or "critical" or "offline" or "false" => CheckStatus.Down,
            _ => null
        };
    }

    private static string FormatUptimeToken(JsonElement elem)
    {
        if (elem.ValueKind == JsonValueKind.String)
        {
            return (elem.GetString() ?? string.Empty).Trim();
        }

        if (elem.ValueKind == JsonValueKind.Number && elem.TryGetDouble(out var seconds) && seconds >= 0)
        {
            var span = TimeSpan.FromSeconds(seconds);
            if (span.TotalDays >= 1)
            {
                return $"{(int)span.TotalDays}j";
            }

            if (span.TotalHours >= 1)
            {
                return $"{(int)span.TotalHours}h";
            }

            return $"{Math.Max(1, (int)span.TotalMinutes)}m";
        }

        return string.Empty;
    }

    private static void ExtractSubChecks(JsonElement checksElem, List<HealthDetailItem> output)
    {
        if (checksElem.ValueKind == JsonValueKind.Object)
        {
            foreach (var prop in checksElem.EnumerateObject())
            {
                string rawStatus;
                if (prop.Value.ValueKind == JsonValueKind.Object)
                {
                    rawStatus = TryGetPropertyIgnoreCase(prop.Value, out var innerStatus, "status", "state", "health")
                        ? ExtractScalarText(innerStatus)
                        : "OK";
                }
                else
                {
                    rawStatus = ExtractScalarText(prop.Value);
                }

                var level = InterpretHealthToken(rawStatus) ?? CheckStatus.Pending;
                output.Add(new HealthDetailItem
                {
                    Name = prop.Name,
                    Status = string.IsNullOrWhiteSpace(rawStatus) ? "N/D" : rawStatus.ToUpperInvariant(),
                    Level = level
                });
            }
        }
        else if (checksElem.ValueKind == JsonValueKind.Array)
        {
            foreach (var entry in checksElem.EnumerateArray())
            {
                if (entry.ValueKind != JsonValueKind.Object)
                {
                    continue;
                }

                var name = TryGetPropertyIgnoreCase(entry, out var nameElem, "name", "component", "service", "key")
                    ? ExtractScalarText(nameElem)
                    : "Service";
                var status = TryGetPropertyIgnoreCase(entry, out var statusElem, "status", "state", "health")
                    ? ExtractScalarText(statusElem)
                    : "OK";
                var level = InterpretHealthToken(status) ?? CheckStatus.Pending;
                output.Add(new HealthDetailItem
                {
                    Name = string.IsNullOrWhiteSpace(name) ? "Service" : name,
                    Status = string.IsNullOrWhiteSpace(status) ? "N/D" : status.ToUpperInvariant(),
                    Level = level
                });
            }
        }
    }

    private static string NormalizeHttpUrl(string target)
    {
        var trimmed = (target ?? string.Empty).Trim();
        if (string.IsNullOrWhiteSpace(trimmed))
        {
            return string.Empty;
        }

        if (!trimmed.StartsWith("http://", StringComparison.OrdinalIgnoreCase)
            && !trimmed.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
        {
            trimmed = $"https://{trimmed}";
        }

        return Uri.TryCreate(trimmed, UriKind.Absolute, out var uri)
               && (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps)
            ? uri.ToString()
            : string.Empty;
    }

    private static string ExtractHostOnly(string target)
    {
        var trimmed = (target ?? string.Empty).Trim();
        if (Uri.TryCreate(trimmed, UriKind.Absolute, out var uri) && !string.IsNullOrWhiteSpace(uri.Host))
        {
            return uri.Host;
        }

        var colonIdx = trimmed.IndexOf(':');
        return colonIdx > 0 ? trimmed[..colonIdx].Trim() : trimmed;
    }

    private static bool TryParseHostAndPort(string target, out string host, out int port)
    {
        host = string.Empty;
        port = 0;

        var trimmed = (target ?? string.Empty).Trim();
        var lastColon = trimmed.LastIndexOf(':');
        if (lastColon <= 0 || lastColon >= trimmed.Length - 1)
        {
            return false;
        }

        var hostPart = trimmed[..lastColon].Trim().Trim('[', ']');
        var portPart = trimmed[(lastColon + 1)..].Trim();

        if (string.IsNullOrWhiteSpace(hostPart)
            || !int.TryParse(portPart, out var parsedPort)
            || parsedPort is < 1 or > 65535)
        {
            return false;
        }

        host = hostPart;
        port = parsedPort;
        return true;
    }

    private static byte[]? ParseMacAddress(string? mac)
    {
        if (string.IsNullOrWhiteSpace(mac))
        {
            return null;
        }

        var hex = new string(mac.Where(Uri.IsHexDigit).ToArray());
        if (hex.Length != 12)
        {
            return null;
        }

        var bytes = new byte[6];
        for (var i = 0; i < 6; i++)
        {
            bytes[i] = Convert.ToByte(hex.Substring(i * 2, 2), 16);
        }

        return bytes;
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
        _httpClient.Dispose();
        _probeConcurrency.Dispose();
    }
}
