using System.Net;
using OpsVPN.Core.Validation;

namespace OpsVPN.Core.Vpn;

/// <summary>
/// Windows Firewall rules for the kill switch, as netsh argument lists.
///
/// Windows Firewall applies block rules before allow rules (whatever program added
/// them), so instead of changing the default policy we add BLOCK rules that match
/// "everything that is not VPN traffic":
///   • source address is not the tunnel address, AND
///   • destination is not the VPN server (and not the LAN, if LAN bypass is on).
/// Traffic from the tunnel address leaves through the tunnel; the VPN programs only
/// talk to the server. The rules are persistent, so the PC stays blocked (fails
/// closed) even if the service crashes, until the user disconnects.
/// </summary>
public static class KillSwitchRules
{
    public const string Prefix = "OpsVPN Kill Switch";
    public const string Group = "OpsVPN";

    /// <param name="serverIps">IPv4 addresses of the VPN server (resolved by the service).</param>
    /// <param name="tunnelIp">The tunnel's local IPv4 address, or null while connecting.</param>
    /// <param name="bypassLan">Keep private networks reachable (except DNS on them).</param>
    /// <param name="localInfra">Default gateways and DHCP servers, kept reachable when LAN bypass is off.</param>
    public static List<string[]> Build(IReadOnlyCollection<string> serverIps, string? tunnelIp, bool bypassLan, IReadOnlyCollection<string> localInfra)
    {
        if (serverIps.Count == 0 || serverIps.Any(ip => !Validate.IsIpv4(ip))) throw new ArgumentException("server ips");
        if (tunnelIp is not null && !Validate.IsIpv4(tunnelIp)) throw new ArgumentException("tunnel ip");
        var infra = localInfra.Where(Validate.IsIpv4).Where(ip => !Validate.IsPublicIpv4(ip)).Distinct().ToList();

        var allowedRemote = new List<string>(serverIps.Select(ip => ip + "/32"))
        {
            "127.0.0.0/8",          // loopback
            "255.255.255.255/32",   // DHCP / broadcast
            "224.0.0.0/4",          // multicast stays on the local link
        };
        if (bypassLan) allowedRemote.AddRange(TunnelConfigs.LanRanges);
        else allowedRemote.AddRange(infra.Select(ip => ip + "/32"));

        var blockedRemote = TunnelConfigs.Ipv4Except(allowedRemote);
        var localNotTunnel = tunnelIp is null ? "any" : Ranges(TunnelConfigs.Ipv4Except([tunnelIp + "/32"]));

        var rules = new List<string[]>
        {
            Rule("IPv4", "any", localNotTunnel, Ranges(blockedRemote), null),
            // The node gives no IPv6: block global and unique-local IPv6 (link-local stays for neighbour discovery).
            Rule("IPv6", "any", "any", "2000::/3,fc00::/7", null),
        };
        // DNS on the local network would bypass the VPN's resolver: block it (except from the tunnel).
        var lanDns = bypassLan ? string.Join(',', TunnelConfigs.LanRanges) : (infra.Count > 0 ? string.Join(',', infra.Select(ip => ip + "/32")) : null);
        if (lanDns is not null)
        {
            rules.Add(Rule("DNS-UDP", "UDP", localNotTunnel, lanDns, "53"));
            rules.Add(Rule("DNS-TCP", "TCP", localNotTunnel, lanDns, "53"));
        }
        return rules;
    }

    /// <summary>
    /// DNS leak guard used when the kill switch is off: blocks port 53 unless it comes
    /// from the tunnel (Windows otherwise asks every adapter's DNS server).
    /// </summary>
    public static List<string[]> BuildDnsGuard(string tunnelIp)
    {
        if (!Validate.IsIpv4(tunnelIp)) throw new ArgumentException("tunnel ip");
        var notTunnel = Ranges(TunnelConfigs.Ipv4Except([tunnelIp + "/32"]));
        var notLoopback = Ranges(TunnelConfigs.Ipv4Except(["127.0.0.0/8"]));
        return
        [
            Rule("DNS-Guard-UDP", "UDP", notTunnel, notLoopback, "53"),
            Rule("DNS-Guard-TCP", "TCP", notTunnel, notLoopback, "53"),
        ];
    }

    public static string[] DeleteAll() => ["advfirewall", "firewall", "delete", "rule", $"name=all", $"group={Group}"];

    private static string[] Rule(string suffix, string protocol, string localIp, string remoteIp, string? remotePort)
    {
        var args = new List<string>
        {
            "advfirewall", "firewall", "add", "rule",
            $"name={Prefix} {suffix}", $"group={Group}", "dir=out", "action=block", "enable=yes", "profile=any",
            $"protocol={protocol}", $"localip={localIp}", $"remoteip={remoteIp}",
            "description=Blocks traffic outside the VPN while the OpsVPN kill switch is on.",
        };
        if (remotePort is not null) args.Add($"remoteport={remotePort}");
        return args.ToArray();
    }

    /// <summary>CIDR blocks → merged "a.b.c.d-e.f.g.h" ranges (fewer, shorter netsh arguments).</summary>
    private static string Ranges(IEnumerable<string> cidrs)
    {
        var spans = cidrs.Select(c =>
        {
            var p = c.Split('/');
            var b = IPAddress.Parse(p[0]).GetAddressBytes();
            ulong start = (ulong)b[0] << 24 | (ulong)b[1] << 16 | (ulong)b[2] << 8 | b[3];
            return (Start: start, End: start + (1UL << (32 - int.Parse(p[1]))) - 1);
        }).OrderBy(s => s.Start).ToList();
        var merged = new List<(ulong Start, ulong End)>();
        foreach (var s in spans)
        {
            if (merged.Count > 0 && merged[^1].End + 1 >= s.Start) merged[^1] = (merged[^1].Start, Math.Max(merged[^1].End, s.End));
            else merged.Add(s);
        }
        static string Ip(ulong v) => $"{(v >> 24) & 255}.{(v >> 16) & 255}.{(v >> 8) & 255}.{v & 255}";
        return string.Join(',', merged.Select(m => m.Start == m.End ? Ip(m.Start) : $"{Ip(m.Start)}-{Ip(m.End)}"));
    }
}
