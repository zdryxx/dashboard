using System.IO;
using System.Reflection;
using System.Text;
using System.Windows;
using System.Windows.Threading;
using Microsoft.Extensions.DependencyInjection;
using MonDashboard.Models;
using MonDashboard.Services;
using MonDashboard.ViewModels;
using MonDashboard.Views;
using Wpf.Ui;
using IThemeService = MonDashboard.Services.IThemeService;
using ThemeService = MonDashboard.Services.ThemeService;

namespace MonDashboard;

public partial class App : Application
{
    private static readonly object CrashLogLock = new();
    private static readonly string CrashLogFilePath = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
        "MonDashboard",
        "crash.log");

    private readonly CancellationTokenSource _startupTasksCts = new();

    public IServiceProvider Services { get; }

    public new static App Current => (App)Application.Current;

    public App()
    {
        DispatcherUnhandledException += OnDispatcherUnhandledException;
        AppDomain.CurrentDomain.UnhandledException += OnCurrentDomainUnhandledException;
        TaskScheduler.UnobservedTaskException += OnUnobservedTaskException;

        Services = ConfigureServices();
    }

    private static IServiceProvider ConfigureServices()
    {
        var services = new ServiceCollection();

        // Services applicatifs (Singletons injectés dans toute l'application)
        services.AddSingleton<ISettingsService, SettingsService>();
        services.AddSingleton<IStartupService, StartupService>();
        services.AddSingleton<IAlertService, AlertService>();
        services.AddSingleton<ISnackbarService, SnackbarService>();
        services.AddSingleton<IHardwareService, HardwareService>();
        services.AddSingleton<INetworkService, NetworkService>();
        services.AddSingleton<IAppsAndGamesService, AppsAndGamesService>();
        services.AddSingleton<IUptimeService, UptimeService>();
        services.AddSingleton<IRoutineService, RoutineService>();
        services.AddSingleton<IUpdateService, UpdateService>();
        services.AddSingleton<IThemeService, ThemeService>();

        // ViewModels
        services.AddSingleton<MainViewModel>();
        services.AddSingleton<OverviewViewModel>();
        services.AddSingleton<AppsViewModel>();
        services.AddSingleton<MediaServerViewModel>();
        services.AddSingleton<RoutinesViewModel>();
        services.AddSingleton<SettingsViewModel>();

        // Vues (Pages & Fenêtre principale)
        services.AddSingleton<MainWindow>();
        services.AddSingleton<OverviewPage>();
        services.AddSingleton<AppsPage>();
        services.AddSingleton<MediaServerPage>();
        services.AddSingleton<RoutinesPage>();
        services.AddSingleton<SettingsPage>();

        return services.BuildServiceProvider();
    }

    protected override void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);

        var settingsService = Services.GetRequiredService<ISettingsService>();
        var settings = settingsService.CurrentSettings;
        var alertService = Services.GetRequiredService<IAlertService>();

        var startMinimized = e.Args.Any(arg =>
            string.Equals(arg, "--minimized", StringComparison.OrdinalIgnoreCase));

        alertService.AddInfo(
            startMinimized
                ? "MonDashboard démarré en mode administrateur directement dans le System Tray (--minimized)."
                : "MonDashboard initialisé en mode administrateur (WPF-UI Fluent / Mica).",
            "Système");

        var hardwareService = Services.GetRequiredService<IHardwareService>();
        var networkService = Services.GetRequiredService<INetworkService>();
        var uptimeService = Services.GetRequiredService<IUptimeService>();
        hardwareService.Start();
        networkService.Start();
        uptimeService.Start();

        var monitorCount = uptimeService.GetMonitors().Count;
        var uptimeSummary = monitorCount > 0
            ? $"Supervision ({monitorCount} cible(s), {settings.UptimeCheckIntervalSeconds} s)"
            : "Supervision (aucune cible configurée)";

        alertService.AddInfo(
            $"Surveillance démarrée : Matériel ({settings.HardwareRefreshSeconds} s), Réseau (Ping {settings.PingTargetHost}), {uptimeSummary}.",
            "Télémétrie");

        var themeService = Services.GetRequiredService<IThemeService>();
        themeService.ApplyAppearance(settings.Appearance);

        var mainWindow = Services.GetRequiredService<MainWindow>();
        MainWindow = mainWindow;

        // Argument --minimized : démarre réduit près de l'horloge sans afficher la fenêtre principale
        if (startMinimized)
        {
            mainWindow.StartHiddenInTray();
        }
        else
        {
            mainWindow.Show();
        }

        // Réapplique le backdrop (Mica / Acrylic / None) une fois le handle de fenêtre créé
        themeService.ApplyAppearance(settings.Appearance);

        // Vérification silencieuse des mises à jour 5 secondes après le démarrage (sans bloquer l'UI)
        if (settings.CheckUpdatesOnStartup)
        {
            _ = CheckUpdatesSilentlyAfterStartupAsync(_startupTasksCts.Token);
        }
    }

    private async Task CheckUpdatesSilentlyAfterStartupAsync(CancellationToken ct)
    {
        try
        {
            await Task.Delay(TimeSpan.FromSeconds(5), ct).ConfigureAwait(false);

            var updateService = Services.GetRequiredService<IUpdateService>();
            var update = await updateService.CheckForUpdatesAsync(ct).ConfigureAwait(false);

            if (update.IsUpdateAvailable)
            {
                var alertService = Services.GetRequiredService<IAlertService>();
                alertService.AddInfo(
                    $"Mise à jour v{update.LatestVersion} disponible — rendez-vous dans Paramètres pour l'installer.",
                    "Mises à jour");

                var settingsViewModel = Services.GetService<SettingsViewModel>();
                settingsViewModel?.ApplyDiscoveredUpdate(update);
            }
        }
        catch (OperationCanceledException)
        {
            // Arrêt normal de l'application avant la fin du délai
        }
        catch
        {
            // La vérification silencieuse ne doit jamais perturber le démarrage
        }
    }

    protected override void OnExit(ExitEventArgs e)
    {
        try
        {
            _startupTasksCts.Cancel();
            _startupTasksCts.Dispose();
        }
        catch
        {
            // Ignore lors de la fermeture
        }

        // Arrêt propre de tous les PeriodicTimer et libération des pilotes matériels / sockets
        var hardwareService = Services.GetService<IHardwareService>();
        hardwareService?.Stop();
        hardwareService?.Dispose();

        var networkService = Services.GetService<INetworkService>();
        networkService?.Stop();
        networkService?.Dispose();

        var uptimeService = Services.GetService<IUptimeService>();
        uptimeService?.Stop();
        uptimeService?.Dispose();

        Services.GetService<IRoutineService>()?.Dispose();
        Services.GetService<IUpdateService>()?.Dispose();

        base.OnExit(e);
    }

    private void OnDispatcherUnhandledException(object sender, DispatcherUnhandledExceptionEventArgs e)
    {
        WriteCrashLog("DispatcherUnhandledException", e.Exception);

        try
        {
            var alertService = Services?.GetService<IAlertService>();
            alertService?.AddAlert(
                AlertLevel.Critical,
                $"Exception non gérée : {e.Exception.Message} (détails dans crash.log)",
                "Runtime");
        }
        catch
        {
            // Évite toute boucle d'erreur lors de la journalisation critique
        }

        e.Handled = true;
    }

    private void OnCurrentDomainUnhandledException(object sender, UnhandledExceptionEventArgs e)
    {
        WriteCrashLog("AppDomain.UnhandledException", e.ExceptionObject as Exception);
    }

    private void OnUnobservedTaskException(object? sender, UnobservedTaskExceptionEventArgs e)
    {
        WriteCrashLog("TaskScheduler.UnobservedTaskException", e.Exception);
        e.SetObserved();
    }

    private static void WriteCrashLog(string source, Exception? exception)
    {
        try
        {
            var directory = Path.GetDirectoryName(CrashLogFilePath);
            if (!string.IsNullOrWhiteSpace(directory))
            {
                Directory.CreateDirectory(directory);
            }

            var version = Assembly.GetExecutingAssembly().GetName().Version?.ToString(3) ?? "1.0.0";
            var sb = new StringBuilder();
            sb.AppendLine("======================================================================");
            sb.AppendLine($"Date       : {DateTime.Now:yyyy-MM-dd HH:mm:ss zzz}");
            sb.AppendLine($"Version    : MonDashboard v{version}");
            sb.AppendLine($"Source     : {source}");
            if (exception is not null)
            {
                sb.AppendLine($"Exception  : {exception.GetType().FullName}");
                sb.AppendLine($"Message    : {exception.Message}");
                sb.AppendLine("StackTrace :");
                sb.AppendLine(exception.ToString());
            }
            else
            {
                sb.AppendLine("Exception  : Objet d'exception non typé ou nul.");
            }
            sb.AppendLine();

            lock (CrashLogLock)
            {
                File.AppendAllText(CrashLogFilePath, sb.ToString(), Encoding.UTF8);
            }
        }
        catch
        {
            // Le journal de crash ne doit jamais provoquer d'exception secondaire
        }
    }
}
