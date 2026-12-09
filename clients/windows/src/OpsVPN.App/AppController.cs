using System.Windows.Threading;
using OpsVPN.App.Services;
using OpsVPN.Core;
using OpsVPN.Core.Models;
using OpsVPN.Core.Network;
using OpsVPN.Core.Security;
using OpsVPN.Core.Settings;
using OpsVPN.Core.Validation;
using OpsVPN.Core.Vpn;

namespace OpsVPN.App;

/// <summary>App state and actions; the views only render it and call these methods.</summary>
public sealed class AppController
{
    public SecureStore Store { get; } = new(new DpapiProtector());
    public SettingsStore SettingsStore { get; } = new();
    public OpsApiClient Api { get; }
    private readonly ServiceClient _control = new();
    private readonly ServiceClient _poll = new();
    private readonly DispatcherTimer _statusTimer;
    private readonly DispatcherTimer _refreshTimer;

    public IpcStatus Status { get; private set; } = new();
    public Dictionary<string, int?> Pings { get; } = new();
    public PanelConfig? Config { get; private set; }
    /// <summary>Preparing a connection in the app (fetching keys/profiles) before the service takes over.</summary>
    public bool Preparing { get; private set; }
    public bool ServiceMissing { get; private set; }
    public string? Error { get; set; }
    public bool Pinging { get; private set; }
    private bool _userDisconnect;

    /// <summary>Something changed that needs a full re-render.</summary>
    public event Action? Changed;
    /// <summary>Status/traffic changed (cheap update).</summary>
    public event Action? StatusChanged;
    /// <summary>The tunnel dropped without the user asking (title, body).</summary>
    public event Action<string, string>? Alert;

    public AppSettings Settings => SettingsStore.Current;
    public bool SignedIn => Store.SignedIn;
    public Secrets Account => Store.Read();

    public AppController()
    {
        Api = new OpsApiClient(Store);
        _statusTimer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(1) };
        _statusTimer.Tick += async (_, _) => await PollAsync();
        _refreshTimer = new DispatcherTimer { Interval = TimeSpan.FromMinutes(15) };
        _refreshTimer.Tick += async (_, _) => await RefreshAsync(quiet: true);
    }

    public async Task StartAsync()
    {
        _statusTimer.Start();
        _refreshTimer.Start();
        await PollAsync();
        _ = LoadConfigAsync();
        if (SignedIn)
        {
            await RefreshAsync(quiet: true);
            if (Settings.ConnectOnLaunch && Status.Status is ConnectionStatus.Disconnected) await ConnectAsync();
        }
    }

    private void Fire() => Changed?.Invoke();

    private async Task RunAsync(Func<Task> action)
    {
        Error = null;
        try { await action(); }
        catch (OpsError e) { Error = I18n.Error(e.Key, e.Args, e.Key is "err_wrong_credentials" or "err_too_many" or "err_no_connection" ? null : e.Detail); }
        catch (Exception e) { Error = I18n.T("err_generic") + $" ({e.Message})"; }
        Fire();
    }

    // ------------------------------------------------------------------ status

    public bool Connected => Status.Status == ConnectionStatus.Connected;
    public bool Connecting => Preparing || Status.Status is ConnectionStatus.Connecting or ConnectionStatus.Disconnecting;

    private async Task PollAsync()
    {
        IpcStatus next;
        try
        {
            next = await _poll.SendAsync(new IpcRequest { Op = "STATUS" }, TimeSpan.FromSeconds(3));
            if (ServiceMissing) { ServiceMissing = false; Fire(); }
        }
        catch (OpsError)
        {
            if (!ServiceMissing) { ServiceMissing = true; Fire(); }
            return;
        }
        var before = Status;
        Status = next;
        if (before.Status != next.Status || before.KillSwitchActive != next.KillSwitchActive || before.ErrorKey != next.ErrorKey)
        {
            if (before.Status == ConnectionStatus.Connected && next.Status != ConnectionStatus.Connected && !_userDisconnect && Settings.DisconnectAlert)
                Alert?.Invoke(I18n.T("alert_disconnected"), I18n.T("alert_disconnected_body"));
            if (next.Status == ConnectionStatus.Error && next.ErrorKey is not null)
                Error = I18n.Error(next.ErrorKey, next.ErrorArgs, next.ErrorDetail);
            if (next.Status == ConnectionStatus.Connected) Error = null;
            if (next.Status is ConnectionStatus.Disconnected or ConnectionStatus.Connected) _userDisconnect = false;
            Fire();
        }
        StatusChanged?.Invoke();
    }

    // ------------------------------------------------------------------ account

    public async Task LoadConfigAsync()
    {
        try { Config = await Api.PanelConfigAsync(); Fire(); }
        catch { /* sign-up and social buttons stay with defaults */ }
    }

    public Task SignInAsync(string user, string pass) => RunAsync(async () =>
    {
        await Api.SignInAsync(user, pass, "password");
        await RefreshAsync(quiet: true);
    });

    public Task SignUpAsync(string user, string pass) => RunAsync(async () =>
    {
        await Api.SignUpAsync(user, pass);
        await RefreshAsync(quiet: true);
    });

    public Task SocialAsync(string provider) => RunAsync(async () =>
    {
        var cfg = Config ?? await Api.PanelConfigAsync();
        var enabled = provider == "google" ? cfg.Google?.Enabled == true : cfg.Apple?.Enabled == true;
        if (!enabled) throw new OpsError(provider == "google" ? "err_google_unavailable" : "err_apple_unavailable");
        var code = await LoopbackAuth.SignInAsync(ret => Api.SocialStartUrl(provider, ret), CancellationToken.None);
        await Api.ExchangeCodeAsync(code, provider);
        await RefreshAsync(quiet: true);
    });

    public Task SignOutAsync() => RunAsync(async () =>
    {
        await DisconnectCoreAsync();
        Store.ClearAccount();
        SettingsStore.Update(s => s with { AccountExpiresAt = null, AccountCreatedAt = null, MaxDevices = null });
    });

    public Task DeleteAccountAsync() => RunAsync(async () =>
    {
        await DisconnectCoreAsync();
        await Api.DeleteAccountAsync();
        SettingsStore.Update(s => s with { AccountExpiresAt = null, AccountCreatedAt = null, MaxDevices = null });
    });

    /// <summary>Server list and account details.</summary>
    public async Task RefreshAsync(bool quiet = false)
    {
        if (!SignedIn) return;
        try
        {
            var servers = await Api.ServersAsync();
            if (servers.Count > 0) SettingsStore.Update(s => s with { Servers = servers });
            var me = await Api.MeAsync();
            SettingsStore.Update(s => s with { AccountExpiresAt = me.AccountExpiresAt, AccountCreatedAt = me.CreatedAt, MaxDevices = me.MaxDevices });
            _ = PingAllAsync();
        }
        catch (OpsError e) when (quiet && e.Key is not ("err_proxy_auth" or "err_device_removed"))
        {
            // keep the cached list
        }
        catch (OpsError e)
        {
            Error = I18n.Error(e.Key, e.Args);
            if (e.Key is "err_proxy_auth" or "err_device_removed") await SignedOutRemotelyAsync(e);
        }
        Fire();
    }

    /// <summary>
    /// The server ended this session (password changed, or this PC was removed from the account
    /// on another device): the API client has already forgotten it, so drop the tunnel too.
    /// </summary>
    public async Task SignedOutRemotelyAsync(OpsError e)
    {
        try { await DisconnectCoreAsync(); } catch { /* service unavailable */ }
        SettingsStore.Update(s => s with { AccountExpiresAt = null, AccountCreatedAt = null, MaxDevices = null });
        Error = I18n.Error(e.Key, e.Args);
        Fire();
    }

    public async Task PingAllAsync()
    {
        if (Pinging) return;
        Pinging = true;
        Fire();
        var servers = Settings.Servers;
        var results = await Task.WhenAll(servers.Select(async s => (s.Id, Ms: await Api.PingAsync(s))));
        foreach (var (id, ms) in results) Pings[id] = ms;
        Pinging = false;
        Fire();
    }

    // ------------------------------------------------------------------ VPN

    public ServerNode? Fastest()
    {
        int Score(ServerNode s) => (Pings.TryGetValue(s.Id, out var p) && p is int ms ? ms : 5000) + s.Load * 3;
        return Settings.Servers.Where(Supports).OrderBy(Score).FirstOrDefault() ?? Settings.Servers.FirstOrDefault();
    }

    public ServerNode? Selected() =>
        Settings.SelectedId != "auto" && Settings.Servers.FirstOrDefault(s => s.Id == Settings.SelectedId) is { } exact ? exact : Fastest();

    public bool Supports(ServerNode s) => s.Protocols.Count == 0 || s.Protocols.Contains(Family(Settings.Protocol));

    public static string Family(VpnProtocolKind p) => p switch
    {
        VpnProtocolKind.WireGuard => "wireguard",
        VpnProtocolKind.Ikev2 => "ikev2",
        VpnProtocolKind.OpenConnect => "openconnect",
        _ => "openvpn",
    };

    public Task ToggleAsync() => Connected || Connecting ? DisconnectAsync() : ConnectAsync();

    public Task ConnectAsync() => RunAsync(async () =>
    {
        if (!SignedIn) throw new OpsError("err_not_signed_in");
        Preparing = true;
        _userDisconnect = false;
        Fire();
        try
        {
            if (Settings.SelectedId == "auto" && Pings.Count == 0) await PingAllAsync();
            var server = Selected() ?? throw new OpsError("err_no_connection");
            var request = await BuildRequestAsync(server);
            Preparing = false;
            Status = new IpcStatus { Status = ConnectionStatus.Connecting, Protocol = request.Protocol, ServerId = server.Id, ServerName = server.Name };
            Fire();
            Status = await _control.SendAsync(new IpcRequest { Op = "CONNECT", Connect = request }, TimeSpan.FromSeconds(120));
            if (Status.Status == ConnectionStatus.Error && Status.ErrorKey is not null)
                throw new OpsError(Status.ErrorKey, Status.ErrorArgs ?? []) { Detail = Status.ErrorDetail };
        }
        finally
        {
            Preparing = false;
        }
    });

    private async Task<ConnectRequest> BuildRequestAsync(ServerNode server)
    {
        var s = Settings;
        var secrets = Store.Read();
        var request = new ConnectRequest
        {
            Protocol = s.Protocol,
            ServerId = server.Id,
            ServerName = server.Name,
            ServerHost = server.Domain,
            KillSwitch = s.KillSwitch,
            BypassLan = s.BypassLan,
            Username = secrets.Username,
            Password = secrets.VpnPassword,
            Dns = server.Dns,
        };
        switch (s.Protocol)
        {
            case VpnProtocolKind.WireGuard:
                var (priv, pub) = Store.WireGuardKeys();
                var peer = await Api.RegisterWireGuardAsync(server.Id, pub);
                request = request with
                {
                    Username = null, Password = null,
                    WgPrivateKey = priv, WgPeerPublicKey = peer.ServerPublicKey, WgPresharedKey = peer.PresharedKey,
                    WgAddress = peer.AssignedIp, WgEndpointPort = peer.EndpointPort,
                    WgMtu = peer.Mtu is >= 1280 and <= 1500 ? peer.Mtu : 1420,
                    WgKeepalive = peer.PersistentKeepalive is >= 0 and <= 600 ? peer.PersistentKeepalive : 25,
                    Dns = Validate.IsIpv4(peer.Dns) ? peer.Dns : server.Dns,
                };
                break;
            case VpnProtocolKind.OpenVpnUdp or VpnProtocolKind.OpenVpnTcp:
                request = request with { OvpnProfile = await Api.OpenVpnProfileAsync(server.Id, s.Protocol == VpnProtocolKind.OpenVpnTcp) };
                break;
        }
        Validate.ConnectRequest(request);
        return request;
    }

    public Task DisconnectAsync() => RunAsync(DisconnectCoreAsync);

    private async Task DisconnectCoreAsync()
    {
        _userDisconnect = true;
        Status = Status with { Status = ConnectionStatus.Disconnecting };
        Fire();
        try { Status = await _poll.SendAsync(new IpcRequest { Op = "DISCONNECT" }, TimeSpan.FromSeconds(60)); }
        catch (OpsError) when (ServiceMissing) { Status = new IpcStatus(); }
    }

    /// <summary>Applies a VPN setting; reconnects if connected so it takes effect.</summary>
    public async Task ChangeVpnSettingAsync(Func<AppSettings, AppSettings> change)
    {
        SettingsStore.Update(change);
        Fire();
        if (Connected || Status.Status == ConnectionStatus.Connecting) await ConnectAsync();
    }

    public void ChangeSetting(Func<AppSettings, AppSettings> change)
    {
        SettingsStore.Update(change);
        Fire();
    }

    public async Task SelectAsync(string id)
    {
        SettingsStore.Update(s => s with { SelectedId = id });
        Fire();
        if (Connected || Status.Status == ConnectionStatus.Connecting) await ConnectAsync();
    }

    public void ToggleFavorite(string id) => ChangeSetting(s => s with
    {
        Favorites = s.Favorites.Contains(id) ? s.Favorites.Where(f => f != id).ToList() : [.. s.Favorites, id],
    });
}
