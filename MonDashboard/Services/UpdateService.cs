using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Reflection;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Windows;
using MonDashboard.Models;

namespace MonDashboard.Services;

public interface IUpdateService : IDisposable
{
    string CurrentVersion { get; }

    string RepositoryPageUrl { get; }

    Task<UpdateInfo> CheckForUpdatesAsync(CancellationToken ct = default);

    Task DownloadAndInstallUpdateAsync(
        UpdateInfo update,
        IProgress<double>? progress = null,
        CancellationToken ct = default);
}

public sealed class UpdateService : IUpdateService
{
    private const string GitHubRepo = "zdryxx/dashboard";

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true
    };

    private readonly HttpClient _httpClient;
    private bool _disposed;

    public string CurrentVersion => GetCurrentVersionString();

    public string RepositoryPageUrl => $"https://github.com/{GitHubRepo}/releases";

    public UpdateService()
    {
        _httpClient = new HttpClient
        {
            Timeout = TimeSpan.FromMinutes(10)
        };
        _httpClient.DefaultRequestHeaders.UserAgent.Clear();
        _httpClient.DefaultRequestHeaders.UserAgent.Add(new ProductInfoHeaderValue("MonDashboard", CurrentVersion));
        _httpClient.DefaultRequestHeaders.Accept.Add(new MediaTypeWithQualityHeaderValue("application/vnd.github+json"));
    }

    public async Task<UpdateInfo> CheckForUpdatesAsync(CancellationToken ct = default)
    {
        var currentVersion = GetCurrentVersionString();
        var endpoint = $"https://api.github.com/repos/{GitHubRepo}/releases/latest";

        try
        {
            using var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeoutCts.CancelAfter(TimeSpan.FromSeconds(15));

            using var request = new HttpRequestMessage(HttpMethod.Get, endpoint);
            request.Headers.TryAddWithoutValidation("User-Agent", "MonDashboard");

            using var response = await _httpClient
                .SendAsync(request, HttpCompletionOption.ResponseHeadersRead, timeoutCts.Token)
                .ConfigureAwait(false);

            if (response.StatusCode == HttpStatusCode.NotFound)
            {
                // Dépôt non encore publié ou aucune release créée : comportement silencieux et sûr
                return new UpdateInfo
                {
                    CurrentVersion = currentVersion,
                    LatestVersion = currentVersion,
                    ReleasePageUrl = RepositoryPageUrl,
                    IsUpdateAvailable = false
                };
            }

            if (!response.IsSuccessStatusCode)
            {
                return new UpdateInfo
                {
                    CurrentVersion = currentVersion,
                    LatestVersion = currentVersion,
                    ReleasePageUrl = RepositoryPageUrl,
                    IsUpdateAvailable = false,
                    ErrorMessage = $"Impossible de contacter GitHub Releases (HTTP {(int)response.StatusCode})."
                };
            }

            await using var stream = await response.Content.ReadAsStreamAsync(timeoutCts.Token).ConfigureAwait(false);
            var release = await JsonSerializer
                .DeserializeAsync<GitHubReleaseDto>(stream, JsonOptions, timeoutCts.Token)
                .ConfigureAwait(false);

            if (release is null || string.IsNullOrWhiteSpace(release.TagName))
            {
                return new UpdateInfo
                {
                    CurrentVersion = currentVersion,
                    LatestVersion = currentVersion,
                    ReleasePageUrl = RepositoryPageUrl,
                    IsUpdateAvailable = false
                };
            }

            var latestClean = CleanVersionTag(release.TagName);
            var isNewer = IsNewerVersion(currentVersion, latestClean);
            var installerAsset = SelectInstallerAsset(release.Assets);
            var safeFileName = installerAsset is not null
                ? Path.GetFileName(installerAsset.Name ?? string.Empty)
                : string.Empty;

            return new UpdateInfo
            {
                CurrentVersion = currentVersion,
                LatestVersion = string.IsNullOrWhiteSpace(latestClean) ? currentVersion : latestClean,
                ReleaseNotes = (release.Body ?? string.Empty).Trim(),
                DownloadUrl = installerAsset?.BrowserDownloadUrl ?? string.Empty,
                AssetFileName = safeFileName,
                ReleasePageUrl = string.IsNullOrWhiteSpace(release.HtmlUrl) ? RepositoryPageUrl : release.HtmlUrl,
                IsUpdateAvailable = isNewer
            };
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception ex)
        {
            return new UpdateInfo
            {
                CurrentVersion = currentVersion,
                LatestVersion = currentVersion,
                ReleasePageUrl = RepositoryPageUrl,
                IsUpdateAvailable = false,
                ErrorMessage = $"Vérification impossible : {ex.Message}"
            };
        }
    }

    public async Task DownloadAndInstallUpdateAsync(
        UpdateInfo update,
        IProgress<double>? progress = null,
        CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(update);

        if (string.IsNullOrWhiteSpace(update.DownloadUrl) ||
            !Uri.TryCreate(update.DownloadUrl, UriKind.Absolute, out var downloadUri) ||
            !string.Equals(downloadUri.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase))
        {
            throw new InvalidOperationException("URL de téléchargement de l'installeur invalide ou absente.");
        }

        var safeFileName = Path.GetFileName(update.AssetFileName);
        if (string.IsNullOrWhiteSpace(safeFileName) ||
            !safeFileName.EndsWith(".exe", StringComparison.OrdinalIgnoreCase))
        {
            safeFileName = $"MonDashboard-Setup-{update.LatestVersion}.exe";
        }

        var tempFilePath = Path.Combine(Path.GetTempPath(), safeFileName);
        progress?.Report(0);

        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, downloadUri);
            request.Headers.TryAddWithoutValidation("User-Agent", "MonDashboard");

            using var response = await _httpClient
                .SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct)
                .ConfigureAwait(false);
            response.EnsureSuccessStatusCode();

            var totalBytes = response.Content.Headers.ContentLength;

            await using (var remoteStream = await response.Content.ReadAsStreamAsync(ct).ConfigureAwait(false))
            await using (var fileStream = new FileStream(
                tempFilePath,
                FileMode.Create,
                FileAccess.Write,
                FileShare.None,
                bufferSize: 81920,
                useAsync: true))
            {
                var buffer = new byte[81920];
                long totalRead = 0;
                int bytesRead;

                while ((bytesRead = await remoteStream.ReadAsync(buffer.AsMemory(0, buffer.Length), ct).ConfigureAwait(false)) > 0)
                {
                    await fileStream.WriteAsync(buffer.AsMemory(0, bytesRead), ct).ConfigureAwait(false);
                    totalRead += bytesRead;

                    if (totalBytes.HasValue && totalBytes.Value > 0)
                    {
                        var percent = Math.Clamp(totalRead * 100.0 / totalBytes.Value, 0.0, 100.0);
                        progress?.Report(percent);
                    }
                }

                await fileStream.FlushAsync(ct).ConfigureAwait(false);
            }

            progress?.Report(100.0);
        }
        catch
        {
            TryDeleteTempFile(tempFilePath);
            throw;
        }

        Process.Start(new ProcessStartInfo
        {
            FileName = tempFilePath,
            Arguments = "/SILENT /CLOSEAPPLICATIONS /RESTARTAPPLICATIONS",
            UseShellExecute = true
        });

        // Ferme proprement l'application pour laisser Inno Setup remplacer MonDashboard.exe et relancer la nouvelle version
        Application.Current.Dispatcher.Invoke(() =>
        {
            if (Application.Current.MainWindow is MainWindow mainWindow)
            {
                mainWindow.PrepareForShutdown();
            }

            Application.Current.Shutdown();
        });
    }

    private static string GetCurrentVersionString()
    {
        var version = Assembly.GetExecutingAssembly().GetName().Version;
        if (version is null)
        {
            return "1.0.0";
        }

        var major = Math.Max(0, version.Major);
        var minor = Math.Max(0, version.Minor);
        var build = Math.Max(0, version.Build);
        return $"{major}.{minor}.{build}";
    }

    public static string CleanVersionTag(string? rawTag)
    {
        if (string.IsNullOrWhiteSpace(rawTag))
        {
            return string.Empty;
        }

        var cleaned = rawTag.Trim();
        if (cleaned.StartsWith('v') || cleaned.StartsWith('V'))
        {
            cleaned = cleaned[1..];
        }

        var suffixIndex = cleaned.IndexOfAny(['-', '+', ' ']);
        if (suffixIndex > 0)
        {
            cleaned = cleaned[..suffixIndex];
        }

        return cleaned.Trim();
    }

    public static bool IsNewerVersion(string? currentRaw, string? latestRaw)
    {
        if (!TryParseNormalizedVersion(currentRaw, out var current) ||
            !TryParseNormalizedVersion(latestRaw, out var latest))
        {
            return false;
        }

        return latest > current;
    }

    private static bool TryParseNormalizedVersion(string? raw, out Version parsed)
    {
        parsed = new Version(0, 0, 0);
        var clean = CleanVersionTag(raw);
        if (string.IsNullOrWhiteSpace(clean))
        {
            return false;
        }

        if (!clean.Contains('.'))
        {
            clean = $"{clean}.0.0";
        }
        else if (clean.Count(c => c == '.') == 1)
        {
            clean = $"{clean}.0";
        }

        if (!Version.TryParse(clean, out var temp) || temp is null)
        {
            return false;
        }

        parsed = new Version(
            Math.Max(0, temp.Major),
            Math.Max(0, temp.Minor),
            Math.Max(0, temp.Build),
            Math.Max(0, temp.Revision));
        return true;
    }

    private static GitHubReleaseAssetDto? SelectInstallerAsset(List<GitHubReleaseAssetDto>? assets)
    {
        if (assets is null || assets.Count == 0)
        {
            return null;
        }

        var exeAssets = assets
            .Where(a =>
                !string.IsNullOrWhiteSpace(a.Name) &&
                !string.IsNullOrWhiteSpace(a.BrowserDownloadUrl) &&
                a.Name.EndsWith(".exe", StringComparison.OrdinalIgnoreCase))
            .ToList();

        if (exeAssets.Count == 0)
        {
            return null;
        }

        return exeAssets.FirstOrDefault(a =>
                   a.Name!.Contains("Setup", StringComparison.OrdinalIgnoreCase))
               ?? exeAssets[0];
    }

    private static void TryDeleteTempFile(string filePath)
    {
        try
        {
            if (File.Exists(filePath))
            {
                File.Delete(filePath);
            }
        }
        catch
        {
            // Nettoyage best-effort
        }
    }

    public void Dispose()
    {
        if (_disposed)
        {
            return;
        }

        _disposed = true;
        _httpClient.Dispose();
    }

    private sealed class GitHubReleaseDto
    {
        [JsonPropertyName("tag_name")]
        public string? TagName { get; set; }

        [JsonPropertyName("body")]
        public string? Body { get; set; }

        [JsonPropertyName("html_url")]
        public string? HtmlUrl { get; set; }

        [JsonPropertyName("assets")]
        public List<GitHubReleaseAssetDto>? Assets { get; set; }
    }

    private sealed class GitHubReleaseAssetDto
    {
        [JsonPropertyName("name")]
        public string? Name { get; set; }

        [JsonPropertyName("browser_download_url")]
        public string? BrowserDownloadUrl { get; set; }
    }
}
