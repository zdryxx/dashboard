import { Cpu, Gamepad2, HardDrive, MemoryStick } from 'lucide-react';
import { DashboardSettings } from '../utils/alertStore';
import {
  HardwareMetrics,
  NetworkMetrics,
  formatNetworkSpeed,
  getDiskHealthLabel,
  getDiskUsageBarTone,
} from '../utils/telemetryEngine';
import { NetworkBandwidthChart, PingLatencyChart } from './TelemetryCharts';

export type NavTabId = 'overview' | 'apps' | 'media' | 'routines' | 'settings';
export type TelemetrySimulationMode = 'normal' | 'lowTraffic' | 'thermal' | 'smart' | 'packetLoss';

interface OverviewPageProps {
  settings: DashboardSettings;
  hardware: HardwareMetrics;
  network: NetworkMetrics;
  downloadHistory: number[];
  uploadHistory: number[];
  pingHistory: (number | null)[];
  simulationMode: TelemetrySimulationMode;
  onChangeSimulationMode: (mode: TelemetrySimulationMode) => void;
  onOpenCodeExplorer: () => void;
}

export function OverviewPage({
  settings,
  hardware,
  network,
  downloadHistory,
  uploadHistory,
  pingHistory,
  simulationMode,
  onChangeSimulationMode,
  onOpenCodeExplorer,
}: OverviewPageProps) {
  const cpuHot = hardware.cpuTemperatureCelsius > settings.cpuGpuTempWarningCelsius;
  const gpuHot = hardware.gpuTemperatureCelsius > settings.cpuGpuTempWarningCelsius;
  const ramHigh = hardware.ramUsagePercent > 85;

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
    <div className="mx-auto max-w-5xl space-y-5">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-white [text-wrap:balance]">
          Accueil
        </h1>
        <p className="text-sm text-slate-400">
          Monitoring temps réel du PC principal ({settings.hardwareRefreshSeconds} s), latence réseau{' '}
          {settings.pingTargetHost} et santé SMART des disques locaux.
        </p>
      </header>

      {/* Ligne 1 : 3 cartes CPU / RAM / GPU */}
      <section aria-label="Constantes matérielles CPU, RAM et GPU" className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <article className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Cpu
                className={`h-4 w-4 shrink-0 ${cpuHot ? 'text-[#FBBF24]' : 'text-[#60CDFF]'}`}
                aria-hidden="true"
              />
              <h2 className="truncate text-sm font-semibold text-white">CPU</h2>
            </div>
            <span
              className={`font-mono text-xs font-semibold tabular-nums whitespace-nowrap ${
                cpuHot ? 'text-[#FBBF24]' : 'text-[#60CDFF]'
              }`}
            >
              {Math.round(hardware.cpuTemperatureCelsius)} °C
            </span>
          </div>

          <p className="mt-3 font-mono text-3xl font-semibold tracking-tight text-white tabular-nums">
            {Math.round(hardware.cpuUsagePercent)} %
          </p>

          <div
            role="progressbar"
            aria-label="Utilisation CPU"
            aria-valuenow={Math.round(hardware.cpuUsagePercent)}
            aria-valuemin={0}
            aria-valuemax={100}
            className="mt-3.5 h-2 w-full overflow-hidden rounded-full bg-white/[0.08]"
          >
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                cpuHot ? 'bg-[#F59E0B]' : 'bg-[#60CDFF]'
              }`}
              style={{ width: `${Math.min(100, Math.max(0, hardware.cpuUsagePercent))}%` }}
            />
          </div>

          <p className="mt-3 truncate text-xs text-slate-400">{hardware.cpuName}</p>
        </article>

        <article className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <MemoryStick
                className={`h-4 w-4 shrink-0 ${ramHigh ? 'text-[#FBBF24]' : 'text-[#60CDFF]'}`}
                aria-hidden="true"
              />
              <h2 className="truncate text-sm font-semibold text-white">RAM</h2>
            </div>
            <span className="font-mono text-xs text-slate-400 tabular-nums whitespace-nowrap">
              {hardware.ramUsedGb.toFixed(1)} / {hardware.ramTotalGb.toFixed(0)} Go
            </span>
          </div>

          <p className="mt-3 font-mono text-3xl font-semibold tracking-tight text-white tabular-nums">
            {Math.round(hardware.ramUsagePercent)} %
          </p>

          <div
            role="progressbar"
            aria-label="Utilisation RAM"
            aria-valuenow={Math.round(hardware.ramUsagePercent)}
            aria-valuemin={0}
            aria-valuemax={100}
            className="mt-3.5 h-2 w-full overflow-hidden rounded-full bg-white/[0.08]"
          >
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                ramHigh ? 'bg-[#F59E0B]' : 'bg-[#60CDFF]'
              }`}
              style={{ width: `${Math.min(100, Math.max(0, hardware.ramUsagePercent))}%` }}
            />
          </div>

          <p className="mt-3 truncate text-xs text-slate-400">
            Mémoire physique utilisée / totale
          </p>
        </article>

        <article className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Gamepad2
                className={`h-4 w-4 shrink-0 ${gpuHot ? 'text-[#FBBF24]' : 'text-[#60CDFF]'}`}
                aria-hidden="true"
              />
              <h2 className="truncate text-sm font-semibold text-white">GPU</h2>
            </div>
            <span
              className={`font-mono text-xs font-semibold tabular-nums whitespace-nowrap ${
                gpuHot ? 'text-[#FBBF24]' : 'text-[#60CDFF]'
              }`}
            >
              {Math.round(hardware.gpuTemperatureCelsius)} °C
            </span>
          </div>

          <p className="mt-3 font-mono text-3xl font-semibold tracking-tight text-white tabular-nums">
            {Math.round(hardware.gpuUsagePercent)} %
          </p>

          <div
            role="progressbar"
            aria-label="Utilisation GPU"
            aria-valuenow={Math.round(hardware.gpuUsagePercent)}
            aria-valuemin={0}
            aria-valuemax={100}
            className="mt-3.5 h-2 w-full overflow-hidden rounded-full bg-white/[0.08]"
          >
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                gpuHot ? 'bg-[#F59E0B]' : 'bg-[#60CDFF]'
              }`}
              style={{ width: `${Math.min(100, Math.max(0, hardware.gpuUsagePercent))}%` }}
            />
          </div>

          <p className="mt-3 truncate text-xs text-slate-400">{hardware.gpuName}</p>
        </article>
      </section>

      {/* Ligne 2 : Débit réseau temps réel + Latence Ping */}
      <section aria-label="Débit réseau et latence" className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <article className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-5 lg:col-span-7">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-white">Débit réseau en temps réel</h2>
              <p className="mt-0.5 text-xs text-slate-400">{network.adapterName} · Relevé 1 s</p>
            </div>
            <div className="flex items-center gap-3 font-mono text-xs tabular-nums">
              <span className="text-[#60CDFF]" data-testid="network-download-speed">
                ↓ {formatNetworkSpeed(network.downloadMbps)}
              </span>
              <span className="text-[#34D399]" data-testid="network-upload-speed">
                ↑ {formatNetworkSpeed(network.uploadMbps)}
              </span>
            </div>
          </div>

          <NetworkBandwidthChart
            downloadValues={downloadHistory}
            uploadValues={uploadHistory}
            ariaLabel="Graphique temps réel du débit réseau descendant et montant (Kbps / Mbps)"
          />
        </article>

        <article className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-5 lg:col-span-5">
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
              <span className="font-mono text-xl font-semibold text-[#A78BFA] tabular-nums">
                {network.pingMs !== null ? `${Math.round(network.pingMs)} ms` : 'Échec'}
              </span>
            </div>
            <div>
              <span className="block text-xs text-slate-400">Perte (20 pings)</span>
              <span className={`font-mono text-xl font-semibold tabular-nums ${packetLossColor}`}>
                {network.packetLossPercent.toFixed(1)} %
              </span>
            </div>
          </div>

          <PingLatencyChart
            values={pingHistory}
            ariaLabel={`Graphique de latence Ping ${network.pingTarget} en millisecondes`}
          />
        </article>
      </section>

      {/* Ligne 3 : Disques locaux et santé SMART */}
      <section aria-labelledby="smart-disks-heading" className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="smart-disks-heading" className="text-sm font-semibold text-white">
              Stockage local &amp; Santé SMART
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Avertissement automatique au-delà de {settings.diskWarningThresholdPercent} % d&apos;occupation · Alerte critique SMART au-delà de {settings.diskTempCriticalCelsius} °C
            </p>
          </div>
        </div>

        <ul className="space-y-3">
          {hardware.disks.map((disk) => {
            const tone = getDiskUsageBarTone(disk.usagePercent, settings.diskWarningThresholdPercent);
            const barClass =
              tone === 'critical'
                ? 'bg-[#EF4444]'
                : tone === 'warning'
                  ? 'bg-[#F59E0B]'
                  : 'bg-[#60CDFF]';
            const iconClass =
              tone === 'critical'
                ? 'text-[#F87171]'
                : tone === 'warning'
                  ? 'text-[#FBBF24]'
                  : 'text-[#60CDFF]';
            const healthColor =
              disk.healthStatus === 'Critical'
                ? 'text-[#F87171]'
                : disk.healthStatus === 'Warning'
                  ? 'text-[#FBBF24]'
                  : 'text-emerald-400';

            return (
              <li
                key={disk.driveLetter}
                className="rounded-lg border border-white/[0.07] bg-black/20 p-4"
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
                  className="mt-3 h-2 w-full overflow-hidden rounded-full bg-white/[0.08]"
                >
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${barClass}`}
                    style={{ width: `${Math.min(100, Math.max(0, disk.usagePercent))}%` }}
                  />
                </div>

                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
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
          className="self-start text-xs font-medium text-[#60CDFF] whitespace-nowrap transition-colors hover:text-[#8CDEFF] lg:self-auto focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
        >
          Inspecter le code C# / XAML →
        </button>
      </section>
    </div>
  );
}
