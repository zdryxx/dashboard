using System.Diagnostics;
using System.IO;
using System.Text;
using System.Text.Json;
using AudioSwitcher.AudioApi;
using AudioSwitcher.AudioApi.CoreAudio;
using MonDashboard.Models;

namespace MonDashboard.Services;

public interface IRoutineService : IDisposable
{
    IReadOnlyList<AudioDeviceItem> GetPlaybackDevices();

    Task<bool> SetDefaultAudioDeviceAsync(Guid deviceId, int? volumePercent = null);

    Task<bool> SetDeviceVolumeAsync(Guid deviceId, int volumePercent);

    List<RoutineProfile> LoadRoutines();

    void SaveRoutines(IEnumerable<RoutineProfile> routines);

    Task ExecuteRoutineAsync(RoutineProfile profile, CancellationToken cancellationToken = default);
}

public sealed class RoutineService : IRoutineService
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        WriteIndented = true,
        PropertyNameCaseInsensitive = true
    };

    private readonly IAlertService _alertService;
    private readonly string _routinesFilePath;
    private CoreAudioController? _audioController;
    private bool _disposed;

    public RoutineService(IAlertService alertService)
    {
        _alertService = alertService;

        var appDataDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
            "MonDashboard");
        Directory.CreateDirectory(appDataDir);
        _routinesFilePath = Path.Combine(appDataDir, "routines.json");

        TryInitializeAudioController();
    }

    private void TryInitializeAudioController()
    {
        try
        {
            _audioController ??= new CoreAudioController();
        }
        catch (Exception ex)
        {
            _alertService.AddWarning(
                $"Contrôleur audio Windows indisponible : {ex.Message}",
                "Audio");
        }
    }

    public IReadOnlyList<AudioDeviceItem> GetPlaybackDevices()
    {
        TryInitializeAudioController();
        if (_audioController is null)
        {
            return Array.Empty<AudioDeviceItem>();
        }

        try
        {
            var devices = _audioController
                .GetPlaybackDevices(DeviceState.Active)
                .Select(d => new AudioDeviceItem
                {
                    Id = d.Id,
                    Name = string.IsNullOrWhiteSpace(d.FullName) ? d.Name : d.FullName,
                    IsDefault = d.IsDefaultDevice,
                    Volume = Math.Clamp(Math.Round(d.Volume), 0, 100)
                })
                .OrderByDescending(d => d.IsDefault)
                .ThenBy(d => d.Name, StringComparer.OrdinalIgnoreCase)
                .ToList();

            return devices;
        }
        catch (Exception ex)
        {
            _alertService.AddWarning(
                $"Impossible de lister les sorties audio : {ex.Message}",
                "Audio");
            return Array.Empty<AudioDeviceItem>();
        }
    }

    public async Task<bool> SetDefaultAudioDeviceAsync(Guid deviceId, int? volumePercent = null)
    {
        TryInitializeAudioController();
        if (_audioController is null)
        {
            return false;
        }

        try
        {
            var device = await Task.Run(() => _audioController.GetDevice(deviceId)).ConfigureAwait(false);
            if (device is null)
            {
                _alertService.AddWarning(
                    "Périphérique audio cible introuvable ou déconnecté.",
                    "Audio");
                return false;
            }

            await device.SetAsDefaultAsync().ConfigureAwait(false);
            await device.SetAsDefaultCommunicationsAsync().ConfigureAwait(false);

            if (volumePercent.HasValue)
            {
                var clamped = Math.Clamp(volumePercent.Value, 0, 100);
                device.Volume = clamped;
            }

            var displayName = string.IsNullOrWhiteSpace(device.FullName) ? device.Name : device.FullName;
            var volumeSuffix = volumePercent.HasValue ? $" ({Math.Clamp(volumePercent.Value, 0, 100)} %)" : string.Empty;
            _alertService.AddInfo(
                $"Sortie audio par défaut basculée vers « {displayName} »{volumeSuffix}.",
                "Audio");
            return true;
        }
        catch (Exception ex)
        {
            _alertService.AddWarning(
                $"Échec de la bascule audio : {ex.Message}",
                "Audio");
            return false;
        }
    }

    public async Task<bool> SetDeviceVolumeAsync(Guid deviceId, int volumePercent)
    {
        TryInitializeAudioController();
        if (_audioController is null)
        {
            return false;
        }

        try
        {
            var device = await Task.Run(() => _audioController.GetDevice(deviceId)).ConfigureAwait(false);
            if (device is null)
            {
                return false;
            }

            var clamped = Math.Clamp(volumePercent, 0, 100);
            device.Volume = clamped;
            return true;
        }
        catch
        {
            return false;
        }
    }

    public List<RoutineProfile> LoadRoutines()
    {
        try
        {
            if (File.Exists(_routinesFilePath))
            {
                var json = File.ReadAllText(_routinesFilePath, Encoding.UTF8);
                var loaded = JsonSerializer.Deserialize<List<RoutineProfile>>(json, JsonOptions);
                if (loaded is not null)
                {
                    foreach (var profile in loaded)
                    {
                        profile.Actions ??= new List<RoutineActionItem>();
                    }
                    return loaded;
                }
            }
        }
        catch (Exception ex)
        {
            _alertService.AddWarning(
                $"Erreur de lecture routines.json : {ex.Message}",
                "Routines");
        }

        var defaults = CreateDefaultRoutines();
        SaveRoutines(defaults);
        return defaults;
    }

    public void SaveRoutines(IEnumerable<RoutineProfile> routines)
    {
        try
        {
            var list = routines.ToList();
            var json = JsonSerializer.Serialize(list, JsonOptions);
            File.WriteAllText(_routinesFilePath, json, Encoding.UTF8);
        }
        catch (Exception ex)
        {
            _alertService.AddWarning(
                $"Impossible de sauvegarder routines.json : {ex.Message}",
                "Routines");
        }
    }

    public async Task ExecuteRoutineAsync(RoutineProfile profile, CancellationToken cancellationToken = default)
    {
        if (profile is null)
        {
            return;
        }

        var warnings = new List<string>();
        var executedCount = 0;

        await Task.Run(() =>
        {
            foreach (var action in profile.Actions)
            {
                cancellationToken.ThrowIfCancellationRequested();

                var target = action.Target?.Trim() ?? string.Empty;
                if (string.IsNullOrWhiteSpace(target))
                {
                    continue;
                }

                try
                {
                    switch (action.Type)
                    {
                        case RoutineActionType.LaunchApp:
                            ExecuteLaunchApp(target, action.Arguments, warnings);
                            executedCount++;
                            break;

                        case RoutineActionType.OpenUrl:
                            ExecuteOpenUrl(target, action.Arguments);
                            executedCount++;
                            break;

                        case RoutineActionType.CloseProcess:
                            ExecuteCloseProcess(target);
                            executedCount++;
                            break;
                    }
                }
                catch (Exception ex)
                {
                    warnings.Add($"{target} ({ex.Message})");
                }
            }
        }, cancellationToken).ConfigureAwait(false);

        var audioSwitched = false;
        if (profile.TargetAudioDeviceId.HasValue)
        {
            audioSwitched = await SetDefaultAudioDeviceAsync(
                profile.TargetAudioDeviceId.Value,
                profile.TargetVolumePercent).ConfigureAwait(false);
        }

        if (warnings.Count > 0)
        {
            _alertService.AddWarning(
                $"Routine « {profile.Name} » exécutée avec avertissement(s) : {string.Join(" ; ", warnings)}.",
                "Routines");
        }
        else
        {
            var audioNote = audioSwitched ? ", sortie audio appliquée" : string.Empty;
            _alertService.AddInfo(
                $"Routine « {profile.Name} » exécutée ({executedCount} action(s){audioNote}).",
                "Routines");
        }
    }

    private static void ExecuteLaunchApp(string target, string? arguments, List<string> warnings)
    {
        var expandedTarget = Environment.ExpandEnvironmentVariables(target);
        var isUri = expandedTarget.Contains("://", StringComparison.Ordinal);

        if (!isUri && Path.IsPathRooted(expandedTarget) && !File.Exists(expandedTarget))
        {
            warnings.Add($"Fichier introuvable : {expandedTarget}");
            return;
        }

        // Évite un doublon inutile si le processus local est déjà actif
        if (!isUri)
        {
            var processName = Path.GetFileNameWithoutExtension(expandedTarget);
            if (!string.IsNullOrWhiteSpace(processName) &&
                Process.GetProcessesByName(processName).Length > 0)
            {
                return;
            }
        }

        Process.Start(new ProcessStartInfo
        {
            FileName = expandedTarget,
            Arguments = arguments ?? string.Empty,
            UseShellExecute = true
        });
    }

    private static void ExecuteOpenUrl(string target, string? arguments)
    {
        Process.Start(new ProcessStartInfo
        {
            FileName = target,
            Arguments = arguments ?? string.Empty,
            UseShellExecute = true
        });
    }

    private static void ExecuteCloseProcess(string target)
    {
        var cleanName = target.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)
            ? target[..^4]
            : target;

        foreach (var proc in Process.GetProcessesByName(cleanName))
        {
            try
            {
                if (proc.CloseMainWindow())
                {
                    if (!proc.WaitForExit(2000))
                    {
                        proc.Kill(entireProcessTree: true);
                    }
                }
                else
                {
                    proc.Kill(entireProcessTree: true);
                }
            }
            catch
            {
                // Processus déjà fermé ou protégé
            }
            finally
            {
                proc.Dispose();
            }
        }
    }

    private List<RoutineProfile> CreateDefaultRoutines()
    {
        var defaultAudio = GetPlaybackDevices().FirstOrDefault();

        return new List<RoutineProfile>
        {
            new()
            {
                Id = Guid.NewGuid(),
                Name = "Mode Jeu",
                Description = "Lance Discord et Steam, puis bascule sur la sortie audio dédiée.",
                IconSymbol = "Games24",
                Actions = new List<RoutineActionItem>
                {
                    new()
                    {
                        Type = RoutineActionType.LaunchApp,
                        Target = @"%LocalAppData%\Discord\Update.exe",
                        Arguments = "--processStart Discord.exe"
                    },
                    new()
                    {
                        Type = RoutineActionType.OpenUrl,
                        Target = "steam://open/main"
                    }
                },
                TargetAudioDeviceId = defaultAudio?.Id,
                TargetAudioDeviceName = defaultAudio?.Name,
                TargetVolumePercent = 75
            },
            new()
            {
                Id = Guid.NewGuid(),
                Name = "Mode Travail",
                Description = "Ouvre votre espace navigateur, le Bloc-notes et coupe Discord.",
                IconSymbol = "Laptop24",
                Actions = new List<RoutineActionItem>
                {
                    new()
                    {
                        Type = RoutineActionType.OpenUrl,
                        Target = "https://github.com"
                    },
                    new()
                    {
                        Type = RoutineActionType.LaunchApp,
                        Target = "notepad.exe"
                    },
                    new()
                    {
                        Type = RoutineActionType.CloseProcess,
                        Target = "Discord"
                    }
                },
                TargetAudioDeviceId = null,
                TargetAudioDeviceName = null,
                TargetVolumePercent = 40
            }
        };
    }

    public void Dispose()
    {
        if (_disposed)
        {
            return;
        }

        _disposed = true;
        _audioController?.Dispose();
    }
}
