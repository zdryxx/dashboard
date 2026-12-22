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
export type StartupPageKey = 'Overview' | 'Apps' | 'MediaServer' | 'Routines';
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
  const startupPage: StartupPageKey =
    src.startupPage === 'Overview' ||
    src.startupPage === 'Apps' ||
    src.startupPage === 'MediaServer' ||
    src.startupPage === 'Routines'
      ? src.startupPage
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
  };
}

export function resolveStartupTab(
  startupPage: StartupPageKey
): 'overview' | 'apps' | 'media' | 'routines' {
  switch (startupPage) {
    case 'Apps':
      return 'apps';
    case 'MediaServer':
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
  mediaRefreshSeconds: number;

  // Serveur Média (PC 2)
  enableMediaServer: boolean;
  mediaServerIp: string;
  mediaServerMac: string;
  mediaAppUrl: string;
  mediaApiKey: string;
  sshUsername: string;
  sshPassword: string;
  videoServiceName: string;
  moviesFolderPath: string;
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
  mediaRefreshSeconds: 15,
  enableMediaServer: false,
  mediaServerIp: '',
  mediaServerMac: '',
  mediaAppUrl: '',
  mediaApiKey: '',
  sshUsername: '',
  sshPassword: '',
  videoServiceName: '',
  moviesFolderPath: '',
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

const IPV4_REGEX =
  /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const MAC_REGEX = /^([0-9A-Fa-f]{2}[:-]){5}([0-9A-Fa-f]{2})$/;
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

  if (settings.mediaRefreshSeconds < 5 || settings.mediaRefreshSeconds > 120) {
    return {
      valid: false,
      error: "L'intervalle Serveur Média doit être compris entre 5 et 120 secondes.",
    };
  }

  const ip = settings.mediaServerIp.trim();
  const mac = settings.mediaServerMac.trim();

  if (settings.enableMediaServer) {
    if (!ip) {
      return {
        valid: false,
        error: "L'adresse IP du serveur média est obligatoire lorsque la surveillance est activée.",
      };
    }
    if (!IPV4_REGEX.test(ip)) {
      return { valid: false, error: "Format d'adresse IPv4 invalide (ex. 192.168.1.50)." };
    }
    if (!mac) {
      return {
        valid: false,
        error: "L'adresse MAC Wake-on-LAN est obligatoire lorsque la surveillance est activée.",
      };
    }
    if (!MAC_REGEX.test(mac)) {
      return { valid: false, error: "Format d'adresse MAC invalide (ex. AA:BB:CC:DD:EE:FF)." };
    }
  } else {
    if (ip && !IPV4_REGEX.test(ip)) {
      return { valid: false, error: "Format d'adresse IPv4 invalide (ex. 192.168.1.50)." };
    }
    if (mac && !MAC_REGEX.test(mac)) {
      return { valid: false, error: "Format d'adresse MAC invalide (ex. AA:BB:CC:DD:EE:FF)." };
    }
  }

  const appUrl = settings.mediaAppUrl.trim();
  if (appUrl) {
    try {
      const parsed = new URL(appUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return {
          valid: false,
          error: "L'URL de l'application média doit commencer par http:// ou https://.",
        };
      }
    } catch {
      return {
        valid: false,
        error: "Format d'URL de l'application média invalide (ex. http://192.168.1.50:8096).",
      };
    }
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

export function formatDpapiPreview(secret: string): string {
  if (!secret) {
    return '';
  }
  const encoded = Array.from(secret)
    .map((ch, idx) => ((ch.charCodeAt(0) ^ (0x5a + idx * 7)) & 0xff).toString(16).padStart(2, '0'))
    .join('');
  return `dpapi:AQAAANCMnd8BFdERjHoAwE${encoded.slice(0, 24)}==`;
}

export interface MediaConnectionTestResult {
  pingSuccess: boolean;
  pingLatencyMs: number;
  sshSuccess: boolean;
  summary: string;
}

export function simulateMediaConnectionTest(
  settings: DashboardSettings
): MediaConnectionTestResult {
  const ip = settings.mediaServerIp.trim();
  if (!IPV4_REGEX.test(ip)) {
    return {
      pingSuccess: false,
      pingLatencyMs: 0,
      sshSuccess: false,
      summary: `Échec du ping : adresse IPv4 invalide (${ip || 'vide'}).`,
    };
  }

  const latencyMs = ip.endsWith('.50') ? 2 : 4;
  if (!settings.sshUsername.trim() || !settings.sshPassword) {
    return {
      pingSuccess: true,
      pingLatencyMs: latencyMs,
      sshSuccess: false,
      summary: `Ping OK (${latencyMs} ms), mais l'utilisateur ou le mot de passe OpenSSH est manquant.`,
    };
  }

  return {
    pingSuccess: true,
    pingLatencyMs: latencyMs,
    sshSuccess: true,
    summary: `Connexion réussie — Ping OK (${latencyMs} ms) et OpenSSH authentifié (${settings.sshUsername.trim()}@${ip}).`,
  };
}
