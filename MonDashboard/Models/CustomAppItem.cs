using System.Text.Json.Serialization;
using CommunityToolkit.Mvvm.ComponentModel;

namespace MonDashboard.Models;

public partial class CustomAppItem : ObservableObject
{
    public Guid Id { get; set; } = Guid.NewGuid();

    [ObservableProperty]
    private string _name = string.Empty;

    [ObservableProperty]
    private string _executablePath = string.Empty;

    [ObservableProperty]
    private string? _gitHubRepo;

    [ObservableProperty]
    private string _installedVersion = string.Empty;

    [ObservableProperty]
    private string? _latestVersion;

    [ObservableProperty]
    private string? _releaseUrl;

    [ObservableProperty]
    private bool _hasUpdate;

    public bool IsManualVersion { get; set; }

    public bool IsAutoDetected { get; set; }

    public string? DetectionSource { get; set; }

    [JsonIgnore]
    public bool CanOpenRelease => !string.IsNullOrWhiteSpace(ReleaseUrl);

    [JsonIgnore]
    public string InstalledVersionDisplay =>
        string.IsNullOrWhiteSpace(InstalledVersion) ? "Inconnue" : InstalledVersion;

    [JsonIgnore]
    public string LatestVersionDisplay =>
        string.IsNullOrWhiteSpace(LatestVersion) ? "—" : LatestVersion;

    [JsonIgnore]
    public string RepoDisplay =>
        !string.IsNullOrWhiteSpace(GitHubRepo)
            ? $"GitHub : {GitHubRepo}"
            : IsAutoDetected
                ? $"Détectée ({DetectionSource ?? "Locale"})"
                : "Application locale / portable";

    partial void OnInstalledVersionChanged(string value) =>
        OnPropertyChanged(nameof(InstalledVersionDisplay));

    partial void OnLatestVersionChanged(string? value) =>
        OnPropertyChanged(nameof(LatestVersionDisplay));

    partial void OnReleaseUrlChanged(string? value) =>
        OnPropertyChanged(nameof(CanOpenRelease));

    partial void OnGitHubRepoChanged(string? value) =>
        OnPropertyChanged(nameof(RepoDisplay));
}

public sealed class CustomAppsStore
{
    public List<CustomAppItem> Apps { get; set; } = new();

    public List<string> DismissedKeys { get; set; } = new();

    public List<string> PortableScanFolders { get; set; } = new();
}
