using System.Diagnostics;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using MonDashboard.Models;

namespace MonDashboard.Services;

public interface ISettingsService
{
    AppSettings CurrentSettings { get; }

    string ConfigDirectoryPath { get; }

    string SettingsFilePath { get; }

    event EventHandler<AppSettings>? SettingsChanged;

    AppSettings Load();

    void Save(AppSettings settings);

    AppSettings ResetToDefaults();

    void OpenConfigFolder();
}

/// <summary>
/// Charge et persiste AppSettings dans %AppData%\MonDashboard\settings.json
/// avec chiffrement Windows DPAPI (CurrentUser) pour le mot de passe SSH et la clé API.
/// </summary>
public sealed class SettingsService : ISettingsService
{
    private const string DpapiPrefix = "dpapi:";

    private static readonly byte[] DpapiEntropy = Encoding.UTF8.GetBytes("MonDashboard.LocalSettings.v1");

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        WriteIndented = true,
        PropertyNameCaseInsensitive = true
    };

    private readonly object _syncRoot = new();
    private AppSettings _currentSettings;

    public string ConfigDirectoryPath { get; }

    public string SettingsFilePath { get; }

    public AppSettings CurrentSettings
    {
        get
        {
            lock (_syncRoot)
            {
                return _currentSettings.Clone();
            }
        }
    }

    public event EventHandler<AppSettings>? SettingsChanged;

    public SettingsService()
    {
        ConfigDirectoryPath = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
            "MonDashboard");
        Directory.CreateDirectory(ConfigDirectoryPath);
        SettingsFilePath = Path.Combine(ConfigDirectoryPath, "settings.json");

        _currentSettings = LoadInternal();
    }

    public AppSettings Load()
    {
        AppSettings loaded;
        lock (_syncRoot)
        {
            _currentSettings = LoadInternal();
            loaded = _currentSettings.Clone();
        }

        return loaded;
    }

    public void Save(AppSettings settings)
    {
        var normalized = settings.Clone();
        normalized.Normalize();

        lock (_syncRoot)
        {
            _currentSettings = normalized.Clone();
            WriteToDisk(normalized);
        }

        SettingsChanged?.Invoke(this, normalized.Clone());
    }

    public AppSettings ResetToDefaults()
    {
        var defaults = new AppSettings();
        defaults.Normalize();
        Save(defaults);
        return defaults;
    }

    public void OpenConfigFolder()
    {
        Directory.CreateDirectory(ConfigDirectoryPath);
        Process.Start(new ProcessStartInfo
        {
            FileName = "explorer.exe",
            Arguments = $"\"{ConfigDirectoryPath}\"",
            UseShellExecute = true
        });
    }

    private AppSettings LoadInternal()
    {
        try
        {
            if (File.Exists(SettingsFilePath))
            {
                var json = File.ReadAllText(SettingsFilePath, Encoding.UTF8);
                var parsed = JsonSerializer.Deserialize<AppSettings>(json, JsonOptions);
                if (parsed is not null)
                {
                    parsed.MediaServer ??= new MediaServerConfig();
                    parsed.MediaServer.SshPassword = UnprotectSecret(parsed.MediaServer.SshPassword);
                    parsed.MediaServer.MediaApiKey = UnprotectSecret(parsed.MediaServer.MediaApiKey);
                    parsed.Normalize();
                    return parsed;
                }
            }
        }
        catch
        {
            // Fichier absent ou corrompu : retour propre aux valeurs par défaut
        }

        var fallback = new AppSettings();
        fallback.Normalize();
        return fallback;
    }

    private void WriteToDisk(AppSettings plainSettings)
    {
        Directory.CreateDirectory(ConfigDirectoryPath);

        // Chiffre les secrets sensibles via Windows DPAPI avant toute sérialisation JSON
        var diskCopy = plainSettings.Clone();
        diskCopy.MediaServer.SshPassword = ProtectSecret(diskCopy.MediaServer.SshPassword);
        diskCopy.MediaServer.MediaApiKey = ProtectSecret(diskCopy.MediaServer.MediaApiKey);

        var json = JsonSerializer.Serialize(diskCopy, JsonOptions);
        File.WriteAllText(SettingsFilePath, json, Encoding.UTF8);
    }

    public static string ProtectSecret(string? plainText)
    {
        if (string.IsNullOrEmpty(plainText))
        {
            return string.Empty;
        }

        if (plainText.StartsWith(DpapiPrefix, StringComparison.Ordinal))
        {
            return plainText;
        }

        var bytes = Encoding.UTF8.GetBytes(plainText);
        var protectedBytes = ProtectedData.Protect(bytes, DpapiEntropy, DataProtectionScope.CurrentUser);
        return DpapiPrefix + Convert.ToBase64String(protectedBytes);
    }

    public static string UnprotectSecret(string? storedValue)
    {
        if (string.IsNullOrEmpty(storedValue))
        {
            return string.Empty;
        }

        if (!storedValue.StartsWith(DpapiPrefix, StringComparison.Ordinal))
        {
            // Compatibilité descendante si un fichier antérieur contenait un texte non chiffré
            return storedValue;
        }

        try
        {
            var base64 = storedValue[DpapiPrefix.Length..];
            var protectedBytes = Convert.FromBase64String(base64);
            var plainBytes = ProtectedData.Unprotect(protectedBytes, DpapiEntropy, DataProtectionScope.CurrentUser);
            return Encoding.UTF8.GetString(plainBytes);
        }
        catch
        {
            return string.Empty;
        }
    }
}
