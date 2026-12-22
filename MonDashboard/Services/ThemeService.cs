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

    private const string Windows11StyleUri = "Themes/Windows11Style.xaml";
    private const string FuturisticStyleUri = "Themes/FuturisticStyle.xaml";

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
            var isFuturistic = string.Equals(normalized.VisualStyle, "Futuristic", StringComparison.OrdinalIgnoreCase);

            var resolvedAccentColor = normalized.UseSystemAccentColor
                ? GetSafeSystemAccentColor()
                : ParseHexColor(normalized.AccentColorHex);

            try
            {
                ApplicationThemeManager.Apply(
                    resolvedTheme,
                    resolvedBackdrop,
                    updateAccent: normalized.UseSystemAccentColor);

                ApplicationAccentColorManager.Apply(resolvedAccentColor, resolvedTheme);

                ApplyVisualStyleDictionary(isFuturistic, resolvedTheme, resolvedAccentColor);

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

    private static void ApplyVisualStyleDictionary(
        bool isFuturistic,
        ApplicationTheme resolvedTheme,
        Color accentColor)
    {
        var resources = Application.Current?.Resources;
        if (resources is null)
        {
            return;
        }

        // Retire proprement l'ancien dictionnaire de style visuel avant d'ajouter le nouveau
        var targetUri = isFuturistic ? FuturisticStyleUri : Windows11StyleUri;
        for (var i = resources.MergedDictionaries.Count - 1; i >= 0; i--)
        {
            var source = resources.MergedDictionaries[i].Source?.OriginalString;
            if (!string.IsNullOrWhiteSpace(source) &&
                (source.EndsWith(Windows11StyleUri, StringComparison.OrdinalIgnoreCase) ||
                 source.EndsWith(FuturisticStyleUri, StringComparison.OrdinalIgnoreCase)))
            {
                resources.MergedDictionaries.RemoveAt(i);
            }
        }

        resources.MergedDictionaries.Add(new ResourceDictionary
        {
            Source = new Uri(targetUri, UriKind.Relative)
        });

        // AccentGlowBrush : couleur d'accentuation à ~12 % d'opacité (alpha = 31 / 255)
        var accentGlowBrush = new SolidColorBrush(Color.FromArgb(31, accentColor.R, accentColor.G, accentColor.B));
        accentGlowBrush.Freeze();
        resources["AccentGlowBrush"] = accentGlowBrush;

        if (isFuturistic)
        {
            var isLight = resolvedTheme == ApplicationTheme.Light;

            // AmbientBackgroundBrush : halo radial très discret teinté par la couleur d'accentuation
            var ambientBrush = new RadialGradientBrush
            {
                Center = new Point(0.18, 0.06),
                GradientOrigin = new Point(0.18, 0.06),
                RadiusX = 0.72,
                RadiusY = 0.62
            };
            ambientBrush.GradientStops.Add(new GradientStop(
                Color.FromArgb(isLight ? (byte)26 : (byte)38, accentColor.R, accentColor.G, accentColor.B),
                0.0));
            ambientBrush.GradientStops.Add(new GradientStop(
                Color.FromArgb(isLight ? (byte)8 : (byte)12, accentColor.R, accentColor.G, accentColor.B),
                0.55));
            ambientBrush.GradientStops.Add(new GradientStop(Colors.Transparent, 1.0));
            ambientBrush.Freeze();
            resources["AmbientBackgroundBrush"] = ambientBrush;

            // GlassSurfaceBrush adapté au thème sombre / clair sans BlurEffect par carte
            var glassSurface = isLight
                ? new SolidColorBrush(Color.FromArgb(204, 255, 255, 255))
                : new SolidColorBrush(Color.FromArgb(184, 24, 29, 39));
            glassSurface.Freeze();
            resources["GlassSurfaceBrush"] = glassSurface;

            // Bordure 1px dégradée avec reflet plus clair en haut à gauche
            var glassBorder = new LinearGradientBrush
            {
                StartPoint = new Point(0, 0),
                EndPoint = new Point(1, 1)
            };
            if (isLight)
            {
                glassBorder.GradientStops.Add(new GradientStop(Color.FromArgb(210, 255, 255, 255), 0.0));
                glassBorder.GradientStops.Add(new GradientStop(Color.FromArgb(38, 15, 23, 42), 0.45));
                glassBorder.GradientStops.Add(new GradientStop(Color.FromArgb(22, 15, 23, 42), 1.0));
            }
            else
            {
                glassBorder.GradientStops.Add(new GradientStop(Color.FromArgb(72, 255, 255, 255), 0.0));
                glassBorder.GradientStops.Add(new GradientStop(Color.FromArgb(28, 255, 255, 255), 0.38));
                glassBorder.GradientStops.Add(new GradientStop(Color.FromArgb(16, 255, 255, 255), 1.0));
            }
            glassBorder.Freeze();
            resources["GlassBorderBrush"] = glassBorder;
        }
        else
        {
            resources["AmbientBackgroundBrush"] = Brushes.Transparent;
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

    private static Color GetSafeSystemAccentColor()
    {
        try
        {
            return ApplicationAccentColorManager.GetColorizationColor();
        }
        catch
        {
            return Color.FromRgb(0x00, 0x78, 0xD4);
        }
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
