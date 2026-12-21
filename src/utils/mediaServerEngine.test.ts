import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWolMagicPacket,
  createInitialMediaServerSnapshot,
  createMediaServerAlertTracker,
  escapePowerShellLiteral,
  evaluateMediaServerAlerts,
  parseMacAddress,
} from './mediaServerEngine';
import { DEFAULT_SETTINGS, validateSettings } from './alertStore';

test('parseMacAddress and buildWolMagicPacket generate valid 102-byte WoL packet', () => {
  const mac = parseMacAddress('AA:BB:CC:DD:EE:FF');
  assert.deepEqual(Array.from(mac), [0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff]);

  const packet = buildWolMagicPacket('aa-bb-cc-dd-ee-ff');
  assert.equal(packet.length, 102);

  for (let i = 0; i < 6; i += 1) {
    assert.equal(packet[i], 0xff);
  }
  for (let rep = 0; rep < 16; rep += 1) {
    const offset = 6 + rep * 6;
    assert.deepEqual(Array.from(packet.slice(offset, offset + 6)), [
      0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff,
    ]);
  }

  assert.throws(() => parseMacAddress('ZZ:11:22'));
});

test('evaluateMediaServerAlerts emits Critical on server/app offline transitions and recovers cleanly', () => {
  const tracker = createMediaServerAlertTracker();
  const initial = createInitialMediaServerSnapshot();

  // Transition Online -> Offline
  const offlineAlerts = evaluateMediaServerAlerts(
    { ...initial.status, isOnline: false, isAppResponding: false, latencyMs: 0 },
    [],
    '192.168.1.50',
    'http://192.168.1.50:8096',
    tracker
  );
  assert.equal(offlineAlerts.length, 1);
  assert.equal(offlineAlerts[0].level, 'Critical');
  assert.match(offlineAlerts[0].message, /hors ligne/i);

  // Staying offline does not spam
  const repeatOffline = evaluateMediaServerAlerts(
    { ...initial.status, isOnline: false, isAppResponding: false, latencyMs: 0 },
    [],
    '192.168.1.50',
    'http://192.168.1.50:8096',
    tracker
  );
  assert.equal(repeatOffline.length, 0);

  // Coming back online emits Info recovery
  const recovery = evaluateMediaServerAlerts(
    { ...initial.status, isOnline: true, isAppResponding: true },
    [],
    '192.168.1.50',
    'http://192.168.1.50:8096',
    tracker
  );
  assert.ok(recovery.some((a) => a.level === 'Info' && /de nouveau en ligne/i.test(a.message)));

  // App goes down while PC 2 stays online -> Critical
  const appDown = evaluateMediaServerAlerts(
    { ...initial.status, isOnline: true, isAppResponding: false },
    [],
    '192.168.1.50',
    'http://192.168.1.50:8096',
    tracker
  );
  assert.equal(appDown.length, 1);
  assert.equal(appDown[0].level, 'Critical');
  assert.match(appDown[0].message, /Application serveur média hors ligne/i);
});

test('evaluateMediaServerAlerts warns once per remote disk > 85% and alerts Critical on unhealthy SMART', () => {
  const tracker = createMediaServerAlertTracker();
  const initial = createInitialMediaServerSnapshot();
  const disks = [
    {
      ...initial.remoteDisks[1],
      usagePercent: 91,
      healthStatus: 'Critical' as const,
      smartSummary: 'Secteurs réalloués critiques',
    },
  ];

  const first = evaluateMediaServerAlerts(
    initial.status,
    disks,
    '192.168.1.50',
    'http://192.168.1.50:8096',
    tracker
  );
  assert.ok(first.some((a) => a.level === 'Warning' && /91 %/.test(a.message)));
  assert.ok(first.some((a) => a.level === 'Critical' && /SMART/.test(a.message)));

  const second = evaluateMediaServerAlerts(
    initial.status,
    disks,
    '192.168.1.50',
    'http://192.168.1.50:8096',
    tracker
  );
  assert.equal(second.length, 0);
});

test('escapePowerShellLiteral escapes single quotes safely and validateSettings checks MediaAppUrl', () => {
  assert.equal(escapePowerShellLiteral("D:\\Films\\L'Été"), "D:\\Films\\L''Été");

  assert.equal(validateSettings(DEFAULT_SETTINGS).valid, true);
  assert.equal(
    validateSettings({ ...DEFAULT_SETTINGS, mediaAppUrl: 'ftp://192.168.1.50' }).valid,
    false
  );
  assert.equal(
    validateSettings({ ...DEFAULT_SETTINGS, mediaAppUrl: 'not-a-url' }).valid,
    false
  );
});
