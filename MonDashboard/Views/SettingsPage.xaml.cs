using System.Windows;
using System.Windows.Controls;
using MonDashboard.ViewModels;

namespace MonDashboard.Views;

public partial class SettingsPage : Page
{
    private bool _suppressPasswordSync;

    public SettingsViewModel ViewModel { get; }

    public SettingsPage(SettingsViewModel viewModel)
    {
        ViewModel = viewModel;
        DataContext = viewModel;
        InitializeComponent();

        SyncPasswordBox(viewModel.SshPassword);
        viewModel.PasswordSyncedFromModel += (_, pwd) => SyncPasswordBox(pwd);
    }

    private void SyncPasswordBox(string password)
    {
        if (SshPasswordInput.Password == password)
        {
            return;
        }

        _suppressPasswordSync = true;
        try
        {
            SshPasswordInput.Password = password;
        }
        finally
        {
            _suppressPasswordSync = false;
        }
    }

    private void OnSshPasswordChanged(object sender, RoutedEventArgs e)
    {
        if (_suppressPasswordSync)
        {
            return;
        }

        if (sender is Wpf.Ui.Controls.PasswordBox passwordBox)
        {
            ViewModel.SshPassword = passwordBox.Password;
        }
    }
}
