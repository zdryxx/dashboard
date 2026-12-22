import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACCENT_COLOR_PALETTE,
  DEFAULT_APPEARANCE,
  DEFAULT_SETTINGS,
  addAlertToList,
  buildCyclingTestAlertPayload,
  buildSchtasksCommand,
  countAlertsByLevel,
  createAlert,
  filterAlerts,
  formatDpapiPreview,
  formatTimestamp,
  normalizeAppearanceSettings,
  removeAlertFromList,
  resolveEffectiveTheme,
  resolveStartupTab,
  simulateMediaConnectionTest,
  validateSettings,
} from './alertStore';

test('formatTimestamp formats HH:mm:ss with leading zeros', () => {
  const sample = new Date(2026, 0, 1, 7, 5, 9);
  assert.equal(formatTimestamp(sample), '07:05:09');
});

test('createAlert rejects blank messages and trims valid inputs', () => {
  assert.equal(createAlert('Info', '   '), null);

  const item = createAlert('Warning', '  Latence élevée  ', '  Réseau  ', new Date(2026, 0, 1, 14, 30, 0));
  assert.ok(item);
  assert.equal(item.level, 'Warning');
  assert.equal(item.message, 'Latence élevée');
  assert.equal(item.source, 'Réseau');
  assert.equal(item.formattedTimestamp, '14:30:00');
});

test('addAlertToList prepends newest-first and enforces max capacity', () => {
  let list = addAlertToList([], createAlert('Info', 'Premier'));
  list = addAlertToList(list, createAlert('Warning', 'Deuxième'));
  list = addAlertToList(list, createAlert('Critical', 'Troisième'));

  assert.equal(list.length, 3);
  assert.equal(list[0].message, 'Troisième');
  assert.equal(list[2].message, 'Premier');

  const capped = addAlertToList(list, createAlert('Info', 'Quatrième'), 3);
  assert.equal(capped.length, 3);
  assert.equal(capped[0].message, 'Quatrième');
  assert.equal(capped[2].message, 'Deuxième');
});

test('filterAlerts, countAlertsByLevel, and removeAlertFromList work accurately', () => {
  const a1 = createAlert('Info', 'Info 1')!;
  const a2 = createAlert('Warning', 'Warn 1')!;
  const a3 = createAlert('Critical', 'Crit 1')!;
  const list = [a3, a2, a1];

  assert.equal(filterAlerts(list, 'All').length, 3);
  assert.equal(filterAlerts(list, 'Critical').length, 1);
  assert.deepEqual(countAlertsByLevel(list), { Info: 1, Warning: 1, Critical: 1 });

  const afterRemove = removeAlertFromList(list, a2.id);
  assert.equal(afterRemove.length, 2);
  assert.equal(filterAlerts(afterRemove, 'Warning').length, 0);
});

test('buildCyclingTestAlertPayload cycles Info -> Warning -> Critical', () => {
  assert.equal(buildCyclingTestAlertPayload(1).level, 'Info');
  assert.equal(buildCyclingTestAlertPayload(2).level, 'Warning');
  assert.equal(buildCyclingTestAlertPayload(3).level, 'Critical');
  assert.equal(buildCyclingTestAlertPayload(4).level, 'Info');
});

test('validateSettings defaults to disabled Media Server with empty fields and enforces IPv4/MAC when enabled', () => {
  assert.equal(DEFAULT_SETTINGS.enableMediaServer, false);
  assert.equal(DEFAULT_SETTINGS.mediaServerIp, '');
  assert.equal(DEFAULT_SETTINGS.mediaServerMac, '');
  assert.equal(validateSettings(DEFAULT_SETTINGS).valid, true);

  // When enabled, IP & MAC become mandatory
  assert.equal(validateSettings({ ...DEFAULT_SETTINGS, enableMediaServer: true }).valid, false);
  assert.equal(
    validateSettings({
      ...DEFAULT_SETTINGS,
      enableMediaServer: true,
      mediaServerIp: '192.168.1.50',
      mediaServerMac: 'AA:BB:CC:DD:EE:FF',
    }).valid,
    true
  );

  // Invalid values rejected
  assert.equal(validateSettings({ ...DEFAULT_SETTINGS, mediaServerIp: '999.1.1.1' }).valid, false);
  assert.equal(validateSettings({ ...DEFAULT_SETTINGS, mediaServerMac: 'INVALID' }).valid, false);
  assert.equal(validateSettings({ ...DEFAULT_SETTINGS, pingTargetHost: '   ' }).valid, false);
  assert.equal(validateSettings({ ...DEFAULT_SETTINGS, diskWarningThresholdPercent: 100 }).valid, false);
  assert.equal(validateSettings({ ...DEFAULT_SETTINGS, cpuGpuTempWarningCelsius: 120 }).valid, false);
  assert.equal(validateSettings({ ...DEFAULT_SETTINGS, diskTempCriticalCelsius: 30 }).valid, false);
  assert.equal(validateSettings({ ...DEFAULT_SETTINGS, hardwareRefreshSeconds: 0 }).valid, false);
  assert.equal(validateSettings({ ...DEFAULT_SETTINGS, mediaRefreshSeconds: 2 }).valid, false);
});

test('buildSchtasksCommand, formatDpapiPreview, and simulateMediaConnectionTest work accurately', () => {
  assert.ok(buildSchtasksCommand(true, true).includes('/SC ONLOGON /RL HIGHEST /F'));
  assert.ok(buildSchtasksCommand(true, true).includes('--minimized'));
  assert.ok(!buildSchtasksCommand(true, false).includes('--minimized'));
  assert.ok(buildSchtasksCommand(false, false).includes('/Delete'));

  assert.equal(formatDpapiPreview(''), '');
  assert.ok(formatDpapiPreview('MySecretPass').startsWith('dpapi:'));
  assert.ok(!formatDpapiPreview('MySecretPass').includes('MySecretPass'));

  const configuredMedia = {
    ...DEFAULT_SETTINGS,
    enableMediaServer: true,
    mediaServerIp: '192.168.1.50',
    mediaServerMac: 'AA:BB:CC:DD:EE:FF',
    sshUsername: 'Administrateur',
  };

  const missingPass = simulateMediaConnectionTest(configuredMedia);
  assert.equal(missingPass.pingSuccess, true);
  assert.equal(missingPass.sshSuccess, false);

  const fullOk = simulateMediaConnectionTest({ ...configuredMedia, sshPassword: 'secret' });
  assert.equal(fullOk.pingSuccess, true);
  assert.equal(fullOk.sshSuccess, true);
});

test('AppearanceSettings normalization, VisualStyle, 8 accent swatches, theme resolution, and startupPage routing work accurately', () => {
  assert.equal(ACCENT_COLOR_PALETTE.length, 8);
  assert.equal(DEFAULT_APPEARANCE.visualStyle, 'Windows11');
  assert.equal(DEFAULT_APPEARANCE.enableSmoothAnimations, true);
  assert.equal(DEFAULT_APPEARANCE.customAppTitle, 'MonDashboard');
  assert.equal(DEFAULT_APPEARANCE.themeMode, 'Dark');
  assert.equal(DEFAULT_APPEARANCE.backdropType, 'Mica');
  assert.equal(DEFAULT_APPEARANCE.accentColorHex, '#0078D4');
  assert.equal(DEFAULT_APPEARANCE.showCpuCard, true);

  const normalized = normalizeAppearanceSettings({
    visualStyle: 'Invalid' as never,
    enableSmoothAnimations: false,
    customAppTitle: '   ',
    themeMode: 'Invalid' as never,
    backdropType: 'Invalid' as never,
    accentColorHex: 'not-a-hex',
    startupPage: 'Apps',
    compactMode: true,
    showGpuCard: false,
  });

  assert.equal(normalized.visualStyle, 'Windows11');
  assert.equal(normalized.enableSmoothAnimations, false);
  assert.equal(normalized.customAppTitle, 'MonDashboard');
  assert.equal(normalized.themeMode, 'Dark');
  assert.equal(normalized.backdropType, 'Mica');
  assert.equal(normalized.accentColorHex, '#0078D4');
  assert.equal(normalized.startupPage, 'Apps');
  assert.equal(normalized.compactMode, true);
  assert.equal(normalized.showGpuCard, false);
  assert.equal(normalized.showCpuCard, true);

  const futuristic = normalizeAppearanceSettings({
    visualStyle: 'Futuristic',
    accentColorHex: '#10b981',
  });
  assert.equal(futuristic.visualStyle, 'Futuristic');
  assert.equal(futuristic.enableSmoothAnimations, true);
  assert.equal(futuristic.accentColorHex, '#10B981');

  assert.equal(resolveStartupTab('Overview'), 'overview');
  assert.equal(resolveStartupTab('Apps'), 'apps');
  assert.equal(resolveStartupTab('MediaServer'), 'media');
  assert.equal(resolveStartupTab('Routines'), 'routines');

  assert.equal(resolveEffectiveTheme('Dark', false), 'dark');
  assert.equal(resolveEffectiveTheme('Light', true), 'light');
  assert.equal(resolveEffectiveTheme('System', true), 'dark');
  assert.equal(resolveEffectiveTheme('System', false), 'light');
});
