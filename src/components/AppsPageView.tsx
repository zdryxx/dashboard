import { FormEvent, useState } from 'react';
import {
  ArrowDownToLine,
  ExternalLink,
  FolderOpen,
  Gamepad2,
  Loader2,
  Package,
  Play,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { AlertLevel } from '../utils/alertStore';
import {
  CustomAppItem,
  GameItem,
  LauncherInfo,
  WingetAppItem,
  buildCustomAppDismissKey,
  cleanVersionString,
  createAutoDetectedCandidateApps,
  createInitialCustomApps,
  createInitialGamesAndLaunchers,
  createInitialWingetApps,
  filterCustomApps,
  filterGames,
  filterWingetApps,
  isNewerVersion,
  mergeDetectedCustomApps,
  validateCustomAppDraft,
} from '../utils/appsEngine';

type SubTabId = 'winget' | 'custom' | 'games';

interface AppsPageViewProps {
  onAddAlert: (level: AlertLevel, message: string, source: string) => void;
}

export function AppsPageView({ onAddAlert }: AppsPageViewProps) {
  const [activeSubTab, setActiveSubTab] = useState<SubTabId>('winget');
  const [searchQuery, setSearchQuery] = useState('');
  const [isScanning, setIsScanning] = useState(false);

  // Onglet 1 : Winget
  const [wingetApps, setWingetApps] = useState<WingetAppItem[]>(() => createInitialWingetApps());
  const [showUpdatesOnly, setShowUpdatesOnly] = useState(false);

  // Onglet 2 : Applis indépendantes / GitHub
  const [customApps, setCustomApps] = useState<CustomAppItem[]>(() => createInitialCustomApps());
  const [dismissedKeys, setDismissedKeys] = useState<Set<string>>(() => new Set());
  const [portableFolders, setPortableFolders] = useState<string[]>([]);
  const [portableFolderInput, setPortableFolderInput] = useState('');
  const [isPortableFormOpen, setIsPortableFormOpen] = useState(false);
  const [isScanningLocal, setIsScanningLocal] = useState(false);
  const [isAddFormOpen, setIsAddFormOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newExePath, setNewExePath] = useState('');
  const [newManualVersion, setNewManualVersion] = useState('');
  const [newGitHubRepo, setNewGitHubRepo] = useState('');
  const [formError, setFormError] = useState('');

  // Onglet 3 : Jeux & Launchers détectés
  const [{ launchers, games }] = useState<{ launchers: LauncherInfo[]; games: GameItem[] }>(() =>
    createInitialGamesAndLaunchers()
  );
  const [selectedLauncher, setSelectedLauncher] = useState('Tous');

  const wingetUpdateCount = wingetApps.filter((a) => a.hasUpdate).length;
  const customUpdateCount = customApps.filter((a) => a.hasUpdate).length;

  const filteredWinget = filterWingetApps(wingetApps, searchQuery, showUpdatesOnly);
  const filteredCustom = filterCustomApps(customApps, searchQuery);
  const filteredGames = filterGames(games, searchQuery, selectedLauncher);

  const runIndependentAutoScan = (silentSummary = false, foldersOverride?: string[]) => {
    const folders = foldersOverride ?? portableFolders;
    const candidates = createAutoDetectedCandidateApps(folders);
    const { merged, addedCount } = mergeDetectedCustomApps(
      customApps,
      candidates,
      wingetApps,
      dismissedKeys
    );
    setCustomApps(merged);
    if (!silentSummary) {
      const ghUpdates = merged.filter((a) => a.hasUpdate).length;
      onAddAlert(
        'Info',
        addedCount > 0
          ? `Scan local terminé : ${addedCount} appli(s) ajoutée(s) (${ghUpdates} MAJ GitHub disponible(s)).`
          : `Scan local terminé : aucune nouvelle appli hors Winget détectée (${ghUpdates} MAJ GitHub).`,
        'Applis indépendantes'
      );
    }
    return { merged, addedCount };
  };

  const handleScanLocalApps = () => {
    if (isScanningLocal) return;
    setIsScanningLocal(true);
    window.setTimeout(() => {
      runIndependentAutoScan(false);
      setIsScanningLocal(false);
    }, 400);
  };

  const handleAddPortableFolder = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = portableFolderInput.trim() || 'C:\\Outils';
    if (portableFolders.some((f) => f.toLowerCase() === trimmed.toLowerCase())) {
      setIsPortableFormOpen(false);
      return;
    }
    const nextFolders = [...portableFolders, trimmed];
    setPortableFolders(nextFolders);
    setPortableFolderInput('');
    setIsPortableFormOpen(false);
    runIndependentAutoScan(false, nextFolders);
  };

  const handleRemovePortableFolder = (folder: string) => {
    setPortableFolders((prev) => prev.filter((item) => item !== folder));
  };

  const handleRefreshScan = () => {
    if (isScanning) return;
    setIsScanning(true);
    window.setTimeout(() => {
      const { merged } = runIndependentAutoScan(true);
      const nextCustomUpdates = merged.filter((a) => a.hasUpdate).length;
      setIsScanning(false);
      if (wingetUpdateCount > 0 || nextCustomUpdates > 0) {
        const parts: string[] = [];
        if (wingetUpdateCount > 0) parts.push(`${wingetUpdateCount} mise(s) à jour Winget`);
        if (nextCustomUpdates > 0) parts.push(`${nextCustomUpdates} mise(s) à jour GitHub`);
        onAddAlert(
          'Info',
          `Scan terminé : ${parts.join(' et ')} disponible(s).`,
          'Logiciels & Jeux'
        );
      } else {
        onAddAlert(
          'Info',
          `Scan terminé : ${wingetApps.length} logiciels, ${merged.length} applis locales et ${games.length} jeux à jour.`,
          'Logiciels & Jeux'
        );
      }
    }, 650);
  };

  const handleUpdateWingetApp = (app: WingetAppItem) => {
    if (app.isUpdating) return;
    setWingetApps((prev) =>
      prev.map((item) => (item.id === app.id ? { ...item, isUpdating: true } : item))
    );

    window.setTimeout(() => {
      setWingetApps((prev) =>
        prev.map((item) =>
          item.id === app.id
            ? {
                ...item,
                installedVersion: item.availableVersion || item.installedVersion,
                availableVersion: '',
                hasUpdate: false,
                isUpdating: false,
              }
            : item
        )
      );
      onAddAlert(
        'Info',
        `Mise à jour Winget terminée pour ${app.name} (${app.availableVersion}).`,
        'Winget'
      );
    }, 700);
  };

  const handleBrowseSampleExe = () => {
    if (!newExePath) {
      setNewExePath('D:\\Portables\\Obsidian\\Obsidian.exe');
    }
    if (!newName) {
      setNewName('Obsidian Portable');
    }
    if (!newManualVersion) {
      setNewManualVersion('1.7.7');
    }
  };

  const handleAddCustomApp = (event: FormEvent) => {
    event.preventDefault();
    const validation = validateCustomAppDraft({
      name: newName,
      executablePath: newExePath,
      manualVersion: newManualVersion,
      gitHubRepo: newGitHubRepo,
    });

    if (!validation.valid) {
      setFormError(validation.error ?? 'Champs invalides.');
      return;
    }

    const cleanRepo = newGitHubRepo.trim().replace(/^\/+|\/+$/g, '') || undefined;
    const installed = cleanVersionString(newManualVersion) || '1.0.0';
    const simulatedLatest = cleanRepo ? '1.8.0' : undefined;
    const hasUpdate = simulatedLatest ? isNewerVersion(installed, simulatedLatest) : false;

    const created: CustomAppItem = {
      id: `custom-${Date.now()}`,
      name: newName.trim(),
      executablePath: newExePath.trim(),
      gitHubRepo: cleanRepo,
      installedVersion: installed,
      latestVersion: simulatedLatest,
      releaseUrl: cleanRepo ? `https://github.com/${cleanRepo}/releases/latest` : undefined,
      hasUpdate,
    };

    setCustomApps((prev) => [created, ...prev]);
    setNewName('');
    setNewExePath('');
    setNewManualVersion('');
    setNewGitHubRepo('');
    setFormError('');
    setIsAddFormOpen(false);

    onAddAlert(
      'Info',
      `Application « ${created.name} » ajoutée à custom_apps.json${hasUpdate ? ` (MAJ GitHub ${simulatedLatest} détectée)` : ''}.`,
      'Applis indépendantes'
    );
  };

  const handleRemoveCustomApp = (app: CustomAppItem) => {
    setCustomApps((prev) => prev.filter((item) => item.id !== app.id));
    setDismissedKeys((prev) => {
      const next = new Set(prev);
      next.add(buildCustomAppDismissKey(app));
      return next;
    });
    onAddAlert('Info', `Application « ${app.name} » retirée du suivi.`, 'Applis indépendantes');
  };

  const handleLaunchCustomApp = (app: CustomAppItem) => {
    onAddAlert('Info', `Lancement de ${app.name} (${app.executablePath}).`, 'Applis indépendantes');
  };

  const handleOpenRelease = (app: CustomAppItem) => {
    if (!app.releaseUrl) return;
    onAddAlert('Info', `Ouverture de la page Release GitHub : ${app.releaseUrl}`, 'GitHub');
  };

  const handleLaunchGame = (game: GameItem) => {
    onAddAlert(
      'Info',
      `Lancement de « ${game.name} » via ${game.launcherName} (${game.launchUriOrPath}).`,
      'Jeux'
    );
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-white">Logiciels &amp; Jeux</h1>
        <p className="text-sm text-slate-400">
          {wingetApps.length} logiciels Winget ({wingetUpdateCount} MAJ) · {customApps.length} applis locales · {games.length} jeux détectés sur {launchers.length} launchers.
        </p>
      </header>

      {/* Barre de recherche en temps réel + Actualiser le scan */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label="Rechercher un logiciel, une appli GitHub ou un jeu"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Rechercher un logiciel, une appli GitHub ou un jeu..."
            className="w-full rounded-lg border border-white/[0.1] bg-black/30 py-2.5 pr-9 pl-10 text-sm text-white placeholder:text-slate-500 focus:border-[#60CDFF] focus:outline-none"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Effacer la recherche"
              className="absolute top-1/2 right-2.5 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-slate-400 hover:bg-white/[0.08] hover:text-white"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <button
          type="button"
          onClick={handleRefreshScan}
          disabled={isScanning}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#0078D4] px-4 py-2.5 text-sm font-medium text-white whitespace-nowrap transition-colors hover:bg-[#1084DD] disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
        >
          {isScanning ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
          )}
          Actualiser le scan
        </button>
      </div>

      {/* 3 sous-onglets (TabControl WPF-UI) */}
      <div
        role="tablist"
        aria-label="Catégories Logiciels et Jeux"
        className="flex flex-wrap items-center gap-1 border-b border-white/[0.08] pb-2"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'winget'}
          onClick={() => setActiveSubTab('winget')}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-[#60CDFF] ${
            activeSubTab === 'winget'
              ? 'bg-white/[0.1] text-white'
              : 'text-slate-400 hover:bg-white/[0.05] hover:text-slate-200'
          }`}
        >
          <Package className="h-4 w-4 text-[#60CDFF]" aria-hidden="true" />
          Logiciels (Winget)
          <span className="font-mono text-xs text-slate-400 tabular-nums">({wingetApps.length})</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'custom'}
          onClick={() => setActiveSubTab('custom')}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-[#60CDFF] ${
            activeSubTab === 'custom'
              ? 'bg-white/[0.1] text-white'
              : 'text-slate-400 hover:bg-white/[0.05] hover:text-slate-200'
          }`}
        >
          <FolderOpen className="h-4 w-4 text-[#60CDFF]" aria-hidden="true" />
          Applis indépendantes / GitHub
          <span className="font-mono text-xs text-slate-400 tabular-nums">({customApps.length})</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'games'}
          onClick={() => setActiveSubTab('games')}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-[#60CDFF] ${
            activeSubTab === 'games'
              ? 'bg-white/[0.1] text-white'
              : 'text-slate-400 hover:bg-white/[0.05] hover:text-slate-200'
          }`}
        >
          <Gamepad2 className="h-4 w-4 text-[#60CDFF]" aria-hidden="true" />
          Jeux
          <span className="font-mono text-xs text-slate-400 tabular-nums">({games.length})</span>
        </button>
      </div>

      {/* ONGLET 1 : LOGICIELS (WINGET) */}
      {activeSubTab === 'winget' && (
        <section aria-label="Logiciels Winget" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2.5 text-sm text-slate-200">
              <input
                type="checkbox"
                checked={showUpdatesOnly}
                onChange={(e) => setShowUpdatesOnly(e.target.checked)}
                className="h-4 w-4 rounded accent-[#0078D4]"
              />
              Mises à jour uniquement
            </label>
            <span className="font-mono text-xs text-slate-400 tabular-nums">
              {wingetUpdateCount} mise{wingetUpdateCount > 1 ? 's' : ''} à jour disponible{wingetUpdateCount > 1 ? 's' : ''}
            </span>
          </div>

          {filteredWinget.length === 0 ? (
            <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-8 text-center text-sm text-slate-400">
              Aucun logiciel Winget ne correspond au filtre actuel.
            </div>
          ) : (
            <ul className="space-y-2.5">
              {filteredWinget.map((app) => (
                <li
                  key={app.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 py-3.5 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-white">{app.name}</p>
                    <p className="mt-0.5 truncate font-mono text-xs text-slate-400">{app.id}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 shrink-0">
                    <span className="font-mono text-xs text-slate-200 tabular-nums">
                      {app.hasUpdate && app.availableVersion
                        ? `${app.installedVersion} → ${app.availableVersion}`
                        : app.installedVersion}
                    </span>
                    {app.hasUpdate ? (
                      <button
                        type="button"
                        onClick={() => handleUpdateWingetApp(app)}
                        disabled={app.isUpdating}
                        aria-label={`Mettre à jour ${app.name}`}
                        className="inline-flex min-w-[116px] items-center justify-center gap-1.5 rounded-lg bg-[#0078D4] px-3 py-1.5 text-xs font-medium text-white whitespace-nowrap transition-colors hover:bg-[#1084DD] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
                      >
                        {app.isUpdating ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <ArrowDownToLine className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        {app.isUpdating ? 'Mise à jour...' : 'Mettre à jour'}
                      </button>
                    ) : (
                      <span className="min-w-[116px] text-right text-xs text-emerald-400">À jour</span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* ONGLET 2 : APPLIS INDÉPENDANTES / GITHUB */}
      {activeSubTab === 'custom' && (
        <section aria-label="Applications indépendantes et GitHub" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-400">
              Registre GitHub + dossiers portables (profondeur 2) · Stocké dans{' '}
              <span className="font-mono text-slate-300">%AppData%\MonDashboard\custom_apps.json</span>
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setIsPortableFormOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] px-3 py-2 text-xs font-medium text-slate-200 whitespace-nowrap transition-colors hover:bg-white/[0.09] focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
              >
                <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                Dossier portable
              </button>
              <button
                type="button"
                onClick={handleScanLocalApps}
                disabled={isScanningLocal}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] px-3 py-2 text-xs font-medium text-slate-200 whitespace-nowrap transition-colors hover:bg-white/[0.09] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
              >
                {isScanningLocal ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Search className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                Scanner les applis locales
              </button>
              <button
                type="button"
                onClick={() => {
                  setFormError('');
                  setIsAddFormOpen((v) => !v);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0078D4] px-3.5 py-2 text-xs font-medium text-white whitespace-nowrap transition-colors hover:bg-[#1084DD] focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Ajouter une appli
              </button>
            </div>
          </div>

          {isPortableFormOpen ? (
            <form
              onSubmit={handleAddPortableFolder}
              className="flex flex-wrap items-center gap-2 rounded-xl border border-white/[0.1] bg-white/[0.03] px-4 py-3"
            >
              <input
                type="text"
                aria-label="Chemin du dossier portable à scanner"
                value={portableFolderInput}
                onChange={(e) => setPortableFolderInput(e.target.value)}
                placeholder="ex. C:\Outils ou D:\Portables"
                className="min-w-[220px] flex-1 rounded-lg border border-white/[0.12] bg-black/30 px-3 py-1.5 font-mono text-xs text-white placeholder:text-slate-500 focus:border-[#60CDFF] focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-lg bg-[#0078D4] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1084DD]"
              >
                Ajouter et scanner
              </button>
              <button
                type="button"
                onClick={() => setIsPortableFormOpen(false)}
                className="rounded-lg border border-white/[0.1] bg-white/[0.04] px-3 py-1.5 text-xs text-slate-300 hover:bg-white/[0.08]"
              >
                Annuler
              </button>
            </form>
          ) : null}

          {portableFolders.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
              <span>Dossiers portables scannés :</span>
              {portableFolders.map((folder) => (
                <span
                  key={folder}
                  className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.1] bg-black/25 px-2.5 py-1 font-mono text-[11px] text-slate-200"
                >
                  {folder}
                  <button
                    type="button"
                    onClick={() => handleRemovePortableFolder(folder)}
                    aria-label={`Retirer le dossier ${folder}`}
                    className="text-slate-400 hover:text-red-400"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </span>
              ))}
            </div>
          ) : null}

          {isAddFormOpen ? (
            <form
              onSubmit={handleAddCustomApp}
              noValidate
              className="rounded-xl border border-white/[0.1] bg-white/[0.035] p-5 space-y-4"
            >
              <h2 className="text-sm font-semibold text-white">
                Nouvelle application indépendante / GitHub
              </h2>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label htmlFor="custom-app-name" className="block text-xs text-slate-300">
                    Nom de l&apos;application
                  </label>
                  <input
                    id="custom-app-name"
                    type="text"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="ex. LibreHardwareMonitor"
                    className="mt-1 w-full rounded-lg border border-white/[0.12] bg-black/30 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-[#60CDFF] focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="custom-app-repo" className="block text-xs text-slate-300">
                    Dépôt GitHub (optionnel, format owner/repo)
                  </label>
                  <input
                    id="custom-app-repo"
                    type="text"
                    value={newGitHubRepo}
                    onChange={(e) => setNewGitHubRepo(e.target.value)}
                    placeholder="LibreHardwareMonitor/LibreHardwareMonitor"
                    className="mt-1 w-full rounded-lg border border-white/[0.12] bg-black/30 px-3 py-2 font-mono text-sm text-white placeholder:text-slate-500 focus:border-[#60CDFF] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-[1fr_auto_180px] md:items-end">
                <div>
                  <label htmlFor="custom-app-exe" className="block text-xs text-slate-300">
                    Exécutable (.exe)
                  </label>
                  <input
                    id="custom-app-exe"
                    type="text"
                    value={newExePath}
                    onChange={(e) => setNewExePath(e.target.value)}
                    placeholder="C:\Tools\App.exe"
                    className="mt-1 w-full rounded-lg border border-white/[0.12] bg-black/30 px-3 py-2 font-mono text-sm text-white placeholder:text-slate-500 focus:border-[#60CDFF] focus:outline-none"
                  />
                </div>

                <button
                  type="button"
                  onClick={handleBrowseSampleExe}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.05] px-3 py-2 text-xs font-medium text-slate-200 whitespace-nowrap hover:bg-white/[0.09] focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
                >
                  <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                  Parcourir (.exe)
                </button>

                <div>
                  <label htmlFor="custom-app-version" className="block text-xs text-slate-300">
                    Version manuelle (optionnel)
                  </label>
                  <input
                    id="custom-app-version"
                    type="text"
                    value={newManualVersion}
                    onChange={(e) => setNewManualVersion(e.target.value)}
                    placeholder="Auto depuis .exe"
                    className="mt-1 w-full rounded-lg border border-white/[0.12] bg-black/30 px-3 py-2 font-mono text-sm text-white placeholder:text-slate-500 focus:border-[#60CDFF] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <p role="alert" className="text-xs text-red-400">
                  {formError}
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setIsAddFormOpen(false);
                      setFormError('');
                    }}
                    className="rounded-lg border border-white/[0.1] bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.08]"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    className="rounded-lg bg-[#0078D4] px-4 py-2 text-xs font-medium text-white hover:bg-[#1084DD]"
                  >
                    Enregistrer l&apos;appli
                  </button>
                </div>
              </div>
            </form>
          ) : null}

          {filteredCustom.length === 0 ? (
            <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-8 text-center text-sm text-slate-400">
              Aucune application indépendante ne correspond à votre recherche.
            </div>
          ) : (
            <ul className="space-y-2.5">
              {filteredCustom.map((app) => (
                <li
                  key={app.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 py-3.5 lg:flex-row lg:items-center"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-white">{app.name}</p>
                      {app.hasUpdate ? (
                        <span className="text-xs font-semibold text-[#FBBF24]">· MAJ dispo</span>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                      <span className="font-mono tabular-nums">Locale : {app.installedVersion}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-[#60CDFF] tabular-nums">
                        GitHub : {app.latestVersion ?? '—'}
                      </span>
                      {app.gitHubRepo ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate font-mono text-slate-500">{app.gitHubRepo}</span>
                        </>
                      ) : null}
                      {app.detectionSource ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-slate-500">{app.detectionSource}</span>
                        </>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleLaunchCustomApp(app)}
                      aria-label={`Lancer ${app.name}`}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0078D4] px-3 py-1.5 text-xs font-medium text-white whitespace-nowrap transition-colors hover:bg-[#1084DD] focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
                    >
                      <Play className="h-3.5 w-3.5" aria-hidden="true" />
                      Lancer
                    </button>
                    {app.releaseUrl ? (
                      <button
                        type="button"
                        onClick={() => handleOpenRelease(app)}
                        aria-label={`Voir la Release ${app.name}`}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-slate-200 whitespace-nowrap transition-colors hover:bg-white/[0.09] focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
                      >
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        Voir la Release
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => handleRemoveCustomApp(app)}
                      aria-label={`Supprimer ${app.name}`}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/[0.08] hover:text-red-400 focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* ONGLET 3 : JEUX & LAUNCHERS DÉTECTÉS */}
      {activeSubTab === 'games' && (
        <section aria-label="Jeux installés par launcher détecté" className="space-y-4">
          <div
            role="group"
            aria-label="Filtrer par launcher détecté"
            className="flex flex-wrap items-center gap-1.5"
          >
            <button
              type="button"
              aria-pressed={selectedLauncher === 'Tous'}
              onClick={() => setSelectedLauncher('Tous')}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-[#60CDFF] ${
                selectedLauncher === 'Tous'
                  ? 'bg-[#0078D4] text-white'
                  : 'border border-white/[0.08] bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
              }`}
            >
              Tous ({games.length})
            </button>
            {launchers.map((launcher) => {
              const isSelected = selectedLauncher === launcher.name;
              return (
                <button
                  key={launcher.name}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setSelectedLauncher(launcher.name)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-[#60CDFF] ${
                    isSelected
                      ? 'bg-[#0078D4] text-white'
                      : 'border border-white/[0.08] bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
                  }`}
                >
                  {launcher.name} ({launcher.gameCount})
                </button>
              );
            })}
          </div>

          {filteredGames.length === 0 ? (
            <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-8 text-center text-sm text-slate-400">
              Aucun jeu ne correspond au filtre actuel.
            </div>
          ) : (
            <ul className="space-y-2.5">
              {filteredGames.map((game) => (
                <li
                  key={game.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 py-3.5 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-white">{game.name}</p>
                      {game.hasUpdate ? (
                        <span className="text-xs font-semibold text-[#FBBF24]">· MAJ Steam</span>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                      <span className="font-medium text-[#60CDFF]">{game.launcherName}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{game.version}</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleLaunchGame(game)}
                    aria-label={`Jouer à ${game.name}`}
                    className="inline-flex min-w-[92px] items-center justify-center gap-1.5 self-start rounded-lg bg-[#0078D4] px-3.5 py-1.5 text-xs font-medium text-white whitespace-nowrap transition-colors hover:bg-[#1084DD] sm:self-auto focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
                  >
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    Jouer
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
