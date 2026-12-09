using System.Diagnostics;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using OpsVPN.Core.Models;
using OpsVPN.Core.Security;
using OpsVPN.Core.Validation;

namespace OpsVPN.Core.Network;

/// <summary>
/// Talks to the VPN node API (sign-in, servers, profiles) and the panel API (sign-up,
/// social sign-in, account deletion). HTTPS only with normal certificate checks, no
/// redirects, no cookies, bounded response sizes. Errors become <see cref="OpsError"/>.
/// </summary>
public sealed class OpsApiClient : IDisposable
{
    public static readonly Uri DefaultNodeApi = new("https://opsvpn.tech:9444/api/v1/");
    public static readonly Uri DefaultPanelApi = new("https://opsvpn.live/api/app/v1/");

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private readonly HttpClient _http;
    private readonly SecureStore _store;
    private readonly Uri _node;
    private readonly Uri _panel;
    private readonly SemaphoreSlim _reauth = new(1, 1);

    public OpsApiClient(SecureStore store, HttpMessageHandler? handler = null, Uri? nodeApi = null, Uri? panelApi = null)
    {
        _store = store;
        _node = nodeApi ?? DefaultNodeApi;
        _panel = panelApi ?? DefaultPanelApi;
        if (_node.Scheme != Uri.UriSchemeHttps || _panel.Scheme != Uri.UriSchemeHttps) throw new ArgumentException("HTTPS only");
        handler ??= new SocketsHttpHandler
        {
            AllowAutoRedirect = false,
            UseCookies = false,
            MaxResponseHeadersLength = 64,
            ConnectTimeout = TimeSpan.FromSeconds(10),
            PooledConnectionLifetime = TimeSpan.FromMinutes(5),
        };
        _http = new HttpClient(handler) { Timeout = TimeSpan.FromSeconds(20), MaxResponseContentBufferSize = 4 * 1024 * 1024 };
        _http.DefaultRequestHeaders.UserAgent.ParseAdd($"OpsVPN-Windows/{AppInfo.Version}");
    }

    public Uri PanelBase => _panel;

    // ------------------------------------------------------------------ plumbing

    private async Task<T> SendAsync<T>(HttpMethod method, Uri url, object? body, string? token, CancellationToken ct)
    {
        using var req = new HttpRequestMessage(method, url);
        if (body is not null) req.Content = JsonContent.Create(body, options: Json);
        if (token is not null) req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        HttpResponseMessage res;
        try
        {
            res = await _http.SendAsync(req, ct);
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException && !ct.IsCancellationRequested)
        {
            throw new OpsError("err_no_connection") { Detail = e.Message };
        }
        using (res)
        {
            if (!res.IsSuccessStatusCode)
            {
                var status = (int)res.StatusCode;
                string? message = null, code = null;
                try
                {
                    var err = await res.Content.ReadFromJsonAsync<JsonElement>(Json, ct);
                    if (err.TryGetProperty("message", out var m)) message = m.GetString();
                    if (err.TryGetProperty("code", out var c)) code = c.GetString();
                }
                catch { /* no JSON body */ }
                if (message is { Length: > 200 }) message = message[..200];
                if (code is not null && (code.Length > 40 || !code.All(ch => char.IsAsciiLetterLower(ch) || ch == '_'))) code = null;
                throw status switch
                {
                    401 when code == "device_removed" => new OpsError("err_device_removed") { Status = status, Code = code },
                    401 => new OpsError("err_wrong_credentials") { Status = status, Detail = message },
                    429 => new OpsError("err_too_many") { Status = status, Detail = message },
                    _ => new OpsError("err_server", status) { Status = status, Detail = message },
                };
            }
            try
            {
                return await res.Content.ReadFromJsonAsync<T>(Json, ct) ?? throw new JsonException("empty");
            }
            catch (JsonException e)
            {
                throw new OpsError("err_generic") { Detail = e.Message };
            }
        }
    }

    private Uri Node(string path) => new(_node, path);
    private Uri Panel(string path) => new(_panel, path);

    /// <summary>GET on the node API with the access token; on 401 refreshes (or signs in again) once.</summary>
    private async Task<T> AuthedAsync<T>(HttpMethod method, string path, object? body, CancellationToken ct)
    {
        var secrets = _store.Read();
        if (string.IsNullOrEmpty(secrets.VpnPassword)) throw new OpsError("err_not_signed_in");
        try
        {
            return await SendAsync<T>(method, Node(path), body, secrets.AccessToken, ct);
        }
        catch (OpsError e) when (e.Code == "device_removed") { throw DeviceRemoved(); }
        catch (OpsError e) when (e.Status == 401) { }

        var token = await ReauthenticateAsync(secrets.AccessToken, ct);
        return await SendAsync<T>(method, Node(path), body, token, ct);
    }

    private async Task<string> ReauthenticateAsync(string? failedToken, CancellationToken ct)
    {
        await _reauth.WaitAsync(ct);
        try
        {
            var s = _store.Read();
            if (s.AccessToken != failedToken && !string.IsNullOrEmpty(s.AccessToken)) return s.AccessToken; // another call already did it
            AuthResponse? auth = null;
            if (!string.IsNullOrEmpty(s.RefreshToken))
            {
                try { auth = await SendAsync<AuthResponse>(HttpMethod.Post, Node("auth/refresh"), new { refreshToken = s.RefreshToken }, null, ct); }
                catch (OpsError e) when (e.Code == "device_removed") { throw DeviceRemoved(); }
                catch (OpsError) { /* fall back to the VPN password */ }
            }
            if (auth is null)
            {
                try
                {
                    auth = await SendAsync<AuthResponse>(HttpMethod.Post, Node("auth/login"), LoginBody(s.Username ?? "", s.VpnPassword ?? ""), null, ct);
                }
                catch (OpsError e) when (e.Code == "device_removed") { throw DeviceRemoved(); }
                catch (OpsError e) when (e.Status == 401)
                {
                    _store.ClearAccount();
                    throw new OpsError("err_proxy_auth");
                }
            }
            SaveSession(auth, null);
            return auth.AccessToken;
        }
        finally
        {
            _reauth.Release();
        }
    }

    private object LoginBody(string username, string password) =>
        new { username, password, deviceId = _store.DeviceId(), deviceName = DeviceName(), platform = "windows" };

    /// <summary>The computer's name as Windows shows it, e.g. "DESKTOP-4KQ7" or "Sara's laptop".</summary>
    public static string DeviceName()
    {
        var name = new string(Environment.MachineName.Where(c => !char.IsControl(c) && c is not '<' and not '>').Take(60).ToArray()).Trim();
        return name.Length > 0 ? name : "Windows PC";
    }

    /// <summary>This PC was removed from the account on another device: forget the session and the device id.</summary>
    private OpsError DeviceRemoved()
    {
        _store.ClearAccount();
        _store.ResetDeviceId();
        return new OpsError("err_device_removed") { Status = 401, Code = "device_removed" };
    }

    private void SaveSession(AuthResponse auth, string? provider)
    {
        if (string.IsNullOrEmpty(auth.AccessToken) || !Validate.IsUsername(auth.User.Username) || !Validate.IsPassword(auth.User.VpnPassword))
            throw new OpsError("err_generic") { Detail = "Unexpected sign-in response" };
        _store.Update(s =>
        {
            if (s.Username != auth.User.Username) s.WireGuardPeers.Clear();
            s.AccessToken = auth.AccessToken;
            s.RefreshToken = auth.RefreshToken;
            s.Username = auth.User.Username;
            s.VpnPassword = auth.User.VpnPassword;
            if (provider is not null) s.Provider = provider;
        });
    }

    // ------------------------------------------------------------------ account

    public async Task<AuthResponse> SignInAsync(string username, string password, string provider, CancellationToken ct = default)
    {
        username = username.Trim();
        if (username.Length is 0 or > 64 || password.Length is 0 or > 128) throw new OpsError("err_wrong_credentials");
        AuthResponse auth;
        try
        {
            auth = await SendAsync<AuthResponse>(HttpMethod.Post, Node("auth/login"), LoginBody(username, password), null, ct);
        }
        catch (OpsError e) when (e.Code == "device_removed")
        {
            // Removed from the account earlier; the person signing in now starts this PC afresh.
            _store.ResetDeviceId();
            auth = await SendAsync<AuthResponse>(HttpMethod.Post, Node("auth/login"), LoginBody(username, password), null, ct);
        }
        SaveSession(auth, provider);
        return auth;
    }

    public async Task<AuthResponse> SignUpAsync(string username, string password, CancellationToken ct = default)
    {
        username = username.Trim();
        if (!Validate.IsUsername(username)) throw new OpsError("username_hint");
        if (password.Length is < 8 or > 128) throw new OpsError("password_min");
        var created = await SendAsync<PanelCredentials>(HttpMethod.Post, Panel("signup"), new { username, password }, null, ct);
        return await SignInAsync(created.Username, created.Password, "password", ct);
    }

    public Task<PanelConfig> PanelConfigAsync(CancellationToken ct = default) =>
        SendAsync<PanelConfig>(HttpMethod.Get, Panel("config"), null, null, ct);

    /// <summary>URL that starts a browser sign-in (provider "google" or "apple") and returns to <paramref name="returnUrl"/>.</summary>
    public Uri SocialStartUrl(string provider, string returnUrl)
    {
        if (provider is not ("google" or "apple")) throw new ArgumentException(nameof(provider));
        return new Uri(Panel($"auth/{provider}/start"), $"?return={Uri.EscapeDataString(returnUrl)}");
    }

    public async Task<AuthResponse> ExchangeCodeAsync(string code, string provider, CancellationToken ct = default)
    {
        if (code.Length is < 16 or > 128 || !code.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_')) throw new OpsError("err_generic");
        var creds = await SendAsync<PanelCredentials>(HttpMethod.Post, Panel("auth/exchange"), new { code }, null, ct);
        return await SignInAsync(creds.Username, creds.Password, provider, ct);
    }

    public async Task DeleteAccountAsync(CancellationToken ct = default)
    {
        var s = _store.Read();
        if (string.IsNullOrEmpty(s.VpnPassword)) throw new OpsError("err_not_signed_in");
        await SendAsync<JsonElement>(HttpMethod.Post, Panel("account/delete"), new { username = s.Username, password = s.VpnPassword }, null, ct);
        _store.ClearAccount();
    }

    public async Task<MeResponse> MeAsync(CancellationToken ct = default)
    {
        var me = await AuthedAsync<MeResponse>(HttpMethod.Get, "auth/me", null, ct);
        if (Validate.IsPassword(me.VpnPassword) && me.VpnPassword != _store.Read().VpnPassword)
            _store.Update(s => s.VpnPassword = me.VpnPassword);
        return me;
    }

    /// <summary>Where the account is signed in.</summary>
    public async Task<List<AccountDevice>> DevicesAsync(CancellationToken ct = default)
    {
        var r = await AuthedAsync<DevicesResponse>(HttpMethod.Get, "devices", null, ct);
        return (r.Devices ?? new())
            .Where(d => d is not null && Validate.IsId(d.DeviceId))
            .Take(100)
            .Select(d => d! with
            {
                Name = d.Name is null ? null : new string(d.Name.Where(c => !char.IsControl(c)).Take(60).ToArray()),
                Platform = d.Platform is { Length: <= 12 } p && p.All(char.IsAsciiLetterLower) ? p : null,
            })
            .OrderByDescending(d => d.Current).ThenByDescending(d => d.LastSeen)
            .ToList();
    }

    /// <summary>Signs another device out of the account and deletes its WireGuard key.</summary>
    public async Task RemoveDeviceAsync(string deviceId, CancellationToken ct = default)
    {
        if (!Validate.IsId(deviceId)) throw new ArgumentException(nameof(deviceId));
        await AuthedAsync<JsonElement>(HttpMethod.Delete, "devices/" + Uri.EscapeDataString(deviceId), null, ct);
    }

    // ------------------------------------------------------------------ VPN

    public async Task<List<ServerNode>> ServersAsync(CancellationToken ct = default) =>
        ServerNode.Sanitize(await AuthedAsync<List<ServerNode?>>(HttpMethod.Get, "servers", null, ct));

    public async Task<WireGuardPeerConfig> RegisterWireGuardAsync(string serverId, string publicKey, CancellationToken ct = default)
    {
        if (!Validate.IsId(serverId) || !Validate.IsWgKey(publicKey)) throw new ArgumentException("Invalid WireGuard registration");
        var name = new string(Environment.MachineName.Where(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_').Take(40).ToArray());
        var req = new WireGuardRegisterRequest(serverId, _store.DeviceId(), name.Length > 0 ? name : "Windows PC", "windows", publicKey);
        var peer = await AuthedAsync<WireGuardPeerConfig>(HttpMethod.Post, "devices/wireguard/register", req, ct);
        if (!Validate.IsIpv4Cidr(peer.AssignedIp) || !Validate.IsWgKey(peer.ServerPublicKey)
            || (peer.PresharedKey is not null && !Validate.IsWgKey(peer.PresharedKey)) || peer.EndpointPort == 0)
            throw new OpsError("err_generic") { Detail = "Unexpected WireGuard response" };
        return peer;
    }

    public async Task<string> OpenVpnProfileAsync(string serverId, bool tcp, CancellationToken ct = default)
    {
        if (!Validate.IsId(serverId)) throw new ArgumentException(nameof(serverId));
        var p = await AuthedAsync<OpenVpnProfileResponse>(HttpMethod.Get, $"servers/{Uri.EscapeDataString(serverId)}/profiles/openvpn?transport={(tcp ? "tcp" : "udp")}", null, ct);
        if (p.OvpnProfile.Length is 0 or > 64 * 1024) throw new OpsError("err_generic") { Detail = "Unexpected OpenVPN profile" };
        return p.OvpnProfile;
    }

    /// <summary>
    /// Round-trip time to a node in ms (null if unreachable). The first request warms up
    /// TCP + TLS; the second one is timed. 401 still counts: the node answered.
    /// </summary>
    public async Task<int?> PingAsync(ServerNode server, CancellationToken ct = default)
    {
        var url = new Uri($"https://{server.Domain}:{server.ProxyPort}/servers.json");
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        cts.CancelAfter(TimeSpan.FromSeconds(5));
        try
        {
            (await _http.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, cts.Token)).Dispose();
            var sw = Stopwatch.StartNew();
            (await _http.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, cts.Token)).Dispose();
            return (int)Math.Max(1, sw.ElapsedMilliseconds);
        }
        catch
        {
            return null;
        }
    }

    public void Dispose() => _http.Dispose();
}

public static class AppInfo
{
    public static string Version => typeof(AppInfo).Assembly.GetName().Version is { } v ? $"{v.Major}.{v.Minor}.{v.Build}" : "2.1.0";
}
