namespace MonDashboard.Models;

public enum DiskHealthStatus
{
    Healthy,
    Warning,
    Critical
}

public sealed class DiskInfo
{
    public string DriveLetter { get; init; } = string.Empty;

    public string VolumeLabel { get; init; } = string.Empty;

    public string ModelName { get; init; } = string.Empty;

    public double UsedSpaceGb { get; init; }

    public double FreeSpaceGb { get; init; }

    public double TotalSpaceGb { get; init; }

    public double UsagePercent { get; init; }

    public double? SmartTemperatureCelsius { get; init; }

    public DiskHealthStatus HealthStatus { get; init; } = DiskHealthStatus.Healthy;

    public string SmartSummary { get; init; } = "Aucune anomalie SMART détectée";

    public string DisplayName
    {
        get
        {
            var label = string.IsNullOrWhiteSpace(VolumeLabel) ? "Disque local" : VolumeLabel;
            return string.IsNullOrWhiteSpace(DriveLetter) ? label : $"{DriveLetter} ({label})";
        }
    }

    public string FormattedSpaceSummary =>
        $"{UsedSpaceGb:F1} Go utilisés / {TotalSpaceGb:F0} Go ({UsagePercent:F0} %)";

    public string FormattedFreeSpace => $"{FreeSpaceGb:F1} Go libres";

    public string FormattedTemperature =>
        SmartTemperatureCelsius.HasValue ? $"{SmartTemperatureCelsius.Value:F0} °C" : "N/D";

    public string HealthLabel => HealthStatus switch
    {
        DiskHealthStatus.Healthy => "Sain",
        DiskHealthStatus.Warning => "Attention",
        DiskHealthStatus.Critical => "Critique",
        _ => "Sain"
    };

    public string UsageBarColorHex => UsagePercent switch
    {
        >= 95.0 => "#EF4444",
        > 85.0 => "#F59E0B",
        _ => "#60CDFF"
    };

    public string HealthColorHex => HealthStatus switch
    {
        DiskHealthStatus.Critical => "#EF4444",
        DiskHealthStatus.Warning => "#F59E0B",
        _ => "#22C55E"
    };
}
