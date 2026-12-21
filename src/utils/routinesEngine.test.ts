import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDefaultRoutines,
  createInitialAudioDevices,
  executeRoutineSimulation,
  formatRoutineSummary,
  switchDefaultAudioDevice,
  updateAudioDeviceVolume,
  validateRoutineDraft,
} from './routinesEngine';

test('switchDefaultAudioDevice sets default playback device and clamps volume 0..100', () => {
  const devices = createInitialAudioDevices();
  const { devices: next, activeDevice } = switchDefaultAudioDevice(devices, 'audio-speakers', 120);

  assert.equal(activeDevice?.id, 'audio-speakers');
  assert.equal(activeDevice?.volume, 100);
  assert.equal(next.filter((d) => d.isDefault).length, 1);
  assert.equal(next.find((d) => d.id === 'audio-speakers')?.isDefault, true);

  const lowered = updateAudioDeviceVolume(next, 'audio-speakers', -15);
  assert.equal(lowered.find((d) => d.id === 'audio-speakers')?.volume, 0);
});

test('validateRoutineDraft enforces name and at least one action or audio target', () => {
  assert.equal(
    validateRoutineDraft({
      name: '   ',
      actions: [],
      targetAudioDeviceId: null,
      targetVolumePercent: null,
    }).valid,
    false
  );

  assert.equal(
    validateRoutineDraft({
      name: 'Mode Vide',
      actions: [],
      targetAudioDeviceId: null,
      targetVolumePercent: null,
    }).valid,
    false
  );

  assert.equal(
    validateRoutineDraft({
      name: 'Bascule Casque',
      actions: [],
      targetAudioDeviceId: 'audio-headset',
      targetVolumePercent: 65,
    }).valid,
    true
  );
});

test('createDefaultRoutines builds 2 editable profiles and formatRoutineSummary is concise', () => {
  const devices = createInitialAudioDevices();
  const routines = createDefaultRoutines(devices);

  assert.equal(routines.length, 2);
  assert.equal(routines[0].name, 'Mode Jeu');
  assert.equal(routines[1].name, 'Mode Travail');
  assert.match(formatRoutineSummary(routines[0]), /2 actions • Casque Gaming HyperX Cloud III \(75 %\)/);
});

test('executeRoutineSimulation switches audio and emits Warning on missing targets', () => {
  const devices = createInitialAudioDevices();
  const routines = createDefaultRoutines(devices);

  const workRun = executeRoutineSimulation(routines[1], devices);
  assert.equal(workRun.alertLevel, 'Info');
  assert.equal(workRun.devices.find((d) => d.id === 'audio-speakers')?.isDefault, true);
  assert.equal(workRun.devices.find((d) => d.id === 'audio-speakers')?.volume, 40);

  const broken = executeRoutineSimulation(
    {
      ...routines[0],
      actions: [{ id: 'bad', type: 'LaunchApp', target: 'C:\\Introuvable\\app.exe' }],
    },
    devices
  );
  assert.equal(broken.alertLevel, 'Warning');
  assert.equal(broken.warnings.length, 1);
});
