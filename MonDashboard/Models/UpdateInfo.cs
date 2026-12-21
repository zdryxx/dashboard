namespace MonDashboard.Models;

/// <summary>
/// Informations de mise à jour récupérées depuis l'API GitHub Releases.
/// </summary>
public sealed class UpdateInfo
{
    public string CurrentVersion { get; init; } = "1.0.0";

    public string LatestVersion { get; init; } = "1.0.0";

    public string ReleaseNotes { get; init; } = string.Empty;

    public string DownloadUrl { get; init; } = string.Empty;

    public string AssetFileName { get; init; } = string.Empty;

    public string ReleasePageUrl { get; init; } = string.Empty;

    public bool IsUpdateAvailable { get; init; }

    public string? ErrorMessage { get; init; }

    public bool HasInstallerAsset =>
        !string.IsNullOrWhiteSpace(DownloadUrl) && !string.IsNullOrWhiteSpace(AssetFileName);
}
