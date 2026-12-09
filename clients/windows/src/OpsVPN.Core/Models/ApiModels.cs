using System.Text.Json.Serialization;
using OpsVPN.Core.Validation;

namespace OpsVPN.Core.Models;

public sealed record AuthUser
{
    public string? Id { get; init; }
    public string Username { get; init; } = "";
    public int? MaxDevices { get; init; }
    public string VpnPassword { get; init; } = "";
}

public sealed record AuthResponse
{
    public string AccessToken { get; init; } = "";
    public string? RefreshToken { get; init; }
    public AuthUser User { get; init; } = new();
}

public sealed record MeResponse
{
    public string? Username { get; init; }
    public int? MaxDevices { get; init; }
    public string? AccountExpiresAt { get; init; }
    public string? CreatedAt { get; init; }
    public string? VpnPassword { get; init; }
}

public sealed record AccountDevice
{
    public string DeviceId { get; init; } = "";
    public string? Name { get; init; }
    public string? Platform { get; init; }
    public string? LastSeen { get; init; }
    public bool Current { get; init; }
}

public sealed record DevicesResponse
{
    public List<AccountDevice?>? Devices { get; init; }
    public int? MaxDevices { get; init; }
}

public sealed record ServerEndpoints
{
    public PortInfo? Wireguard { get; init; }
    public OvpnPorts? Openvpn { get; init; }
    public PortInfo? Openconnect { get; init; }

    public sealed record PortInfo { public int Port { get; init; } }
    public sealed record OvpnPorts { public int UdpPort { get; init; } public int TcpPort { get; init; } }
}

public sealed record ServerNode
{
    public string Id { get; init; } = "";
    public string Name { get; init; } = "";
    public string CountryCode { get; init; } = "";
    public string City { get; init; } = "";
    public string Domain { get; init; } = "";
    public string? PublicIp { get; init; }
    public int ProxyPort { get; init; } = 9444;
    public List<string> Protocols { get; init; } = [];
    public string? Dns { get; init; }
    public int Load { get; init; }
    public ServerEndpoints? Endpoints { get; init; }

    /// <summary>Keeps only well-formed entries: the list comes from the network and its values reach configs and firewall rules.</summary>
    public static List<ServerNode> Sanitize(IEnumerable<ServerNode?>? list)
    {
        var seen = new HashSet<string>();
        var result = new List<ServerNode>();
        foreach (var s in list ?? [])
        {
            if (s is null || !Validate.IsId(s.Id) || !Validate.IsHost(s.Domain) || !seen.Add(s.Id)) continue;
            var cc = (s.CountryCode ?? "").Trim().ToUpperInvariant();
            result.Add(s with
            {
                Name = Clean(s.Name, 80) is { Length: > 0 } n ? n : s.Domain,
                City = Clean(s.City, 80),
                CountryCode = cc.Length == 2 && cc.All(char.IsAsciiLetterUpper) ? cc : "",
                PublicIp = Validate.IsPublicIpv4(s.PublicIp) ? s.PublicIp : null,
                ProxyPort = Validate.IsPort(s.ProxyPort) ? s.ProxyPort : 9444,
                Dns = Validate.IsIpv4(s.Dns) ? s.Dns : null,
                Load = Math.Clamp(s.Load, 0, 100),
                Protocols = (s.Protocols ?? []).Where(p => p is "wireguard" or "ikev2" or "openvpn" or "openconnect").Distinct().ToList(),
            });
            if (result.Count >= 500) break;
        }
        return result;
    }

    private static string Clean(string? s, int max)
    {
        var t = new string((s ?? "").Where(c => !char.IsControl(c)).ToArray()).Trim();
        return t.Length > max ? t[..max] : t;
    }

    public int WireGuardPort => Endpoints?.Wireguard?.Port is int p && Validate.IsPort(p) ? p : 51820;
}

public sealed record WireGuardRegisterRequest(string ServerId, string DeviceId, string DeviceName, string Platform, string PublicKey);

public sealed record WireGuardPeerConfig
{
    public string? Label { get; init; }
    public string AssignedIp { get; init; } = "";
    public string ServerPublicKey { get; init; } = "";
    public string? PresharedKey { get; init; }
    public string Endpoint { get; init; } = "";
    public string? Dns { get; init; }
    public int Mtu { get; init; } = 1420;
    public int PersistentKeepalive { get; init; } = 25;

    /// <summary>The port part of "host:port".</summary>
    public int EndpointPort => int.TryParse(Endpoint.Split(':').LastOrDefault(), out var p) && Validate.IsPort(p) ? p : 0;
}

public sealed record OpenVpnProfileResponse
{
    public string? Transport { get; init; }
    public int Port { get; init; }
    public string? Dns { get; init; }
    public string OvpnProfile { get; init; } = "";
}

public sealed record PanelConfig
{
    public bool SignupEnabled { get; init; } = true;
    public int TrialDays { get; init; }
    public ProviderInfo? Google { get; init; }
    public ProviderInfo? Apple { get; init; }

    public sealed record ProviderInfo
    {
        public bool Enabled { get; init; }
        [JsonPropertyName("serverClientId")] public string? ClientId { get; init; }
    }
}

/// <summary>Credentials the panel returns after sign-up or social sign-in.</summary>
public sealed record PanelCredentials
{
    public string Username { get; init; } = "";
    public string Password { get; init; } = "";
}
