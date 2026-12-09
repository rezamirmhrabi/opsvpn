using System.Text;
using System.Text.RegularExpressions;
using OpsVPN.Core.Validation;

namespace OpsVPN.Core.Vpn;

/// <summary>Builds and filters tunnel configs. Pure functions, unit-tested on any OS.</summary>
public static partial class TunnelConfigs
{
    /// <summary>Private IPv4 ranges kept off the tunnel when "bypass local network" is on.</summary>
    public static readonly string[] LanRanges = ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "169.254.0.0/16"];

    /// <summary>
    /// 0.0.0.0/0 minus the given ranges, as a minimal CIDR list (WireGuard has no
    /// "exclude" option, so the allowed set is computed instead).
    /// </summary>
    public static List<string> Ipv4Except(IEnumerable<string> excluded)
    {
        var ex = excluded.Select(ParseCidr).ToList();
        var result = new List<string>();
        void Split(uint net, int prefix)
        {
            var size = prefix == 0 ? 0x1_0000_0000UL : 1UL << (32 - prefix);
            var end = net + size - 1;
            var overlaps = ex.Where(e => e.Start <= end && e.End >= net).ToList();
            if (overlaps.Count == 0) { result.Add($"{ToIp(net)}/{prefix}"); return; }
            if (overlaps.Any(e => e.Start <= net && e.End >= end)) return; // fully excluded
            Split(net, prefix + 1);
            Split((uint)(net + size / 2), prefix + 1);
        }
        Split(0, 0);
        return result;
    }

    private static (ulong Start, ulong End) ParseCidr(string cidr)
    {
        var parts = cidr.Split('/');
        var b = System.Net.IPAddress.Parse(parts[0]).GetAddressBytes();
        var ip = (ulong)((uint)b[0] << 24 | (uint)b[1] << 16 | (uint)b[2] << 8 | b[3]);
        var prefix = int.Parse(parts[1]);
        var size = prefix == 0 ? 0x1_0000_0000UL : 1UL << (32 - prefix);
        var start = ip & ~(size - 1) & 0xFFFF_FFFF;
        return (start, start + size - 1);
    }

    private static string ToIp(ulong v) => $"{(v >> 24) & 255}.{(v >> 16) & 255}.{(v >> 8) & 255}.{v & 255}";

    /// <summary>
    /// wg-quick style config from validated fields only. <paramref name="endpointIp"/> pins
    /// the server address the kill switch allows (no DNS lookups while reconnecting).
    /// </summary>
    public static string WireGuard(ConnectRequest r, string? endpointIp = null)
    {
        Validate.ConnectRequest(r);
        if (endpointIp is not null && !Validate.IsIpv4(endpointIp)) throw new ArgumentException("endpoint ip");
        var allowed = r.BypassLan ? Ipv4Except(LanRanges) : ["0.0.0.0/0"];
        // IPv6 goes into the tunnel (the node drops it) instead of leaking around it. With LAN
        // bypass only global IPv6 is routed: a "::/0" makes WireGuard for Windows turn on its
        // own block-everything firewall, which would cut the local network off.
        allowed.Add(r.BypassLan ? "2000::/3" : "::/0");
        var sb = new StringBuilder();
        sb.Append("[Interface]\n");
        sb.Append($"PrivateKey = {r.WgPrivateKey}\n");
        sb.Append($"Address = {r.WgAddress}\n");
        if (r.Dns is not null) sb.Append($"DNS = {r.Dns}\n");
        sb.Append($"MTU = {r.WgMtu}\n\n");
        sb.Append("[Peer]\n");
        sb.Append($"PublicKey = {r.WgPeerPublicKey}\n");
        if (r.WgPresharedKey is not null) sb.Append($"PresharedKey = {r.WgPresharedKey}\n");
        sb.Append($"Endpoint = {endpointIp ?? r.ServerHost}:{r.WgEndpointPort}\n");
        sb.Append($"AllowedIPs = {string.Join(", ", allowed)}\n");
        if (r.WgKeepalive > 0) sb.Append($"PersistentKeepalive = {r.WgKeepalive}\n");
        return sb.ToString();
    }

    // ------------------------------------------------------------------ OpenVPN

    /// <summary>
    /// Directives a client profile may contain. Everything else is dropped, in
    /// particular anything that runs programs or touches files (up, down,
    /// script-security, plugin, tls-verify, auth-user-pass-verify, route-up,
    /// ipchange, config, cd, log, management, ...). The profile comes from the
    /// network and openvpn.exe runs as SYSTEM.
    /// </summary>
    private static readonly HashSet<string> AllowedDirectives = new(StringComparer.OrdinalIgnoreCase)
    {
        "client", "dev", "dev-type", "proto", "remote", "resolv-retry", "nobind", "persist-key", "persist-tun",
        "remote-cert-tls", "verify-x509-name", "auth", "cipher", "data-ciphers", "data-ciphers-fallback", "ncp-ciphers",
        "tls-client", "tls-version-min", "tls-cipher", "tls-ciphersuites", "key-direction", "verb", "mute",
        "auth-nocache", "auth-retry", "reneg-sec", "connect-retry", "connect-retry-max", "connect-timeout",
        "server-poll-timeout", "hand-window", "explicit-exit-notify", "sndbuf", "rcvbuf", "fast-io",
        "mssfix", "tun-mtu", "fragment", "keepalive", "ping", "ping-restart", "float", "allow-compression",
        "remote-random", "setenv", "redirect-gateway", "block-outside-dns",
    };

    private static readonly HashSet<string> AllowedBlocks = new(StringComparer.OrdinalIgnoreCase)
    {
        "ca", "cert", "key", "tls-auth", "tls-crypt", "tls-crypt-v2", "extra-certs",
    };

    [GeneratedRegex("^<(/?)([A-Za-z0-9-]+)>$")]
    private static partial Regex BlockTagRe();

    [GeneratedRegex("^[A-Za-z0-9 .:_+/=,@-]*$")]
    private static partial Regex SafeArgsRe();

    /// <summary>
    /// Filters a profile from the API to the allow-list, keeps only remotes on
    /// <paramref name="expectedHost"/> (rewritten to <paramref name="remoteIp"/> when given,
    /// so reconnecting needs no DNS), and appends the options the service relies on.
    /// </summary>
    public static string SanitizeOpenVpn(string profile, string expectedHost, bool bypassLan, string? remoteIp = null)
    {
        if (!Validate.IsHost(expectedHost)) throw new ArgumentException("host");
        if (remoteIp is not null && !Validate.IsIpv4(remoteIp)) throw new ArgumentException("remote ip");
        var outLines = new List<string>();
        string? block = null;
        var remotes = 0;
        foreach (var raw in profile.Replace("\r\n", "\n").Split('\n'))
        {
            var line = raw.Trim();
            var tag = BlockTagRe().Match(line);
            if (block is not null)
            {
                if (tag.Success && tag.Groups[1].Value == "/" && string.Equals(tag.Groups[2].Value, block, StringComparison.OrdinalIgnoreCase))
                {
                    outLines.Add($"</{block}>");
                    block = null;
                }
                else if (line.Length > 0)
                {
                    if (!SafeArgsRe().IsMatch(line.Replace("-----", ""))) throw new InvalidDataException("Bad inline block");
                    outLines.Add(line);
                }
                continue;
            }
            if (tag.Success && tag.Groups[1].Value == "")
            {
                var name = tag.Groups[2].Value.ToLowerInvariant();
                if (!AllowedBlocks.Contains(name)) throw new InvalidDataException($"Inline <{name}> not allowed");
                block = name;
                outLines.Add($"<{name}>");
                continue;
            }
            if (line.Length == 0 || line[0] is '#' or ';') continue;
            var parts = line.Split(' ', StringSplitOptions.RemoveEmptyEntries);
            var directive = parts[0].ToLowerInvariant();
            if (!AllowedDirectives.Contains(directive)) continue;
            if (!SafeArgsRe().IsMatch(line)) continue;
            if (directive == "setenv" && !(parts.Length == 3 && parts[1] is "CLIENT_CERT" or "opt")) continue;
            if (directive == "remote")
            {
                // Only the server the user picked: the kill switch allows exactly its address.
                if (parts.Length < 2 || !string.Equals(parts[1], expectedHost, StringComparison.OrdinalIgnoreCase)) continue;
                if (parts.Length >= 3 && !(int.TryParse(parts[2], out var port) && Validate.IsPort(port))) continue;
                remotes++;
                if (remoteIp is not null) parts[1] = remoteIp;
            }
            outLines.Add(string.Join(' ', parts));
        }
        if (block is not null) throw new InvalidDataException("Unterminated inline block");
        if (remotes == 0) throw new InvalidDataException("Profile has no remote for the selected server");

        // Options the service depends on (appended last so they win):
        outLines.Add("auth-user-pass");          // asked over the management interface, never written to disk
        outLines.Add("auth-nocache");
        outLines.Add("script-security 1");       // never run external programs
        outLines.Add("block-outside-dns");       // Windows DNS leak protection
        outLines.Add("redirect-gateway def1");
        outLines.Add("pull-filter ignore \"route-method\"");
        if (bypassLan)
        {
            outLines.Add("route 10.0.0.0 255.0.0.0 net_gateway");
            outLines.Add("route 172.16.0.0 255.240.0.0 net_gateway");
            outLines.Add("route 192.168.0.0 255.255.0.0 net_gateway");
        }
        return string.Join("\r\n", outLines) + "\r\n";
    }
}
