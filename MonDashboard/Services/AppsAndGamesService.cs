using System.Diagnostics;
using System.IO;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Xml.Linq;
using Microsoft.Win32;
using MonDashboard.Models;

namespace MonDashboard.Services;

public sealed record FullScanResult(
    IReadOnlyList<AppItem> WingetApps,
    IReadOnlyList<CustomAppItem> CustomApps,
    IReadOnlyList<LauncherInfo> DetectedLaunchers,
    IReadOnlyList<GameItem> Games);

public interface IAppsAndGamesService
{
    Task<FullScanResult> ScanAllAsync(CancellationToken cancellationToken = default);
    Task<IReadOnlyList<AppItem>> ScanWingetAppsAsync(CancellationToken cancellationToken = default);
    Task<bool> UpdateAppAsync(AppItem app, CancellationToken cancellationToken = default);

    Task<List<CustomAppItem>> LoadCustomAppsAsync(CancellationToken cancellationToken = default);
    Task SaveCustomAppsAsync(IEnumerable<CustomAppItem> apps, CancellationToken cancellationToken = default);
    Task<List<CustomAppItem>> ScanIndependentAndGitHubAppsAsync(
        IReadOnlyCollection<AppItem>? wingetApps = null,
        CancellationToken cancellationToken = default);
    Task<List<string>> GetPortableScanFoldersAsync(CancellationToken cancellationToken = default);
    Task<List<string>> AddPortableScanFolderAsync(string folderPath, CancellationToken cancellationToken = default);
    Task<List<string>> RemovePortableScanFolderAsync(string folderPath, CancellationToken cancellationToken = default);
    Task<CustomAppItem> AddCustomAppAsync(
        string name,
        string executablePath,
        string? manualVersion,
        string? gitHubRepo,
        CancellationToken cancellationToken = default);
    Task RemoveCustomAppAsync(Guid id, CancellationToken cancellationToken = default);
    Task RefreshCustomAppsAsync(IList<CustomAppItem> apps, CancellationToken cancellationToken = default);
    string ReadExecutableVersion(string executablePath);
    void LaunchCustomApp(CustomAppItem app);
    void OpenReleasePage(CustomAppItem app);

    IReadOnlyList<LauncherInfo> DetectLaunchers();
    Task<IReadOnlyList<GameItem>> ScanGamesAsync(
        IReadOnlyList<LauncherInfo> detectedLaunchers,
        CancellationToken cancellationToken = default);
    void LaunchGame(GameItem game);
}

public sealed partial class AppsAndGamesService : IAppsAndGamesService
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        WriteIndented = true,
        PropertyNameCaseInsensitive = true
    };

    private static readonly Regex AnsiEscapeRegex = new(@"\x1B\[[0-9;]*[A-Za-z]", RegexOptions.Compiled);
    private static readonly Regex SteamKeyValueRegex = new("\"([^\"]+)\"\\s+\"([^\"]*)\"", RegexOptions.Compiled);
    private static readonly Regex GitHubRepoRegex = new(@"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$", RegexOptions.Compiled);
    private static readonly Regex GitHubUrlExtractRegex = new(
        @"github\.com/([^/\s]+)/([^/\s#?]+)",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly HashSet<string> ReservedGitHubOwners = new(StringComparer.OrdinalIgnoreCase)
    {
        "features", "topics", "orgs", "marketplace", "sponsors", "about", "pricing",
        "settings", "login", "signup", "explore", "collections", "events", "issues", "pulls"
    };

    private static readonly HashSet<string> IgnoredPortableDirNames = new(StringComparer.OrdinalIgnoreCase)
    {
        "node_modules", ".git", "cache", "caches", "temp", "tmp", "logs", "log",
        "locales", "locale", "resources", "crashpad", "crashdumps", "packages",
        "common", "redist", "vcredist", "__pycache__", "lib", "libs", "bin", "obj", "sdk"
    };

    private static readonly string[] IgnoredExeTokens =
    {
        "unins", "uninst", "setup", "install", "update", "updater", "squirrel",
        "crash", "helper", "elevate", "createdump", "vcredist", "vc_redist",
        "vshost", "reporter", "launcher_helper", "service", "daemon", "console"
    };

    private readonly IAlertService _alertService;
    private readonly HttpClient _httpClient;
    private readonly string _customAppsFilePath;
    private IReadOnlyList<AppItem> _cachedWingetApps = Array.Empty<AppItem>();

    public AppsAndGamesService(IAlertService alertService)
    {
        _alertService = alertService;

        _httpClient = new HttpClient
        {
            Timeout = TimeSpan.FromSeconds(12)
        };
        _httpClient.DefaultRequestHeaders.Add("User-Agent", "MonDashboard");
        _httpClient.DefaultRequestHeaders.Add("Accept", "application/vnd.github+json");

        var appDataDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
            "MonDashboard");
        _customAppsFilePath = Path.Combine(appDataDir, "custom_apps.json");
    }

    public async Task<FullScanResult> ScanAllAsync(CancellationToken cancellationToken = default)
    {
        var wingetTask = ScanWingetAppsAsync(cancellationToken);
        var gamesTask = Task.Run(async () =>
        {
            var launchers = DetectLaunchers();
            var games = await ScanGamesAsync(launchers, cancellationToken).ConfigureAwait(false);
            return (launchers, games);
        }, cancellationToken);

        await Task.WhenAll(wingetTask, gamesTask).ConfigureAwait(false);

        var wingetApps = await wingetTask.ConfigureAwait(false);
        _cachedWingetApps = wingetApps;
        var (launchers, games) = await gamesTask.ConfigureAwait(false);

        // Scan automatique Registre GitHub + dossiers portables fusionné avec custom_apps.json (dédupliqué vs Winget)
        var customApps = await ScanIndependentAndGitHubAppsAsync(wingetApps, cancellationToken)
            .ConfigureAwait(false);

        var wingetUpdates = wingetApps.Count(a => a.HasUpdate);
        var githubUpdates = customApps.Count(a => a.HasUpdate);

        if (wingetUpdates > 0 || githubUpdates > 0)
        {
            var parts = new List<string>();
            if (wingetUpdates > 0)
            {
                parts.Add($"{wingetUpdates} mise(s) à jour Winget");
            }

            if (githubUpdates > 0)
            {
                parts.Add($"{githubUpdates} mise(s) à jour GitHub");
            }

            _alertService.AddInfo(
                $"Scan terminé : {string.Join(" et ", parts)} disponible(s).",
                "Logiciels & Jeux");
        }

        return new FullScanResult(wingetApps, customApps, launchers, games);
    }

    // =========================================================================
    // 1. LOGICIELS (WINGET)
    // =========================================================================

    public async Task<IReadOnlyList<AppItem>> ScanWingetAppsAsync(CancellationToken cancellationToken = default)
    {
        try
        {
            var listOutputTask = RunWingetCommandAsync(
                new[] { "list", "--accept-source-agreements", "--disable-interactivity" },
                cancellationToken);
            var upgradeOutputTask = RunWingetCommandAsync(
                new[] { "upgrade", "--accept-source-agreements", "--disable-interactivity" },
                cancellationToken);

            await Task.WhenAll(listOutputTask, upgradeOutputTask).ConfigureAwait(false);

            var installedRows = ParseWingetTable(await listOutputTask.ConfigureAwait(false));
            var upgradeRows = ParseWingetTable(await upgradeOutputTask.ConfigureAwait(false));

            var upgradeById = new Dictionary<string, WingetRow>(StringComparer.OrdinalIgnoreCase);
            foreach (var row in upgradeRows)
            {
                if (!string.IsNullOrWhiteSpace(row.Id) && !string.IsNullOrWhiteSpace(row.Available))
                {
                    upgradeById[row.Id] = row;
                }
            }

            var appsById = new Dictionary<string, AppItem>(StringComparer.OrdinalIgnoreCase);

            foreach (var row in installedRows)
            {
                if (string.IsNullOrWhiteSpace(row.Id) || string.IsNullOrWhiteSpace(row.Name))
                {
                    continue;
                }

                var hasDirectUpgrade = !string.IsNullOrWhiteSpace(row.Available)
                    && !string.Equals(row.Available, row.Version, StringComparison.OrdinalIgnoreCase);

                var availableVersion = hasDirectUpgrade ? row.Available : string.Empty;
                var hasUpdate = hasDirectUpgrade;

                if (upgradeById.TryGetValue(row.Id, out var matchedUpgrade))
                {
                    availableVersion = matchedUpgrade.Available;
                    hasUpdate = !string.IsNullOrWhiteSpace(availableVersion)
                        && !string.Equals(availableVersion, row.Version, StringComparison.OrdinalIgnoreCase);
                }

                appsById[row.Id] = new AppItem
                {
                    Name = row.Name,
                    Id = row.Id,
                    InstalledVersion = row.Version,
                    AvailableVersion = availableVersion,
                    HasUpdate = hasUpdate
                };
            }

            // Ajoute les paquets présents uniquement dans `winget upgrade`
            foreach (var (id, upgradeRow) in upgradeById)
            {
                if (!appsById.ContainsKey(id))
                {
                    appsById[id] = new AppItem
                    {
                        Name = upgradeRow.Name,
                        Id = upgradeRow.Id,
                        InstalledVersion = upgradeRow.Version,
                        AvailableVersion = upgradeRow.Available,
                        HasUpdate = true
                    };
                }
            }

            return appsById.Values
                .OrderByDescending(a => a.HasUpdate)
                .ThenBy(a => a.Name, StringComparer.OrdinalIgnoreCase)
                .ToList();
        }
        catch (OperationCanceledException)
        {
            return Array.Empty<AppItem>();
        }
        catch (Exception ex)
        {
            _alertService.AddWarning(
                $"Impossible d'exécuter winget (vérifiez que App Installer est présent) : {ex.Message}",
                "Winget");
            return Array.Empty<AppItem>();
        }
    }

    public async Task<bool> UpdateAppAsync(AppItem app, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(app.Id))
        {
            return false;
        }

        app.IsUpdating = true;
        try
        {
            var startInfo = new ProcessStartInfo
            {
                FileName = "winget",
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                StandardOutputEncoding = Encoding.UTF8,
                StandardErrorEncoding = Encoding.UTF8
            };

            startInfo.ArgumentList.Add("upgrade");
            startInfo.ArgumentList.Add("--id");
            startInfo.ArgumentList.Add(app.Id);
            startInfo.ArgumentList.Add("--exact");
            startInfo.ArgumentList.Add("--silent");
            startInfo.ArgumentList.Add("--accept-package-agreements");
            startInfo.ArgumentList.Add("--accept-source-agreements");

            using var process = Process.Start(startInfo);
            if (process is null)
            {
                _alertService.AddWarning($"Échec du démarrage de winget pour {app.Name}.", "Winget");
                return false;
            }

            var outputTask = process.StandardOutput.ReadToEndAsync(cancellationToken);
            var errorTask = process.StandardError.ReadToEndAsync(cancellationToken);
            await process.WaitForExitAsync(cancellationToken).ConfigureAwait(false);
            _ = await outputTask.ConfigureAwait(false);
            var errorText = await errorTask.ConfigureAwait(false);

            if (process.ExitCode == 0)
            {
                if (!string.IsNullOrWhiteSpace(app.AvailableVersion))
                {
                    app.InstalledVersion = app.AvailableVersion;
                }

                app.AvailableVersion = string.Empty;
                app.HasUpdate = false;
                _alertService.AddInfo(
                    $"Mise à jour Winget terminée pour {app.Name} ({app.InstalledVersion}).",
                    "Winget");
                return true;
            }

            var detail = string.IsNullOrWhiteSpace(errorText)
                ? $"code retour {process.ExitCode}"
                : errorText.Trim();
            _alertService.AddWarning(
                $"Échec de la mise à jour Winget de {app.Name} ({detail}).",
                "Winget");
            return false;
        }
        catch (Exception ex)
        {
            _alertService.AddWarning(
                $"Erreur lors de la mise à jour de {app.Name} : {ex.Message}",
                "Winget");
            return false;
        }
        finally
        {
            app.IsUpdating = false;
        }
    }

    private static async Task<string> RunWingetCommandAsync(
        IEnumerable<string> arguments,
        CancellationToken cancellationToken)
    {
        var startInfo = new ProcessStartInfo
        {
            FileName = "winget",
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            StandardOutputEncoding = Encoding.UTF8,
            StandardErrorEncoding = Encoding.UTF8
        };

        foreach (var arg in arguments)
        {
            startInfo.ArgumentList.Add(arg);
        }

        using var process = Process.Start(startInfo);
        if (process is null)
        {
            return string.Empty;
        }

        var outputTask = process.StandardOutput.ReadToEndAsync(cancellationToken);
        var errorTask = process.StandardError.ReadToEndAsync(cancellationToken);
        await process.WaitForExitAsync(cancellationToken).ConfigureAwait(false);
        _ = await errorTask.ConfigureAwait(false);
        return await outputTask.ConfigureAwait(false);
    }

    private static List<WingetRow> ParseWingetTable(string rawOutput)
    {
        var rows = new List<WingetRow>();
        if (string.IsNullOrWhiteSpace(rawOutput))
        {
            return rows;
        }

        var lines = rawOutput
            .Replace("\r\n", "\n")
            .Replace('\r', '\n')
            .Split('\n')
            .Select(line => AnsiEscapeRegex.Replace(line, string.Empty))
            .ToArray();

        // Trouve la ligne séparatrice composée uniquement de tirets (----)
        var separatorIndex = -1;
        for (var i = 1; i < lines.Length; i++)
        {
            var trimmed = lines[i].Trim();
            if (trimmed.Length >= 20 && trimmed.All(c => c == '-'))
            {
                separatorIndex = i;
                break;
            }
        }

        if (separatorIndex < 1)
        {
            return rows;
        }

        var headerLine = lines[separatorIndex - 1];
        var idCol = FindHeaderOffset(headerLine, "Id", "ID");
        var versionCol = FindHeaderOffset(headerLine, "Version");
        var availableCol = FindHeaderOffset(headerLine, "Available", "Disponible");
        var sourceCol = FindHeaderOffset(headerLine, "Source");

        if (idCol <= 0 || versionCol <= idCol)
        {
            return rows;
        }

        for (var i = separatorIndex + 1; i < lines.Length; i++)
        {
            var line = lines[i];
            if (string.IsNullOrWhiteSpace(line))
            {
                continue;
            }

            var trimmed = line.Trim();
            // Ignore les lignes séparatrices et pieds de page multilingues Winget (FR / EN)
            if (trimmed.StartsWith("---")
                || trimmed.Contains("package(s)", StringComparison.OrdinalIgnoreCase)
                || trimmed.Contains("--include-unknown", StringComparison.OrdinalIgnoreCase)
                || trimmed.Contains("upgrades available", StringComparison.OrdinalIgnoreCase)
                || trimmed.Contains("mises à jour disponibles", StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }

            if (line.Length <= versionCol)
            {
                continue;
            }

            var name = SliceColumn(line, 0, idCol);
            var id = SliceColumn(line, idCol, versionCol);
            var versionEnd = availableCol > versionCol
                ? availableCol
                : sourceCol > versionCol
                    ? sourceCol
                    : line.Length;
            var version = SliceColumn(line, versionCol, versionEnd);

            var available = string.Empty;
            if (availableCol > versionCol && line.Length > availableCol)
            {
                var availEnd = sourceCol > availableCol ? sourceCol : line.Length;
                available = SliceColumn(line, availableCol, availEnd);
            }

            // Règles strictes : Nom non vide, ID valide sans espace interne, Version non vide
            if (string.IsNullOrWhiteSpace(name)
                || string.IsNullOrWhiteSpace(id)
                || id.Any(char.IsWhiteSpace)
                || string.IsNullOrWhiteSpace(version))
            {
                continue;
            }

            rows.Add(new WingetRow(name, id, version, available));
        }

        return rows;
    }

    private static int FindHeaderOffset(string headerLine, params string[] candidates)
    {
        foreach (var candidate in candidates)
        {
            var match = Regex.Match(
                headerLine,
                $@"(?<!\S){Regex.Escape(candidate)}(?=\s|$)",
                RegexOptions.IgnoreCase);
            if (match.Success)
            {
                return match.Index;
            }
        }

        return -1;
    }

    private static string SliceColumn(string line, int start, int end)
    {
        if (start < 0 || start >= line.Length)
        {
            return string.Empty;
        }

        var safeEnd = Math.Min(line.Length, Math.Max(start, end));
        return line[start..safeEnd].Trim();
    }

    // =========================================================================
    // 2. APPLICATIONS INDÉPENDANTES & GITHUB RELEASES (SCAN AUTO + MANUEL)
    // =========================================================================

    private async Task<CustomAppsStore> LoadCustomAppsStoreAsync(CancellationToken cancellationToken = default)
    {
        try
        {
            if (!File.Exists(_customAppsFilePath))
            {
                return new CustomAppsStore();
            }

            var json = await File.ReadAllTextAsync(_customAppsFilePath, cancellationToken).ConfigureAwait(false);
            var trimmed = json.TrimStart();
            if (trimmed.StartsWith('['))
            {
                // Rétrocompatibilité avec l'ancien format tableau JSON
                var legacy = JsonSerializer.Deserialize<List<CustomAppItem>>(json, JsonOptions) ?? new List<CustomAppItem>();
                return new CustomAppsStore { Apps = legacy };
            }

            var store = JsonSerializer.Deserialize<CustomAppsStore>(json, JsonOptions) ?? new CustomAppsStore();
            store.Apps ??= new List<CustomAppItem>();
            store.DismissedKeys ??= new List<string>();
            store.PortableScanFolders ??= new List<string>();
            return store;
        }
        catch (Exception ex)
        {
            _alertService.AddWarning(
                $"Impossible de lire custom_apps.json : {ex.Message}",
                "Applis indépendantes");
            return new CustomAppsStore();
        }
    }

    private async Task SaveCustomAppsStoreAsync(CustomAppsStore store, CancellationToken cancellationToken = default)
    {
        try
        {
            var directory = Path.GetDirectoryName(_customAppsFilePath);
            if (!string.IsNullOrWhiteSpace(directory))
            {
                Directory.CreateDirectory(directory);
            }

            var json = JsonSerializer.Serialize(store, JsonOptions);
            await File.WriteAllTextAsync(_customAppsFilePath, json, Encoding.UTF8, cancellationToken)
                .ConfigureAwait(false);
        }
        catch (Exception ex)
        {
            _alertService.AddWarning(
                $"Impossible d'enregistrer custom_apps.json : {ex.Message}",
                "Applis indépendantes");
        }
    }

    public async Task<List<CustomAppItem>> LoadCustomAppsAsync(CancellationToken cancellationToken = default)
    {
        var store = await LoadCustomAppsStoreAsync(cancellationToken).ConfigureAwait(false);
        return store.Apps;
    }

    public async Task SaveCustomAppsAsync(
        IEnumerable<CustomAppItem> apps,
        CancellationToken cancellationToken = default)
    {
        var store = await LoadCustomAppsStoreAsync(cancellationToken).ConfigureAwait(false);
        store.Apps = apps.ToList();
        await SaveCustomAppsStoreAsync(store, cancellationToken).ConfigureAwait(false);
    }

    public async Task<List<string>> GetPortableScanFoldersAsync(CancellationToken cancellationToken = default)
    {
        var store = await LoadCustomAppsStoreAsync(cancellationToken).ConfigureAwait(false);
        return store.PortableScanFolders
            .Where(f => !string.IsNullOrWhiteSpace(f))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();
    }

    public async Task<List<string>> AddPortableScanFolderAsync(
        string folderPath,
        CancellationToken cancellationToken = default)
    {
        var clean = folderPath.Trim().TrimEnd('\\');
        var store = await LoadCustomAppsStoreAsync(cancellationToken).ConfigureAwait(false);
        if (!string.IsNullOrWhiteSpace(clean)
            && !store.PortableScanFolders.Any(f => string.Equals(f, clean, StringComparison.OrdinalIgnoreCase)))
        {
            store.PortableScanFolders.Add(clean);
            await SaveCustomAppsStoreAsync(store, cancellationToken).ConfigureAwait(false);
            _alertService.AddInfo($"Dossier portable ajouté au scan : {clean}", "Applis indépendantes");
        }

        return store.PortableScanFolders.ToList();
    }

    public async Task<List<string>> RemovePortableScanFolderAsync(
        string folderPath,
        CancellationToken cancellationToken = default)
    {
        var store = await LoadCustomAppsStoreAsync(cancellationToken).ConfigureAwait(false);
        store.PortableScanFolders.RemoveAll(f =>
            string.Equals(f, folderPath, StringComparison.OrdinalIgnoreCase));
        await SaveCustomAppsStoreAsync(store, cancellationToken).ConfigureAwait(false);
        return store.PortableScanFolders.ToList();
    }

    /// <summary>
    /// Scanne automatiquement les applications hors Winget (Source 1 : Registre Windows avec URL github.com,
    /// Source 2 : %LocalAppData%\Programs + dossiers portables utilisateur sur profondeur max 2),
    /// fusionne proprement avec custom_apps.json sans écraser les choix manuels ni ré-ajouter les applis supprimées,
    /// puis vérifie les releases GitHub.
    /// </summary>
    public async Task<List<CustomAppItem>> ScanIndependentAndGitHubAppsAsync(
        IReadOnlyCollection<AppItem>? wingetApps = null,
        CancellationToken cancellationToken = default)
    {
        var store = await LoadCustomAppsStoreAsync(cancellationToken).ConfigureAwait(false);
        var effectiveWinget = wingetApps is { Count: > 0 } ? wingetApps : _cachedWingetApps;
        var dismissed = new HashSet<string>(store.DismissedKeys, StringComparer.OrdinalIgnoreCase);

        var discovered = await Task.Run(
            () => DiscoverIndependentCandidates(effectiveWinget, store.PortableScanFolders, cancellationToken),
            cancellationToken).ConfigureAwait(false);

        var addedCount = 0;
        foreach (var candidate in discovered)
        {
            cancellationToken.ThrowIfCancellationRequested();

            if (IsDismissed(candidate, dismissed))
            {
                continue;
            }

            var existingMatch = FindExistingMatch(store.Apps, candidate);
            if (existingMatch is not null)
            {
                // Ne jamais écraser les réglages manuels : on complète uniquement les champs vides
                if (string.IsNullOrWhiteSpace(existingMatch.GitHubRepo) && !string.IsNullOrWhiteSpace(candidate.GitHubRepo))
                {
                    existingMatch.GitHubRepo = candidate.GitHubRepo;
                }

                if (string.IsNullOrWhiteSpace(existingMatch.ExecutablePath) && !string.IsNullOrWhiteSpace(candidate.ExecutablePath))
                {
                    existingMatch.ExecutablePath = candidate.ExecutablePath;
                }

                if (!existingMatch.IsManualVersion && string.IsNullOrWhiteSpace(existingMatch.InstalledVersion)
                    && !string.IsNullOrWhiteSpace(candidate.InstalledVersion))
                {
                    existingMatch.InstalledVersion = candidate.InstalledVersion;
                }

                continue;
            }

            store.Apps.Add(candidate);
            addedCount++;
        }

        await RefreshCustomAppsAsync(store.Apps, cancellationToken).ConfigureAwait(false);

        store.Apps = store.Apps
            .OrderByDescending(a => a.HasUpdate)
            .ThenBy(a => a.Name, StringComparer.OrdinalIgnoreCase)
            .ToList();

        await SaveCustomAppsStoreAsync(store, cancellationToken).ConfigureAwait(false);

        if (addedCount > 0)
        {
            _alertService.AddInfo(
                $"{addedCount} nouvelle(s) application(s) locale(s) / GitHub détectée(s) automatiquement.",
                "Applis indépendantes");
        }

        return store.Apps;
    }

    private List<CustomAppItem> DiscoverIndependentCandidates(
        IReadOnlyCollection<AppItem> wingetApps,
        IReadOnlyList<string> userPortableFolders,
        CancellationToken cancellationToken)
    {
        var results = new List<CustomAppItem>();
        var seenKeys = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        // Source 1 : Registre Windows (Uninstall HKCU & HKLM) avec lien github.com/owner/repo
        var registryHives = new (RegistryKey Hive, string SubPath)[]
        {
            (Registry.CurrentUser, @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
            (Registry.LocalMachine, @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
            (Registry.LocalMachine, @"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall")
        };

        foreach (var (hive, subPath) in registryHives)
        {
            cancellationToken.ThrowIfCancellationRequested();
            try
            {
                using var uninstallKey = hive.OpenSubKey(subPath);
                if (uninstallKey is null) continue;

                foreach (var entryName in uninstallKey.GetSubKeyNames())
                {
                    cancellationToken.ThrowIfCancellationRequested();
                    try
                    {
                        using var appKey = uninstallKey.OpenSubKey(entryName);
                        if (appKey is null) continue;

                        if (appKey.GetValue("SystemComponent") is int sysComp && sysComp == 1)
                        {
                            continue;
                        }

                        var displayName = (appKey.GetValue("DisplayName") as string)?.Trim();
                        if (string.IsNullOrWhiteSpace(displayName))
                        {
                            continue;
                        }

                        var urlInfoAbout = appKey.GetValue("URLInfoAbout") as string;
                        var helpLink = appKey.GetValue("HelpLink") as string;
                        var publisher = appKey.GetValue("Publisher") as string;

                        var extractedRepo = ExtractGitHubRepo(urlInfoAbout)
                            ?? ExtractGitHubRepo(helpLink)
                            ?? ExtractGitHubRepo(publisher);

                        if (string.IsNullOrWhiteSpace(extractedRepo))
                        {
                            continue;
                        }

                        var exePath = ResolveExecutableFromUninstallKey(appKey, displayName);
                        var rawVersion = (appKey.GetValue("DisplayVersion") as string)?.Trim();
                        var version = !string.IsNullOrWhiteSpace(rawVersion)
                            ? CleanVersionString(rawVersion)
                            : ReadExecutableVersion(exePath);

                        if (IsManagedByWinget(displayName, exePath, extractedRepo, wingetApps))
                        {
                            continue;
                        }

                        var candidate = new CustomAppItem
                        {
                            Id = Guid.NewGuid(),
                            Name = displayName,
                            ExecutablePath = exePath,
                            GitHubRepo = extractedRepo,
                            InstalledVersion = version,
                            IsManualVersion = false,
                            IsAutoDetected = true,
                            DetectionSource = "Registre GitHub"
                        };

                        if (TryMarkSeen(candidate, seenKeys))
                        {
                            results.Add(candidate);
                        }
                    }
                    catch
                    {
                        // Ignore une entrée de registre illisible
                    }
                }
            }
            catch
            {
                // Ignore une ruche inaccessible
            }
        }

        // Source 2 : %LocalAppData%\Programs + dossiers portables configurés par l'utilisateur (profondeur max 2)
        var scanRoots = new List<string>();
        var localPrograms = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "Programs");
        if (Directory.Exists(localPrograms))
        {
            scanRoots.Add(localPrograms);
        }

        foreach (var folder in userPortableFolders)
        {
            if (!string.IsNullOrWhiteSpace(folder) && Directory.Exists(folder)
                && !scanRoots.Any(r => string.Equals(r, folder, StringComparison.OrdinalIgnoreCase)))
            {
                scanRoots.Add(folder);
            }
        }

        foreach (var root in scanRoots)
        {
            cancellationToken.ThrowIfCancellationRequested();
            ScanPortableDirectory(root, depth: 0, maxDepth: 2, wingetApps, seenKeys, results, cancellationToken);
        }

        return results;
    }

    private void ScanPortableDirectory(
        string directoryPath,
        int depth,
        int maxDepth,
        IReadOnlyCollection<AppItem> wingetApps,
        HashSet<string> seenKeys,
        List<CustomAppItem> results,
        CancellationToken cancellationToken)
    {
        if (depth > maxDepth)
        {
            return;
        }

        cancellationToken.ThrowIfCancellationRequested();

        try
        {
            var exeFiles = Directory.EnumerateFiles(directoryPath, "*.exe", SearchOption.TopDirectoryOnly)
                .Where(path => !IsIgnoredPortableExecutable(Path.GetFileName(path)))
                .ToList();

            if (exeFiles.Count > 0)
            {
                // Choisit l'exécutable principal du dossier (correspondant au nom du dossier ou le plus volumineux)
                var folderName = Path.GetFileName(directoryPath);
                var primaryExe = exeFiles.FirstOrDefault(path =>
                        string.Equals(Path.GetFileNameWithoutExtension(path), folderName, StringComparison.OrdinalIgnoreCase))
                    ?? exeFiles
                        .OrderByDescending(path =>
                        {
                            try { return new FileInfo(path).Length; }
                            catch { return 0L; }
                        })
                        .First();

                var displayName = ResolveExecutableDisplayName(primaryExe);
                if (!string.IsNullOrWhiteSpace(displayName)
                    && !IsManagedByWinget(displayName, primaryExe, null, wingetApps))
                {
                    var candidate = new CustomAppItem
                    {
                        Id = Guid.NewGuid(),
                        Name = displayName,
                        ExecutablePath = primaryExe,
                        GitHubRepo = null,
                        InstalledVersion = ReadExecutableVersion(primaryExe),
                        IsManualVersion = false,
                        IsAutoDetected = true,
                        DetectionSource = "Dossier portable"
                    };

                    if (TryMarkSeen(candidate, seenKeys))
                    {
                        results.Add(candidate);
                    }
                }
            }

            if (depth == maxDepth)
            {
                return;
            }

            foreach (var subDir in Directory.EnumerateDirectories(directoryPath, "*", SearchOption.TopDirectoryOnly))
            {
                var subName = Path.GetFileName(subDir);
                if (string.IsNullOrWhiteSpace(subName)
                    || subName.StartsWith('.')
                    || IgnoredPortableDirNames.Contains(subName))
                {
                    continue;
                }

                ScanPortableDirectory(subDir, depth + 1, maxDepth, wingetApps, seenKeys, results, cancellationToken);
            }
        }
        catch
        {
            // Dossier protégé ou inaccessible ignoré silencieusement
        }
    }

    public static string? ExtractGitHubRepo(string? input)
    {
        if (string.IsNullOrWhiteSpace(input))
        {
            return null;
        }

        var match = GitHubUrlExtractRegex.Match(input);
        if (!match.Success)
        {
            return null;
        }

        var owner = match.Groups[1].Value.Trim();
        var repo = match.Groups[2].Value.Trim().TrimEnd('/', '.', ',', ';', ')');
        if (repo.EndsWith(".git", StringComparison.OrdinalIgnoreCase))
        {
            repo = repo[..^4];
        }

        if (string.IsNullOrWhiteSpace(owner)
            || string.IsNullOrWhiteSpace(repo)
            || ReservedGitHubOwners.Contains(owner))
        {
            return null;
        }

        var combined = $"{owner}/{repo}";
        return GitHubRepoRegex.IsMatch(combined) ? combined : null;
    }

    private static string ResolveExecutableFromUninstallKey(RegistryKey appKey, string displayName)
    {
        var displayIcon = (appKey.GetValue("DisplayIcon") as string)?.Trim();
        var iconExe = CleanExecutablePath(displayIcon);
        if (!string.IsNullOrWhiteSpace(iconExe) && File.Exists(iconExe))
        {
            return iconExe;
        }

        var installLocation = (appKey.GetValue("InstallLocation") as string)?.Trim().Trim('"');
        if (!string.IsNullOrWhiteSpace(installLocation) && Directory.Exists(installLocation))
        {
            try
            {
                var exes = Directory.EnumerateFiles(installLocation, "*.exe", SearchOption.TopDirectoryOnly)
                    .Where(p => !IsIgnoredPortableExecutable(Path.GetFileName(p)))
                    .ToList();

                if (exes.Count > 0)
                {
                    var normalizedName = NormalizeCompareToken(displayName);
                    return exes.FirstOrDefault(p =>
                            NormalizeCompareToken(Path.GetFileNameWithoutExtension(p)).Contains(normalizedName, StringComparison.OrdinalIgnoreCase)
                            || normalizedName.Contains(NormalizeCompareToken(Path.GetFileNameWithoutExtension(p)), StringComparison.OrdinalIgnoreCase))
                        ?? exes[0];
                }
            }
            catch
            {
                // Ignoré
            }
        }

        return string.Empty;
    }

    private static string CleanExecutablePath(string? rawPath)
    {
        if (string.IsNullOrWhiteSpace(rawPath))
        {
            return string.Empty;
        }

        var cleaned = rawPath.Trim();
        var commaIndex = cleaned.LastIndexOf(',');
        if (commaIndex > 0 && cleaned.IndexOf(".exe", StringComparison.OrdinalIgnoreCase) < commaIndex)
        {
            cleaned = cleaned[..commaIndex];
        }

        cleaned = cleaned.Trim().Trim('"');
        return cleaned.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? cleaned : string.Empty;
    }

    private static string ResolveExecutableDisplayName(string exePath)
    {
        try
        {
            var info = FileVersionInfo.GetVersionInfo(exePath);
            if (!string.IsNullOrWhiteSpace(info.ProductName) && info.ProductName.Trim().Length >= 2)
            {
                return info.ProductName.Trim();
            }

            if (!string.IsNullOrWhiteSpace(info.FileDescription) && info.FileDescription.Trim().Length >= 2)
            {
                return info.FileDescription.Trim();
            }
        }
        catch
        {
            // Fallback sur le nom de fichier
        }

        return Path.GetFileNameWithoutExtension(exePath);
    }

    private static bool IsIgnoredPortableExecutable(string fileName)
    {
        var lower = fileName.ToLowerInvariant();
        return IgnoredExeTokens.Any(token => lower.Contains(token, StringComparison.Ordinal));
    }

    private static bool IsManagedByWinget(
        string appName,
        string exePath,
        string? gitHubRepo,
        IReadOnlyCollection<AppItem> wingetApps)
    {
        if (wingetApps.Count == 0)
        {
            return false;
        }

        var normName = NormalizeCompareToken(appName);
        var normExe = string.IsNullOrWhiteSpace(exePath)
            ? string.Empty
            : NormalizeCompareToken(Path.GetFileNameWithoutExtension(exePath));
        var normRepoName = string.IsNullOrWhiteSpace(gitHubRepo)
            ? string.Empty
            : NormalizeCompareToken(gitHubRepo.Split('/').LastOrDefault() ?? string.Empty);

        foreach (var winget in wingetApps)
        {
            var wName = NormalizeCompareToken(winget.Name);
            var wId = NormalizeCompareToken(winget.Id);
            var wIdLeaf = NormalizeCompareToken(winget.Id.Split('.').LastOrDefault() ?? string.Empty);

            if (!string.IsNullOrEmpty(normName) && (wName == normName || wIdLeaf == normName))
            {
                return true;
            }

            if (normName.Length >= 4 && !string.IsNullOrEmpty(wName)
                && (wName.Contains(normName, StringComparison.Ordinal) || normName.Contains(wName, StringComparison.Ordinal)))
            {
                return true;
            }

            if (normExe.Length >= 4 && (wIdLeaf == normExe || wName == normExe))
            {
                return true;
            }

            if (normRepoName.Length >= 4 && (wIdLeaf == normRepoName || wId.EndsWith(normRepoName, StringComparison.Ordinal)))
            {
                return true;
            }
        }

        return false;
    }

    private static CustomAppItem? FindExistingMatch(IEnumerable<CustomAppItem> existingApps, CustomAppItem candidate)
    {
        foreach (var existing in existingApps)
        {
            if (!string.IsNullOrWhiteSpace(candidate.ExecutablePath)
                && !string.IsNullOrWhiteSpace(existing.ExecutablePath)
                && string.Equals(existing.ExecutablePath, candidate.ExecutablePath, StringComparison.OrdinalIgnoreCase))
            {
                return existing;
            }

            if (!string.IsNullOrWhiteSpace(candidate.GitHubRepo)
                && !string.IsNullOrWhiteSpace(existing.GitHubRepo)
                && string.Equals(existing.GitHubRepo, candidate.GitHubRepo, StringComparison.OrdinalIgnoreCase))
            {
                return existing;
            }

            if (NormalizeCompareToken(existing.Name) == NormalizeCompareToken(candidate.Name))
            {
                return existing;
            }
        }

        return null;
    }

    private static IEnumerable<string> BuildAppIdentityKeys(CustomAppItem app)
    {
        if (!string.IsNullOrWhiteSpace(app.ExecutablePath))
        {
            yield return $"path:{app.ExecutablePath.Trim().ToLowerInvariant()}";
        }

        if (!string.IsNullOrWhiteSpace(app.GitHubRepo))
        {
            yield return $"repo:{app.GitHubRepo.Trim().ToLowerInvariant()}";
        }

        var normName = NormalizeCompareToken(app.Name);
        if (!string.IsNullOrEmpty(normName))
        {
            yield return $"name:{normName}";
        }
    }

    private static bool IsDismissed(CustomAppItem candidate, HashSet<string> dismissed) =>
        BuildAppIdentityKeys(candidate).Any(dismissed.Contains);

    private static bool TryMarkSeen(CustomAppItem candidate, HashSet<string> seenKeys)
    {
        var keys = BuildAppIdentityKeys(candidate).ToList();
        if (keys.Any(seenKeys.Contains))
        {
            return false;
        }

        foreach (var key in keys)
        {
            seenKeys.Add(key);
        }

        return true;
    }

    private static string NormalizeCompareToken(string? input)
    {
        if (string.IsNullOrWhiteSpace(input))
        {
            return string.Empty;
        }

        var sb = new StringBuilder(input.Length);
        foreach (var ch in input)
        {
            if (char.IsLetterOrDigit(ch))
            {
                sb.Append(char.ToLowerInvariant(ch));
            }
        }

        return sb.ToString();
    }

    public string ReadExecutableVersion(string executablePath)
    {
        if (string.IsNullOrWhiteSpace(executablePath) || !File.Exists(executablePath))
        {
            return string.Empty;
        }

        try
        {
            var info = FileVersionInfo.GetVersionInfo(executablePath);
            var raw = !string.IsNullOrWhiteSpace(info.ProductVersion)
                ? info.ProductVersion
                : info.FileVersion;

            return CleanVersionString(raw);
        }
        catch
        {
            return string.Empty;
        }
    }

    public async Task<CustomAppItem> AddCustomAppAsync(
        string name,
        string executablePath,
        string? manualVersion,
        string? gitHubRepo,
        CancellationToken cancellationToken = default)
    {
        var cleanPath = executablePath.Trim();
        var autoVersion = ReadExecutableVersion(cleanPath);
        var hasManual = !string.IsNullOrWhiteSpace(manualVersion);
        var resolvedVersion = hasManual ? CleanVersionString(manualVersion) : autoVersion;
        var normalizedRepo = string.IsNullOrWhiteSpace(gitHubRepo)
            ? null
            : ExtractGitHubRepo(gitHubRepo) ?? gitHubRepo.Trim().Trim('/');

        var item = new CustomAppItem
        {
            Id = Guid.NewGuid(),
            Name = name.Trim(),
            ExecutablePath = cleanPath,
            GitHubRepo = normalizedRepo,
            InstalledVersion = resolvedVersion,
            IsManualVersion = hasManual,
            IsAutoDetected = false,
            DetectionSource = "Manuel"
        };

        await CheckGitHubReleaseAsync(item, cancellationToken).ConfigureAwait(false);

        var store = await LoadCustomAppsStoreAsync(cancellationToken).ConfigureAwait(false);
        var keys = new HashSet<string>(BuildAppIdentityKeys(item), StringComparer.OrdinalIgnoreCase);
        store.DismissedKeys.RemoveAll(keys.Contains);
        store.Apps.Add(item);
        await SaveCustomAppsStoreAsync(store, cancellationToken).ConfigureAwait(false);

        _alertService.AddInfo(
            $"Application « {item.Name} » ajoutée au suivi local.",
            "Applis indépendantes");

        return item;
    }

    public async Task RemoveCustomAppAsync(Guid id, CancellationToken cancellationToken = default)
    {
        var store = await LoadCustomAppsStoreAsync(cancellationToken).ConfigureAwait(false);
        var target = store.Apps.FirstOrDefault(a => a.Id == id);
        if (target is null)
        {
            return;
        }

        store.Apps.Remove(target);
        foreach (var key in BuildAppIdentityKeys(target))
        {
            if (!store.DismissedKeys.Contains(key, StringComparer.OrdinalIgnoreCase))
            {
                store.DismissedKeys.Add(key);
            }
        }

        await SaveCustomAppsStoreAsync(store, cancellationToken).ConfigureAwait(false);
        _alertService.AddInfo($"Application « {target.Name} » retirée du suivi.", "Applis indépendantes");
    }

    public async Task RefreshCustomAppsAsync(
        IList<CustomAppItem> apps,
        CancellationToken cancellationToken = default)
    {
        var tasks = new List<Task>();

        foreach (var app in apps)
        {
            if (!app.IsManualVersion && File.Exists(app.ExecutablePath))
            {
                var detected = ReadExecutableVersion(app.ExecutablePath);
                if (!string.IsNullOrWhiteSpace(detected))
                {
                    app.InstalledVersion = detected;
                }
            }

            if (!string.IsNullOrWhiteSpace(app.GitHubRepo))
            {
                tasks.Add(CheckGitHubReleaseAsync(app, cancellationToken));
            }
        }

        if (tasks.Count > 0)
        {
            await Task.WhenAll(tasks).ConfigureAwait(false);
        }
    }

    private async Task CheckGitHubReleaseAsync(CustomAppItem app, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(app.GitHubRepo) || !GitHubRepoRegex.IsMatch(app.GitHubRepo))
        {
            return;
        }

        try
        {
            var url = $"https://api.github.com/repos/{app.GitHubRepo}/releases/latest";
            using var response = await _httpClient.GetAsync(url, cancellationToken).ConfigureAwait(false);
            if (!response.IsSuccessStatusCode)
            {
                return;
            }

            await using var stream = await response.Content.ReadAsStreamAsync(cancellationToken).ConfigureAwait(false);
            using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: cancellationToken)
                .ConfigureAwait(false);

            var root = doc.RootElement;
            var tagName = root.TryGetProperty("tag_name", out var tagProp) ? tagProp.GetString() : null;
            var htmlUrl = root.TryGetProperty("html_url", out var urlProp) ? urlProp.GetString() : null;

            var cleanedLatest = CleanVersionString(tagName);
            app.LatestVersion = cleanedLatest;
            app.ReleaseUrl = htmlUrl;
            app.HasUpdate = IsNewerVersion(app.InstalledVersion, cleanedLatest);
        }
        catch (OperationCanceledException)
        {
            // Annulé
        }
        catch
        {
            // Ignore les erreurs réseau ou limites API GitHub temporaires sans bloquer les autres applis
        }
    }

    public void LaunchCustomApp(CustomAppItem app)
    {
        if (string.IsNullOrWhiteSpace(app.ExecutablePath) || !File.Exists(app.ExecutablePath))
        {
            _alertService.AddWarning(
                $"Exécutable introuvable pour {app.Name} : {app.ExecutablePath}",
                "Applis indépendantes");
            return;
        }

        try
        {
            Process.Start(new ProcessStartInfo
            {
                FileName = app.ExecutablePath,
                WorkingDirectory = Path.GetDirectoryName(app.ExecutablePath) ?? string.Empty,
                UseShellExecute = true
            });

            _alertService.AddInfo($"Lancement de {app.Name}.", "Applis indépendantes");
        }
        catch (Exception ex)
        {
            _alertService.AddWarning(
                $"Impossible de lancer {app.Name} : {ex.Message}",
                "Applis indépendantes");
        }
    }

    public void OpenReleasePage(CustomAppItem app)
    {
        if (string.IsNullOrWhiteSpace(app.ReleaseUrl)
            || !Uri.TryCreate(app.ReleaseUrl, UriKind.Absolute, out var uri)
            || (uri.Scheme != Uri.UriSchemeHttps && uri.Scheme != Uri.UriSchemeHttp))
        {
            return;
        }

        try
        {
            Process.Start(new ProcessStartInfo
            {
                FileName = uri.ToString(),
                UseShellExecute = true
            });
        }
        catch (Exception ex)
        {
            _alertService.AddWarning(
                $"Impossible d'ouvrir la page Release de {app.Name} : {ex.Message}",
                "GitHub");
        }
    }

    public static string CleanVersionString(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw))
        {
            return string.Empty;
        }

        var trimmed = raw.Trim();
        if (trimmed.StartsWith("v", StringComparison.OrdinalIgnoreCase))
        {
            trimmed = trimmed[1..];
        }

        // Supprime les métadonnées de build/commit éventuelles (+sha ou espace)
        var plusIdx = trimmed.IndexOf('+');
        if (plusIdx > 0)
        {
            trimmed = trimmed[..plusIdx];
        }

        var spaceIdx = trimmed.IndexOf(' ');
        if (spaceIdx > 0)
        {
            trimmed = trimmed[..spaceIdx];
        }

        return trimmed.Trim();
    }

    public static bool IsNewerVersion(string? installedRaw, string? latestRaw)
    {
        var installed = CleanVersionString(installedRaw);
        var latest = CleanVersionString(latestRaw);

        if (string.IsNullOrWhiteSpace(latest))
        {
            return false;
        }

        if (string.IsNullOrWhiteSpace(installed))
        {
            return true;
        }

        var installedNums = ExtractVersionParts(installed);
        var latestNums = ExtractVersionParts(latest);

        var maxLen = Math.Max(installedNums.Length, latestNums.Length);
        for (var i = 0; i < maxLen; i++)
        {
            var a = i < installedNums.Length ? installedNums[i] : 0;
            var b = i < latestNums.Length ? latestNums[i] : 0;
            if (b > a) return true;
            if (b < a) return false;
        }

        return false;
    }

    private static int[] ExtractVersionParts(string version)
    {
        var mainPart = version.Split('-')[0];
        return mainPart
            .Split('.', StringSplitOptions.RemoveEmptyEntries)
            .Select(seg => int.TryParse(seg, out var num) ? num : 0)
            .ToArray();
    }

    // =========================================================================
    // 3. DÉTECTION DES LAUNCHERS & SCAN DES JEUX
    // =========================================================================

    public IReadOnlyList<LauncherInfo> DetectLaunchers()
    {
        var candidates = new[]
        {
            DetectSteam(),
            DetectEpicGames(),
            DetectGogGalaxy(),
            DetectXboxGamePass(),
            DetectBattleNet(),
            DetectUbisoftConnect(),
            DetectEaApp(),
            DetectRiotClient()
        };

        return candidates.Where(l => l.IsInstalled).ToList();
    }

    public Task<IReadOnlyList<GameItem>> ScanGamesAsync(
        IReadOnlyList<LauncherInfo> detectedLaunchers,
        CancellationToken cancellationToken = default)
    {
        return Task.Run<IReadOnlyList<GameItem>>(() =>
        {
            var allGames = new List<GameItem>();

            foreach (var launcher in detectedLaunchers.Where(l => l.IsInstalled))
            {
                cancellationToken.ThrowIfCancellationRequested();

                IReadOnlyList<GameItem> scanned = launcher.Name switch
                {
                    "Steam" => ScanSteamGames(launcher.InstallPath),
                    "Epic Games" => ScanEpicGames(),
                    "GOG Galaxy" => ScanGogGames(),
                    "Xbox / Game Pass" => ScanXboxGames(launcher.InstallPath),
                    "Battle.net" => ScanRegistryPublisherGames("Battle.net", "Blizzard"),
                    "Ubisoft Connect" => ScanUbisoftGames(),
                    "EA App" => ScanRegistryPublisherGames("EA App", "Electronic Arts"),
                    "Riot Client" => ScanRiotGames(),
                    _ => Array.Empty<GameItem>()
                };

                launcher.GameCount = scanned.Count;
                allGames.AddRange(scanned);
            }

            return allGames
                .OrderByDescending(g => g.HasUpdate)
                .ThenBy(g => g.Name, StringComparer.OrdinalIgnoreCase)
                .ToList();
        }, cancellationToken);
    }

    public void LaunchGame(GameItem game)
    {
        if (string.IsNullOrWhiteSpace(game.LaunchUriOrPath))
        {
            _alertService.AddWarning(
                $"Aucun chemin ou URI de lancement trouvé pour {game.Name}.",
                "Jeux");
            return;
        }

        try
        {
            Process.Start(new ProcessStartInfo
            {
                FileName = game.LaunchUriOrPath,
                UseShellExecute = true
            });

            _alertService.AddInfo(
                $"Lancement de « {game.Name} » via {game.LauncherName}.",
                "Jeux");
        }
        catch (Exception ex)
        {
            _alertService.AddWarning(
                $"Impossible de lancer « {game.Name} » : {ex.Message}",
                "Jeux");
        }
    }

    private static LauncherInfo DetectSteam()
    {
        var path = ReadRegistryString(Registry.CurrentUser, @"Software\Valve\Steam", "SteamPath")
            ?? ReadRegistryString(Registry.LocalMachine, @"SOFTWARE\WOW6432Node\Valve\Steam", "InstallPath")
            ?? FirstExistingDirectory(@"C:\Program Files (x86)\Steam", @"C:\Program Files\Steam");

        path = path?.Replace('/', '\\') ?? string.Empty;
        return new LauncherInfo
        {
            Name = "Steam",
            IsInstalled = !string.IsNullOrWhiteSpace(path) && Directory.Exists(path),
            InstallPath = path
        };
    }

    private static LauncherInfo DetectEpicGames()
    {
        var manifestsDir = @"C:\ProgramData\Epic\EpicGamesLauncher\Data\Manifests";
        var path = ReadRegistryString(Registry.LocalMachine, @"SOFTWARE\WOW6432Node\Epic Games\EpicGamesLauncher", "AppDataPath")
            ?? FirstExistingDirectory(manifestsDir, @"C:\Program Files (x86)\Epic Games", @"C:\Program Files\Epic Games");

        var installed = (!string.IsNullOrWhiteSpace(path) && Directory.Exists(path)) || Directory.Exists(manifestsDir);
        return new LauncherInfo
        {
            Name = "Epic Games",
            IsInstalled = installed,
            InstallPath = path ?? manifestsDir
        };
    }

    private static LauncherInfo DetectGogGalaxy()
    {
        var path = ReadRegistryString(Registry.LocalMachine, @"SOFTWARE\WOW6432Node\GOG.com\GalaxyClient\paths", "client")
            ?? FirstExistingDirectory(@"C:\Program Files (x86)\GOG Galaxy", @"C:\Program Files\GOG Galaxy");

        return new LauncherInfo
        {
            Name = "GOG Galaxy",
            IsInstalled = !string.IsNullOrWhiteSpace(path) && Directory.Exists(path),
            InstallPath = path ?? string.Empty
        };
    }

    private static LauncherInfo DetectXboxGamePass()
    {
        var xboxDir = FirstExistingDirectory(@"C:\XboxGames", @"D:\XboxGames");
        var installed = !string.IsNullOrWhiteSpace(xboxDir) && Directory.Exists(xboxDir);
        return new LauncherInfo
        {
            Name = "Xbox / Game Pass",
            IsInstalled = installed,
            InstallPath = xboxDir ?? @"C:\XboxGames"
        };
    }

    private static LauncherInfo DetectBattleNet()
    {
        var path = ReadRegistryString(Registry.LocalMachine, @"SOFTWARE\WOW6432Node\Blizzard Entertainment\Battle.net\Capabilities", "ApplicationIcon")
            ?? FirstExistingDirectory(@"C:\Program Files (x86)\Battle.net", @"C:\Program Files\Battle.net");

        if (!string.IsNullOrWhiteSpace(path) && path.EndsWith(".exe", StringComparison.OrdinalIgnoreCase))
        {
            path = Path.GetDirectoryName(path) ?? path;
        }

        return new LauncherInfo
        {
            Name = "Battle.net",
            IsInstalled = !string.IsNullOrWhiteSpace(path) && Directory.Exists(path),
            InstallPath = path ?? string.Empty
        };
    }

    private static LauncherInfo DetectUbisoftConnect()
    {
        var path = ReadRegistryString(Registry.LocalMachine, @"SOFTWARE\WOW6432Node\Ubisoft\Launcher", "InstallDir")
            ?? FirstExistingDirectory(@"C:\Program Files (x86)\Ubisoft\Ubisoft Game Launcher");

        return new LauncherInfo
        {
            Name = "Ubisoft Connect",
            IsInstalled = !string.IsNullOrWhiteSpace(path) && Directory.Exists(path),
            InstallPath = path ?? string.Empty
        };
    }

    private static LauncherInfo DetectEaApp()
    {
        var path = ReadRegistryString(Registry.LocalMachine, @"SOFTWARE\Electronic Arts\EA Desktop", "InstallLocation")
            ?? FirstExistingDirectory(@"C:\Program Files\Electronic Arts\EA Desktop");

        return new LauncherInfo
        {
            Name = "EA App",
            IsInstalled = !string.IsNullOrWhiteSpace(path) && Directory.Exists(path),
            InstallPath = path ?? string.Empty
        };
    }

    private static LauncherInfo DetectRiotClient()
    {
        var path = FirstExistingDirectory(@"C:\Riot Games\Riot Client", @"C:\ProgramData\Riot Games");
        return new LauncherInfo
        {
            Name = "Riot Client",
            IsInstalled = !string.IsNullOrWhiteSpace(path) && Directory.Exists(path),
            InstallPath = path ?? string.Empty
        };
    }

    private static List<GameItem> ScanSteamGames(string steamPath)
    {
        var games = new List<GameItem>();
        var libraryPaths = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        if (Directory.Exists(steamPath))
        {
            libraryPaths.Add(steamPath);
        }

        var vdfPath = Path.Combine(steamPath, "steamapps", "libraryfolders.vdf");
        if (File.Exists(vdfPath))
        {
            try
            {
                var content = File.ReadAllText(vdfPath, Encoding.UTF8);
                foreach (Match match in SteamKeyValueRegex.Matches(content))
                {
                    if (string.Equals(match.Groups[1].Value, "path", StringComparison.OrdinalIgnoreCase))
                    {
                        var libPath = match.Groups[2].Value.Replace(@"\\", @"\");
                        if (Directory.Exists(libPath))
                        {
                            libraryPaths.Add(libPath);
                        }
                    }
                }
            }
            catch
            {
                // Continue avec le chemin Steam principal
            }
        }

        var seenAppIds = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        foreach (var library in libraryPaths)
        {
            var steamAppsDir = Path.Combine(library, "steamapps");
            if (!Directory.Exists(steamAppsDir))
            {
                continue;
            }

            foreach (var acfFile in Directory.EnumerateFiles(steamAppsDir, "appmanifest_*.acf"))
            {
                try
                {
                    var text = File.ReadAllText(acfFile, Encoding.UTF8);
                    var values = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                    foreach (Match match in SteamKeyValueRegex.Matches(text))
                    {
                        var key = match.Groups[1].Value;
                        if (!values.ContainsKey(key))
                        {
                            values[key] = match.Groups[2].Value;
                        }
                    }

                    if (!values.TryGetValue("appid", out var appId)
                        || string.IsNullOrWhiteSpace(appId)
                        || appId == "228980" // Steamworks Common Redistributables
                        || !seenAppIds.Add(appId))
                    {
                        continue;
                    }

                    var name = values.GetValueOrDefault("name", $"Steam App {appId}");
                    var buildId = values.GetValueOrDefault("buildid", string.Empty);
                    var installDir = values.GetValueOrDefault("installdir", string.Empty);
                    var stateFlags = int.TryParse(values.GetValueOrDefault("StateFlags", "4"), out var flags)
                        ? flags
                        : 4;

                    // Bit 2 = UpdateRequired, Bit 16 = UpdatePaused, Bit 1024 = UpdateRunning
                    var hasUpdate = (stateFlags & 2) != 0 || (stateFlags & 16) != 0 || (stateFlags & 1024) != 0;

                    games.Add(new GameItem
                    {
                        Name = name,
                        LauncherName = "Steam",
                        Version = string.IsNullOrWhiteSpace(buildId) ? "Build N/D" : $"Build {buildId}",
                        InstallPath = Path.Combine(steamAppsDir, "common", installDir),
                        LaunchUriOrPath = $"steam://rungameid/{appId}",
                        HasUpdate = hasUpdate,
                        AppId = appId
                    });
                }
                catch
                {
                    // Ignore un manifeste corrompu
                }
            }
        }

        return games;
    }

    private static List<GameItem> ScanEpicGames()
    {
        var games = new List<GameItem>();
        var manifestsDir = @"C:\ProgramData\Epic\EpicGamesLauncher\Data\Manifests";
        if (!Directory.Exists(manifestsDir))
        {
            return games;
        }

        foreach (var itemFile in Directory.EnumerateFiles(manifestsDir, "*.item"))
        {
            try
            {
                using var doc = JsonDocument.Parse(File.ReadAllText(itemFile, Encoding.UTF8));
                var root = doc.RootElement;

                var displayName = root.TryGetProperty("DisplayName", out var n) ? n.GetString() : null;
                var appName = root.TryGetProperty("AppName", out var a) ? a.GetString() : null;
                var version = root.TryGetProperty("AppVersionString", out var v) ? v.GetString() : string.Empty;
                var installLoc = root.TryGetProperty("InstallLocation", out var l) ? l.GetString() : string.Empty;

                if (string.IsNullOrWhiteSpace(displayName) || string.IsNullOrWhiteSpace(appName))
                {
                    continue;
                }

                games.Add(new GameItem
                {
                    Name = displayName,
                    LauncherName = "Epic Games",
                    Version = version ?? string.Empty,
                    InstallPath = installLoc ?? string.Empty,
                    LaunchUriOrPath = $"com.epicgames.launcher://apps/{appName}?action=launch&silent=true",
                    AppId = appName
                });
            }
            catch
            {
                // Ignore un fichier .item invalide
            }
        }

        return games;
    }

    private static List<GameItem> ScanGogGames()
    {
        var games = new List<GameItem>();
        try
        {
            using var rootKey = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\WOW6432Node\GOG.com\Games");
            if (rootKey is null)
            {
                return games;
            }

            foreach (var subKeyName in rootKey.GetSubKeyNames())
            {
                using var gameKey = rootKey.OpenSubKey(subKeyName);
                if (gameKey is null) continue;

                var name = gameKey.GetValue("gameName") as string;
                var version = gameKey.GetValue("ver") as string ?? string.Empty;
                var installPath = gameKey.GetValue("path") as string ?? string.Empty;
                var exe = gameKey.GetValue("exe") as string ?? string.Empty;

                if (string.IsNullOrWhiteSpace(name)) continue;

                games.Add(new GameItem
                {
                    Name = name,
                    LauncherName = "GOG Galaxy",
                    Version = version,
                    InstallPath = installPath,
                    LaunchUriOrPath = File.Exists(exe) ? exe : $"goggalaxy://openGameView/{subKeyName}",
                    AppId = subKeyName
                });
            }
        }
        catch
        {
            // Ignore les erreurs d'accès registre
        }

        return games;
    }

    private static List<GameItem> ScanUbisoftGames()
    {
        var games = new List<GameItem>();
        try
        {
            using var installsKey = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\WOW6432Node\Ubisoft\Launcher\Installs");
            if (installsKey is null)
            {
                return games;
            }

            foreach (var id in installsKey.GetSubKeyNames())
            {
                using var gameKey = installsKey.OpenSubKey(id);
                var installDir = gameKey?.GetValue("InstallDir") as string;
                if (string.IsNullOrWhiteSpace(installDir)) continue;

                var folderName = Path.GetFileName(installDir.TrimEnd('\\', '/'));
                games.Add(new GameItem
                {
                    Name = string.IsNullOrWhiteSpace(folderName) ? $"Ubisoft #{id}" : folderName,
                    LauncherName = "Ubisoft Connect",
                    Version = "Installé",
                    InstallPath = installDir,
                    LaunchUriOrPath = $"uplay://launch/{id}/0",
                    AppId = id
                });
            }
        }
        catch
        {
            // Ignore les erreurs registre
        }

        return games;
    }

    private static List<GameItem> ScanXboxGames(string xboxRoot)
    {
        var games = new List<GameItem>();
        if (string.IsNullOrWhiteSpace(xboxRoot) || !Directory.Exists(xboxRoot))
        {
            return games;
        }

        try
        {
            foreach (var dir in Directory.EnumerateDirectories(xboxRoot))
            {
                var name = Path.GetFileName(dir);
                var version = "Store / Game Pass";
                var manifestPath = Path.Combine(dir, "Content", "appxmanifest.xml");

                if (File.Exists(manifestPath))
                {
                    try
                    {
                        var xml = XDocument.Load(manifestPath);
                        var identity = xml.Descendants().FirstOrDefault(e => e.Name.LocalName == "Identity");
                        var verAttr = identity?.Attribute("Version")?.Value;
                        if (!string.IsNullOrWhiteSpace(verAttr))
                        {
                            version = verAttr;
                        }
                    }
                    catch
                    {
                        // Garde le nom du dossier
                    }
                }

                var launchExe = Directory.Exists(Path.Combine(dir, "Content"))
                    ? Directory.EnumerateFiles(Path.Combine(dir, "Content"), "*.exe", SearchOption.TopDirectoryOnly)
                        .FirstOrDefault()
                    : null;

                games.Add(new GameItem
                {
                    Name = name,
                    LauncherName = "Xbox / Game Pass",
                    Version = version,
                    InstallPath = dir,
                    LaunchUriOrPath = launchExe ?? dir
                });
            }
        }
        catch
        {
            // Ignore les permissions restreintes
        }

        return games;
    }

    private static List<GameItem> ScanRiotGames()
    {
        var games = ScanRegistryPublisherGames("Riot Client", "Riot Games");
        return games;
    }

    private static List<GameItem> ScanRegistryPublisherGames(string launcherName, string publisherKeyword)
    {
        var games = new List<GameItem>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        var roots = new (RegistryKey Hive, string Path)[]
        {
            (Registry.LocalMachine, @"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall"),
            (Registry.LocalMachine, @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
            (Registry.CurrentUser, @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall")
        };

        foreach (var (hive, subPath) in roots)
        {
            try
            {
                using var uninstallKey = hive.OpenSubKey(subPath);
                if (uninstallKey is null) continue;

                foreach (var nameKey in uninstallKey.GetSubKeyNames())
                {
                    using var entry = uninstallKey.OpenSubKey(nameKey);
                    if (entry is null) continue;

                    var publisher = entry.GetValue("Publisher") as string ?? string.Empty;
                    if (!publisher.Contains(publisherKeyword, StringComparison.OrdinalIgnoreCase))
                    {
                        continue;
                    }

                    var displayName = entry.GetValue("DisplayName") as string;
                    if (string.IsNullOrWhiteSpace(displayName)
                        || displayName.Contains("Launcher", StringComparison.OrdinalIgnoreCase)
                        || displayName.Contains("Client", StringComparison.OrdinalIgnoreCase)
                        || displayName.Equals(launcherName, StringComparison.OrdinalIgnoreCase)
                        || !seen.Add(displayName))
                    {
                        continue;
                    }

                    var version = entry.GetValue("DisplayVersion") as string ?? string.Empty;
                    var installLoc = entry.GetValue("InstallLocation") as string ?? string.Empty;
                    var iconPath = entry.GetValue("DisplayIcon") as string ?? string.Empty;
                    var cleanExe = iconPath.Split(',')[0].Trim('"');

                    games.Add(new GameItem
                    {
                        Name = displayName,
                        LauncherName = launcherName,
                        Version = version,
                        InstallPath = installLoc,
                        LaunchUriOrPath = File.Exists(cleanExe) ? cleanExe : installLoc
                    });
                }
            }
            catch
            {
                // Ignore les sous-clés protégées
            }
        }

        return games;
    }

    private static string? ReadRegistryString(RegistryKey hive, string subKeyPath, string valueName)
    {
        try
        {
            using var key = hive.OpenSubKey(subKeyPath);
            return key?.GetValue(valueName) as string;
        }
        catch
        {
            return null;
        }
    }

    private static string? FirstExistingDirectory(params string[] paths) =>
        paths.FirstOrDefault(Directory.Exists);

    private sealed record WingetRow(string Name, string Id, string Version, string Available);
}
