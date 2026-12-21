using System.Diagnostics;
using System.Text;

namespace MonDashboard.Services;

public interface IStartupService
{
    string TaskName { get; }

    bool IsTaskRegistered();

    (bool Success, string Message) SyncStartupTask(bool startWithWindows, bool startMinimizedToTray);
}

/// <summary>
/// Gère le démarrage automatique avec Windows via le Planificateur de tâches (schtasks.exe)
/// avec privilèges élevés (/SC ONLOGON /RL HIGHEST /F) afin de contourner le blocage UAC
/// des clés HKCU\...\Run pour les applications demandant requireAdministrator.
/// </summary>
public sealed class StartupService : IStartupService
{
    public string TaskName => "MonDashboard_AutoStart";

    public bool IsTaskRegistered()
    {
        var (exitCode, _) = RunSchtasks($"/Query /TN \"{TaskName}\"");
        return exitCode == 0;
    }

    public (bool Success, string Message) SyncStartupTask(bool startWithWindows, bool startMinimizedToTray)
    {
        if (!startWithWindows)
        {
            if (!IsTaskRegistered())
            {
                return (true, "Démarrage automatique Windows désactivé.");
            }

            var (deleteCode, deleteOutput) = RunSchtasks($"/Delete /TN \"{TaskName}\" /F");
            return deleteCode == 0
                ? (true, "Tâche planifiée de démarrage Windows supprimée.")
                : (false, $"Impossible de supprimer la tâche planifiée : {deleteOutput}");
        }

        var exePath = Environment.ProcessPath;
        if (string.IsNullOrWhiteSpace(exePath))
        {
            return (false, "Impossible de déterminer le chemin de l'exécutable MonDashboard.exe.");
        }

        var taskRun = startMinimizedToTray
            ? $"\\\"{exePath}\\\" --minimized"
            : $"\\\"{exePath}\\\"";

        var arguments = $"/Create /TN \"{TaskName}\" /TR \"{taskRun}\" /SC ONLOGON /RL HIGHEST /F";
        var (exitCode, output) = RunSchtasks(arguments);

        if (exitCode == 0)
        {
            var modeLabel = startMinimizedToTray ? "réduit dans le System Tray (--minimized)" : "fenêtre visible";
            return (true, $"Tâche planifiée Windows (Admin) configurée — démarrage {modeLabel}.");
        }

        return (false, $"Échec schtasks.exe (code {exitCode}) : {output}");
    }

    private static (int ExitCode, string Output) RunSchtasks(string arguments)
    {
        try
        {
            var startInfo = new ProcessStartInfo
            {
                FileName = "schtasks.exe",
                Arguments = arguments,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                StandardOutputEncoding = Encoding.UTF8,
                StandardErrorEncoding = Encoding.UTF8
            };

            using var process = Process.Start(startInfo);
            if (process is null)
            {
                return (-1, "Impossible de démarrer schtasks.exe.");
            }

            var stdout = process.StandardOutput.ReadToEnd();
            var stderr = process.StandardError.ReadToEnd();
            process.WaitForExit(8000);

            var combined = string.IsNullOrWhiteSpace(stderr) ? stdout.Trim() : stderr.Trim();
            return (process.ExitCode, combined);
        }
        catch (Exception ex)
        {
            return (-1, ex.Message);
        }
    }
}
