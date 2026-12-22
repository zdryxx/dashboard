using System.Collections.ObjectModel;
using System.Text.Json.Serialization;
using CommunityToolkit.Mvvm.ComponentModel;

namespace MonDashboard.Models;

/// <summary>
/// État d'une sonde de supervision façon Uptime Kuma.
/// </summary>
public enum CheckStatus
{
    Pending,
    Up,
    Degraded,
    Down
}

/// <summary>
/// Sous-contrôle renvoyé par un endpoint /api/health (ex. BDD, Redis, Queue).
/// </summary>
public sealed class HealthDetailItem
{
    public string Name { get; init; } = string.Empty;

    public string Status { get; init; } = string.Empty;

    public CheckStatus Level { get; init; } = CheckStatus.Pending;

    public string StatusColorHex => Level switch
    {
        CheckStatus.Up => "#22C55E",
        CheckStatus.Degraded => "#F59E0B",
        CheckStatus.Down => "#EF4444",
        _ => "#9CA3AF"
    };
}

/// <summary>
/// Barre individuelle dans l'historique des 30 derniers contrôles (façon Uptime Kuma).
/// </summary>
public sealed class MonitorHistoryEntry
{
    public CheckStatus Status { get; init; } = CheckStatus.Pending;

    public DateTime? CheckedAt { get; init; }

    public long? LatencyMs { get; init; }

    public string Badge { get; init; } = "En attente";

    public string ColorHex => Status switch
    {
        CheckStatus.Up => "#22C55E",
        CheckStatus.Degraded => "#F59E0B",
        CheckStatus.Down => "#EF4444",
        _ => "#2E3440"
    };

    public string TooltipText => CheckedAt.HasValue
        ? $"{CheckedAt.Value:HH:mm:ss} · {Badge}{(LatencyMs.HasValue ? $" ({LatencyMs.Value} ms)" : string.Empty)}"
        : "Aucun relevé";
}

/// <summary>
/// Configuration persistée d'une cible dans %AppData%\MonDashboard\monitors.json.
/// </summary>
public sealed class MonitorConfig
{
    public string Id { get; set; } = Guid.NewGuid().ToString("D");

    public string Name { get; set; } = string.Empty;

    /// <summary>
    /// Type de sonde : "Http", "HealthApi", "Ping", "Tcp".
    /// </summary>
    public string Type { get; set; } = "Http";

    public string Target { get; set; } = string.Empty;

    public int IntervalSeconds { get; set; } = 30;

    /// <summary>
    /// Adresse MAC optionnelle (utilisée uniquement pour Wake-on-LAN sur les sondes Ping).
    /// </summary>
    public string OptionalMacAddress { get; set; } = string.Empty;

    public bool NotifyOnDown { get; set; } = true;

    public MonitorConfig Clone() => new()
    {
        Id = Id,
        Name = Name,
        Type = Type,
        Target = Target,
        IntervalSeconds = IntervalSeconds,
        OptionalMacAddress = OptionalMacAddress,
        NotifyOnDown = NotifyOnDown
    };

    public void Normalize()
    {
        Id = string.IsNullOrWhiteSpace(Id) ? Guid.NewGuid().ToString("D") : Id.Trim();
        Name = (Name ?? string.Empty).Trim();
        Type = (Type ?? "Http").Trim() switch
        {
            "HealthApi" => "HealthApi",
            "Ping" => "Ping",
            "Tcp" => "Tcp",
            _ => "Http"
        };
        Target = (Target ?? string.Empty).Trim();
        IntervalSeconds = Math.Clamp(IntervalSeconds, 5, 3600);
        OptionalMacAddress = (OptionalMacAddress ?? string.Empty).Trim().ToUpperInvariant();
    }
}

/// <summary>
/// Résultat d'une vérification asynchrone exécutée par UptimeService.
/// </summary>
public sealed class MonitorCheckResult
{
    public CheckStatus Status { get; init; } = CheckStatus.Pending;

    public long? LatencyMs { get; init; }

    public string StatusBadge { get; init; } = "En attente";

    public string HealthSummary { get; init; } = string.Empty;

    public List<HealthDetailItem> HealthDetails { get; init; } = new();

    public DateTime CheckedAt { get; init; } = DateTime.Now;
}

/// <summary>
/// Élément observable affiché dans la vue Supervision (configuration + état temps réel en mémoire).
/// </summary>
public partial class MonitorItem : ObservableObject
{
    public const int MaxHistoryCount = 30;

    public string Id { get; set; } = Guid.NewGuid().ToString("D");

    [ObservableProperty]
    private string _name = string.Empty;

    [ObservableProperty]
    private string _type = "Http";

    [ObservableProperty]
    private string _target = string.Empty;

    [ObservableProperty]
    private int _intervalSeconds = 30;

    [ObservableProperty]
    private string _optionalMacAddress = string.Empty;

    [ObservableProperty]
    private bool _notifyOnDown = true;

    // --- État temps réel (en mémoire, non sérialisé) ---
    [ObservableProperty]
    [JsonIgnore]
    private CheckStatus _status = CheckStatus.Pending;

    [ObservableProperty]
    [JsonIgnore]
    private long? _latencyMs;

    [ObservableProperty]
    [JsonIgnore]
    private string _statusBadge = "En attente";

    [ObservableProperty]
    [JsonIgnore]
    private string _healthSummary = string.Empty;

    [ObservableProperty]
    [JsonIgnore]
    private DateTime? _lastChecked;

    [ObservableProperty]
    [JsonIgnore]
    private double _uptimePercent;

    [ObservableProperty]
    [JsonIgnore]
    private bool _isDetailsExpanded;

    [JsonIgnore]
    public ObservableCollection<HealthDetailItem> HealthDetails { get; } = new();

    [JsonIgnore]
    public ObservableCollection<MonitorHistoryEntry> History { get; } = new();

    [JsonIgnore]
    public string StatusDotColorHex => Status switch
    {
        CheckStatus.Up => "#22C55E",
        CheckStatus.Degraded => "#F59E0B",
        CheckStatus.Down => "#EF4444",
        _ => "#6B7280"
    };

    [JsonIgnore]
    public string BadgeBackgroundHex => Status switch
    {
        CheckStatus.Up => "#1F22C55E",
        CheckStatus.Degraded => "#24F59E0B",
        CheckStatus.Down => "#24EF4444",
        _ => "#1F9CA3AF"
    };

    [JsonIgnore]
    public string BadgeForegroundHex => Status switch
    {
        CheckStatus.Up => "#4ADE80",
        CheckStatus.Degraded => "#FBBF24",
        CheckStatus.Down => "#F87171",
        _ => "#9CA3AF"
    };

    [JsonIgnore]
    public string LatencyDisplay => LatencyMs.HasValue ? $"{LatencyMs.Value} ms" : "—";

    [JsonIgnore]
    public string UptimeDisplay => LastChecked.HasValue ? $"{UptimePercent:F0} %" : "—";

    [JsonIgnore]
    public string TypeLabel => Type switch
    {
        "HealthApi" => "API Health",
        "Ping" => "Ping",
        "Tcp" => "TCP",
        _ => "HTTP"
    };

    [JsonIgnore]
    public bool HasHealthSummary => !string.IsNullOrWhiteSpace(HealthSummary);

    [JsonIgnore]
    public bool HasHealthDetails => HealthDetails.Count > 0;

    [JsonIgnore]
    public bool HasHealthInfo => HasHealthSummary || HasHealthDetails;

    [JsonIgnore]
    public bool CanOpenInBrowser =>
        string.Equals(Type, "Http", StringComparison.OrdinalIgnoreCase)
        || string.Equals(Type, "HealthApi", StringComparison.OrdinalIgnoreCase);

    [JsonIgnore]
    public bool CanWakeOnLan => !string.IsNullOrWhiteSpace(OptionalMacAddress);

    [JsonIgnore]
    public string LastCheckedDisplay => LastChecked.HasValue
        ? $"Dernier test : {LastChecked.Value:HH:mm:ss}"
        : "En attente du premier test";

    public MonitorItem()
    {
        EnsureHistorySlots();
    }

    public static MonitorItem FromConfig(MonitorConfig config)
    {
        var copy = config.Clone();
        copy.Normalize();
        var item = new MonitorItem
        {
            Id = copy.Id,
            Name = copy.Name,
            Type = copy.Type,
            Target = copy.Target,
            IntervalSeconds = copy.IntervalSeconds,
            OptionalMacAddress = copy.OptionalMacAddress,
            NotifyOnDown = copy.NotifyOnDown
        };
        item.EnsureHistorySlots();
        return item;
    }

    public MonitorConfig ToConfig() => new()
    {
        Id = Id,
        Name = Name,
        Type = Type,
        Target = Target,
        IntervalSeconds = IntervalSeconds,
        OptionalMacAddress = OptionalMacAddress,
        NotifyOnDown = NotifyOnDown
    };

    public void EnsureHistorySlots()
    {
        while (History.Count < MaxHistoryCount)
        {
            History.Insert(0, new MonitorHistoryEntry());
        }

        while (History.Count > MaxHistoryCount)
        {
            History.RemoveAt(0);
        }
    }

    public void ApplyCheckResult(MonitorCheckResult result)
    {
        Status = result.Status;
        LatencyMs = result.LatencyMs;
        StatusBadge = string.IsNullOrWhiteSpace(result.StatusBadge) ? "En attente" : result.StatusBadge;
        HealthSummary = result.HealthSummary ?? string.Empty;
        LastChecked = result.CheckedAt;

        HealthDetails.Clear();
        foreach (var detail in result.HealthDetails)
        {
            HealthDetails.Add(detail);
        }

        EnsureHistorySlots();
        if (History.Count >= MaxHistoryCount)
        {
            History.RemoveAt(0);
        }

        History.Add(new MonitorHistoryEntry
        {
            Status = result.Status,
            CheckedAt = result.CheckedAt,
            LatencyMs = result.LatencyMs,
            Badge = StatusBadge
        });

        var measured = History.Where(h => h.Status != CheckStatus.Pending).ToList();
        if (measured.Count > 0)
        {
            var healthyCount = measured.Count(h => h.Status is CheckStatus.Up or CheckStatus.Degraded);
            UptimePercent = Math.Round(healthyCount * 100.0 / measured.Count, 1);
        }
        else
        {
            UptimePercent = 0;
        }

        OnPropertyChanged(nameof(HasHealthSummary));
        OnPropertyChanged(nameof(HasHealthDetails));
        OnPropertyChanged(nameof(HasHealthInfo));
        OnPropertyChanged(nameof(UptimeDisplay));
        OnPropertyChanged(nameof(LastCheckedDisplay));
    }

    public void HydrateFromService(
        IReadOnlyList<MonitorHistoryEntry> history,
        MonitorCheckResult? latest)
    {
        if (history.Count > 0)
        {
            History.Clear();
            foreach (var entry in history)
            {
                History.Add(entry);
            }
            EnsureHistorySlots();
        }

        if (latest is not null)
        {
            Status = latest.Status;
            LatencyMs = latest.LatencyMs;
            StatusBadge = string.IsNullOrWhiteSpace(latest.StatusBadge) ? "En attente" : latest.StatusBadge;
            HealthSummary = latest.HealthSummary ?? string.Empty;
            LastChecked = latest.CheckedAt;

            HealthDetails.Clear();
            foreach (var detail in latest.HealthDetails)
            {
                HealthDetails.Add(detail);
            }

            var measured = History.Where(h => h.Status != CheckStatus.Pending).ToList();
            UptimePercent = measured.Count > 0
                ? Math.Round(
                    measured.Count(h => h.Status is CheckStatus.Up or CheckStatus.Degraded) * 100.0 / measured.Count,
                    1)
                : 0;

            OnPropertyChanged(nameof(HasHealthSummary));
            OnPropertyChanged(nameof(HasHealthDetails));
            OnPropertyChanged(nameof(HasHealthInfo));
            OnPropertyChanged(nameof(UptimeDisplay));
            OnPropertyChanged(nameof(LastCheckedDisplay));
        }
    }

    partial void OnStatusChanged(CheckStatus value)
    {
        OnPropertyChanged(nameof(StatusDotColorHex));
        OnPropertyChanged(nameof(BadgeBackgroundHex));
        OnPropertyChanged(nameof(BadgeForegroundHex));
    }

    partial void OnLatencyMsChanged(long? value) => OnPropertyChanged(nameof(LatencyDisplay));

    partial void OnUptimePercentChanged(double value) => OnPropertyChanged(nameof(UptimeDisplay));

    partial void OnLastCheckedChanged(DateTime? value)
    {
        OnPropertyChanged(nameof(UptimeDisplay));
        OnPropertyChanged(nameof(LastCheckedDisplay));
    }

    partial void OnHealthSummaryChanged(string value)
    {
        OnPropertyChanged(nameof(HasHealthSummary));
        OnPropertyChanged(nameof(HasHealthInfo));
    }

    partial void OnTypeChanged(string value)
    {
        OnPropertyChanged(nameof(TypeLabel));
        OnPropertyChanged(nameof(CanOpenInBrowser));
    }

    partial void OnOptionalMacAddressChanged(string value) => OnPropertyChanged(nameof(CanWakeOnLan));
}
