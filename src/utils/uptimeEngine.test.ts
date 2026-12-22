import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HISTORY_SLOTS,
  applyCheckToMonitor,
  buildWolMagicPacket,
  calculateUptimePercent,
  computeSupervisionOverviewSummary,
  createInitialDemoMonitors,
  createMonitorFromDraft,
  evaluateMonitorTransitionAlert,
  parseHealthApiPayload,
  resolveBrowserUrl,
  validateMonitorDraft,
} from './uptimeEngine';

test('parseHealthApiPayload handles structured JSON (healthy, degraded, 503+degraded, 503+down, sub-checks)', () => {
  const healthy = parseHealthApiPayload(
    200,
    JSON.stringify({
      status: 'healthy',
      version: '2.1.0',
      uptime: 90061,
      checks: { db: 'OK', redis: 'OK' },
    })
  );
  assert.equal(healthy.status, 'Up');
  assert.equal(healthy.statusBadge, 'Healthy');
  assert.ok(healthy.healthSummary.includes('v2.1.0'));
  assert.ok(healthy.healthSummary.includes('Uptime 1j 1h'));
  assert.equal(healthy.healthDetails.length, 2);
  assert.equal(healthy.healthDetails[0].isHealthy, true);

  const degraded200 = parseHealthApiPayload(
    200,
    JSON.stringify({
      status: 'degraded',
      version: 'v2.1.0',
      message: 'Redis lent',
      services: { db: { status: 'ok' }, redis: { status: 'degraded' } },
    })
  );
  assert.equal(degraded200.status, 'Degraded');
  assert.equal(degraded200.statusBadge, 'Degraded');
  assert.ok(degraded200.healthSummary.includes('Redis lent'));
  assert.equal(degraded200.healthDetails[1].isDegraded, true);

  // 503 with explicit JSON status "degraded" stays Degraded
  const degraded503 = parseHealthApiPayload(
    503,
    JSON.stringify({ status: 'degraded', message: 'Queue saturée' })
  );
  assert.equal(degraded503.status, 'Degraded');

  // 503 without degraded status is forced Down
  const down503 = parseHealthApiPayload(
    503,
    JSON.stringify({ status: 'unhealthy', message: 'BDD hors ligne' })
  );
  assert.equal(down503.status, 'Down');
  assert.ok(down503.statusBadge.includes('503'));
});

test('parseHealthApiPayload handles plain text and malformed JSON without ever throwing', () => {
  const plainOk = parseHealthApiPayload(200, 'OK');
  assert.equal(plainOk.status, 'Up');
  assert.equal(plainOk.statusBadge, 'OK');

  const plainError = parseHealthApiPayload(500, 'Internal Server Error');
  assert.equal(plainError.status, 'Down');

  const malformed = parseHealthApiPayload(200, '{ broken json [[[ ');
  assert.equal(malformed.status, 'Up');
  assert.equal(malformed.healthDetails.length, 0);
});

test('resolveBrowserUrl strips /api/health suffix for HealthApi and returns null for Ping/Tcp', () => {
  assert.equal(
    resolveBrowserUrl('https://monsite.fr/api/health', 'HealthApi'),
    'https://monsite.fr/'
  );
  assert.equal(
    resolveBrowserUrl('https://monsite.fr/dashboard', 'Http'),
    'https://monsite.fr/dashboard'
  );
  assert.equal(resolveBrowserUrl('192.168.1.50', 'Ping'), null);
  assert.equal(resolveBrowserUrl('192.168.1.50:5432', 'Tcp'), null);
});

test('validateMonitorDraft enforces URL, Ping/MAC, and TCP host:port rules', () => {
  assert.equal(
    validateMonitorDraft({ name: '', type: 'Http', target: 'https://example.com' }).valid,
    false
  );
  assert.equal(
    validateMonitorDraft({ name: 'Web', type: 'Http', target: 'https://example.com' }).valid,
    true
  );
  assert.equal(
    validateMonitorDraft({
      name: 'API',
      type: 'HealthApi',
      target: 'https://api.example.com/api/health',
    }).valid,
    true
  );
  assert.equal(
    validateMonitorDraft({
      name: 'PC Salon',
      type: 'Ping',
      target: '192.168.1.50',
      optionalMacAddress: 'AA:BB:CC:DD:EE:FF',
    }).valid,
    true
  );
  assert.equal(
    validateMonitorDraft({
      name: 'PC Salon',
      type: 'Ping',
      target: '192.168.1.50',
      optionalMacAddress: 'INVALID-MAC',
    }).valid,
    false
  );
  assert.equal(
    validateMonitorDraft({ name: 'Postgres', type: 'Tcp', target: '192.168.1.50:5432' }).valid,
    true
  );
  assert.equal(
    validateMonitorDraft({ name: 'Postgres', type: 'Tcp', target: '192.168.1.50' }).valid,
    false
  );
});

test('buildWolMagicPacket generates standard 102-byte Wake-on-LAN packet', () => {
  const packet = buildWolMagicPacket('AA:BB:CC:DD:EE:FF');
  assert.ok(packet);
  assert.equal(packet.length, 102);
  for (let i = 0; i < 6; i++) {
    assert.equal(packet[i], 0xff);
  }
  assert.equal(packet[6], 0xaa);
  assert.equal(packet[11], 0xff);
  assert.equal(packet[96], 0xaa);
  assert.equal(packet[101], 0xff);
  assert.equal(buildWolMagicPacket('bad'), null);
});

test('calculateUptimePercent, demo monitors, and evaluateMonitorTransitionAlert behave accurately', () => {
  const demos = createInitialDemoMonitors();
  assert.equal(demos.length, 3);
  for (const mon of demos) {
    assert.equal(mon.history.length, HISTORY_SLOTS);
  }

  const created = createMonitorFromDraft({
    name: 'Mon API',
    type: 'HealthApi',
    target: 'https://api.test.fr/api/health',
  });
  assert.equal(created.history.length, HISTORY_SLOTS);
  assert.equal(calculateUptimePercent(created.history), 100);

  const down = applyCheckToMonitor(created, 'down');
  assert.equal(down.status, 'Down');
  assert.equal(down.uptimePercent, 50);

  // Pending -> Up never triggers an alert
  assert.equal(
    evaluateMonitorTransitionAlert(created, 'Pending', 'Up', 'Healthy', '', true),
    null
  );

  // Up -> Down emits Critical alert
  const downSignal = evaluateMonitorTransitionAlert(
    created,
    'Up',
    'Down',
    '503 Down',
    'BDD HS',
    true
  );
  assert.equal(downSignal?.level, 'Critical');

  // Up -> Degraded emits Warning alert
  const degSignal = evaluateMonitorTransitionAlert(
    created,
    'Up',
    'Degraded',
    'Degraded',
    'Redis lent',
    true
  );
  assert.equal(degSignal?.level, 'Warning');

  // Down -> Up emits Info recovery alert
  const recSignal = evaluateMonitorTransitionAlert(
    created,
    'Down',
    'Up',
    'Healthy',
    '',
    true
  );
  assert.equal(recSignal?.level, 'Info');

  // Respects global disable toggle
  assert.equal(
    evaluateMonitorTransitionAlert(created, 'Up', 'Down', '503 Down', '', false),
    null
  );
});

test('computeSupervisionOverviewSummary computes global dot color, summary text, and latency accurately', () => {
  // Empty list -> gray dot, "Aucune cible configurée", latency "—"
  const empty = computeSupervisionOverviewSummary([]);
  assert.equal(empty.summaryText, 'Aucune cible configurée');
  assert.equal(empty.statusColorHex, '#6B7280');
  assert.equal(empty.statusKind, 'pending');
  assert.equal(empty.latencyText, '—');

  // All Up -> green dot, "3 / 3 en ligne", primary target latency
  const demos = createInitialDemoMonitors();
  const allUp = computeSupervisionOverviewSummary(demos);
  assert.equal(allUp.summaryText, '3 / 3 en ligne');
  assert.equal(allUp.statusColorHex, '#22C55E');
  assert.equal(allUp.statusKind, 'up');
  assert.equal(allUp.latencyText, '42 ms');

  // One Degraded -> orange dot
  const withDegraded = [applyCheckToMonitor(demos[0], 'degraded'), demos[1], demos[2]];
  const degraded = computeSupervisionOverviewSummary(withDegraded);
  assert.equal(degraded.statusColorHex, '#F59E0B');
  assert.equal(degraded.statusKind, 'degraded');
  assert.ok(degraded.summaryText.includes('2 / 3 en ligne'));

  // One Down + one Degraded -> red dot takes precedence
  const withDown = [
    applyCheckToMonitor(demos[0], 'down'),
    applyCheckToMonitor(demos[1], 'degraded'),
    demos[2],
  ];
  const down = computeSupervisionOverviewSummary(withDown);
  assert.equal(down.statusColorHex, '#EF4444');
  assert.equal(down.statusKind, 'down');
  assert.ok(down.summaryText.includes('1 / 3 en ligne'));
  assert.ok(down.summaryText.includes('1 hors ligne'));
});
