using System.Collections.ObjectModel;
using System.IO;
using System.Text.RegularExpressions;
using System.Windows;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using Microsoft.Win32;
using MonDashboard.Models;
using MonDashboard.Services;

namespace MonDashboard.ViewModels;

public partial class AppsViewModel : ObservableObject
{
    private static readonly Regex GitHubRepoRegex = new(@"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$", RegexOptions.Compiled);

    private readonly IAlertService _alertService;
    private readonly IAppsAndGamesService _appsAndGamesService;

    private List<AppItem> _allWingetApps = new();
    private List<CustomAppItem> _allCustomApps = new();
    private List<GameItem> _allGames = new();
    private CancellationTokenSource? _scanCts;

    [ObservableProperty]
    private string _searchQuery = string.Empty;

    [ObservableProperty]
    private bool _isScanning;

    [ObservableProperty]
    private string _lastCheckText = "Scan initial prêt";

    [ObservableProperty]
    private string _statusMessage = "Prêt à analyser Winget, GitHub Releases et les bibliothèques de jeux.";

    // Onglet 1 : Logiciels (Winget)
    [ObservableProperty]
    private bool _showUpdatesOnly;

    [ObservableProperty]
    private int _wingetUpdateCount;

    [ObservableProperty]
    private bool _hasNoWingetApps = true;

    // Onglet 2 : Applis indépendantes / GitHub
    [ObservableProperty]
    private int _customUpdateCount;

    [ObservableProperty]
    private bool _hasNoCustomApps = true;

    [ObservableProperty]
    private bool _isAddCustomAppOpen;

    [ObservableProperty]
    private string _newAppName = string.Empty;

    [ObservableProperty]
    private string _newAppExecutablePath = string.Empty;

    [ObservableProperty]
    private string _newAppManualVersion = string.Empty;

    [ObservableProperty]
    private string _newAppGitHubRepo = string.Empty;

    [ObservableProperty]
    private string _addAppValidationError = string.Empty;

    // Onglet 3 : Jeux
    [ObservableProperty]
    private string _selectedLauncherFilter = "Tous";

    [ObservableProperty]
    [NotifyPropertyChangedFor(nameof(AllGamesFilterLabel))]
    private int _totalGameCount;

    public string AllGamesFilterLabel => $"Tous ({TotalGameCount})";

    [ObservableProperty]
    private bool _hasNoGames = true;

    public ObservableCollection<AppItem> FilteredWingetApps { get; } = new();

    public ObservableCollection<CustomAppItem> FilteredCustomApps { get; } = new();

    public ObservableCollection<string> PortableScanFolders { get; } = new();

    public ObservableCollection<LauncherInfo> DetectedLaunchers { get; } = new();

    public ObservableCollection<GameItem> FilteredGames { get; } = new();

    public AppsViewModel(
        IAlertService alertService,
        IAppsAndGamesService appsAndGamesService)
    {
        _alertService = alertService;
        _appsAndGamesService = appsAndGamesService;
        _ = LoadPortableScanFoldersAsync();
    }

    private async Task LoadPortableScanFoldersAsync()
    {
        var folders = await _appsAndGamesService.GetPortableScanFoldersAsync();
        RunOnUiThread(() =>
        {
            PortableScanFolders.Clear();
            foreach (var folder in folders)
            {
                PortableScanFolders.Add(folder);
            }
        });
    }

    partial void OnSearchQueryChanged(string value)
    {
        ApplyFilters();
    }

    partial void OnShowUpdatesOnlyChanged(bool value)
    {
        ApplyFilters();
    }

    partial void OnSelectedLauncherFilterChanged(string value)
    {
        ApplyFilters();
    }

    [RelayCommand]
    public async Task RefreshScanAsync()
    {
        _scanCts?.Cancel();
        _scanCts?.Dispose();
        _scanCts = new CancellationTokenSource();
        var token = _scanCts.Token;

        IsScanning = true;
        StatusMessage = "Scan en cours (Winget, GitHub Releases, Launchers et Jeux)...";

        try
        {
            var result = await _appsAndGamesService.ScanAllAsync(token);

            RunOnUiThread(() =>
            {
                _allWingetApps = result.WingetApps.ToList();
                _allCustomApps = result.CustomApps.ToList();
                _allGames = result.Games.ToList();

                DetectedLaunchers.Clear();
                foreach (var launcher in result.DetectedLaunchers)
                {
                    DetectedLaunchers.Add(launcher);
                }

                if (SelectedLauncherFilter != "Tous"
                    && !DetectedLaunchers.Any(l => string.Equals(l.Name, SelectedLauncherFilter, StringComparison.OrdinalIgnoreCase)))
                {
                    SelectedLauncherFilter = "Tous";
                }

                TotalGameCount = _allGames.Count;
                WingetUpdateCount = _allWingetApps.Count(a => a.HasUpdate);
                CustomUpdateCount = _allCustomApps.Count(a => a.HasUpdate);
                LastCheckText = $"Dernier scan à {DateTime.Now:HH:mm:ss}";
                StatusMessage =
                    $"{_allWingetApps.Count} logiciels Winget ({WingetUpdateCount} MAJ) · {_allCustomApps.Count} applis locales · {_allGames.Count} jeux détectés.";

                ApplyFilters();
            });
        }
        catch (OperationCanceledException)
        {
            // Remplacé par un nouveau scan
        }
        catch (Exception ex)
        {
            _alertService.AddWarning($"Erreur lors du scan global : {ex.Message}", "Logiciels & Jeux");
            StatusMessage = "Scan terminé avec avertissements.";
        }
        finally
        {
            IsScanning = false;
        }
    }

    [RelayCommand]
    private async Task UpdateWingetAppAsync(AppItem? app)
    {
        if (app is null || app.IsUpdating)
        {
            return;
        }

        var succeeded = await _appsAndGamesService.UpdateAppAsync(app);
        if (succeeded)
        {
            WingetUpdateCount = _allWingetApps.Count(a => a.HasUpdate);
            ApplyFilters();
        }
    }

    [RelayCommand]
    private async Task ScanIndependentAppsAsync()
    {
        if (IsScanning)
        {
            return;
        }

        IsScanning = true;
        StatusMessage = "Scan des applis indépendantes (Registre GitHub + dossiers portables)...";
        try
        {
            var scanned = await _appsAndGamesService.ScanIndependentAndGitHubAppsAsync(_allWingetApps);
            RunOnUiThread(() =>
            {
                _allCustomApps = scanned.ToList();
                CustomUpdateCount = _allCustomApps.Count(a => a.HasUpdate);
                LastCheckText = $"Dernier scan local à {DateTime.Now:HH:mm:ss}";
                StatusMessage =
                    $"{_allCustomApps.Count} application(s) indépendante(s) suivie(s) ({CustomUpdateCount} MAJ GitHub).";
                ApplyFilters();
            });
        }
        catch (Exception ex)
        {
            _alertService.AddWarning($"Erreur lors du scan des applis locales : {ex.Message}", "Applis indépendantes");
        }
        finally
        {
            IsScanning = false;
        }
    }

    [RelayCommand]
    private async Task AddPortableScanFolderAsync()
    {
        var dialog = new OpenFolderDialog
        {
            Title = "Choisir un dossier d'applications portables à scanner (ex. C:\\Outils)"
        };

        if (dialog.ShowDialog() != true || string.IsNullOrWhiteSpace(dialog.FolderName))
        {
            return;
        }

        var folders = await _appsAndGamesService.AddPortableScanFolderAsync(dialog.FolderName);
        RunOnUiThread(() =>
        {
            PortableScanFolders.Clear();
            foreach (var folder in folders)
            {
                PortableScanFolders.Add(folder);
            }
        });

        await ScanIndependentAppsAsync();
    }

    [RelayCommand]
    private async Task RemovePortableScanFolderAsync(string? folderPath)
    {
        if (string.IsNullOrWhiteSpace(folderPath))
        {
            return;
        }

        var folders = await _appsAndGamesService.RemovePortableScanFolderAsync(folderPath);
        RunOnUiThread(() =>
        {
            PortableScanFolders.Clear();
            foreach (var folder in folders)
            {
                PortableScanFolders.Add(folder);
            }
        });
    }

    [RelayCommand]
    private void OpenAddCustomApp()
    {
        AddAppValidationError = string.Empty;
        IsAddCustomAppOpen = true;
    }

    [RelayCommand]
    private void CancelAddCustomApp()
    {
        IsAddCustomAppOpen = false;
        AddAppValidationError = string.Empty;
    }

    [RelayCommand]
    private void BrowseExecutable()
    {
        var dialog = new OpenFileDialog
        {
            Title = "Sélectionner l'exécutable (.exe)",
            Filter = "Applications (*.exe)|*.exe|Tous les fichiers (*.*)|*.*",
            CheckFileExists = true
        };

        if (dialog.ShowDialog() != true)
        {
            return;
        }

        NewAppExecutablePath = dialog.FileName;

        if (string.IsNullOrWhiteSpace(NewAppName))
        {
            NewAppName = Path.GetFileNameWithoutExtension(dialog.FileName);
        }

        var detectedVersion = _appsAndGamesService.ReadExecutableVersion(dialog.FileName);
        if (!string.IsNullOrWhiteSpace(detectedVersion) && string.IsNullOrWhiteSpace(NewAppManualVersion))
        {
            NewAppManualVersion = detectedVersion;
        }
    }

    [RelayCommand]
    private async Task ConfirmAddCustomAppAsync()
    {
        if (string.IsNullOrWhiteSpace(NewAppName))
        {
            AddAppValidationError = "Le nom de l'application est obligatoire.";
            return;
        }

        if (string.IsNullOrWhiteSpace(NewAppExecutablePath))
        {
            AddAppValidationError = "Veuillez sélectionner le chemin de l'exécutable (.exe).";
            return;
        }

        var trimmedRepo = NewAppGitHubRepo.Trim().Trim('/');
        if (!string.IsNullOrWhiteSpace(trimmedRepo) && !GitHubRepoRegex.IsMatch(trimmedRepo))
        {
            AddAppValidationError = "Format GitHub attendu : owner/repo (ex. LibreHardwareMonitor/LibreHardwareMonitor).";
            return;
        }

        AddAppValidationError = string.Empty;
        IsScanning = true;
        try
        {
            var created = await _appsAndGamesService.AddCustomAppAsync(
                NewAppName,
                NewAppExecutablePath,
                NewAppManualVersion,
                trimmedRepo);

            _allCustomApps.Add(created);
            CustomUpdateCount = _allCustomApps.Count(a => a.HasUpdate);

            NewAppName = string.Empty;
            NewAppExecutablePath = string.Empty;
            NewAppManualVersion = string.Empty;
            NewAppGitHubRepo = string.Empty;
            IsAddCustomAppOpen = false;

            ApplyFilters();
        }
        finally
        {
            IsScanning = false;
        }
    }

    [RelayCommand]
    private void LaunchCustomApp(CustomAppItem? app)
    {
        if (app is null) return;
        _appsAndGamesService.LaunchCustomApp(app);
    }

    [RelayCommand]
    private void OpenReleasePage(CustomAppItem? app)
    {
        if (app is null) return;
        _appsAndGamesService.OpenReleasePage(app);
    }

    [RelayCommand]
    private async Task RemoveCustomAppAsync(CustomAppItem? app)
    {
        if (app is null) return;

        await _appsAndGamesService.RemoveCustomAppAsync(app.Id);
        _allCustomApps.Remove(app);
        CustomUpdateCount = _allCustomApps.Count(a => a.HasUpdate);
        ApplyFilters();
    }

    [RelayCommand]
    private void SelectLauncherFilter(string? launcherName)
    {
        SelectedLauncherFilter = string.IsNullOrWhiteSpace(launcherName) ? "Tous" : launcherName;
    }

    [RelayCommand]
    private void LaunchGame(GameItem? game)
    {
        if (game is null) return;
        _appsAndGamesService.LaunchGame(game);
    }

    private void ApplyFilters()
    {
        var query = SearchQuery.Trim();

        // 1. Winget
        FilteredWingetApps.Clear();
        foreach (var app in _allWingetApps)
        {
            if (ShowUpdatesOnly && !app.HasUpdate)
            {
                continue;
            }

            if (!string.IsNullOrEmpty(query)
                && !app.Name.Contains(query, StringComparison.OrdinalIgnoreCase)
                && !app.Id.Contains(query, StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }

            FilteredWingetApps.Add(app);
        }

        HasNoWingetApps = FilteredWingetApps.Count == 0;

        // 2. Applis indépendantes / GitHub
        FilteredCustomApps.Clear();
        foreach (var app in _allCustomApps)
        {
            if (!string.IsNullOrEmpty(query)
                && !app.Name.Contains(query, StringComparison.OrdinalIgnoreCase)
                && !(app.GitHubRepo?.Contains(query, StringComparison.OrdinalIgnoreCase) ?? false))
            {
                continue;
            }

            FilteredCustomApps.Add(app);
        }

        HasNoCustomApps = FilteredCustomApps.Count == 0;

        // 3. Jeux
        FilteredGames.Clear();
        foreach (var game in _allGames)
        {
            if (SelectedLauncherFilter != "Tous"
                && !string.Equals(game.LauncherName, SelectedLauncherFilter, StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }

            if (!string.IsNullOrEmpty(query)
                && !game.Name.Contains(query, StringComparison.OrdinalIgnoreCase)
                && !game.LauncherName.Contains(query, StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }

            FilteredGames.Add(game);
        }

        HasNoGames = FilteredGames.Count == 0;
    }

    private static void RunOnUiThread(Action action)
    {
        var dispatcher = Application.Current?.Dispatcher;
        if (dispatcher is null || dispatcher.CheckAccess())
        {
            action();
            return;
        }

        _ = dispatcher.InvokeAsync(action);
    }
}
