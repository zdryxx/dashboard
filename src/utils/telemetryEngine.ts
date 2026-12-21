import { AlertLevel } from './alertStore';

export type DiskHealthStatus = 'Healthy' | 'Warning' | 'Critical';

export interface DiskInfo {
  driveLetter: string;
  volumeLabel: string;
  modelName: string;
  usedSpaceGb: number;
  freeSpaceGb: number;
  totalSpaceGb: number;
  usagePercent: number;
  smartTemperatureCelsius: number | null;
  healthStatus: DiskHealthStatus;
  smartSummary: string;
}

export interface HardwareMetrics {
  cpuName: string;
  cpuUsagePercent: number;
  cpuTemperatureCelsius: number;
  ramUsedGb: number;
  ramTotalGb: number;
  ramUsagePercent: number;
  gpuName: string;
  gpuUsagePercent: number;
  gpuTemperatureCelsius: number;
  disks: DiskInfo[];
}

export interface NetworkMetrics {
  adapterName: string;
  pingTarget: string;
  downloadMbps: number;
  uploadMbps: number;
  pingMs: number | null;
  packetLossPercent: number;
  consecutivePingFailures: number;
  isOnline: boolean;
}

export interface TelemetryAlertSignal {
  level: AlertLevel;
  source: string;
  message: string;
}

export interface HardwareAlertTracker {
  alertedDiskSpace: Set<string>;
  alertedDiskTemp: Set<string>;
  alertedDiskSmart: Set<string>;
  cpuTempAlertActive: boolean;
  gpuTempAlertActive: boolean;
}

export interface NetworkAlertTracker {
  packetLossAlertActive: boolean;
  consecutiveFailureAlertActive: boolean;
}

export const DISK_SPACE_WARNING_THRESHOLD = 85;
export const DISK_TEMP_CRITICAL_THRESHOLD = 55;
export const PROCESSOR_TEMP_WARNING_THRESHOLD = 85;
export const PROCESSOR_TEMP_HYSTERESIS_RESET = 80;
export const PACKET_LOSS_WARNING_THRESHOLD = 10;
export const CONSECUTIVE_PING_FAILURE_THRESHOLD = 3;
export const PING_WINDOW_SIZE = 20;

export function createHardwareAlertTracker(): HardwareAlertTracker {
  return {
    alertedDiskSpace: new Set<string>(),
    alertedDiskTemp: new Set<string>(),
    alertedDiskSmart: new Set<string>(),
    cpuTempAlertActive: false,
    gpuTempAlertActive: false,
  };
}

export function createNetworkAlertTracker(): NetworkAlertTracker {
  return {
    packetLossAlertActive: false,
    consecutiveFailureAlertActive: false,
  };
}

export function getDiskHealthLabel(status: DiskHealthStatus): string {
  switch (status) {
    case 'Healthy':
      return 'Sain';
    case 'Warning':
      return 'Attention';
    case 'Critical':
      return 'Critique';
  }
}

export interface HardwareAlertThresholds {
  diskWarningPercent?: number;
  cpuGpuTempWarningCelsius?: number;
  diskTempCriticalCelsius?: number;
}

export function getDiskUsageBarTone(
  usagePercent: number,
  warningThreshold: number = DISK_SPACE_WARNING_THRESHOLD
): 'normal' | 'warning' | 'critical' {
  if (usagePercent >= 95) return 'critical';
  if (usagePercent > warningThreshold) return 'warning';
  return 'normal';
}

export function pushPingResult(
  history: boolean[],
  succeeded: boolean,
  windowSize: number = PING_WINDOW_SIZE
): boolean[] {
  const next = [...history, succeeded];
  return next.length > windowSize ? next.slice(next.length - windowSize) : next;
}

export function computePacketLossPercent(history: boolean[]): number {
  if (history.length === 0) return 0;
  const failures = history.filter((ok) => !ok).length;
  return Number(((failures / history.length) * 100).toFixed(1));
}

export function formatNetworkSpeed(mbps: number): string {
  if (!Number.isFinite(mbps) || mbps <= 0.0005) {
    return '0 Kbps';
  }

  if (mbps < 1.0) {
    const kbps = Math.round(mbps * 1000);
    if (kbps <= 0) return '0 Kbps';
    return kbps >= 1000 ? '1,00 Mbps' : `${kbps} Kbps`;
  }

  return `${mbps.toFixed(2).replace('.', ',')} Mbps`;
}

export function computeNetworkAxisMax(values: number[]): number {
  const peak = Math.max(0, ...values.filter((v) => Number.isFinite(v)));
  if (peak <= 0.1) return 0.1;
  if (peak <= 0.25) return 0.25;
  if (peak <= 0.5) return 0.5;
  if (peak <= 1.0) return 1.0;
  if (peak <= 5.0) return Math.ceil(peak);
  if (peak <= 20.0) return Math.ceil(peak / 5) * 5;
  return Math.ceil(peak / 20) * 20;
}

export function evaluateHardwareAlerts(
  metrics: HardwareMetrics,
  tracker: HardwareAlertTracker,
  thresholds?: HardwareAlertThresholds
): TelemetryAlertSignal[] {
  const alerts: TelemetryAlertSignal[] = [];
  const procThreshold =
    thresholds?.cpuGpuTempWarningCelsius ?? PROCESSOR_TEMP_WARNING_THRESHOLD;
  const procReset = Math.max(40, procThreshold - 5);
  const diskThreshold =
    thresholds?.diskWarningPercent ?? DISK_SPACE_WARNING_THRESHOLD;
  const diskTempThreshold =
    thresholds?.diskTempCriticalCelsius ?? DISK_TEMP_CRITICAL_THRESHOLD;

  if (metrics.cpuTemperatureCelsius > procThreshold) {
    if (!tracker.cpuTempAlertActive) {
      tracker.cpuTempAlertActive = true;
      alerts.push({
        level: 'Warning',
        source: 'Capteurs CPU',
        message: `Température CPU élevée : ${Math.round(metrics.cpuTemperatureCelsius)} °C (seuil ${procThreshold} °C).`,
      });
    }
  } else if (metrics.cpuTemperatureCelsius < procReset) {
    tracker.cpuTempAlertActive = false;
  }

  if (metrics.gpuTemperatureCelsius > procThreshold) {
    if (!tracker.gpuTempAlertActive) {
      tracker.gpuTempAlertActive = true;
      alerts.push({
        level: 'Warning',
        source: 'Capteurs GPU',
        message: `Température GPU élevée : ${Math.round(metrics.gpuTemperatureCelsius)} °C (seuil ${procThreshold} °C).`,
      });
    }
  } else if (metrics.gpuTemperatureCelsius < procReset) {
    tracker.gpuTempAlertActive = false;
  }

  for (const disk of metrics.disks) {
    const key = disk.driveLetter || disk.modelName;
    const label = `${disk.driveLetter} (${disk.volumeLabel || 'Disque local'})`;

    if (disk.usagePercent > diskThreshold && !tracker.alertedDiskSpace.has(key)) {
      tracker.alertedDiskSpace.add(key);
      alerts.push({
        level: 'Warning',
        source: 'Stockage',
        message: `Disque ${label} occupé à ${Math.round(disk.usagePercent)} % (${disk.freeSpaceGb.toFixed(1)} Go libres).`,
      });
    }

    if (
      disk.smartTemperatureCelsius !== null &&
      disk.smartTemperatureCelsius > diskTempThreshold
    ) {
      if (!tracker.alertedDiskTemp.has(key)) {
        tracker.alertedDiskTemp.add(key);
        alerts.push({
          level: 'Critical',
          source: 'SMART',
          message: `Température critique sur le disque ${label} : ${Math.round(disk.smartTemperatureCelsius)} °C (> ${diskTempThreshold} °C).`,
        });
      }
    } else if (disk.healthStatus === 'Critical' && !tracker.alertedDiskSmart.has(key)) {
      tracker.alertedDiskSmart.add(key);
      alerts.push({
        level: 'Critical',
        source: 'SMART',
        message: `Anomalie SMART détectée sur ${label} : ${disk.smartSummary}.`,
      });
    }
  }

  return alerts;
}

export function evaluateNetworkAlerts(
  metrics: NetworkMetrics,
  sampledPingCount: number,
  tracker: NetworkAlertTracker
): TelemetryAlertSignal[] {
  const alerts: TelemetryAlertSignal[] = [];

  if (metrics.consecutivePingFailures >= CONSECUTIVE_PING_FAILURE_THRESHOLD) {
    if (!tracker.consecutiveFailureAlertActive) {
      tracker.consecutiveFailureAlertActive = true;
      alerts.push({
        level: 'Warning',
        source: 'Réseau',
        message: `Connexion instable : ${CONSECUTIVE_PING_FAILURE_THRESHOLD} échecs de ping consécutifs vers ${metrics.pingTarget}.`,
      });
    }
  } else if (metrics.consecutivePingFailures === 0) {
    tracker.consecutiveFailureAlertActive = false;
  }

  if (sampledPingCount >= 5 && metrics.packetLossPercent > PACKET_LOSS_WARNING_THRESHOLD) {
    if (!tracker.packetLossAlertActive) {
      tracker.packetLossAlertActive = true;
      alerts.push({
        level: 'Warning',
        source: 'Réseau',
        message: `Perte de paquets élevée vers ${metrics.pingTarget} : ${metrics.packetLossPercent.toFixed(1)} % sur les ${PING_WINDOW_SIZE} derniers pings.`,
      });
    }
  } else if (metrics.packetLossPercent <= 5) {
    tracker.packetLossAlertActive = false;
  }

  return alerts;
}

export function createInitialHardwareMetrics(): HardwareMetrics {
  return {
    cpuName: 'AMD Ryzen 7 7800X3D',
    cpuUsagePercent: 28,
    cpuTemperatureCelsius: 56,
    ramUsedGb: 14.8,
    ramTotalGb: 32.0,
    ramUsagePercent: 46.3,
    gpuName: 'NVIDIA GeForce RTX 4080 SUPER',
    gpuUsagePercent: 22,
    gpuTemperatureCelsius: 48,
    disks: [
      {
        driveLetter: 'C:',
        volumeLabel: 'Système',
        modelName: 'Samsung SSD 990 PRO 2To',
        usedSpaceGb: 812.4,
        freeSpaceGb: 1050.6,
        totalSpaceGb: 1863,
        usagePercent: 43.6,
        smartTemperatureCelsius: 41,
        healthStatus: 'Healthy',
        smartSummary: 'Vie restante 98 %',
      },
      {
        driveLetter: 'D:',
        volumeLabel: 'Jeux NVMe',
        modelName: 'WD_BLACK SN850X 2To',
        usedSpaceGb: 1648.2,
        freeSpaceGb: 214.8,
        totalSpaceGb: 1863,
        usagePercent: 88.5,
        smartTemperatureCelsius: 45,
        healthStatus: 'Warning',
        smartSummary: 'Espace disque faible (> 85 %)',
      },
      {
        driveLetter: 'E:',
        volumeLabel: 'Archives',
        modelName: 'Crucial MX500 4To SATA',
        usedSpaceGb: 2110.0,
        freeSpaceGb: 1616.0,
        totalSpaceGb: 3726,
        usagePercent: 56.6,
        smartTemperatureCelsius: 34,
        healthStatus: 'Healthy',
        smartSummary: 'Vie restante 94 %',
      },
    ],
  };
}

export function createInitialNetworkMetrics(): NetworkMetrics {
  return {
    adapterName: 'Ethernet 2.5 Gbps',
    pingTarget: '1.1.1.1',
    downloadMbps: 42.6,
    uploadMbps: 11.4,
    pingMs: 14,
    packetLossPercent: 0,
    consecutivePingFailures: 0,
    isOnline: true,
  };
}

export function stepHardwareTelemetry(
  prev: HardwareMetrics,
  tick: number,
  spikeMode: 'normal' | 'thermal' | 'smart'
): HardwareMetrics {
  const waveA = Math.sin(tick * 0.65);
  const waveB = Math.cos(tick * 0.48);

  const cpuUsage =
    spikeMode === 'thermal'
      ? Math.min(98, Math.max(82, 91 + waveA * 5))
      : Math.min(78, Math.max(12, 31 + waveA * 11 + waveB * 4));
  const cpuTemp =
    spikeMode === 'thermal'
      ? Math.min(94, Math.max(86, 89 + waveA * 2.5))
      : Math.min(72, Math.max(46, 57 + waveA * 4));

  const gpuUsage =
    spikeMode === 'thermal'
      ? Math.min(99, Math.max(84, 93 + waveB * 4))
      : Math.min(70, Math.max(8, 24 + waveB * 9));
  const gpuTemp =
    spikeMode === 'thermal'
      ? Math.min(91, Math.max(86, 88 + waveB * 2))
      : Math.min(68, Math.max(40, 49 + waveB * 3));

  const ramUsed = Number(Math.min(prev.ramTotalGb - 1, Math.max(9.5, 15.1 + waveA * 0.8)).toFixed(1));
  const ramPct = Number(((ramUsed / prev.ramTotalGb) * 100).toFixed(1));

  const disks = prev.disks.map((disk, idx) => {
    if (spikeMode === 'smart' && idx === 1) {
      return {
        ...disk,
        smartTemperatureCelsius: 59,
        healthStatus: 'Critical' as DiskHealthStatus,
        smartSummary: 'Température critique (59 °C)',
      };
    }

    const baseTemp = idx === 0 ? 41 : idx === 1 ? 45 : 34;
    const temp = Math.round(baseTemp + (idx === 0 ? waveA : waveB) * 1.5);
    const status: DiskHealthStatus = disk.usagePercent > 85 ? 'Warning' : 'Healthy';
    const summary =
      disk.usagePercent > 85
        ? 'Espace disque faible (> 85 %)'
        : idx === 0
          ? 'Vie restante 98 %'
          : 'Vie restante 94 %';

    return {
      ...disk,
      smartTemperatureCelsius: temp,
      healthStatus: status,
      smartSummary: summary,
    };
  });

  return {
    ...prev,
    cpuUsagePercent: Number(cpuUsage.toFixed(1)),
    cpuTemperatureCelsius: Number(cpuTemp.toFixed(1)),
    ramUsedGb: ramUsed,
    ramUsagePercent: ramPct,
    gpuUsagePercent: Number(gpuUsage.toFixed(1)),
    gpuTemperatureCelsius: Number(gpuTemp.toFixed(1)),
    disks,
  };
}
