using System.Collections.ObjectModel;
using System.Collections.Specialized;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using MonDashboard.Models;
using MonDashboard.Services;

namespace MonDashboard.ViewModels;

public partial class MainViewModel : ObservableObject
{
    private readonly IAlertService _alertService;
    private readonly ISettingsService _settingsService;
    private readonly IThemeService _themeService;

    [ObservableProperty]
    private string _applicationTitle = "MonDashboard";

    [ObservableProperty]
    private bool _isAlertPanelOpen = true;

    [ObservableProperty]
    private string _selectedFilter = "All";

    [ObservableProperty]
    private int _totalAlertCount;

    [ObservableProperty]
    private int _criticalAlertCount;

    [ObservableProperty]
    private bool _hasNoFilteredAlerts = true;

    public ObservableCollection<AlertItem> FilteredAlerts { get; } = new();

    public MainViewModel(
        IAlertService alertService,
        ISettingsService settingsService,
        IThemeService themeService)
    {
        _alertService = alertService;
        _settingsService = settingsService;
        _themeService = themeService;

        ApplyAppearance(_settingsService.CurrentSettings.Appearance);

        _alertService.Alerts.CollectionChanged += OnAlertsCollectionChanged;
        _settingsService.SettingsChanged += (_, settings) => ApplyAppearance(settings.Appearance);
        _themeService.AppearanceChanged += (_, appearance) => ApplyAppearance(appearance);
        RefreshFilteredAlerts();
    }

    private void ApplyAppearance(AppearanceSettings? appearance)
    {
        var title = string.IsNullOrWhiteSpace(appearance?.CustomAppTitle)
            ? "MonDashboard"
            : appearance.CustomAppTitle.Trim();
        ApplicationTitle = title;
    }

    public string AlertPanelToggleLabel => IsAlertPanelOpen
        ? "Masquer le journal"
        : $"Alertes ({TotalAlertCount})";

    partial void OnIsAlertPanelOpenChanged(bool value)
    {
        OnPropertyChanged(nameof(AlertPanelToggleLabel));
    }

    partial void OnTotalAlertCountChanged(int value)
    {
        OnPropertyChanged(nameof(AlertPanelToggleLabel));
    }

    partial void OnSelectedFilterChanged(string value)
    {
        RefreshFilteredAlerts();
    }

    private void OnAlertsCollectionChanged(object? sender, NotifyCollectionChangedEventArgs e)
    {
        RefreshFilteredAlerts();
    }

    private void RefreshFilteredAlerts()
    {
        var all = _alertService.Alerts;
        TotalAlertCount = all.Count;
        CriticalAlertCount = all.Count(a => a.Level == AlertLevel.Critical);

        FilteredAlerts.Clear();

        foreach (var item in all)
        {
            var matches = SelectedFilter switch
            {
                "Info" => item.Level == AlertLevel.Info,
                "Warning" => item.Level == AlertLevel.Warning,
                "Critical" => item.Level == AlertLevel.Critical,
                _ => true
            };

            if (matches)
            {
                FilteredAlerts.Add(item);
            }
        }

        HasNoFilteredAlerts = FilteredAlerts.Count == 0;
    }

    [RelayCommand]
    private void ToggleAlertPanel()
    {
        IsAlertPanelOpen = !IsAlertPanelOpen;
    }

    [RelayCommand]
    private void SetFilter(string filter)
    {
        SelectedFilter = string.IsNullOrWhiteSpace(filter) ? "All" : filter;
    }

    [RelayCommand]
    private void ClearAlerts()
    {
        _alertService.ClearAlerts();
    }

    [RelayCommand]
    private void RemoveAlert(Guid alertId)
    {
        _alertService.RemoveAlert(alertId);
    }

    public void LogTrayMinimized()
    {
        _alertService.AddInfo(
            "Fenêtre réduite dans la zone de notification Windows (System Tray).",
            "System Tray");
    }

    public void LogTrayRestored()
    {
        _alertService.AddInfo(
            "Fenêtre restaurée depuis la zone de notification.",
            "System Tray");
    }
}
