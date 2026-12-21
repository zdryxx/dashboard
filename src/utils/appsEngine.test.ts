import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCustomAppDismissKey,
  cleanVersionString,
  createAutoDetectedCandidateApps,
  createInitialCustomApps,
  createInitialGamesAndLaunchers,
  createInitialWingetApps,
  extractGitHubRepo,
  filterCustomApps,
  filterGames,
  filterWingetApps,
  isNewerVersion,
  isSteamUpdatePending,
  mergeDetectedCustomApps,
  parseWingetOutput,
  validateCustomAppDraft,
} from './appsEngine';

test('cleanVersionString and isNewerVersion handle v-prefixes and multi-segment versions', () => {
  assert.equal(cleanVersionString('v1.2.3+abc123'), '1.2.3');
  assert.equal(isNewerVersion('0.9.3', 'v0.9.4'), true);
  assert.equal(isNewerVersion('v2.9.9', 'v2.10.0'), true);
  assert.equal(isNewerVersion('1.2.3', 'v1.2.3'), false);
  assert.equal(isNewerVersion('2.0.0', 'v1.9.9'), false);
  assert.equal(isNewerVersion('', 'v1.0.0'), true);
});

test('isSteamUpdatePending decodes Steam .acf StateFlags accurately', () => {
  assert.equal(isSteamUpdatePending(4), false); // Fully installed
  assert.equal(isSteamUpdatePending(6), true); // Installed + UpdateRequired (bit 2)
  assert.equal(isSteamUpdatePending(20), true); // Installed + UpdatePaused (bit 16)
  assert.equal(isSteamUpdatePending(1028), true); // Installed + UpdateRunning (bit 1024)
});

test('parseWingetOutput extracts UTF-8 column-aligned winget upgrade table and rejects multilingual footers & invalid IDs', () => {
  const sample = [
    'Nom                   ID                           Version  Disponible Source',
    '------------------------------------------------------------------------------',
    'Visual Studio Code    Microsoft.VisualStudioCode   1.96.2   1.97.0     winget',
    '7-Zip                 7zip.7zip                    24.08    24.09      winget',
    'Ligne invalide        ID avec espace               1.0.0    2.0.0      winget',
    'Sans version          Vendor.NoVersion                      2.0.0      winget',
    '2 package(s) a(ont) des numéros de version qui ne peuvent pas être déterminés. Utilisez --include-unknown.',
    '2 package(s) have version numbers that cannot be determined. Use --include-unknown.',
    '2 mises à jour disponibles.',
    '2 upgrades available.',
  ].join('\n');

  const rows = parseWingetOutput(sample);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].name, 'Visual Studio Code');
  assert.equal(rows[0].id, 'Microsoft.VisualStudioCode');
  assert.equal(rows[0].version, '1.96.2');
  assert.equal(rows[0].available, '1.97.0');
  assert.equal(rows[1].id, '7zip.7zip');
});

test('validateCustomAppDraft enforces required fields and owner/repo syntax', () => {
  assert.equal(
    validateCustomAppDraft({
      name: 'Obsidian',
      executablePath: 'D:\\Apps\\Obsidian.exe',
      manualVersion: '1.7.7',
      gitHubRepo: 'obsidianmd/obsidian-releases',
    }).valid,
    true
  );

  assert.equal(
    validateCustomAppDraft({
      name: '',
      executablePath: 'C:\\a.exe',
      manualVersion: '',
      gitHubRepo: '',
    }).valid,
    false
  );

  assert.equal(
    validateCustomAppDraft({
      name: 'Tool',
      executablePath: 'C:\\a.exe',
      manualVersion: '',
      gitHubRepo: 'invalid-repo-format',
    }).valid,
    false
  );
});

test('filterWingetApps, filterCustomApps, and filterGames filter accurately', () => {
  const winget = createInitialWingetApps();
  assert.equal(filterWingetApps(winget, '', true).length, 3);
  assert.equal(filterWingetApps(winget, 'code', true).length, 1);

  const custom = createInitialCustomApps();
  assert.equal(filterCustomApps(custom, 'LibreHardware').length, 1);

  const { launchers, games } = createInitialGamesAndLaunchers();
  assert.ok(launchers.every((l) => l.isInstalled));
  assert.equal(filterGames(games, '', 'Steam').length, 3);
  assert.equal(filterGames(games, 'cyber', 'Steam').length, 1);
});

test('extractGitHubRepo parses owner/repo from Registry URLs and rejects reserved non-repo paths', () => {
  assert.equal(extractGitHubRepo('https://github.com/ShareX/ShareX'), 'ShareX/ShareX');
  assert.equal(extractGitHubRepo('https://github.com/pbatard/rufus.git#readme'), 'pbatard/rufus');
  assert.equal(
    extractGitHubRepo('Publisher (https://github.com/LibreHardwareMonitor/LibreHardwareMonitor?tab=releases)'),
    'LibreHardwareMonitor/LibreHardwareMonitor'
  );
  assert.equal(extractGitHubRepo('https://github.com/sponsors/someone'), null);
  assert.equal(extractGitHubRepo('https://example.com/app'), null);
});

test('mergeDetectedCustomApps deduplicates Winget apps, preserves manual entries, and skips dismissed apps', () => {
  const existing = createInitialCustomApps();
  const winget = createInitialWingetApps();
  const discovered = createAutoDetectedCandidateApps(['C:\\Outils']);

  // First merge: adds ShareX, Rufus Portable, and HWiNFO64 (Outils), skips Visual Studio Code (in Winget)
  const first = mergeDetectedCustomApps(existing, discovered, winget, new Set());
  assert.equal(first.addedCount, 3);
  assert.ok(first.merged.some((a) => a.name === 'ShareX'));
  assert.ok(first.merged.some((a) => a.name === 'Rufus Portable'));
  assert.ok(first.merged.some((a) => a.name === 'HWiNFO64 (Outils)'));
  assert.ok(!first.merged.some((a) => a.name === 'Visual Studio Code'));

  // Dismiss ShareX and re-run merge: ShareX must NOT be re-added
  const sharex = first.merged.find((a) => a.name === 'ShareX')!;
  const afterRemove = first.merged.filter((a) => a.id !== sharex.id);
  const dismissed = new Set([buildCustomAppDismissKey(sharex)]);
  const second = mergeDetectedCustomApps(afterRemove, discovered, winget, dismissed);
  assert.equal(second.addedCount, 0);
  assert.ok(!second.merged.some((a) => a.name === 'ShareX'));
});
