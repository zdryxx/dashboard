using System.Diagnostics;
using System.Windows;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using MonDashboard.Models;
using MonDashboard.Services;
using Wpf.Ui;
using Wpf.Ui.Controls;

namespace MonDashboard.ViewModels;

public partial class SettingsViewModel : ObservableObject
{
    private readonly ISettingsService _settingsService;
    private readonly IStartupService _startupService;
    private readonly IMediaServerService _mediaServerService;
    private readonly IUpdateService _updateService;
    private readonly IAlertService _alertService;
    private readonly ISnackbarService _snackbarService;

    private UpdateInfo? _availableUpdate;

    // --- Général & Démarrage ---
    [ObservableProperty]
    private bool _startWithWindows;

    [ObservableProperty]
    private bool _startMinimizedToTray;

    [ObservableProperty]
    private bool _minimizeToTrayOnClose = true;

    [ObservableProperty]
    private bool _enableWindowsNotifications = true;

    [ObservableProperty]
    private bool _checkUpdatesOnStartup = true;

    // --- Mises à jour automatiques (GitHub Releases + Inno Setup) ---
    [ObservableProperty]
    private bool _isCheckingUpdates;

    [ObservableProperty]
    private bool _isDownloadingUpdate;

    [ObservableProperty]
    private double _updateDownloadProgress;

    [ObservableProperty]
    private string _updateDownloadProgressText = "0 %";

    [ObservableProperty]
    private bool _isUpdateAvailable;

    [ObservableProperty]
    private bool _isUpToDate;

    [ObservableProperty]
    private bool _canDownloadInstaller;

    [ObservableProperty]
    private string _latestVersionDisplay = string.Empty;

    [ObservableProperty]
    private string _releaseNotes = string.Empty;

    [ObservableProperty]
    private string _updateStatusMessage = "Cliquez sur « Vérifier les mises à jour » pour rechercher une nouvelle version sur GitHub Releases.";

    // --- Monitoring & Alertes (double pour liaison fluide avec WPF-UI NumberBox) ---
    [ObservableProperty]
    private double _diskWarningThresholdPercent = 85;

    [ObservableProperty]
    private double _cpuGpuTempWarningCelsius = 85;

    [ObservableProperty]
    private double _diskTempCriticalCelsius = 55;

    [ObservableProperty]
    private string _pingTargetHost = "1.1.1.1";

    [ObservableProperty]
    private double _hardwareRefreshSeconds = 2;

    [ObservableProperty]
    private double _mediaRefreshSeconds = 15;

    // --- Serveur Média (PC 2) ---
    [ObservableProperty]
    private bool _enableMediaServer;

    [ObservableProperty]
    private string _mediaServerIp = string.Empty;

    [ObservableProperty]
    private string _mediaServerMac = string.Empty;

    [ObservableProperty]
    private string _mediaAppUrl = string.Empty;

    [ObservableProperty]
    private string _mediaApiKey = string.Empty;

    [ObservableProperty]
    private string _sshUsername = string.Empty;

    [ObservableProperty]
    private string _sshPassword = string.Empty;

    [ObservableProperty]
    private string _videoServiceName = string.Empty;

    [ObservableProperty]
    private string _moviesFolderPath = string.Empty;

    private int _testAlertCounter;

    // --- Test connexion & État ---
    [ObservableProperty]
    private bool _isTestingConnection;

    [ObservableProperty]
    private string _connectionTestResult = "Cliquez sur « Tester la connexion » pour vérifier le ping et l'accès OpenSSH du PC 2.";

    [ObservableProperty]
    private string _validationFeedback = "Paramètres chargés depuis %AppData%\\MonDashboard\\settings.json (secrets protégés par DPAPI).";

    public string ConfigDirectoryPath => _settingsService.ConfigDirectoryPath;

    public string CurrentVersionDisplay => $"Version actuelle : v{_updateService.CurrentVersion}";

    public event EventHandler<string>? PasswordSyncedFromModel;

    public SettingsViewModel(
        ISettingsService settingsService,
        IStartupService startupService,
        IMediaServerService mediaServerService,
        IUpdateService updateService,
        IAlertService alertService,
        ISnackbarService snackbarService)
    {
        _settingsService = settingsService;
        _startupService = startupService;
        _mediaServerService = mediaServerService;
        _updateService = updateService;
        _alertService = alertService;
        _snackbarService = snackbarService;

        LoadFromSettings(_settingsService.CurrentSettings);
    }

    private void LoadFromSettings(AppSettings settings)
    {
        StartWithWindows = settings.StartWithWindows;
        StartMinimizedToTray = settings.StartMinimizedToTray;
        MinimizeToTrayOnClose = settings.MinimizeToTrayOnClose;
        EnableWindowsNotifications = settings.EnableWindowsNotifications;
        CheckUpdatesOnStartup = settings.CheckUpdatesOnStartup;

        DiskWarningThresholdPercent = settings.DiskWarningThresholdPercent;
        CpuGpuTempWarningCelsius = settings.CpuGpuTempWarningCelsius;
        DiskTempCriticalCelsius = settings.DiskTempCriticalCelsius;
        PingTargetHost = settings.PingTargetHost;
        HardwareRefreshSeconds = settings.HardwareRefreshSeconds;
        MediaRefreshSeconds = settings.MediaRefreshSeconds;

        EnableMediaServer = settings.EnableMediaServer;
        MediaServerIp = settings.MediaServer.IpAddress;
        MediaServerMac = settings.MediaServer.MacAddress;
        MediaAppUrl = settings.MediaServer.MediaAppUrl;
        MediaApiKey = settings.MediaServer.MediaApiKey;
        SshUsername = settings.MediaServer.SshUsername;
        SshPassword = settings.MediaServer.SshPassword;
        VideoServiceName = settings.MediaServer.VideoServiceName;
        MoviesFolderPath = settings.MediaServer.MoviesFolderPath;

        PasswordSyncedFromModel?.Invoke(this, SshPassword);
    }

    [RelayCommand]
    private void SaveSettings()
    {
        if (string.IsNullOrWhiteSpace(PingTargetHost))
        {
            ShowValidationError("L'hôte de ping ne peut pas être vide (ex. 1.1.1.1).");
            return;
        }

        if (EnableMediaServer && (string.IsNullOrWhiteSpace(MediaServerIp) || string.IsNullOrWhiteSpace(MediaServerMac)))
        {
            ShowValidationError("L'adresse IP et l'adresse MAC du Serveur Média sont obligatoires lorsque la surveillance est activée.");
            return;
        }

        if (!string.IsNullOrWhiteSpace(MediaAppUrl) &&
            (!Uri.TryCreate(MediaAppUrl.Trim(), UriKind.Absolute, out var uri) ||
             (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps)))
        {
            ShowValidationError("L'URL de l'application média doit commencer par http:// ou https://.");
            return;
        }

        var updated = new AppSettings
        {
            StartWithWindows = StartWithWindows,
            StartMinimizedToTray = StartMinimizedToTray,
            MinimizeToTrayOnClose = MinimizeToTrayOnClose,
            EnableWindowsNotifications = EnableWindowsNotifications,
            CheckUpdatesOnStartup = CheckUpdatesOnStartup,
            DiskWarningThresholdPercent = (int)Math.Round(DiskWarningThresholdPercent),
            CpuGpuTempWarningCelsius = (int)Math.Round(CpuGpuTempWarningCelsius),
            DiskTempCriticalCelsius = (int)Math.Round(DiskTempCriticalCelsius),
            PingTargetHost = PingTargetHost.Trim(),
            HardwareRefreshSeconds = (int)Math.Round(HardwareRefreshSeconds),
            MediaRefreshSeconds = (int)Math.Round(MediaRefreshSeconds),
            EnableMediaServer = EnableMediaServer,
            MediaServer = new MediaServerConfig
            {
                IpAddress = MediaServerIp.Trim(),
                MacAddress = MediaServerMac.Trim().ToUpperInvariant(),
                MediaAppUrl = MediaAppUrl.Trim(),
                MediaApiKey = MediaApiKey.Trim(),
                SshUsername = SshUsername.Trim(),
                SshPassword = SshPassword,
                VideoServiceName = VideoServiceName.Trim(),
                MoviesFolderPath = MoviesFolderPath.Trim()
            }
        };

        updated.Normalize();
        _settingsService.Save(updated);

        var (startupOk, startupMessage) = _startupService.SyncStartupTask(
            updated.StartWithWindows,
            updated.StartMinimizedToTray);

        LoadFromSettings(updated);

        var now = DateTime.Now.ToString("HH:mm:ss");
        ValidationFeedback = startupOk
            ? $"Paramètres enregistrés à {now} (secrets chiffrés DPAPI). {startupMessage}"
            : $"Paramètres enregistrés à {now}, avertissement démarrage Windows : {startupMessage}";

        var pc2Summary = updated.EnableMediaServer
            ? $"PC 2 : {updated.MediaServer.IpAddress}"
            : "PC 2 : désactivé";

        _alertService.AddInfo(
            $"Paramètres enregistrés (Ping : {updated.PingTargetHost}, Disque > {updated.DiskWarningThresholdPercent} %, CPU/GPU > {updated.CpuGpuTempWarningCelsius} °C, {pc2Summary}).",
            "Paramètres");

        if (!startupOk)
        {
            _alertService.AddWarning(startupMessage, "Démarrage Windows");
        }

        _snackbarService.Show(
            "Paramètres enregistrés",
            startupOk
                ? "Configuration sauvegardée dans settings.json et appliquée immédiatement à tous les services."
                : $"Configuration sauvegardée, mais {startupMessage}",
            startupOk ? ControlAppearance.Success : ControlAppearance.Caution,
            new SymbolIcon(startupOk ? SymbolRegular.CheckmarkCircle24 : SymbolRegular.Warning24),
            TimeSpan.FromSeconds(4));
    }

    [RelayCommand]
    private async Task TestConnectionAsync()
    {
        if (IsTestingConnection)
        {
            return;
        }

        if (string.IsNullOrWhiteSpace(MediaServerIp))
        {
            ConnectionTestResult = "Renseignez d'abord l'adresse IP du PC 2.";
            return;
        }

        IsTestingConnection = true;
        ConnectionTestResult = $"Test Ping + OpenSSH vers {MediaServerIp.Trim()} en cours...";

        try
        {
            var draftConfig = new MediaServerConfig
            {
                IpAddress = MediaServerIp.Trim(),
                MacAddress = MediaServerMac.Trim(),
                MediaAppUrl = MediaAppUrl.Trim(),
                MediaApiKey = MediaApiKey.Trim(),
                SshUsername = SshUsername.Trim(),
                SshPassword = SshPassword,
                VideoServiceName = VideoServiceName.Trim(),
                MoviesFolderPath = MoviesFolderPath.Trim()
            };

            var result = await _mediaServerService.TestConnectionAsync(draftConfig);
            ConnectionTestResult = result.Summary;

            if (result.PingSuccess && result.SshSuccess)
            {
                _alertService.AddInfo(result.Summary, "Serveur Média");
                _snackbarService.Show(
                    "Connexion PC 2 validée",
                    result.Summary,
                    ControlAppearance.Success,
                    new SymbolIcon(SymbolRegular.CheckmarkCircle24),
                    TimeSpan.FromSeconds(4));
            }
            else
            {
                _alertService.AddWarning(result.Summary, "Serveur Média");
                _snackbarService.Show(
                    "Test de connexion incomplet",
                    result.Summary,
                    ControlAppearance.Caution,
                    new SymbolIcon(SymbolRegular.Warning24),
                    TimeSpan.FromSeconds(5));
            }
        }
        finally
        {
            IsTestingConnection = false;
        }
    }

    [RelayCommand]
    private void OpenConfigFolder()
    {
        try
        {
            _settingsService.OpenConfigFolder();
            _alertService.AddInfo($"Dossier de configuration ouvert : {ConfigDirectoryPath}", "Paramètres");
        }
        catch (Exception ex)
        {
            _alertService.AddWarning($"Impossible d'ouvrir le dossier de configuration : {ex.Message}", "Paramètres");
        }
    }

    [RelayCommand]
    private void ResetDefaults()
    {
        var defaults = _settingsService.ResetToDefaults();
        _startupService.SyncStartupTask(defaults.StartWithWindows, defaults.StartMinimizedToTray);
        LoadFromSettings(defaults);

        ValidationFeedback = "Paramètres réinitialisés aux valeurs par défaut et enregistrés.";
        _alertService.AddInfo("Paramètres réinitialisés aux valeurs par défaut.", "Paramètres");

        _snackbarService.Show(
            "Paramètres réinitialisés",
            "Toutes les valeurs par défaut ont été restaurées et appliquées.",
            ControlAppearance.Info,
            new SymbolIcon(SymbolRegular.ArrowReset24),
            TimeSpan.FromSeconds(3));
    }

    [RelayCommand]
    private void GenerateTestAlert()
    {
        _testAlertCounter++;
        var cycle = (_testAlertCounter - 1) % 3;
        switch (cycle)
        {
            case 0:
                _alertService.AddInfo(
                    $"Test notification #{_testAlertCounter} — Journal des alertes opérationnel.",
                    "Maintenance");
                break;
            case 1:
                _alertService.AddWarning(
                    $"Test notification #{_testAlertCounter} — Exemple d'avertissement système.",
                    "Maintenance");
                break;
            default:
                _alertService.AddCritical(
                    $"Test notification #{_testAlertCounter} — Exemple d'alerte critique.",
                    "Maintenance");
                break;
        }
    }

    public void ApplyDiscoveredUpdate(UpdateInfo update)
    {
        void Apply()
        {
            _availableUpdate = update;
            IsUpdateAvailable = update.IsUpdateAvailable;
            IsUpToDate = !update.IsUpdateAvailable && string.IsNullOrWhiteSpace(update.ErrorMessage);
            CanDownloadInstaller = update.IsUpdateAvailable && update.HasInstallerAsset && !IsDownloadingUpdate;

            if (update.IsUpdateAvailable)
            {
                LatestVersionDisplay = $"Nouvelle version disponible : v{update.LatestVersion}";
                ReleaseNotes = string.IsNullOrWhiteSpace(update.ReleaseNotes)
                    ? "Aucune note de version détaillée n'a été fournie pour cette release."
                    : update.ReleaseNotes;
                UpdateStatusMessage = update.HasInstallerAsset
                    ? $"Installeur prêt ({update.AssetFileName}). Cliquez sur « Télécharger et installer » pour mettre à jour automatiquement."
                    : "Nouvelle version publiée sur GitHub (aucun installeur .exe détecté, utilisez « Voir sur GitHub »).";
            }
            else if (!string.IsNullOrWhiteSpace(update.ErrorMessage))
            {
                LatestVersionDisplay = string.Empty;
                ReleaseNotes = string.Empty;
                UpdateStatusMessage = update.ErrorMessage;
            }
            else
            {
                LatestVersionDisplay = string.Empty;
                ReleaseNotes = string.Empty;
                UpdateStatusMessage = $"Votre application est à jour (v{update.CurrentVersion}).";
            }
        }

        var dispatcher = Application.Current?.Dispatcher;
        if (dispatcher is null || dispatcher.CheckAccess())
        {
            Apply();
        }
        else
        {
            dispatcher.Invoke(Apply);
        }
    }

    [RelayCommand]
    private async Task CheckForUpdatesAsync()
    {
        if (IsCheckingUpdates || IsDownloadingUpdate)
        {
            return;
        }

        IsCheckingUpdates = true;
        IsUpToDate = false;
        UpdateStatusMessage = "Recherche de mises à jour sur GitHub Releases...";

        try
        {
            var update = await _updateService.CheckForUpdatesAsync();
            ApplyDiscoveredUpdate(update);

            if (update.IsUpdateAvailable)
            {
                _alertService.AddInfo(
                    $"Mise à jour v{update.LatestVersion} disponible — prête à être téléchargée et installée.",
                    "Mises à jour");
            }
            else if (!string.IsNullOrWhiteSpace(update.ErrorMessage))
            {
                _alertService.AddWarning(update.ErrorMessage, "Mises à jour");
            }
        }
        catch (Exception ex)
        {
            UpdateStatusMessage = $"Erreur lors de la vérification : {ex.Message}";
            _alertService.AddWarning($"Échec de la vérification des mises à jour : {ex.Message}", "Mises à jour");
        }
        finally
        {
            IsCheckingUpdates = false;
        }
    }

    [RelayCommand]
    private async Task DownloadAndInstallUpdateAsync()
    {
        if (IsDownloadingUpdate || _availableUpdate is null || !_availableUpdate.IsUpdateAvailable)
        {
            return;
        }

        if (!_availableUpdate.HasInstallerAsset)
        {
            OpenReleaseOnGitHub();
            return;
        }

        IsDownloadingUpdate = true;
        CanDownloadInstaller = false;
        UpdateDownloadProgress = 0;
        UpdateDownloadProgressText = "0 %";
        UpdateStatusMessage = $"Téléchargement de {_availableUpdate.AssetFileName} en cours...";

        try
        {
            var progress = new Progress<double>(percent =>
            {
                UpdateDownloadProgress = percent;
                UpdateDownloadProgressText = $"{percent:F0} %";
            });

            _alertService.AddInfo(
                $"Téléchargement de la mise à jour v{_availableUpdate.LatestVersion} ({_availableUpdate.AssetFileName})...",
                "Mises à jour");

            await _updateService.DownloadAndInstallUpdateAsync(_availableUpdate, progress);
        }
        catch (Exception ex)
        {
            IsDownloadingUpdate = false;
            CanDownloadInstaller = _availableUpdate.HasInstallerAsset;
            UpdateStatusMessage = $"Échec du téléchargement de la mise à jour : {ex.Message}";
            _alertService.AddWarning(
                $"Échec du téléchargement de la mise à jour : {ex.Message}",
                "Mises à jour");
            _snackbarService.Show(
                "Erreur de mise à jour",
                ex.Message,
                ControlAppearance.Danger,
                new SymbolIcon(SymbolRegular.ErrorCircle24),
                TimeSpan.FromSeconds(5));
        }
    }

    [RelayCommand]
    private void OpenReleaseOnGitHub()
    {
        var targetUrl = !string.IsNullOrWhiteSpace(_availableUpdate?.ReleasePageUrl)
            ? _availableUpdate.ReleasePageUrl
            : _updateService.RepositoryPageUrl;

        if (!Uri.TryCreate(targetUrl, UriKind.Absolute, out var uri) ||
            (uri.Scheme != Uri.UriSchemeHttps && uri.Scheme != Uri.UriSchemeHttp))
        {
            return;
        }

        try
        {
            Process.Start(new ProcessStartInfo
            {
                FileName = uri.ToString(),
                UseShellExecute = true
            });
        }
        catch (Exception ex)
        {
            _alertService.AddWarning($"Impossible d'ouvrir GitHub : {ex.Message}", "Mises à jour");
        }
    }

    private void ShowValidationError(string message)
    {
        ValidationFeedback = $"Erreur : {message}";
        _alertService.AddWarning($"Enregistrement refusé : {message}", "Paramètres");
        _snackbarService.Show(
            "Paramètres invalides",
            message,
            ControlAppearance.Danger,
            new SymbolIcon(SymbolRegular.ErrorCircle24),
            TimeSpan.FromSeconds(4));
    }
}
