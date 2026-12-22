using System.Collections.ObjectModel;
using System.Diagnostics;
using System.Windows;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using MonDashboard.Models;
using MonDashboard.Services;

namespace MonDashboard.ViewModels;

public sealed record MonitorTypeOption(string Key, string Label, string Placeholder);

/// <summary>
/// ViewModel de la page Supervision (façon Uptime Kuma : HTTP, /api/health, Ping, TCP + Wake-on-LAN).
/// Conserve le nom MediaServerViewModel pour maintenir la compatibilité avec la navigation existante.
/// </summary>
public partial class MediaServerViewModel : ObservableObject
{
    private readonly IUptimeService _uptimeService;
    private readonly ISettingsService _settingsService;
    private readonly IAlertService _alertService;

    public IReadOnlyList<MonitorTypeOption> MonitorTypeOptions { get; } =
    [
        new("Http", "Site Web (HTTP/HTTPS)", "https://monsite.fr"),
        new("HealthApi", "API Health (/api/health)", "https://monsite.fr/api/health"),
        new("Ping", "PC / Appareil (Ping)", "192.168.1.50"),
        new("Tcp", "Port TCP", "192.168.1.50:5432")
    ];

    public ObservableCollection<MonitorItem> Monitors { get; } = new();

    [ObservableProperty]
    private bool _isCheckingAll;

    [ObservableProperty]
    private bool _isAddFormOpen;

    [ObservableProperty]
    private string _newName = string.Empty;

    [ObservableProperty]
    private string _selectedMonitorType = "Http";

    [ObservableProperty]
    private string _newTarget = string.Empty;

    [ObservableProperty]
    private string _newOptionalMacAddress = string.Empty;

    [ObservableProperty]
    private string _formError = string.Empty;

    public bool HasFormError => !string.IsNullOrWhiteSpace(FormError);

    public bool HasNoMonitors => Monitors.Count == 0;

    public bool HasMonitors => Monitors.Count > 0;

    public bool IsPingTypeSelected =>
        string.Equals(SelectedMonitorType, "Ping", StringComparison.OrdinalIgnoreCase);

    public string TargetPlaceholder =>
        MonitorTypeOptions.FirstOrDefault(o =>
            string.Equals(o.Key, SelectedMonitorType, StringComparison.OrdinalIgnoreCase))?.Placeholder
        ?? "https://monsite.fr";

    public string GlobalSummaryText
    {
        get
        {
            if (Monitors.Count == 0)
            {
                return "Aucune cible configurée";
            }

            var onlineCount = Monitors.Count(m => m.Status == CheckStatus.Up);
            var degradedCount = Monitors.Count(m => m.Status == CheckStatus.Degraded);

            if (degradedCount > 0)
            {
                return $"{onlineCount} / {Monitors.Count} services en ligne · {degradedCount} dégradé(s)";
            }

            return $"{onlineCount} / {Monitors.Count} services en ligne";
        }
    }

    public MediaServerViewModel(
        IUptimeService uptimeService,
        ISettingsService settingsService,
        IAlertService alertService)
    {
        _uptimeService = uptimeService;
        _settingsService = settingsService;
        _alertService = alertService;

        _uptimeService.MonitorsListChanged += OnMonitorsListChanged;
        _uptimeService.MonitorChecked += OnMonitorChecked;

        SyncMonitorsFromService();
    }

    partial void OnSelectedMonitorTypeChanged(string value)
    {
        OnPropertyChanged(nameof(IsPingTypeSelected));
        OnPropertyChanged(nameof(TargetPlaceholder));
        if (!IsPingTypeSelected)
        {
            NewOptionalMacAddress = string.Empty;
        }
    }

    partial void OnFormErrorChanged(string value) => OnPropertyChanged(nameof(HasFormError));

    [RelayCommand]
    private void ToggleAddForm()
    {
        IsAddFormOpen = !IsAddFormOpen;
        FormError = string.Empty;
    }

    [RelayCommand]
    private void CancelAddForm()
    {
        IsAddFormOpen = false;
        FormError = string.Empty;
        NewName = string.Empty;
        NewTarget = string.Empty;
        NewOptionalMacAddress = string.Empty;
    }

    [RelayCommand]
    private void AddMonitor()
    {
        FormError = string.Empty;

        var name = (NewName ?? string.Empty).Trim();
        var target = (NewTarget ?? string.Empty).Trim();
        var mac = IsPingTypeSelected ? (NewOptionalMacAddress ?? string.Empty).Trim() : string.Empty;

        if (string.IsNullOrWhiteSpace(name))
        {
            FormError = "Indiquez un nom pour cette cible (ex. Mon Site Web ou PC Salon).";
            return;
        }

        if (string.IsNullOrWhiteSpace(target))
        {
            FormError = $"Renseignez la cible ({TargetPlaceholder}).";
            return;
        }

        if (string.Equals(SelectedMonitorType, "Tcp", StringComparison.OrdinalIgnoreCase) && !target.Contains(':'))
        {
            FormError = "Pour une sonde TCP, utilisez le format hôte:port (ex. 192.168.1.50:5432).";
            return;
        }

        if (!string.IsNullOrWhiteSpace(mac))
        {
            var hexCount = mac.Count(Uri.IsHexDigit);
            if (hexCount != 12)
            {
                FormError = "Adresse MAC invalide (format attendu : AA:BB:CC:DD:EE:FF).";
                return;
            }
        }

        var config = new MonitorConfig
        {
            Name = name,
            Type = SelectedMonitorType,
            Target = target,
            IntervalSeconds = _settingsService.CurrentSettings.UptimeCheckIntervalSeconds,
            OptionalMacAddress = mac,
            NotifyOnDown = true
        };

        _uptimeService.AddMonitor(config);
        _alertService.AddInfo($"Cible de supervision ajoutée : {name} ({target}).", "Supervision");

        NewName = string.Empty;
        NewTarget = string.Empty;
        NewOptionalMacAddress = string.Empty;
        IsAddFormOpen = false;
    }

    [RelayCommand]
    private async Task CheckAllNowAsync()
    {
        if (IsCheckingAll || Monitors.Count == 0)
        {
            return;
        }

        IsCheckingAll = true;
        try
        {
            await _uptimeService.CheckAllNowAsync();
        }
        finally
        {
            IsCheckingAll = false;
        }
    }

    [RelayCommand]
    private void OpenMonitorUrl(MonitorItem? item)
    {
        if (item is null || !item.CanOpenInBrowser)
        {
            return;
        }

        var url = _uptimeService.ResolveBrowserUrl(item.Target, item.Type);
        if (string.IsNullOrWhiteSpace(url))
        {
            return;
        }

        try
        {
            Process.Start(new ProcessStartInfo
            {
                FileName = url,
                UseShellExecute = true
            });
        }
        catch (Exception ex)
        {
            _alertService.AddWarning($"Impossible d'ouvrir {url} : {ex.Message}", "Supervision");
        }
    }

    [RelayCommand]
    private async Task WakeMonitorAsync(MonitorItem? item)
    {
        if (item is null || !item.CanWakeOnLan)
        {
            return;
        }

        await _uptimeService.SendWakeOnLanAsync(item.OptionalMacAddress);
    }

    [RelayCommand]
    private void ToggleHealthDetails(MonitorItem? item)
    {
        if (item is null || !item.HasHealthDetails)
        {
            return;
        }

        item.IsDetailsExpanded = !item.IsDetailsExpanded;
    }

    [RelayCommand]
    private void RemoveMonitor(MonitorItem? item)
    {
        if (item is null)
        {
            return;
        }

        if (_uptimeService.RemoveMonitor(item.Id))
        {
            _alertService.AddInfo($"Cible supprimée : {item.Name}.", "Supervision");
        }
    }

    private void OnMonitorsListChanged(object? sender, EventArgs e)
    {
        RunOnUiThread(SyncMonitorsFromService);
    }

    private void OnMonitorChecked(object? sender, MonitorCheckedEventArgs e)
    {
        RunOnUiThread(() =>
        {
            var existing = Monitors.FirstOrDefault(m =>
                string.Equals(m.Id, e.MonitorId, StringComparison.OrdinalIgnoreCase));
            if (existing is not null)
            {
                existing.ApplyCheckResult(e.Result);
                OnPropertyChanged(nameof(GlobalSummaryText));
            }
        });
    }

    private void SyncMonitorsFromService()
    {
        var configs = _uptimeService.GetMonitors();
        var existingById = Monitors.ToDictionary(m => m.Id, StringComparer.OrdinalIgnoreCase);

        Monitors.Clear();
        foreach (var cfg in configs)
        {
            if (existingById.TryGetValue(cfg.Id, out var existing))
            {
                existing.Name = cfg.Name;
                existing.Type = cfg.Type;
                existing.Target = cfg.Target;
                existing.IntervalSeconds = cfg.IntervalSeconds;
                existing.OptionalMacAddress = cfg.OptionalMacAddress;
                existing.NotifyOnDown = cfg.NotifyOnDown;
                Monitors.Add(existing);
            }
            else
            {
                var item = MonitorItem.FromConfig(cfg);
                var history = _uptimeService.GetHistory(cfg.Id);
                var latest = _uptimeService.GetLatestResult(cfg.Id);
                item.HydrateFromService(history, latest);
                Monitors.Add(item);
            }
        }

        OnPropertyChanged(nameof(HasNoMonitors));
        OnPropertyChanged(nameof(HasMonitors));
        OnPropertyChanged(nameof(GlobalSummaryText));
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
}
