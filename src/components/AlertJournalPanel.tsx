import { AlertTriangle, CheckCircle2, Info, OctagonAlert, Trash2, X } from 'lucide-react';
import {
  AlertFilter,
  AlertItem,
  AlertLevel,
  countAlertsByLevel,
  filterAlerts,
  getLevelLabel,
} from '../utils/alertStore';

interface AlertJournalPanelProps {
  alerts: AlertItem[];
  activeFilter: AlertFilter;
  onFilterChange: (filter: AlertFilter) => void;
  onRemoveAlert: (id: string) => void;
  onClearAlerts: () => void;
  onClose: () => void;
}

const FILTER_OPTIONS: { value: AlertFilter; label: string }[] = [
  { value: 'All', label: 'Toutes' },
  { value: 'Info', label: 'Info' },
  { value: 'Warning', label: 'Avert.' },
  { value: 'Critical', label: 'Critique' },
];

function LevelVisual({ level }: { level: AlertLevel }) {
  if (level === 'Critical') {
    return <OctagonAlert className="h-4 w-4 shrink-0 text-[#F87171]" aria-hidden="true" />;
  }
  if (level === 'Warning') {
    return <AlertTriangle className="h-4 w-4 shrink-0 text-[#FBBF24]" aria-hidden="true" />;
  }
  return <Info className="h-4 w-4 shrink-0 text-[#60CDFF]" aria-hidden="true" />;
}

function getLevelTextColor(level: AlertLevel): string {
  if (level === 'Critical') return 'text-[#F87171]';
  if (level === 'Warning') return 'text-[#FBBF24]';
  return 'text-[#60CDFF]';
}

export function AlertJournalPanel({
  alerts,
  activeFilter,
  onFilterChange,
  onRemoveAlert,
  onClearAlerts,
  onClose,
}: AlertJournalPanelProps) {
  const filtered = filterAlerts(alerts, activeFilter);
  const counts = countAlertsByLevel(alerts);

  return (
    <aside
      aria-label="Journal des alertes"
      className="mica-pane flex h-full w-full flex-col border-l border-white/[0.08] lg:w-[356px] lg:shrink-0"
    >
      <div className="flex items-start justify-between gap-3 border-b border-white/[0.07] px-5 py-4">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold tracking-tight text-white">
            Journal des alertes
          </h2>
          <p className="mt-0.5 text-xs text-slate-400 tabular-nums">
            {alerts.length} événement{alerts.length > 1 ? 's' : ''}
            {counts.Critical > 0 ? ` · ${counts.Critical} critique${counts.Critical > 1 ? 's' : ''}` : ''}
          </p>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onClearAlerts}
            disabled={alerts.length === 0}
            aria-label="Effacer tout le journal des alertes"
            title="Effacer tout le journal"
            className="flex h-8 w-8 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-white/[0.07] hover:text-white disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Masquer le journal des alertes"
            title="Masquer le journal"
            className="flex h-8 w-8 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-white/[0.07] hover:text-white focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="border-b border-white/[0.07] px-5 py-3">
        <div
          role="group"
          aria-label="Filtrer les alertes par niveau"
          className="grid grid-cols-4 gap-1 rounded-lg bg-black/25 p-1"
        >
          {FILTER_OPTIONS.map((opt) => {
            const isActive = activeFilter === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={isActive}
                onClick={() => onFilterChange(opt.value)}
                className={`rounded-md px-2 py-1.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-[#60CDFF] ${
                  isActive
                    ? 'bg-white/[0.12] text-white'
                    : 'text-slate-400 hover:bg-white/[0.05] hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-3" data-testid="alert-list-container">
        {filtered.length === 0 ? (
          <div className="flex h-full min-h-[220px] flex-col items-center justify-center px-4 text-center">
            <CheckCircle2 className="mb-3 h-7 w-7 text-slate-500" aria-hidden="true" />
            <p className="text-sm font-medium text-slate-300">
              Aucune alerte pour ce filtre
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Utilisez le bouton de test sur Accueil pour vérifier le flux AlertService.
            </p>
          </div>
        ) : (
          <ul className="space-y-2" aria-live="polite">
            {filtered.map((item) => (
              <li
                key={item.id}
                className="rounded-lg border border-white/[0.08] bg-white/[0.03] px-3.5 py-3 transition-colors hover:bg-white/[0.05]"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2 text-xs">
                    <LevelVisual level={item.level} />
                    <span className={`font-semibold whitespace-nowrap ${getLevelTextColor(item.level)}`}>
                      {getLevelLabel(item.level)}
                    </span>
                    <span className="text-slate-600" aria-hidden="true">
                      ·
                    </span>
                    <span className="truncate text-slate-400">{item.source}</span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <time className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {item.formattedTimestamp}
                    </time>
                    <button
                      type="button"
                      onClick={() => onRemoveAlert(item.id)}
                      aria-label={`Supprimer l'alerte ${item.formattedTimestamp}`}
                      className="flex h-6 w-6 items-center justify-center rounded text-slate-500 transition-colors hover:bg-white/[0.08] hover:text-slate-200 focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <p className="mt-1.5 text-[13px] leading-relaxed text-slate-200">
                  {item.message}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}
