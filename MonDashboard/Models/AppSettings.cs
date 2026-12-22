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

    // --- Personnalisation & Apparence (Étape 10) ---
    public AppearanceSettings Appearance { get; set; } = new();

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
        MediaServer = MediaServer.Clone(),
        Appearance = Appearance.Clone()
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

        Appearance ??= new AppearanceSettings();
        Appearance.Normalize();
    }
}

/// <summary>
/// Réglages d'apparence, de thème, de couleur d'accentuation et de mise en page de MonDashboard.
/// </summary>
public sealed class AppearanceSettings
{
    public string CustomAppTitle { get; set; } = "MonDashboard";

    /// <summary>
    /// Style visuel global : "Windows11" (Natif Fluent) ou "Futuristic" (Glass HUD).
    /// </summary>
    public string VisualStyle { get; set; } = "Windows11";

    /// <summary>
    /// Active les animations et transitions fluides entre pages et éléments visuels.
    /// </summary>
    public bool EnableSmoothAnimations { get; set; } = true;

    /// <summary>
    /// Valeurs prises en charge : "Dark", "Light", "System".
    /// </summary>
    public string ThemeMode { get; set; } = "Dark";

    /// <summary>
    /// Valeurs prises en charge : "Mica", "Acrylic", "None".
    /// </summary>
    public string BackdropType { get; set; } = "Mica";

    public bool UseSystemAccentColor { get; set; }

    public string AccentColorHex { get; set; } = "#0078D4";

    /// <summary>
    /// Valeurs prises en charge : "Overview", "Apps", "MediaServer", "Routines".
    /// </summary>
    public string StartupPage { get; set; } = "Overview";

    public bool CompactMode { get; set; }

    // Visibilité des blocs sur l'Accueil
    public bool ShowCpuCard { get; set; } = true;

    public bool ShowRamCard { get; set; } = true;

    public bool ShowGpuCard { get; set; } = true;

    public bool ShowNetworkCard { get; set; } = true;

    public bool ShowLatencyCard { get; set; } = true;

    public bool ShowStorageCard { get; set; } = true;

    public AppearanceSettings Clone() => new()
    {
        CustomAppTitle = CustomAppTitle,
        VisualStyle = VisualStyle,
        EnableSmoothAnimations = EnableSmoothAnimations,
        ThemeMode = ThemeMode,
        BackdropType = BackdropType,
        UseSystemAccentColor = UseSystemAccentColor,
        AccentColorHex = AccentColorHex,
        StartupPage = StartupPage,
        CompactMode = CompactMode,
        ShowCpuCard = ShowCpuCard,
        ShowRamCard = ShowRamCard,
        ShowGpuCard = ShowGpuCard,
        ShowNetworkCard = ShowNetworkCard,
        ShowLatencyCard = ShowLatencyCard,
        ShowStorageCard = ShowStorageCard
    };

    public void Normalize()
    {
        CustomAppTitle = string.IsNullOrWhiteSpace(CustomAppTitle)
            ? "MonDashboard"
            : CustomAppTitle.Trim();

        VisualStyle = string.Equals(VisualStyle?.Trim(), "Futuristic", StringComparison.OrdinalIgnoreCase)
            ? "Futuristic"
            : "Windows11";

        ThemeMode = ThemeMode?.Trim() switch
        {
            "Light" => "Light",
            "System" => "System",
            _ => "Dark"
        };

        BackdropType = BackdropType?.Trim() switch
        {
            "Acrylic" => "Acrylic",
            "None" => "None",
            _ => "Mica"
        };

        StartupPage = StartupPage?.Trim() switch
        {
            "Apps" => "Apps",
            "MediaServer" => "MediaServer",
            "Routines" => "Routines",
            _ => "Overview"
        };

        var hex = (AccentColorHex ?? string.Empty).Trim();
        if (hex.Length == 7 && hex[0] == '#' && hex[1..].All(Uri.IsHexDigit))
        {
            AccentColorHex = hex.ToUpperInvariant();
        }
        else
        {
            AccentColorHex = "#0078D4";
        }
    }
}
