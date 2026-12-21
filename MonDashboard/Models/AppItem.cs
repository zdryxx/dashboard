using CommunityToolkit.Mvvm.ComponentModel;

namespace MonDashboard.Models;

public partial class AppItem : ObservableObject
{
    [ObservableProperty]
    private string _name = string.Empty;

    [ObservableProperty]
    private string _id = string.Empty;

    [ObservableProperty]
    private string _installedVersion = string.Empty;

    [ObservableProperty]
    private string _availableVersion = string.Empty;

    [ObservableProperty]
    private bool _hasUpdate;

    [ObservableProperty]
    private bool _isUpdating;

    public string VersionDisplay => HasUpdate && !string.IsNullOrWhiteSpace(AvailableVersion)
        ? $"{InstalledVersion} → {AvailableVersion}"
        : InstalledVersion;

    public string UpdateButtonLabel => IsUpdating ? "Mise à jour..." : "Mettre à jour";

    partial void OnInstalledVersionChanged(string value) => OnPropertyChanged(nameof(VersionDisplay));

    partial void OnAvailableVersionChanged(string value) => OnPropertyChanged(nameof(VersionDisplay));

    partial void OnHasUpdateChanged(bool value) => OnPropertyChanged(nameof(VersionDisplay));

    partial void OnIsUpdatingChanged(bool value) => OnPropertyChanged(nameof(UpdateButtonLabel));
}
