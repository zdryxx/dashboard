using Wpf.Ui.Controls;

namespace MonDashboard.Models;

public enum AlertLevel
{
    Info,
    Warning,
    Critical
}

public sealed class AlertItem
{
    public Guid Id { get; } = Guid.NewGuid();

    public DateTime Timestamp { get; init; } = DateTime.Now;

    public AlertLevel Level { get; init; } = AlertLevel.Info;

    public string Source { get; init; } = "Système";

    public string Message { get; init; } = string.Empty;

    public string FormattedTimestamp => Timestamp.ToString("HH:mm:ss");

    public string LevelLabel => Level switch
    {
        AlertLevel.Info => "Info",
        AlertLevel.Warning => "Avertissement",
        AlertLevel.Critical => "Critique",
        _ => "Info"
    };

    public SymbolRegular IconSymbol => Level switch
    {
        AlertLevel.Info => SymbolRegular.Info24,
        AlertLevel.Warning => SymbolRegular.Warning24,
        AlertLevel.Critical => SymbolRegular.ErrorCircle24,
        _ => SymbolRegular.Info24
    };

    public string AccentColorHex => Level switch
    {
        AlertLevel.Info => "#60CDFF",
        AlertLevel.Warning => "#F59E0B",
        AlertLevel.Critical => "#EF4444",
        _ => "#60CDFF"
    };
}
