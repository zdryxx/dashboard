import { FormEvent, useEffect, useState } from 'react';
import {
  Activity,
  ArrowDownToLine,
  BellPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  FolderOpen,
  LayoutGrid,
  Loader2,
  Palette,
  Plug,
  RefreshCw,
  RotateCcw,
  Save,
  Server,
  Settings,
  ShieldCheck,
  Sparkles,
  Wrench,
} from 'lucide-react';
import {
  ACCENT_COLOR_PALETTE,
  AlertLevel,
  AppearanceSettings,
  BackdropType,
  DEFAULT_SETTINGS,
  DashboardSettings,
  StartupPageKey,
  ThemeMode,
  VisualStyle,
  buildSchtasksCommand,
  formatDpapiPreview,
  normalizeAppearanceSettings,
  simulateMediaConnectionTest,
  validateSettings,
} from '../utils/alertStore';
import {
  CURRENT_APP_VERSION,
  GITHUB_UPDATE_REPO,
  INNO_SETUP_ARGUMENTS,
  UpdateInfo,
  createSimulatedReleaseUpdate,
} from '../utils/updateEngine';

interface SettingsPageViewProps {
  settings: DashboardSettings;
  liveAppearance: AppearanceSettings;
  onSaveSettings: (next: DashboardSettings) => void;
  onLiveAppearanceChange: (next: AppearanceSettings) => void;
  onGenerateTestAlert: () => void;
  onAddAlert: (level: AlertLevel, message: string, source: string) => void;
}

interface SnackbarNotice {
  kind: 'success' | 'warning' | 'error';
  title: string;
  message: string;
}

export function SettingsPageView({
  settings,
  liveAppearance,
  onSaveSettings,
  onLiveAppearanceChange,
  onGenerateTestAlert,
  onAddAlert,
}: SettingsPageViewProps) {
  const [draft, setDraft] = useState<DashboardSettings>(() => ({
    ...settings,
    appearance: liveAppearance,
  }));
  const [openSections, setOpenSections] = useState({
    appearance: true,
    general: true,
    monitoring: true,
    media: true,
    maintenance: true,
    updates: true,
  });
  const [installedVersion, setInstalledVersion] = useState<string>(CURRENT_APP_VERSION);
  const [updateCheckState, setUpdateCheckState] = useState<
    'idle' | 'checking' | 'available' | 'upToDate' | 'downloading'
  >('idle');
  const [availableUpdate, setAvailableUpdate] = useState<UpdateInfo | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<number>(0);
  const [updateStatusMessage, setUpdateStatusMessage] = useState<string>(
    'Cliquez sur « Vérifier les mises à jour » pour rechercher une nouvelle version sur GitHub Releases.'
  );
  const [connectionTest, setConnectionTest] = useState<{
    status: 'idle' | 'testing' | 'ok' | 'warn';
    text: string;
  }>({
    status: 'idle',
    text: "Cliquez sur « Tester la connexion » pour vérifier le ping et l'accès OpenSSH du PC 2.",
  });
  const [showConfigPreview, setShowConfigPreview] = useState(false);
  const [snackbar, setSnackbar] = useState<SnackbarNotice | null>(null);
  const [validationText, setValidationText] = useState(
    'Configuration chargée depuis %AppData%\\MonDashboard\\settings.json (secrets chiffrés DPAPI).'
  );

  useEffect(() => {
    setDraft((prev) => ({
      ...settings,
      appearance: prev.appearance,
    }));
  }, [settings]);

  useEffect(() => {
    if (!snackbar) return;
    const timer = window.setTimeout(() => setSnackbar(null), 4200);
    return () => window.clearTimeout(timer);
  }, [snackbar]);

  const toggleSection = (key: keyof typeof openSections) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const updateAppearance = (patch: Partial<AppearanceSettings>) => {
    const merged: AppearanceSettings = {
      ...draft.appearance,
      ...patch,
    };
    setDraft((prev) => ({
      ...prev,
      appearance: merged,
    }));
    onLiveAppearanceChange(normalizeAppearanceSettings(merged));
  };

  const handleTestConnection = () => {
    setConnectionTest({
      status: 'testing',
      text: `Test Ping + OpenSSH vers ${draft.mediaServerIp.trim() || 'PC 2'} en cours...`,
    });

    window.setTimeout(() => {
      const result = simulateMediaConnectionTest(draft);
      const ok = result.pingSuccess && result.sshSuccess;
      setConnectionTest({
        status: ok ? 'ok' : 'warn',
        text: result.summary,
      });
      onAddAlert(ok ? 'Info' : 'Warning', result.summary, 'Serveur Média');
      setSnackbar({
        kind: ok ? 'success' : 'warning',
        title: ok ? 'Connexion PC 2 validée' : 'Test de connexion incomplet',
        message: result.summary,
      });
    }, 320);
  };

  const handleOpenConfigFolder = () => {
    setShowConfigPreview((prev) => !prev);
    onAddAlert(
      'Info',
      'Dossier de configuration ouvert : %AppData%\\MonDashboard (settings.json + DPAPI).',
      'Paramètres'
    );
  };

  const handleResetDefaults = () => {
    setDraft(DEFAULT_SETTINGS);
    onLiveAppearanceChange(DEFAULT_SETTINGS.appearance);
    onSaveSettings(DEFAULT_SETTINGS);
    setValidationText('Toutes les valeurs par défaut ont été restaurées et sauvegardées.');
    onAddAlert('Info', 'Paramètres réinitialisés aux valeurs par défaut.', 'Paramètres');
    setSnackbar({
      kind: 'success',
      title: 'Paramètres réinitialisés',
      message: 'Les valeurs par défaut ont été appliquées à tous les services.',
    });
  };

  const handleCheckForUpdates = () => {
    if (updateCheckState === 'checking' || updateCheckState === 'downloading') return;
    setUpdateCheckState('checking');
    setUpdateStatusMessage(`Interrogation de api.github.com/repos/${GITHUB_UPDATE_REPO}/releases/latest...`);

    window.setTimeout(() => {
      const result = createSimulatedReleaseUpdate(installedVersion);
      setAvailableUpdate(result);
      if (result.isUpdateAvailable) {
        setUpdateCheckState('available');
        setUpdateStatusMessage(
          `Installeur prêt (${result.assetFileName}). Cliquez sur « Télécharger et installer » pour lancer Inno Setup.`
        );
        onAddAlert(
          'Info',
          `Mise à jour v${result.latestVersion} disponible — rendez-vous dans Paramètres pour l'installer.`,
          'Mises à jour'
        );
      } else {
        setUpdateCheckState('upToDate');
        setUpdateStatusMessage(`Votre application est à jour (v${result.currentVersion}).`);
      }
    }, 450);
  };

  const handleDownloadAndInstallUpdate = () => {
    if (!availableUpdate || !availableUpdate.isUpdateAvailable || updateCheckState === 'downloading') {
      return;
    }

    setUpdateCheckState('downloading');
    setDownloadProgress(10);
    setUpdateStatusMessage(`Téléchargement de ${availableUpdate.assetFileName} dans %TEMP%...`);

    const steps = [28, 52, 76, 94, 100];
    steps.forEach((pct, index) => {
      window.setTimeout(() => {
        setDownloadProgress(pct);
        if (pct === 100) {
          const nextVer = availableUpdate.latestVersion;
          setInstalledVersion(nextVer);
          setAvailableUpdate({
            ...availableUpdate,
            currentVersion: nextVer,
            isUpdateAvailable: false,
          });
          setUpdateCheckState('upToDate');
          setUpdateStatusMessage(
            `Votre application est à jour (v${nextVer}) — installeur Inno Setup exécuté (${INNO_SETUP_ARGUMENTS}).`
          );
          onAddAlert(
            'Info',
            `Installeur ${availableUpdate.assetFileName} lancé (${INNO_SETUP_ARGUMENTS}) puis arrêt propre de MonDashboard.`,
            'Mises à jour'
          );
          setSnackbar({
            kind: 'success',
            title: `Mise à jour v${nextVer} installée`,
            message: `Téléchargement terminé et installeur silencieux Inno Setup déclenché.`,
          });
        }
      }, (index + 1) * 160);
    });
  };

  const handleOpenGitHubRelease = () => {
    const url = availableUpdate?.releasePageUrl || `https://github.com/${GITHUB_UPDATE_REPO}/releases`;
    onAddAlert('Info', `Ouverture de la release GitHub : ${url}`, 'Mises à jour');
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const validation = validateSettings(draft);
    if (!validation.valid) {
      const err = validation.error ?? 'Paramètres invalides.';
      setValidationText(`Erreur : ${err}`);
      onAddAlert('Warning', `Enregistrement refusé : ${err}`, 'Paramètres');
      setSnackbar({
        kind: 'error',
        title: 'Paramètres invalides',
        message: err,
      });
      return;
    }

    const cleaned: DashboardSettings = {
      ...draft,
      appearance: normalizeAppearanceSettings(draft.appearance),
      pingTargetHost: draft.pingTargetHost.trim(),
      mediaServerIp: draft.mediaServerIp.trim(),
      mediaServerMac: draft.mediaServerMac.trim().toUpperCase(),
      mediaAppUrl: draft.mediaAppUrl.trim(),
      mediaApiKey: draft.mediaApiKey.trim(),
      sshUsername: draft.sshUsername.trim(),
      videoServiceName: draft.videoServiceName.trim(),
      moviesFolderPath: draft.moviesFolderPath.trim(),
    };

    setDraft(cleaned);
    onLiveAppearanceChange(cleaned.appearance);
    onSaveSettings(cleaned);

    const hhmmss = new Date().toTimeString().slice(0, 8);
    const startupNote = cleaned.startWithWindows
      ? `Tâche planifiée Admin activée (${cleaned.startMinimizedToTray ? '--minimized' : 'fenêtre visible'}).`
      : 'Démarrage automatique Windows désactivé.';

    const pc2Summary = cleaned.enableMediaServer
      ? `PC 2 : ${cleaned.mediaServerIp}`
      : 'PC 2 : désactivé';

    setValidationText(`Paramètres enregistrés à ${hhmmss} (DPAPI). ${startupNote}`);
    onAddAlert(
      'Info',
      `Paramètres enregistrés (Ping : ${cleaned.pingTargetHost}, Disque > ${cleaned.diskWarningThresholdPercent} %, CPU/GPU > ${cleaned.cpuGpuTempWarningCelsius} °C, ${pc2Summary}).`,
      'Paramètres'
    );
    setSnackbar({
      kind: 'success',
      title: 'Paramètres enregistrés',
      message: `Sauvegardés dans settings.json et appliqués immédiatement. ${startupNote}`,
    });
  };

  const dpapiJsonPreview = JSON.stringify(
    {
      Appearance: {
        VisualStyle: draft.appearance.visualStyle,
        EnableSmoothAnimations: draft.appearance.enableSmoothAnimations,
        CustomAppTitle: draft.appearance.customAppTitle,
        ThemeMode: draft.appearance.themeMode,
        BackdropType: draft.appearance.backdropType,
        UseSystemAccentColor: draft.appearance.useSystemAccentColor,
        AccentColorHex: draft.appearance.accentColorHex,
        StartupPage: draft.appearance.startupPage,
        CompactMode: draft.appearance.compactMode,
        ShowCpuCard: draft.appearance.showCpuCard,
        ShowRamCard: draft.appearance.showRamCard,
        ShowGpuCard: draft.appearance.showGpuCard,
        ShowNetworkCard: draft.appearance.showNetworkCard,
        ShowLatencyCard: draft.appearance.showLatencyCard,
        ShowStorageCard: draft.appearance.showStorageCard,
      },
      StartWithWindows: draft.startWithWindows,
      StartMinimizedToTray: draft.startMinimizedToTray,
      MinimizeToTrayOnClose: draft.minimizeToTrayOnClose,
      EnableWindowsNotifications: draft.enableWindowsNotifications,
      CheckUpdatesOnStartup: draft.checkUpdatesOnStartup,
      DiskWarningThresholdPercent: draft.diskWarningThresholdPercent,
      CpuGpuTempWarningCelsius: draft.cpuGpuTempWarningCelsius,
      DiskTempCriticalCelsius: draft.diskTempCriticalCelsius,
      PingTargetHost: draft.pingTargetHost,
      HardwareRefreshSeconds: draft.hardwareRefreshSeconds,
      MediaRefreshSeconds: draft.mediaRefreshSeconds,
      EnableMediaServer: draft.enableMediaServer,
      MediaServer: {
        IpAddress: draft.mediaServerIp,
        MacAddress: draft.mediaServerMac,
        MediaAppUrl: draft.mediaAppUrl,
        MediaApiKey: formatDpapiPreview(draft.mediaApiKey),
        SshUsername: draft.sshUsername,
        SshPassword: formatDpapiPreview(draft.sshPassword),
        VideoServiceName: draft.videoServiceName,
        MoviesFolderPath: draft.moviesFolderPath,
      },
    },
    null,
    2
  );

  return (
    <form onSubmit={handleSubmit} className="mx-auto max-w-5xl space-y-4 pb-8" noValidate>
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-white">Paramètres</h1>
        <p className="text-sm text-slate-400">
          Personnalisation visuelle en temps réel, configuration centralisée (JSON + DPAPI), démarrage Windows et Serveur Média.
        </p>
      </header>

      {/* Section 0 : Personnalisation & Apparence */}
      <section
        data-testid="settings-appearance-section"
        className="hud-card overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.03]"
      >
        <button
          type="button"
          onClick={() => toggleSection('appearance')}
          aria-expanded={openSections.appearance}
          className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left transition-colors hover:bg-white/[0.03] focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
        >
          <div className="flex items-center gap-3 min-w-0">
            <Palette className="accent-icon h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-white">Personnalisation &amp; Apparence</h2>
              <p className="text-xs text-slate-400">
                Style visuel (Windows 11 Natif ou Futuriste Glass HUD), thème, couleur d&apos;accentuation et cartes (aperçu immédiat).
              </p>
            </div>
          </div>
          <ChevronDown
            className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${
              openSections.appearance ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </button>

        {openSections.appearance ? (
          <div className="space-y-4 border-t border-white/[0.06] px-5 py-4">
            {/* Sélecteur visuel 2 cartes : Windows 11 (Natif) vs Futuriste (Glass HUD) */}
            <div className="space-y-2.5">
              <p className="text-xs font-medium text-slate-300">Style du Dashboard</p>
              <div
                role="group"
                aria-label="Style du Dashboard"
                className="grid grid-cols-1 gap-3 sm:grid-cols-2"
              >
                {(
                  [
                    {
                      id: 'Windows11' as VisualStyle,
                      testId: 'style-card-windows11',
                      title: 'Windows 11 (Natif)',
                      description: 'Classique, sobre et fidèle à Fluent Design.',
                      icon: LayoutGrid,
                    },
                    {
                      id: 'Futuristic' as VisualStyle,
                      testId: 'style-card-futuristic',
                      title: 'Futuriste (Glass HUD)',
                      description:
                        'Aérien, jauges circulaires, lueurs subtiles et transitions fluides.',
                      icon: Sparkles,
                    },
                  ] as const
                ).map((option) => {
                  const Icon = option.icon;
                  const isSelected = draft.appearance.visualStyle === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      data-testid={option.testId}
                      aria-pressed={isSelected}
                      onClick={() => updateAppearance({ visualStyle: option.id })}
                      className={`group flex items-start gap-3.5 rounded-xl border p-4 text-left transition-all focus-visible:outline-2 focus-visible:outline-[#60CDFF] ${
                        isSelected
                          ? 'border-[var(--accent-bright)] bg-white/[0.06] ring-1 ring-[var(--accent-bright)]/50'
                          : 'border-white/[0.09] bg-black/20 hover:border-white/[0.2] hover:bg-white/[0.04]'
                      }`}
                    >
                      <div
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${
                          isSelected
                            ? 'border-[var(--accent-bright)]/40 bg-[var(--accent-color)]/20'
                            : 'border-white/[0.08] bg-white/[0.04]'
                        }`}
                      >
                        <Icon
                          className={`h-4 w-4 ${isSelected ? 'accent-icon' : 'text-slate-400'}`}
                          aria-hidden="true"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-white">{option.title}</span>
                          {isSelected ? (
                            <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full accent-btn">
                              <Check className="h-3 w-3 text-white" aria-hidden="true" />
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-slate-400">
                          {option.description}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>

              <ToggleRow
                id="opt-smooth-animations"
                label="Animations et transitions fluides (navigation entre pages et effets de survol)"
                checked={draft.appearance.enableSmoothAnimations}
                onChange={(checked) => updateAppearance({ enableSmoothAnimations: checked })}
              />
            </div>

            {/* Titre personnalisé */}
            <div>
              <label
                htmlFor="appearance-custom-title"
                className="block text-xs font-medium text-slate-300"
              >
                Nom personnalisé du dashboard (barre de titre)
              </label>
              <input
                id="appearance-custom-title"
                type="text"
                value={draft.appearance.customAppTitle}
                onChange={(e) => updateAppearance({ customAppTitle: e.target.value })}
                placeholder="MonDashboard"
                className="mt-1.5 w-full rounded-lg border border-white/[0.12] bg-black/30 px-3.5 py-2 text-sm text-white placeholder:text-slate-500 focus:border-[#60CDFF] focus:outline-none"
              />
            </div>

            {/* 3 listes déroulantes : Thème, Effet de fond, Page au démarrage */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="appearance-theme-mode"
                  className="block text-xs font-medium text-slate-300"
                >
                  Thème de l&apos;interface
                </label>
                <select
                  id="appearance-theme-mode"
                  value={draft.appearance.themeMode}
                  onChange={(e) => updateAppearance({ themeMode: e.target.value as ThemeMode })}
                  className="mt-1.5 w-full rounded-lg border border-white/[0.12] bg-[#181B22] px-3 py-2 text-sm text-white focus:border-[#60CDFF] focus:outline-none"
                >
                  <option value="Dark">Sombre</option>
                  <option value="Light">Clair</option>
                  <option value="System">Système</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="appearance-backdrop-type"
                  className="block text-xs font-medium text-slate-300"
                >
                  Effet de fond (Backdrop)
                </label>
                <select
                  id="appearance-backdrop-type"
                  value={draft.appearance.backdropType}
                  onChange={(e) =>
                    updateAppearance({ backdropType: e.target.value as BackdropType })
                  }
                  className="mt-1.5 w-full rounded-lg border border-white/[0.12] bg-[#181B22] px-3 py-2 text-sm text-white focus:border-[#60CDFF] focus:outline-none"
                >
                  <option value="Mica">Mica</option>
                  <option value="Acrylic">Acrylic</option>
                  <option value="None">Uni</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="appearance-startup-page"
                  className="block text-xs font-medium text-slate-300"
                >
                  Page au démarrage
                </label>
                <select
                  id="appearance-startup-page"
                  value={draft.appearance.startupPage}
                  onChange={(e) =>
                    updateAppearance({ startupPage: e.target.value as StartupPageKey })
                  }
                  className="mt-1.5 w-full rounded-lg border border-white/[0.12] bg-[#181B22] px-3 py-2 text-sm text-white focus:border-[#60CDFF] focus:outline-none"
                >
                  <option value="Overview">Accueil</option>
                  <option value="Apps">Logiciels &amp; Jeux</option>
                  <option value="MediaServer">Serveur Média</option>
                  <option value="Routines">Routines</option>
                </select>
              </div>
            </div>

            {/* Couleur d'accentuation : Toggle Windows + 8 pastilles */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex-1 min-w-[220px]">
                  <ToggleRow
                    id="opt-system-accent"
                    label="Utiliser la couleur Windows"
                    checked={draft.appearance.useSystemAccentColor}
                    onChange={(checked) => updateAppearance({ useSystemAccentColor: checked })}
                  />
                </div>
                <span className="font-mono text-xs text-slate-400">
                  {draft.appearance.useSystemAccentColor
                    ? 'Accent système Windows'
                    : draft.appearance.accentColorHex}
                </span>
              </div>

              <div
                role="group"
                aria-label="Palette de couleurs d'accentuation"
                className="flex flex-wrap items-center gap-2.5"
              >
                {ACCENT_COLOR_PALETTE.map((swatch) => {
                  const isSelected =
                    !draft.appearance.useSystemAccentColor &&
                    draft.appearance.accentColorHex.toUpperCase() === swatch.hex.toUpperCase();
                  return (
                    <button
                      key={swatch.hex}
                      type="button"
                      title={`${swatch.name} (${swatch.hex})`}
                      aria-label={`Couleur d'accentuation ${swatch.name}`}
                      aria-pressed={isSelected}
                      onClick={() =>
                        updateAppearance({
                          useSystemAccentColor: false,
                          accentColorHex: swatch.hex,
                        })
                      }
                      className={`flex h-9 w-9 items-center justify-center rounded-full border-2 transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#60CDFF] ${
                        isSelected
                          ? 'border-white ring-2 ring-white/40 scale-105'
                          : 'border-white/20'
                      }`}
                      style={{ backgroundColor: swatch.hex }}
                    >
                      {isSelected ? (
                        <Check className="h-4 w-4 text-white drop-shadow" aria-hidden="true" />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Mode compact */}
            <ToggleRow
              id="opt-compact-mode"
              label="Mode compact (marges, paddings et graphiques réduits sur l'Accueil)"
              checked={draft.appearance.compactMode}
              onChange={(checked) => updateAppearance({ compactMode: checked })}
            />

            {/* Visibilité des 6 blocs de l'Accueil */}
            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-300">
                Blocs affichés sur la page Accueil
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                <ToggleRow
                  id="opt-show-cpu"
                  label="Carte CPU"
                  checked={draft.appearance.showCpuCard}
                  onChange={(checked) => updateAppearance({ showCpuCard: checked })}
                />
                <ToggleRow
                  id="opt-show-ram"
                  label="Carte RAM"
                  checked={draft.appearance.showRamCard}
                  onChange={(checked) => updateAppearance({ showRamCard: checked })}
                />
                <ToggleRow
                  id="opt-show-gpu"
                  label="Carte GPU"
                  checked={draft.appearance.showGpuCard}
                  onChange={(checked) => updateAppearance({ showGpuCard: checked })}
                />
                <ToggleRow
                  id="opt-show-network"
                  label="Débit réseau"
                  checked={draft.appearance.showNetworkCard}
                  onChange={(checked) => updateAppearance({ showNetworkCard: checked })}
                />
                <ToggleRow
                  id="opt-show-latency"
                  label="Latence"
                  checked={draft.appearance.showLatencyCard}
                  onChange={(checked) => updateAppearance({ showLatencyCard: checked })}
                />
                <ToggleRow
                  id="opt-show-storage"
                  label="Stockage SMART"
                  checked={draft.appearance.showStorageCard}
                  onChange={(checked) => updateAppearance({ showStorageCard: checked })}
                />
              </div>
            </div>
          </div>
        ) : null}
      </section>

      {/* Section 1 : Général & Démarrage */}
      <section className="hud-card overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.03]">
        <button
          type="button"
          onClick={() => toggleSection('general')}
          aria-expanded={openSections.general}
          className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left transition-colors hover:bg-white/[0.03] focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
        >
          <div className="flex items-center gap-3 min-w-0">
            <Settings className="h-4 w-4 shrink-0 text-[#60CDFF]" aria-hidden="true" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-white">Général &amp; Démarrage</h2>
              <p className="text-xs text-slate-400">
                Tâche planifiée Windows (Admin sans blocage UAC), System Tray et notifications système.
              </p>
            </div>
          </div>
          <ChevronDown
            className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${
              openSections.general ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </button>

        {openSections.general ? (
          <div className="space-y-3 border-t border-white/[0.06] px-5 py-4">
            <ToggleRow
              id="opt-start-windows"
              label="Démarrer automatiquement avec Windows (tâche planifiée administrateur)"
              checked={draft.startWithWindows}
              onChange={(checked) => setDraft({ ...draft, startWithWindows: checked })}
            />
            <ToggleRow
              id="opt-start-minimized"
              label="Démarrer réduit directement dans le System Tray (--minimized)"
              checked={draft.startMinimizedToTray}
              onChange={(checked) => setDraft({ ...draft, startMinimizedToTray: checked })}
            />
            <ToggleRow
              id="opt-minimize-close"
              label="Réduire dans le System Tray lors de la fermeture de la fenêtre"
              checked={draft.minimizeToTrayOnClose}
              onChange={(checked) => setDraft({ ...draft, minimizeToTrayOnClose: checked })}
            />
            <ToggleRow
              id="opt-win-notifications"
              label="Afficher les notifications système Windows (Avertissement et Critique)"
              checked={draft.enableWindowsNotifications}
              onChange={(checked) => setDraft({ ...draft, enableWindowsNotifications: checked })}
            />

            <div className="rounded-lg border border-white/[0.06] bg-black/25 px-3.5 py-2.5 font-mono text-[11px] text-slate-400 overflow-x-auto">
              <span className="text-[#60CDFF]">Planificateur :</span>{' '}
              {buildSchtasksCommand(draft.startWithWindows, draft.startMinimizedToTray)}
            </div>
          </div>
        ) : null}
      </section>

      {/* Section 2 : Monitoring & Seuils d'alerte */}
      <section className="hud-card overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.03]">
        <button
          type="button"
          onClick={() => toggleSection('monitoring')}
          aria-expanded={openSections.monitoring}
          className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left transition-colors hover:bg-white/[0.03] focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
        >
          <div className="flex items-center gap-3 min-w-0">
            <Activity className="h-4 w-4 shrink-0 text-[#60CDFF]" aria-hidden="true" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-white">Monitoring &amp; Seuils d&apos;alerte</h2>
              <p className="text-xs text-slate-400">
                Appliqués immédiatement à HardwareService, NetworkService et MediaServerService sans redémarrer.
              </p>
            </div>
          </div>
          <ChevronDown
            className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${
              openSections.monitoring ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </button>

        {openSections.monitoring ? (
          <div className="grid grid-cols-1 gap-4 border-t border-white/[0.06] px-5 py-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label htmlFor="threshold-disk" className="block text-xs font-medium text-slate-300">
                Seuil occupation disque (%)
              </label>
              <input
                id="threshold-disk"
                type="number"
                min={50}
                max={99}
                value={draft.diskWarningThresholdPercent}
                onChange={(e) =>
                  setDraft({ ...draft, diskWarningThresholdPercent: Number(e.target.value) })
                }
                className="mt-1.5 w-full rounded-lg border border-white/[0.12] bg-black/30 px-3 py-2 font-mono text-sm text-white focus:border-[#60CDFF] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="threshold-cpu-gpu" className="block text-xs font-medium text-slate-300">
                Alerte température CPU / GPU (°C)
              </label>
              <input
                id="threshold-cpu-gpu"
                type="number"
                min={55}
                max={105}
                value={draft.cpuGpuTempWarningCelsius}
                onChange={(e) =>
                  setDraft({ ...draft, cpuGpuTempWarningCelsius: Number(e.target.value) })
                }
                className="mt-1.5 w-full rounded-lg border border-white/[0.12] bg-black/30 px-3 py-2 font-mono text-sm text-white focus:border-[#60CDFF] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="threshold-smart" className="block text-xs font-medium text-slate-300">
                Critique température disque SMART (°C)
              </label>
              <input
                id="threshold-smart"
                type="number"
                min={40}
                max={80}
                value={draft.diskTempCriticalCelsius}
                onChange={(e) =>
                  setDraft({ ...draft, diskTempCriticalCelsius: Number(e.target.value) })
                }
                className="mt-1.5 w-full rounded-lg border border-white/[0.12] bg-black/30 px-3 py-2 font-mono text-sm text-white focus:border-[#60CDFF] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="ping-target-host" className="block text-xs font-medium text-slate-300">
                Hôte cible de Ping
              </label>
              <input
                id="ping-target-host"
                type="text"
                value={draft.pingTargetHost}
                onChange={(e) => setDraft({ ...draft, pingTargetHost: e.target.value })}
                placeholder="1.1.1.1"
                className="mt-1.5 w-full rounded-lg border border-white/[0.12] bg-black/30 px-3 py-2 font-mono text-sm text-white placeholder:text-slate-500 focus:border-[#60CDFF] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="refresh-hardware" className="block text-xs font-medium text-slate-300">
                Intervalle matériel (secondes)
              </label>
              <input
                id="refresh-hardware"
                type="number"
                min={1}
                max={30}
                value={draft.hardwareRefreshSeconds}
                onChange={(e) =>
                  setDraft({ ...draft, hardwareRefreshSeconds: Number(e.target.value) })
                }
                className="mt-1.5 w-full rounded-lg border border-white/[0.12] bg-black/30 px-3 py-2 font-mono text-sm text-white focus:border-[#60CDFF] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="refresh-media" className="block text-xs font-medium text-slate-300">
                Intervalle Serveur Média (secondes)
              </label>
              <input
                id="refresh-media"
                type="number"
                min={5}
                max={120}
                value={draft.mediaRefreshSeconds}
                onChange={(e) =>
                  setDraft({ ...draft, mediaRefreshSeconds: Number(e.target.value) })
                }
                className="mt-1.5 w-full rounded-lg border border-white/[0.12] bg-black/30 px-3 py-2 font-mono text-sm text-white focus:border-[#60CDFF] focus:outline-none"
              />
            </div>
          </div>
        ) : null}
      </section>

      {/* Section 3 : Serveur Média (PC 2) */}
      <section className="hud-card overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.03]">
        <button
          type="button"
          onClick={() => toggleSection('media')}
          aria-expanded={openSections.media}
          className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left transition-colors hover:bg-white/[0.03] focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
        >
          <div className="flex items-center gap-3 min-w-0">
            <Server className="h-4 w-4 shrink-0 text-[#60CDFF]" aria-hidden="true" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-white">Serveur Média (PC 2)</h2>
              <p className="text-xs text-slate-400">
                Réseau local, Wake-on-LAN, API média et OpenSSH (identifiants chiffrés via Windows DPAPI).
              </p>
            </div>
          </div>
          <ChevronDown
            className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${
              openSections.media ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </button>

        {openSections.media ? (
          <div className="space-y-4 border-t border-white/[0.06] px-5 py-4">
            <ToggleRow
              id="opt-enable-media-server"
              label="Activer la surveillance d'un serveur média distant"
              checked={draft.enableMediaServer}
              onChange={(checked) => setDraft({ ...draft, enableMediaServer: checked })}
            />

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label htmlFor="media-server-ip" className="block text-xs font-medium text-slate-300">
                  Adresse IP du serveur média
                </label>
                <input
                  id="media-server-ip"
                  type="text"
                  value={draft.mediaServerIp}
                  onChange={(e) => setDraft({ ...draft, mediaServerIp: e.target.value })}
                  placeholder="ex. 192.168.1.50"
                  className="mt-1.5 w-full rounded-lg border border-white/[0.12] bg-black/30 px-3.5 py-2 font-mono text-sm text-white placeholder:text-slate-500 focus:border-[#60CDFF] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="media-server-mac" className="block text-xs font-medium text-slate-300">
                  Adresse MAC (Wake-on-LAN)
                </label>
                <input
                  id="media-server-mac"
                  type="text"
                  value={draft.mediaServerMac}
                  onChange={(e) => setDraft({ ...draft, mediaServerMac: e.target.value })}
                  placeholder="ex. AA:BB:CC:DD:EE:FF"
                  className="mt-1.5 w-full rounded-lg border border-white/[0.12] bg-black/30 px-3.5 py-2 font-mono text-sm text-white placeholder:text-slate-500 focus:border-[#60CDFF] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="media-app-url" className="block text-xs font-medium text-slate-300">
                  URL de l&apos;application média
                </label>
                <input
                  id="media-app-url"
                  type="url"
                  value={draft.mediaAppUrl}
                  onChange={(e) => setDraft({ ...draft, mediaAppUrl: e.target.value })}
                  placeholder="ex. http://192.168.1.50:8096"
                  className="mt-1.5 w-full rounded-lg border border-white/[0.12] bg-black/30 px-3.5 py-2 font-mono text-sm text-white placeholder:text-slate-500 focus:border-[#60CDFF] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="media-api-key" className="block text-xs font-medium text-slate-300">
                  Clé API Média (chiffrée DPAPI, optionnelle)
                </label>
                <input
                  id="media-api-key"
                  type="password"
                  value={draft.mediaApiKey}
                  onChange={(e) => setDraft({ ...draft, mediaApiKey: e.target.value })}
                  placeholder="Clé API optionnelle"
                  className="mt-1.5 w-full rounded-lg border border-white/[0.12] bg-black/30 px-3.5 py-2 font-mono text-sm text-white placeholder:text-slate-500 focus:border-[#60CDFF] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="ssh-username" className="block text-xs font-medium text-slate-300">
                  Utilisateur SSH (OpenSSH PC 2)
                </label>
                <input
                  id="ssh-username"
                  type="text"
                  value={draft.sshUsername}
                  onChange={(e) => setDraft({ ...draft, sshUsername: e.target.value })}
                  placeholder="ex. Administrateur"
                  className="mt-1.5 w-full rounded-lg border border-white/[0.12] bg-black/30 px-3.5 py-2 font-mono text-sm text-white placeholder:text-slate-500 focus:border-[#60CDFF] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="ssh-password" className="block text-xs font-medium text-slate-300">
                  Mot de passe SSH (chiffré DPAPI)
                </label>
                <input
                  id="ssh-password"
                  type="password"
                  value={draft.sshPassword}
                  onChange={(e) => setDraft({ ...draft, sshPassword: e.target.value })}
                  placeholder="Mot de passe OpenSSH"
                  className="mt-1.5 w-full rounded-lg border border-white/[0.12] bg-black/30 px-3.5 py-2 font-mono text-sm text-white placeholder:text-slate-500 focus:border-[#60CDFF] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="video-service-name" className="block text-xs font-medium text-slate-300">
                  Service Windows ou processus vidéo
                </label>
                <input
                  id="video-service-name"
                  type="text"
                  value={draft.videoServiceName}
                  onChange={(e) => setDraft({ ...draft, videoServiceName: e.target.value })}
                  placeholder="ex. JellyfinServer"
                  className="mt-1.5 w-full rounded-lg border border-white/[0.12] bg-black/30 px-3.5 py-2 font-mono text-sm text-white placeholder:text-slate-500 focus:border-[#60CDFF] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="movies-folder-path" className="block text-xs font-medium text-slate-300">
                  Dossier films PC 2 (fallback SSH)
                </label>
                <input
                  id="movies-folder-path"
                  type="text"
                  value={draft.moviesFolderPath}
                  onChange={(e) => setDraft({ ...draft, moviesFolderPath: e.target.value })}
                  placeholder="ex. D:\Films"
                  className="mt-1.5 w-full rounded-lg border border-white/[0.12] bg-black/30 px-3.5 py-2 font-mono text-sm text-white placeholder:text-slate-500 focus:border-[#60CDFF] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-col gap-3 border-t border-white/[0.06] pt-3 sm:flex-row sm:items-center">
              <button
                type="button"
                onClick={handleTestConnection}
                disabled={connectionTest.status === 'testing'}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/[0.12] bg-white/[0.05] px-4 py-2 text-xs font-medium text-white whitespace-nowrap transition-colors hover:bg-white/[0.1] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
              >
                <Plug className="h-3.5 w-3.5 text-[#60CDFF]" aria-hidden="true" />
                Tester la connexion
              </button>
              <p
                role="status"
                className={`text-xs ${
                  connectionTest.status === 'ok'
                    ? 'text-emerald-400'
                    : connectionTest.status === 'warn'
                      ? 'text-[#FBBF24]'
                      : 'text-slate-400'
                }`}
              >
                {connectionTest.text}
              </p>
            </div>
          </div>
        ) : null}
      </section>

      {/* Section 4 : Maintenance */}
      <section className="hud-card overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.03]">
        <button
          type="button"
          onClick={() => toggleSection('maintenance')}
          aria-expanded={openSections.maintenance}
          className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left transition-colors hover:bg-white/[0.03] focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
        >
          <div className="flex items-center gap-3 min-w-0">
            <Wrench className="h-4 w-4 shrink-0 text-[#60CDFF]" aria-hidden="true" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-white">Maintenance</h2>
              <p className="truncate font-mono text-xs text-slate-400">
                %AppData%\MonDashboard\settings.json
              </p>
            </div>
          </div>
          <ChevronDown
            className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${
              openSections.maintenance ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </button>

        {openSections.maintenance ? (
          <div className="space-y-3 border-t border-white/[0.06] px-5 py-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleOpenConfigFolder}
                className="inline-flex items-center gap-2 rounded-lg border border-white/[0.1] bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-slate-200 whitespace-nowrap transition-colors hover:bg-white/[0.09] focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
              >
                <FolderOpen className="h-3.5 w-3.5 text-[#60CDFF]" aria-hidden="true" />
                Ouvrir le dossier de configuration
              </button>
              <button
                type="button"
                onClick={handleResetDefaults}
                className="inline-flex items-center gap-2 rounded-lg border border-white/[0.1] bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-slate-200 whitespace-nowrap transition-colors hover:bg-white/[0.09] focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
              >
                <RotateCcw className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                Réinitialiser par défaut
              </button>
              <button
                type="button"
                onClick={onGenerateTestAlert}
                className="inline-flex items-center gap-2 rounded-lg border border-white/[0.1] bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-slate-200 whitespace-nowrap transition-colors hover:bg-white/[0.09] focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
              >
                <BellPlus className="h-3.5 w-3.5 text-[#60CDFF]" aria-hidden="true" />
                Tester une alerte
              </button>
            </div>

            {showConfigPreview ? (
              <div className="rounded-lg border border-white/[0.08] bg-[#0F1115] p-3.5 space-y-2">
                <div className="flex items-center gap-2 text-xs text-emerald-400">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    Aperçu %AppData%\MonDashboard\settings.json (secrets protégés par Windows DPAPI CurrentUser)
                  </span>
                </div>
                <pre className="max-h-52 overflow-auto font-mono text-[11px] leading-relaxed text-slate-300">
                  <code>{dpapiJsonPreview}</code>
                </pre>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      {/* Section 5 : Mises à jour de MonDashboard */}
      <section className="hud-card overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.03]">
        <button
          type="button"
          onClick={() => toggleSection('updates')}
          aria-expanded={openSections.updates}
          className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left transition-colors hover:bg-white/[0.03] focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
        >
          <div className="flex items-center gap-3 min-w-0">
            <RefreshCw className="h-4 w-4 shrink-0 text-[#60CDFF]" aria-hidden="true" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-white">Mises à jour de MonDashboard</h2>
              <p className="font-mono text-xs text-slate-400" data-testid="current-app-version">
                Version actuelle : v{installedVersion}
              </p>
            </div>
          </div>
          <ChevronDown
            className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${
              openSections.updates ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </button>

        {openSections.updates ? (
          <div className="space-y-4 border-t border-white/[0.06] px-5 py-4">
            <ToggleRow
              id="opt-check-updates-startup"
              label="Vérifier automatiquement les mises à jour au démarrage"
              checked={draft.checkUpdatesOnStartup}
              onChange={(checked) => setDraft({ ...draft, checkUpdatesOnStartup: checked })}
            />

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <button
                type="button"
                onClick={handleCheckForUpdates}
                disabled={updateCheckState === 'checking' || updateCheckState === 'downloading'}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/[0.12] bg-white/[0.05] px-4 py-2 text-xs font-medium text-white whitespace-nowrap transition-colors hover:bg-white/[0.1] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
              >
                {updateCheckState === 'checking' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#60CDFF]" aria-hidden="true" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5 text-[#60CDFF]" aria-hidden="true" />
                )}
                Vérifier les mises à jour
              </button>

              <p
                role="status"
                data-testid="update-status-message"
                className={`text-xs ${
                  updateCheckState === 'upToDate'
                    ? 'text-emerald-400'
                    : updateCheckState === 'available' || updateCheckState === 'downloading'
                      ? 'text-[#60CDFF]'
                      : 'text-slate-400'
                }`}
              >
                {updateStatusMessage}
              </p>
            </div>

            {availableUpdate && (updateCheckState === 'available' || updateCheckState === 'downloading') ? (
              <div
                data-testid="update-available-card"
                className="space-y-3 rounded-lg border border-[#60CDFF]/35 bg-[#0F1722]/70 p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-[#60CDFF]">
                    Nouvelle version disponible : v{availableUpdate.latestVersion}
                  </p>
                  <span className="font-mono text-[11px] text-slate-400">
                    {availableUpdate.assetFileName}
                  </span>
                </div>

                <pre className="max-h-36 overflow-y-auto whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-300">
                  {availableUpdate.releaseNotes}
                </pre>

                {updateCheckState === 'downloading' ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-300">
                        Téléchargement de l&apos;installeur Inno Setup...
                      </span>
                      <span className="font-mono text-[#60CDFF] tabular-nums">
                        {downloadProgress} %
                      </span>
                    </div>
                    <div
                      role="progressbar"
                      aria-label="Progression du téléchargement de la mise à jour"
                      aria-valuenow={downloadProgress}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      className="h-2 w-full overflow-hidden rounded-full bg-white/[0.08]"
                    >
                      <div
                        className="h-full rounded-full bg-[#60CDFF] transition-all duration-150"
                        style={{ width: `${downloadProgress}%` }}
                      />
                    </div>
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={handleDownloadAndInstallUpdate}
                    disabled={updateCheckState === 'downloading'}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#0078D4] px-4 py-2 text-xs font-medium text-white whitespace-nowrap transition-colors hover:bg-[#1084DD] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
                  >
                    <ArrowDownToLine className="h-3.5 w-3.5" aria-hidden="true" />
                    Télécharger et installer
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenGitHubRelease}
                    className="inline-flex items-center gap-2 rounded-lg border border-white/[0.12] bg-white/[0.05] px-3.5 py-2 text-xs font-medium text-slate-200 whitespace-nowrap transition-colors hover:bg-white/[0.1] focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
                  >
                    <ExternalLink className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                    Voir sur GitHub
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      {/* Barre d'enregistrement finale */}
      <section className="flex flex-col justify-between gap-3 rounded-xl border border-white/[0.08] bg-white/[0.03] px-5 py-4 sm:flex-row sm:items-center">
        <p role="status" className="text-xs text-slate-400">
          {validationText}
        </p>
        <button
          type="submit"
          className="accent-btn inline-flex items-center justify-center gap-2 self-start rounded-lg px-5 py-2.5 text-sm font-medium text-white whitespace-nowrap transition-all sm:self-auto focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
        >
          <Save className="h-4 w-4" aria-hidden="true" />
          Enregistrer les paramètres
        </button>
      </section>

      {/* Confirmation visuelle Snackbar (miroir WPF-UI ISnackbarService) */}
      {snackbar ? (
        <div
          role="status"
          aria-live="polite"
          className={`fixed right-5 bottom-5 z-50 flex max-w-md items-start gap-3 rounded-xl border px-4 py-3.5 shadow-2xl backdrop-blur-md ${
            snackbar.kind === 'error'
              ? 'border-red-500/40 bg-[#251518]/95 text-red-100'
              : snackbar.kind === 'warning'
                ? 'border-amber-500/40 bg-[#241D12]/95 text-amber-100'
                : 'border-emerald-500/40 bg-[#12221B]/95 text-emerald-100'
          }`}
        >
          <CheckCircle2
            className={`mt-0.5 h-4 w-4 shrink-0 ${
              snackbar.kind === 'error'
                ? 'text-red-400'
                : snackbar.kind === 'warning'
                  ? 'text-amber-400'
                  : 'text-emerald-400'
            }`}
            aria-hidden="true"
          />
          <div className="min-w-0 text-xs">
            <p className="font-semibold text-white">{snackbar.title}</p>
            <p className="mt-0.5 text-slate-300">{snackbar.message}</p>
          </div>
        </div>
      ) : null}
    </form>
  );
}

interface ToggleRowProps {
  id: string;
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

function ToggleRow({ id, label, checked, onChange }: ToggleRowProps) {
  return (
    <label
      htmlFor={id}
      className="flex cursor-pointer items-center justify-between gap-4 rounded-lg border border-white/[0.05] bg-black/20 px-3.5 py-2.5"
    >
      <span className="text-sm text-slate-200">{label}</span>
      <input
        id={id}
        type="checkbox"
        role="switch"
        aria-checked={checked}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 shrink-0 rounded"
      />
    </label>
  );
}
