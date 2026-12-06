using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using OpsVPN.Core.Models;
using OpsVPN.Core.Security;

namespace OpsVPN.Core.Network;

public sealed class OpsApiClient
{
    private readonly HttpClient _http;
    private readonly SecureStore _store;
    private static readonly JsonSerializerOptions JsonOpts = new(JsonSerializerDefaults.Web);

    public OpsApiClient(SecureStore store, string baseUrl = "https://opsvpn.tech:9444/api/v1/")
    {
        _store = store;
        _http = new HttpClient { BaseAddress = new Uri(baseUrl) };
    }

    private void ApplyAuth()
    {
        _http.DefaultRequestHeaders.Authorization = string.IsNullOrWhiteSpace(_store.State.AccessToken)
            ? null
            : new AuthenticationHeaderValue("Bearer", _store.State.AccessToken);
    }

    public async Task<LoginResponse> LoginAsync(string username, string password, CancellationToken ct = default)
    {
        var res = await _http.PostAsJsonAsync("auth/login", new LoginRequest(username, password), JsonOpts, ct);
        res.EnsureSuccessStatusCode();
        return (await res.Content.ReadFromJsonAsync<LoginResponse>(JsonOpts, ct))!;
    }

    public async Task<bool> TryRefreshSessionAsync(CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(_store.State.RefreshToken)) return false;
        var res = await _http.PostAsJsonAsync("auth/refresh", new { refreshToken = _store.State.RefreshToken }, JsonOpts, ct);
        if (!res.IsSuccessStatusCode) return false;
        var refreshed = await res.Content.ReadFromJsonAsync<LoginResponse>(JsonOpts, ct);
        if (refreshed == null) return false;
        _store.State.AccessToken = refreshed.AccessToken;
        _store.State.RefreshToken = refreshed.RefreshToken;
        _store.State.Username = refreshed.User.Username;
        _store.State.VpnPassword = refreshed.User.VpnPassword;
        _store.Save();
        return true;
    }

    public async Task<List<ServerNode>> GetServersAsync(CancellationToken ct = default)
    {
        ApplyAuth();
        var res = await _http.GetAsync("servers", ct);
        res.EnsureSuccessStatusCode();
        return (await res.Content.ReadFromJsonAsync<List<ServerNode>>(JsonOpts, ct)) ?? new();
    }

    public async Task<WireGuardPeerConfig> RegisterWireGuardAsync(
        string serverId,
        string publicKey,
        CancellationToken ct = default)
    {
        ApplyAuth();
        var req = new WireGuardRegisterRequest(
            serverId,
            _store.GetOrCreateDeviceId(),
            Environment.MachineName,
            "windows",
            publicKey);
        var res = await _http.PostAsJsonAsync("devices/wireguard/register", req, JsonOpts, ct);
        res.EnsureSuccessStatusCode();
        return (await res.Content.ReadFromJsonAsync<WireGuardPeerConfig>(JsonOpts, ct))!;
    }

    public async Task<Ikev2ProfileResponse> GetIkev2ProfileAsync(string serverId, CancellationToken ct = default)
    {
        ApplyAuth();
        return (await _http.GetFromJsonAsync<Ikev2ProfileResponse>($"servers/{serverId}/profiles/ikev2", JsonOpts, ct))!;
    }

    public async Task<OpenVpnProfileResponse> GetOpenVpnProfileAsync(string serverId, string transport, CancellationToken ct = default)
    {
        ApplyAuth();
        return (await _http.GetFromJsonAsync<OpenVpnProfileResponse>($"servers/{serverId}/profiles/openvpn?transport={transport}", JsonOpts, ct))!;
    }

    public async Task<OpenConnectProfileResponse> GetOpenConnectProfileAsync(string serverId, CancellationToken ct = default)
    {
        ApplyAuth();
        return (await _http.GetFromJsonAsync<OpenConnectProfileResponse>($"servers/{serverId}/profiles/openconnect", JsonOpts, ct))!;
    }
}
