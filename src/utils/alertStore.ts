export type AlertLevel = 'Info' | 'Warning' | 'Critical';
export type AlertFilter = 'All' | AlertLevel;

export interface AlertItem {
  id: string;
  timestamp: Date;
  formattedTimestamp: string;
  level: AlertLevel;
  source: string;
  message: string;
}

export type ThemeMode = 'Dark' | 'Light' | 'System';
export type BackdropType = 'Mica' | 'Acrylic' | 'None';
export type StartupPageKey = 'Overview' | 'Apps' | 'Supervision' | 'Routines';
export type VisualStyle = 'Windows11' | 'Futuristic';

export interface AccentColorSwatch {
  name: string;
  hex: string;
}

export const ACCENT_COLOR_PALETTE: AccentColorSwatch[] = [
  { name: 'Bleu', hex: '#0078D4' },
  { name: 'Cyan', hex: '#06B6D4' },
  { name: 'Émeraude', hex: '#10B981' },
  { name: 'Violet', hex: '#8B5CF6' },
  { name: 'Rose', hex: '#EC4899' },
  { name: 'Rouge', hex: '#EF4444' },
  { name: 'Orange', hex: '#F97316' },
  { name: 'Or', hex: '#EAB308' },
];

export interface AppearanceSettings {
  visualStyle: VisualStyle;
  enableSmoothAnimations: boolean;
  customAppTitle: string;
  themeMode: ThemeMode;
  backdropType: BackdropType;
  useSystemAccentColor: boolean;
  accentColorHex: string;
  startupPage: StartupPageKey;
  compactMode: boolean;
  showCpuCard: boolean;
  showRamCard: boolean;
  showGpuCard: boolean;
  showNetworkCard: boolean;
  showLatencyCard: boolean;
  showStorageCard: boolean;
  showSupervisionCard: boolean;
}

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  visualStyle: 'Windows11',
  enableSmoothAnimations: true,
  customAppTitle: 'MonDashboard',
  themeMode: 'Dark',
  backdropType: 'Mica',
  useSystemAccentColor: false,
  accentColorHex: '#0078D4',
  startupPage: 'Overview',
  compactMode: false,
  showCpuCard: true,
  showRamCard: true,
  showGpuCard: true,
  showNetworkCard: true,
  showLatencyCard: true,
  showStorageCard: true,
  showSupervisionCard: true,
};

const HEX_COLOR_REGEX = /^#[0-9A-Fa-f]{6}$/;

export function normalizeAppearanceSettings(
  input?: Partial<AppearanceSettings> | null
): AppearanceSettings {
  const src = input ?? {};
  const visualStyle: VisualStyle =
    src.visualStyle === 'Futuristic' ? 'Futuristic' : DEFAULT_APPEARANCE.visualStyle;
  const title = (src.customAppTitle ?? '').trim() || DEFAULT_APPEARANCE.customAppTitle;
  const themeMode: ThemeMode =
    src.themeMode === 'Dark' || src.themeMode === 'Light' || src.themeMode === 'System'
      ? src.themeMode
      : DEFAULT_APPEARANCE.themeMode;
  const backdropType: BackdropType =
    src.backdropType === 'Mica' || src.backdropType === 'Acrylic' || src.backdropType === 'None'
      ? src.backdropType
      : DEFAULT_APPEARANCE.backdropType;
  const rawStartup = src.startupPage as string | undefined;
  const startupPage: StartupPageKey =
    rawStartup === 'Overview' ||
    rawStartup === 'Apps' ||
    rawStartup === 'Supervision' ||
    rawStartup === 'Routines'
      ? rawStartup
      : rawStartup === 'MediaServer'
        ? 'Supervision'
        : DEFAULT_APPEARANCE.startupPage;
  const rawHex = (src.accentColorHex ?? '').trim();
  const accentColorHex = HEX_COLOR_REGEX.test(rawHex)
    ? rawHex.toUpperCase()
    : DEFAULT_APPEARANCE.accentColorHex;

  return {
    visualStyle,
    enableSmoothAnimations: src.enableSmoothAnimations ?? true,
    customAppTitle: title,
    themeMode,
    backdropType,
    useSystemAccentColor: Boolean(src.useSystemAccentColor),
    accentColorHex,
    startupPage,
    compactMode: Boolean(src.compactMode),
    showCpuCard: src.showCpuCard ?? true,
    showRamCard: src.showRamCard ?? true,
    showGpuCard: src.showGpuCard ?? true,
    showNetworkCard: src.showNetworkCard ?? true,
    showLatencyCard: src.showLatencyCard ?? true,
    showStorageCard: src.showStorageCard ?? true,
    showSupervisionCard: src.showSupervisionCard ?? true,
  };
}

export function resolveStartupTab(
  startupPage: StartupPageKey
): 'overview' | 'apps' | 'media' | 'routines' {
  switch (startupPage) {
    case 'Apps':
      return 'apps';
    case 'Supervision':
      return 'media';
    case 'Routines':
      return 'routines';
    default:
      return 'overview';
  }
}

export function resolveEffectiveTheme(
  themeMode: ThemeMode,
  systemPrefersDark: boolean
): 'dark' | 'light' {
  if (themeMode === 'Light') return 'light';
  if (themeMode === 'Dark') return 'dark';
  return systemPrefersDark ? 'dark' : 'light';
}

export interface DashboardSettings {
  // Personnalisation & Apparence
  appearance: AppearanceSettings;

  // Général & Démarrage
  startWithWindows: boolean;
  startMinimizedToTray: boolean;
  minimizeToTrayOnClose: boolean;
  enableWindowsNotifications: boolean;
  checkUpdatesOnStartup: boolean;

  // Monitoring & Seuils d'alerte
  diskWarningThresholdPercent: number;
  cpuGpuTempWarningCelsius: number;
  diskTempCriticalCelsius: number;
  pingTargetHost: string;
  hardwareRefreshSeconds: number;

  // Supervision (Uptime Kuma léger)
  uptimeCheckIntervalSeconds: number;
  notifyOnMonitorDown: boolean;
}

export const DEFAULT_SETTINGS: DashboardSettings = {
  appearance: { ...DEFAULT_APPEARANCE },
  startWithWindows: false,
  startMinimizedToTray: false,
  minimizeToTrayOnClose: true,
  enableWindowsNotifications: true,
  checkUpdatesOnStartup: true,
  diskWarningThresholdPercent: 85,
  cpuGpuTempWarningCelsius: 85,
  diskTempCriticalCelsius: 55,
  pingTargetHost: '1.1.1.1',
  hardwareRefreshSeconds: 2,
  uptimeCheckIntervalSeconds: 30,
  notifyOnMonitorDown: true,
};

export const MAX_ALERT_HISTORY = 200;

export function formatTimestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function getLevelLabel(level: AlertLevel): string {
  switch (level) {
    case 'Info':
      return 'Info';
    case 'Warning':
      return 'Avertissement';
    case 'Critical':
      return 'Critique';
  }
}

let alertSequence = 0;

export function createAlert(
  level: AlertLevel,
  message: string,
  source = 'Système',
  now: Date = new Date()
): AlertItem | null {
  const trimmedMessage = message.trim();
  if (!trimmedMessage) {
    return null;
  }

  alertSequence += 1;
  return {
    id: `alert-${now.getTime()}-${alertSequence}`,
    timestamp: now,
    formattedTimestamp: formatTimestamp(now),
    level,
    source: source.trim() || 'Système',
    message: trimmedMessage,
  };
}

export function addAlertToList(
  current: AlertItem[],
  item: AlertItem | null,
  maxItems: number = MAX_ALERT_HISTORY
): AlertItem[] {
  if (!item) {
    return current;
  }
  const next = [item, ...current];
  return next.length > maxItems ? next.slice(0, maxItems) : next;
}

export function removeAlertFromList(current: AlertItem[], id: string): AlertItem[] {
  return current.filter((item) => item.id !== id);
}

export function filterAlerts(alerts: AlertItem[], filter: AlertFilter): AlertItem[] {
  if (filter === 'All') {
    return alerts;
  }
  return alerts.filter((item) => item.level === filter);
}

export function countAlertsByLevel(alerts: AlertItem[]): Record<AlertLevel, number> {
  return alerts.reduce<Record<AlertLevel, number>>(
    (acc, item) => {
      acc[item.level] += 1;
      return acc;
    },
    { Info: 0, Warning: 0, Critical: 0 }
  );
}

export function buildCyclingTestAlertPayload(counter: number): {
  level: AlertLevel;
  source: string;
  message: string;
} {
  const index = Math.abs(counter - 1) % 3;
  if (index === 0) {
    return {
      level: 'Info',
      source: 'Maintenance',
      message: `Test notification #${counter} — Journal des alertes opérationnel.`,
    };
  }
  if (index === 1) {
    return {
      level: 'Warning',
      source: 'Maintenance',
      message: `Test notification #${counter} — Latence réseau simulée élevée (84 ms).`,
    };
  }
  return {
    level: 'Critical',
    source: 'Maintenance',
    message: `Test notification #${counter} — Seuil thermique simulé dépassé (CPU 91 °C / NVMe 62 °C).`,
  };
}

export interface SettingsValidationResult {
  valid: boolean;
  error?: string;
}

const HOSTNAME_REGEX = /^[a-zA-Z0-9.-]{1,253}$/;

export function validateSettings(settings: DashboardSettings): SettingsValidationResult {
  const pingHost = settings.pingTargetHost.trim();
  if (!pingHost || !HOSTNAME_REGEX.test(pingHost)) {
    return {
      valid: false,
      error: "L'hôte cible de ping est invalide (ex. 1.1.1.1 ou eu.valorant.com).",
    };
  }

  if (
    settings.diskWarningThresholdPercent < 50 ||
    settings.diskWarningThresholdPercent > 99
  ) {
    return {
      valid: false,
      error: "Le seuil d'alerte disque doit être compris entre 50 % et 99 %.",
    };
  }

  if (
    settings.cpuGpuTempWarningCelsius < 55 ||
    settings.cpuGpuTempWarningCelsius > 105
  ) {
    return {
      valid: false,
      error: 'Le seuil température CPU/GPU doit être compris entre 55 °C et 105 °C.',
    };
  }

  if (
    settings.diskTempCriticalCelsius < 40 ||
    settings.diskTempCriticalCelsius > 80
  ) {
    return {
      valid: false,
      error: 'Le seuil critique disque SMART doit être compris entre 40 °C et 80 °C.',
    };
  }

  if (settings.hardwareRefreshSeconds < 1 || settings.hardwareRefreshSeconds > 30) {
    return {
      valid: false,
      error: "L'intervalle matériel doit être compris entre 1 et 30 secondes.",
    };
  }

  if (
    settings.uptimeCheckIntervalSeconds < 5 ||
    settings.uptimeCheckIntervalSeconds > 300
  ) {
    return {
      valid: false,
      error: "L'intervalle de supervision doit être compris entre 5 et 300 secondes.",
    };
  }

  return { valid: true };
}

export function buildSchtasksCommand(
  startWithWindows: boolean,
  startMinimizedToTray: boolean
): string {
  if (!startWithWindows) {
    return 'schtasks.exe /Delete /TN "MonDashboard_AutoStart" /F';
  }
  const args = startMinimizedToTray
    ? '\\"C:\\Program Files\\MonDashboard\\MonDashboard.exe\\" --minimized'
    : '\\"C:\\Program Files\\MonDashboard\\MonDashboard.exe\\"';
  return `schtasks.exe /Create /TN "MonDashboard_AutoStart" /TR "${args}" /SC ONLOGON /RL HIGHEST /F`;
}
