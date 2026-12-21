using System.Collections.ObjectModel;
using System.IO;
using System.Windows;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using Microsoft.Win32;
using MonDashboard.Models;
using MonDashboard.Services;

namespace MonDashboard.ViewModels;

public sealed class AudioTargetOption
{
    public Guid? DeviceId { get; init; }

    public string DisplayName { get; init; } = "Ne pas changer la sortie audio";

    public override string ToString() => DisplayName;
}

public sealed class ActionTypeOption
{
    public RoutineActionType Type { get; init; }

    public string Label { get; init; } = string.Empty;

    public override string ToString() => Label;
}

public partial class RoutinesViewModel : ObservableObject
{
    private readonly IRoutineService _routineService;
    private readonly IAlertService _alertService;

    private bool _suppressAudioSync;
    private Guid? _editingRoutineId;

    public ObservableCollection<AudioDeviceItem> AudioDevices { get; } = new();

    public ObservableCollection<AudioTargetOption> EditorAudioOptions { get; } = new();

    public ObservableCollection<RoutineProfile> Routines { get; } = new();

    public ObservableCollection<RoutineActionItem> DraftActions { get; } = new();

    public IReadOnlyList<ActionTypeOption> AvailableActionTypes { get; } = new[]
    {
        new ActionTypeOption { Type = RoutineActionType.LaunchApp, Label = "Lancer une appli (.exe)" },
        new ActionTypeOption { Type = RoutineActionType.OpenUrl, Label = "Ouvrir une URL / URI" },
        new ActionTypeOption { Type = RoutineActionType.CloseProcess, Label = "Fermer un processus" }
    };

    public IReadOnlyList<string> AvailableIconSymbols { get; } = new[]
    {
        "Games24",
        "Laptop24",
        "Code24",
        "MoviesAndTv24",
        "Flash24",
        "Headphones24",
        "Rocket24"
    };

    [ObservableProperty]
    private AudioDeviceItem? _selectedAudioDevice;

    [ObservableProperty]
    private double _currentVolume = 50;

    [ObservableProperty]
    private bool _isBusy;

    [ObservableProperty]
    private string _statusMessage = string.Empty;

    // État du panneau d'édition (+ Nouvelle Routine / Modifier)
    [ObservableProperty]
    private bool _isEditorOpen;

    [ObservableProperty]
    private string _editorTitle = "Nouvelle routine";

    [ObservableProperty]
    private string _editName = string.Empty;

    [ObservableProperty]
    private string _editDescription = string.Empty;

    [ObservableProperty]
    private string _editIconSymbol = "Games24";

    [ObservableProperty]
    private ActionTypeOption _newActionType;

    [ObservableProperty]
    private string _newActionTarget = string.Empty;

    [ObservableProperty]
    private string _newActionArguments = string.Empty;

    [ObservableProperty]
    private AudioTargetOption? _editSelectedAudioOption;

    [ObservableProperty]
    private bool _editApplyVolume;

    [ObservableProperty]
    private int _editTargetVolume = 70;

    [ObservableProperty]
    private string _editorError = string.Empty;

    public RoutinesViewModel(IRoutineService routineService, IAlertService alertService)
    {
        _routineService = routineService;
        _alertService = alertService;
        _newActionType = AvailableActionTypes[0];

        RefreshAudioDevices();
        LoadRoutinesFromDisk();
    }

    partial void OnSelectedAudioDeviceChanged(AudioDeviceItem? value)
    {
        if (_suppressAudioSync || value is null)
        {
            return;
        }

        _suppressAudioSync = true;
        CurrentVolume = value.Volume;
        _suppressAudioSync = false;

        _ = SwitchDefaultAudioInternalAsync(value);
    }

    partial void OnCurrentVolumeChanged(double value)
    {
        if (_suppressAudioSync || SelectedAudioDevice is null)
        {
            return;
        }

        var rounded = (int)Math.Clamp(Math.Round(value), 0, 100);
        SelectedAudioDevice.Volume = rounded;
        _ = _routineService.SetDeviceVolumeAsync(SelectedAudioDevice.Id, rounded);
    }

    private async Task SwitchDefaultAudioInternalAsync(AudioDeviceItem device)
    {
        var switched = await _routineService.SetDefaultAudioDeviceAsync(device.Id);
        if (switched)
        {
            foreach (var item in AudioDevices)
            {
                item.IsDefault = item.Id == device.Id;
            }
            StatusMessage = $"Sortie audio active : {device.Name} ({device.Volume:F0} %).";
        }
    }

    [RelayCommand]
    private void RefreshAudioDevices()
    {
        _suppressAudioSync = true;
        try
        {
            var devices = _routineService.GetPlaybackDevices();
            AudioDevices.Clear();
            EditorAudioOptions.Clear();
            EditorAudioOptions.Add(new AudioTargetOption
            {
                DeviceId = null,
                DisplayName = "Ne pas changer la sortie audio"
            });

            foreach (var device in devices)
            {
                AudioDevices.Add(device);
                EditorAudioOptions.Add(new AudioTargetOption
                {
                    DeviceId = device.Id,
                    DisplayName = device.Name
                });
            }

            var currentDefault = AudioDevices.FirstOrDefault(d => d.IsDefault) ?? AudioDevices.FirstOrDefault();
            SelectedAudioDevice = currentDefault;
            CurrentVolume = currentDefault?.Volume ?? 50;
            EditSelectedAudioOption ??= EditorAudioOptions.FirstOrDefault();
        }
        finally
        {
            _suppressAudioSync = false;
        }
    }

    private void LoadRoutinesFromDisk()
    {
        Routines.Clear();
        foreach (var profile in _routineService.LoadRoutines())
        {
            Routines.Add(profile);
        }
    }

    [RelayCommand]
    private async Task ExecuteRoutineAsync(RoutineProfile? profile)
    {
        if (profile is null || IsBusy)
        {
            return;
        }

        IsBusy = true;
        StatusMessage = $"Exécution de « {profile.Name} »...";
        try
        {
            await _routineService.ExecuteRoutineAsync(profile);
            if (profile.TargetAudioDeviceId.HasValue)
            {
                RefreshAudioDevices();
            }
            StatusMessage = $"Routine « {profile.Name} » exécutée à {DateTime.Now:HH:mm:ss}.";
        }
        finally
        {
            IsBusy = false;
        }
    }

    [RelayCommand]
    private void OpenNewRoutineEditor()
    {
        _editingRoutineId = null;
        EditorTitle = "Nouvelle routine";
        EditName = string.Empty;
        EditDescription = string.Empty;
        EditIconSymbol = "Games24";
        DraftActions.Clear();
        NewActionType = AvailableActionTypes[0];
        NewActionTarget = string.Empty;
        NewActionArguments = string.Empty;
        EditSelectedAudioOption = EditorAudioOptions.FirstOrDefault();
        EditApplyVolume = false;
        EditTargetVolume = 70;
        EditorError = string.Empty;
        IsEditorOpen = true;
    }

    [RelayCommand]
    private void EditRoutine(RoutineProfile? profile)
    {
        if (profile is null)
        {
            return;
        }

        _editingRoutineId = profile.Id;
        EditorTitle = $"Modifier « {profile.Name} »";
        EditName = profile.Name;
        EditDescription = profile.Description;
        EditIconSymbol = string.IsNullOrWhiteSpace(profile.IconSymbol) ? "Flash24" : profile.IconSymbol;

        DraftActions.Clear();
        foreach (var action in profile.Actions)
        {
            DraftActions.Add(action.Clone());
        }

        NewActionType = AvailableActionTypes[0];
        NewActionTarget = string.Empty;
        NewActionArguments = string.Empty;

        EditSelectedAudioOption = profile.TargetAudioDeviceId.HasValue
            ? EditorAudioOptions.FirstOrDefault(o => o.DeviceId == profile.TargetAudioDeviceId) ?? EditorAudioOptions.FirstOrDefault()
            : EditorAudioOptions.FirstOrDefault();

        EditApplyVolume = profile.TargetVolumePercent.HasValue;
        EditTargetVolume = profile.TargetVolumePercent ?? 70;
        EditorError = string.Empty;
        IsEditorOpen = true;
    }

    [RelayCommand]
    private void BrowseActionExecutable()
    {
        var dialog = new OpenFileDialog
        {
            Title = "Sélectionner un exécutable (.exe)",
            Filter = "Exécutables Windows (*.exe)|*.exe|Tous les fichiers (*.*)|*.*",
            CheckFileExists = true
        };

        if (dialog.ShowDialog() == true)
        {
            NewActionType = AvailableActionTypes[0];
            NewActionTarget = dialog.FileName;
        }
    }

    [RelayCommand]
    private void AddActionToDraft()
    {
        var target = NewActionTarget.Trim();
        if (string.IsNullOrWhiteSpace(target))
        {
            EditorError = "Indiquez une cible (chemin .exe, URL/URI ou nom de processus).";
            return;
        }

        DraftActions.Add(new RoutineActionItem
        {
            Type = NewActionType.Type,
            Target = target,
            Arguments = string.IsNullOrWhiteSpace(NewActionArguments) ? null : NewActionArguments.Trim()
        });

        NewActionTarget = string.Empty;
        NewActionArguments = string.Empty;
        EditorError = string.Empty;
    }

    [RelayCommand]
    private void RemoveActionFromDraft(RoutineActionItem? action)
    {
        if (action is not null)
        {
            DraftActions.Remove(action);
        }
    }

    [RelayCommand]
    private void SaveRoutine()
    {
        if (string.IsNullOrWhiteSpace(EditName))
        {
            EditorError = "Le nom de la routine est obligatoire.";
            return;
        }

        var hasAudioChange = EditSelectedAudioOption?.DeviceId.HasValue == true;
        if (DraftActions.Count == 0 && !hasAudioChange)
        {
            EditorError = "Ajoutez au moins une action ou sélectionnez une sortie audio cible.";
            return;
        }

        var profile = new RoutineProfile
        {
            Id = _editingRoutineId ?? Guid.NewGuid(),
            Name = EditName.Trim(),
            Description = EditDescription.Trim(),
            IconSymbol = EditIconSymbol,
            Actions = DraftActions.Select(a => a.Clone()).ToList(),
            TargetAudioDeviceId = EditSelectedAudioOption?.DeviceId,
            TargetAudioDeviceName = EditSelectedAudioOption?.DeviceId.HasValue == true
                ? EditSelectedAudioOption.DisplayName
                : null,
            TargetVolumePercent = EditApplyVolume ? Math.Clamp(EditTargetVolume, 0, 100) : null
        };

        var existingIndex = -1;
        for (var i = 0; i < Routines.Count; i++)
        {
            if (Routines[i].Id == profile.Id)
            {
                existingIndex = i;
                break;
            }
        }

        if (existingIndex >= 0)
        {
            Routines[existingIndex] = profile;
        }
        else
        {
            Routines.Add(profile);
        }

        _routineService.SaveRoutines(Routines);
        IsEditorOpen = false;
        EditorError = string.Empty;
        StatusMessage = $"Routine « {profile.Name} » sauvegardée dans routines.json.";
        _alertService.AddInfo($"Routine « {profile.Name} » enregistrée.", "Routines");
    }

    [RelayCommand]
    private void CancelEdit()
    {
        IsEditorOpen = false;
        EditorError = string.Empty;
    }

    [RelayCommand]
    private void DeleteRoutine(RoutineProfile? profile)
    {
        if (profile is null)
        {
            return;
        }

        var confirm = MessageBox.Show(
            $"Voulez-vous supprimer définitivement la routine « {profile.Name} » ?",
            "Supprimer la routine",
            MessageBoxButton.YesNo,
            MessageBoxImage.Question);

        if (confirm != MessageBoxResult.Yes)
        {
            return;
        }

        Routines.Remove(profile);
        _routineService.SaveRoutines(Routines);
        StatusMessage = $"Routine « {profile.Name} » supprimée.";
        _alertService.AddInfo($"Routine « {profile.Name} » supprimée.", "Routines");
    }
}
