import { Activity, ChevronRight, Cpu, Gamepad2, HardDrive, MemoryStick } from 'lucide-react';
import { AppearanceSettings, DashboardSettings } from '../utils/alertStore';
import {
  HardwareMetrics,
  NetworkMetrics,
  formatNetworkSpeed,
  getDiskHealthLabel,
  getDiskUsageBarTone,
} from '../utils/telemetryEngine';
import {
  MonitorItemState,
  computeSupervisionOverviewSummary,
} from '../utils/uptimeEngine';
import { NetworkBandwidthChart, PingLatencyChart } from './TelemetryCharts';

export type NavTabId = 'overview' | 'apps' | 'media' | 'routines' | 'settings';
export type TelemetrySimulationMode = 'normal' | 'lowTraffic' | 'thermal' | 'smart' | 'packetLoss';

interface OverviewPageProps {
  settings: DashboardSettings;
  appearance: AppearanceSettings;
  hardware: HardwareMetrics;
  network: NetworkMetrics;
  monitors: MonitorItemState[];
  downloadHistory: number[];
  uploadHistory: number[];
  pingHistory: (number | null)[];
  simulationMode: TelemetrySimulationMode;
  onChangeSimulationMode: (mode: TelemetrySimulationMode) => void;
  onNavigateToSupervision: () => void;
  onOpenCodeExplorer: () => void;
}

interface CircularHudGaugeProps {
  percent: number;
  isWarning: boolean;
  compact: boolean;
  testId: string;
  ariaLabel: string;
}

function CircularHudGauge({
  percent,
  isWarning,
  compact,
  testId,
  ariaLabel,
}: CircularHudGaugeProps) {
  const clamped = Math.min(100, Math.max(0, percent));
  const size = compact ? 56 : 68;
  const strokeWidth = compact ? 5 : 6;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - clamped / 100);
  const strokeColor = isWarning ? '#F59E0B' : 'var(--accent-bright)';
  const glowBg = isWarning
    ? 'radial-gradient(circle, rgba(245,158,11,0.22) 0%, transparent 72%)'
    : 'radial-gradient(circle, color-mix(in srgb, var(--accent-color) 24%, transparent) 0%, transparent 72%)';

  return (
    <div
      data-testid={testId}
      role="progressbar"
      aria-label={ariaLabel}
      aria-valuenow={Math.round(clamped)}
      aria-valuemin={0}
      aria-valuemax={100}
      className="relative flex shrink-0 items-center justify-center rounded-full"
      style={{ width: size, height: size, background: glowBg }}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="-rotate-90"
        aria-hidden="true"
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={strokeWidth}
          className="hud-gauge-track"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          className="transition-[stroke-dashoffset] duration-300 ease-out"
        />
      </svg>
      <span className="pointer-events-none absolute font-mono text-[11px] font-semibold text-white tabular-nums">
        {Math.round(clamped)}%
      </span>
    </div>
  );
}

export function OverviewPage({
  settings,
  appearance,
  hardware,
  network,
  monitors,
  downloadHistory,
  uploadHistory,
  pingHistory,
  simulationMode,
  onChangeSimulationMode,
  onNavigateToSupervision,
  onOpenCodeExplorer,
}: OverviewPageProps) {
  const cpuHot = hardware.cpuTemperatureCelsius > settings.cpuGpuTempWarningCelsius;
  const gpuHot = hardware.gpuTemperatureCelsius > settings.cpuGpuTempWarningCelsius;
  const ramHigh = hardware.ramUsagePercent > 85;
  const compact = appearance.compactMode;
  const isFuturistic = appearance.visualStyle === 'Futuristic';
  const supervisionSummary = computeSupervisionOverviewSummary(monitors);

  const visibleHardwareCount =
    (appearance.showCpuCard ? 1 : 0) +
    (appearance.showRamCard ? 1 : 0) +
    (appearance.showGpuCard ? 1 : 0);

  const hardwareGridClass =
    visibleHardwareCount === 1
      ? 'grid-cols-1'
      : visibleHardwareCount === 2
        ? 'grid-cols-1 md:grid-cols-2'
        : 'grid-cols-1 md:grid-cols-3';

  const showNetworkRow = appearance.showNetworkCard || appearance.showLatencyCard;
  const anyCardVisible =
    visibleHardwareCount > 0 ||
    appearance.showSupervisionCard ||
    showNetworkRow ||
    appearance.showStorageCard;

  const cardPadding = compact ? 'p-3.5' : 'p-5';
  const metricTextClass = compact ? 'mt-2 text-2xl' : 'mt-3 text-3xl';
  const barMarginClass = compact ? 'mt-2.5' : 'mt-3.5';
  const sectionGapClass = compact ? 'space-y-3' : 'space-y-5';
  const gridGapClass = compact ? 'gap-3' : 'gap-4';

  const simulationOptions: { id: TelemetrySimulationMode; label: string }[] = [
    { id: 'normal', label: 'Nominal' },
    { id: 'lowTraffic', label: 'Faible trafic (Kbps)' },
    { id: 'thermal', label: `Pic CPU/GPU > ${settings.cpuGpuTempWarningCelsius} °C` },
    { id: 'smart', label: `Disque SMART > ${settings.diskTempCriticalCelsius} °C` },
    { id: 'packetLoss', label: 'Perte paquets > 10 %' },
  ];

  const packetLossColor =
    network.packetLossPercent > 10
      ? 'text-[#F87171]'
      : network.packetLossPercent > 0
        ? 'text-[#FBBF24]'
        : 'text-emerald-400';

  return (
    <div
      data-compact={compact ? 'true' : 'false'}
      className={`mx-auto max-w-5xl ${sectionGapClass}`}
    >
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-white [text-wrap:balance]">
          Accueil
        </h1>
        <p className="text-sm text-slate-400">
          Monitoring temps réel du PC principal ({settings.hardwareRefreshSeconds} s), latence réseau{' '}
          {settings.pingTargetHost} et santé SMART des disques locaux.
        </p>
      </header>

      {!anyCardVisible ? (
        <section className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-6 text-center">
          <p className="text-sm font-medium text-white">
            Toutes les cartes de l&apos;Accueil sont masquées
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Réactivez au moins un bloc dans Paramètres → Personnalisation &amp; Apparence.
          </p>
        </section>
      ) : null}

      {/* Ligne 1 : 3 cartes CPU / RAM / GPU */}
      {visibleHardwareCount > 0 ? (
        <section
          aria-label="Constantes matérielles CPU, RAM et GPU"
          className={`grid ${gridGapClass} ${hardwareGridClass}`}
        >
          {appearance.showCpuCard ? (
            <article
              data-testid="overview-card-cpu"
              className={`hud-card rounded-xl border border-white/[0.08] bg-white/[0.03] ${cardPadding}`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Cpu
                    className={`h-4 w-4 shrink-0 ${cpuHot ? 'text-[#FBBF24]' : 'accent-icon'}`}
                    aria-hidden="true"
                  />
                  <h2 className="hud-metric-label truncate text-sm font-semibold text-white">CPU</h2>
                </div>
                <span
                  className={`font-mono text-xs font-semibold tabular-nums whitespace-nowrap ${
                    cpuHot ? 'text-[#FBBF24]' : 'accent-icon'
                  }`}
                >
                  {Math.round(hardware.cpuTemperatureCelsius)} °C
                </span>
              </div>

              {isFuturistic ? (
                <div className={`${compact ? 'mt-2.5' : 'mt-3.5'} flex items-center justify-between gap-3`}>
                  <p className="hud-metric-value text-3xl font-semibold tracking-tight text-white tabular-nums">
                    {Math.round(hardware.cpuUsagePercent)} %
                  </p>
                  <CircularHudGauge
                    percent={hardware.cpuUsagePercent}
                    isWarning={cpuHot}
                    compact={compact}
                    testId="hud-gauge-cpu"
                    ariaLabel="Utilisation CPU"
                  />
                </div>
              ) : (
                <>
                  <p className={`${metricTextClass} font-mono font-semibold tracking-tight text-white tabular-nums`}>
                    {Math.round(hardware.cpuUsagePercent)} %
                  </p>

                  <div
                    role="progressbar"
                    aria-label="Utilisation CPU"
                    aria-valuenow={Math.round(hardware.cpuUsagePercent)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    className={`${barMarginClass} h-2 w-full overflow-hidden rounded-full bg-white/[0.08]`}
                  >
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        cpuHot ? 'bg-[#F59E0B]' : 'accent-bar'
                      }`}
                      style={{ width: `${Math.min(100, Math.max(0, hardware.cpuUsagePercent))}%` }}
                    />
                  </div>
                </>
              )}

              <p className={`${compact ? 'mt-2' : 'mt-3'} truncate text-xs text-slate-400`}>
                {hardware.cpuName}
              </p>
            </article>
          ) : null}

          {appearance.showRamCard ? (
            <article
              data-testid="overview-card-ram"
              className={`hud-card rounded-xl border border-white/[0.08] bg-white/[0.03] ${cardPadding}`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <MemoryStick
                    className={`h-4 w-4 shrink-0 ${ramHigh ? 'text-[#FBBF24]' : 'accent-icon'}`}
                    aria-hidden="true"
                  />
                  <h2 className="hud-metric-label truncate text-sm font-semibold text-white">RAM</h2>
                </div>
                <span className="font-mono text-xs text-slate-400 tabular-nums whitespace-nowrap">
                  {hardware.ramUsedGb.toFixed(1)} / {hardware.ramTotalGb.toFixed(0)} Go
                </span>
              </div>

              {isFuturistic ? (
                <div className={`${compact ? 'mt-2.5' : 'mt-3.5'} flex items-center justify-between gap-3`}>
                  <p className="hud-metric-value text-3xl font-semibold tracking-tight text-white tabular-nums">
                    {Math.round(hardware.ramUsagePercent)} %
                  </p>
                  <CircularHudGauge
                    percent={hardware.ramUsagePercent}
                    isWarning={ramHigh}
                    compact={compact}
                    testId="hud-gauge-ram"
                    ariaLabel="Utilisation RAM"
                  />
                </div>
              ) : (
                <>
                  <p className={`${metricTextClass} font-mono font-semibold tracking-tight text-white tabular-nums`}>
                    {Math.round(hardware.ramUsagePercent)} %
                  </p>

                  <div
                    role="progressbar"
                    aria-label="Utilisation RAM"
                    aria-valuenow={Math.round(hardware.ramUsagePercent)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    className={`${barMarginClass} h-2 w-full overflow-hidden rounded-full bg-white/[0.08]`}
                  >
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        ramHigh ? 'bg-[#F59E0B]' : 'accent-bar'
                      }`}
                      style={{ width: `${Math.min(100, Math.max(0, hardware.ramUsagePercent))}%` }}
                    />
                  </div>
                </>
              )}

              <p className={`${compact ? 'mt-2' : 'mt-3'} truncate text-xs text-slate-400`}>
                Mémoire physique utilisée / totale
              </p>
            </article>
          ) : null}

          {appearance.showGpuCard ? (
            <article
              data-testid="overview-card-gpu"
              className={`hud-card rounded-xl border border-white/[0.08] bg-white/[0.03] ${cardPadding}`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Gamepad2
                    className={`h-4 w-4 shrink-0 ${gpuHot ? 'text-[#FBBF24]' : 'accent-icon'}`}
                    aria-hidden="true"
                  />
                  <h2 className="hud-metric-label truncate text-sm font-semibold text-white">GPU</h2>
                </div>
                <span
                  className={`font-mono text-xs font-semibold tabular-nums whitespace-nowrap ${
                    gpuHot ? 'text-[#FBBF24]' : 'accent-icon'
                  }`}
                >
                  {Math.round(hardware.gpuTemperatureCelsius)} °C
                </span>
              </div>

              {isFuturistic ? (
                <div className={`${compact ? 'mt-2.5' : 'mt-3.5'} flex items-center justify-between gap-3`}>
                  <p className="hud-metric-value text-3xl font-semibold tracking-tight text-white tabular-nums">
                    {Math.round(hardware.gpuUsagePercent)} %
                  </p>
                  <CircularHudGauge
                    percent={hardware.gpuUsagePercent}
                    isWarning={gpuHot}
                    compact={compact}
                    testId="hud-gauge-gpu"
                    ariaLabel="Utilisation GPU"
                  />
                </div>
              ) : (
                <>
                  <p className={`${metricTextClass} font-mono font-semibold tracking-tight text-white tabular-nums`}>
                    {Math.round(hardware.gpuUsagePercent)} %
                  </p>

                  <div
                    role="progressbar"
                    aria-label="Utilisation GPU"
                    aria-valuenow={Math.round(hardware.gpuUsagePercent)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    className={`${barMarginClass} h-2 w-full overflow-hidden rounded-full bg-white/[0.08]`}
                  >
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        gpuHot ? 'bg-[#F59E0B]' : 'accent-bar'
                      }`}
                      style={{ width: `${Math.min(100, Math.max(0, hardware.gpuUsagePercent))}%` }}
                    />
                  </div>
                </>
              )}

              <p className={`${compact ? 'mt-2' : 'mt-3'} truncate text-xs text-slate-400`}>
                {hardware.gpuName}
              </p>
            </article>
          ) : null}
        </section>
      ) : null}

      {/* Mini-carte Supervision (cliquable vers l'onglet Supervision) */}
      {appearance.showSupervisionCard ? (
        <section aria-label="Résumé de la supervision">
          <button
            type="button"
            data-testid="overview-card-supervision"
            onClick={onNavigateToSupervision}
            className={`hud-card group flex w-full items-center justify-between gap-4 rounded-xl border border-white/[0.08] bg-white/[0.03] text-left transition-colors hover:border-white/[0.16] hover:bg-white/[0.05] focus-visible:outline-2 focus-visible:outline-[#60CDFF] ${
              compact ? 'px-4 py-3' : 'px-5 py-3.5'
            }`}
          >
            <div className="flex min-w-0 items-center gap-3.5">
              <span
                data-testid="overview-supervision-dot"
                data-status={supervisionSummary.statusKind}
                aria-hidden="true"
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{
                  backgroundColor: supervisionSummary.statusColorHex,
                  boxShadow: `0 0 10px ${supervisionSummary.statusColorHex}80`,
                }}
              />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Activity
                    className="h-3.5 w-3.5 shrink-0"
                    style={{ color: supervisionSummary.statusColorHex }}
                    aria-hidden="true"
                  />
                  <span className="hud-metric-label text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Supervision
                  </span>
                  <span
                    data-testid="overview-supervision-summary"
                    className="text-sm font-semibold text-white"
                  >
                    {supervisionSummary.summaryText}
                  </span>
                </div>
                <p className="mt-0.5 truncate text-xs text-slate-400">
                  {supervisionSummary.primaryTargetLabel}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-3">
              <div className="text-right">
                <span className="block text-[11px] text-slate-400">Latence</span>
                <span
                  data-testid="overview-supervision-latency"
                  className="font-mono text-sm font-semibold tabular-nums"
                  style={{ color: supervisionSummary.statusColorHex }}
                >
                  {supervisionSummary.latencyText}
                </span>
              </div>
              <ChevronRight
                className="h-4 w-4 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-white"
                aria-hidden="true"
              />
            </div>
          </button>
        </section>
      ) : null}

      {/* Ligne 2 : Débit réseau temps réel + Latence Ping */}
      {showNetworkRow ? (
        <section
          aria-label="Débit réseau et latence"
          className={`grid grid-cols-1 ${gridGapClass} lg:grid-cols-12`}
        >
          {appearance.showNetworkCard ? (
            <article
              data-testid="overview-card-network"
              className={`hud-card rounded-xl border border-white/[0.08] bg-white/[0.03] ${cardPadding} ${
                appearance.showLatencyCard ? 'lg:col-span-7' : 'lg:col-span-12'
              }`}
            >
              <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-white">Débit réseau en temps réel</h2>
                  <p className="mt-0.5 text-xs text-slate-400">{network.adapterName} · Relevé 1 s</p>
                </div>
                <div className="flex items-center gap-3 font-mono text-xs tabular-nums">
                  <span className="accent-icon" data-testid="network-download-speed">
                    ↓ {formatNetworkSpeed(network.downloadMbps)}
                  </span>
                  <span className="text-[#34D399]" data-testid="network-upload-speed">
                    ↑ {formatNetworkSpeed(network.uploadMbps)}
                  </span>
                </div>
              </div>

              <div className={compact ? '[&_svg]:h-32' : ''}>
                <NetworkBandwidthChart
                  downloadValues={downloadHistory}
                  uploadValues={uploadHistory}
                  smooth={isFuturistic}
                  ariaLabel="Graphique temps réel du débit réseau descendant et montant (Kbps / Mbps)"
                />
              </div>
            </article>
          ) : null}

          {appearance.showLatencyCard ? (
            <article
              data-testid="overview-card-latency"
              className={`hud-card rounded-xl border border-white/[0.08] bg-white/[0.03] ${cardPadding} ${
                appearance.showNetworkCard ? 'lg:col-span-5' : 'lg:col-span-12'
              }`}
            >
              <div className="mb-3 flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-white">Latence &amp; Stabilité</h2>
                  <p className="mt-0.5 text-xs text-slate-400">
                    {network.isOnline
                      ? `Ping asynchrone ${network.pingTarget}`
                      : `Instable (${network.consecutivePingFailures} échecs consécutifs)`}
                  </p>
                </div>
              </div>

              <div className="mb-3 grid grid-cols-2 gap-3">
                <div>
                  <span className="block text-xs text-slate-400">Ping actuel</span>
                  <span className="hud-metric-value font-mono text-xl font-semibold text-[#A78BFA] tabular-nums">
                    {network.pingMs !== null ? `${Math.round(network.pingMs)} ms` : 'Échec'}
                  </span>
                </div>
                <div>
                  <span className="block text-xs text-slate-400">Perte (20 pings)</span>
                  <span className={`hud-metric-value font-mono text-xl font-semibold tabular-nums ${packetLossColor}`}>
                    {network.packetLossPercent.toFixed(1)} %
                  </span>
                </div>
              </div>

              <div className={compact ? '[&_svg]:h-24' : ''}>
                <PingLatencyChart
                  values={pingHistory}
                  smooth={isFuturistic}
                  ariaLabel={`Graphique de latence Ping ${network.pingTarget} en millisecondes`}
                />
              </div>
            </article>
          ) : null}
        </section>
      ) : null}

      {/* Ligne 3 : Disques locaux et santé SMART */}
      {appearance.showStorageCard ? (
        <section
          data-testid="overview-card-storage"
          aria-labelledby="smart-disks-heading"
          className={`hud-card rounded-xl border border-white/[0.08] bg-white/[0.03] ${cardPadding}`}
        >
          <div className={`${compact ? 'mb-2.5' : 'mb-4'} flex flex-wrap items-center justify-between gap-2`}>
            <div>
              <h2 id="smart-disks-heading" className="text-sm font-semibold text-white">
                Stockage local &amp; Santé SMART
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Avertissement automatique au-delà de {settings.diskWarningThresholdPercent} % d&apos;occupation · Alerte critique SMART au-delà de {settings.diskTempCriticalCelsius} °C
              </p>
            </div>
          </div>

          <ul className={compact ? 'space-y-2' : 'space-y-3'}>
            {hardware.disks.map((disk) => {
              const tone = getDiskUsageBarTone(disk.usagePercent, settings.diskWarningThresholdPercent);
              const barClass =
                tone === 'critical'
                  ? 'bg-[#EF4444]'
                  : tone === 'warning'
                    ? 'bg-[#F59E0B]'
                    : 'accent-bar';
              const iconClass =
                tone === 'critical'
                  ? 'text-[#F87171]'
                  : tone === 'warning'
                    ? 'text-[#FBBF24]'
                    : 'accent-icon';
              const healthColor =
                disk.healthStatus === 'Critical'
                  ? 'text-[#F87171]'
                  : disk.healthStatus === 'Warning'
                    ? 'text-[#FBBF24]'
                    : 'text-emerald-400';

              return (
                <li
                  key={disk.driveLetter}
                  className={`rounded-lg border border-white/[0.07] bg-black/20 ${compact ? 'p-3' : 'p-4'}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2 text-sm">
                      <HardDrive className={`h-4 w-4 shrink-0 ${iconClass}`} aria-hidden="true" />
                      <span className="font-semibold text-white">
                        {disk.driveLetter} ({disk.volumeLabel})
                      </span>
                      <span className="text-slate-600" aria-hidden="true">
                        ·
                      </span>
                      <span className="truncate text-xs text-slate-400">{disk.modelName}</span>
                    </div>

                    <div className="flex items-center gap-3 text-xs whitespace-nowrap">
                      <span className="font-mono text-slate-300 tabular-nums">
                        {disk.smartTemperatureCelsius !== null
                          ? `${Math.round(disk.smartTemperatureCelsius)} °C`
                          : 'N/D'}
                      </span>
                      <span className="text-slate-600" aria-hidden="true">
                        ·
                      </span>
                      <span className={`font-semibold ${healthColor}`}>
                        SMART : {getDiskHealthLabel(disk.healthStatus)}
                      </span>
                    </div>
                  </div>

                  <div
                    role="progressbar"
                    aria-label={`Occupation du disque ${disk.driveLetter}`}
                    aria-valuenow={Math.round(disk.usagePercent)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    className={`${compact ? 'mt-2' : 'mt-3'} h-2 w-full overflow-hidden rounded-full bg-white/[0.08]`}
                  >
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${barClass}`}
                      style={{ width: `${Math.min(100, Math.max(0, disk.usagePercent))}%` }}
                    />
                  </div>

                  <div className={`${compact ? 'mt-1.5' : 'mt-2.5'} flex flex-wrap items-center justify-between gap-2 text-xs`}>
                    <span className="font-mono text-slate-400 tabular-nums">
                      {disk.usedSpaceGb.toFixed(1)} Go utilisés / {disk.totalSpaceGb.toFixed(0)} Go ({Math.round(disk.usagePercent)} %)
                    </span>
                    <div className="flex items-center gap-2 text-slate-400">
                      <span className="font-mono text-slate-200 tabular-nums">
                        {disk.freeSpaceGb.toFixed(1)} Go libres
                      </span>
                      <span className="text-slate-600" aria-hidden="true">
                        ·
                      </span>
                      <span>{disk.smartSummary}</span>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {/* Barre de validation interactive des seuils + accès au code C# */}
      <section className="flex flex-col justify-between gap-3 border-t border-white/[0.07] pt-4 lg:flex-row lg:items-center">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-400">Tester les seuils automatiques :</span>
          <div
            role="group"
            aria-label="Scénarios de test des capteurs"
            className="flex flex-wrap items-center gap-1 rounded-lg bg-black/25 p-1"
          >
            {simulationOptions.map((option) => {
              const isSelected = simulationMode === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => onChangeSimulationMode(option.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-[#60CDFF] ${
                    isSelected
                      ? 'bg-white/[0.14] text-white'
                      : 'text-slate-400 hover:bg-white/[0.06] hover:text-slate-200'
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenCodeExplorer}
          className="accent-icon self-start text-xs font-medium whitespace-nowrap transition-opacity hover:opacity-85 lg:self-auto focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
        >
          Inspecter le code C# / XAML →
        </button>
      </section>
    </div>
  );
}
