using System.Text.Json.Serialization;
using Wpf.Ui.Controls;

namespace MonDashboard.Models;

public sealed class AudioDeviceItem
{
    public Guid Id { get; init; }

    public string Name { get; init; } = string.Empty;

    public bool IsDefault { get; set; }

    public double Volume { get; set; }

    public override string ToString() => Name;
}

[JsonConverter(typeof(JsonStringEnumConverter))]
public enum RoutineActionType
{
    LaunchApp,
    OpenUrl,
    CloseProcess
}

public sealed class RoutineActionItem
{
    public RoutineActionType Type { get; set; } = RoutineActionType.LaunchApp;

    public string Target { get; set; } = string.Empty;

    public string? Arguments { get; set; }

    [JsonIgnore]
    public string TypeLabel => Type switch
    {
        RoutineActionType.LaunchApp => "Lancer appli",
        RoutineActionType.OpenUrl => "Ouvrir URL / URI",
        RoutineActionType.CloseProcess => "Fermer processus",
        _ => "Action"
    };

    [JsonIgnore]
    public string DisplaySummary => string.IsNullOrWhiteSpace(Arguments)
        ? $"{TypeLabel} : {Target}"
        : $"{TypeLabel} : {Target} ({Arguments})";

    public RoutineActionItem Clone() => new()
    {
        Type = Type,
        Target = Target,
        Arguments = Arguments
    };
}

public sealed class RoutineProfile
{
    public Guid Id { get; set; } = Guid.NewGuid();

    public string Name { get; set; } = string.Empty;

    public string Description { get; set; } = string.Empty;

    public string IconSymbol { get; set; } = nameof(SymbolRegular.Flash24);

    public List<RoutineActionItem> Actions { get; set; } = new();

    public Guid? TargetAudioDeviceId { get; set; }

    public string? TargetAudioDeviceName { get; set; }

    public int? TargetVolumePercent { get; set; }

    [JsonIgnore]
    public SymbolRegular ParsedSymbol =>
        Enum.TryParse<SymbolRegular>(IconSymbol, ignoreCase: true, out var symbol)
            ? symbol
            : SymbolRegular.Flash24;

    [JsonIgnore]
    public string SummaryText
    {
        get
        {
            var parts = new List<string>();
            var count = Actions.Count;
            parts.Add(count <= 1 ? $"{count} action" : $"{count} actions");

            if (!string.IsNullOrWhiteSpace(TargetAudioDeviceName))
            {
                var audioPart = TargetVolumePercent.HasValue
                    ? $"{TargetAudioDeviceName} ({TargetVolumePercent.Value} %)"
                    : TargetAudioDeviceName;
                parts.Add(audioPart);
            }
            else if (TargetVolumePercent.HasValue)
            {
                parts.Add($"Volume {TargetVolumePercent.Value} %");
            }

            return string.Join(" • ", parts);
        }
    }

    public RoutineProfile Clone() => new()
    {
        Id = Id,
        Name = Name,
        Description = Description,
        IconSymbol = IconSymbol,
        Actions = Actions.Select(a => a.Clone()).ToList(),
        TargetAudioDeviceId = TargetAudioDeviceId,
        TargetAudioDeviceName = TargetAudioDeviceName,
        TargetVolumePercent = TargetVolumePercent
    };
}
