namespace MonDashboard.Models;

public sealed class HardwareMetrics
{
    public DateTime Timestamp { get; init; } = DateTime.Now;

    public string CpuName { get; init; } = "Processeur";

    public double CpuUsagePercent { get; init; }

    public double? CpuTemperatureCelsius { get; init; }

    public double RamUsedGb { get; init; }

    public double RamTotalGb { get; init; }

    public double RamUsagePercent { get; init; }

    public string GpuName { get; init; } = "Carte graphique";

    public double GpuUsagePercent { get; init; }

    public double? GpuTemperatureCelsius { get; init; }

    public IReadOnlyList<DiskInfo> Disks { get; init; } = Array.Empty<DiskInfo>();
}
