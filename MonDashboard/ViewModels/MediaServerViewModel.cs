using System.Collections.ObjectModel;
using System.Diagnostics;
using System.Windows;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using MonDashboard.Models;
using MonDashboard.Services;

namespace MonDashboard.ViewModels;

public partial class MediaServerViewModel : ObservableObject
{
    private readonly IMediaServerService _mediaServerService;
    private readonly ISettingsService _settingsService;
    private readonly IAlertService _alertService;

    [ObservableProperty]
    private MediaServerStatus _status = new();

    [ObservableProperty]
    private MediaServerConfig _config;

    [ObservableProperty]
    private bool _isMediaServerEnabled;

    [ObservableProperty]
    private bool _isMediaServerDisabled = true;

    [ObservableProperty]
    private bool _isBusy;

    [ObservableProperty]
    private string _lastUpdatedLabel = "En attente du premier relevé...";

    [ObservableProperty]
    private string _actionFeedback = string.Empty;

    [ObservableProperty]
    private bool _hasActiveStreams;

    [ObservableProperty]
    private bool _hasNoActiveStreams = true;

    [ObservableProperty]
    private bool _hasRecentMovies;

    [ObservableProperty]
    private bool _hasNoRecentMovies = true;

    [ObservableProperty]
    private bool _hasRemoteDisks;

    [ObservableProperty]
    private bool _hasNoRemoteDisks = true;

    public ObservableCollection<ActiveStreamInfo> ActiveStreams { get; } = new();

    public ObservableCollection<RecentMovieItem> RecentMovies { get; } = new();

    public ObservableCollection<DiskInfo> RemoteDisks { get; } = new();

    public MediaServerViewModel(
        IMediaServerService mediaServerService,
        ISettingsService settingsService,
        IAlertService alertService)
    {
        _mediaServerService = mediaServerService;
        _settingsService = settingsService;
        _alertService = alertService;
        _config = _settingsService.CurrentSettings.MediaServer.Clone();
        SyncEnabledState(_settingsService.CurrentSettings);

        _mediaServerService.SnapshotUpdated += OnSnapshotUpdated;
        _settingsService.SettingsChanged += OnSettingsChanged;

        ApplySnapshot(_mediaServerService.LatestSnapshot);
    }

    private void SyncEnabledState(AppSettings settings)
    {
        var enabled = settings.EnableMediaServer && !string.IsNullOrWhiteSpace(settings.MediaServer.IpAddress);
        IsMediaServerEnabled = enabled;
        IsMediaServerDisabled = !enabled;
    }

    [RelayCommand]
    private void OpenSettings()
    {
        (Application.Current?.MainWindow as MainWindow)?.NavigateToSettings();
    }

    private void OnSnapshotUpdated(object? sender, MediaServerSnapshot snapshot)
    {
        var dispatcher = Application.Current?.Dispatcher;
        if (dispatcher is null || dispatcher.CheckAccess())
        {
            ApplySnapshot(snapshot);
        }
        else
        {
            dispatcher.InvokeAsync(() => ApplySnapshot(snapshot));
        }
    }

    private void OnSettingsChanged(object? sender, AppSettings settings)
    {
        var dispatcher = Application.Current?.Dispatcher;
        if (dispatcher is null || dispatcher.CheckAccess())
        {
            Config = settings.MediaServer.Clone();
            SyncEnabledState(settings);
        }
        else
        {
            dispatcher.InvokeAsync(() =>
            {
                Config = settings.MediaServer.Clone();
                SyncEnabledState(settings);
            });
        }
    }

    private void ApplySnapshot(MediaServerSnapshot snapshot)
    {
        Status = snapshot.Status;
        LastUpdatedLabel = $"Dernier relevé à {snapshot.LastUpdatedUtc.ToLocalTime():HH:mm:ss}";

        if (!string.IsNullOrWhiteSpace(snapshot.DiagnosticMessage))
        {
            ActionFeedback = snapshot.DiagnosticMessage;
        }

        ActiveStreams.Clear();
        foreach (var stream in snapshot.ActiveStreams)
        {
            ActiveStreams.Add(stream);
        }
        HasActiveStreams = ActiveStreams.Count > 0;
        HasNoActiveStreams = ActiveStreams.Count == 0;

        RecentMovies.Clear();
        foreach (var movie in snapshot.RecentMovies)
        {
            RecentMovies.Add(movie);
        }
        HasRecentMovies = RecentMovies.Count > 0;
        HasNoRecentMovies = RecentMovies.Count == 0;

        RemoteDisks.Clear();
        foreach (var disk in snapshot.RemoteDisks)
        {
            RemoteDisks.Add(disk);
        }
        HasRemoteDisks = RemoteDisks.Count > 0;
        HasNoRemoteDisks = RemoteDisks.Count == 0;
    }

    [RelayCommand]
    private async Task RefreshNowAsync()
    {
        if (IsBusy)
        {
            return;
        }

        IsBusy = true;
        ActionFeedback = "Actualisation du PC 2 en cours...";
        try
        {
            await _mediaServerService.RefreshNowAsync();
            ActionFeedback = string.Empty;
        }
        finally
        {
            IsBusy = false;
        }
    }

    [RelayCommand]
    private void OpenMediaApp()
    {
        var url = Config.MediaAppUrl?.Trim();
        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri) ||
            (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps))
        {
            _alertService.AddWarning(
                "URL de l'application média invalide. Vérifiez Paramètres.",
                "Serveur Média");
            return;
        }

        try
        {
            Process.Start(new ProcessStartInfo(uri.ToString()) { UseShellExecute = true });
        }
        catch (Exception ex)
        {
            _alertService.AddWarning(
                $"Impossible d'ouvrir {uri} : {ex.Message}",
                "Serveur Média");
        }
    }

    [RelayCommand]
    private async Task WakeServerAsync()
    {
        if (IsBusy)
        {
            return;
        }

        IsBusy = true;
        ActionFeedback = $"Envoi du paquet magique Wake-on-LAN vers {Config.MacAddress}...";
        try
        {
            var sent = await _mediaServerService.WakeServerAsync();
            ActionFeedback = sent
                ? $"Paquet magique envoyé à {Config.MacAddress} (255.255.255.255:9)."
                : "Échec de l'envoi Wake-on-LAN.";
        }
        finally
        {
            IsBusy = false;
        }
    }

    [RelayCommand]
    private async Task RestartVideoServiceAsync()
    {
        if (IsBusy)
        {
            return;
        }

        var confirmation = MessageBox.Show(
            $"Voulez-vous redémarrer le service vidéo « {Config.VideoServiceName} » sur le PC 2 ({Config.IpAddress}) ?\n\nLes lectures en cours seront interrompues.",
            "Confirmer le redémarrage du service",
            MessageBoxButton.YesNo,
            MessageBoxImage.Warning);

        if (confirmation != MessageBoxResult.Yes)
        {
            return;
        }

        IsBusy = true;
        ActionFeedback = $"Redémarrage du service « {Config.VideoServiceName} » en cours...";
        try
        {
            var ok = await _mediaServerService.RestartVideoServiceAsync();
            ActionFeedback = ok
                ? $"Service « {Config.VideoServiceName} » redémarré."
                : "Échec du redémarrage du service vidéo.";
            if (ok)
            {
                await _mediaServerService.RefreshNowAsync();
            }
        }
        finally
        {
            IsBusy = false;
        }
    }

    [RelayCommand]
    private async Task RestartServerAsync()
    {
        if (IsBusy)
        {
            return;
        }

        var confirmation = MessageBox.Show(
            $"Voulez-vous redémarrer le Serveur Média PC 2 ({Config.IpAddress}) ?\n\nCommande exécutée : shutdown /r /t 5",
            "Confirmer le redémarrage du PC 2",
            MessageBoxButton.YesNo,
            MessageBoxImage.Warning);

        if (confirmation != MessageBoxResult.Yes)
        {
            return;
        }

        IsBusy = true;
        ActionFeedback = $"Redémarrage du PC 2 ({Config.IpAddress}) en cours...";
        try
        {
            var ok = await _mediaServerService.RestartServerAsync();
            ActionFeedback = ok
                ? "Commande de redémarrage envoyée au PC 2 (arrêt dans 5 s)."
                : "Échec du redémarrage distant du PC 2.";
        }
        finally
        {
            IsBusy = false;
        }
    }

    [RelayCommand]
    private async Task ShutdownServerAsync()
    {
        if (IsBusy)
        {
            return;
        }

        var confirmation = MessageBox.Show(
            $"Voulez-vous éteindre proprement le Serveur Média PC 2 ({Config.IpAddress}) ?\n\nCommande exécutée : shutdown /s /t 5",
            "Confirmer l'extinction du PC 2",
            MessageBoxButton.YesNo,
            MessageBoxImage.Warning);

        if (confirmation != MessageBoxResult.Yes)
        {
            return;
        }

        IsBusy = true;
        ActionFeedback = $"Extinction du PC 2 ({Config.IpAddress}) en cours...";
        try
        {
            var ok = await _mediaServerService.ShutdownServerAsync();
            ActionFeedback = ok
                ? "Commande d'extinction envoyée au PC 2 (arrêt dans 5 s)."
                : "Échec de l'extinction distante du PC 2.";
        }
        finally
        {
            IsBusy = false;
        }
    }
}
