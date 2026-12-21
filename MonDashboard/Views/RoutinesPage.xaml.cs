using System.Windows.Controls;
using MonDashboard.ViewModels;

namespace MonDashboard.Views;

public partial class RoutinesPage : Page
{
    public RoutinesViewModel ViewModel { get; }

    public RoutinesPage(RoutinesViewModel viewModel)
    {
        ViewModel = viewModel;
        DataContext = viewModel;
        InitializeComponent();
    }
}
