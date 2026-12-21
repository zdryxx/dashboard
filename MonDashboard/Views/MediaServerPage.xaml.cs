using System.Windows.Controls;
using MonDashboard.ViewModels;

namespace MonDashboard.Views;

public partial class MediaServerPage : Page
{
    public MediaServerViewModel ViewModel { get; }

    public MediaServerPage(MediaServerViewModel viewModel)
    {
        ViewModel = viewModel;
        DataContext = viewModel;
        InitializeComponent();
    }
}
