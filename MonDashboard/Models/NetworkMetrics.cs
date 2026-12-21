namespace MonDashboard.Models;

public sealed class NetworkMetrics
{
    public DateTime Timestamp { get; init; } = DateTime.Now;

    public string AdapterName { get; init; } = "Interface active";

    public string PingTarget { get; init; } = "1.1.1.1";

    public double DownloadMbps { get; init; }

    public double UploadMbps { get; init; }

    public double? PingMs { get; init; }

    public double PacketLossPercent { get; init; }

    public int ConsecutivePingFailures { get; init; }

    public bool IsOnline { get; init; } = true;

    public string FormattedDownload => Services.NetworkService.FormatSpeed(DownloadMbps);

    public string FormattedUpload => Services.NetworkService.FormatSpeed(UploadMbps);
}
