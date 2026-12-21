using System.Windows;
using System.Windows.Media;
using Microsoft.Win32;
using MonDashboard.Models;
using Wpf.Ui.Appearance;
using Wpf.Ui.Controls;

namespace MonDashboard.Services;

public interface IThemeService
{
    AppearanceSettings CurrentAppearance { get; }

    event EventHandler<AppearanceSettings>? AppearanceChanged;

    void ApplyAppearance(AppearanceSettings appearance);
}

public sealed class ThemeService : IThemeService
{
    private const string PersonalizeRegistryPath =
        @"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize";

    public AppearanceSettings CurrentAppearance { get; private set; } = new();

    public event EventHandler<AppearanceSettings>? AppearanceChanged;

    public void ApplyAppearance(AppearanceSettings appearance)
    {
        ArgumentNullException.ThrowIfNull(appearance);

        var normalized = appearance.Clone();
        normalized.Normalize();
        CurrentAppearance = normalized;

        void ApplyOnUi()
        {
            var resolvedTheme = ResolveApplicationTheme(normalized.ThemeMode);
            var resolvedBackdrop = ResolveBackdropType(normalized.BackdropType);

            try
            {
                ApplicationThemeManager.Apply(
                    resolvedTheme,
                    resolvedBackdrop,
                    updateAccent: normalized.UseSystemAccentColor);

                if (normalized.UseSystemAccentColor)
                {
                    ApplicationAccentColorManager.Apply(
                        ApplicationAccentColorManager.GetColorizationColor(),
                        resolvedTheme);
                }
                else
                {
                    var accentColor = ParseHexColor(normalized.AccentColorHex);
                    ApplicationAccentColorManager.Apply(accentColor, resolvedTheme);
                }

                if (Application.Current?.MainWindow is FluentWindow fluentWindow)
                {
                    fluentWindow.WindowBackdropType = resolvedBackdrop;
                    if (fluentWindow.IsLoaded)
                    {
                        if (resolvedBackdrop == WindowBackdropType.None)
                        {
                            WindowBackdrop.RemoveBackdrop(fluentWindow);
                        }
                        else
                        {
                            WindowBackdrop.ApplyBackdrop(fluentWindow, resolvedBackdrop);
                        }
                    }
                }
            }
            catch
            {
                // Ignore les erreurs DWM si le système ne supporte pas le backdrop choisi (ex. session RDP)
            }

            AppearanceChanged?.Invoke(this, normalized.Clone());
        }

        var dispatcher = Application.Current?.Dispatcher;
        if (dispatcher is null || dispatcher.CheckAccess())
        {
            ApplyOnUi();
        }
        else
        {
            dispatcher.Invoke(ApplyOnUi);
        }
    }

    public static ApplicationTheme ResolveApplicationTheme(string? themeMode)
    {
        return themeMode?.Trim() switch
        {
            "Light" => ApplicationTheme.Light,
            "System" => IsWindowsLightThemeEnabled() ? ApplicationTheme.Light : ApplicationTheme.Dark,
            _ => ApplicationTheme.Dark
        };
    }

    public static WindowBackdropType ResolveBackdropType(string? backdropType)
    {
        return backdropType?.Trim() switch
        {
            "Acrylic" => WindowBackdropType.Acrylic,
            "None" => WindowBackdropType.None,
            _ => WindowBackdropType.Mica
        };
    }

    private static bool IsWindowsLightThemeEnabled()
    {
        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(PersonalizeRegistryPath);
            var value = key?.GetValue("AppsUseLightTheme");
            return value is int intValue && intValue > 0;
        }
        catch
        {
            return false;
        }
    }

    private static Color ParseHexColor(string? hex)
    {
        try
        {
            if (!string.IsNullOrWhiteSpace(hex) &&
                ColorConverter.ConvertFromString(hex) is Color parsed)
            {
                return parsed;
            }
        }
        catch
        {
            // Fallback sur le bleu Fluent par défaut
        }

        return Color.FromRgb(0x00, 0x78, 0xD4);
    }
}
