import { FormEvent, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Plus,
  Power,
  RefreshCw,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import {
  CheckStatus,
  MonitorDraft,
  MonitorItemState,
  MonitorType,
  buildWolMagicPacket,
  getMonitorTypeLabel,
  getTargetPlaceholder,
  resolveBrowserUrl,
  validateMonitorDraft,
} from '../utils/uptimeEngine';

interface MediaServerPageViewProps {
  monitors: MonitorItemState[];
  defaultIntervalSeconds: number;
  isChecking: boolean;
  onCheckAll: () => void;
  onAddMonitor: (draft: MonitorDraft) => void;
  onRemoveMonitor: (id: string) => void;
  onWakeMonitor: (monitor: MonitorItemState, packetLength: number) => void;
  onOpenMonitorUrl: (monitor: MonitorItemState, resolvedUrl: string) => void;
  onSimulateStatus: (id: string, scenario: 'normal' | 'degraded' | 'down') => void;
}

function getStatusDotClass(status: CheckStatus): string {
  switch (status) {
    case 'Up':
      return 'bg-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.55)]';
    case 'Degraded':
      return 'bg-amber-400 shadow-[0_0_8px_rgba(245,158,11,0.55)]';
    case 'Down':
      return 'bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.6)]';
    default:
      return 'bg-slate-500';
  }
}

function getStatusBadgeClass(status: CheckStatus): string {
  switch (status) {
    case 'Up':
      return 'border-emerald-500/30 bg-emerald-500/12 text-emerald-300';
    case 'Degraded':
      return 'border-amber-500/35 bg-amber-500/12 text-amber-300';
    case 'Down':
      return 'border-red-500/35 bg-red-500/15 text-red-300';
    default:
      return 'border-white/10 bg-white/[0.04] text-slate-400';
  }
}

function getHistoryBarClass(status: CheckStatus): string {
  switch (status) {
    case 'Up':
      return 'bg-emerald-500/85 hover:bg-emerald-400';
    case 'Degraded':
      return 'bg-amber-400/90 hover:bg-amber-300';
    case 'Down':
      return 'bg-red-500/90 hover:bg-red-400';
    default:
      return 'bg-white/[0.09] hover:bg-white/[0.16]';
  }
}

export function MediaServerPageView({
  monitors,
  defaultIntervalSeconds,
  isChecking,
  onCheckAll,
  onAddMonitor,
  onRemoveMonitor,
  onWakeMonitor,
  onOpenMonitorUrl,
  onSimulateStatus,
}: MediaServerPageViewProps) {
  const [isAddFormOpen, setIsAddFormOpen] = useState(false);
  const [name, setName] = useState('');
  const [type, setType] = useState<MonitorType>('Http');
  const [target, setTarget] = useState('');
  const [optionalMacAddress, setOptionalMacAddress] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [expandedDetailsIds, setExpandedDetailsIds] = useState<Record<string, boolean>>({});

  const onlineCount = monitors.filter(
    (m) => m.status === 'Up' || m.status === 'Degraded'
  ).length;
  const degradedCount = monitors.filter((m) => m.status === 'Degraded').length;
  const downCount = monitors.filter((m) => m.status === 'Down').length;

  const summaryLabel =
    monitors.length === 0
      ? 'Aucune cible configurée'
      : `${onlineCount} / ${monitors.length} ${
          monitors.length > 1 ? 'services en ligne' : 'service en ligne'
        }${degradedCount > 0 ? ` · ${degradedCount} dégradé${degradedCount > 1 ? 's' : ''}` : ''}${
          downCount > 0 ? ` · ${downCount} hors ligne` : ''
        }`;

  const toggleDetails = (id: string) => {
    setExpandedDetailsIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const resetForm = () => {
    setName('');
    setType('Http');
    setTarget('');
    setOptionalMacAddress('');
    setFormError(null);
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const draft: MonitorDraft = {
      name,
      type,
      target,
      optionalMacAddress: type === 'Ping' ? optionalMacAddress : undefined,
      intervalSeconds: defaultIntervalSeconds,
      notifyOnDown: true,
    };
    const check = validateMonitorDraft(draft);
    if (!check.valid) {
      setFormError(check.error ?? 'Veuillez vérifier les champs saisis.');
      return;
    }
    onAddMonitor(draft);
    resetForm();
    setIsAddFormOpen(false);
  };

  const handleWake = (monitor: MonitorItemState) => {
    if (!monitor.optionalMacAddress) return;
    const packet = buildWolMagicPacket(monitor.optionalMacAddress);
    if (!packet) return;
    onWakeMonitor(monitor, packet.length);
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-8" data-testid="supervision-page">
      {/* En-tête sobre façon Uptime Kuma */}
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight text-white">Supervision</h1>
            <span
              data-testid="supervision-summary"
              className="inline-flex items-center gap-2 rounded-md border border-white/[0.08] bg-white/[0.04] px-2.5 py-1 text-xs font-medium text-slate-200"
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  monitors.length === 0
                    ? 'bg-slate-500'
                    : downCount > 0
                      ? 'bg-red-500'
                      : degradedCount > 0
                        ? 'bg-amber-400'
                        : 'bg-emerald-400'
                }`}
                aria-hidden="true"
              />
              {summaryLabel}
            </span>
          </div>
          <p className="text-sm text-slate-400">
            Surveillance HTTP, endpoints <span className="font-mono text-slate-300">/api/health</span>, Ping et ports TCP · intervalle {defaultIntervalSeconds} s.
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onCheckAll}
            disabled={isChecking || monitors.length === 0}
            className="inline-flex items-center gap-2 rounded-lg border border-white/[0.1] bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-slate-200 whitespace-nowrap transition-colors hover:bg-white/[0.09] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 text-[#60CDFF] ${isChecking ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            Tester maintenant
          </button>

          <button
            type="button"
            data-testid="toggle-add-monitor-btn"
            onClick={() => {
              setIsAddFormOpen((prev) => !prev);
              setFormError(null);
            }}
            className="accent-btn inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium text-white whitespace-nowrap transition-all focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
          >
            {isAddFormOpen ? (
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            Ajouter une cible
          </button>
        </div>
      </header>

      {/* Formulaire d'ajout repliable : 3 champs essentiels + MAC optionnelle si Ping */}
      {isAddFormOpen ? (
        <section
          data-testid="add-monitor-form-card"
          className="hud-card rounded-xl border border-white/[0.1] bg-white/[0.03] p-5"
        >
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-white">Nouvelle cible à surveiller</h2>
              <p className="text-xs text-slate-400">
                Persistée dans <span className="font-mono">%AppData%\MonDashboard\monitors.json</span> sans SSH ni clé API.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setIsAddFormOpen(false);
                setFormError(null);
              }}
              aria-label="Fermer le formulaire"
              className="rounded-md p-1 text-slate-400 hover:bg-white/[0.08] hover:text-white"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div>
                <label htmlFor="monitor-name" className="block text-xs font-medium text-slate-300">
                  Nom
                </label>
                <input
                  id="monitor-name"
                  type="text"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setFormError(null);
                  }}
                  placeholder="ex. Mon API / PC Salon"
                  className="mt-1.5 w-full rounded-lg border border-white/[0.12] bg-black/30 px-3.5 py-2 text-sm text-white placeholder:text-slate-500 focus:border-[#60CDFF] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="monitor-type" className="block text-xs font-medium text-slate-300">
                  Type
                </label>
                <select
                  id="monitor-type"
                  value={type}
                  onChange={(e) => {
                    setType(e.target.value as MonitorType);
                    setFormError(null);
                  }}
                  className="mt-1.5 w-full rounded-lg border border-white/[0.12] bg-[#181B22] px-3 py-2 text-sm text-white focus:border-[#60CDFF] focus:outline-none"
                >
                  <option value="Http">Site Web (HTTP/HTTPS)</option>
                  <option value="HealthApi">API Health (/api/health)</option>
                  <option value="Ping">PC / Appareil (Ping)</option>
                  <option value="Tcp">Port TCP</option>
                </select>
              </div>

              <div>
                <label htmlFor="monitor-target" className="block text-xs font-medium text-slate-300">
                  URL ou Adresse IP
                </label>
                <input
                  id="monitor-target"
                  type="text"
                  value={target}
                  onChange={(e) => {
                    setTarget(e.target.value);
                    setFormError(null);
                  }}
                  placeholder={getTargetPlaceholder(type)}
                  className="mt-1.5 w-full rounded-lg border border-white/[0.12] bg-black/30 px-3.5 py-2 font-mono text-sm text-white placeholder:text-slate-500 focus:border-[#60CDFF] focus:outline-none"
                />
              </div>
            </div>

            {type === 'Ping' ? (
              <div className="max-w-md" data-testid="monitor-mac-field">
                <label
                  htmlFor="monitor-mac"
                  className="block text-xs font-medium text-slate-400"
                >
                  Adresse MAC pour Wake-on-LAN (optionnel)
                </label>
                <input
                  id="monitor-mac"
                  type="text"
                  value={optionalMacAddress}
                  onChange={(e) => {
                    setOptionalMacAddress(e.target.value);
                    setFormError(null);
                  }}
                  placeholder="ex. AA:BB:CC:DD:EE:FF"
                  className="mt-1.5 w-full rounded-lg border border-white/[0.1] bg-black/25 px-3.5 py-2 font-mono text-sm text-white placeholder:text-slate-500 focus:border-[#60CDFF] focus:outline-none"
                />
              </div>
            ) : null}

            {formError ? (
              <p role="alert" className="text-xs font-medium text-amber-300">
                {formError}
              </p>
            ) : null}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  resetForm();
                  setIsAddFormOpen(false);
                }}
                className="rounded-lg border border-white/[0.1] bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.08]"
              >
                Annuler
              </button>
              <button
                type="submit"
                data-testid="submit-monitor-btn"
                className="accent-btn inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-medium text-white"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Enregistrer la cible
              </button>
            </div>
          </form>
        </section>
      ) : null}

      {/* État vide propre quand aucune cible n'est configurée */}
      {monitors.length === 0 ? (
        <section
          data-testid="supervision-empty-state"
          className="hud-card flex flex-col items-center justify-center rounded-xl border border-dashed border-white/[0.12] bg-white/[0.02] px-6 py-14 text-center"
        >
          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04]">
            <Activity className="accent-icon h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-white">
            Aucune cible supervisée pour le moment
          </h2>
          <p className="mt-1.5 max-w-md text-sm text-slate-400">
            Ajoutez un site web, un endpoint <span className="font-mono text-slate-300">/api/health</span>, un PC sur le réseau local ou un port TCP pour suivre sa disponibilité en temps réel.
          </p>
          <button
            type="button"
            onClick={() => setIsAddFormOpen(true)}
            className="accent-btn mt-5 inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-medium text-white"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Ajouter ma première cible
          </button>
        </section>
      ) : (
        <section className="space-y-3" aria-label="Cibles supervisées">
          {monitors.map((monitor) => {
            const browserUrl = resolveBrowserUrl(monitor.target, monitor.type);
            const hasDetails = monitor.healthDetails.length > 0;
            const isExpanded = Boolean(expandedDetailsIds[monitor.id]);

            return (
              <article
                key={monitor.id}
                data-testid={`monitor-card-${monitor.id}`}
                className="hud-card rounded-xl border border-white/[0.08] bg-white/[0.03] p-4 sm:p-5 space-y-3.5"
              >
                {/* Ligne principale : pastille + nom + cible | latence + badge + uptime */}
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-start gap-3">
                    <span
                      className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${getStatusDotClass(
                        monitor.status
                      )}`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="truncate text-sm font-semibold text-white">
                          {monitor.name}
                        </h2>
                        <span className="rounded border border-white/[0.08] bg-white/[0.04] px-1.5 py-0.5 text-[10px] font-medium text-slate-400">
                          {getMonitorTypeLabel(monitor.type)}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate font-mono text-xs text-slate-400">
                        {monitor.target}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 sm:shrink-0">
                    <span className="font-mono text-xs tabular-nums text-slate-300">
                      {monitor.status === 'Down' || monitor.status === 'Pending'
                        ? '—'
                        : `${monitor.latencyMs} ms`}
                    </span>

                    <span
                      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${getStatusBadgeClass(
                        monitor.status
                      )}`}
                    >
                      {monitor.statusBadge}
                    </span>

                    <span className="font-mono text-xs font-semibold tabular-nums text-white">
                      {monitor.uptimePercent.toFixed(1)} %
                    </span>
                  </div>
                </div>

                {/* Ligne secondaire discrète pour /api/health + détails dépliables */}
                {monitor.healthSummary || hasDetails ? (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                      <span className="font-mono text-[11px] text-slate-300">
                        {monitor.healthSummary}
                      </span>
                      {hasDetails ? (
                        <button
                          type="button"
                          onClick={() => toggleDetails(monitor.id)}
                          aria-expanded={isExpanded}
                          className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-[#60CDFF] hover:bg-white/[0.06]"
                        >
                          <span>Détails ({monitor.healthDetails.length})</span>
                          {isExpanded ? (
                            <ChevronUp className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <ChevronDown className="h-3 w-3" aria-hidden="true" />
                          )}
                        </button>
                      ) : null}
                    </div>

                    {isExpanded && hasDetails ? (
                      <div
                        data-testid={`health-details-${monitor.id}`}
                        className="flex flex-wrap gap-2 rounded-lg border border-white/[0.06] bg-black/25 p-2.5"
                      >
                        {monitor.healthDetails.map((detail) => (
                          <div
                            key={`${monitor.id}-${detail.name}`}
                            className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.08] bg-white/[0.04] px-2.5 py-1 text-[11px]"
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                detail.isDegraded
                                  ? 'bg-amber-400'
                                  : detail.isHealthy
                                    ? 'bg-emerald-400'
                                    : 'bg-red-500'
                              }`}
                              aria-hidden="true"
                            />
                            <span className="text-slate-300">{detail.name}</span>
                            <span className="font-mono font-semibold text-white">
                              {detail.status}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {/* Bande d'historique 30 barres verticales façon Uptime Kuma */}
                <div className="space-y-1">
                  <div
                    role="img"
                    aria-label={`Historique des 30 derniers contrôles de ${monitor.name}`}
                    className="grid h-6 grid-cols-[repeat(30,minmax(0,1fr))] gap-1"
                  >
                    {monitor.history.map((slot, idx) => (
                      <div
                        key={`${monitor.id}-bar-${idx}`}
                        title={`${slot.checkedAt} · ${slot.badge}${
                          slot.latencyMs > 0 ? ` (${slot.latencyMs} ms)` : ''
                        }`}
                        className={`h-full rounded-[3px] transition-colors ${getHistoryBarClass(
                          slot.status
                        )}`}
                      />
                    ))}
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-slate-500">
                    <span>30 derniers contrôles</span>
                    <span className="font-mono tabular-nums">
                      Dernier test : {monitor.lastChecked}
                    </span>
                  </div>
                </div>

                {/* Actions rapides discrètes */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {browserUrl ? (
                      <button
                        type="button"
                        onClick={() => onOpenMonitorUrl(monitor, browserUrl)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-[11px] font-medium text-slate-200 transition-colors hover:bg-white/[0.08]"
                      >
                        <ExternalLink className="h-3 w-3 text-[#60CDFF]" aria-hidden="true" />
                        Ouvrir
                      </button>
                    ) : null}

                    {monitor.optionalMacAddress ? (
                      <button
                        type="button"
                        onClick={() => handleWake(monitor)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-[11px] font-medium text-slate-200 transition-colors hover:bg-white/[0.08]"
                      >
                        <Power className="h-3 w-3 text-emerald-400" aria-hidden="true" />
                        Allumer (WoL)
                      </button>
                    ) : null}

                    <button
                      type="button"
                      onClick={() => onRemoveMonitor(monitor.id)}
                      aria-label={`Supprimer ${monitor.name}`}
                      className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.06] px-2.5 py-1 text-[11px] font-medium text-slate-400 transition-colors hover:border-red-500/30 hover:bg-red-500/10 hover:text-red-300"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                      Supprimer
                    </button>
                  </div>

                  {/* Outils de test d'incident pour vérifier les alertes de transition dans l'aperçu */}
                  <div className="flex items-center gap-1 text-[10px]">
                    <span className="mr-1 text-slate-500 hidden sm:inline">Test état :</span>
                    {monitor.status !== 'Up' ? (
                      <button
                        type="button"
                        onClick={() => onSimulateStatus(monitor.id, 'normal')}
                        className="inline-flex items-center gap-1 rounded border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 text-emerald-300 hover:bg-emerald-500/20"
                      >
                        <CheckCircle2 className="h-2.5 w-2.5" aria-hidden="true" />
                        Rétablir
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => onSimulateStatus(monitor.id, 'degraded')}
                          className="inline-flex items-center gap-1 rounded border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-slate-400 hover:border-amber-500/30 hover:text-amber-300"
                        >
                          <AlertTriangle className="h-2.5 w-2.5" aria-hidden="true" />
                          Dégradé
                        </button>
                        <button
                          type="button"
                          onClick={() => onSimulateStatus(monitor.id, 'down')}
                          className="inline-flex items-center gap-1 rounded border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-slate-400 hover:border-red-500/30 hover:text-red-300"
                        >
                          <WifiOff className="h-2.5 w-2.5" aria-hidden="true" />
                          Coupure
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      )}
    </div>
  );
}
