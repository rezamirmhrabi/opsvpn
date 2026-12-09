using OpsVPN.Core.Vpn;

namespace OpsVPN.Tests;

public class KillSwitchTests
{
    private static string Arg(string[] rule, string name) => rule.Single(a => a.StartsWith(name + "="))[(name.Length + 1)..];

    private static bool InRanges(string list, string ip)
    {
        static ulong V(string s) { var b = System.Net.IPAddress.Parse(s).GetAddressBytes(); return (ulong)b[0] << 24 | (ulong)b[1] << 16 | (ulong)b[2] << 8 | b[3]; }
        var x = V(ip);
        return list.Split(',').Any(r => r.Contains('-') ? V(r.Split('-')[0]) <= x && x <= V(r.Split('-')[1]) : V(r) == x);
    }

    [Fact]
    public void BlocksEverythingExceptServerTunnelAndLan()
    {
        var rules = KillSwitchRules.Build(["203.0.113.10"], "10.66.0.7", bypassLan: true, []);
        var v4 = rules.Single(r => r.Contains("name=OpsVPN Kill Switch IPv4"));
        Assert.Contains("action=block", v4);
        Assert.Contains("dir=out", v4);
        var remote = Arg(v4, "remoteip");
        Assert.True(InRanges(remote, "8.8.8.8"));
        Assert.True(InRanges(remote, "203.0.113.9"));
        Assert.False(InRanges(remote, "203.0.113.10"));  // the VPN server
        Assert.False(InRanges(remote, "192.168.1.1"));   // LAN bypass
        Assert.False(InRanges(remote, "127.0.0.1"));
        var local = Arg(v4, "localip");
        Assert.False(InRanges(local, "10.66.0.7"));       // traffic from the tunnel is not blocked
        Assert.True(InRanges(local, "192.168.1.50"));
        Assert.Contains(rules, r => r.Contains("remoteport=53") && r.Contains("protocol=UDP"));
        Assert.Contains(rules, r => r.Contains("name=OpsVPN Kill Switch IPv6"));
    }

    [Fact]
    public void WithoutLanBypassOnlyGatewayStaysReachable()
    {
        var rules = KillSwitchRules.Build(["203.0.113.10"], null, bypassLan: false, ["192.168.1.1", "8.8.8.8", "bad"]);
        var v4 = rules.Single(r => r.Contains("name=OpsVPN Kill Switch IPv4"));
        Assert.Equal("any", Arg(v4, "localip"));
        var remote = Arg(v4, "remoteip");
        Assert.False(InRanges(remote, "192.168.1.1"));
        Assert.True(InRanges(remote, "192.168.1.2"));
        Assert.True(InRanges(remote, "8.8.8.8")); // public "gateway" values are ignored
        var dns = rules.Single(r => r.Contains("name=OpsVPN Kill Switch DNS-UDP"));
        Assert.Equal("192.168.1.1/32", Arg(dns, "remoteip"));
    }

    [Fact]
    public void DnsGuardBlocksPort53OutsideTheTunnel()
    {
        var rules = KillSwitchRules.BuildDnsGuard("10.8.0.6");
        Assert.Equal(2, rules.Count);
        Assert.All(rules, r => Assert.Contains("remoteport=53", r));
        Assert.All(rules, r => Assert.False(InRanges(Arg(r, "localip"), "10.8.0.6")));
        Assert.All(rules, r => Assert.True(InRanges(Arg(r, "remoteip"), "1.1.1.1")));
        Assert.All(rules, r => Assert.False(InRanges(Arg(r, "remoteip"), "127.0.0.1")));
    }

    [Fact]
    public void RejectsBadInput()
    {
        Assert.Throws<ArgumentException>(() => KillSwitchRules.Build([], null, true, []));
        Assert.Throws<ArgumentException>(() => KillSwitchRules.Build(["1.2.3.4 action=allow"], null, true, []));
        Assert.Throws<ArgumentException>(() => KillSwitchRules.Build(["1.2.3.4"], "x", true, []));
    }
}
