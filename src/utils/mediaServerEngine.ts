import { AlertLevel } from './alertStore';
import { DiskInfo } from './telemetryEngine';

export interface MediaServerStatus {
  isOnline: boolean;
  isAppResponding: boolean;
  latencyMs: number;
  cpuUsage: number;
  ramUsagePercent: number;
  uptime: string;
}

export interface ActiveStreamInfo {
  id: string;
  title: string;
  user: string;
  resolutionOrQuality: string;
  progressPercent: number;
}

export interface RecentMovieItem {
  id: string;
  title: string;
  addedDate: string;
  fileSizeGb?: number;
}

export interface MediaServerSnapshot {
  status: MediaServerStatus;
  activeStreams: ActiveStreamInfo[];
  recentMovies: RecentMovieItem[];
  remoteDisks: DiskInfo[];
  lastUpdated: string;
}

export interface MediaServerAlertSignal {
  level: AlertLevel;
  source: string;
  message: string;
}

export interface MediaServerAlertTracker {
  lastOnline: boolean | null;
  lastAppResponding: boolean | null;
  alertedHighUsageDisks: Set<string>;
  alertedUnhealthySmartDisks: Set<string>;
}

export function createMediaServerAlertTracker(): MediaServerAlertTracker {
  return {
    lastOnline: true,
    lastAppResponding: true,
    alertedHighUsageDisks: new Set<string>(),
    alertedUnhealthySmartDisks: new Set<string>(),
  };
}

export function parseMacAddress(macAddress: string): Uint8Array {
  const cleaned = macAddress.replace(/[^0-9A-Fa-f]/g, '');
  if (cleaned.length !== 12) {
    throw new Error("Format d'adresse MAC invalide (12 chiffres hexadécimaux attendus).");
  }

  const bytes = new Uint8Array(6);
  for (let i = 0; i < 6; i += 1) {
    bytes[i] = Number.parseInt(cleaned.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

export function buildWolMagicPacket(macAddress: string): Uint8Array {
  const macBytes = parseMacAddress(macAddress);
  const packet = new Uint8Array(6 + 16 * 6);
  packet.fill(0xff, 0, 6);
  for (let i = 0; i < 16; i += 1) {
    packet.set(macBytes, 6 + i * 6);
  }
  return packet;
}

export function escapePowerShellLiteral(value: string): string {
  return value.replace(/'/g, "''");
}

export function evaluateMediaServerAlerts(
  status: MediaServerStatus,
  remoteDisks: DiskInfo[],
  ipAddress: string,
  mediaAppUrl: string,
  tracker: MediaServerAlertTracker,
  diskWarningThresholdPercent: number = 85
): MediaServerAlertSignal[] {
  const signals: MediaServerAlertSignal[] = [];

  if (tracker.lastOnline === true && !status.isOnline) {
    signals.push({
      level: 'Critical',
      source: 'Serveur Média',
      message: `Serveur média hors ligne (${ipAddress} ne répond plus au ping).`,
    });
  } else if (tracker.lastOnline === false && status.isOnline) {
    signals.push({
      level: 'Info',
      source: 'Serveur Média',
      message: `Serveur média de nouveau en ligne (${ipAddress}).`,
    });
  }

  if (status.isOnline && tracker.lastAppResponding === true && !status.isAppResponding) {
    signals.push({
      level: 'Critical',
      source: 'Serveur Média',
      message: `Application serveur média hors ligne (${mediaAppUrl}).`,
    });
  } else if (status.isOnline && tracker.lastAppResponding === false && status.isAppResponding) {
    signals.push({
      level: 'Info',
      source: 'Serveur Média',
      message: `Application serveur média de nouveau accessible (${mediaAppUrl}).`,
    });
  }

  tracker.lastOnline = status.isOnline;
  tracker.lastAppResponding = status.isAppResponding;

  if (status.isOnline) {
    for (const disk of remoteDisks) {
      const key = `PC2:${disk.driveLetter}`;
      if (disk.usagePercent > diskWarningThresholdPercent && !tracker.alertedHighUsageDisks.has(key)) {
        tracker.alertedHighUsageDisks.add(key);
        signals.push({
          level: 'Warning',
          source: 'Serveur Média',
          message: `Disque distant PC 2 ${disk.driveLetter} (${disk.volumeLabel}) occupé à ${Math.round(disk.usagePercent)} % (${disk.freeSpaceGb.toFixed(1)} Go libres).`,
        });
      }

      if (disk.healthStatus !== 'Healthy' && !tracker.alertedUnhealthySmartDisks.has(key)) {
        tracker.alertedUnhealthySmartDisks.add(key);
        signals.push({
          level: disk.healthStatus === 'Critical' ? 'Critical' : 'Warning',
          source: 'Serveur Média',
          message: `Santé SMART dégradée sur le disque PC 2 ${disk.driveLetter} (${disk.volumeLabel}) : ${disk.smartSummary}.`,
        });
      }
    }
  }

  return signals;
}

export function createInitialMediaServerSnapshot(): MediaServerSnapshot {
  return {
    status: {
      isOnline: true,
      isAppResponding: true,
      latencyMs: 2,
      cpuUsage: 24,
      ramUsagePercent: 41,
      uptime: '6j 14h 22m',
    },
    activeStreams: [
      {
        id: 'stream-1',
        title: 'Dune : Deuxième Partie',
        user: 'Salon · TV 4K HDR',
        resolutionOrQuality: '4K → 1080p Transcodage',
        progressPercent: 64,
      },
    ],
    recentMovies: [
      {
        id: 'mov-1',
        title: 'Dune : Deuxième Partie (2024)',
        addedDate: '20/12/2026 21:15',
        fileSizeGb: 24.6,
      },
      {
        id: 'mov-2',
        title: 'Oppenheimer (2023) 4K HDR',
        addedDate: '19/12/2026 18:40',
        fileSizeGb: 31.2,
      },
      {
        id: 'mov-3',
        title: 'Blade Runner 2049',
        addedDate: '17/12/2026 20:05',
        fileSizeGb: 18.9,
      },
      {
        id: 'mov-4',
        title: 'Interstellar (IMAX Remux)',
        addedDate: '15/12/2026 14:22',
        fileSizeGb: 28.4,
      },
      {
        id: 'mov-5',
        title: 'Spider-Man : Across the Spider-Verse',
        addedDate: '12/12/2026 19:50',
        fileSizeGb: 14.1,
      },
    ],
    remoteDisks: [
      {
        driveLetter: 'C:',
        volumeLabel: 'Système PC 2',
        modelName: 'Crucial P3 Plus 1To NVMe',
        usedSpaceGb: 356.2,
        freeSpaceGb: 575.3,
        totalSpaceGb: 931.5,
        usagePercent: 38.2,
        smartTemperatureCelsius: 38,
        healthStatus: 'Healthy',
        smartSummary: 'SMART Healthy (Get-PhysicalDisk)',
      },
      {
        driveLetter: 'D:',
        volumeLabel: 'Films 4K NAS',
        modelName: 'Seagate IronWolf Pro 8To',
        usedSpaceGb: 6620.4,
        freeSpaceGb: 831.6,
        totalSpaceGb: 7452.0,
        usagePercent: 88.8,
        smartTemperatureCelsius: 41,
        healthStatus: 'Healthy',
        smartSummary: 'SMART Healthy (Get-PhysicalDisk)',
      },
      {
        driveLetter: 'E:',
        volumeLabel: 'Séries & Archives',
        modelName: 'WD Red Plus 6To',
        usedSpaceGb: 3465.0,
        freeSpaceGb: 2123.0,
        totalSpaceGb: 5588.0,
        usagePercent: 62.0,
        smartTemperatureCelsius: 36,
        healthStatus: 'Healthy',
        smartSummary: 'SMART Healthy (Get-PhysicalDisk)',
      },
    ],
    lastUpdated: new Date().toTimeString().slice(0, 8),
  };
}
