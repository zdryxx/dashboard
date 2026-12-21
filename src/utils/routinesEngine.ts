import { AlertLevel } from './alertStore';

export interface AudioDeviceItem {
  id: string;
  name: string;
  isDefault: boolean;
  volume: number;
}

export type RoutineActionType = 'LaunchApp' | 'OpenUrl' | 'CloseProcess';

export type RoutineIconName =
  | 'Games24'
  | 'Laptop24'
  | 'Code24'
  | 'MoviesAndTv24'
  | 'Flash24'
  | 'Headphones24'
  | 'Rocket24';

export interface RoutineActionItem {
  id: string;
  type: RoutineActionType;
  target: string;
  arguments?: string;
}

export interface RoutineProfile {
  id: string;
  name: string;
  description: string;
  iconSymbol: RoutineIconName;
  actions: RoutineActionItem[];
  targetAudioDeviceId: string | null;
  targetAudioDeviceName: string | null;
  targetVolumePercent: number | null;
}

export interface RoutineValidationResult {
  valid: boolean;
  error?: string;
}

export const ROUTINE_ACTION_TYPE_LABELS: Record<RoutineActionType, string> = {
  LaunchApp: 'Lancer une appli (.exe)',
  OpenUrl: 'Ouvrir une URL / URI',
  CloseProcess: 'Fermer un processus',
};

export const AVAILABLE_ROUTINE_ICONS: { id: RoutineIconName; label: string }[] = [
  { id: 'Games24', label: 'Manette (Games24)' },
  { id: 'Laptop24', label: 'Travail (Laptop24)' },
  { id: 'Code24', label: 'Dev (Code24)' },
  { id: 'MoviesAndTv24', label: 'Cinéma (MoviesAndTv24)' },
  { id: 'Flash24', label: 'Éclair (Flash24)' },
  { id: 'Headphones24', label: 'Audio (Headphones24)' },
  { id: 'Rocket24', label: 'Fusée (Rocket24)' },
];

export function createInitialAudioDevices(): AudioDeviceItem[] {
  return [
    {
      id: 'audio-headset',
      name: 'Casque Gaming HyperX Cloud III',
      isDefault: true,
      volume: 68,
    },
    {
      id: 'audio-speakers',
      name: 'Enceintes Bureau Audioengine A2+',
      isDefault: false,
      volume: 45,
    },
    {
      id: 'audio-monitor',
      name: 'Écran OLED LG (HDMI Audio)',
      isDefault: false,
      volume: 52,
    },
  ];
}

export function createDefaultRoutines(devices: AudioDeviceItem[]): RoutineProfile[] {
  const headset = devices[0];
  const speakers = devices[1];

  return [
    {
      id: 'routine-gaming',
      name: 'Mode Jeu',
      description: 'Lance Discord et Steam, puis bascule la sortie audio sur le casque gaming.',
      iconSymbol: 'Games24',
      actions: [
        {
          id: 'act-1',
          type: 'LaunchApp',
          target: '%LocalAppData%\\Discord\\Update.exe',
          arguments: '--processStart Discord.exe',
        },
        {
          id: 'act-2',
          type: 'OpenUrl',
          target: 'steam://open/main',
        },
      ],
      targetAudioDeviceId: headset?.id ?? null,
      targetAudioDeviceName: headset?.name ?? null,
      targetVolumePercent: 75,
    },
    {
      id: 'routine-work',
      name: 'Mode Travail',
      description: 'Ouvre GitHub et le Bloc-notes, ferme Discord et passe sur les enceintes.',
      iconSymbol: 'Laptop24',
      actions: [
        {
          id: 'act-3',
          type: 'OpenUrl',
          target: 'https://github.com',
        },
        {
          id: 'act-4',
          type: 'LaunchApp',
          target: 'notepad.exe',
        },
        {
          id: 'act-5',
          type: 'CloseProcess',
          target: 'Discord',
        },
      ],
      targetAudioDeviceId: speakers?.id ?? null,
      targetAudioDeviceName: speakers?.name ?? null,
      targetVolumePercent: 40,
    },
  ];
}

export function formatRoutineSummary(profile: RoutineProfile): string {
  const parts: string[] = [];
  const count = profile.actions.length;
  parts.push(count <= 1 ? `${count} action` : `${count} actions`);

  if (profile.targetAudioDeviceName) {
    const vol =
      profile.targetVolumePercent !== null ? ` (${profile.targetVolumePercent} %)` : '';
    parts.push(`${profile.targetAudioDeviceName}${vol}`);
  } else if (profile.targetVolumePercent !== null) {
    parts.push(`Volume ${profile.targetVolumePercent} %`);
  }

  return parts.join(' • ');
}

export function validateRoutineDraft(draft: {
  name: string;
  actions: RoutineActionItem[];
  targetAudioDeviceId: string | null;
  targetVolumePercent: number | null;
}): RoutineValidationResult {
  if (!draft.name.trim()) {
    return { valid: false, error: 'Le nom de la routine est obligatoire.' };
  }
  if (draft.actions.length === 0 && !draft.targetAudioDeviceId) {
    return {
      valid: false,
      error: 'Ajoutez au moins une action ou sélectionnez une sortie audio cible.',
    };
  }
  if (
    draft.targetVolumePercent !== null &&
    (draft.targetVolumePercent < 0 || draft.targetVolumePercent > 100)
  ) {
    return { valid: false, error: 'Le volume doit être compris entre 0 % et 100 %.' };
  }
  return { valid: true };
}

export function switchDefaultAudioDevice(
  devices: AudioDeviceItem[],
  deviceId: string,
  volumePercent?: number | null
): { devices: AudioDeviceItem[]; activeDevice: AudioDeviceItem | null } {
  let activeDevice: AudioDeviceItem | null = null;
  const clampedVol =
    volumePercent !== undefined && volumePercent !== null
      ? Math.max(0, Math.min(100, Math.round(volumePercent)))
      : null;

  const updated = devices.map((device) => {
    if (device.id === deviceId) {
      const next: AudioDeviceItem = {
        ...device,
        isDefault: true,
        volume: clampedVol !== null ? clampedVol : device.volume,
      };
      activeDevice = next;
      return next;
    }
    return { ...device, isDefault: false };
  });

  return { devices: updated, activeDevice };
}

export function updateAudioDeviceVolume(
  devices: AudioDeviceItem[],
  deviceId: string,
  volumePercent: number
): AudioDeviceItem[] {
  const clamped = Math.max(0, Math.min(100, Math.round(volumePercent)));
  return devices.map((d) => (d.id === deviceId ? { ...d, volume: clamped } : d));
}

export function executeRoutineSimulation(
  profile: RoutineProfile,
  devices: AudioDeviceItem[]
): {
  devices: AudioDeviceItem[];
  alertLevel: AlertLevel;
  alertMessage: string;
  warnings: string[];
} {
  const warnings: string[] = [];

  for (const action of profile.actions) {
    const target = action.target.trim();
    if (!target) {
      warnings.push('Action sans cible');
      continue;
    }
    if (
      action.type === 'LaunchApp' &&
      target.toLowerCase().includes('introuvable')
    ) {
      warnings.push(`Chemin introuvable : ${target}`);
    }
  }

  let nextDevices = devices;
  let audioSwitched = false;

  if (profile.targetAudioDeviceId) {
    const switched = switchDefaultAudioDevice(
      devices,
      profile.targetAudioDeviceId,
      profile.targetVolumePercent
    );
    nextDevices = switched.devices;
    if (switched.activeDevice) {
      audioSwitched = true;
    } else {
      warnings.push('Périphérique audio cible déconnecté');
    }
  }

  if (warnings.length > 0) {
    return {
      devices: nextDevices,
      alertLevel: 'Warning',
      alertMessage: `Routine « ${profile.name} » exécutée avec avertissement(s) : ${warnings.join(' ; ')}.`,
      warnings,
    };
  }

  const audioNote = audioSwitched
    ? `, sortie audio basculée${profile.targetVolumePercent !== null ? ` (${profile.targetVolumePercent} %)` : ''}`
    : '';
  return {
    devices: nextDevices,
    alertLevel: 'Info',
    alertMessage: `Routine « ${profile.name} » exécutée (${profile.actions.length} action(s)${audioNote}).`,
    warnings: [],
  };
}
