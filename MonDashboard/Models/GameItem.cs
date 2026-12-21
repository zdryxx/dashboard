namespace MonDashboard.Models;

public sealed class GameItem
{
    public string Name { get; init; } = string.Empty;

    public string LauncherName { get; init; } = string.Empty;

    public string Version { get; init; } = string.Empty;

    public string InstallPath { get; init; } = string.Empty;

    public string LaunchUriOrPath { get; init; } = string.Empty;

    public bool HasUpdate { get; init; }

    public string? AppId { get; init; }

    public string VersionDisplay =>
        string.IsNullOrWhiteSpace(Version) ? "Version N/D" : Version;
}
