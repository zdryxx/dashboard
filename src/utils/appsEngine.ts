export interface WingetAppItem {
  id: string;
  name: string;
  installedVersion: string;
  availableVersion: string;
  hasUpdate: boolean;
  isUpdating: boolean;
}

export interface CustomAppItem {
  id: string;
  name: string;
  executablePath: string;
  gitHubRepo?: string;
  installedVersion: string;
  latestVersion?: string;
  releaseUrl?: string;
  hasUpdate: boolean;
  isAutoDetected?: boolean;
  detectionSource?: string;
}

export interface LauncherInfo {
  name: string;
  isInstalled: boolean;
  installPath: string;
  gameCount: number;
}

export interface GameItem {
  id: string;
  name: string;
  launcherName: string;
  version: string;
  installPath: string;
  launchUriOrPath: string;
  hasUpdate: boolean;
}

const GITHUB_REPO_REGEX = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const GITHUB_URL_EXTRACT_REGEX = /github\.com\/([^/\s]+)\/([^/\s#?]+)/i;
const RESERVED_GITHUB_OWNERS = new Set([
  'sponsors',
  'features',
  'orgs',
  'topics',
  'settings',
  'marketplace',
  'explore',
  'about',
  'pricing',
]);

export function extractGitHubRepo(raw?: string | null): string | null {
  if (!raw || !raw.trim()) return null;
  const match = GITHUB_URL_EXTRACT_REGEX.exec(raw);
  if (!match) return null;

  const owner = match[1].trim();
  const repo = match[2]
    .trim()
    .replace(/\.git$/i, '')
    .replace(/[.,;:'")\]}>]+$/, '');

  if (!owner || !repo || RESERVED_GITHUB_OWNERS.has(owner.toLowerCase())) {
    return null;
  }

  const candidate = `${owner}/${repo}`;
  return GITHUB_REPO_REGEX.test(candidate) ? candidate : null;
}

function normalizeAppKey(value?: string | null): string {
  return (value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function buildCustomAppDismissKey(
  app: Pick<CustomAppItem, 'executablePath' | 'gitHubRepo' | 'name'>
): string {
  if (app.executablePath.trim()) {
    return `exe:${app.executablePath.trim().toLowerCase()}`;
  }
  if (app.gitHubRepo?.trim()) {
    return `repo:${app.gitHubRepo.trim().toLowerCase()}`;
  }
  return `name:${normalizeAppKey(app.name)}`;
}

export interface MergeCustomAppsResult {
  merged: CustomAppItem[];
  addedCount: number;
}

export function mergeDetectedCustomApps(
  existing: CustomAppItem[],
  discovered: CustomAppItem[],
  wingetApps: WingetAppItem[],
  dismissedKeys: Set<string>
): MergeCustomAppsResult {
  const wingetNames = new Set(wingetApps.map((w) => normalizeAppKey(w.name)).filter(Boolean));
  const wingetIds = new Set(wingetApps.map((w) => normalizeAppKey(w.id)).filter(Boolean));
  const wingetSegments = new Set(
    wingetApps
      .flatMap((w) => w.id.split('.'))
      .map((seg) => normalizeAppKey(seg))
      .filter((seg) => seg.length >= 4)
  );

  const existingExe = new Set(
    existing.map((a) => a.executablePath.trim().toLowerCase()).filter(Boolean)
  );
  const existingRepo = new Set(
    existing.map((a) => a.gitHubRepo?.trim().toLowerCase() ?? '').filter(Boolean)
  );
  const existingNames = new Set(existing.map((a) => normalizeAppKey(a.name)).filter(Boolean));

  const added: CustomAppItem[] = [];

  for (const candidate of discovered) {
    const dismissKey = buildCustomAppDismissKey(candidate);
    const nameKey = normalizeAppKey(candidate.name);
    const exeKey = candidate.executablePath.trim().toLowerCase();
    const repoKey = candidate.gitHubRepo?.trim().toLowerCase() ?? '';

    if (
      dismissedKeys.has(dismissKey) ||
      (exeKey && dismissedKeys.has(`exe:${exeKey}`)) ||
      (repoKey && dismissedKeys.has(`repo:${repoKey}`)) ||
      (nameKey && dismissedKeys.has(`name:${nameKey}`))
    ) {
      continue;
    }

    // Déduplication par rapport aux logiciels déjà gérés par Winget
    if (
      nameKey &&
      (wingetNames.has(nameKey) || wingetIds.has(nameKey) || wingetSegments.has(nameKey))
    ) {
      continue;
    }

    // Fusion non destructive : ne jamais écraser ni dupliquer une entrée existante
    if (
      (exeKey && existingExe.has(exeKey)) ||
      (repoKey && existingRepo.has(repoKey)) ||
      (nameKey && existingNames.has(nameKey))
    ) {
      continue;
    }

    added.push({
      ...candidate,
      isAutoDetected: true,
    });
    if (exeKey) existingExe.add(exeKey);
    if (repoKey) existingRepo.add(repoKey);
    if (nameKey) existingNames.add(nameKey);
  }

  return {
    merged: [...existing, ...added],
    addedCount: added.length,
  };
}

export function createAutoDetectedCandidateApps(portableFolders: string[] = []): CustomAppItem[] {
  const candidates: CustomAppItem[] = [
    {
      id: 'auto-sharex',
      name: 'ShareX',
      executablePath: 'C:\\Program Files\\ShareX\\ShareX.exe',
      gitHubRepo: 'ShareX/ShareX',
      installedVersion: '16.1.0',
      latestVersion: '17.0.0',
      releaseUrl: 'https://github.com/ShareX/ShareX/releases/tag/v17.0.0',
      hasUpdate: true,
      isAutoDetected: true,
      detectionSource: 'Registre · GitHub',
    },
    {
      id: 'auto-rufus',
      name: 'Rufus Portable',
      executablePath: 'C:\\Users\\Utilisateur\\AppData\\Local\\Programs\\Rufus\\rufus-4.5p.exe',
      gitHubRepo: 'pbatard/rufus',
      installedVersion: '4.5',
      latestVersion: '4.6',
      releaseUrl: 'https://github.com/pbatard/rufus/releases/tag/v4.6',
      hasUpdate: true,
      isAutoDetected: true,
      detectionSource: 'Portable (LocalAppData)',
    },
    {
      // Présent dans Winget : doit être ignoré par la déduplication
      id: 'auto-vscode-dup',
      name: 'Visual Studio Code',
      executablePath: 'C:\\Users\\Utilisateur\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe',
      gitHubRepo: 'microsoft/vscode',
      installedVersion: '1.96.2',
      latestVersion: '1.97.0',
      releaseUrl: 'https://github.com/microsoft/vscode/releases/latest',
      hasUpdate: true,
      isAutoDetected: true,
      detectionSource: 'Portable (LocalAppData)',
    },
  ];

  for (const folder of portableFolders) {
    const clean = folder.trim().replace(/[\\/]+$/, '');
    if (!clean) continue;
    const baseName = clean.split(/[\\/]/).pop() || 'Outils';
    candidates.push({
      id: `auto-folder-${normalizeAppKey(clean)}`,
      name: `HWiNFO64 (${baseName})`,
      executablePath: `${clean}\\HWiNFO64\\HWiNFO64.exe`,
      installedVersion: '8.16',
      hasUpdate: false,
      isAutoDetected: true,
      detectionSource: `Dossier portable (${baseName})`,
    });
  }

  return candidates;
}

export function cleanVersionString(raw?: string | null): string {
  if (!raw) return '';
  let trimmed = raw.trim();
  if (/^v/i.test(trimmed)) {
    trimmed = trimmed.slice(1);
  }
  const plusIdx = trimmed.indexOf('+');
  if (plusIdx > 0) {
    trimmed = trimmed.slice(0, plusIdx);
  }
  const spaceIdx = trimmed.indexOf(' ');
  if (spaceIdx > 0) {
    trimmed = trimmed.slice(0, spaceIdx);
  }
  return trimmed.trim();
}

export function isNewerVersion(installedRaw?: string | null, latestRaw?: string | null): boolean {
  const installed = cleanVersionString(installedRaw);
  const latest = cleanVersionString(latestRaw);
  if (!latest) return false;
  if (!installed) return true;

  const parseNums = (v: string) =>
    v
      .split('-')[0]
      .split('.')
      .filter(Boolean)
      .map((part) => {
        const parsed = Number.parseInt(part, 10);
        return Number.isNaN(parsed) ? 0 : parsed;
      });

  const aParts = parseNums(installed);
  const bParts = parseNums(latest);
  const maxLen = Math.max(aParts.length, bParts.length);

  for (let i = 0; i < maxLen; i++) {
    const a = aParts[i] ?? 0;
    const b = bParts[i] ?? 0;
    if (b > a) return true;
    if (b < a) return false;
  }

  return false;
}

/**
 * Steam StateFlags bitmask:
 * 2 = UpdateRequired, 16 = UpdatePaused, 1024 = UpdateRunning
 */
export function isSteamUpdatePending(stateFlags: number): boolean {
  return (stateFlags & 2) !== 0 || (stateFlags & 16) !== 0 || (stateFlags & 1024) !== 0;
}

export interface ParsedWingetRow {
  name: string;
  id: string;
  version: string;
  available: string;
}

export function parseWingetOutput(rawOutput: string): ParsedWingetRow[] {
  if (!rawOutput.trim()) return [];
  const lines = rawOutput
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.replace(/\x1B\[[0-9;]*[A-Za-z]/g, ''));

  let separatorIdx = -1;
  for (let i = 1; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (trimmed.length >= 20 && /^-+$/.test(trimmed)) {
      separatorIdx = i;
      break;
    }
  }
  if (separatorIdx < 1) return [];

  const header = lines[separatorIdx - 1];
  const findCol = (...names: string[]) => {
    for (const candidate of names) {
      const m = new RegExp(`(?<!\\S)${candidate}(?=\\s|$)`, 'i').exec(header);
      if (m) return m.index;
    }
    return -1;
  };

  const idCol = findCol('Id', 'ID');
  const versionCol = findCol('Version');
  const availCol = findCol('Available', 'Disponible');
  const sourceCol = findCol('Source');

  if (idCol <= 0 || versionCol <= idCol) return [];

  const slice = (line: string, start: number, end: number) =>
    start >= line.length ? '' : line.slice(start, Math.min(line.length, end)).trim();

  const rows: ParsedWingetRow[] = [];
  for (let i = separatorIdx + 1; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    const lower = trimmed.toLowerCase();
    if (
      !trimmed ||
      trimmed.startsWith('---') ||
      lower.includes('package(s)') ||
      lower.includes('--include-unknown') ||
      lower.includes('upgrades available') ||
      lower.includes('mises à jour disponibles')
    ) {
      continue;
    }
    if (line.length <= versionCol) continue;

    const name = slice(line, 0, idCol);
    const id = slice(line, idCol, versionCol);
    const verEnd = availCol > versionCol ? availCol : sourceCol > versionCol ? sourceCol : line.length;
    const version = slice(line, versionCol, verEnd);
    const available =
      availCol > versionCol
        ? slice(line, availCol, sourceCol > availCol ? sourceCol : line.length)
        : '';

    // Un package valide doit obligatoirement avoir un ID sans espace interne et une version non vide
    if (name && id && !/\s/.test(id) && version) {
      rows.push({ name, id, version, available });
    }
  }
  return rows;
}

export interface CustomAppDraft {
  name: string;
  executablePath: string;
  manualVersion: string;
  gitHubRepo: string;
}

export function validateCustomAppDraft(draft: CustomAppDraft): { valid: boolean; error?: string } {
  if (!draft.name.trim()) {
    return { valid: false, error: "Le nom de l'application est obligatoire." };
  }
  if (!draft.executablePath.trim()) {
    return { valid: false, error: "Le chemin vers l'exécutable (.exe) est obligatoire." };
  }
  const repo = draft.gitHubRepo.trim().replace(/^\/+|\/+$/g, '');
  if (repo && !GITHUB_REPO_REGEX.test(repo)) {
    return {
      valid: false,
      error: 'Format GitHub invalide : utilisez owner/repo (ex. LibreHardwareMonitor/LibreHardwareMonitor).',
    };
  }
  return { valid: true };
}

export function filterWingetApps(
  apps: WingetAppItem[],
  query: string,
  updatesOnly: boolean
): WingetAppItem[] {
  const q = query.trim().toLowerCase();
  return apps.filter((app) => {
    if (updatesOnly && !app.hasUpdate) return false;
    if (!q) return true;
    return app.name.toLowerCase().includes(q) || app.id.toLowerCase().includes(q);
  });
}

export function filterCustomApps(apps: CustomAppItem[], query: string): CustomAppItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return apps;
  return apps.filter(
    (app) =>
      app.name.toLowerCase().includes(q) ||
      (app.gitHubRepo?.toLowerCase().includes(q) ?? false)
  );
}

export function filterGames(
  games: GameItem[],
  query: string,
  selectedLauncher: string
): GameItem[] {
  const q = query.trim().toLowerCase();
  return games.filter((game) => {
    if (selectedLauncher !== 'Tous' && game.launcherName !== selectedLauncher) return false;
    if (!q) return true;
    return (
      game.name.toLowerCase().includes(q) ||
      game.launcherName.toLowerCase().includes(q)
    );
  });
}

export function createInitialWingetApps(): WingetAppItem[] {
  return [
    {
      id: 'Microsoft.VisualStudioCode',
      name: 'Visual Studio Code',
      installedVersion: '1.96.2',
      availableVersion: '1.97.0',
      hasUpdate: true,
      isUpdating: false,
    },
    {
      id: 'Microsoft.PowerToys',
      name: 'Microsoft PowerToys',
      installedVersion: '0.86.0',
      availableVersion: '0.87.1',
      hasUpdate: true,
      isUpdating: false,
    },
    {
      id: 'Discord.Discord',
      name: 'Discord',
      installedVersion: '1.0.9175',
      availableVersion: '1.0.9182',
      hasUpdate: true,
      isUpdating: false,
    },
    {
      id: 'Git.Git',
      name: 'Git',
      installedVersion: '2.47.1',
      availableVersion: '',
      hasUpdate: false,
      isUpdating: false,
    },
    {
      id: '7zip.7zip',
      name: '7-Zip',
      installedVersion: '24.09',
      availableVersion: '',
      hasUpdate: false,
      isUpdating: false,
    },
    {
      id: 'VideoLAN.VLC',
      name: 'VLC media player',
      installedVersion: '3.0.21',
      availableVersion: '',
      hasUpdate: false,
      isUpdating: false,
    },
  ];
}

export function createInitialCustomApps(): CustomAppItem[] {
  return [
    {
      id: 'custom-lhm',
      name: 'LibreHardwareMonitor',
      executablePath: 'C:\\Tools\\LibreHardwareMonitor\\LibreHardwareMonitor.exe',
      gitHubRepo: 'LibreHardwareMonitor/LibreHardwareMonitor',
      installedVersion: '0.9.3',
      latestVersion: '0.9.4',
      releaseUrl: 'https://github.com/LibreHardwareMonitor/LibreHardwareMonitor/releases/tag/v0.9.4',
      hasUpdate: true,
    },
    {
      id: 'custom-fancontrol',
      name: 'FanControl',
      executablePath: 'C:\\Tools\\FanControl\\FanControl.exe',
      gitHubRepo: 'Rem0o/FanControl.Releases',
      installedVersion: '212',
      latestVersion: '212',
      releaseUrl: 'https://github.com/Rem0o/FanControl.Releases/releases/tag/V212',
      hasUpdate: false,
    },
    {
      id: 'custom-crystaldisk',
      name: 'CrystalDiskInfo Portable',
      executablePath: 'D:\\Portables\\CrystalDiskInfo\\DiskInfo64.exe',
      installedVersion: '9.5.0',
      hasUpdate: false,
    },
  ];
}

export function createInitialGamesAndLaunchers(): {
  launchers: LauncherInfo[];
  games: GameItem[];
} {
  const games: GameItem[] = [
    {
      id: 'steam-1091500',
      name: 'Cyberpunk 2077',
      launcherName: 'Steam',
      version: 'Build 16482910',
      installPath: 'D:\\SteamLibrary\\steamapps\\common\\Cyberpunk 2077',
      launchUriOrPath: 'steam://rungameid/1091500',
      hasUpdate: true,
    },
    {
      id: 'steam-1245620',
      name: 'ELDEN RING',
      launcherName: 'Steam',
      version: 'Build 15840214',
      installPath: 'D:\\SteamLibrary\\steamapps\\common\\ELDEN RING',
      launchUriOrPath: 'steam://rungameid/1245620',
      hasUpdate: false,
    },
    {
      id: 'steam-730',
      name: 'Counter-Strike 2',
      launcherName: 'Steam',
      version: 'Build 16910422',
      installPath: 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Counter-Strike Global Offensive',
      launchUriOrPath: 'steam://rungameid/730',
      hasUpdate: true,
    },
    {
      id: 'epic-alanwake2',
      name: 'Alan Wake 2',
      launcherName: 'Epic Games',
      version: '1.2.4',
      installPath: 'D:\\EpicGames\\AlanWake2',
      launchUriOrPath: 'com.epicgames.launcher://apps/AlanWake2?action=launch&silent=true',
      hasUpdate: false,
    },
    {
      id: 'gog-witcher3',
      name: 'The Witcher 3: Wild Hunt',
      launcherName: 'GOG Galaxy',
      version: '4.04a',
      installPath: 'D:\\GOG Games\\The Witcher 3',
      launchUriOrPath: 'goggalaxy://openGameView/1207664643',
      hasUpdate: false,
    },
    {
      id: 'xbox-forza',
      name: 'Forza Horizon 5',
      launcherName: 'Xbox / Game Pass',
      version: '3.671.65.0',
      installPath: 'C:\\XboxGames\\Forza Horizon 5',
      launchUriOrPath: 'C:\\XboxGames\\Forza Horizon 5\\Content\\ForzaHorizon5.exe',
      hasUpdate: false,
    },
    {
      id: 'bnet-diablo4',
      name: 'Diablo IV',
      launcherName: 'Battle.net',
      version: '2.0.5',
      installPath: 'D:\\Battle.net\\Diablo IV',
      launchUriOrPath: 'D:\\Battle.net\\Diablo IV\\Diablo IV Launcher.exe',
      hasUpdate: false,
    },
    {
      id: 'riot-valorant',
      name: 'VALORANT',
      launcherName: 'Riot Client',
      version: '9.11',
      installPath: 'C:\\Riot Games\\VALORANT',
      launchUriOrPath: 'C:\\Riot Games\\Riot Client\\RiotClientServices.exe',
      hasUpdate: false,
    },
  ];

  const allLaunchers: LauncherInfo[] = [
    { name: 'Steam', isInstalled: true, installPath: 'C:\\Program Files (x86)\\Steam', gameCount: 0 },
    { name: 'Epic Games', isInstalled: true, installPath: 'C:\\ProgramData\\Epic\\EpicGamesLauncher\\Data\\Manifests', gameCount: 0 },
    { name: 'GOG Galaxy', isInstalled: true, installPath: 'C:\\Program Files (x86)\\GOG Galaxy', gameCount: 0 },
    { name: 'Xbox / Game Pass', isInstalled: true, installPath: 'C:\\XboxGames', gameCount: 0 },
    { name: 'Battle.net', isInstalled: true, installPath: 'C:\\Program Files (x86)\\Battle.net', gameCount: 0 },
    { name: 'Ubisoft Connect', isInstalled: false, installPath: '', gameCount: 0 },
    { name: 'EA App', isInstalled: false, installPath: '', gameCount: 0 },
    { name: 'Riot Client', isInstalled: true, installPath: 'C:\\Riot Games\\Riot Client', gameCount: 0 },
  ];

  const detected = allLaunchers
    .filter((l) => l.isInstalled)
    .map((l) => ({
      ...l,
      gameCount: games.filter((g) => g.launcherName === l.name).length,
    }));

  return { launchers: detected, games };
}
