using System.IO;
using LibreHardwareMonitor.Hardware;
using MonDashboard.Models;

namespace MonDashboard.Services;

public interface IHardwareService : IDisposable
{
    HardwareMetrics LatestMetrics { get; }

    event EventHandler<HardwareMetrics>? MetricsUpdated;

    void Start();
    void Stop();
}

public sealed class HardwareService : IHardwareService
{
    private readonly IAlertService _alertService;
    private readonly ISettingsService _settingsService;
    private readonly UpdateVisitor _updateVisitor = new();
    private readonly object _syncRoot = new();

    // Suivi anti-spam par session / épisode thermique
    private readonly HashSet<string> _alertedDiskSpace = new(StringComparer.OrdinalIgnoreCase);
    private readonly HashSet<string> _alertedDiskSmart = new(StringComparer.OrdinalIgnoreCase);
    private readonly HashSet<string> _alertedDiskTemp = new(StringComparer.OrdinalIgnoreCase);
    private bool _cpuTempAlertActive;
    private bool _gpuTempAlertActive;

    // Seuils et intervalle dynamiques pilotés par SettingsService
    private volatile int _diskOccupancyWarningThreshold;
    private volatile int _diskTemperatureCriticalThreshold;
    private volatile int _processorTempWarningThreshold;
    private volatile int _refreshSeconds;

    private Computer? _computer;
    private CancellationTokenSource? _cts;
    private Task? _pollingTask;
    private bool _isDisposed;

    public HardwareMetrics LatestMetrics { get; private set; } = new();

    public event EventHandler<HardwareMetrics>? MetricsUpdated;

    public HardwareService(IAlertService alertService, ISettingsService settingsService)
    {
        _alertService = alertService;
        _settingsService = settingsService;
        ApplySettings(_settingsService.CurrentSettings, restartTimerIfChanged: false);
        _settingsService.SettingsChanged += OnSettingsChanged;
    }

    private void OnSettingsChanged(object? sender, AppSettings settings)
    {
        ApplySettings(settings, restartTimerIfChanged: true);
    }

    private void ApplySettings(AppSettings settings, bool restartTimerIfChanged)
    {
        var previousInterval = _refreshSeconds;
        _diskOccupancyWarningThreshold = settings.DiskWarningThresholdPercent;
        _diskTemperatureCriticalThreshold = settings.DiskTempCriticalCelsius;
        _processorTempWarningThreshold = settings.CpuGpuTempWarningCelsius;
        _refreshSeconds = Math.Clamp(settings.HardwareRefreshSeconds, 1, 30);

        if (restartTimerIfChanged)
        {
            // Réinitialise l'état d'alerte si les seuils ont été ajustés
            lock (_syncRoot)
            {
                _alertedDiskSpace.Clear();
                _alertedDiskTemp.Clear();
                _cpuTempAlertActive = false;
                _gpuTempAlertActive = false;
            }

            if (previousInterval != _refreshSeconds && _pollingTask is not null)
            {
                RestartTimerOnly();
            }
        }
    }

    private void RestartTimerOnly()
    {
        CancellationTokenSource? oldCts;
        lock (_syncRoot)
        {
            if (_isDisposed)
            {
                return;
            }

            oldCts = _cts;
            _cts = new CancellationTokenSource();
            var token = _cts.Token;
            _pollingTask = Task.Run(() => RunMonitoringLoopAsync(token), token);
        }

        if (oldCts is not null)
        {
            try { oldCts.Cancel(); } catch { /* Ignoré */ }
            finally { oldCts.Dispose(); }
        }
    }

    public void Start()
    {
        lock (_syncRoot)
        {
            if (_isDisposed || _pollingTask is not null)
            {
                return;
            }

            _cts = new CancellationTokenSource();
            var token = _cts.Token;
            _pollingTask = Task.Run(() => RunMonitoringLoopAsync(token), token);
        }
    }

    public void Stop()
    {
        CancellationTokenSource? ctsToCancel;
        lock (_syncRoot)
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

        CloseComputer();
    }

    private async Task RunMonitoringLoopAsync(CancellationToken cancellationToken)
    {
        if (_computer is null)
        {
            InitializeComputer();
        }

        // Première collecte immédiate pour afficher les constantes sans attendre le tick suivant
        CollectAndPublishSnapshot();

        var intervalSeconds = Math.Clamp(_refreshSeconds, 1, 30);
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(intervalSeconds));
        try
        {
            while (await timer.WaitForNextTickAsync(cancellationToken).ConfigureAwait(false))
            {
                CollectAndPublishSnapshot();
            }
        }
        catch (OperationCanceledException)
        {
            // Arrêt normal du service
        }
    }

    private void InitializeComputer()
    {
        try
        {
            var computer = new Computer
            {
                IsCpuEnabled = true,
                IsGpuEnabled = true,
                IsMemoryEnabled = true,
                IsStorageEnabled = true,
                IsMotherboardEnabled = false,
                IsControllerEnabled = false,
                IsNetworkEnabled = false
            };

            computer.Open();
            _computer = computer;
        }
        catch (Exception ex)
        {
            _alertService.AddWarning(
                $"Initialisation partielle des capteurs matériels (vérifiez les droits administrateur) : {ex.Message}",
                "Matériel");
        }
    }

    private void CloseComputer()
    {
        var computer = Interlocked.Exchange(ref _computer, null);
        if (computer is null)
        {
            return;
        }

        try
        {
            computer.Close();
        }
        catch
        {
            // Ignore les erreurs de fermeture de pilote matériel
        }
    }

    private void CollectAndPublishSnapshot()
    {
        try
        {
            string cpuName = "Processeur";
            double cpuUsage = 0;
            double? cpuTemp = null;

            double ramUsedGb = 0;
            double ramAvailableGb = 0;
            double ramUsagePercent = 0;

            string gpuName = "Carte graphique";
            double gpuUsage = 0;
            double? gpuTemp = null;

            var storageSnapshots = new List<StorageHardwareReading>();

            var computer = _computer;
            if (computer is not null)
            {
                computer.Accept(_updateVisitor);

                foreach (var hardware in computer.Hardware)
                {
                    switch (hardware.HardwareType)
                    {
                        case HardwareType.Cpu:
                            cpuName = hardware.Name;
                            cpuUsage = ReadSensorValue(hardware, SensorType.Load, "CPU Total")
                                ?? ReadFirstSensorValue(hardware, SensorType.Load)
                                ?? 0;
                            cpuTemp = ReadPreferredTemperature(
                                hardware,
                                "Core Average",
                                "CPU Package",
                                "Core (Tctl/Tdie)",
                                "Package");
                            break;

                        case HardwareType.Memory:
                            ramUsedGb = ReadSensorValue(hardware, SensorType.Data, "Memory Used") ?? 0;
                            ramAvailableGb = ReadSensorValue(hardware, SensorType.Data, "Memory Available") ?? 0;
                            ramUsagePercent = ReadSensorValue(hardware, SensorType.Load, "Memory")
                                ?? (ramUsedGb + ramAvailableGb > 0
                                    ? ramUsedGb / (ramUsedGb + ramAvailableGb) * 100.0
                                    : 0);
                            break;

                        case HardwareType.GpuNvidia:
                        case HardwareType.GpuAmd:
                        case HardwareType.GpuIntel:
                            // Privilégie un GPU dédié si déjà lu ou remplace le libellé générique
                            if (gpuName == "Carte graphique" || hardware.HardwareType != HardwareType.GpuIntel)
                            {
                                gpuName = hardware.Name;
                                gpuUsage = ReadSensorValue(hardware, SensorType.Load, "GPU Core")
                                    ?? ReadSensorValue(hardware, SensorType.Load, "D3D 3D")
                                    ?? ReadFirstSensorValue(hardware, SensorType.Load)
                                    ?? 0;
                                gpuTemp = ReadPreferredTemperature(
                                    hardware,
                                    "GPU Core",
                                    "GPU Temperature",
                                    "GPU Hot Spot");
                            }
                            break;

                        case HardwareType.Storage:
                            storageSnapshots.Add(ReadStorageHardware(hardware));
                            break;
                    }
                }
            }

            var ramTotalGb = ramUsedGb + ramAvailableGb;
            var disks = BuildDiskInfoList(storageSnapshots);

            var metrics = new HardwareMetrics
            {
                Timestamp = DateTime.Now,
                CpuName = cpuName,
                CpuUsagePercent = Math.Clamp(cpuUsage, 0, 100),
                CpuTemperatureCelsius = cpuTemp,
                RamUsedGb = Math.Max(0, ramUsedGb),
                RamTotalGb = Math.Max(0, ramTotalGb),
                RamUsagePercent = Math.Clamp(ramUsagePercent, 0, 100),
                GpuName = gpuName,
                GpuUsagePercent = Math.Clamp(gpuUsage, 0, 100),
                GpuTemperatureCelsius = gpuTemp,
                Disks = disks
            };

            LatestMetrics = metrics;
            EvaluateAutomaticAlerts(metrics);
            MetricsUpdated?.Invoke(this, metrics);
        }
        catch (Exception ex)
        {
            _alertService.AddWarning(
                $"Erreur temporaire de lecture des capteurs : {ex.Message}",
                "Matériel");
        }
    }

    private StorageHardwareReading ReadStorageHardware(IHardware storageHardware)
    {
        var temp = ReadPreferredTemperature(storageHardware, "Temperature", "Composite Temperature");
        var remainingLife = ReadSensorValue(storageHardware, SensorType.Level, "Remaining Life")
            ?? ReadSensorValue(storageHardware, SensorType.Level, "Available Spare");
        var warningSensor = ReadSensorValue(storageHardware, SensorType.Data, "Critical Warning")
            ?? ReadSensorValue(storageHardware, SensorType.Data, "Media Errors")
            ?? ReadSensorValue(storageHardware, SensorType.Data, "Uncorrectable");

        var health = DiskHealthStatus.Healthy;
        var summary = "SMART sain";

        if (warningSensor.HasValue && warningSensor.Value > 0)
        {
            health = DiskHealthStatus.Critical;
            summary = "Anomalie SMART critique détectée";
        }
        else if (remainingLife.HasValue && remainingLife.Value < 15)
        {
            health = DiskHealthStatus.Critical;
            summary = $"Usure critique (vie restante {remainingLife.Value:F0} %)";
        }
        else if (temp.HasValue && temp.Value > _diskTemperatureCriticalThreshold)
        {
            health = DiskHealthStatus.Critical;
            summary = $"Température critique ({temp.Value:F0} °C)";
        }
        else if (remainingLife.HasValue && remainingLife.Value < 30)
        {
            health = DiskHealthStatus.Warning;
            summary = $"Vie restante faible ({remainingLife.Value:F0} %)";
        }
        else if (remainingLife.HasValue)
        {
            summary = $"Vie restante {remainingLife.Value:F0} %";
        }

        return new StorageHardwareReading(
            storageHardware.Name,
            temp,
            health,
            summary);
    }

    private IReadOnlyList<DiskInfo> BuildDiskInfoList(
        IReadOnlyList<StorageHardwareReading> storageReadings)
    {
        var result = new List<DiskInfo>();

        DriveInfo[] drives;
        try
        {
            drives = DriveInfo.GetDrives()
                .Where(d => d.DriveType == DriveType.Fixed && d.IsReady)
                .OrderBy(d => d.Name, StringComparer.OrdinalIgnoreCase)
                .ToArray();
        }
        catch
        {
            drives = Array.Empty<DriveInfo>();
        }

        const double bytesPerGb = 1024.0 * 1024.0 * 1024.0;
        var diskThreshold = _diskOccupancyWarningThreshold;

        for (var i = 0; i < drives.Length; i++)
        {
            var drive = drives[i];
            var totalGb = drive.TotalSize / bytesPerGb;
            var freeGb = drive.AvailableFreeSpace / bytesPerGb;
            var usedGb = Math.Max(0, totalGb - freeGb);
            var usagePercent = totalGb > 0 ? Math.Clamp(usedGb / totalGb * 100.0, 0, 100) : 0;

            var smartMatch = i < storageReadings.Count
                ? storageReadings[i]
                : storageReadings.FirstOrDefault();

            var health = smartMatch?.HealthStatus ?? DiskHealthStatus.Healthy;
            var smartSummary = smartMatch?.Summary ?? "Capteur SMART non exposé";

            if (health == DiskHealthStatus.Healthy && usagePercent > diskThreshold)
            {
                health = DiskHealthStatus.Warning;
                smartSummary = $"Espace disque faible (> {diskThreshold} %)";
            }

            result.Add(new DiskInfo
            {
                DriveLetter = drive.Name.TrimEnd('\\'),
                VolumeLabel = drive.VolumeLabel,
                ModelName = smartMatch?.ModelName ?? "Volume local",
                UsedSpaceGb = usedGb,
                FreeSpaceGb = freeGb,
                TotalSpaceGb = totalGb,
                UsagePercent = usagePercent,
                SmartTemperatureCelsius = smartMatch?.TemperatureCelsius,
                HealthStatus = health,
                SmartSummary = smartSummary
            });
        }

        return result;
    }

    private void EvaluateAutomaticAlerts(HardwareMetrics metrics)
    {
        var procThreshold = _processorTempWarningThreshold;
        var procReset = Math.Max(40, procThreshold - 5);
        var diskOccupancyThreshold = _diskOccupancyWarningThreshold;
        var diskTempThreshold = _diskTemperatureCriticalThreshold;

        // 1. CPU > seuil → Alerte Warning (avec hystérésis -5 °C)
        if (metrics.CpuTemperatureCelsius.HasValue)
        {
            var cpuTemp = metrics.CpuTemperatureCelsius.Value;
            if (cpuTemp > procThreshold && !_cpuTempAlertActive)
            {
                _cpuTempAlertActive = true;
                _alertService.AddWarning(
                    $"Température CPU élevée : {cpuTemp:F0} °C (seuil {procThreshold} °C).",
                    "Capteurs CPU");
            }
            else if (cpuTemp < procReset)
            {
                _cpuTempAlertActive = false;
            }
        }

        // 2. GPU > seuil → Alerte Warning (avec hystérésis -5 °C)
        if (metrics.GpuTemperatureCelsius.HasValue)
        {
            var gpuTemp = metrics.GpuTemperatureCelsius.Value;
            if (gpuTemp > procThreshold && !_gpuTempAlertActive)
            {
                _gpuTempAlertActive = true;
                _alertService.AddWarning(
                    $"Température GPU élevée : {gpuTemp:F0} °C (seuil {procThreshold} °C).",
                    "Capteurs GPU");
            }
            else if (gpuTemp < procReset)
            {
                _gpuTempAlertActive = false;
            }
        }

        // 3. Disques locaux : occupation > seuil (Warning 1x/session/disque) & SMART / Temp > seuil (Critical)
        foreach (var disk in metrics.Disks)
        {
            var diskKey = string.IsNullOrWhiteSpace(disk.DriveLetter) ? disk.ModelName : disk.DriveLetter;

            if (disk.UsagePercent > diskOccupancyThreshold && _alertedDiskSpace.Add(diskKey))
            {
                _alertService.AddWarning(
                    $"Disque {disk.DisplayName} occupé à {disk.UsagePercent:F0} % ({disk.FormattedFreeSpace}).",
                    "Stockage");
            }

            if (disk.SmartTemperatureCelsius.HasValue
                && disk.SmartTemperatureCelsius.Value > diskTempThreshold)
            {
                if (_alertedDiskTemp.Add(diskKey))
                {
                    _alertService.AddCritical(
                        $"Température critique sur le disque {disk.DisplayName} : {disk.SmartTemperatureCelsius.Value:F0} °C (> {diskTempThreshold} °C).",
                        "SMART");
                }
            }
            else if (disk.HealthStatus == DiskHealthStatus.Critical && _alertedDiskSmart.Add(diskKey))
            {
                _alertService.AddCritical(
                    $"Anomalie SMART détectée sur {disk.DisplayName} : {disk.SmartSummary}.",
                    "SMART");
            }
        }
    }

    private static double? ReadSensorValue(IHardware hardware, SensorType type, string nameContains)
    {
        var sensor = EnumerateAllSensors(hardware)
            .FirstOrDefault(s =>
                s.SensorType == type
                && s.Value.HasValue
                && s.Name.Contains(nameContains, StringComparison.OrdinalIgnoreCase));

        return sensor?.Value;
    }

    private static double? ReadFirstSensorValue(IHardware hardware, SensorType type)
    {
        var sensor = EnumerateAllSensors(hardware)
            .FirstOrDefault(s => s.SensorType == type && s.Value.HasValue);

        return sensor?.Value;
    }

    private static double? ReadPreferredTemperature(IHardware hardware, params string[] preferredNames)
    {
        foreach (var name in preferredNames)
        {
            var match = ReadSensorValue(hardware, SensorType.Temperature, name);
            if (match.HasValue && match.Value > 0 && match.Value < 150)
            {
                return match.Value;
            }
        }

        var fallback = EnumerateAllSensors(hardware)
            .Where(s => s.SensorType == SensorType.Temperature && s.Value.HasValue && s.Value.Value > 0 && s.Value.Value < 150)
            .Select(s => (double?)s.Value!.Value)
            .FirstOrDefault();

        return fallback;
    }

    private static IEnumerable<ISensor> EnumerateAllSensors(IHardware hardware)
    {
        foreach (var sensor in hardware.Sensors)
        {
            yield return sensor;
        }

        foreach (var sub in hardware.SubHardware)
        {
            foreach (var sensor in EnumerateAllSensors(sub))
            {
                yield return sensor;
            }
        }
    }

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

    private sealed record StorageHardwareReading(
        string ModelName,
        double? TemperatureCelsius,
        DiskHealthStatus HealthStatus,
        string Summary);

    private sealed class UpdateVisitor : IVisitor
    {
        public void VisitComputer(IComputer computer) => computer.Traverse(this);

        public void VisitHardware(IHardware hardware)
        {
            hardware.Update();
            foreach (var subHardware in hardware.SubHardware)
            {
                subHardware.Accept(this);
            }
        }

        public void VisitSensor(ISensor sensor)
        {
        }

        public void VisitParameter(IParameter parameter)
        {
        }
    }
}
