import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeNetworkAxisMax,
  computePacketLossPercent,
  createHardwareAlertTracker,
  createInitialHardwareMetrics,
  createInitialNetworkMetrics,
  createNetworkAlertTracker,
  evaluateHardwareAlerts,
  evaluateNetworkAlerts,
  formatNetworkSpeed,
  getDiskUsageBarTone,
  pushPingResult,
} from './telemetryEngine';

test('pushPingResult keeps sliding window of 20 pings and computePacketLossPercent calculates exact loss', () => {
  let history: boolean[] = [];
  for (let i = 0; i < 20; i++) {
    history = pushPingResult(history, i >= 3); // 3 failures out of 20 = 15%
  }
  assert.equal(history.length, 20);
  assert.equal(computePacketLossPercent(history), 15);

  // Pushing 3 more successes drops the 3 old failures from the sliding window
  for (let i = 0; i < 3; i++) {
    history = pushPingResult(history, true);
  }
  assert.equal(history.length, 20);
  assert.equal(computePacketLossPercent(history), 0);
});

test('evaluateHardwareAlerts warns once per disk > 85% and alerts Critical on SMART temp > 55 C', () => {
  const tracker = createHardwareAlertTracker();
  const base = createInitialHardwareMetrics(); // D: is at 88.5%

  const firstPass = evaluateHardwareAlerts(base, tracker);
  assert.equal(firstPass.length, 1);
  assert.equal(firstPass[0].level, 'Warning');
  assert.equal(firstPass[0].source, 'Stockage');

  // Second pass must NOT spam the same disk > 85% alert
  const secondPass = evaluateHardwareAlerts(base, tracker);
  assert.equal(secondPass.length, 0);

  // Overheating disk > 55 C triggers Critical
  const hotDiskMetrics = {
    ...base,
    disks: base.disks.map((d, idx) =>
      idx === 1 ? { ...d, smartTemperatureCelsius: 59, healthStatus: 'Critical' as const } : d
    ),
  };
  const thirdPass = evaluateHardwareAlerts(hotDiskMetrics, tracker);
  assert.equal(thirdPass.length, 1);
  assert.equal(thirdPass[0].level, 'Critical');
  assert.equal(thirdPass[0].source, 'SMART');
});

test('evaluateHardwareAlerts warns on CPU and GPU > 85 C with hysteresis', () => {
  const tracker = createHardwareAlertTracker();
  const base = {
    ...createInitialHardwareMetrics(),
    disks: [],
    cpuTemperatureCelsius: 89,
    gpuTemperatureCelsius: 87,
  };

  const alerts = evaluateHardwareAlerts(base, tracker);
  assert.equal(alerts.length, 2);
  assert.ok(alerts.every((a) => a.level === 'Warning'));

  // Still hot: no duplicate spam
  assert.equal(evaluateHardwareAlerts(base, tracker).length, 0);

  // Cool down below 80 C resets hysteresis latch
  assert.equal(
    evaluateHardwareAlerts({ ...base, cpuTemperatureCelsius: 74, gpuTemperatureCelsius: 72 }, tracker).length,
    0
  );
  // New spike triggers again
  assert.equal(evaluateHardwareAlerts(base, tracker).length, 2);
});

test('evaluateNetworkAlerts warns on > 10% packet loss and 3 consecutive ping failures', () => {
  const tracker = createNetworkAlertTracker();
  const base = createInitialNetworkMetrics();

  const lossAlerts = evaluateNetworkAlerts(
    { ...base, packetLossPercent: 15, consecutivePingFailures: 1 },
    20,
    tracker
  );
  assert.equal(lossAlerts.length, 1);
  assert.equal(lossAlerts[0].level, 'Warning');

  const failAlerts = evaluateNetworkAlerts(
    { ...base, packetLossPercent: 15, consecutivePingFailures: 3, isOnline: false, pingMs: null },
    20,
    tracker
  );
  assert.equal(failAlerts.length, 1);
  assert.ok(failAlerts[0].message.includes('3 échecs'));
});

test('getDiskUsageBarTone switches to warning > 85% and critical >= 95%', () => {
  assert.equal(getDiskUsageBarTone(85), 'normal');
  assert.equal(getDiskUsageBarTone(85.1), 'warning');
  assert.equal(getDiskUsageBarTone(95), 'critical');
});

test('formatNetworkSpeed formats 0, sub-1 Mbps as integer Kbps, and >= 1 Mbps with French comma', () => {
  assert.equal(formatNetworkSpeed(0), '0 Kbps');
  assert.equal(formatNetworkSpeed(-0.5), '0 Kbps');
  assert.equal(formatNetworkSpeed(0.0004), '0 Kbps');
  assert.equal(formatNetworkSpeed(0.085), '85 Kbps');
  assert.equal(formatNetworkSpeed(0.42), '420 Kbps');
  assert.equal(formatNetworkSpeed(0.9999), '1,00 Mbps');
  assert.equal(formatNetworkSpeed(1.0), '1,00 Mbps');
  assert.equal(formatNetworkSpeed(1.45), '1,45 Mbps');
  assert.equal(formatNetworkSpeed(42.8), '42,80 Mbps');
});

test('computeNetworkAxisMax selects clean sub-1 Mbps and multi-Mbps chart ceilings', () => {
  assert.equal(computeNetworkAxisMax([0, 0.05]), 0.1);
  assert.equal(computeNetworkAxisMax([0.085, 0.42]), 0.5);
  assert.equal(computeNetworkAxisMax([0.2, 0.85]), 1.0);
  assert.equal(computeNetworkAxisMax([1.4, 3.2]), 4);
  assert.equal(computeNetworkAxisMax([11.4, 42.6]), 60);
});
