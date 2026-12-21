namespace MonDashboard.Models;

public sealed class LauncherInfo
{
    public string Name { get; init; } = string.Empty;

    public bool IsInstalled { get; init; }

    public string InstallPath { get; init; } = string.Empty;

    public int GameCount { get; set; }

    public string BadgeText => $"{Name} ({GameCount})";
}
