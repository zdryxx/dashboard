import { BellPlus, Monitor, Maximize2 } from 'lucide-react';

interface SystemTrayBarProps {
  alertCount: number;
  onRestore: () => void;
  onEmitTrayAlert: () => void;
}

export function SystemTrayBar({
  alertCount,
  onRestore,
  onEmitTrayAlert,
}: SystemTrayBarProps) {
  return (
    <div className="mica-canvas flex min-h-screen flex-col items-center justify-center p-6">
      <div className="w-full max-w-md rounded-xl border border-white/[0.09] bg-[#1A1C22]/90 p-6 text-center shadow-2xl">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#0078D4]/20 text-[#60CDFF]">
          <Monitor className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="mt-4 text-lg font-semibold text-white">
          MonDashboard réduit dans la zone de notification
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-400">
          L&apos;application reste active en arrière-plan près de l&apos;horloge Windows sans se fermer ({alertCount} alerte{alertCount > 1 ? 's' : ''} en mémoire).
        </p>

        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
          <button
            type="button"
            onClick={onRestore}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#0078D4] px-4 py-2.5 text-sm font-medium text-white whitespace-nowrap transition-colors hover:bg-[#1084DD] focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
          >
            <Maximize2 className="h-4 w-4" aria-hidden="true" />
            Ouvrir le Dashboard
          </button>
          <button
            type="button"
            onClick={onEmitTrayAlert}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/[0.1] bg-white/[0.04] px-4 py-2.5 text-sm font-medium text-slate-200 whitespace-nowrap transition-colors hover:bg-white/[0.08] focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
          >
            <BellPlus className="h-4 w-4" aria-hidden="true" />
            Alerte depuis le Tray
          </button>
        </div>
      </div>

      {/* Simulation barre des tâches Windows 11 en bas d'écran */}
      <div
        aria-label="Zone de notification Windows 11 simulée"
        className="fixed right-4 bottom-4 flex items-center gap-3 rounded-lg border border-white/[0.1] bg-[#181A20]/95 px-3.5 py-2 text-xs text-slate-300 shadow-lg backdrop-blur-md"
      >
        <button
          type="button"
          onClick={onRestore}
          className="inline-flex items-center gap-2 rounded px-2 py-1 font-medium text-white transition-colors hover:bg-white/[0.08] focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
        >
          <Monitor className="h-3.5 w-3.5 text-[#60CDFF]" aria-hidden="true" />
          MonDashboard (Tray)
        </button>
        <span className="text-slate-600" aria-hidden="true">
          |
        </span>
        <span className="font-mono text-slate-400 tabular-nums">
          {new Date().toTimeString().slice(0, 5)}
        </span>
      </div>
    </div>
  );
}
