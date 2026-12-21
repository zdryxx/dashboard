using System.Diagnostics;
using System.Globalization;
using System.Net.NetworkInformation;
using MonDashboard.Models;

namespace MonDashboard.Services;

public interface INetworkService : IDisposable
{
    NetworkMetrics LatestMetrics { get; }

    event EventHandler<NetworkMetrics>? MetricsUpdated;

    void Start();
    void Stop();
}

public sealed class NetworkService : INetworkService
{
    private const int PingTimeoutMs = 1500;
    private const int SlidingPingWindowSize = 20;
    private const double PacketLossWarningThreshold = 10.0;
    private const int ConsecutiveFailureWarningThreshold = 3;
    private static readonly CultureInfo FrenchCulture = CultureInfo.GetCultureInfo("fr-FR");

    public static string FormatSpeed(double mbps)
    {
        if (double.IsNaN(mbps) || double.IsInfinity(mbps) || mbps <= 0.0005)
        {
            return "0 Kbps";
        }

        if (mbps < 1.0)
        {
            var kbps = (int)Math.Round(mbps * 1000.0, MidpointRounding.AwayFromZero);
            if (kbps <= 0)
            {
                return "0 Kbps";
            }

            return kbps >= 1000
                ? $"1{FrenchCulture.NumberFormat.NumberDecimalSeparator}00 Mbps"
                : $"{kbps} Kbps";
        }

        return $"{mbps.ToString("F2", FrenchCulture)} Mbps";
    }

    private readonly IAlertService _alertService;
    private readonly ISettingsService _settingsService;
    private readonly object _syncRoot = new();
    private readonly Queue<bool> _pingHistory = new(SlidingPingWindowSize);

    private string _pingTargetHost;
    private CancellationTokenSource? _cts;
    private Task? _bandwidthTask;
    private Task? _pingTask;
    private bool _isDisposed;

    private double _downloadMbps;
    private double _uploadMbps;
    private double? _latestPingMs;
    private double _packetLossPercent;
    private int _consecutivePingFailures;
    private bool _isOnline = true;
    private string _adapterName = "Interface active";

    // Anti-spam sur les alertes réseau (réinitialisé dès le retour à la normale)
    private bool _packetLossAlertActive;
    private bool _consecutiveFailureAlertActive;

    public NetworkMetrics LatestMetrics { get; private set; } = new();

    public event EventHandler<NetworkMetrics>? MetricsUpdated;

    public NetworkService(IAlertService alertService, ISettingsService settingsService)
    {
        _alertService = alertService;
        _settingsService = settingsService;
        _pingTargetHost = _settingsService.CurrentSettings.PingTargetHost;
        _settingsService.SettingsChanged += OnSettingsChanged;
    }

    private void OnSettingsChanged(object? sender, AppSettings settings)
    {
        var nextHost = string.IsNullOrWhiteSpace(settings.PingTargetHost)
            ? "1.1.1.1"
            : settings.PingTargetHost.Trim();

        lock (_syncRoot)
        {
            if (!string.Equals(_pingTargetHost, nextHost, StringComparison.OrdinalIgnoreCase))
            {
                _pingTargetHost = nextHost;
                _pingHistory.Clear();
                _consecutivePingFailures = 0;
                _packetLossPercent = 0;
                _packetLossAlertActive = false;
                _consecutiveFailureAlertActive = false;
            }
        }
    }

    public void Start()
    {
        lock (_syncRoot)
        {
            if (_isDisposed || _bandwidthTask is not null)
            {
                return;
            }

            _cts = new CancellationTokenSource();
            var token = _cts.Token;

            _bandwidthTask = Task.Run(() => RunBandwidthLoopAsync(token), token);
            _pingTask = Task.Run(() => RunPingLoopAsync(token), token);
        }
    }

    public void Stop()
    {
        CancellationTokenSource? ctsToCancel;
        lock (_syncRoot)
        {
            ctsToCancel = _cts;
            _cts = null;
            _bandwidthTask = null;
            _pingTask = null;
        }

        if (ctsToCancel is not null)
        {
            try
            {
                ctsToCancel.Cancel();
            }
            catch
            {
                // Arrêt propre
            }
            finally
            {
                ctsToCancel.Dispose();
            }
        }
    }

    private async Task RunBandwidthLoopAsync(CancellationToken cancellationToken)
    {
        var (prevRx, prevTx, adapterName) = ReadActiveInterfaceTotals();
        var stopwatch = Stopwatch.StartNew();

        lock (_syncRoot)
        {
            _adapterName = adapterName;
        }

        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(1));
        try
        {
            while (await timer.WaitForNextTickAsync(cancellationToken).ConfigureAwait(false))
            {
                var elapsedSeconds = Math.Max(0.2, stopwatch.Elapsed.TotalSeconds);
                stopwatch.Restart();

                var (currRx, currTx, activeName) = ReadActiveInterfaceTotals();

                var deltaRx = Math.Max(0L, currRx - prevRx);
                var deltaTx = Math.Max(0L, currTx - prevTx);
                prevRx = currRx;
                prevTx = currTx;

                var downMbps = deltaRx * 8.0 / elapsedSeconds / 1_000_000.0;
                var upMbps = deltaTx * 8.0 / elapsedSeconds / 1_000_000.0;

                NetworkMetrics snapshot;
                lock (_syncRoot)
                {
                    _adapterName = activeName;
                    _downloadMbps = Math.Round(downMbps, 4);
                    _uploadMbps = Math.Round(upMbps, 4);
                    snapshot = CreateSnapshotLocked();
                }

                LatestMetrics = snapshot;
                MetricsUpdated?.Invoke(this, snapshot);
            }
        }
        catch (OperationCanceledException)
        {
            // Arrêt normal
        }
    }

    private async Task RunPingLoopAsync(CancellationToken cancellationToken)
    {
        using var ping = new Ping();

        // Premier ping immédiat au démarrage
        await ExecuteSinglePingAsync(ping, cancellationToken).ConfigureAwait(false);

        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(2));
        try
        {
            while (await timer.WaitForNextTickAsync(cancellationToken).ConfigureAwait(false))
            {
                await ExecuteSinglePingAsync(ping, cancellationToken).ConfigureAwait(false);
            }
        }
        catch (OperationCanceledException)
        {
            // Arrêt normal
        }
    }

    private async Task ExecuteSinglePingAsync(Ping ping, CancellationToken cancellationToken)
    {
        string targetHost;
        lock (_syncRoot)
        {
            targetHost = _pingTargetHost;
        }

        bool succeeded = false;
        double? roundtripMs = null;

        try
        {
            var reply = await ping.SendPingAsync(targetHost, PingTimeoutMs).ConfigureAwait(false);
            if (cancellationToken.IsCancellationRequested)
            {
                return;
            }

            if (reply.Status == IPStatus.Success)
            {
                succeeded = true;
                roundtripMs = reply.RoundtripTime;
            }
        }
        catch
        {
            succeeded = false;
        }

        NetworkMetrics snapshot;
        bool triggerConsecutiveAlert = false;
        bool triggerLossAlert = false;
        double lossForAlert = 0;

        lock (_syncRoot)
        {
            if (_pingHistory.Count >= SlidingPingWindowSize)
            {
                _pingHistory.Dequeue();
            }

            _pingHistory.Enqueue(succeeded);

            var failedCount = _pingHistory.Count(ok => !ok);
            _packetLossPercent = Math.Round(failedCount * 100.0 / _pingHistory.Count, 1);

            if (succeeded)
            {
                _latestPingMs = roundtripMs;
                _consecutivePingFailures = 0;
                _isOnline = true;
                _consecutiveFailureAlertActive = false;
            }
            else
            {
                _latestPingMs = null;
                _consecutivePingFailures++;
                if (_consecutivePingFailures >= ConsecutiveFailureWarningThreshold)
                {
                    _isOnline = false;
                    if (!_consecutiveFailureAlertActive)
                    {
                        _consecutiveFailureAlertActive = true;
                        triggerConsecutiveAlert = true;
                    }
                }
            }

            if (_pingHistory.Count >= 5 && _packetLossPercent > PacketLossWarningThreshold)
            {
                if (!_packetLossAlertActive)
                {
                    _packetLossAlertActive = true;
                    triggerLossAlert = true;
                    lossForAlert = _packetLossPercent;
                }
            }
            else if (_packetLossPercent <= 5.0)
            {
                _packetLossAlertActive = false;
            }

            snapshot = CreateSnapshotLocked();
        }

        if (triggerConsecutiveAlert)
        {
            _alertService.AddWarning(
                $"Connexion instable : {ConsecutiveFailureWarningThreshold} échecs de ping consécutifs vers {targetHost}.",
                "Réseau");
        }

        if (triggerLossAlert)
        {
            _alertService.AddWarning(
                $"Perte de paquets élevée vers {targetHost} : {lossForAlert:F1} % sur les {SlidingPingWindowSize} derniers pings.",
                "Réseau");
        }

        LatestMetrics = snapshot;
        MetricsUpdated?.Invoke(this, snapshot);
    }

    private static (long BytesReceived, long BytesSent, string AdapterName) ReadActiveInterfaceTotals()
    {
        try
        {
            var interfaces = NetworkInterface.GetAllNetworkInterfaces()
                .Where(ni =>
                    ni.OperationalStatus == OperationalStatus.Up
                    && ni.NetworkInterfaceType != NetworkInterfaceType.Loopback
                    && ni.NetworkInterfaceType != NetworkInterfaceType.Tunnel)
                .ToArray();

            long totalRx = 0;
            long totalTx = 0;
            string primaryName = "Aucune interface active";
            long maxTraffic = -1;

            foreach (var ni in interfaces)
            {
                try
                {
                    var stats = ni.GetIPv4Statistics();
                    totalRx += stats.BytesReceived;
                    totalTx += stats.BytesSent;

                    var combined = stats.BytesReceived + stats.BytesSent;
                    if (combined > maxTraffic)
                    {
                        maxTraffic = combined;
                        primaryName = ni.Name;
                    }
                }
                catch
                {
                    // Ignore les adaptateurs virtuels sans statistiques IPv4
                }
            }

            return (totalRx, totalTx, primaryName);
        }
        catch
        {
            return (0, 0, "Interface réseau");
        }
    }

    private NetworkMetrics CreateSnapshotLocked() => new()
    {
        Timestamp = DateTime.Now,
        AdapterName = _adapterName,
        PingTarget = _pingTargetHost,
        DownloadMbps = _downloadMbps,
        UploadMbps = _uploadMbps,
        PingMs = _latestPingMs,
        PacketLossPercent = _packetLossPercent,
        ConsecutivePingFailures = _consecutivePingFailures,
        IsOnline = _isOnline
    };

    public void Dispose()
    {
        if (_isDisposed)
        {
            return;
        }

        _isDisposed = true;
        _settingsService.SettingsChanged -= OnSettingsChanged;
        Stop();
    }
}
