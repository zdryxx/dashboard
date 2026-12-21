namespace MonDashboard.Models;

public sealed class MediaServerConfig
{
    public string IpAddress { get; set; } = string.Empty;

    public string MacAddress { get; set; } = string.Empty;

    public string MediaAppUrl { get; set; } = string.Empty;

    public string MediaApiKey { get; set; } = string.Empty;

    public string SshUsername { get; set; } = string.Empty;

    public string SshPassword { get; set; } = string.Empty;

    public string VideoServiceName { get; set; } = string.Empty;

    public string MoviesFolderPath { get; set; } = string.Empty;

    public MediaServerConfig Clone() => new()
    {
        IpAddress = IpAddress,
        MacAddress = MacAddress,
        MediaAppUrl = MediaAppUrl,
        MediaApiKey = MediaApiKey,
        SshUsername = SshUsername,
        SshPassword = SshPassword,
        VideoServiceName = VideoServiceName,
        MoviesFolderPath = MoviesFolderPath
    };
}

public sealed record MediaConnectionTestResult(
    bool PingSuccess,
    long PingLatencyMs,
    bool SshSuccess,
    string Summary);

public sealed class MediaServerStatus
{
    public bool IsOnline { get; init; }

    public bool IsAppResponding { get; init; }

    public long LatencyMs { get; init; }

    public double CpuUsage { get; init; }

    public double RamUsagePercent { get; init; }

    public string Uptime { get; init; } = "Indisponible";

    public string StatusLabel => IsOnline ? "PC 2 En ligne" : "PC 2 Hors ligne";

    public string AppStatusLabel => IsAppResponding ? "Application vidéo opérationnelle" : "Application vidéo injoignable";

    public string StatusColorHex => IsOnline ? "#22C55E" : "#EF4444";

    public string AppStatusColorHex => IsAppResponding ? "#22C55E" : "#F59E0B";

    public string FormattedLatency => IsOnline ? $"{LatencyMs} ms" : "—";

    public string FormattedCpu => $"{CpuUsage:F0} %";

    public string FormattedRam => $"{RamUsagePercent:F0} %";
}

public sealed class ActiveStreamInfo
{
    public string Title { get; init; } = string.Empty;

    public string User { get; init; } = string.Empty;

    public string ResolutionOrQuality { get; init; } = "1080p - Direct Play";

    public double ProgressPercent { get; init; }

    public string FormattedProgress => $"{ProgressPercent:F0} %";
}

public sealed class RecentMovieItem
{
    public string Title { get; init; } = string.Empty;

    public DateTime AddedDate { get; init; } = DateTime.Now;

    public double? FileSizeGb { get; init; }

    public string FormattedAddedDate => AddedDate.ToString("dd/MM/yyyy HH:mm");

    public string FormattedSize => FileSizeGb.HasValue ? $"{FileSizeGb.Value:F1} Go" : "—";
}

public sealed class MediaServerSnapshot
{
    public MediaServerStatus Status { get; init; } = new();

    public IReadOnlyList<ActiveStreamInfo> ActiveStreams { get; init; } = Array.Empty<ActiveStreamInfo>();

    public IReadOnlyList<RecentMovieItem> RecentMovies { get; init; } = Array.Empty<RecentMovieItem>();

    public IReadOnlyList<DiskInfo> RemoteDisks { get; init; } = Array.Empty<DiskInfo>();

    public DateTime LastUpdatedUtc { get; init; } = DateTime.UtcNow;

    public string? DiagnosticMessage { get; init; }
}
