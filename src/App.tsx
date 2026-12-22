import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppWindow,
  Bell,
  Code2,
  Download,
  Home,
  Menu,
  Minus,
  Monitor,
  Server,
  Settings,
  X,
  Zap,
} from 'lucide-react';
import { AlertJournalPanel } from './components/AlertJournalPanel';
import { AppsPageView } from './components/AppsPageView';
import { CodeExplorerModal } from './components/CodeExplorerModal';
import {
  NavTabId,
  OverviewPage,
  TelemetrySimulationMode,
} from './components/DashboardPages';
import { CriticalRemoteAction, MediaServerPageView } from './components/MediaServerPageView';
import { RoutinesPageView } from './components/RoutinesPageView';
import { SettingsPageView } from './components/SettingsPageView';
import { SystemTrayBar } from './components/SystemTrayBar';
import {
  AlertFilter,
  AlertItem,
  AlertLevel,
  AppearanceSettings,
  DEFAULT_SETTINGS,
  DashboardSettings,
  addAlertToList,
  buildCyclingTestAlertPayload,
  createAlert,
  normalizeAppearanceSettings,
  removeAlertFromList,
  resolveEffectiveTheme,
  resolveStartupTab,
} from './utils/alertStore';
import { MON_DASHBOARD_FILES, triggerProjectZipDownload } from './utils/projectFiles';
import {
  HardwareMetrics,
  NetworkMetrics,
  computePacketLossPercent,
  createHardwareAlertTracker,
  createInitialHardwareMetrics,
  createInitialNetworkMetrics,
  createNetworkAlertTracker,
  evaluateHardwareAlerts,
  evaluateNetworkAlerts,
  pushPingResult,
  stepHardwareTelemetry,
} from './utils/telemetryEngine';
import {
  MediaServerSnapshot,
  createInitialMediaServerSnapshot,
  createMediaServerAlertTracker,
  evaluateMediaServerAlerts,
} from './utils/mediaServerEngine';

const SETTINGS_STORAGE_KEY = 'mondashboard.settings.v7';

function loadPersistedSettings(): DashboardSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<DashboardSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      appearance: normalizeAppearanceSettings(parsed.appearance),
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

interface NavItemConfig {
  id: NavTabId;
  label: string;
  icon: typeof Home;
}

const PRIMARY_NAV_ITEMS: NavItemConfig[] = [
  { id: 'overview', label: 'Accueil', icon: Home },
  { id: 'apps', label: 'Logiciels & Jeux', icon: AppWindow },
  { id: 'media', label: 'Serveur Média', icon: Server },
  { id: 'routines', label: 'Routines', icon: Zap },
];

const INITIAL_BANDWIDTH_DOWN = [
  18, 22, 26, 31, 28, 35, 42, 38, 46, 51, 44, 39, 36, 48, 54, 49, 43, 37, 41, 45,
];
const INITIAL_BANDWIDTH_UP = [
  6, 8, 7, 9, 10, 8, 12, 11, 14, 13, 10, 9, 11, 13, 15, 12, 10, 9, 11, 11.4,
];
const LOW_TRAFFIC_BANDWIDTH_DOWN = [
  0.24, 0.28, 0.31, 0.29, 0.34, 0.38, 0.41, 0.36, 0.44, 0.48, 0.42, 0.39, 0.35, 0.43, 0.46, 0.41,
  0.37, 0.4, 0.44, 0.42,
];
const LOW_TRAFFIC_BANDWIDTH_UP = [
  0.045, 0.052, 0.06, 0.058, 0.064, 0.072, 0.081, 0.075, 0.089, 0.095, 0.084, 0.078, 0.071, 0.086,
  0.092, 0.083, 0.076, 0.08, 0.088, 0.085,
];
const INITIAL_PING_HISTORY: (number | null)[] = [
  14, 13, 15, 14, 16, 14, 13, 15, 14, 15, 13, 14, 16, 14, 15, 14, 13, 14, 15, 14,
];

function createBootAlerts(): AlertItem[] {
  const boot = createAlert(
    'Info',
    'MonDashboard initialisé en mode administrateur (WPF-UI Fluent / Mica).',
    'Système'
  )!;
  const telemetry = createAlert(
    'Info',
    'Surveillance matérielle (2 s), SMART et réseau (1 s / Ping 1.1.1.1) démarrées.',
    'Télémétrie'
  )!;
  return [telemetry, boot];
}

export default function App() {
  const [settings, setSettings] = useState<DashboardSettings>(() => loadPersistedSettings());
  const [liveAppearance, setLiveAppearance] = useState<AppearanceSettings>(
    () => loadPersistedSettings().appearance
  );
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : true
  );
  const [activeTab, setActiveTab] = useState<NavTabId>(() =>
    resolveStartupTab(loadPersistedSettings().appearance.startupPage)
  );
  const [alerts, setAlerts] = useState<AlertItem[]>(() => createBootAlerts());
  const [alertFilter, setAlertFilter] = useState<AlertFilter>('All');
  const [isAlertPanelOpen, setIsAlertPanelOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState<boolean>(false);
  const [isCodeModalOpen, setIsCodeModalOpen] = useState<boolean>(false);
  const [isMinimizedToTray, setIsMinimizedToTray] = useState<boolean>(false);
  const [windowsToast, setWindowsToast] = useState<AlertItem | null>(null);
  const [simulationMode, setSimulationMode] = useState<TelemetrySimulationMode>('normal');

  // Étape 2 : État temps réel Matériel, SMART et Réseau
  const [hardware, setHardware] = useState<HardwareMetrics>(() => createInitialHardwareMetrics());
  const [network, setNetwork] = useState<NetworkMetrics>(() => ({
    ...createInitialNetworkMetrics(),
    pingTarget: loadPersistedSettings().pingTargetHost,
  }));
  const [downloadHistory, setDownloadHistory] = useState<number[]>(INITIAL_BANDWIDTH_DOWN);
  const [uploadHistory, setUploadHistory] = useState<number[]>(INITIAL_BANDWIDTH_UP);
  const [pingHistory, setPingHistory] = useState<(number | null)[]>(INITIAL_PING_HISTORY);

  // Étape 4 : État temps réel Serveur Média (PC 2)
  const [mediaSnapshot, setMediaSnapshot] = useState<MediaServerSnapshot>(() =>
    createInitialMediaServerSnapshot()
  );
  const [isMediaBusy, setIsMediaBusy] = useState(false);

  const testAlertCounterRef = useRef<number>(0);
  const hwTickRef = useRef<number>(0);
  const netTickRef = useRef<number>(0);
  const pingWindowRef = useRef<boolean[]>(Array(20).fill(true));
  const consecutiveFailuresRef = useRef<number>(0);
  const hwAlertTrackerRef = useRef(createHardwareAlertTracker());
  const netAlertTrackerRef = useRef(createNetworkAlertTracker());
  const mediaAlertTrackerRef = useRef(createMediaServerAlertTracker());
  const simModeRef = useRef<TelemetrySimulationMode>(simulationMode);
  const settingsRef = useRef<DashboardSettings>(settings);
  const mainScrollRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    simModeRef.current = simulationMode;
  }, [simulationMode]);

  useEffect(() => {
    settingsRef.current = settings;
    setNetwork((prev) => ({
      ...prev,
      pingTarget: settings.pingTargetHost,
    }));
  }, [settings]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (event: MediaQueryListEvent) => setSystemPrefersDark(event.matches);
    mediaQuery.addEventListener('change', handler);
    return () => mediaQuery.removeEventListener('change', handler);
  }, []);

  const effectiveTheme = resolveEffectiveTheme(liveAppearance.themeMode, systemPrefersDark);
  const activeAccentHex = liveAppearance.useSystemAccentColor
    ? '#0078D4'
    : liveAppearance.accentColorHex;
  const activeAccentBright =
    activeAccentHex.toUpperCase() === '#0078D4' && effectiveTheme === 'dark'
      ? '#60CDFF'
      : activeAccentHex;

  useEffect(() => {
    document.documentElement.style.setProperty('--accent-color', activeAccentHex);
    document.documentElement.style.setProperty('--accent-bright', activeAccentBright);
  }, [activeAccentBright, activeAccentHex]);

  useEffect(() => {
    if (!windowsToast) return;
    const timer = window.setTimeout(() => setWindowsToast(null), 4800);
    return () => window.clearTimeout(timer);
  }, [windowsToast]);

  const pushAlert = useCallback((level: AlertLevel, message: string, source = 'Système') => {
    const created = createAlert(level, message, source);
    setAlerts((prev) => addAlertToList(prev, created));
    if (
      created &&
      (level === 'Warning' || level === 'Critical') &&
      settingsRef.current.enableWindowsNotifications
    ) {
      setWindowsToast(created);
    }
  }, []);

  // Évaluation initiale des disques une seule fois par session
  useEffect(() => {
    const cur = settingsRef.current;
    const initialSignals = evaluateHardwareAlerts(hardware, hwAlertTrackerRef.current, {
      diskWarningPercent: cur.diskWarningThresholdPercent,
      cpuGpuTempWarningCelsius: cur.cpuGpuTempWarningCelsius,
      diskTempCriticalCelsius: cur.diskTempCriticalCelsius,
    });
    for (const sig of initialSignals) {
      pushAlert(sig.level, sig.message, sig.source);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Tâche de fond Matériel & SMART (intervalle piloté par settings.hardwareRefreshSeconds)
  useEffect(() => {
    const intervalMs = Math.max(1, settings.hardwareRefreshSeconds) * 1000;
    const interval = window.setInterval(() => {
      hwTickRef.current += 1;
      const mode = simModeRef.current;
      const hwMode = mode === 'thermal' ? 'thermal' : mode === 'smart' ? 'smart' : 'normal';
      const cur = settingsRef.current;

      setHardware((prev) => {
        const next = stepHardwareTelemetry(prev, hwTickRef.current, hwMode);
        const signals = evaluateHardwareAlerts(next, hwAlertTrackerRef.current, {
          diskWarningPercent: cur.diskWarningThresholdPercent,
          cpuGpuTempWarningCelsius: cur.cpuGpuTempWarningCelsius,
          diskTempCriticalCelsius: cur.diskTempCriticalCelsius,
        });
        for (const sig of signals) {
          pushAlert(sig.level, sig.message, sig.source);
        }
        return next;
      });
    }, intervalMs);

    return () => window.clearInterval(interval);
  }, [pushAlert, settings.hardwareRefreshSeconds]);

  // Tâche de fond Débit réseau (1 s) + Ping 1.1.1.1 (2 s), miroir de NetworkService.cs
  useEffect(() => {
    const interval = window.setInterval(() => {
      netTickRef.current += 1;
      const t = netTickRef.current;
      const mode = simModeRef.current;

      const nextDown =
        mode === 'lowTraffic'
          ? Number(Math.max(0.06, 0.42 + Math.sin(t * 0.65) * 0.14 + Math.cos(t * 0.33) * 0.05).toFixed(4))
          : Number(Math.max(2.4, 38 + Math.sin(t * 0.55) * 18 + Math.cos(t * 0.27) * 11).toFixed(4));
      const nextUp =
        mode === 'lowTraffic'
          ? Number(Math.max(0.012, 0.085 + Math.cos(t * 0.52) * 0.028 + Math.sin(t * 0.29) * 0.015).toFixed(4))
          : Number(Math.max(1.1, 11 + Math.cos(t * 0.48) * 4.5 + Math.sin(t * 0.31) * 2.5).toFixed(4));

      setDownloadHistory((prev) => [...prev.slice(-29), nextDown]);
      setUploadHistory((prev) => [...prev.slice(-29), nextUp]);

      const shouldPing = t % 2 === 0;
      if (!shouldPing) {
        setNetwork((prev) => ({
          ...prev,
          downloadMbps: nextDown,
          uploadMbps: nextUp,
        }));
        return;
      }

      const pingSucceeded = mode !== 'packetLoss';
      const pingMs = pingSucceeded
        ? Math.round(14 + Math.sin(t * 0.7) * 3 + (t % 3))
        : null;

      pingWindowRef.current = pushPingResult(pingWindowRef.current, pingSucceeded);
      const lossPercent = computePacketLossPercent(pingWindowRef.current);

      if (pingSucceeded) {
        consecutiveFailuresRef.current = 0;
      } else {
        consecutiveFailuresRef.current += 1;
      }

      setPingHistory((prev) => [...prev.slice(-19), pingMs]);

      setNetwork((prev) => {
        const next: NetworkMetrics = {
          ...prev,
          downloadMbps: nextDown,
          uploadMbps: nextUp,
          pingMs,
          packetLossPercent: lossPercent,
          consecutivePingFailures: consecutiveFailuresRef.current,
          isOnline: consecutiveFailuresRef.current < 3,
        };

        const signals = evaluateNetworkAlerts(
          next,
          pingWindowRef.current.length,
          netAlertTrackerRef.current
        );
        for (const sig of signals) {
          pushAlert(sig.level, sig.message, sig.source);
        }

        return next;
      });
    }, 1000);

    return () => window.clearInterval(interval);
  }, [pushAlert]);

  const handleChangeSimulationMode = useCallback(
    (mode: TelemetrySimulationMode) => {
      setSimulationMode(mode);
      simModeRef.current = mode;

      if (mode === 'lowTraffic') {
        setDownloadHistory(LOW_TRAFFIC_BANDWIDTH_DOWN);
        setUploadHistory(LOW_TRAFFIC_BANDWIDTH_UP);
        setNetwork((prev) => ({
          ...prev,
          downloadMbps: 0.42,
          uploadMbps: 0.085,
          pingMs: 14,
          packetLossPercent: 0,
          consecutivePingFailures: 0,
          isOnline: true,
        }));
      } else if (mode === 'thermal') {
        hwTickRef.current += 1;
        const cur = settingsRef.current;
        setHardware((prev) => {
          const next = stepHardwareTelemetry(prev, hwTickRef.current, 'thermal');
          const signals = evaluateHardwareAlerts(next, hwAlertTrackerRef.current, {
            diskWarningPercent: cur.diskWarningThresholdPercent,
            cpuGpuTempWarningCelsius: cur.cpuGpuTempWarningCelsius,
            diskTempCriticalCelsius: cur.diskTempCriticalCelsius,
          });
          for (const sig of signals) {
            pushAlert(sig.level, sig.message, sig.source);
          }
          return next;
        });
      } else if (mode === 'smart') {
        hwTickRef.current += 1;
        const cur = settingsRef.current;
        setHardware((prev) => {
          const next = stepHardwareTelemetry(prev, hwTickRef.current, 'smart');
          const signals = evaluateHardwareAlerts(next, hwAlertTrackerRef.current, {
            diskWarningPercent: cur.diskWarningThresholdPercent,
            cpuGpuTempWarningCelsius: cur.cpuGpuTempWarningCelsius,
            diskTempCriticalCelsius: cur.diskTempCriticalCelsius,
          });
          for (const sig of signals) {
            pushAlert(sig.level, sig.message, sig.source);
          }
          return next;
        });
      } else if (mode === 'packetLoss') {
        // Injecte 3 échecs consécutifs pour valider immédiatement les règles réseau
        for (let i = 0; i < 3; i++) {
          pingWindowRef.current = pushPingResult(pingWindowRef.current, false);
        }
        consecutiveFailuresRef.current = 3;
        const lossPercent = computePacketLossPercent(pingWindowRef.current);
        setPingHistory((prev) => [...prev.slice(-17), null, null, null]);
        setNetwork((prev) => {
          const next: NetworkMetrics = {
            ...prev,
            pingMs: null,
            packetLossPercent: lossPercent,
            consecutivePingFailures: 3,
            isOnline: false,
          };
          const signals = evaluateNetworkAlerts(
            next,
            pingWindowRef.current.length,
            netAlertTrackerRef.current
          );
          for (const sig of signals) {
            pushAlert(sig.level, sig.message, sig.source);
          }
          return next;
        });
      } else {
        // Retour au mode nominal
        pingWindowRef.current = Array(20).fill(true);
        consecutiveFailuresRef.current = 0;
        netAlertTrackerRef.current = createNetworkAlertTracker();
        hwAlertTrackerRef.current.alertedDiskTemp.clear();
        hwAlertTrackerRef.current.alertedDiskSmart.clear();
        hwAlertTrackerRef.current.cpuTempAlertActive = false;
        hwAlertTrackerRef.current.gpuTempAlertActive = false;
        setHardware((prev) => stepHardwareTelemetry(prev, hwTickRef.current + 1, 'normal'));
        setDownloadHistory(INITIAL_BANDWIDTH_DOWN);
        setUploadHistory(INITIAL_BANDWIDTH_UP);
        setPingHistory(INITIAL_PING_HISTORY);
        setNetwork((prev) => ({
          ...prev,
          downloadMbps: 42.6,
          uploadMbps: 11.4,
          pingMs: 14,
          packetLossPercent: 0,
          consecutivePingFailures: 0,
          isOnline: true,
        }));
      }
    },
    [pushAlert]
  );

  const handleGenerateTestAlert = useCallback(() => {
    testAlertCounterRef.current += 1;
    const payload = buildCyclingTestAlertPayload(testAlertCounterRef.current);
    pushAlert(payload.level, payload.message, payload.source);
  }, [pushAlert]);

  const handleRemoveAlert = useCallback((id: string) => {
    setAlerts((prev) => removeAlertFromList(prev, id));
  }, []);

  const handleClearAlerts = useCallback(() => {
    setAlerts([]);
  }, []);

  const handleMinimizeToTray = useCallback(() => {
    setIsMinimizedToTray(true);
    pushAlert(
      'Info',
      'Fenêtre réduite dans la zone de notification Windows (System Tray).',
      'System Tray'
    );
  }, [pushAlert]);

  const handleRestoreFromTray = useCallback(() => {
    setIsMinimizedToTray(false);
    pushAlert('Info', 'Fenêtre restaurée depuis la zone de notification.', 'System Tray');
  }, [pushAlert]);

  const handleDirectZipDownload = useCallback(() => {
    const count = triggerProjectZipDownload();
    pushAlert(
      'Info',
      `Archive MonDashboard.zip générée (${count} fichiers .NET 8 WPF prêts à compiler).`,
      'Export ZIP'
    );
  }, [pushAlert]);

  const handleSaveSettings = useCallback((next: DashboardSettings) => {
    const normalized: DashboardSettings = {
      ...next,
      appearance: normalizeAppearanceSettings(next.appearance),
    };
    setSettings(normalized);
    setLiveAppearance(normalized.appearance);
    settingsRef.current = normalized;
    hwAlertTrackerRef.current.alertedDiskSpace.clear();
    hwAlertTrackerRef.current.alertedDiskTemp.clear();
    hwAlertTrackerRef.current.cpuTempAlertActive = false;
    hwAlertTrackerRef.current.gpuTempAlertActive = false;
    mediaAlertTrackerRef.current.alertedHighUsageDisks.clear();
    try {
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // Stockage local indisponible ignoré
    }
  }, []);

  const applyMediaSnapshotUpdate = useCallback(
    (updater: (prev: MediaServerSnapshot) => MediaServerSnapshot) => {
      if (!settings.enableMediaServer || !settings.mediaServerIp.trim()) {
        return;
      }
      setMediaSnapshot((prev) => {
        const next = updater(prev);
        const signals = evaluateMediaServerAlerts(
          next.status,
          next.remoteDisks,
          settings.mediaServerIp,
          settings.mediaAppUrl,
          mediaAlertTrackerRef.current,
          settings.diskWarningThresholdPercent
        );
        for (const sig of signals) {
          pushAlert(sig.level, sig.message, sig.source);
        }
        return next;
      });
    },
    [
      pushAlert,
      settings.diskWarningThresholdPercent,
      settings.enableMediaServer,
      settings.mediaAppUrl,
      settings.mediaServerIp,
    ]
  );

  const handleRefreshMediaServer = useCallback(() => {
    if (isMediaBusy) return;
    setIsMediaBusy(true);
    window.setTimeout(() => {
      applyMediaSnapshotUpdate((prev) => ({
        ...prev,
        status: prev.status.isOnline
          ? {
              ...prev.status,
              latencyMs: Math.max(1, 2 + (hwTickRef.current % 3)),
              cpuUsage: Math.min(92, Math.max(8, 22 + ((hwTickRef.current * 5) % 16))),
              ramUsagePercent: Math.min(88, Math.max(28, 39 + ((hwTickRef.current * 3) % 8))),
            }
          : prev.status,
        lastUpdated: new Date().toTimeString().slice(0, 8),
      }));
      setIsMediaBusy(false);
    }, 450);
  }, [applyMediaSnapshotUpdate, isMediaBusy]);

  const handleWakeMediaServer = useCallback(
    (packetLength: number) => {
      pushAlert(
        'Info',
        `Paquet magique Wake-on-LAN (${packetLength} octets) envoyé vers ${settings.mediaServerMac} (255.255.255.255:9).`,
        'Serveur Média'
      );
      if (!mediaSnapshot.status.isOnline) {
        setIsMediaBusy(true);
        window.setTimeout(() => {
          const fresh = createInitialMediaServerSnapshot();
          applyMediaSnapshotUpdate(() => ({
            ...fresh,
            status: { ...fresh.status, uptime: '0j 00h 01m' },
            activeStreams: [],
            lastUpdated: new Date().toTimeString().slice(0, 8),
          }));
          setIsMediaBusy(false);
        }, 500);
      }
    },
    [applyMediaSnapshotUpdate, mediaSnapshot.status.isOnline, pushAlert, settings.mediaServerMac]
  );

  const handleExecuteCriticalMediaAction = useCallback(
    (action: CriticalRemoteAction) => {
      setIsMediaBusy(true);
      if (action === 'restartService') {
        pushAlert(
          'Info',
          `Service vidéo « ${settings.videoServiceName} » redémarré via SSH sur ${settings.mediaServerIp}.`,
          'Serveur Média'
        );
        window.setTimeout(() => {
          applyMediaSnapshotUpdate((prev) => ({
            ...prev,
            status: { ...prev.status, isAppResponding: true },
            activeStreams: [],
            lastUpdated: new Date().toTimeString().slice(0, 8),
          }));
          setIsMediaBusy(false);
        }, 450);
      } else if (action === 'restartPc') {
        pushAlert(
          'Warning',
          `Redémarrage envoyé au PC 2 (${settings.mediaServerIp}) — shutdown /r /t 5.`,
          'Serveur Média'
        );
        window.setTimeout(() => {
          applyMediaSnapshotUpdate((prev) => ({
            ...prev,
            status: {
              ...prev.status,
              isOnline: false,
              isAppResponding: false,
              latencyMs: 0,
              cpuUsage: 0,
              ramUsagePercent: 0,
              uptime: 'Redémarrage...',
            },
            activeStreams: [],
            lastUpdated: new Date().toTimeString().slice(0, 8),
          }));
          setIsMediaBusy(false);
        }, 400);
      } else {
        pushAlert(
          'Warning',
          `Extinction propre envoyée au PC 2 (${settings.mediaServerIp}) — shutdown /s /t 5.`,
          'Serveur Média'
        );
        window.setTimeout(() => {
          applyMediaSnapshotUpdate((prev) => ({
            ...prev,
            status: {
              ...prev.status,
              isOnline: false,
              isAppResponding: false,
              latencyMs: 0,
              cpuUsage: 0,
              ramUsagePercent: 0,
              uptime: 'Hors ligne',
            },
            activeStreams: [],
            lastUpdated: new Date().toTimeString().slice(0, 8),
          }));
          setIsMediaBusy(false);
        }, 400);
      }
    },
    [applyMediaSnapshotUpdate, pushAlert, settings.mediaServerIp, settings.videoServiceName]
  );

  const handleToggleIdleStream = useCallback(() => {
    setMediaSnapshot((prev) => {
      if (!prev.status.isOnline) return prev;
      const sample = createInitialMediaServerSnapshot().activeStreams;
      return {
        ...prev,
        activeStreams: prev.activeStreams.length > 0 ? [] : sample,
      };
    });
  }, []);

  const handleSelectTab = (tab: NavTabId) => {
    setActiveTab(tab);
    setIsMobileMenuOpen(false);
    mainScrollRef.current?.scrollTo({ top: 0 });
  };

  if (isMinimizedToTray) {
    return (
      <SystemTrayBar
        alertCount={alerts.length}
        onRestore={handleRestoreFromTray}
        onEmitTrayAlert={() =>
          pushAlert('Info', 'Alerte de test déclenchée depuis le menu System Tray.', 'System Tray')
        }
      />
    );
  }

  return (
    <div
      data-theme={effectiveTheme}
      data-backdrop={liveAppearance.backdropType}
      data-visual-style={liveAppearance.visualStyle}
      data-smooth-animations={liveAppearance.enableSmoothAnimations ? 'true' : 'false'}
      className="mica-canvas flex h-screen w-full flex-col overflow-hidden text-[#F3F4F6]"
    >
      {/* Barre de titre Windows 11 Fluent intégrée */}
      <header className="mica-header flex h-12 shrink-0 items-center justify-between gap-2 border-b border-white/[0.08] bg-[#16181D]/90 px-3 backdrop-blur-md sm:gap-4 sm:px-4">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={() => setIsMobileMenuOpen((v) => !v)}
            aria-label="Ouvrir le menu de navigation"
            aria-expanded={isMobileMenuOpen}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-300 transition-colors hover:bg-white/[0.08] hover:text-white md:hidden focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
          >
            {isMobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
          <div className="flex min-w-0 items-center gap-2 whitespace-nowrap">
            <Monitor className="accent-icon h-4 w-4 shrink-0" aria-hidden="true" />
            <span
              data-testid="app-custom-title"
              className="truncate text-sm font-semibold tracking-tight text-white"
            >
              {liveAppearance.customAppTitle}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 sm:gap-2">
          <button
            type="button"
            onClick={() => setIsCodeModalOpen(true)}
            aria-label={`Code C# (${MON_DASHBOARD_FILES.length} fichiers)`}
            className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-white/[0.1] bg-white/[0.04] px-2 text-xs font-medium text-slate-200 whitespace-nowrap transition-colors hover:bg-white/[0.09] sm:px-3 focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
          >
            <Code2 className="accent-icon h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Code C# ({MON_DASHBOARD_FILES.length})</span>
          </button>

          <button
            type="button"
            onClick={handleDirectZipDownload}
            className="accent-btn inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-white whitespace-nowrap transition-all sm:px-3 focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Exporter .zip</span>
            <span className="sm:hidden">.zip</span>
          </button>

          <button
            type="button"
            onClick={() => setIsAlertPanelOpen((v) => !v)}
            aria-expanded={isAlertPanelOpen}
            aria-label={isAlertPanelOpen ? 'Masquer journal' : `Alertes (${alerts.length})`}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-white/[0.1] bg-white/[0.04] px-2 text-xs font-medium text-slate-200 whitespace-nowrap transition-colors hover:bg-white/[0.09] sm:px-3 focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
          >
            <Bell className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden md:inline">
              {isAlertPanelOpen ? 'Masquer journal' : `Alertes (${alerts.length})`}
            </span>
            <span className="font-mono tabular-nums md:hidden">{alerts.length}</span>
          </button>

          <button
            type="button"
            onClick={handleMinimizeToTray}
            aria-label="Réduire dans la zone de notification (System Tray)"
            title="Réduire dans la zone de notification (System Tray)"
            className="flex h-8 w-8 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-white/[0.08] hover:text-white focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
          >
            <Minus className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Corps principal : NavigationView gauche + Contenu central + Journal rétractable droite */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {isMobileMenuOpen ? (
          <div
            className="fixed inset-0 top-12 z-30 bg-black/60 md:hidden"
            onClick={() => setIsMobileMenuOpen(false)}
          />
        ) : null}

        <nav
          aria-label="Navigation principale"
          className={`mica-pane fixed inset-y-0 top-12 left-0 z-40 flex w-60 shrink-0 flex-col justify-between border-r border-white/[0.08] p-3 transition-transform duration-200 md:static md:translate-x-0 ${
            isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          <ul className="space-y-1">
            {PRIMARY_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => handleSelectTab(item.id)}
                    className={`relative flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-[#60CDFF] ${
                      isActive
                        ? 'bg-white/[0.08] text-white'
                        : 'text-slate-300 hover:bg-white/[0.05] hover:text-white'
                    }`}
                  >
                    {isActive ? (
                      <span
                        aria-hidden="true"
                        className="accent-indicator absolute top-1/2 left-0.5 h-4 w-[3px] -translate-y-1/2 rounded-full"
                      />
                    ) : null}
                    <Icon
                      className={`h-4 w-4 shrink-0 ${isActive ? 'accent-icon' : 'text-slate-400'}`}
                      aria-hidden="true"
                    />
                    <span>{item.label}</span>
                  </button>
                </li>
              );
            })}
          </ul>

          <div className="border-t border-white/[0.07] pt-3">
            <button
              type="button"
              aria-current={activeTab === 'settings' ? 'page' : undefined}
              onClick={() => handleSelectTab('settings')}
              className={`relative flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-[#60CDFF] ${
                activeTab === 'settings'
                  ? 'bg-white/[0.08] text-white'
                  : 'text-slate-300 hover:bg-white/[0.05] hover:text-white'
              }`}
            >
              {activeTab === 'settings' ? (
                <span
                  aria-hidden="true"
                  className="accent-indicator absolute top-1/2 left-0.5 h-4 w-[3px] -translate-y-1/2 rounded-full"
                />
              ) : null}
              <Settings
                className={`h-4 w-4 shrink-0 ${
                  activeTab === 'settings' ? 'accent-icon' : 'text-slate-400'
                }`}
                aria-hidden="true"
              />
              <span>Paramètres</span>
            </button>
          </div>
        </nav>

        <main
          ref={mainScrollRef}
          className="min-w-0 flex-1 overflow-y-auto px-5 py-6 sm:px-7 sm:py-6"
        >
          <div key={activeTab} className="page-transition-enter">
            {activeTab === 'overview' && (
              <OverviewPage
                settings={settings}
                appearance={liveAppearance}
                hardware={hardware}
                network={network}
                downloadHistory={downloadHistory}
                uploadHistory={uploadHistory}
                pingHistory={pingHistory}
                simulationMode={simulationMode}
                onChangeSimulationMode={handleChangeSimulationMode}
                onOpenCodeExplorer={() => setIsCodeModalOpen(true)}
              />
            )}
            {activeTab === 'apps' && <AppsPageView onAddAlert={pushAlert} />}
            {activeTab === 'media' && (
              <MediaServerPageView
                settings={settings}
                snapshot={mediaSnapshot}
                isBusy={isMediaBusy}
                onRefresh={handleRefreshMediaServer}
                onWakeServer={handleWakeMediaServer}
                onExecuteCriticalAction={handleExecuteCriticalMediaAction}
                onToggleIdleStream={handleToggleIdleStream}
                onOpenSettings={() => handleSelectTab('settings')}
                onAddAlert={pushAlert}
              />
            )}
            {activeTab === 'routines' && <RoutinesPageView onAddAlert={pushAlert} />}
            {activeTab === 'settings' && (
              <SettingsPageView
                settings={settings}
                liveAppearance={liveAppearance}
                onSaveSettings={handleSaveSettings}
                onLiveAppearanceChange={setLiveAppearance}
                onGenerateTestAlert={handleGenerateTestAlert}
                onAddAlert={pushAlert}
              />
            )}
          </div>
        </main>

        {isAlertPanelOpen ? (
          <>
            <div
              className="fixed inset-0 top-12 z-20 bg-black/60 lg:hidden"
              onClick={() => setIsAlertPanelOpen(false)}
            />
            <div className="fixed inset-y-0 top-12 right-0 z-30 flex w-full max-w-[356px] lg:static lg:max-w-none lg:w-auto">
              <AlertJournalPanel
                alerts={alerts}
                activeFilter={alertFilter}
                onFilterChange={setAlertFilter}
                onRemoveAlert={handleRemoveAlert}
                onClearAlerts={handleClearAlerts}
                onClose={() => setIsAlertPanelOpen(false)}
              />
            </div>
          </>
        ) : null}
      </div>

      <CodeExplorerModal
        isOpen={isCodeModalOpen}
        onClose={() => setIsCodeModalOpen(false)}
        onZipDownloaded={(count) =>
          pushAlert(
            'Info',
            `Archive MonDashboard.zip téléchargée (${count} fichiers prêts à compiler).`,
            'Export ZIP'
          )
        }
      />

      {/* Notification système Windows simulée (Warning / Critical si activée dans Paramètres) */}
      {windowsToast ? (
        <aside
          role="status"
          aria-label="Notification système Windows"
          className={`fixed bottom-4 left-4 z-50 flex max-w-sm items-start gap-3 rounded-xl border px-4 py-3 shadow-2xl backdrop-blur-md ${
            windowsToast.level === 'Critical'
              ? 'border-red-500/40 bg-[#251417]/95 text-red-100'
              : 'border-amber-500/40 bg-[#241C11]/95 text-amber-100'
          }`}
        >
          <Bell
            className={`mt-0.5 h-4 w-4 shrink-0 ${
              windowsToast.level === 'Critical' ? 'text-red-400' : 'text-amber-400'
            }`}
            aria-hidden="true"
          />
          <div className="min-w-0 flex-1 text-xs">
            <p className="font-semibold text-white">
              Notification Windows · {windowsToast.source}
            </p>
            <p className="mt-0.5 text-slate-300">{windowsToast.message}</p>
          </div>
          <button
            type="button"
            onClick={() => setWindowsToast(null)}
            aria-label="Fermer la notification Windows"
            className="rounded p-0.5 text-slate-400 hover:bg-white/[0.08] hover:text-white"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </aside>
      ) : null}
    </div>
  );
}
