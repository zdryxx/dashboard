namespace MonDashboard.Models;

/// <summary>
/// Configuration centralisée de MonDashboard persistée dans %AppData%\MonDashboard\settings.json.
/// </summary>
public sealed class AppSettings
{
    // --- Général & Démarrage Windows ---
    public bool StartWithWindows { get; set; }

    public bool StartMinimizedToTray { get; set; }

    public bool MinimizeToTrayOnClose { get; set; } = true;

    public bool EnableWindowsNotifications { get; set; } = true;

    public bool CheckUpdatesOnStartup { get; set; } = true;

    // --- Monitoring & Alertes ---
    public int DiskWarningThresholdPercent { get; set; } = 85;

    public int CpuGpuTempWarningCelsius { get; set; } = 85;

    public int DiskTempCriticalCelsius { get; set; } = 55;

    public string PingTargetHost { get; set; } = "1.1.1.1";

    public int HardwareRefreshSeconds { get; set; } = 2;

    public int MediaRefreshSeconds { get; set; } = 15;

    // --- Serveur Média (PC 2 Windows) ---
    public bool EnableMediaServer { get; set; }

    public MediaServerConfig MediaServer { get; set; } = new();

    public AppSettings Clone() => new()
    {
        StartWithWindows = StartWithWindows,
        StartMinimizedToTray = StartMinimizedToTray,
        MinimizeToTrayOnClose = MinimizeToTrayOnClose,
        EnableWindowsNotifications = EnableWindowsNotifications,
        CheckUpdatesOnStartup = CheckUpdatesOnStartup,
        DiskWarningThresholdPercent = DiskWarningThresholdPercent,
        CpuGpuTempWarningCelsius = CpuGpuTempWarningCelsius,
        DiskTempCriticalCelsius = DiskTempCriticalCelsius,
        PingTargetHost = PingTargetHost,
        HardwareRefreshSeconds = HardwareRefreshSeconds,
        MediaRefreshSeconds = MediaRefreshSeconds,
        EnableMediaServer = EnableMediaServer,
        MediaServer = MediaServer.Clone()
    };

    public void Normalize()
    {
        DiskWarningThresholdPercent = Math.Clamp(DiskWarningThresholdPercent, 50, 99);
        CpuGpuTempWarningCelsius = Math.Clamp(CpuGpuTempWarningCelsius, 55, 105);
        DiskTempCriticalCelsius = Math.Clamp(DiskTempCriticalCelsius, 40, 80);
        HardwareRefreshSeconds = Math.Clamp(HardwareRefreshSeconds, 1, 30);
        MediaRefreshSeconds = Math.Clamp(MediaRefreshSeconds, 5, 120);
        PingTargetHost = string.IsNullOrWhiteSpace(PingTargetHost) ? "1.1.1.1" : PingTargetHost.Trim();
        MediaServer ??= new MediaServerConfig();
        MediaServer.IpAddress = (MediaServer.IpAddress ?? string.Empty).Trim();
        MediaServer.MacAddress = (MediaServer.MacAddress ?? string.Empty).Trim().ToUpperInvariant();
        MediaServer.MediaAppUrl = (MediaServer.MediaAppUrl ?? string.Empty).Trim();
        MediaServer.MediaApiKey = (MediaServer.MediaApiKey ?? string.Empty).Trim();
        MediaServer.SshUsername = (MediaServer.SshUsername ?? string.Empty).Trim();
        MediaServer.SshPassword ??= string.Empty;
        MediaServer.VideoServiceName = (MediaServer.VideoServiceName ?? string.Empty).Trim();
        MediaServer.MoviesFolderPath = (MediaServer.MoviesFolderPath ?? string.Empty).Trim();
    }
}
