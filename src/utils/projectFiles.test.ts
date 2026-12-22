import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const EXPECTED_FILES = [
  'MonDashboard/MonDashboard.csproj',
  'MonDashboard/app.manifest',
  'MonDashboard/App.xaml',
  'MonDashboard/App.xaml.cs',
  'MonDashboard/MainWindow.xaml',
  'MonDashboard/MainWindow.xaml.cs',
  'MonDashboard/Models/AlertItem.cs',
  'MonDashboard/Models/AppSettings.cs',
  'MonDashboard/Models/HardwareMetrics.cs',
  'MonDashboard/Models/DiskInfo.cs',
  'MonDashboard/Models/NetworkMetrics.cs',
  'MonDashboard/Models/AppItem.cs',
  'MonDashboard/Models/CustomAppItem.cs',
  'MonDashboard/Models/LauncherInfo.cs',
  'MonDashboard/Models/GameItem.cs',
  'MonDashboard/Models/MonitorItem.cs',
  'MonDashboard/Models/RoutineModels.cs',
  'MonDashboard/Models/UpdateInfo.cs',
  'MonDashboard/Services/SettingsService.cs',
  'MonDashboard/Services/StartupService.cs',
  'MonDashboard/Services/AlertService.cs',
  'MonDashboard/Services/HardwareService.cs',
  'MonDashboard/Services/NetworkService.cs',
  'MonDashboard/Services/AppsAndGamesService.cs',
  'MonDashboard/Services/UptimeService.cs',
  'MonDashboard/Services/RoutineService.cs',
  'MonDashboard/Services/UpdateService.cs',
  'MonDashboard/Services/ThemeService.cs',
  'MonDashboard/ViewModels/MainViewModel.cs',
  'MonDashboard/ViewModels/OverviewViewModel.cs',
  'MonDashboard/ViewModels/AppsViewModel.cs',
  'MonDashboard/ViewModels/MediaServerViewModel.cs',
  'MonDashboard/ViewModels/RoutinesViewModel.cs',
  'MonDashboard/ViewModels/SettingsViewModel.cs',
  'MonDashboard/Themes/Windows11Style.xaml',
  'MonDashboard/Themes/FuturisticStyle.xaml',
  'MonDashboard/Views/OverviewPage.xaml',
  'MonDashboard/Views/OverviewPage.xaml.cs',
  'MonDashboard/Views/AppsPage.xaml',
  'MonDashboard/Views/AppsPage.xaml.cs',
  'MonDashboard/Views/MediaServerPage.xaml',
  'MonDashboard/Views/MediaServerPage.xaml.cs',
  'MonDashboard/Views/RoutinesPage.xaml',
  'MonDashboard/Views/RoutinesPage.xaml.cs',
  'MonDashboard/Views/SettingsPage.xaml',
  'MonDashboard/Views/SettingsPage.xaml.cs',
];

test('all 46 MonDashboard Étapes 1–12 files exist and are non-empty', () => {
  for (const relativePath of EXPECTED_FILES) {
    const absolutePath = path.resolve(process.cwd(), relativePath);
    assert.ok(fs.existsSync(absolutePath), `Missing required file: ${relativePath}`);
    const content = fs.readFileSync(absolutePath, 'utf-8');
    assert.ok(content.trim().length > 40, `File unexpectedly short: ${relativePath}`);
  }
});

test('MonDashboard.csproj includes v1.3.0 metadata, PerMonitorV2 HighDpiMode, removes SSH.NET, and keeps all required NuGet packages', () => {
  const csproj = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/MonDashboard.csproj'), 'utf-8');
  assert.ok(csproj.includes('<TargetFramework>net8.0-windows</TargetFramework>'));
  assert.ok(csproj.includes('<UseWPF>true</UseWPF>'));
  assert.ok(csproj.includes('<ApplicationHighDpiMode>PerMonitorV2</ApplicationHighDpiMode>'));
  assert.ok(csproj.includes('<ApplicationManifest>app.manifest</ApplicationManifest>'));
  assert.ok(csproj.includes('<Product>MonDashboard</Product>'));
  assert.ok(csproj.includes('<Version>1.3.0</Version>'));
  assert.ok(csproj.includes('Include="WPF-UI"'));
  assert.ok(csproj.includes('Include="CommunityToolkit.Mvvm"'));
  assert.ok(csproj.includes('Include="Microsoft.Extensions.DependencyInjection"'));
  assert.ok(csproj.includes('Include="LibreHardwareMonitorLib"'));
  assert.ok(csproj.includes('Include="LiveChartsCore.SkiaSharpView.WPF"'));
  assert.ok(!csproj.includes('SSH.NET'), 'SSH.NET must be removed in Étape 12');
  assert.ok(csproj.includes('Include="AudioSwitcher.AudioApi.CoreAudio"'));
  assert.ok(csproj.includes('Include="System.Security.Cryptography.ProtectedData"'));
});

test('App.xaml.cs registers all Singletons including IUptimeService, handles --minimized, and logs unhandled crashes to crash.log', () => {
  const appCs = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/App.xaml.cs'), 'utf-8');
  assert.ok(appCs.includes('AddSingleton<ISettingsService, SettingsService>()'));
  assert.ok(appCs.includes('AddSingleton<IStartupService, StartupService>()'));
  assert.ok(appCs.includes('AddSingleton<IAlertService, AlertService>()'));
  assert.ok(appCs.includes('AddSingleton<ISnackbarService, SnackbarService>()'));
  assert.ok(appCs.includes('AddSingleton<IHardwareService, HardwareService>()'));
  assert.ok(appCs.includes('AddSingleton<INetworkService, NetworkService>()'));
  assert.ok(appCs.includes('AddSingleton<IAppsAndGamesService, AppsAndGamesService>()'));
  assert.ok(appCs.includes('AddSingleton<IUptimeService, UptimeService>()'));
  assert.ok(!appCs.includes('IMediaServerService'));
  assert.ok(appCs.includes('AddSingleton<IRoutineService, RoutineService>()'));
  assert.ok(appCs.includes('--minimized'));
  assert.ok(appCs.includes('DispatcherUnhandledException'));
  assert.ok(appCs.includes('AppDomain.CurrentDomain.UnhandledException'));
  assert.ok(appCs.includes('TaskScheduler.UnobservedTaskException'));
  assert.ok(appCs.includes('crash.log'));
});

test('SettingsService uses DPAPI CurrentUser and StartupService uses schtasks /SC ONLOGON /RL HIGHEST /F', () => {
  const settingsCs = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/Services/SettingsService.cs'), 'utf-8');
  assert.ok(settingsCs.includes('ProtectedData.Protect'));
  assert.ok(settingsCs.includes('ProtectedData.Unprotect'));
  assert.ok(settingsCs.includes('DataProtectionScope.CurrentUser'));

  const startupCs = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/Services/StartupService.cs'), 'utf-8');
  assert.ok(startupCs.includes('schtasks.exe'));
  assert.ok(startupCs.includes('/SC ONLOGON /RL HIGHEST /F'));
  assert.ok(startupCs.includes('--minimized'));
});

test('Étape 7 fixes: app.manifest DPI removed, RoutineService uses device.Volume, Winget parser hardened, Games Tous (X), clean Overview', () => {
  const manifest = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/app.manifest'), 'utf-8');
  assert.ok(manifest.includes('level="requireAdministrator"'));
  assert.ok(!manifest.includes('dpiAwareness'));
  assert.ok(!manifest.includes('dpiAware'));

  const routineCs = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/Services/RoutineService.cs'), 'utf-8');
  assert.ok(routineCs.includes('device.Volume = clamped;'));
  assert.ok(!routineCs.includes('SetVolumeAsync'));

  const appsServiceCs = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/Services/AppsAndGamesService.cs'), 'utf-8');
  assert.ok(appsServiceCs.includes('package(s)'));
  assert.ok(appsServiceCs.includes('--include-unknown'));
  assert.ok(appsServiceCs.includes('id.Any(char.IsWhiteSpace)'));

  const appsPageXaml = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/Views/AppsPage.xaml'), 'utf-8');
  assert.ok(appsPageXaml.includes('AllGamesFilterLabel'));

  const overviewXaml = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/Views/OverviewPage.xaml'), 'utf-8');
  assert.ok(!overviewXaml.includes('Tester une alerte'));
});

test('Étape 8 improvements: auto-scan GitHub/portable apps, single + button, and dynamic Kbps/Mbps formatting', () => {
  const appsPageXaml = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/Views/AppsPage.xaml'), 'utf-8');
  assert.ok(appsPageXaml.includes('Content="Ajouter une appli"'));
  assert.ok(!appsPageXaml.includes('Content="+ Ajouter une appli"'));
  assert.ok(appsPageXaml.includes('Scanner les applis locales'));

  const appsServiceCs = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/Services/AppsAndGamesService.cs'), 'utf-8');
  assert.ok(appsServiceCs.includes('ScanIndependentAndGitHubAppsAsync'));
  assert.ok(appsServiceCs.includes('github\\.com/([^/\\s]+)/([^/\\s#?]+)'));
  assert.ok(appsServiceCs.includes('DismissedKeys'));
  assert.ok(appsServiceCs.includes('PortableScanFolders'));

  const networkServiceCs = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/Services/NetworkService.cs'), 'utf-8');
  assert.ok(networkServiceCs.includes('public static string FormatSpeed(double mbps)'));
  assert.ok(networkServiceCs.includes('"0 Kbps"'));
  assert.ok(networkServiceCs.includes('Math.Round(downMbps, 4)'));

  const overviewVmCs = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/ViewModels/OverviewViewModel.cs'), 'utf-8');
  assert.ok(overviewVmCs.includes('Labeler = value => NetworkService.FormatSpeed(value)'));
  assert.ok(overviewVmCs.includes('YToolTipLabelFormatter = point => NetworkService.FormatSpeed(point.Coordinate.PrimaryValue)'));
  assert.ok(overviewVmCs.includes('DownloadText = NetworkService.FormatSpeed(metrics.DownloadMbps);'));
  assert.ok(overviewVmCs.includes('UploadText = NetworkService.FormatSpeed(metrics.UploadMbps);'));
});

test('Étape 9 auto-update: UpdateInfo, UpdateService (GitHub Releases + Inno Setup), startup check, and Settings card', () => {
  const updateInfoCs = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/Models/UpdateInfo.cs'), 'utf-8');
  for (const prop of [
    'CurrentVersion',
    'LatestVersion',
    'ReleaseNotes',
    'DownloadUrl',
    'AssetFileName',
    'ReleasePageUrl',
    'IsUpdateAvailable',
  ]) {
    assert.ok(updateInfoCs.includes(prop), `UpdateInfo.cs missing ${prop}`);
  }

  const updateServiceCs = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/Services/UpdateService.cs'), 'utf-8');
  assert.ok(updateServiceCs.includes('private const string GitHubRepo = "zdryxx/dashboard";'));
  assert.ok(updateServiceCs.includes('Assembly.GetExecutingAssembly().GetName().Version'));
  assert.ok(updateServiceCs.includes('https://api.github.com/repos/{GitHubRepo}/releases/latest'));
  assert.ok(updateServiceCs.includes('User-Agent'));
  assert.ok(updateServiceCs.includes('Version.TryParse'));
  assert.ok(updateServiceCs.includes('DownloadAndInstallUpdateAsync'));
  assert.ok(updateServiceCs.includes('/SILENT /CLOSEAPPLICATIONS /RESTARTAPPLICATIONS'));
  assert.ok(updateServiceCs.includes('Application.Current.Shutdown()'));

  const appSettingsCs = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/Models/AppSettings.cs'), 'utf-8');
  assert.ok(appSettingsCs.includes('public bool CheckUpdatesOnStartup { get; set; } = true;'));

  const appCs = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/App.xaml.cs'), 'utf-8');
  assert.ok(appCs.includes('AddSingleton<IUpdateService, UpdateService>()'));
  assert.ok(appCs.includes('CheckUpdatesOnStartup'));
  assert.ok(appCs.includes('TimeSpan.FromSeconds(5)'));

  const settingsXaml = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/Views/SettingsPage.xaml'), 'utf-8');
  assert.ok(settingsXaml.includes('Mises à jour de MonDashboard'));
  assert.ok(settingsXaml.includes('Vérifier automatiquement les mises à jour au démarrage'));
  assert.ok(settingsXaml.includes('Vérifier les mises à jour'));
  assert.ok(settingsXaml.includes('Télécharger et installer'));
  assert.ok(settingsXaml.includes('Voir sur GitHub'));
  assert.ok(settingsXaml.includes('UpdateDownloadProgress'));
});

test('Étape 10 personalization: AppearanceSettings, ThemeService, dynamic title & startup page, Overview cards & compact mode, and live Settings UI', () => {
  const appSettingsCs = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/Models/AppSettings.cs'), 'utf-8');
  for (const token of [
    'public sealed class AppearanceSettings',
    'CustomAppTitle',
    'ThemeMode',
    'BackdropType',
    'UseSystemAccentColor',
    'AccentColorHex',
    'StartupPage',
    'CompactMode',
    'ShowCpuCard',
    'ShowRamCard',
    'ShowGpuCard',
    'ShowNetworkCard',
    'ShowLatencyCard',
    'ShowStorageCard',
  ]) {
    assert.ok(appSettingsCs.includes(token), `AppSettings.cs missing ${token}`);
  }

  const themeServiceCs = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/Services/ThemeService.cs'), 'utf-8');
  assert.ok(themeServiceCs.includes('ApplicationThemeManager.Apply'));
  assert.ok(themeServiceCs.includes('ApplicationAccentColorManager.Apply'));
  assert.ok(themeServiceCs.includes('AppsUseLightTheme'));
  assert.ok(themeServiceCs.includes('WindowBackdropType.Mica'));
  assert.ok(themeServiceCs.includes('WindowBackdropType.Acrylic'));
  assert.ok(themeServiceCs.includes('WindowBackdropType.None'));

  const appCs = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/App.xaml.cs'), 'utf-8');
  assert.ok(appCs.includes('AddSingleton<IThemeService, ThemeService>()'));
  assert.ok(appCs.includes('ApplyAppearance'));

  const mainWindowCs = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/MainWindow.xaml.cs'), 'utf-8');
  assert.ok(mainWindowCs.includes('ResolveStartupPageType'));

  const overviewXaml = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/Views/OverviewPage.xaml'), 'utf-8');
  for (const prop of [
    'ShowCpuCard',
    'ShowRamCard',
    'ShowGpuCard',
    'ShowNetworkCard',
    'ShowLatencyCard',
    'ShowStorageCard',
    'CardPadding',
  ]) {
    assert.ok(overviewXaml.includes(prop), `OverviewPage.xaml missing ${prop}`);
  }

  const settingsVmCs = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/ViewModels/SettingsViewModel.cs'), 'utf-8');
  assert.ok(settingsVmCs.includes('IThemeService'));
  assert.ok(settingsVmCs.includes('SelectAccentColor'));
  assert.ok(settingsVmCs.includes('#0078D4'));
  assert.ok(settingsVmCs.includes('#10B981'));
  assert.ok(settingsVmCs.includes('#EAB308'));

  const settingsXaml = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/Views/SettingsPage.xaml'), 'utf-8');
  assert.ok(settingsXaml.includes('Personnalisation &amp; Apparence'));
  assert.ok(settingsXaml.includes('CustomAppTitle'));
  assert.ok(settingsXaml.includes('Utiliser la couleur Windows'));
  assert.ok(settingsXaml.includes('SelectAccentColorCommand'));
  assert.ok(settingsXaml.includes('CompactMode'));
  assert.ok(settingsXaml.indexOf('Personnalisation &amp; Apparence') < settingsXaml.indexOf('Général &amp; Démarrage'));
});

test('Étape 11 Futuristic Glass HUD: dynamic dictionaries (no BlurEffect), CS0104 aliases, circular gauges, smooth charts, transitions, and 2-card selector', () => {
  const appSettingsCs = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/Models/AppSettings.cs'), 'utf-8');
  assert.ok(appSettingsCs.includes('public string VisualStyle { get; set; } = "Windows11";'));
  assert.ok(appSettingsCs.includes('public bool EnableSmoothAnimations { get; set; } = true;'));

  const appCs = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/App.xaml.cs'), 'utf-8');
  assert.ok(appCs.includes('using IThemeService = MonDashboard.Services.IThemeService;'));
  assert.ok(appCs.includes('using ThemeService = MonDashboard.Services.ThemeService;'));

  const settingsVmCs = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/ViewModels/SettingsViewModel.cs'), 'utf-8');
  assert.ok(settingsVmCs.includes('using IThemeService = MonDashboard.Services.IThemeService;'));
  assert.ok(settingsVmCs.includes('using ThemeService = MonDashboard.Services.ThemeService;'));
  assert.ok(settingsVmCs.includes('SelectVisualStyle'));
  assert.ok(settingsVmCs.includes('EnableSmoothAnimations'));

  const mainWindowCs = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/MainWindow.xaml.cs'), 'utf-8');
  assert.ok(mainWindowCs.includes('using IThemeService = MonDashboard.Services.IThemeService;'));
  assert.ok(mainWindowCs.includes('CubicEase'));
  assert.ok(mainWindowCs.includes('TimeSpan.FromMilliseconds(180)'));

  const mainWindowXaml = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/MainWindow.xaml'), 'utf-8');
  assert.ok(mainWindowXaml.includes('AmbientBackgroundBrush'));

  const win11Dict = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/Themes/Windows11Style.xaml'), 'utf-8');
  const hudDict = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/Themes/FuturisticStyle.xaml'), 'utf-8');
  for (const key of [
    'DashboardCardStyle',
    'DashboardCardCornerRadius',
    'DashboardPagePadding',
    'AccentGlowBrush',
    'AmbientBackgroundBrush',
    'GlassSurfaceBrush',
    'GlassBorderBrush',
    'MetricNumberFontFamily',
  ]) {
    assert.ok(win11Dict.includes(`x:Key="${key}"`), `Windows11Style.xaml missing ${key}`);
    assert.ok(hudDict.includes(`x:Key="${key}"`), `FuturisticStyle.xaml missing ${key}`);
  }
  assert.ok(!hudDict.includes('<BlurEffect'), 'FuturisticStyle.xaml must not use BlurEffect on cards');
  assert.ok(!hudDict.includes('Property="Effect"'), 'FuturisticStyle.xaml must not attach bitmap Effect on cards');

  const themeServiceCs = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/Services/ThemeService.cs'), 'utf-8');
  assert.ok(themeServiceCs.includes('Themes/Windows11Style.xaml'));
  assert.ok(themeServiceCs.includes('Themes/FuturisticStyle.xaml'));
  assert.ok(themeServiceCs.includes('AccentGlowBrush'));
  assert.ok(themeServiceCs.includes('AmbientBackgroundBrush'));

  const overviewVmCs = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/ViewModels/OverviewViewModel.cs'), 'utf-8');
  assert.ok(overviewVmCs.includes('CpuGaugeGeometry'));
  assert.ok(overviewVmCs.includes('LineSmoothness = 0.65;'));
  assert.ok(overviewVmCs.includes('LinearGradientPaint'));

  const overviewXaml = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/Views/OverviewPage.xaml'), 'utf-8');
  assert.ok(overviewXaml.includes('DashboardCardStyle'));
  assert.ok(overviewXaml.includes('CpuGaugeGeometry'));
  assert.ok(overviewXaml.includes('MetricNumberFontFamily'));

  const settingsXaml = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/Views/SettingsPage.xaml'), 'utf-8');
  assert.ok(settingsXaml.includes('Windows 11 (Natif)'));
  assert.ok(settingsXaml.includes('Futuriste (Glass HUD)'));
  assert.ok(settingsXaml.includes('Animations et transitions fluides'));
  assert.ok(settingsXaml.includes('SelectVisualStyleCommand'));
});

test('Étape 12 Supervision (Uptime Kuma + /api/health): MonitorItem, UptimeService, Supervision page, and cleaned Settings', () => {
  const monitorCs = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/Models/MonitorItem.cs'), 'utf-8');
  for (const token of [
    'enum CheckStatus',
    'Pending',
    'Degraded',
    'HealthSummary',
    'HealthDetails',
    'History',
    'OptionalMacAddress',
    'NotifyOnDown',
  ]) {
    assert.ok(monitorCs.includes(token), `MonitorItem.cs missing ${token}`);
  }

  const uptimeCs = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/Services/UptimeService.cs'), 'utf-8');
  for (const token of [
    'interface IUptimeService',
    'monitors.json',
    'ParseHealthApiPayload',
    'SendWakeOnLanAsync',
    'ResolveBrowserUrl',
    'TcpClient',
    'SendPingAsync',
  ]) {
    assert.ok(uptimeCs.includes(token), `UptimeService.cs missing ${token}`);
  }

  const mainWindowXaml = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/MainWindow.xaml'), 'utf-8');
  assert.ok(mainWindowXaml.includes('Content="Supervision"'));
  assert.ok(mainWindowXaml.includes('Icon="{ui:SymbolIcon Pulse24}"'));
  assert.ok(!mainWindowXaml.includes('Content="Serveur Média"'));

  const mediaPageXaml = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/Views/MediaServerPage.xaml'), 'utf-8');
  assert.ok(mediaPageXaml.includes('DashboardCardStyle'));
  assert.ok(mediaPageXaml.includes('UniformGrid Columns="30"'));
  assert.ok(mediaPageXaml.includes('Ajouter une cible'));
  assert.ok(mediaPageXaml.includes('Tester maintenant'));
  assert.ok(mediaPageXaml.includes('Adresse MAC'));

  const settingsXaml = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/Views/SettingsPage.xaml'), 'utf-8');
  assert.ok(settingsXaml.includes('Supervision (Uptime)'));
  assert.ok(settingsXaml.includes('UptimeCheckIntervalSeconds'));
  assert.ok(settingsXaml.includes('NotifyOnMonitorDown'));
  assert.ok(!settingsXaml.includes('Serveur Média (PC 2)'));
  assert.ok(!settingsXaml.includes('SshPassword'));
  assert.ok(!settingsXaml.includes('TestConnectionCommand'));

  const settingsVmCs = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/ViewModels/SettingsViewModel.cs'), 'utf-8');
  assert.ok(settingsVmCs.includes('using IThemeService = MonDashboard.Services.IThemeService;'));
  assert.ok(settingsVmCs.includes('using ThemeService = MonDashboard.Services.ThemeService;'));
  assert.ok(!settingsVmCs.includes('IMediaServerService'));
});

test('Étape 13 Supervision mini-card on Overview, ShowSupervisionCard setting, and cleaned csproj description', () => {
  const csproj = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/MonDashboard.csproj'), 'utf-8');
  assert.ok(
    csproj.includes(
      '<Description>Dashboard système, logiciels, jeux et supervision réseau pour Windows 11</Description>'
    )
  );
  assert.ok(csproj.includes('<Version>1.3.0</Version>'), 'Version must remain untouched for GitHub Actions');

  const appSettingsCs = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/Models/AppSettings.cs'), 'utf-8');
  assert.ok(appSettingsCs.includes('public bool ShowSupervisionCard { get; set; } = true;'));
  assert.ok(appSettingsCs.includes('ShowSupervisionCard = ShowSupervisionCard'));

  const overviewVmCs = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/ViewModels/OverviewViewModel.cs'), 'utf-8');
  for (const token of [
    'IUptimeService',
    '_showSupervisionCard = true',
    'SupervisionSummaryText',
    'SupervisionStatusDotHex',
    'SupervisionLatencyText',
    'Aucune cible configurée',
    'OpenSupervision',
    'NavigateToSupervision',
  ]) {
    assert.ok(overviewVmCs.includes(token), `OverviewViewModel.cs missing ${token}`);
  }

  const overviewXaml = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/Views/OverviewPage.xaml'), 'utf-8');
  for (const token of [
    'ShowSupervisionCard',
    'OpenSupervisionCommand',
    'SupervisionSummaryText',
    'SupervisionStatusDotHex',
    'SupervisionLatencyText',
    'DashboardCardStyle',
  ]) {
    assert.ok(overviewXaml.includes(token), `OverviewPage.xaml missing ${token}`);
  }

  const mainWindowCs = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/MainWindow.xaml.cs'), 'utf-8');
  assert.ok(mainWindowCs.includes('public void NavigateToSupervision()'));
  assert.ok(!mainWindowCs.includes('Serveur Média'));

  const settingsXaml = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/Views/SettingsPage.xaml'), 'utf-8');
  assert.ok(settingsXaml.includes('Carte Supervision'));
  assert.ok(settingsXaml.includes('ShowSupervisionCard'));

  const settingsVmCs = fs.readFileSync(path.resolve(process.cwd(), 'MonDashboard/ViewModels/SettingsViewModel.cs'), 'utf-8');
  assert.ok(settingsVmCs.includes('_showSupervisionCard = true'));
  assert.ok(settingsVmCs.includes('OnShowSupervisionCardChanged'));
  assert.ok(settingsVmCs.includes('using IThemeService = MonDashboard.Services.IThemeService;'));
  assert.ok(settingsVmCs.includes('using ThemeService = MonDashboard.Services.ThemeService;'));
});
