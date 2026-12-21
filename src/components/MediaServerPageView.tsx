import { useEffect, useState } from 'react';
import {
  Cpu,
  ExternalLink,
  Film,
  HardDrive,
  Loader2,
  MemoryStick,
  Power,
  RefreshCw,
  RotateCcw,
  Server,
  Settings,
  ShieldAlert,
  Tv,
  X,
} from 'lucide-react';
import { AlertLevel, DashboardSettings } from '../utils/alertStore';
import {
  MediaServerSnapshot,
  buildWolMagicPacket,
} from '../utils/mediaServerEngine';
import { getDiskHealthLabel, getDiskUsageBarTone } from '../utils/telemetryEngine';

export type CriticalRemoteAction = 'restartService' | 'restartPc' | 'shutdownPc';

interface MediaServerPageViewProps {
  settings: DashboardSettings;
  snapshot: MediaServerSnapshot;
  isBusy: boolean;
  onRefresh: () => void;
  onWakeServer: (packetByteLength: number) => void;
  onExecuteCriticalAction: (action: CriticalRemoteAction) => void;
  onToggleIdleStream: () => void;
  onOpenSettings: () => void;
  onAddAlert: (level: AlertLevel, message: string, source: string) => void;
}

const CONFIRMATION_COPY: Record<
  CriticalRemoteAction,
  { title: string; description: string; commandPreview: string; confirmLabel: string; tone: 'caution' | 'danger' }
> = {
  restartService: {
    title: 'Redémarrer le service vidéo ?',
    description:
      'Le service Windows configuré sera redémarré à distance via OpenSSH (Restart-Service). Les lectures en cours seront interrompues.',
    commandPreview: 'Restart-Service -Force',
    confirmLabel: 'Confirmer le redémarrage',
    tone: 'caution',
  },
  restartPc: {
    title: 'Redémarrer le Serveur Média (PC 2) ?',
    description:
      'Le PC 2 va redémarrer proprement sous 5 secondes via SSH. La surveillance reprendra automatiquement dès son retour en ligne.',
    commandPreview: 'shutdown /r /t 5',
    confirmLabel: 'Redémarrer le PC 2',
    tone: 'caution',
  },
  shutdownPc: {
    title: 'Éteindre le Serveur Média (PC 2) ?',
    description:
      'Le PC 2 va s’éteindre proprement sous 5 secondes via SSH. Vous pourrez le rallumer à distance via Wake-on-LAN.',
    commandPreview: 'shutdown /s /t 5',
    confirmLabel: 'Éteindre le PC 2',
    tone: 'danger',
  },
};

export function MediaServerPageView({
  settings,
  snapshot,
  isBusy,
  onRefresh,
  onWakeServer,
  onExecuteCriticalAction,
  onToggleIdleStream,
  onOpenSettings,
  onAddAlert,
}: MediaServerPageViewProps) {
  const [pendingAction, setPendingAction] = useState<CriticalRemoteAction | null>(null);
  const [actionFeedback, setActionFeedback] = useState<string>('');
  const isMonitoringEnabled =
    settings.enableMediaServer && settings.mediaServerIp.trim().length > 0;

  useEffect(() => {
    if (!pendingAction) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPendingAction(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [pendingAction]);

  const { status, activeStreams, recentMovies, remoteDisks, lastUpdated } = snapshot;

  const handleWake = () => {
    try {
      const packet = buildWolMagicPacket(settings.mediaServerMac);
      setActionFeedback(
        `Paquet magique UDP (${packet.length} octets) envoyé vers ${settings.mediaServerMac} (255.255.255.255:9).`
      );
      onWakeServer(packet.length);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Adresse MAC invalide.';
      setActionFeedback(message);
      onAddAlert('Warning', `Wake-on-LAN impossible : ${message}`, 'Serveur Média');
    }
  };

  const handleOpenApp = () => {
    const url = settings.mediaAppUrl.trim();
    if (!url) {
      onAddAlert('Warning', "URL de l'application média non renseignée dans Paramètres.", 'Serveur Média');
      return;
    }
    setActionFeedback(`Ouverture de ${url} dans le navigateur par défaut.`);
    onAddAlert('Info', `Ouverture de l'application serveur média : ${url}`, 'Serveur Média');
  };

  const handleConfirmCritical = () => {
    if (!pendingAction) return;
    const chosen = pendingAction;
    setPendingAction(null);

    if (chosen === 'restartService') {
      setActionFeedback(
        `Redémarrage SSH du service « ${settings.videoServiceName} » exécuté sur ${settings.mediaServerIp}.`
      );
    } else if (chosen === 'restartPc') {
      setActionFeedback(
        `Commande shutdown /r /t 5 envoyée au PC 2 (${settings.mediaServerIp}).`
      );
    } else {
      setActionFeedback(
        `Commande shutdown /s /t 5 envoyée au PC 2 (${settings.mediaServerIp}).`
      );
    }

    onExecuteCriticalAction(chosen);
  };

  const modalCopy = pendingAction ? CONFIRMATION_COPY[pendingAction] : null;

  if (!isMonitoringEnabled) {
    return (
      <div className="mx-auto max-w-5xl space-y-5">
        <header className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-white">Serveur Média</h1>
          <p className="text-sm text-slate-400">
            Surveillance temps réel du PC 2 Windows, contrôle OpenSSH, Wake-on-LAN et activité média.
          </p>
        </header>

        <section
          aria-label="Surveillance du serveur distant désactivée"
          className="flex flex-col items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.03] px-6 py-12 text-center"
        >
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-white/[0.08] bg-[#60CDFF]/10">
            <Server className="h-6 w-6 text-[#60CDFF]" aria-hidden="true" />
          </div>
          <h2 className="text-base font-semibold text-white">
            Surveillance du serveur distant désactivée
          </h2>
          <p className="mt-2 max-w-lg text-sm text-slate-400">
            Aucun ping ni aucune connexion OpenSSH n&apos;est lancé tant que l&apos;option reste désactivée.
            Activez la surveillance et renseignez l&apos;adresse IP de votre serveur média dans les Paramètres.
          </p>
          <button
            type="button"
            onClick={onOpenSettings}
            className="mt-6 inline-flex items-center gap-2 rounded-lg bg-[#0078D4] px-4 py-2.5 text-sm font-medium text-white whitespace-nowrap transition-colors hover:bg-[#1084DD] focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
          >
            <Settings className="h-4 w-4" aria-hidden="true" />
            Configurer dans les Paramètres
          </button>
        </section>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      {/* En-tête */}
      <header className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-white">Serveur Média</h1>
          <p className="text-sm text-slate-400">
            Surveillance temps réel du PC 2 Windows ({settings.mediaRefreshSeconds} s), contrôle OpenSSH, Wake-on-LAN et activité média.
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={isBusy}
          className="inline-flex items-center gap-2 self-start rounded-lg border border-white/[0.1] bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-slate-200 whitespace-nowrap transition-colors hover:bg-white/[0.09] disabled:opacity-60 sm:self-auto focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
        >
          {isBusy ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#60CDFF]" aria-hidden="true" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5 text-[#60CDFF]" aria-hidden="true" />
          )}
          Actualiser
        </button>
      </header>

      {/* 1. Bandeau d'état */}
      <section
        aria-label="État du serveur média PC 2"
        className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-5"
      >
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                    status.isOnline ? 'bg-emerald-400' : 'bg-[#EF4444]'
                  }`}
                />
                <h2 className="text-base font-semibold text-white">
                  {status.isOnline ? 'PC 2 En ligne' : 'PC 2 Hors ligne'}
                </h2>
              </div>

              <span className="text-slate-600" aria-hidden="true">
                ·
              </span>

              <div className="flex items-center gap-1.5 text-sm">
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    status.isAppResponding ? 'bg-emerald-400' : 'bg-[#F59E0B]'
                  }`}
                />
                <span className={status.isAppResponding ? 'text-slate-200' : 'text-[#FBBF24]'}>
                  {status.isAppResponding
                    ? 'Application vidéo opérationnelle'
                    : 'Application vidéo injoignable'}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-xs text-slate-400 tabular-nums">
              <span>IP : {settings.mediaServerIp}</span>
              <span className="text-slate-600" aria-hidden="true">
                ·
              </span>
              <span className="text-[#60CDFF]">
                Latence : {status.isOnline ? `${status.latencyMs} ms` : '—'}
              </span>
              <span className="text-slate-600" aria-hidden="true">
                ·
              </span>
              <span>Uptime : {status.uptime}</span>
              <span className="text-slate-600" aria-hidden="true">
                ·
              </span>
              <span>Relevé {lastUpdated}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleOpenApp}
            className="inline-flex items-center justify-center gap-2 self-start rounded-lg bg-[#0078D4] px-4 py-2.5 text-sm font-medium text-white whitespace-nowrap transition-colors hover:bg-[#1084DD] sm:self-auto focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
          >
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
            Ouvrir l&apos;appli
          </button>
        </div>
      </section>

      {/* 2. Barre d'actions distantes */}
      <section
        aria-label="Actions distantes sur le PC 2"
        className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-4"
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleWake}
            disabled={isBusy}
            className="inline-flex items-center gap-2 rounded-lg bg-[#0078D4] px-3.5 py-2 text-xs font-medium text-white whitespace-nowrap transition-colors hover:bg-[#1084DD] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
          >
            <Power className="h-3.5 w-3.5" aria-hidden="true" />
            Allumer (Wake-on-LAN)
          </button>

          <button
            type="button"
            onClick={() => setPendingAction('restartService')}
            disabled={isBusy || !status.isOnline}
            className="inline-flex items-center gap-2 rounded-lg border border-white/[0.1] bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-slate-200 whitespace-nowrap transition-colors hover:bg-white/[0.09] disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Redémarrer le service vidéo
          </button>

          <button
            type="button"
            onClick={() => setPendingAction('restartPc')}
            disabled={isBusy || !status.isOnline}
            className="inline-flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs font-medium text-amber-200 whitespace-nowrap transition-colors hover:bg-amber-500/20 disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Redémarrer le PC
          </button>

          <button
            type="button"
            onClick={() => setPendingAction('shutdownPc')}
            disabled={isBusy || !status.isOnline}
            className="inline-flex items-center gap-2 rounded-lg border border-red-500/35 bg-red-500/15 px-3.5 py-2 text-xs font-medium text-red-200 whitespace-nowrap transition-colors hover:bg-red-500/25 disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
          >
            <Power className="h-3.5 w-3.5" aria-hidden="true" />
            Éteindre le PC
          </button>
        </div>

        {actionFeedback ? (
          <p role="status" className="mt-3 text-xs text-slate-400">
            {actionFeedback}
          </p>
        ) : null}
      </section>

      {/* 3. Carte Activité Média */}
      <section
        aria-labelledby="media-activity-heading"
        className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-5 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Film className="h-4 w-4 text-[#60CDFF]" aria-hidden="true" />
            <h2 id="media-activity-heading" className="text-sm font-semibold text-white">
              Activité Média
            </h2>
          </div>

          <button
            type="button"
            onClick={onToggleIdleStream}
            disabled={!status.isOnline}
            className="text-xs font-medium text-[#60CDFF] whitespace-nowrap transition-colors hover:text-[#8CDEFF] disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
          >
            {activeStreams.length > 0 ? 'Simuler état inactif' : 'Simuler une lecture active'}
          </button>
        </div>

        {/* Lectures en cours */}
        <div className="space-y-2.5">
          <h3 className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
            Lecture en cours
          </h3>

          {!status.isOnline || activeStreams.length === 0 ? (
            <p className="rounded-lg border border-white/[0.06] bg-black/20 px-4 py-3 text-sm text-slate-400">
              Aucune lecture en cours
            </p>
          ) : (
            <ul className="space-y-2.5">
              {activeStreams.map((stream) => (
                <li
                  key={stream.id}
                  className="rounded-lg border border-white/[0.07] bg-black/25 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Tv className="h-4 w-4 shrink-0 text-[#60CDFF]" aria-hidden="true" />
                        <p className="truncate text-sm font-semibold text-white">{stream.title}</p>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                        <span>{stream.user}</span>
                        <span className="text-slate-600" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-mono text-[#60CDFF]">{stream.resolutionOrQuality}</span>
                      </div>
                    </div>

                    <span className="font-mono text-sm font-semibold text-white tabular-nums">
                      {Math.round(stream.progressPercent)} %
                    </span>
                  </div>

                  <div
                    role="progressbar"
                    aria-label={`Progression de ${stream.title}`}
                    aria-valuenow={Math.round(stream.progressPercent)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]"
                  >
                    <div
                      className="h-full rounded-full bg-[#60CDFF] transition-all duration-300"
                      style={{ width: `${Math.min(100, Math.max(0, stream.progressPercent))}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* 5 derniers films ajoutés */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              5 derniers films ajoutés
            </h3>
            <span className="font-mono text-[11px] text-slate-500">
              {settings.mediaApiKey.trim()
                ? 'Source : API Jellyfin /Items/Latest'
                : `Fallback SSH : ${settings.moviesFolderPath}`}
            </span>
          </div>

          {!status.isOnline || recentMovies.length === 0 ? (
            <p className="rounded-lg border border-white/[0.06] bg-black/20 px-4 py-3 text-sm text-slate-400">
              Aucun film récent disponible tant que le PC 2 est hors ligne.
            </p>
          ) : (
            <ul className="divide-y divide-white/[0.06] rounded-lg border border-white/[0.07] bg-black/20">
              {recentMovies.map((movie) => (
                <li
                  key={movie.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5"
                >
                  <span className="min-w-0 truncate text-sm font-medium text-slate-100">
                    {movie.title}
                  </span>
                  <div className="flex items-center gap-3 font-mono text-xs text-slate-400 tabular-nums whitespace-nowrap">
                    {movie.fileSizeGb !== undefined ? (
                      <span>{movie.fileSizeGb.toFixed(1)} Go</span>
                    ) : null}
                    <span className="text-slate-600" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-slate-500">{movie.addedDate}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* 4. Carte Ressources & Stockage PC 2 */}
      <section
        aria-labelledby="pc2-resources-heading"
        className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-5 space-y-5"
      >
        <div className="flex items-center gap-2.5">
          <Server className="h-4 w-4 text-[#60CDFF]" aria-hidden="true" />
          <h2 id="pc2-resources-heading" className="text-sm font-semibold text-white">
            Ressources &amp; Stockage PC 2
          </h2>
        </div>

        {/* CPU / RAM PC 2 */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="rounded-lg border border-white/[0.07] bg-black/20 p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Cpu className="h-4 w-4 text-[#60CDFF]" aria-hidden="true" />
                <span className="text-sm font-semibold text-white">CPU PC 2</span>
              </div>
              <span className="font-mono text-sm font-semibold text-[#60CDFF] tabular-nums">
                {status.isOnline ? `${Math.round(status.cpuUsage)} %` : '—'}
              </span>
            </div>
            <div
              role="progressbar"
              aria-label="Utilisation CPU du PC 2"
              aria-valuenow={status.isOnline ? Math.round(status.cpuUsage) : 0}
              aria-valuemin={0}
              aria-valuemax={100}
              className="mt-3 h-2 w-full overflow-hidden rounded-full bg-white/[0.08]"
            >
              <div
                className="h-full rounded-full bg-[#60CDFF] transition-all duration-300"
                style={{ width: `${status.isOnline ? Math.min(100, Math.max(0, status.cpuUsage)) : 0}%` }}
              />
            </div>
          </div>

          <div className="rounded-lg border border-white/[0.07] bg-black/20 p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MemoryStick className="h-4 w-4 text-[#60CDFF]" aria-hidden="true" />
                <span className="text-sm font-semibold text-white">RAM PC 2</span>
              </div>
              <span className="font-mono text-sm font-semibold text-[#60CDFF] tabular-nums">
                {status.isOnline ? `${Math.round(status.ramUsagePercent)} %` : '—'}
              </span>
            </div>
            <div
              role="progressbar"
              aria-label="Utilisation RAM du PC 2"
              aria-valuenow={status.isOnline ? Math.round(status.ramUsagePercent) : 0}
              aria-valuemin={0}
              aria-valuemax={100}
              className="mt-3 h-2 w-full overflow-hidden rounded-full bg-white/[0.08]"
            >
              <div
                className="h-full rounded-full bg-[#60CDFF] transition-all duration-300"
                style={{
                  width: `${status.isOnline ? Math.min(100, Math.max(0, status.ramUsagePercent)) : 0}%`,
                }}
              />
            </div>
          </div>
        </div>

        {/* Disques distants PC 2 */}
        <div className="space-y-2.5">
          <h3 className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
            Disques distants &amp; Santé SMART (SSH PowerShell)
          </h3>

          {!status.isOnline || remoteDisks.length === 0 ? (
            <p className="rounded-lg border border-white/[0.06] bg-black/20 px-4 py-3 text-sm text-slate-400">
              Métriques disques indisponibles (PC 2 hors ligne).
            </p>
          ) : (
            <ul className="space-y-3">
              {remoteDisks.map((disk) => {
                const tone = getDiskUsageBarTone(disk.usagePercent);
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

                      <span className={`text-xs font-semibold whitespace-nowrap ${healthColor}`}>
                        SMART : {getDiskHealthLabel(disk.healthStatus)}
                      </span>
                    </div>

                    <div
                      role="progressbar"
                      aria-label={`Occupation du disque distant ${disk.driveLetter}`}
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
                      <span className="font-mono text-slate-200 tabular-nums">
                        {disk.freeSpaceGb.toFixed(1)} Go libres
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>

      {/* Boîte de dialogue de confirmation pour les actions critiques */}
      {pendingAction && modalCopy ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="critical-action-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md rounded-xl border border-white/[0.12] bg-[#181B22] p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <ShieldAlert
                  className={`h-5 w-5 shrink-0 ${
                    modalCopy.tone === 'danger' ? 'text-[#F87171]' : 'text-[#FBBF24]'
                  }`}
                  aria-hidden="true"
                />
                <h2 id="critical-action-dialog-title" className="text-base font-semibold text-white">
                  {modalCopy.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setPendingAction(null)}
                aria-label="Fermer la confirmation"
                className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-white/[0.08] hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <p className="mt-3 text-sm leading-relaxed text-slate-300">{modalCopy.description}</p>

            <div className="mt-3 rounded-lg border border-white/[0.08] bg-black/35 px-3 py-2 font-mono text-xs text-slate-300">
              SSH ({settings.sshUsername}@{settings.mediaServerIp}) : {modalCopy.commandPreview}
            </div>

            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setPendingAction(null)}
                className="rounded-lg border border-white/[0.1] bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-slate-200 whitespace-nowrap hover:bg-white/[0.09] focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={handleConfirmCritical}
                className={`rounded-lg px-4 py-2 text-xs font-medium text-white whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#60CDFF] ${
                  modalCopy.tone === 'danger'
                    ? 'bg-[#DC2626] hover:bg-[#EF4444]'
                    : 'bg-[#D97706] hover:bg-[#F59E0B]'
                }`}
              >
                {modalCopy.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
