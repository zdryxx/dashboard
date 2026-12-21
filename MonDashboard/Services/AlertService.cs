using System.Collections.ObjectModel;
using System.Windows;
using MonDashboard.Models;

namespace MonDashboard.Services;

public interface IAlertService
{
    ObservableCollection<AlertItem> Alerts { get; }

    event EventHandler<AlertItem>? AlertAdded;

    /// <summary>
    /// Déclenché lorsqu'une alerte Warning ou Critical doit afficher une notification système Windows.
    /// </summary>
    event EventHandler<AlertItem>? WindowsNotificationRequested;

    void AddAlert(AlertLevel level, string message, string source = "Système");
    void AddInfo(string message, string source = "Système");
    void AddWarning(string message, string source = "Système");
    void AddCritical(string message, string source = "Système");
    void RemoveAlert(Guid id);
    void ClearAlerts();
}

public sealed class AlertService : IAlertService
{
    private const int MaxAlertHistory = 200;

    private readonly ISettingsService _settingsService;

    public ObservableCollection<AlertItem> Alerts { get; } = new();

    public event EventHandler<AlertItem>? AlertAdded;

    public event EventHandler<AlertItem>? WindowsNotificationRequested;

    public AlertService(ISettingsService settingsService)
    {
        _settingsService = settingsService;
    }

    public void AddAlert(AlertLevel level, string message, string source = "Système")
    {
        if (string.IsNullOrWhiteSpace(message))
        {
            return;
        }

        var item = new AlertItem
        {
            Timestamp = DateTime.Now,
            Level = level,
            Source = string.IsNullOrWhiteSpace(source) ? "Système" : source.Trim(),
            Message = message.Trim()
        };

        RunOnUiThread(() =>
        {
            Alerts.Insert(0, item);

            while (Alerts.Count > MaxAlertHistory)
            {
                Alerts.RemoveAt(Alerts.Count - 1);
            }

            AlertAdded?.Invoke(this, item);

            if ((level == AlertLevel.Warning || level == AlertLevel.Critical)
                && _settingsService.CurrentSettings.EnableWindowsNotifications)
            {
                WindowsNotificationRequested?.Invoke(this, item);
            }
        });
    }

    public void AddInfo(string message, string source = "Système") =>
        AddAlert(AlertLevel.Info, message, source);

    public void AddWarning(string message, string source = "Système") =>
        AddAlert(AlertLevel.Warning, message, source);

    public void AddCritical(string message, string source = "Système") =>
        AddAlert(AlertLevel.Critical, message, source);

    public void RemoveAlert(Guid id)
    {
        RunOnUiThread(() =>
        {
            var existing = Alerts.FirstOrDefault(a => a.Id == id);
            if (existing is not null)
            {
                Alerts.Remove(existing);
            }
        });
    }

    public void ClearAlerts()
    {
        RunOnUiThread(() => Alerts.Clear());
    }

    private static void RunOnUiThread(Action action)
    {
        var dispatcher = Application.Current?.Dispatcher;
        if (dispatcher is null || dispatcher.CheckAccess())
        {
            action();
            return;
        }

        dispatcher.Invoke(action);
    }
}
