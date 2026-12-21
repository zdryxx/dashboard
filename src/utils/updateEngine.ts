export const GITHUB_UPDATE_REPO = 'zdryxx/dashboard';
export const CURRENT_APP_VERSION = '1.1.0';
export const INNO_SETUP_ARGUMENTS = '/SILENT /CLOSEAPPLICATIONS /RESTARTAPPLICATIONS';

export interface GitHubReleaseAsset {
  name: string;
  browser_download_url: string;
}

export interface GitHubReleasePayload {
  tag_name?: string;
  body?: string;
  html_url?: string;
  assets?: GitHubReleaseAsset[];
}

export interface UpdateInfo {
  currentVersion: string;
  latestVersion: string;
  releaseNotes: string;
  downloadUrl: string;
  assetFileName: string;
  releasePageUrl: string;
  isUpdateAvailable: boolean;
  errorMessage?: string;
}

export function cleanReleaseTag(rawTag?: string | null): string {
  if (!rawTag) return '';
  let cleaned = rawTag.trim();
  if (/^v/i.test(cleaned)) {
    cleaned = cleaned.slice(1);
  }
  const suffixIdx = cleaned.search(/[-+\s]/);
  if (suffixIdx > 0) {
    cleaned = cleaned.slice(0, suffixIdx);
  }
  return cleaned.trim();
}

function parseVersionTuple(raw?: string | null): [number, number, number, number] | null {
  const clean = cleanReleaseTag(raw);
  if (!clean) return null;
  const parts = clean.split('.');
  if (parts.length < 1 || parts.length > 4) return null;
  const nums: number[] = [];
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    nums.push(Number.parseInt(part, 10));
  }
  while (nums.length < 4) nums.push(0);
  return [nums[0], nums[1], nums[2], nums[3]];
}

export function isReleaseNewer(currentRaw?: string | null, latestRaw?: string | null): boolean {
  const current = parseVersionTuple(currentRaw);
  const latest = parseVersionTuple(latestRaw);
  if (!current || !latest) return false;
  for (let i = 0; i < 4; i++) {
    if (latest[i] > current[i]) return true;
    if (latest[i] < current[i]) return false;
  }
  return false;
}

function sanitizeAssetFileName(name: string): string {
  const normalized = name.replace(/\\/g, '/');
  const lastSlash = normalized.lastIndexOf('/');
  return (lastSlash >= 0 ? normalized.slice(lastSlash + 1) : normalized).trim();
}

export function selectInstallerAsset(
  assets?: GitHubReleaseAsset[] | null
): { downloadUrl: string; assetFileName: string } | null {
  if (!assets || assets.length === 0) return null;

  const exeAssets = assets.filter(
    (asset) =>
      Boolean(asset.name?.trim()) &&
      Boolean(asset.browser_download_url?.trim()) &&
      asset.name.trim().toLowerCase().endsWith('.exe')
  );

  if (exeAssets.length === 0) return null;

  const preferred =
    exeAssets.find((asset) => asset.name.toLowerCase().includes('setup')) ?? exeAssets[0];

  return {
    downloadUrl: preferred.browser_download_url.trim(),
    assetFileName: sanitizeAssetFileName(preferred.name),
  };
}

export function evaluateGitHubReleasePayload(
  currentVersion: string,
  payload: GitHubReleasePayload | null,
  repo: string = GITHUB_UPDATE_REPO
): UpdateInfo {
  const fallbackUrl = `https://github.com/${repo}/releases`;
  if (!payload || !payload.tag_name) {
    return {
      currentVersion,
      latestVersion: currentVersion,
      releaseNotes: '',
      downloadUrl: '',
      assetFileName: '',
      releasePageUrl: fallbackUrl,
      isUpdateAvailable: false,
    };
  }

  const latestVersion = cleanReleaseTag(payload.tag_name) || currentVersion;
  const isUpdateAvailable = isReleaseNewer(currentVersion, latestVersion);
  const selected = selectInstallerAsset(payload.assets);

  return {
    currentVersion,
    latestVersion,
    releaseNotes: (payload.body ?? '').trim(),
    downloadUrl: selected?.downloadUrl ?? '',
    assetFileName: selected?.assetFileName ?? '',
    releasePageUrl: payload.html_url?.trim() || fallbackUrl,
    isUpdateAvailable,
  };
}

export function createSimulatedReleaseUpdate(currentVersion: string): UpdateInfo {
  const payload: GitHubReleasePayload = {
    tag_name: 'v1.2.0',
    html_url: `https://github.com/${GITHUB_UPDATE_REPO}/releases/tag/v1.2.0`,
    body: [
      '• Personnalisation complète de l’interface (thème Sombre/Clair/Système, Mica/Acrylic/Uni, palette accentuation)',
      '• Mode compact et visibilité individuelle des 6 cartes sur la page Accueil',
      '• Système de mise à jour automatique via GitHub Releases + installeur silencieux Inno Setup',
    ].join('\n'),
    assets: [
      {
        name: 'MonDashboard-Portable-1.2.0.zip',
        browser_download_url: `https://github.com/${GITHUB_UPDATE_REPO}/releases/download/v1.2.0/MonDashboard-Portable-1.2.0.zip`,
      },
      {
        name: 'MonDashboard-Setup-1.2.0.exe',
        browser_download_url: `https://github.com/${GITHUB_UPDATE_REPO}/releases/download/v1.2.0/MonDashboard-Setup-1.2.0.exe`,
      },
    ],
  };

  return evaluateGitHubReleasePayload(currentVersion, payload);
}
