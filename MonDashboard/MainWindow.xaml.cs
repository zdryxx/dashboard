using System.ComponentModel;
using System.Drawing;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Animation;
using MonDashboard.Models;
using MonDashboard.Services;
using MonDashboard.ViewModels;
using MonDashboard.Views;
using Wpf.Ui;
using Wpf.Ui.Controls;
using Forms = System.Windows.Forms;
using IThemeService = MonDashboard.Services.IThemeService;

namespace MonDashboard;

public partial class MainWindow : FluentWindow
{
    private readonly MainViewModel _viewModel;
    private readonly IAlertService _alertService;
    private readonly ISettingsService _settingsService;
    private readonly IThemeService _themeService;
    private readonly Forms.NotifyIcon _notifyIcon;
    private bool _isExplicitExit;
    private bool _hasShownTrayHint;
    private bool _hasNavigatedInitially;

    public MainWindow(
        MainViewModel viewModel,
        IServiceProvider serviceProvider,
        IAlertService alertService,
        ISettingsService settingsService,
        IThemeService themeService,
        ISnackbarService snackbarService)
    {
        _viewModel = viewModel;
        _alertService = alertService;
        _settingsService = settingsService;
        _themeService = themeService;

        DataContext = _viewModel;
        InitializeComponent();

        // Injection du conteneur DI dans NavigationView et liaison du SnackbarPresenter global
        RootNavigation.SetServiceProvider(serviceProvider);
        RootNavigation.Navigated += OnRootNavigationNavigated;
        snackbarService.SetSnackbarPresenter(RootSnackbarPresenter);

        // Initialisation de l'icône System Tray (zone de notification Windows)
        _notifyIcon = CreateTrayIcon();

        // Notifications Windows natives pour les alertes Warning / Critical
        _alertService.WindowsNotificationRequested += OnWindowsNotificationRequested;

        Loaded += OnWindowLoaded;
    }

    /// <summary>
    /// Démarre la fenêtre sans l'afficher lorsque l'argument --minimized est passé au lancement.
    /// </summary>
    public void StartHiddenInTray()
    {
        Hide();
        _hasShownTrayHint = true;
    }

    /// <summary>
    /// Navigue directement vers la page Paramètres depuis une autre vue.
    /// </summary>
    public void NavigateToSettings()
    {
        RootNavigation.Navigate(typeof(SettingsPage));
    }

    /// <summary>
    /// Navigue directement vers la page Supervision depuis une autre vue (ex. mini-carte sur l'Accueil).
    /// </summary>
    public void NavigateToSupervision()
    {
        RootNavigation.Navigate(typeof(MediaServerPage));
    }

    private Type ResolveStartupPageType() =>
        _settingsService.CurrentSettings.Appearance.StartupPage switch
        {
            "Apps" => typeof(AppsPage),
            "Supervision" or "MediaServer" => typeof(MediaServerPage),
            "Routines" => typeof(RoutinesPage),
            _ => typeof(OverviewPage)
        };

    private void OnWindowLoaded(object sender, RoutedEventArgs e)
    {
        if (!_hasNavigatedInitially)
        {
            _hasNavigatedInitially = true;
            RootNavigation.Navigate(ResolveStartupPageType());
        }
    }

    private void OnRootNavigationNavigated(NavigationView sender, NavigatedEventArgs args)
    {
        if (args.Page is not FrameworkElement pageElement)
        {
            return;
        }

        if (!_themeService.CurrentAppearance.EnableSmoothAnimations)
        {
            pageElement.BeginAnimation(OpacityProperty, null);
            pageElement.Opacity = 1;
            pageElement.RenderTransform = Transform.Identity;
            return;
        }

        var transform = new TranslateTransform(0, 12);
        pageElement.RenderTransform = transform;
        pageElement.Opacity = 0;

        var duration = TimeSpan.FromMilliseconds(180);
        var easing = new CubicEase { EasingMode = EasingMode.EaseOut };

        var opacityAnimation = new DoubleAnimation(0, 1, duration)
        {
            EasingFunction = easing
        };
        var slideAnimation = new DoubleAnimation(12, 0, duration)
        {
            EasingFunction = easing
        };

        pageElement.BeginAnimation(OpacityProperty, opacityAnimation);
        transform.BeginAnimation(TranslateTransform.YProperty, slideAnimation);
    }

    private void OnWindowsNotificationRequested(object? sender, AlertItem alert)
    {
        try
        {
            var icon = alert.Level == AlertLevel.Critical
                ? Forms.ToolTipIcon.Error
                : Forms.ToolTipIcon.Warning;
            var title = $"MonDashboard — {alert.LevelLabel} ({alert.Source})";
            _notifyIcon.ShowBalloonTip(5000, title, alert.Message, icon);
        }
        catch
        {
            // Ignore les erreurs si l'icône System Tray est déjà libérée
        }
    }

    private Forms.NotifyIcon CreateTrayIcon()
    {
        var contextMenu = new Forms.ContextMenuStrip();

        var openItem = new Forms.ToolStripMenuItem("Ouvrir le Dashboard");
        openItem.Click += (_, _) => Dispatcher.Invoke(RestoreFromTray);

        var exitItem = new Forms.ToolStripMenuItem("Quitter complètement");
        exitItem.Click += (_, _) => Dispatcher.Invoke(ExitApplication);

        contextMenu.Items.Add(openItem);
        contextMenu.Items.Add(new Forms.ToolStripSeparator());
        contextMenu.Items.Add(exitItem);

        var trayIcon = new Forms.NotifyIcon
        {
            Icon = SystemIcons.Application,
            Text = "MonDashboard — Actif en arrière-plan",
            ContextMenuStrip = contextMenu,
            Visible = true
        };

        trayIcon.DoubleClick += (_, _) => Dispatcher.Invoke(RestoreFromTray);

        return trayIcon;
    }

    private void RestoreFromTray()
    {
        Show();
        if (WindowState == WindowState.Minimized)
        {
            WindowState = WindowState.Normal;
        }

        Activate();
        Focus();

        if (!_hasNavigatedInitially)
        {
            _hasNavigatedInitially = true;
            RootNavigation.Navigate(ResolveStartupPageType());
        }

        _viewModel.LogTrayRestored();
    }

    /// <summary>
    /// Autorise une fermeture complète immédiate (ex. installation de mise à jour Inno Setup).
    /// </summary>
    public void PrepareForShutdown()
    {
        _isExplicitExit = true;
        _alertService.WindowsNotificationRequested -= OnWindowsNotificationRequested;
        try
        {
            _notifyIcon.Visible = false;
            _notifyIcon.Dispose();
        }
        catch
        {
            // Ignore si l'icône est déjà libérée
        }
    }

    private void ExitApplication()
    {
        PrepareForShutdown();
        Application.Current.Shutdown();
    }

    protected override void OnClosing(CancelEventArgs e)
    {
        if (!_isExplicitExit && _settingsService.CurrentSettings.MinimizeToTrayOnClose)
        {
            e.Cancel = true;
            Hide();
            _viewModel.LogTrayMinimized();

            if (!_hasShownTrayHint && _settingsService.CurrentSettings.EnableWindowsNotifications)
            {
                _hasShownTrayHint = true;
                _notifyIcon.ShowBalloonTip(
                    2500,
                    "MonDashboard",
                    "L'application reste active près de l'horloge Windows. Double-cliquez sur l'icône pour la rouvrir.",
                    Forms.ToolTipIcon.Info);
            }

            return;
        }

        _alertService.WindowsNotificationRequested -= OnWindowsNotificationRequested;
        _notifyIcon.Visible = false;
        _notifyIcon.Dispose();
        base.OnClosing(e);
    }
}
