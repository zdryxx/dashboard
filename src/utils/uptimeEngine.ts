import { AlertLevel } from './alertStore';

export type CheckStatus = 'Pending' | 'Up' | 'Degraded' | 'Down';
export type MonitorType = 'Http' | 'HealthApi' | 'Ping' | 'Tcp';

export interface HealthDetailItem {
  name: string;
  status: string;
  isHealthy: boolean;
  isDegraded: boolean;
}

export interface MonitorHistoryEntry {
  checkedAt: string;
  status: CheckStatus;
  latencyMs: number;
  badge: string;
}

export interface MonitorItemState {
  id: string;
  name: string;
  type: MonitorType;
  target: string;
  intervalSeconds: number;
  optionalMacAddress?: string;
  notifyOnDown: boolean;
  status: CheckStatus;
  latencyMs: number;
  statusBadge: string;
  healthSummary: string;
  healthDetails: HealthDetailItem[];
  lastChecked: string;
  uptimePercent: number;
  history: MonitorHistoryEntry[];
}

export interface MonitorDraft {
  name: string;
  type: MonitorType;
  target: string;
  optionalMacAddress?: string;
  intervalSeconds?: number;
  notifyOnDown?: boolean;
}

export interface MonitorAlertSignal {
  level: AlertLevel;
  source: string;
  message: string;
}

export interface HealthParseResult {
  status: CheckStatus;
  statusBadge: string;
  healthSummary: string;
  healthDetails: HealthDetailItem[];
}

export const HISTORY_SLOTS = 30;

const MAC_REGEX = /^([0-9A-Fa-f]{2}[:-]){5}([0-9A-Fa-f]{2})$/;
const HOSTNAME_REGEX = /^[a-zA-Z0-9.-]{1,253}$/;

export function formatTimeShort(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function getMonitorTypeLabel(type: MonitorType): string {
  switch (type) {
    case 'Http':
      return 'Site Web (HTTP/HTTPS)';
    case 'HealthApi':
      return 'API Health (/api/health)';
    case 'Ping':
      return 'PC / Appareil (Ping)';
    case 'Tcp':
      return 'Port TCP';
  }
}

export function getTargetPlaceholder(type: MonitorType): string {
  switch (type) {
    case 'Http':
      return 'https://monsite.fr';
    case 'HealthApi':
      return 'https://monsite.fr/api/health';
    case 'Ping':
      return '192.168.1.50';
    case 'Tcp':
      return '192.168.1.50:5432';
  }
}

export function calculateUptimePercent(history: MonitorHistoryEntry[]): number {
  const checked = history.filter((entry) => entry.status !== 'Pending');
  if (checked.length === 0) return 100;
  const online = checked.filter(
    (entry) => entry.status === 'Up' || entry.status === 'Degraded'
  ).length;
  return Number(((online / checked.length) * 100).toFixed(1));
}

export function resolveBrowserUrl(target: string, type: MonitorType): string | null {
  if (type !== 'Http' && type !== 'HealthApi') return null;
  const trimmed = target.trim();
  if (!trimmed) return null;

  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;

    if (type === 'HealthApi') {
      const normalizedPath = parsed.pathname.replace(/\/+$/, '').toLowerCase();
      if (
        normalizedPath.endsWith('/api/health') ||
        normalizedPath.endsWith('/health') ||
        normalizedPath.endsWith('/healthz')
      ) {
        return `${parsed.protocol}//${parsed.host}/`;
      }
    }

    return parsed.toString();
  } catch {
    return null;
  }
}

export function parseMacAddress(mac: string): number[] | null {
  const trimmed = mac.trim();
  if (!MAC_REGEX.test(trimmed)) return null;
  const parts = trimmed.split(/[:-]/);
  if (parts.length !== 6) return null;
  const bytes = parts.map((part) => Number.parseInt(part, 16));
  if (bytes.some((value) => Number.isNaN(value) || value < 0 || value > 255)) return null;
  return bytes;
}

export function buildWolMagicPacket(mac: string): Uint8Array | null {
  const macBytes = parseMacAddress(mac);
  if (!macBytes) return null;
  const packet = new Uint8Array(102);
  for (let i = 0; i < 6; i++) {
    packet[i] = 0xff;
  }
  for (let repeat = 0; repeat < 16; repeat++) {
    for (let j = 0; j < 6; j++) {
      packet[6 + repeat * 6 + j] = macBytes[j];
    }
  }
  return packet;
}

export function validateMonitorDraft(draft: MonitorDraft): { valid: boolean; error?: string } {
  const name = draft.name.trim();
  if (!name) {
    return { valid: false, error: 'Le nom de la cible est obligatoire.' };
  }

  const target = draft.target.trim();
  if (!target) {
    return { valid: false, error: 'La cible (URL, IP ou hôte:port) est obligatoire.' };
  }

  if (draft.type === 'Http' || draft.type === 'HealthApi') {
    const withProto = /^https?:\/\//i.test(target) ? target : `https://${target}`;
    try {
      const parsed = new URL(withProto);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return { valid: false, error: "L'URL doit utiliser http:// ou https://." };
      }
    } catch {
      return {
        valid: false,
        error: `Format d'URL invalide (ex. ${getTargetPlaceholder(draft.type)}).`,
      };
    }
  } else if (draft.type === 'Ping') {
    if (!HOSTNAME_REGEX.test(target)) {
      return { valid: false, error: 'Adresse IP ou nom d’hôte invalide (ex. 192.168.1.50).' };
    }
    const mac = (draft.optionalMacAddress ?? '').trim();
    if (mac && !parseMacAddress(mac)) {
      return {
        valid: false,
        error: "Format d'adresse MAC invalide (ex. AA:BB:CC:DD:EE:FF).",
      };
    }
  } else if (draft.type === 'Tcp') {
    const lastColon = target.lastIndexOf(':');
    if (lastColon <= 0 || lastColon >= target.length - 1) {
      return { valid: false, error: 'Format TCP requis : hôte:port (ex. 192.168.1.50:5432).' };
    }
    const host = target.slice(0, lastColon).trim();
    const portNum = Number.parseInt(target.slice(lastColon + 1).trim(), 10);
    if (!HOSTNAME_REGEX.test(host) || Number.isNaN(portNum) || portNum < 1 || portNum > 65535) {
      return {
        valid: false,
        error: 'Hôte ou port TCP invalide (port entre 1 et 65535).',
      };
    }
  }

  return { valid: true };
}

function classifyHealthToken(token?: string | null): 'up' | 'degraded' | 'down' | 'unknown' {
  const norm = (token ?? '').trim().toLowerCase();
  if (!norm) return 'unknown';
  if (['ok', 'healthy', 'up', 'pass', 'passed', 'online', 'ready', 'alive', 'true'].includes(norm)) {
    return 'up';
  }
  if (['degraded', 'warn', 'warning', 'partial', 'slow'].includes(norm)) {
    return 'degraded';
  }
  if (['down', 'unhealthy', 'error', 'fail', 'failed', 'critical', 'offline', 'false'].includes(norm)) {
    return 'down';
  }
  return 'unknown';
}

function formatUptimeValue(raw: unknown): string {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
    const totalSec = Math.floor(raw);
    const days = Math.floor(totalSec / 86400);
    const hours = Math.floor((totalSec % 86400) / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    if (days > 0) return `Uptime ${days}j ${hours}h`;
    if (hours > 0) return `Uptime ${hours}h ${mins}m`;
    return `Uptime ${mins}m`;
  }
  if (typeof raw === 'string' && raw.trim()) {
    const t = raw.trim();
    return /^uptime/i.test(t) ? t : `Uptime ${t}`;
  }
  return '';
}

function pickStringProperty(obj: Record<string, unknown>, keys: string[]): string {
  const lowerMap = new Map<string, unknown>();
  for (const [k, v] of Object.entries(obj)) {
    lowerMap.set(k.toLowerCase(), v);
  }
  for (const key of keys) {
    const value = lowerMap.get(key.toLowerCase());
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'boolean') return value ? 'true' : 'false';
  }
  return '';
}

function pickProperty(obj: Record<string, unknown>, keys: string[]): unknown {
  const lowerMap = new Map<string, unknown>();
  for (const [k, v] of Object.entries(obj)) {
    lowerMap.set(k.toLowerCase(), v);
  }
  for (const key of keys) {
    if (lowerMap.has(key.toLowerCase())) {
      return lowerMap.get(key.toLowerCase());
    }
  }
  return undefined;
}

function extractHealthDetails(obj: Record<string, unknown>): HealthDetailItem[] {
  const container = pickProperty(obj, ['checks', 'services', 'components', 'details', 'dependencies']);
  if (!container || typeof container !== 'object') return [];

  const details: HealthDetailItem[] = [];

  if (Array.isArray(container)) {
    for (const entry of container) {
      if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
        const rec = entry as Record<string, unknown>;
        const name = pickStringProperty(rec, ['name', 'service', 'component', 'id']) || 'Check';
        const statusStr = pickStringProperty(rec, ['status', 'state', 'health']) || 'OK';
        const kind = classifyHealthToken(statusStr);
        details.push({
          name,
          status: statusStr,
          isHealthy: kind === 'up' || kind === 'unknown',
          isDegraded: kind === 'degraded',
        });
      }
    }
    return details;
  }

  for (const [key, value] of Object.entries(container as Record<string, unknown>)) {
    let statusStr = '';
    if (typeof value === 'string') {
      statusStr = value.trim();
    } else if (typeof value === 'boolean') {
      statusStr = value ? 'OK' : 'DOWN';
    } else if (value && typeof value === 'object' && !Array.isArray(value)) {
      const rec = value as Record<string, unknown>;
      statusStr =
        pickStringProperty(rec, ['status', 'state', 'health', 'message']) || 'OK';
    } else if (value != null) {
      statusStr = String(value);
    }

    if (!statusStr) continue;
    const kind = classifyHealthToken(statusStr);
    details.push({
      name: key,
      status: statusStr,
      isHealthy: kind === 'up' || kind === 'unknown',
      isDegraded: kind === 'degraded',
    });
  }

  return details;
}

/**
 * Miroir exact du parseur tolérant C# (UptimeService.ParseHealthApiPayload) :
 * ne lance jamais d'exception, supporte JSON structuré ou texte brut ("OK", "healthy").
 */
export function parseHealthApiPayload(
  httpStatusCode: number,
  rawBody: string
): HealthParseResult {
  const isHttpSuccess = httpStatusCode >= 200 && httpStatusCode < 300;
  const trimmed = (rawBody ?? '').trim();

  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const root = parsed as Record<string, unknown>;
        const rawStatus = pickStringProperty(root, ['status', 'state', 'health']);
        const tokenClass = classifyHealthToken(rawStatus);

        const version = pickStringProperty(root, ['version', 'appVersion', 'build']);
        const uptime = formatUptimeValue(pickProperty(root, ['uptime', 'uptimeSeconds', 'uptime_seconds']));
        const message = pickStringProperty(root, ['message', 'detail', 'error', 'summary']);
        const details = extractHealthDetails(root);

        let status: CheckStatus;
        if (!isHttpSuccess) {
          status = tokenClass === 'degraded' ? 'Degraded' : 'Down';
        } else if (tokenClass === 'down') {
          status = 'Down';
        } else if (tokenClass === 'degraded') {
          status = 'Degraded';
        } else if (details.some((d) => !d.isHealthy && !d.isDegraded)) {
          status = 'Degraded';
        } else if (details.some((d) => d.isDegraded)) {
          status = 'Degraded';
        } else {
          status = 'Up';
        }

        const badge =
          status === 'Up'
            ? rawStatus
              ? rawStatus[0].toUpperCase() + rawStatus.slice(1)
              : 'Healthy'
            : status === 'Degraded'
              ? rawStatus
                ? rawStatus[0].toUpperCase() + rawStatus.slice(1)
                : 'Degraded'
              : rawStatus
                ? `${httpStatusCode} · ${rawStatus}`
                : `${httpStatusCode} Down`;

        const summaryParts: string[] = [];
        if (version) {
          summaryParts.push(version.startsWith('v') || version.startsWith('V') ? version : `v${version}`);
        }
        if (uptime) {
          summaryParts.push(uptime);
        }
        if (message) {
          summaryParts.push(message);
        } else if (details.length > 0) {
          const preview = details
            .slice(0, 2)
            .map((d) => `${d.name} ${d.status}`)
            .join(' · ');
          if (preview) summaryParts.push(preview);
        }

        return {
          status,
          statusBadge: badge,
          healthSummary: summaryParts.join(' · '),
          healthDetails: details,
        };
      }
    } catch {
      // Fallback texte brut sans exception
    }
  }

  // Fallback texte brut ("OK", "healthy", "degraded", etc.)
  const textClass = classifyHealthToken(trimmed);
  if (!isHttpSuccess) {
    return {
      status: textClass === 'degraded' ? 'Degraded' : 'Down',
      statusBadge: `${httpStatusCode} Erreur`,
      healthSummary: trimmed.slice(0, 90),
      healthDetails: [],
    };
  }

  if (textClass === 'down') {
    return {
      status: 'Down',
      statusBadge: trimmed.slice(0, 28) || 'Down',
      healthSummary: trimmed.slice(0, 90),
      healthDetails: [],
    };
  }

  if (textClass === 'degraded') {
    return {
      status: 'Degraded',
      statusBadge: 'Degraded',
      healthSummary: trimmed.slice(0, 90),
      healthDetails: [],
    };
  }

  return {
    status: 'Up',
    statusBadge: trimmed && trimmed.length <= 20 ? trimmed : `${httpStatusCode} OK`,
    healthSummary: trimmed && trimmed.length > 20 ? trimmed.slice(0, 90) : '',
    healthDetails: [],
  };
}

export function evaluateMonitorTransitionAlert(
  monitor: Pick<MonitorItemState, 'name' | 'target' | 'notifyOnDown'>,
  previousStatus: CheckStatus,
  nextStatus: CheckStatus,
  statusBadge: string,
  healthSummary: string,
  globalNotifyEnabled: boolean
): MonitorAlertSignal | null {
  if (!globalNotifyEnabled || !monitor.notifyOnDown) return null;
  if (previousStatus === nextStatus) return null;
  if (previousStatus === 'Pending' && nextStatus === 'Up') return null;

  const detail = healthSummary ? ` — ${healthSummary}` : '';

  if (nextStatus === 'Down') {
    return {
      level: 'Critical',
      source: 'Supervision',
      message: `${monitor.name} (${monitor.target}) est hors ligne (${statusBadge})${detail}.`,
    };
  }

  if (nextStatus === 'Degraded') {
    return {
      level: 'Warning',
      source: 'Supervision',
      message: `${monitor.name} est en état dégradé (${statusBadge})${detail}.`,
    };
  }

  if (nextStatus === 'Up' && (previousStatus === 'Down' || previousStatus === 'Degraded')) {
    return {
      level: 'Info',
      source: 'Supervision',
      message: `${monitor.name} est de nouveau opérationnel (${statusBadge}).`,
    };
  }

  return null;
}

function buildSeedHistory(
  statuses: CheckStatus[],
  baseLatency: number,
  badgeFor: (s: CheckStatus) => string
): MonitorHistoryEntry[] {
  const now = Date.now();
  const entries: MonitorHistoryEntry[] = [];
  const padded: CheckStatus[] = [];
  const missing = Math.max(0, HISTORY_SLOTS - statuses.length);
  for (let i = 0; i < missing; i++) padded.push('Pending');
  for (const s of statuses.slice(-HISTORY_SLOTS)) padded.push(s);

  for (let i = 0; i < HISTORY_SLOTS; i++) {
    const status = padded[i];
    const timestamp = new Date(now - (HISTORY_SLOTS - 1 - i) * 30_000);
    const latency =
      status === 'Pending' || status === 'Down'
        ? 0
        : Math.max(1, Math.round(baseLatency + ((i * 7) % 11) - 4));
    entries.push({
      checkedAt: formatTimeShort(timestamp),
      status,
      latencyMs: latency,
      badge: badgeFor(status),
    });
  }
  return entries;
}

export function createInitialDemoMonitors(): MonitorItemState[] {
  const apiHistory = buildSeedHistory(
    [
      'Up', 'Up', 'Up', 'Up', 'Up', 'Up', 'Up', 'Up', 'Up', 'Up',
      'Up', 'Up', 'Up', 'Up', 'Up', 'Up', 'Up', 'Degraded', 'Up', 'Up',
      'Up', 'Up', 'Up', 'Up', 'Up', 'Up', 'Up', 'Up', 'Up', 'Up',
    ],
    42,
    (s) => (s === 'Degraded' ? 'Degraded' : s === 'Down' ? '503 Down' : 'Healthy')
  );

  const webHistory = buildSeedHistory(Array(30).fill('Up'), 28, () => '200 OK');

  const pcHistory = buildSeedHistory(
    [
      'Up', 'Up', 'Up', 'Up', 'Up', 'Up', 'Up', 'Up', 'Up', 'Up',
      'Up', 'Up', 'Up', 'Up', 'Up', 'Up', 'Up', 'Up', 'Up', 'Up',
      'Up', 'Up', 'Up', 'Up', 'Up', 'Up', 'Up', 'Up', 'Up', 'Up',
    ],
    2,
    (s) => (s === 'Up' ? 'En ligne' : 'Injoignable')
  );

  const nowStr = formatTimeShort();

  return [
    {
      id: 'mon-api-health',
      name: 'API Production',
      type: 'HealthApi',
      target: 'https://api.mondashboard.dev/api/health',
      intervalSeconds: 30,
      notifyOnDown: true,
      status: 'Up',
      latencyMs: 42,
      statusBadge: 'Healthy',
      healthSummary: 'v1.4.2 · Uptime 14j 6h · BDD OK · Redis OK',
      healthDetails: [
        { name: 'BDD PostgreSQL', status: 'OK', isHealthy: true, isDegraded: false },
        { name: 'Cache Redis', status: 'OK', isHealthy: true, isDegraded: false },
        { name: 'Worker Queue', status: 'OK', isHealthy: true, isDegraded: false },
      ],
      lastChecked: nowStr,
      uptimePercent: calculateUptimePercent(apiHistory),
      history: apiHistory,
    },
    {
      id: 'mon-site-web',
      name: 'Mon Site Web',
      type: 'Http',
      target: 'https://mondashboard.dev',
      intervalSeconds: 30,
      notifyOnDown: true,
      status: 'Up',
      latencyMs: 28,
      statusBadge: '200 OK',
      healthSummary: '',
      healthDetails: [],
      lastChecked: nowStr,
      uptimePercent: calculateUptimePercent(webHistory),
      history: webHistory,
    },
    {
      id: 'mon-pc-salon',
      name: 'PC Salon',
      type: 'Ping',
      target: '192.168.1.50',
      intervalSeconds: 30,
      optionalMacAddress: 'AA:BB:CC:DD:EE:FF',
      notifyOnDown: true,
      status: 'Up',
      latencyMs: 2,
      statusBadge: 'En ligne',
      healthSummary: '',
      healthDetails: [],
      lastChecked: nowStr,
      uptimePercent: calculateUptimePercent(pcHistory),
      history: pcHistory,
    },
  ];
}

export function createMonitorFromDraft(
  draft: MonitorDraft,
  defaultIntervalSeconds = 30
): MonitorItemState {
  const nowStr = formatTimeShort();
  const baseLatency =
    draft.type === 'Ping' ? 2 : draft.type === 'Tcp' ? 6 : draft.type === 'HealthApi' ? 46 : 31;

  const isHealth = draft.type === 'HealthApi';
  const badge =
    draft.type === 'Http'
      ? '200 OK'
      : draft.type === 'HealthApi'
        ? 'Healthy'
        : draft.type === 'Ping'
          ? 'En ligne'
          : 'Port ouvert';

  const history = buildSeedHistory(['Up'], baseLatency, () => badge);

  return {
    id: `mon-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: draft.name.trim(),
    type: draft.type,
    target: draft.target.trim(),
    intervalSeconds: Math.max(5, Math.min(300, draft.intervalSeconds ?? defaultIntervalSeconds)),
    optionalMacAddress:
      draft.type === 'Ping' && draft.optionalMacAddress?.trim()
        ? draft.optionalMacAddress.trim().toUpperCase()
        : undefined,
    notifyOnDown: draft.notifyOnDown ?? true,
    status: 'Up',
    latencyMs: baseLatency,
    statusBadge: badge,
    healthSummary: isHealth ? 'v1.0.0 · Uptime 3j 2h · API OK' : '',
    healthDetails: isHealth
      ? [
          { name: 'API', status: 'OK', isHealthy: true, isDegraded: false },
          { name: 'Base de données', status: 'OK', isHealthy: true, isDegraded: false },
        ]
      : [],
    lastChecked: nowStr,
    uptimePercent: calculateUptimePercent(history),
    history,
  };
}

export function applyCheckToMonitor(
  monitor: MonitorItemState,
  scenario: 'normal' | 'degraded' | 'down' = 'normal',
  now: Date = new Date()
): MonitorItemState {
  const checkedAt = formatTimeShort(now);
  const jitter = Math.floor((now.getSeconds() % 7) - 3);

  if (scenario === 'down') {
    const badge =
      monitor.type === 'Http'
        ? '503 Service Unavailable'
        : monitor.type === 'HealthApi'
          ? '503 · unhealthy'
          : monitor.type === 'Ping'
            ? 'Injoignable'
            : 'Port fermé';
    const nextHistory: MonitorHistoryEntry[] = [
      ...monitor.history.slice(1),
      { checkedAt, status: 'Down', latencyMs: 0, badge },
    ];
    return {
      ...monitor,
      status: 'Down',
      latencyMs: 0,
      statusBadge: badge,
      healthSummary:
        monitor.type === 'HealthApi' ? 'v1.4.2 · BDD inaccessible (timeout)' : monitor.healthSummary,
      healthDetails:
        monitor.type === 'HealthApi'
          ? [
              { name: 'BDD PostgreSQL', status: 'DOWN', isHealthy: false, isDegraded: false },
              { name: 'Cache Redis', status: 'OK', isHealthy: true, isDegraded: false },
            ]
          : monitor.healthDetails,
      lastChecked: checkedAt,
      history: nextHistory,
      uptimePercent: calculateUptimePercent(nextHistory),
    };
  }

  if (scenario === 'degraded') {
    const latency = Math.max(85, (monitor.latencyMs || 40) + 120 + jitter);
    const parsed =
      monitor.type === 'HealthApi'
        ? parseHealthApiPayload(
            200,
            JSON.stringify({
              status: 'degraded',
              version: '1.4.2',
              uptime: 1231200,
              checks: { 'BDD PostgreSQL': 'OK', 'Cache Redis': 'degraded', 'Worker Queue': 'OK' },
            })
          )
        : {
            status: 'Degraded' as CheckStatus,
            statusBadge: 'Latence élevée',
            healthSummary: 'Temps de réponse dégradé',
            healthDetails: [],
          };

    const nextHistory: MonitorHistoryEntry[] = [
      ...monitor.history.slice(1),
      { checkedAt, status: parsed.status, latencyMs: latency, badge: parsed.statusBadge },
    ];
    return {
      ...monitor,
      status: parsed.status,
      latencyMs: latency,
      statusBadge: parsed.statusBadge,
      healthSummary: parsed.healthSummary,
      healthDetails: parsed.healthDetails,
      lastChecked: checkedAt,
      history: nextHistory,
      uptimePercent: calculateUptimePercent(nextHistory),
    };
  }

  // Scenario normal -> Up
  const base =
    monitor.type === 'Ping' ? 2 : monitor.type === 'Tcp' ? 6 : monitor.type === 'HealthApi' ? 42 : 28;
  const latency = Math.max(1, base + jitter);

  if (monitor.type === 'HealthApi') {
    const parsed = parseHealthApiPayload(
      200,
      JSON.stringify({
        status: 'healthy',
        version: '1.4.2',
        uptime: 1231200,
        checks: { 'BDD PostgreSQL': 'OK', 'Cache Redis': 'OK', 'Worker Queue': 'OK' },
      })
    );
    const nextHistory: MonitorHistoryEntry[] = [
      ...monitor.history.slice(1),
      { checkedAt, status: parsed.status, latencyMs: latency, badge: parsed.statusBadge },
    ];
    return {
      ...monitor,
      status: parsed.status,
      latencyMs: latency,
      statusBadge: parsed.statusBadge,
      healthSummary: parsed.healthSummary,
      healthDetails: parsed.healthDetails,
      lastChecked: checkedAt,
      history: nextHistory,
      uptimePercent: calculateUptimePercent(nextHistory),
    };
  }

  const badge =
    monitor.type === 'Http'
      ? '200 OK'
      : monitor.type === 'Ping'
        ? 'En ligne'
        : 'Port ouvert';
  const nextHistory: MonitorHistoryEntry[] = [
    ...monitor.history.slice(1),
    { checkedAt, status: 'Up', latencyMs: latency, badge },
  ];

  return {
    ...monitor,
    status: 'Up',
    latencyMs: latency,
    statusBadge: badge,
    healthSummary: '',
    healthDetails: [],
    lastChecked: checkedAt,
    history: nextHistory,
    uptimePercent: calculateUptimePercent(nextHistory),
  };
}

export interface SupervisionOverviewSummary {
  summaryText: string;
  statusColorHex: string;
  statusKind: 'up' | 'degraded' | 'down' | 'pending';
  latencyText: string;
  primaryTargetLabel: string;
}

export function computeSupervisionOverviewSummary(
  monitors: MonitorItemState[]
): SupervisionOverviewSummary {
  if (monitors.length === 0) {
    return {
      summaryText: 'Aucune cible configurée',
      statusColorHex: '#6B7280',
      statusKind: 'pending',
      latencyText: '—',
      primaryTargetLabel: 'Cliquez pour ajouter une cible',
    };
  }

  let upCount = 0;
  let degradedCount = 0;
  let downCount = 0;
  let measuredTarget: MonitorItemState | null = null;

  for (const monitor of monitors) {
    if (monitor.status === 'Up') upCount += 1;
    else if (monitor.status === 'Degraded') degradedCount += 1;
    else if (monitor.status === 'Down') downCount += 1;

    if (
      !measuredTarget &&
      monitor.status !== 'Pending' &&
      monitor.status !== 'Down' &&
      monitor.latencyMs > 0
    ) {
      measuredTarget = monitor;
    }
  }

  const statusKind: SupervisionOverviewSummary['statusKind'] =
    downCount > 0
      ? 'down'
      : degradedCount > 0
        ? 'degraded'
        : upCount > 0
          ? 'up'
          : 'pending';

  const statusColorHex =
    statusKind === 'down'
      ? '#EF4444'
      : statusKind === 'degraded'
        ? '#F59E0B'
        : statusKind === 'up'
          ? '#22C55E'
          : '#6B7280';

  const summaryText =
    downCount > 0
      ? `${upCount} / ${monitors.length} en ligne · ${downCount} hors ligne`
      : degradedCount > 0
        ? `${upCount} / ${monitors.length} en ligne · ${degradedCount} dégradé(s)`
        : `${upCount} / ${monitors.length} en ligne`;

  const latencyText = measuredTarget ? `${Math.round(measuredTarget.latencyMs)} ms` : '—';
  const primaryTargetLabel = measuredTarget
    ? `${measuredTarget.name} · Cliquer pour ouvrir`
    : `${monitors[0].name} · En attente de mesure`;

  return {
    summaryText,
    statusColorHex,
    statusKind,
    latencyText,
    primaryTargetLabel,
  };
}
