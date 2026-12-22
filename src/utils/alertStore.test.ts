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
  formatTimestamp,
  normalizeAppearanceSettings,
  removeAlertFromList,
  resolveEffectiveTheme,
  resolveStartupTab,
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

test('validateSettings validates default Supervision settings and rejects out-of-range thresholds', () => {
  assert.equal(DEFAULT_SETTINGS.uptimeCheckIntervalSeconds, 30);
  assert.equal(DEFAULT_SETTINGS.notifyOnMonitorDown, true);
  assert.equal(validateSettings(DEFAULT_SETTINGS).valid, true);

  assert.equal(validateSettings({ ...DEFAULT_SETTINGS, pingTargetHost: '   ' }).valid, false);
  assert.equal(validateSettings({ ...DEFAULT_SETTINGS, diskWarningThresholdPercent: 100 }).valid, false);
  assert.equal(validateSettings({ ...DEFAULT_SETTINGS, cpuGpuTempWarningCelsius: 120 }).valid, false);
  assert.equal(validateSettings({ ...DEFAULT_SETTINGS, diskTempCriticalCelsius: 30 }).valid, false);
  assert.equal(validateSettings({ ...DEFAULT_SETTINGS, hardwareRefreshSeconds: 0 }).valid, false);
  assert.equal(validateSettings({ ...DEFAULT_SETTINGS, uptimeCheckIntervalSeconds: 2 }).valid, false);
  assert.equal(validateSettings({ ...DEFAULT_SETTINGS, uptimeCheckIntervalSeconds: 600 }).valid, false);
});

test('buildSchtasksCommand generates scheduled task commands for admin startup', () => {
  assert.ok(buildSchtasksCommand(true, true).includes('/SC ONLOGON /RL HIGHEST /F'));
  assert.ok(buildSchtasksCommand(true, true).includes('--minimized'));
  assert.ok(!buildSchtasksCommand(true, false).includes('--minimized'));
  assert.ok(buildSchtasksCommand(false, false).includes('/Delete'));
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
  assert.equal(DEFAULT_APPEARANCE.showSupervisionCard, true);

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
    showSupervisionCard: false,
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
  assert.equal(normalized.showSupervisionCard, false);
  assert.equal(normalized.showCpuCard, true);

  const futuristic = normalizeAppearanceSettings({
    visualStyle: 'Futuristic',
    accentColorHex: '#10b981',
  });
  assert.equal(futuristic.visualStyle, 'Futuristic');
  assert.equal(futuristic.enableSmoothAnimations, true);
  assert.equal(futuristic.accentColorHex, '#10B981');

  const legacySupervision = normalizeAppearanceSettings({
    startupPage: 'MediaServer' as never,
  });
  assert.equal(legacySupervision.startupPage, 'Supervision');

  assert.equal(resolveStartupTab('Overview'), 'overview');
  assert.equal(resolveStartupTab('Apps'), 'apps');
  assert.equal(resolveStartupTab('Supervision'), 'media');
  assert.equal(resolveStartupTab('Routines'), 'routines');

  assert.equal(resolveEffectiveTheme('Dark', false), 'dark');
  assert.equal(resolveEffectiveTheme('Light', true), 'light');
  assert.equal(resolveEffectiveTheme('System', true), 'dark');
  assert.equal(resolveEffectiveTheme('System', false), 'light');
});
