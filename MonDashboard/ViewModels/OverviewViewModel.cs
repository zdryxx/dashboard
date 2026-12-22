using System.Collections.ObjectModel;
using System.Windows;
using System.Windows.Media;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using LiveChartsCore;
using LiveChartsCore.SkiaSharpView;
using LiveChartsCore.SkiaSharpView.Painting;
using MonDashboard.Models;
using MonDashboard.Services;
using SkiaSharp;

namespace MonDashboard.ViewModels;

public partial class OverviewViewModel : ObservableObject
{
    private const int BandwidthHistoryLength = 30;
    private const int PingHistoryLength = 20;

    private readonly IAlertService _alertService;
    private readonly IHardwareService _hardwareService;
    private readonly INetworkService _networkService;
    private readonly ISettingsService _settingsService;
    private readonly IThemeService _themeService;
    private readonly IUptimeService _uptimeService;

    private readonly ObservableCollection<double> _downloadValues = new();
    private readonly ObservableCollection<double> _uploadValues = new();
    private readonly ObservableCollection<double> _pingValues = new();
    private readonly LineSeries<double> _downloadSeries;
    private readonly LineSeries<double> _uploadSeries;
    private readonly LineSeries<double> _pingSeries;

    private int _testAlertCounter;
    private DateTime _lastPingSampleTimestamp = DateTime.MinValue;

    // Ligne 1 : CPU / RAM / GPU
    [ObservableProperty]
    private string _cpuName = "Processeur";

    [ObservableProperty]
    private double _cpuUsagePercent;

    [ObservableProperty]
    private string _cpuTemperatureText = "-- °C";

    [ObservableProperty]
    private string _cpuAccentHex = "#60CDFF";

    [ObservableProperty]
    private double _ramUsagePercent;

    [ObservableProperty]
    private string _ramDetailText = "-- Go / -- Go";

    [ObservableProperty]
    private string _ramAccentHex = "#60CDFF";

    [ObservableProperty]
    private string _gpuName = "Carte graphique";

    [ObservableProperty]
    private double _gpuUsagePercent;

    [ObservableProperty]
    private string _gpuTemperatureText = "-- °C";

    [ObservableProperty]
    private string _gpuAccentHex = "#60CDFF";

    // Ligne 2 : Réseau & Latence
    [ObservableProperty]
    private string _networkAdapterName = "Interface active";

    [ObservableProperty]
    private string _downloadText = "0 Kbps";

    [ObservableProperty]
    private string _uploadText = "0 Kbps";

    [ObservableProperty]
    private string _pingText = "-- ms";

    [ObservableProperty]
    private string _packetLossText = "0.0 %";

    [ObservableProperty]
    private string _packetLossColorHex = "#22C55E";

    [ObservableProperty]
    private string _networkStatusText = "En ligne (1.1.1.1)";

    // Ligne 3 : Disques locaux & SMART
    [ObservableProperty]
    private bool _hasNoDisks = true;

    [ObservableProperty]
    private int _generatedTestAlertsCount;

    // --- Personnalisation de l'Accueil (Étapes 10 & 11) ---
    [ObservableProperty]
    private bool _isFuturisticStyle;

    public bool IsWindows11Style => !IsFuturisticStyle;

    [ObservableProperty]
    private Geometry? _cpuGaugeGeometry;

    [ObservableProperty]
    private Geometry? _ramGaugeGeometry;

    [ObservableProperty]
    private Geometry? _gpuGaugeGeometry;

    [ObservableProperty]
    private bool _compactMode;

    [ObservableProperty]
    private bool _showCpuCard = true;

    [ObservableProperty]
    private bool _showRamCard = true;

    [ObservableProperty]
    private bool _showGpuCard = true;

    [ObservableProperty]
    private bool _showNetworkCard = true;

    [ObservableProperty]
    private bool _showLatencyCard = true;

    [ObservableProperty]
    private bool _showStorageCard = true;

    [ObservableProperty]
    private bool _showSupervisionCard = true;

    // --- Mini-carte Supervision (Étape 13) ---
    [ObservableProperty]
    private string _supervisionSummaryText = "Aucune cible configurée";

    [ObservableProperty]
    private string _supervisionStatusDotHex = "#6B7280";

    [ObservableProperty]
    private string _supervisionLatencyText = "—";

    [ObservableProperty]
    private string _supervisionPrimaryTargetText = "Cliquez pour ouvrir la Supervision";

    public bool ShowHardwareRow => ShowCpuCard || ShowRamCard || ShowGpuCard;

    public int HardwareRowColumns => Math.Max(1, (ShowCpuCard ? 1 : 0) + (ShowRamCard ? 1 : 0) + (ShowGpuCard ? 1 : 0));

    public bool ShowNetworkRow => ShowNetworkCard || ShowLatencyCard;

    public GridLength NetworkColumnWidth => ShowNetworkCard
        ? new GridLength(1.65, GridUnitType.Star)
        : new GridLength(0);

    public GridLength NetworkGapWidth => ShowNetworkCard && ShowLatencyCard
        ? new GridLength(CompactMode ? 8 : 12)
        : new GridLength(0);

    public GridLength LatencyColumnWidth => ShowLatencyCard
        ? new GridLength(1, GridUnitType.Star)
        : new GridLength(0);

    public Thickness HeaderMargin => CompactMode ? new Thickness(0, 0, 0, 12) : new Thickness(0, 0, 0, 20);

    public Thickness SectionMargin => CompactMode ? new Thickness(0, 0, 0, 10) : new Thickness(0, 0, 0, 16);

    public Thickness CardPadding => CompactMode ? new Thickness(12) : new Thickness(18);

    public Thickness CardSideMargin => CompactMode ? new Thickness(3, 0, 3, 0) : new Thickness(4, 0, 4, 0);

    public Thickness DiskItemPadding => CompactMode ? new Thickness(10) : new Thickness(14);

    public Thickness DiskItemMargin => CompactMode ? new Thickness(0, 0, 0, 6) : new Thickness(0, 0, 0, 10);

    public double MetricValueFontSize => CompactMode ? 22 : 28;

    public double GaugeSize => CompactMode ? 54 : 66;

    public double NetworkChartHeight => CompactMode ? 150 : 195;

    public double PingChartHeight => CompactMode ? 115 : 150;

    public ObservableCollection<DiskInfo> Disks { get; } = new();

    public ISeries[] NetworkSeries { get; }

    public ISeries[] PingSeries { get; }

    public Axis[] HiddenXAxes { get; }

    public Axis[] NetworkYAxes { get; }

    public Axis[] PingYAxes { get; }

    public SolidColorPaint ChartTooltipTextPaint { get; } = new(SKColor.Parse("#F3F4F6"));

    public SolidColorPaint ChartTooltipBackgroundPaint { get; } = new(SKColor.Parse("#1F222A"));

    public OverviewViewModel(
        IAlertService alertService,
        IHardwareService hardwareService,
        INetworkService networkService,
        ISettingsService settingsService,
        IThemeService themeService,
        IUptimeService uptimeService)
    {
        _alertService = alertService;
        _hardwareService = hardwareService;
        _networkService = networkService;
        _settingsService = settingsService;
        _themeService = themeService;
        _uptimeService = uptimeService;

        for (var i = 0; i < BandwidthHistoryLength; i++)
        {
            _downloadValues.Add(0);
            _uploadValues.Add(0);
        }

        for (var i = 0; i < PingHistoryLength; i++)
        {
            _pingValues.Add(0);
        }

        _downloadSeries = new LineSeries<double>
        {
            Name = "Descendant",
            Values = _downloadValues,
            Stroke = new SolidColorPaint(SKColor.Parse("#60CDFF"), 2),
            Fill = new SolidColorPaint(SKColor.Parse("#60CDFF").WithAlpha(36)),
            GeometrySize = 0,
            LineSmoothness = 0.35,
            YToolTipLabelFormatter = point => NetworkService.FormatSpeed(point.Coordinate.PrimaryValue)
        };

        _uploadSeries = new LineSeries<double>
        {
            Name = "Montant",
            Values = _uploadValues,
            Stroke = new SolidColorPaint(SKColor.Parse("#34D399"), 2),
            Fill = new SolidColorPaint(SKColor.Parse("#34D399").WithAlpha(24)),
            GeometrySize = 0,
            LineSmoothness = 0.35,
            YToolTipLabelFormatter = point => NetworkService.FormatSpeed(point.Coordinate.PrimaryValue)
        };

        _pingSeries = new LineSeries<double>
        {
            Name = "Ping 1.1.1.1 (ms)",
            Values = _pingValues,
            Stroke = new SolidColorPaint(SKColor.Parse("#A78BFA"), 2),
            Fill = new SolidColorPaint(SKColor.Parse("#A78BFA").WithAlpha(32)),
            GeometrySize = 0,
            LineSmoothness = 0.25
        };

        NetworkSeries = new ISeries[] { _downloadSeries, _uploadSeries };
        PingSeries = new ISeries[] { _pingSeries };

        HiddenXAxes = new[]
        {
            new Axis
            {
                IsVisible = false,
                ShowSeparatorLines = false
            }
        };

        NetworkYAxes = new[]
        {
            new Axis
            {
                MinLimit = 0,
                LabelsPaint = new SolidColorPaint(SKColor.Parse("#9CA3AF")),
                SeparatorsPaint = new SolidColorPaint(SKColor.Parse("#2A2E37"), 1),
                TextSize = 11,
                Labeler = value => NetworkService.FormatSpeed(value)
            }
        };

        PingYAxes = new[]
        {
            new Axis
            {
                MinLimit = 0,
                LabelsPaint = new SolidColorPaint(SKColor.Parse("#9CA3AF")),
                SeparatorsPaint = new SolidColorPaint(SKColor.Parse("#2A2E37"), 1),
                TextSize = 11,
                Labeler = value => $"{value:F0} ms"
            }
        };

        _hardwareService.MetricsUpdated += OnHardwareMetricsUpdated;
        _networkService.MetricsUpdated += OnNetworkMetricsUpdated;
        _uptimeService.MonitorChecked += OnMonitorChecked;
        _uptimeService.MonitorsListChanged += OnMonitorsListChanged;
        _settingsService.SettingsChanged += (_, settings) => RunOnUiThread(() => ApplyAppearance(settings.Appearance));
        _themeService.AppearanceChanged += (_, appearance) => RunOnUiThread(() => ApplyAppearance(appearance));

        ApplyAppearance(_settingsService.CurrentSettings.Appearance);
        ApplyHardwareMetrics(_hardwareService.LatestMetrics);
        ApplyNetworkMetrics(_networkService.LatestMetrics, appendChartPoints: false);
        RefreshSupervisionSummary();
    }

    private void ApplyAppearance(AppearanceSettings? appearance)
    {
        if (appearance is null)
        {
            return;
        }

        IsFuturisticStyle = string.Equals(appearance.VisualStyle, "Futuristic", StringComparison.OrdinalIgnoreCase);
        CompactMode = appearance.CompactMode;
        ShowCpuCard = appearance.ShowCpuCard;
        ShowRamCard = appearance.ShowRamCard;
        ShowGpuCard = appearance.ShowGpuCard;
        ShowNetworkCard = appearance.ShowNetworkCard;
        ShowLatencyCard = appearance.ShowLatencyCard;
        ShowStorageCard = appearance.ShowStorageCard;
        ShowSupervisionCard = appearance.ShowSupervisionCard;

        UpdateChartVisualStyle(IsFuturisticStyle);

        OnPropertyChanged(nameof(IsWindows11Style));
        OnPropertyChanged(nameof(ShowHardwareRow));
        OnPropertyChanged(nameof(HardwareRowColumns));
        OnPropertyChanged(nameof(ShowNetworkRow));
        OnPropertyChanged(nameof(NetworkColumnWidth));
        OnPropertyChanged(nameof(NetworkGapWidth));
        OnPropertyChanged(nameof(LatencyColumnWidth));
        OnPropertyChanged(nameof(HeaderMargin));
        OnPropertyChanged(nameof(SectionMargin));
        OnPropertyChanged(nameof(CardPadding));
        OnPropertyChanged(nameof(CardSideMargin));
        OnPropertyChanged(nameof(DiskItemPadding));
        OnPropertyChanged(nameof(DiskItemMargin));
        OnPropertyChanged(nameof(MetricValueFontSize));
        OnPropertyChanged(nameof(GaugeSize));
        OnPropertyChanged(nameof(NetworkChartHeight));
        OnPropertyChanged(nameof(PingChartHeight));
    }

    private void UpdateChartVisualStyle(bool futuristic)
    {
        var downColor = SKColor.Parse("#60CDFF");
        var upColor = SKColor.Parse("#34D399");
        var pingColor = SKColor.Parse("#A78BFA");

        if (futuristic)
        {
            _downloadSeries.LineSmoothness = 0.65;
            _uploadSeries.LineSmoothness = 0.65;
            _pingSeries.LineSmoothness = 0.65;

            _downloadSeries.Fill = CreateVerticalFadePaint(downColor, 92);
            _uploadSeries.Fill = CreateVerticalFadePaint(upColor, 70);
            _pingSeries.Fill = CreateVerticalFadePaint(pingColor, 88);
        }
        else
        {
            _downloadSeries.LineSmoothness = 0.35;
            _uploadSeries.LineSmoothness = 0.35;
            _pingSeries.LineSmoothness = 0.25;

            _downloadSeries.Fill = new SolidColorPaint(downColor.WithAlpha(36));
            _uploadSeries.Fill = new SolidColorPaint(upColor.WithAlpha(24));
            _pingSeries.Fill = new SolidColorPaint(pingColor.WithAlpha(32));
        }
    }

    private static LinearGradientPaint CreateVerticalFadePaint(SKColor baseColor, byte topAlpha) =>
        new(
            new[] { baseColor.WithAlpha(topAlpha), baseColor.WithAlpha(0) },
            new SKPoint(0.5f, 0f),
            new SKPoint(0.5f, 1f));

    private static Geometry BuildGaugeArcGeometry(double percent)
    {
        var clamped = Math.Clamp(percent, 0, 100);
        if (clamped <= 0.1)
        {
            return Geometry.Empty;
        }

        // 359.5° max pour éviter la dégénérescence d'ArcSegment à 360° exact
        var angleDeg = Math.Min(359.5, clamped / 100.0 * 360.0);
        const double center = 34.0;
        const double radius = 27.0;

        var startAngleRad = -Math.PI / 2.0;
        var endAngleRad = startAngleRad + (angleDeg * Math.PI / 180.0);

        var startPoint = new Point(
            center + (radius * Math.Cos(startAngleRad)),
            center + (radius * Math.Sin(startAngleRad)));
        var endPoint = new Point(
            center + (radius * Math.Cos(endAngleRad)),
            center + (radius * Math.Sin(endAngleRad)));

        var figure = new PathFigure
        {
            StartPoint = startPoint,
            IsClosed = false,
            IsFilled = false
        };
        figure.Segments.Add(new ArcSegment
        {
            Point = endPoint,
            Size = new Size(radius, radius),
            IsLargeArc = angleDeg > 180.0,
            SweepDirection = SweepDirection.Clockwise
        });

        var geometry = new PathGeometry();
        geometry.Figures.Add(figure);
        geometry.Freeze();
        return geometry;
    }

    private void OnHardwareMetricsUpdated(object? sender, HardwareMetrics metrics)
    {
        RunOnUiThread(() => ApplyHardwareMetrics(metrics));
    }

    private void OnNetworkMetricsUpdated(object? sender, NetworkMetrics metrics)
    {
        RunOnUiThread(() => ApplyNetworkMetrics(metrics, appendChartPoints: true));
    }

    private void OnMonitorChecked(object? sender, MonitorCheckedEventArgs e)
    {
        RunOnUiThread(RefreshSupervisionSummary);
    }

    private void OnMonitorsListChanged(object? sender, EventArgs e)
    {
        RunOnUiThread(RefreshSupervisionSummary);
    }

    private void RefreshSupervisionSummary()
    {
        var monitors = _uptimeService.GetMonitors();
        if (monitors.Count == 0)
        {
            SupervisionSummaryText = "Aucune cible configurée";
            SupervisionStatusDotHex = "#6B7280";
            SupervisionLatencyText = "—";
            SupervisionPrimaryTargetText = "Cliquez pour ajouter une cible";
            return;
        }

        var upCount = 0;
        var degradedCount = 0;
        var downCount = 0;
        MonitorConfig? latestMeasuredTarget = null;
        MonitorCheckResult? latestMeasuredResult = null;

        foreach (var monitor in monitors)
        {
            var latest = _uptimeService.GetLatestResult(monitor.Id);
            var status = latest?.Status ?? CheckStatus.Pending;

            switch (status)
            {
                case CheckStatus.Up:
                    upCount++;
                    break;
                case CheckStatus.Degraded:
                    degradedCount++;
                    break;
                case CheckStatus.Down:
                    downCount++;
                    break;
            }

            if (latest?.LatencyMs is not null &&
                (latestMeasuredResult is null || latest.CheckedAt >= latestMeasuredResult.CheckedAt))
            {
                latestMeasuredResult = latest;
                latestMeasuredTarget = monitor;
            }
        }

        SupervisionStatusDotHex = downCount > 0
            ? "#EF4444"
            : degradedCount > 0
                ? "#F59E0B"
                : upCount > 0
                    ? "#22C55E"
                    : "#6B7280";

        SupervisionSummaryText = downCount > 0
            ? $"{upCount} / {monitors.Count} en ligne · {downCount} hors ligne"
            : degradedCount > 0
                ? $"{upCount} / {monitors.Count} en ligne · {degradedCount} dégradé(s)"
                : $"{upCount} / {monitors.Count} en ligne";

        if (latestMeasuredResult?.LatencyMs is long latencyMs && latestMeasuredTarget is not null)
        {
            SupervisionLatencyText = $"{latencyMs} ms";
            SupervisionPrimaryTargetText = $"{latestMeasuredTarget.Name} · Cliquer pour ouvrir";
        }
        else
        {
            SupervisionLatencyText = "—";
            SupervisionPrimaryTargetText = $"{monitors[0].Name} · En attente de mesure";
        }
    }

    [RelayCommand]
    private void OpenSupervision()
    {
        if (Application.Current?.MainWindow is MainWindow mainWindow)
        {
            mainWindow.NavigateToSupervision();
        }
    }

    private void ApplyHardwareMetrics(HardwareMetrics metrics)
    {
        CpuName = metrics.CpuName;
        CpuUsagePercent = Math.Round(metrics.CpuUsagePercent, 1);
        CpuGaugeGeometry = BuildGaugeArcGeometry(CpuUsagePercent);
        CpuTemperatureText = metrics.CpuTemperatureCelsius.HasValue
            ? $"{metrics.CpuTemperatureCelsius.Value:F0} °C"
            : "N/D";
        CpuAccentHex = metrics.CpuTemperatureCelsius > 85 ? "#F59E0B" : "#60CDFF";

        RamUsagePercent = Math.Round(metrics.RamUsagePercent, 1);
        RamGaugeGeometry = BuildGaugeArcGeometry(RamUsagePercent);
        RamDetailText = metrics.RamTotalGb > 0
            ? $"{metrics.RamUsedGb:F1} Go / {metrics.RamTotalGb:F1} Go"
            : "-- Go / -- Go";
        RamAccentHex = metrics.RamUsagePercent > 85 ? "#F59E0B" : "#60CDFF";

        GpuName = metrics.GpuName;
        GpuUsagePercent = Math.Round(metrics.GpuUsagePercent, 1);
        GpuGaugeGeometry = BuildGaugeArcGeometry(GpuUsagePercent);
        GpuTemperatureText = metrics.GpuTemperatureCelsius.HasValue
            ? $"{metrics.GpuTemperatureCelsius.Value:F0} °C"
            : "N/D";
        GpuAccentHex = metrics.GpuTemperatureCelsius > 85 ? "#F59E0B" : "#60CDFF";

        Disks.Clear();
        foreach (var disk in metrics.Disks)
        {
            Disks.Add(disk);
        }

        HasNoDisks = Disks.Count == 0;
    }

    private void ApplyNetworkMetrics(NetworkMetrics metrics, bool appendChartPoints)
    {
        NetworkAdapterName = metrics.AdapterName;
        DownloadText = NetworkService.FormatSpeed(metrics.DownloadMbps);
        UploadText = NetworkService.FormatSpeed(metrics.UploadMbps);
        PingText = metrics.PingMs.HasValue ? $"{metrics.PingMs.Value:F0} ms" : "Échec";
        PacketLossText = $"{metrics.PacketLossPercent:F1} %";

        PacketLossColorHex = metrics.PacketLossPercent > 10
            ? "#EF4444"
            : metrics.PacketLossPercent > 0
                ? "#F59E0B"
                : "#22C55E";

        NetworkStatusText = metrics.IsOnline
            ? $"En ligne ({metrics.PingTarget})"
            : $"Instable ({metrics.ConsecutivePingFailures} échecs)";

        if (!appendChartPoints)
        {
            return;
        }

        AppendRollingValue(_downloadValues, metrics.DownloadMbps, BandwidthHistoryLength);
        AppendRollingValue(_uploadValues, metrics.UploadMbps, BandwidthHistoryLength);

        if (metrics.Timestamp - _lastPingSampleTimestamp >= TimeSpan.FromSeconds(1.8))
        {
            _lastPingSampleTimestamp = metrics.Timestamp;
            AppendRollingValue(_pingValues, metrics.PingMs ?? 0, PingHistoryLength);
        }
    }

    private static void AppendRollingValue(
        ObservableCollection<double> collection,
        double value,
        int maxPoints)
    {
        collection.Add(Math.Round(value, 4));
        while (collection.Count > maxPoints)
        {
            collection.RemoveAt(0);
        }
    }

    private static void RunOnUiThread(Action action)
    {
        var dispatcher = Application.Current?.Dispatcher;
        if (dispatcher is null || dispatcher.CheckAccess())
        {
            action();
            return;
        }

        _ = dispatcher.InvokeAsync(action);
    }

    [RelayCommand]
    private void GenerateTestAlert()
    {
        _testAlertCounter++;
        GeneratedTestAlertsCount = _testAlertCounter;

        var sampleIndex = (_testAlertCounter - 1) % 3;
        switch (sampleIndex)
        {
            case 0:
                _alertService.AddInfo(
                    $"Test MVVM #{_testAlertCounter} — Communication AlertService opérationnelle.",
                    "Accueil");
                break;
            case 1:
                _alertService.AddWarning(
                    $"Test MVVM #{_testAlertCounter} — Latence réseau simulée élevée (84 ms sur 1.1.1.1).",
                    "Réseau");
                break;
            default:
                _alertService.AddCritical(
                    $"Test MVVM #{_testAlertCounter} — Seuil thermique simulé dépassé (CPU 91 °C / NVMe 72 °C).",
                    "Capteurs");
                break;
        }
    }

    [RelayCommand]
    private void GenerateSpecificAlert(string level)
    {
        _testAlertCounter++;
        GeneratedTestAlertsCount = _testAlertCounter;

        switch (level)
        {
            case "Warning":
                _alertService.AddWarning(
                    $"Avertissement manuel #{_testAlertCounter} — Vérification SMART recommandée.",
                    "Stockage");
                break;
            case "Critical":
                _alertService.AddCritical(
                    $"Alerte critique manuelle #{_testAlertCounter} — Température GPU au-dessus du seuil.",
                    "Matériel");
                break;
            default:
                _alertService.AddInfo(
                    $"Information manuelle #{_testAlertCounter} — Toutes les constantes système sont nominales.",
                    "Accueil");
                break;
        }
    }
}
