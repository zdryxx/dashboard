using System.Windows;
using System.Windows.Controls;
using MonDashboard.ViewModels;

namespace MonDashboard.Views;

public partial class AppsPage : Page
{
    private bool _hasInitialized;

    public AppsViewModel ViewModel { get; }

    public AppsPage(AppsViewModel viewModel)
    {
        ViewModel = viewModel;
        DataContext = viewModel;
        InitializeComponent();

        Loaded += OnPageLoaded;
    }

    private async void OnPageLoaded(object sender, RoutedEventArgs e)
    {
        if (_hasInitialized)
        {
            return;
        }

        _hasInitialized = true;
        await ViewModel.RefreshScanAsync();
    }
}
