import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanReleaseTag,
  createSimulatedReleaseUpdate,
  evaluateGitHubReleasePayload,
  isReleaseNewer,
  selectInstallerAsset,
} from './updateEngine';

test('cleanReleaseTag strips v prefix and prerelease/build suffixes', () => {
  assert.equal(cleanReleaseTag('v1.0.1'), '1.0.1');
  assert.equal(cleanReleaseTag('V2.3.4-beta.1'), '2.3.4');
  assert.equal(cleanReleaseTag('1.2.0+abc'), '1.2.0');
  assert.equal(cleanReleaseTag(''), '');
});

test('isReleaseNewer compares semantic versions numerically', () => {
  assert.equal(isReleaseNewer('1.0.0', 'v1.0.1'), true);
  assert.equal(isReleaseNewer('1.0.0', 'v1.10.0'), true);
  assert.equal(isReleaseNewer('1.9.0', 'v1.10.0'), true);
  assert.equal(isReleaseNewer('1.0.0', 'v1.0.0'), false);
  assert.equal(isReleaseNewer('1.2.0', 'v1.1.9'), false);
  assert.equal(isReleaseNewer('1.0.0', 'invalid'), false);
});

test('selectInstallerAsset prioritizes Setup .exe, falls back to first .exe, and strips path traversal', () => {
  const preferred = selectInstallerAsset([
    { name: 'MonDashboard.zip', browser_download_url: 'https://example.com/a.zip' },
    { name: 'MonDashboard-Updater.exe', browser_download_url: 'https://example.com/u.exe' },
    { name: '..\\MonDashboard-Setup-1.1.0.exe', browser_download_url: 'https://example.com/setup.exe' },
  ]);
  assert.deepEqual(preferred, {
    downloadUrl: 'https://example.com/setup.exe',
    assetFileName: 'MonDashboard-Setup-1.1.0.exe',
  });

  const fallback = selectInstallerAsset([
    { name: 'checksums.txt', browser_download_url: 'https://example.com/c.txt' },
    { name: 'MonDashboard.exe', browser_download_url: 'https://example.com/app.exe' },
  ]);
  assert.deepEqual(fallback, {
    downloadUrl: 'https://example.com/app.exe',
    assetFileName: 'MonDashboard.exe',
  });

  assert.equal(selectInstallerAsset([]), null);
});

test('evaluateGitHubReleasePayload handles 404/empty safely and populates UpdateInfo when newer', () => {
  const notPublished = evaluateGitHubReleasePayload('1.3.0', null);
  assert.equal(notPublished.isUpdateAvailable, false);
  assert.equal(notPublished.currentVersion, '1.3.0');

  const simulated = createSimulatedReleaseUpdate('1.3.0');
  assert.equal(simulated.isUpdateAvailable, true);
  assert.equal(simulated.latestVersion, '1.4.0');
  assert.equal(simulated.assetFileName, 'MonDashboard-Setup-1.4.0.exe');
  assert.ok(simulated.downloadUrl.endsWith('/MonDashboard-Setup-1.4.0.exe'));

  const upToDate = createSimulatedReleaseUpdate('1.4.0');
  assert.equal(upToDate.isUpdateAvailable, false);
});
