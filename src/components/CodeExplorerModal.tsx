import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Download, FileCode2, FolderOpen, X } from 'lucide-react';
import {
  MON_DASHBOARD_FILES,
  ProjectFile,
  triggerProjectZipDownload,
} from '../utils/projectFiles';

interface CodeExplorerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onZipDownloaded: (fileCount: number) => void;
}

export function CodeExplorerModal({
  isOpen,
  onClose,
  onZipDownloaded,
}: CodeExplorerModalProps) {
  const [selectedPath, setSelectedPath] = useState<string>(
    MON_DASHBOARD_FILES[0]?.path ?? 'MonDashboard/MonDashboard.csproj'
  );
  const [copiedPath, setCopiedPath] = useState<string | null>(null);
  const [downloadedOnce, setDownloadedOnce] = useState(false);

  const groupedByFolder = useMemo(() => {
    const map = new Map<string, ProjectFile[]>();
    for (const file of MON_DASHBOARD_FILES) {
      const list = map.get(file.folder) ?? [];
      list.push(file);
      map.set(file.folder, list);
    }
    return Array.from(map.entries());
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  const activeFile =
    MON_DASHBOARD_FILES.find((f) => f.path === selectedPath) ?? MON_DASHBOARD_FILES[0];

  const handleCopyFile = async () => {
    if (!activeFile) return;
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopiedPath(activeFile.path);
      setTimeout(() => setCopiedPath(null), 1800);
    } catch {
      // Clipboard fallback ignored silently
    }
  };

  const handleDownloadZip = () => {
    const count = triggerProjectZipDownload();
    setDownloadedOnce(true);
    onZipDownloaded(count);
    setTimeout(() => setDownloadedOnce(false), 2500);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="code-explorer-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm sm:p-6"
    >
      <div className="flex h-[88vh] w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-white/[0.1] bg-[#16181D] shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.08] px-5 py-4">
          <div className="min-w-0">
            <h2 id="code-explorer-title" className="text-base font-semibold text-white">
              Projet C# .NET 8 — MonDashboard
            </h2>
            <p className="mt-0.5 text-xs text-slate-400 tabular-nums">
              {MON_DASHBOARD_FILES.length} fichiers prêts à compiler · net8.0-windows · WPF-UI · LibreHardwareMonitorLib · LiveChartsCore · SSH.NET · AudioSwitcher · DPAPI
            </p>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleDownloadZip}
              className="inline-flex items-center gap-2 rounded-lg bg-[#0078D4] px-4 py-2 text-sm font-medium text-white whitespace-nowrap transition-colors hover:bg-[#1084DD] focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
            >
              {downloadedOnce ? (
                <Check className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Download className="h-4 w-4" aria-hidden="true" />
              )}
              {downloadedOnce ? 'Archive téléchargée' : 'Télécharger MonDashboard.zip'}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer l'explorateur de code"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/[0.08] text-slate-300 transition-colors hover:bg-white/[0.07] hover:text-white focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <nav
            aria-label="Arborescence du projet MonDashboard"
            className="w-full shrink-0 overflow-y-auto border-b border-white/[0.08] bg-[#121418] p-3 md:w-72 md:border-r md:border-b-0"
          >
            {groupedByFolder.map(([folder, files]) => (
              <div key={folder} className="mb-3 last:mb-0">
                <div className="flex items-center gap-2 px-2 py-1 text-xs font-medium text-slate-400">
                  <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[#60CDFF]" aria-hidden="true" />
                  <span className="truncate font-mono">{folder}/</span>
                </div>
                <ul className="mt-0.5 space-y-0.5">
                  {files.map((file) => {
                    const isSelected = activeFile?.path === file.path;
                    return (
                      <li key={file.path}>
                        <button
                          type="button"
                          onClick={() => setSelectedPath(file.path)}
                          className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left font-mono text-xs transition-colors focus-visible:outline-2 focus-visible:outline-[#60CDFF] ${
                            isSelected
                              ? 'bg-[#0078D4]/25 text-white'
                              : 'text-slate-300 hover:bg-white/[0.05] hover:text-white'
                          }`}
                        >
                          <FileCode2
                            className={`h-3.5 w-3.5 shrink-0 ${
                              isSelected ? 'text-[#60CDFF]' : 'text-slate-500'
                            }`}
                            aria-hidden="true"
                          />
                          <span className="truncate">{file.fileName}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </nav>

          <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-[#0F1115]">
            {activeFile ? (
              <>
                <div className="flex items-center justify-between gap-3 border-b border-white/[0.07] px-4 py-2.5">
                  <div className="min-w-0 font-mono text-xs text-slate-300 truncate">
                    {activeFile.path} · {activeFile.lineCount} lignes
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyFile}
                    className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.1] bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-slate-200 whitespace-nowrap transition-colors hover:bg-white/[0.09] focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
                  >
                    {copiedPath === activeFile.path ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                        Copié
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        Copier
                      </>
                    )}
                  </button>
                </div>
                <div className="flex-1 overflow-auto p-4">
                  <pre className="font-mono text-xs leading-relaxed text-slate-200">
                    <code>{activeFile.content}</code>
                  </pre>
                </div>
              </>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
