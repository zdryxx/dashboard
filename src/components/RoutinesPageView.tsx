import { FormEvent, useState } from 'react';
import {
  Code2,
  Film,
  FolderOpen,
  Gamepad2,
  Headphones,
  Laptop,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Rocket,
  Save,
  Trash2,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import { AlertLevel } from '../utils/alertStore';
import {
  AVAILABLE_ROUTINE_ICONS,
  AudioDeviceItem,
  ROUTINE_ACTION_TYPE_LABELS,
  RoutineActionItem,
  RoutineActionType,
  RoutineIconName,
  RoutineProfile,
  createDefaultRoutines,
  createInitialAudioDevices,
  executeRoutineSimulation,
  formatRoutineSummary,
  switchDefaultAudioDevice,
  updateAudioDeviceVolume,
  validateRoutineDraft,
} from '../utils/routinesEngine';

const ROUTINES_STORAGE_KEY = 'mondashboard.routines.v5';

function loadPersistedRoutines(devices: AudioDeviceItem[]): RoutineProfile[] {
  try {
    const raw = window.localStorage.getItem(ROUTINES_STORAGE_KEY);
    if (!raw) return createDefaultRoutines(devices);
    const parsed = JSON.parse(raw) as RoutineProfile[];
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed;
    }
  } catch {
    // Fallback par défaut
  }
  return createDefaultRoutines(devices);
}

function renderRoutineIcon(icon: RoutineIconName) {
  const cls = 'h-5 w-5 shrink-0 text-[#60CDFF]';
  switch (icon) {
    case 'Games24':
      return <Gamepad2 className={cls} aria-hidden="true" />;
    case 'Laptop24':
      return <Laptop className={cls} aria-hidden="true" />;
    case 'Code24':
      return <Code2 className={cls} aria-hidden="true" />;
    case 'MoviesAndTv24':
      return <Film className={cls} aria-hidden="true" />;
    case 'Headphones24':
      return <Headphones className={cls} aria-hidden="true" />;
    case 'Rocket24':
      return <Rocket className={cls} aria-hidden="true" />;
    case 'Flash24':
    default:
      return <Zap className={cls} aria-hidden="true" />;
  }
}

interface RoutinesPageViewProps {
  onAddAlert: (level: AlertLevel, message: string, source: string) => void;
}

export function RoutinesPageView({ onAddAlert }: RoutinesPageViewProps) {
  const [audioDevices, setAudioDevices] = useState<AudioDeviceItem[]>(() =>
    createInitialAudioDevices()
  );
  const [routines, setRoutines] = useState<RoutineProfile[]>(() =>
    loadPersistedRoutines(createInitialAudioDevices())
  );
  const [statusMessage, setStatusMessage] = useState(
    'Routines chargées depuis %AppData%\\MonDashboard\\routines.json'
  );

  // État du panneau d'édition (+ Nouvelle Routine / Modifier)
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editIcon, setEditIcon] = useState<RoutineIconName>('Games24');
  const [draftActions, setDraftActions] = useState<RoutineActionItem[]>([]);
  const [newActionType, setNewActionType] = useState<RoutineActionType>('LaunchApp');
  const [newActionTarget, setNewActionTarget] = useState('');
  const [newActionArgs, setNewActionArgs] = useState('');
  const [editAudioId, setEditAudioId] = useState<string>('');
  const [editApplyVolume, setEditApplyVolume] = useState(false);
  const [editTargetVolume, setEditTargetVolume] = useState(70);
  const [editorError, setEditorError] = useState('');

  const activeAudio = audioDevices.find((d) => d.isDefault) ?? audioDevices[0];

  const persistRoutines = (next: RoutineProfile[]) => {
    setRoutines(next);
    try {
      window.localStorage.setItem(ROUTINES_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignoré
    }
  };

  const handleSelectAudioDevice = (deviceId: string) => {
    const { devices: next, activeDevice } = switchDefaultAudioDevice(audioDevices, deviceId);
    setAudioDevices(next);
    if (activeDevice) {
      setStatusMessage(`Sortie audio active : ${activeDevice.name} (${activeDevice.volume} %).`);
      onAddAlert(
        'Info',
        `Sortie audio par défaut basculée vers « ${activeDevice.name} » (${activeDevice.volume} %).`,
        'Audio'
      );
    }
  };

  const handleVolumeChange = (volume: number) => {
    if (!activeAudio) return;
    setAudioDevices((prev) => updateAudioDeviceVolume(prev, activeAudio.id, volume));
  };

  const handleRefreshAudio = () => {
    setStatusMessage(
      `${audioDevices.length} périphériques audio Windows actifs actualisés à ${new Date().toTimeString().slice(0, 8)}.`
    );
    onAddAlert(
      'Info',
      `Liste des sorties audio Windows actualisée (${audioDevices.length} périphériques actifs).`,
      'Audio'
    );
  };

  const handleExecuteRoutine = (profile: RoutineProfile) => {
    const result = executeRoutineSimulation(profile, audioDevices);
    setAudioDevices(result.devices);
    setStatusMessage(
      `Routine « ${profile.name} » exécutée à ${new Date().toTimeString().slice(0, 8)}.`
    );
    onAddAlert(result.alertLevel, result.alertMessage, 'Routines');
  };

  const openNewEditor = () => {
    setEditingId(null);
    setEditName('');
    setEditDescription('');
    setEditIcon('Games24');
    setDraftActions([]);
    setNewActionType('LaunchApp');
    setNewActionTarget('');
    setNewActionArgs('');
    setEditAudioId('');
    setEditApplyVolume(false);
    setEditTargetVolume(70);
    setEditorError('');
    setIsEditorOpen(true);
  };

  const openEditRoutine = (profile: RoutineProfile) => {
    setEditingId(profile.id);
    setEditName(profile.name);
    setEditDescription(profile.description);
    setEditIcon(profile.iconSymbol);
    setDraftActions(profile.actions.map((a) => ({ ...a })));
    setNewActionType('LaunchApp');
    setNewActionTarget('');
    setNewActionArgs('');
    setEditAudioId(profile.targetAudioDeviceId ?? '');
    setEditApplyVolume(profile.targetVolumePercent !== null);
    setEditTargetVolume(profile.targetVolumePercent ?? 70);
    setEditorError('');
    setIsEditorOpen(true);
  };

  const handleBrowseSampleExe = () => {
    setNewActionType('LaunchApp');
    if (!newActionTarget.trim()) {
      setNewActionTarget('C:\\Program Files\\OBS Studio\\bin\\64bit\\obs64.exe');
    }
  };

  const handleAddAction = () => {
    const trimmed = newActionTarget.trim();
    if (!trimmed) {
      setEditorError('Indiquez un chemin .exe, une URL/URI ou un nom de processus.');
      return;
    }

    setDraftActions((prev) => [
      ...prev,
      {
        id: `act-${Date.now()}-${prev.length}`,
        type: newActionType,
        target: trimmed,
        arguments: newActionArgs.trim() || undefined,
      },
    ]);
    setNewActionTarget('');
    setNewActionArgs('');
    setEditorError('');
  };

  const handleRemoveAction = (actionId: string) => {
    setDraftActions((prev) => prev.filter((a) => a.id !== actionId));
  };

  const handleSaveRoutine = (event: FormEvent) => {
    event.preventDefault();
    const targetAudioId = editAudioId || null;
    const targetAudioObj = targetAudioId
      ? audioDevices.find((d) => d.id === targetAudioId) ?? null
      : null;
    const targetVol = editApplyVolume ? editTargetVolume : null;

    const validation = validateRoutineDraft({
      name: editName,
      actions: draftActions,
      targetAudioDeviceId: targetAudioId,
      targetVolumePercent: targetVol,
    });

    if (!validation.valid) {
      setEditorError(validation.error ?? 'Champs invalides.');
      return;
    }

    const nextProfile: RoutineProfile = {
      id: editingId ?? `routine-${Date.now()}`,
      name: editName.trim(),
      description: editDescription.trim() || 'Routine personnalisée Windows 11.',
      iconSymbol: editIcon,
      actions: draftActions,
      targetAudioDeviceId: targetAudioObj?.id ?? null,
      targetAudioDeviceName: targetAudioObj?.name ?? null,
      targetVolumePercent: targetVol,
    };

    const nextList = editingId
      ? routines.map((r) => (r.id === editingId ? nextProfile : r))
      : [...routines, nextProfile];

    persistRoutines(nextList);
    setIsEditorOpen(false);
    setEditorError('');
    setStatusMessage(`Routine « ${nextProfile.name} » sauvegardée dans routines.json.`);
    onAddAlert('Info', `Routine « ${nextProfile.name} » enregistrée.`, 'Routines');
  };

  const handleDeleteRoutine = (profile: RoutineProfile) => {
    const nextList = routines.filter((r) => r.id !== profile.id);
    persistRoutines(nextList);
    setStatusMessage(`Routine « ${profile.name} » supprimée.`);
    onAddAlert('Info', `Routine « ${profile.name} » supprimée.`, 'Routines');
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      {/* En-tête */}
      <header className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-white">Routines &amp; Audio</h1>
          <p className="text-sm text-slate-400">
            Bascule audio Windows en un clic, lanceur rapide multi-applications et profils automatisés.
          </p>
        </div>

        <button
          type="button"
          onClick={openNewEditor}
          className="inline-flex items-center gap-2 self-start rounded-lg bg-[#0078D4] px-4 py-2 text-xs font-medium text-white whitespace-nowrap transition-colors hover:bg-[#1084DD] sm:self-auto focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          Nouvelle Routine
        </button>
      </header>

      {/* Zone 1 : Bandeau supérieur — Contrôle Audio Rapide */}
      <section
        aria-label="Contrôle Audio Rapide Windows"
        className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-5"
      >
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_240px_auto] lg:items-end">
          <div>
            <label
              htmlFor="quick-audio-device"
              className="flex items-center gap-2 text-xs font-semibold text-slate-200"
            >
              <Volume2 className="h-4 w-4 text-[#60CDFF]" aria-hidden="true" />
              Sortie audio par défaut Windows
            </label>
            <select
              id="quick-audio-device"
              value={activeAudio?.id ?? ''}
              onChange={(e) => handleSelectAudioDevice(e.target.value)}
              className="mt-2 w-full rounded-lg border border-white/[0.12] bg-[#14171D] px-3.5 py-2.5 text-sm text-white focus:border-[#60CDFF] focus:outline-none"
            >
              {audioDevices.map((device) => (
                <option key={device.id} value={device.id} className="bg-[#14171D] text-white">
                  {device.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="quick-audio-volume" className="text-slate-400">
                Volume actuel
              </label>
              <span className="font-mono font-semibold text-[#60CDFF] tabular-nums">
                {activeAudio?.volume ?? 0} %
              </span>
            </div>
            <input
              id="quick-audio-volume"
              type="range"
              min={0}
              max={100}
              step={1}
              value={activeAudio?.volume ?? 0}
              onChange={(e) => handleVolumeChange(Number(e.target.value))}
              className="mt-3 w-full accent-[#60CDFF]"
            />
          </div>

          <button
            type="button"
            onClick={handleRefreshAudio}
            aria-label="Actualiser les périphériques audio"
            title="Actualiser les périphériques audio"
            className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-white/[0.1] bg-white/[0.04] px-3.5 text-xs font-medium text-slate-200 whitespace-nowrap transition-colors hover:bg-white/[0.09] focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
          >
            <RefreshCw className="h-3.5 w-3.5 text-[#60CDFF]" aria-hidden="true" />
            <span className="lg:sr-only">Actualiser audio</span>
          </button>
        </div>
      </section>

      {/* Panneau d'édition (+ Nouvelle Routine / Modifier) */}
      {isEditorOpen ? (
        <form
          onSubmit={handleSaveRoutine}
          noValidate
          className="rounded-xl border border-white/[0.12] bg-white/[0.035] p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">
              {editingId ? `Modifier « ${editName || 'Routine'} »` : 'Nouvelle routine'}
            </h2>
            <button
              type="button"
              onClick={() => setIsEditorOpen(false)}
              aria-label="Fermer l'éditeur de routine"
              className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-white/[0.08] hover:text-white"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-[2fr_1fr]">
            <div>
              <label htmlFor="routine-name" className="block text-xs text-slate-300">
                Nom de la routine
              </label>
              <input
                id="routine-name"
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                placeholder="ex. Mode Cinéma, Mode Dev"
                className="mt-1 w-full rounded-lg border border-white/[0.12] bg-black/30 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-[#60CDFF] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="routine-icon" className="block text-xs text-slate-300">
                Icône WPF-UI
              </label>
              <select
                id="routine-icon"
                value={editIcon}
                onChange={(e) => setEditIcon(e.target.value as RoutineIconName)}
                className="mt-1 w-full rounded-lg border border-white/[0.12] bg-[#14171D] px-3 py-2 text-sm text-white focus:border-[#60CDFF] focus:outline-none"
              >
                {AVAILABLE_ROUTINE_ICONS.map((iconOpt) => (
                  <option key={iconOpt.id} value={iconOpt.id} className="bg-[#14171D] text-white">
                    {iconOpt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="routine-desc" className="block text-xs text-slate-300">
              Description
            </label>
            <input
              id="routine-desc"
              type="text"
              value={editDescription}
              onChange={(e) => setEditDescription(e.target.value)}
              placeholder="Décrivez brièvement ce que déclenche ce profil"
              className="mt-1 w-full rounded-lg border border-white/[0.12] bg-black/30 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-[#60CDFF] focus:outline-none"
            />
          </div>

          {/* Actions de la routine */}
          <div className="space-y-2.5 border-t border-white/[0.07] pt-3">
            <h3 className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              Actions à exécuter
            </h3>

            <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-[190px_1fr_auto_140px_auto] lg:items-end">
              <div>
                <label htmlFor="action-type" className="block text-[11px] text-slate-400">
                  Type
                </label>
                <select
                  id="action-type"
                  value={newActionType}
                  onChange={(e) => setNewActionType(e.target.value as RoutineActionType)}
                  className="mt-1 w-full rounded-lg border border-white/[0.12] bg-[#14171D] px-2.5 py-2 text-xs text-white focus:border-[#60CDFF] focus:outline-none"
                >
                  {(Object.keys(ROUTINE_ACTION_TYPE_LABELS) as RoutineActionType[]).map((type) => (
                    <option key={type} value={type} className="bg-[#14171D] text-white">
                      {ROUTINE_ACTION_TYPE_LABELS[type]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="action-target" className="block text-[11px] text-slate-400">
                  Cible (.exe, URL/URI ou processus)
                </label>
                <input
                  id="action-target"
                  type="text"
                  value={newActionTarget}
                  onChange={(e) => setNewActionTarget(e.target.value)}
                  placeholder="C:\Tools\App.exe, https://... ou Discord"
                  className="mt-1 w-full rounded-lg border border-white/[0.12] bg-black/30 px-3 py-2 font-mono text-xs text-white placeholder:text-slate-500 focus:border-[#60CDFF] focus:outline-none"
                />
              </div>

              <button
                type="button"
                onClick={handleBrowseSampleExe}
                className="inline-flex h-[34px] items-center justify-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.05] px-3 text-xs font-medium text-slate-200 whitespace-nowrap hover:bg-white/[0.09]"
              >
                <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                Parcourir .exe
              </button>

              <div>
                <label htmlFor="action-args" className="block text-[11px] text-slate-400">
                  Arguments (opt.)
                </label>
                <input
                  id="action-args"
                  type="text"
                  value={newActionArgs}
                  onChange={(e) => setNewActionArgs(e.target.value)}
                  placeholder="--minimized"
                  className="mt-1 w-full rounded-lg border border-white/[0.12] bg-black/30 px-3 py-2 font-mono text-xs text-white placeholder:text-slate-500 focus:border-[#60CDFF] focus:outline-none"
                />
              </div>

              <button
                type="button"
                onClick={handleAddAction}
                className="inline-flex h-[34px] items-center justify-center gap-1.5 rounded-lg border border-[#60CDFF]/40 bg-[#60CDFF]/15 px-3 text-xs font-medium text-[#8CDEFF] whitespace-nowrap hover:bg-[#60CDFF]/25"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Ajouter l&apos;action
              </button>
            </div>

            {draftActions.length > 0 ? (
              <ul className="space-y-1.5 pt-1">
                {draftActions.map((act) => (
                  <li
                    key={act.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.07] bg-black/25 px-3 py-2"
                  >
                    <span className="truncate font-mono text-xs text-slate-200">
                      <span className="text-[#60CDFF]">{ROUTINE_ACTION_TYPE_LABELS[act.type]}</span>{' '}
                      : {act.target}
                      {act.arguments ? ` (${act.arguments})` : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemoveAction(act.id)}
                      aria-label={`Retirer l'action ${act.target}`}
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-white/[0.08] hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-slate-500">Aucune action ajoutée pour le moment.</p>
            )}
          </div>

          {/* Audio cible + Volume optionnel */}
          <div className="grid grid-cols-1 gap-4 border-t border-white/[0.07] pt-3 md:grid-cols-[1fr_auto_180px] md:items-end">
            <div>
              <label htmlFor="routine-audio-target" className="block text-xs text-slate-300">
                Sortie audio cible (optionnel)
              </label>
              <select
                id="routine-audio-target"
                value={editAudioId}
                onChange={(e) => setEditAudioId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-white/[0.12] bg-[#14171D] px-3 py-2 text-xs text-white focus:border-[#60CDFF] focus:outline-none"
              >
                <option value="" className="bg-[#14171D] text-white">
                  Ne pas changer la sortie audio
                </option>
                {audioDevices.map((d) => (
                  <option key={d.id} value={d.id} className="bg-[#14171D] text-white">
                    {d.name}
                  </option>
                ))}
              </select>
            </div>

            <label className="inline-flex cursor-pointer items-center gap-2 pb-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={editApplyVolume}
                onChange={(e) => setEditApplyVolume(e.target.checked)}
                className="h-4 w-4 rounded accent-[#0078D4]"
              />
              Appliquer volume
            </label>

            <div>
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="routine-target-volume" className="text-slate-400">
                  Volume cible
                </label>
                <span className="font-mono text-[#60CDFF] tabular-nums">{editTargetVolume} %</span>
              </div>
              <input
                id="routine-target-volume"
                type="range"
                min={0}
                max={100}
                step={5}
                disabled={!editApplyVolume}
                value={editTargetVolume}
                onChange={(e) => setEditTargetVolume(Number(e.target.value))}
                className="mt-2 w-full accent-[#60CDFF] disabled:opacity-40"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <p role="alert" className="text-xs text-red-400">
              {editorError}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsEditorOpen(false)}
                className="rounded-lg border border-white/[0.1] bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.08]"
              >
                Annuler
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0078D4] px-4 py-2 text-xs font-medium text-white hover:bg-[#1084DD]"
              >
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
                Enregistrer la routine
              </button>
            </div>
          </div>
        </form>
      ) : null}

      <p role="status" className="font-mono text-xs text-slate-400">
        {statusMessage}
      </p>

      {/* Zone 2 : Grille de cartes des Routines */}
      {routines.length === 0 ? (
        <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-8 text-center text-sm text-slate-400">
          Aucune routine enregistrée. Cliquez sur « Nouvelle Routine » pour créer votre premier profil.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {routines.map((profile) => (
            <article
              key={profile.id}
              className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-white/[0.03] p-5"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    {renderRoutineIcon(profile.iconSymbol)}
                    <h2 className="truncate text-base font-semibold text-white">{profile.name}</h2>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditRoutine(profile)}
                      aria-label={`Modifier ${profile.name}`}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/[0.08] hover:text-white focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteRoutine(profile)}
                      aria-label={`Supprimer ${profile.name}`}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/[0.08] hover:text-red-400 focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <p className="text-sm leading-relaxed text-slate-300">{profile.description}</p>

                <p className="truncate font-mono text-xs text-[#60CDFF]">
                  {formatRoutineSummary(profile)}
                </p>

                {profile.actions.length > 0 ? (
                  <ul className="space-y-1 border-t border-white/[0.06] pt-2.5">
                    {profile.actions.map((act) => (
                      <li key={act.id} className="truncate font-mono text-[11px] text-slate-400">
                        <span className="text-slate-500">{ROUTINE_ACTION_TYPE_LABELS[act.type]} :</span>{' '}
                        {act.target}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>

              <button
                type="button"
                onClick={() => handleExecuteRoutine(profile)}
                aria-label={`Lancer ${profile.name}`}
                className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#0078D4] px-4 py-2.5 text-sm font-medium text-white whitespace-nowrap transition-colors hover:bg-[#1084DD] focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
              >
                <Play className="h-4 w-4" aria-hidden="true" />
                Lancer
              </button>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
