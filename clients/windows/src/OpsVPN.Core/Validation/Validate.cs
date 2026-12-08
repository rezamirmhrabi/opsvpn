using System.Net;
using System.Net.Sockets;
using System.Text.RegularExpressions;
using OpsVPN.Core.Vpn;

namespace OpsVPN.Core.Validation;

/// <summary>
/// Strict checks for every value that reaches a command line, a config file or a
/// firewall rule. The service runs as SYSTEM: anything it accepts from the app (or
/// the app accepts from the network) must have exactly the expected shape.
/// </summary>
public static partial class Validate
{
    [GeneratedRegex("^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$")]
    private static partial Regex HostRe();

    [GeneratedRegex("^[A-Za-z0-9._-]{1,64}$")]
    private static partial Regex IdRe();

    [GeneratedRegex("^[A-Za-z0-9._-]{3,32}$")]
    private static partial Regex UserRe();

    [GeneratedRegex("^[A-Za-z0-9+/]{42}[AEIMQUYcgkosw480]=$")]
    private static partial Regex WgKeyRe();

    public static bool IsHost(string? s) => s is not null && HostRe().IsMatch(s);
    public static bool IsId(string? s) => s is not null && IdRe().IsMatch(s);
    public static bool IsUsername(string? s) => s is not null && UserRe().IsMatch(s);

    /// <summary>VPN passwords: printable, no quotes/newlines that could break a tool's argument or prompt.</summary>
    public static bool IsPassword(string? s) =>
        s is { Length: >= 1 and <= 128 } && s.All(c => c >= 0x20 && c != 0x7f && c != '"' && c != '\\');

    public static bool IsWgKey(string? s) => s is not null && WgKeyRe().IsMatch(s) && Convert.FromBase64String(s).Length == 32;

    public static bool IsIpv4(string? s) =>
        s is not null && IPAddress.TryParse(s, out var ip) && ip.AddressFamily == AddressFamily.InterNetwork && ip.ToString() == s;

    public static bool IsPublicIpv4(string? s)
    {
        if (!IsIpv4(s)) return false;
        var b = IPAddress.Parse(s!).GetAddressBytes();
        return !(b[0] is 0 or 10 or 127 || b[0] >= 224 || (b[0] == 169 && b[1] == 254) || (b[0] == 172 && b[1] is >= 16 and <= 31)
                 || (b[0] == 192 && b[1] == 168) || (b[0] == 100 && b[1] is >= 64 and <= 127));
    }

    /// <summary>"10.8.0.2/32" (IPv4 with prefix).</summary>
    public static bool IsIpv4Cidr(string? s)
    {
        if (s is null) return false;
        var parts = s.Split('/');
        return parts.Length == 2 && IsIpv4(parts[0]) && int.TryParse(parts[1], out var p) && p is >= 0 and <= 32 && parts[1] == p.ToString();
    }

    public static bool IsPort(int p) => p is > 0 and < 65536;

    /// <summary>Throws ArgumentException unless the request is well-formed for its protocol.</summary>
    public static void ConnectRequest(ConnectRequest r)
    {
        Require(IsId(r.ServerId), "server id");
        Require(IsHost(r.ServerHost), "server host");
        Require(r.ServerName is { Length: > 0 and <= 80 } && !r.ServerName.Any(char.IsControl), "server name");
        Require(r.Dns is null || IsIpv4(r.Dns), "dns");
        switch (r.Protocol)
        {
            case VpnProtocolKind.WireGuard:
                Require(IsWgKey(r.WgPrivateKey) && IsWgKey(r.WgPeerPublicKey), "wireguard keys");
                Require(r.WgPresharedKey is null || IsWgKey(r.WgPresharedKey), "wireguard preshared key");
                Require(IsIpv4Cidr(r.WgAddress), "wireguard address");
                Require(IsPort(r.WgEndpointPort), "wireguard port");
                Require(r.WgMtu is >= 1280 and <= 1500 && r.WgKeepalive is >= 0 and <= 600, "wireguard mtu/keepalive");
                break;
            case VpnProtocolKind.OpenVpnUdp or VpnProtocolKind.OpenVpnTcp:
                Require(IsUsername(r.Username) && IsPassword(r.Password), "credentials");
                Require(r.OvpnProfile is { Length: > 0 and <= 64 * 1024 }, "openvpn profile");
                break;
            case VpnProtocolKind.OpenConnect or VpnProtocolKind.Ikev2:
                Require(IsUsername(r.Username) && IsPassword(r.Password), "credentials");
                break;
            default:
                throw new ArgumentException("protocol");
        }
    }

    private static void Require(bool ok, string what)
    {
        if (!ok) throw new ArgumentException($"Invalid {what}");
    }
}
