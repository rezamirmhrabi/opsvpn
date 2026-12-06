using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Threading;
using OpsVPN.Core.Models;
using OpsVPN.Core.Network;
using OpsVPN.Core.Security;
using OpsVPN.Core.Vpn;

namespace OpsVPN.App;

public partial class MainWindow : Window
{
    private readonly SecureStore _store = new();
    private readonly OpsApiClient _api;
    private readonly PipeControlClient _pipe = new();
    private readonly DispatcherTimer _refreshTimer = new() { Interval = TimeSpan.FromMinutes(5) };
    private List<ServerNode> _servers = new();
    private ConnectionStatus _status = ConnectionStatus.Disconnected;

    public MainWindow()
    {
        InitializeComponent();
        _api = new OpsApiClient(_store);
        _refreshTimer.Tick += async (_, _) =>
        {
            if (!string.IsNullOrWhiteSpace(_store.State.AccessToken))
                await LoadServersAsync();
        };
        Loaded += MainWindow_Loaded;
    }

    private async void MainWindow_Loaded(object sender, RoutedEventArgs e)
    {
        KillSwitchCheck.IsChecked = _store.State.KillSwitchEnabled;
        SelectProtocolCombo(_store.State.SelectedProtocol);

        if (!string.IsNullOrWhiteSpace(_store.State.AccessToken))
        {
            ShowMainPanel();
            _refreshTimer.Start();
            await LoadServersAsync();
            await SyncServiceStatusAsync();
        }
    }

    private void ShowMainPanel()
    {
        LoginPanel.Visibility = Visibility.Collapsed;
        MainPanel.Visibility = Visibility.Visible;
    }

    private void ShowLoginPanel()
    {
        MainPanel.Visibility = Visibility.Collapsed;
        LoginPanel.Visibility = Visibility.Visible;
    }

    private void SelectProtocolCombo(string tag)
    {
        foreach (ComboBoxItem item in ProtocolCombo.Items)
        {
            if ((string?)item.Tag == tag)
            {
                ProtocolCombo.SelectedItem = item;
                return;
            }
        }
        ProtocolCombo.SelectedIndex = 0;
    }

    private VpnProtocolKind GetSelectedProtocol()
    {
        var tag = (ProtocolCombo.SelectedItem as ComboBoxItem)?.Tag as string ?? "wireguard";
        return tag switch
        {
            "ikev2" => VpnProtocolKind.Ikev2,
            "openvpn_udp" => VpnProtocolKind.OpenVpnUdp,
            "openvpn_tcp" => VpnProtocolKind.OpenVpnTcp,
            "openconnect" => VpnProtocolKind.OpenConnect,
            _ => VpnProtocolKind.WireGuard
        };
    }

    private async Task LoadServersAsync()
    {
        try
        {
            _servers = await _api.GetServersAsync();
            ServerCombo.ItemsSource = _servers;
            var saved = _servers.FirstOrDefault(s => s.Id == _store.State.SelectedServerId)
                        ?? _servers.FirstOrDefault();
            ServerCombo.SelectedItem = saved;
        }
        catch (Exception ex)
        {
            MainErrorText.Text = ex.Message;
        }
    }

    private async Task SyncServiceStatusAsync()
    {
        try
        {
            var resp = await _pipe.SendAsync(new PipeRequest("STATUS"));
            ApplyStatus(resp);
        }
        catch
        {
            // Service might not be running in dev mode yet
        }
    }

    private void ApplyStatus(PipeResponse resp)
    {
        _status = resp.Status;
        MainErrorText.Text = resp.ErrorMessage ?? string.Empty;

        switch (resp.Status)
        {
            case ConnectionStatus.Connected:
                StatusText.Text = $"PROTECTED • {resp.ServerName}";
                StatusText.Foreground = (Brush)FindResource("OpsEmerald");
                ConnectButton.Background = (Brush)FindResource("OpsEmerald");
                ConnectButtonLabel.Text = "DISCONNECT";
                break;

            case ConnectionStatus.Connecting:
                StatusText.Text = "CONNECTING...";
                ConnectButtonLabel.Text = "CANCEL";
                break;

            case ConnectionStatus.Error:
                StatusText.Text = "ERROR";
                StatusText.Foreground = (Brush)FindResource("OpsDanger");
                ConnectButton.Background = (Brush)FindResource("OpsPurple");
                ConnectButtonLabel.Text = "CONNECT";
                break;

            default:
                StatusText.Text = "NOT PROTECTED";
                StatusText.Foreground = (Brush)FindResource("OpsPurple");
                ConnectButton.Background = (Brush)FindResource("OpsPurple");
                ConnectButtonLabel.Text = "CONNECT";
                break;
        }
    }

    private async void SignIn_Click(object sender, RoutedEventArgs e)
    {
        LoginErrorText.Text = string.Empty;
        SignInButton.IsEnabled = false;
        try
        {
            var resp = await _api.LoginAsync(UsernameBox.Text.Trim(), PasswordBox.Password);
            _store.State.AccessToken = resp.AccessToken;
            _store.State.RefreshToken = resp.RefreshToken;
            _store.State.Username = resp.User.Username;
            _store.State.VpnPassword = resp.User.VpnPassword;
            _store.Save();

            ShowMainPanel();
            _refreshTimer.Start();
            await LoadServersAsync();
        }
        catch (Exception ex)
        {
            LoginErrorText.Text = ex.Message;
        }
        finally
        {
            SignInButton.IsEnabled = true;
        }
    }

    private async void Connect_Click(object sender, RoutedEventArgs e)
    {
        MainErrorText.Text = string.Empty;

        if (_status is ConnectionStatus.Connected or ConnectionStatus.Connecting)
        {
            var disc = await _pipe.SendAsync(new PipeRequest("DISCONNECT"));
            ApplyStatus(disc);
            return;
        }

        if (ServerCombo.SelectedItem is not ServerNode server)
        {
            MainErrorText.Text = "Select a server first.";
            return;
        }

        var username = _store.State.Username ?? "";
        var password = _store.State.VpnPassword ?? "";
        var protocol = GetSelectedProtocol();

        try
        {
            StatusText.Text = "PREPARING...";
            TunnelConnectCommand cmd = protocol switch
            {
                VpnProtocolKind.WireGuard => await BuildWireGuardCommandAsync(server),
                VpnProtocolKind.Ikev2 => await BuildIkev2CommandAsync(server, username, password),
                VpnProtocolKind.OpenVpnUdp => await BuildOpenVpnCommandAsync(server, "udp", protocol, username, password),
                VpnProtocolKind.OpenVpnTcp => await BuildOpenVpnCommandAsync(server, "tcp", protocol, username, password),
                VpnProtocolKind.OpenConnect => await BuildOpenConnectCommandAsync(server, username, password),
                _ => throw new NotSupportedException()
            };

            var resp = await _pipe.SendAsync(new PipeRequest("CONNECT", cmd));
            ApplyStatus(resp);
        }
        catch (Exception ex)
        {
            ApplyStatus(new PipeResponse(ConnectionStatus.Error, ErrorMessage: ex.Message));
        }
    }

    private async Task<TunnelConnectCommand> BuildWireGuardCommandAsync(ServerNode server)
    {
        var (privKey, pubKey) = _store.GetOrCreateWireGuardKeyPair();
        var peer = await _api.RegisterWireGuardAsync(server.Id, pubKey);
        var wgQuick = $"""
            [Interface]
            PrivateKey = {privKey}
            Address = {peer.AssignedIp}
            DNS = {peer.Dns}
            MTU = {peer.Mtu}

            [Peer]
            PublicKey = {peer.ServerPublicKey}
            PresharedKey = {peer.PresharedKey}
            Endpoint = {peer.Endpoint}
            AllowedIPs = {string.Join(", ", peer.AllowedIps)}
            PersistentKeepalive = {peer.PersistentKeepalive}
            """;

        return new TunnelConnectCommand
        {
            Protocol = VpnProtocolKind.WireGuard,
            ServerName = server.Name,
            KillSwitchEnabled = KillSwitchCheck.IsChecked == true,
            WgQuickConfig = wgQuick
        };
    }

    private async Task<TunnelConnectCommand> BuildIkev2CommandAsync(ServerNode server, string user, string pass)
    {
        var profile = await _api.GetIkev2ProfileAsync(server.Id);
        return new TunnelConnectCommand
        {
            Protocol = VpnProtocolKind.Ikev2,
            ServerName = server.Name,
            KillSwitchEnabled = KillSwitchCheck.IsChecked == true,
            ServerAddress = profile.ServerAddress,
            RemoteId = profile.RemoteId,
            Username = user,
            Password = pass,
            Dns = profile.Dns
        };
    }

    private async Task<TunnelConnectCommand> BuildOpenVpnCommandAsync(
        ServerNode server, string transport, VpnProtocolKind kind, string user, string pass)
    {
        var profile = await _api.GetOpenVpnProfileAsync(server.Id, transport);
        return new TunnelConnectCommand
        {
            Protocol = kind,
            ServerName = server.Name,
            KillSwitchEnabled = KillSwitchCheck.IsChecked == true,
            OvpnProfile = profile.OvpnProfile,
            Username = user,
            Password = pass,
            Dns = profile.Dns
        };
    }

    private async Task<TunnelConnectCommand> BuildOpenConnectCommandAsync(ServerNode server, string user, string pass)
    {
        var profile = await _api.GetOpenConnectProfileAsync(server.Id);
        return new TunnelConnectCommand
        {
            Protocol = VpnProtocolKind.OpenConnect,
            ServerName = server.Name,
            KillSwitchEnabled = KillSwitchCheck.IsChecked == true,
            ServerAddress = profile.ServerUrl,
            Username = user,
            Password = pass,
            Dns = profile.Dns
        };
    }

    private async void SignOut_Click(object sender, RoutedEventArgs e)
    {
        _refreshTimer.Stop();
        try { await _pipe.SendAsync(new PipeRequest("DISCONNECT")); } catch { }
        _store.ClearAuth();
        ShowLoginPanel();
    }

    private void ServerCombo_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        if (ServerCombo.SelectedItem is ServerNode s)
        {
            _store.State.SelectedServerId = s.Id;
            _store.Save();
        }
    }

    private void ProtocolCombo_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        if ((ProtocolCombo.SelectedItem as ComboBoxItem)?.Tag is string tag)
        {
            _store.State.SelectedProtocol = tag;
            _store.Save();
        }
    }

    private void KillSwitch_Changed(object sender, RoutedEventArgs e)
    {
        _store.State.KillSwitchEnabled = KillSwitchCheck.IsChecked == true;
        _store.Save();
    }
}
