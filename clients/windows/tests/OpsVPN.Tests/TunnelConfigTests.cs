using OpsVPN.Core.Vpn;

namespace OpsVPN.Tests;

public class TunnelConfigTests
{
    private const string Key = "yAnz5TF+lXXJte14tji3zlMNq+hd2rYUIgJBgB3fBmk=";

    private static ConnectRequest Wg(bool bypassLan = true) => new()
    {
        Protocol = VpnProtocolKind.WireGuard, ServerId = "de1", ServerName = "Germany", ServerHost = "opsvpn.tech",
        WgPrivateKey = Key, WgPeerPublicKey = Key, WgAddress = "10.66.0.7/32", WgEndpointPort = 51820, Dns = "10.66.0.1",
        BypassLan = bypassLan,
    };

    [Fact]
    public void WireGuardConfigHasNoScriptsAndPinsEndpoint()
    {
        var conf = TunnelConfigs.WireGuard(Wg());
        Assert.Contains("Endpoint = opsvpn.tech:51820", conf);
        Assert.DoesNotContain("PostUp", conf);
        Assert.DoesNotContain("PreUp", conf);
        Assert.Contains("2000::/3", conf);
        Assert.DoesNotContain("/0", conf); // LAN bypass: no default route, so WireGuard's own firewall stays off
        var full = TunnelConfigs.WireGuard(Wg(bypassLan: false));
        Assert.Contains("0.0.0.0/0", full);
        Assert.Contains("::/0", full);
    }

    [Fact]
    public void Ipv4ExceptCoversEverythingButTheExcludedRanges()
    {
        var list = TunnelConfigs.Ipv4Except(TunnelConfigs.LanRanges);
        static (ulong, ulong) R(string c)
        {
            var p = c.Split('/');
            var b = System.Net.IPAddress.Parse(p[0]).GetAddressBytes();
            ulong ip = (ulong)b[0] << 24 | (ulong)b[1] << 16 | (ulong)b[2] << 8 | b[3];
            var size = 1UL << (32 - int.Parse(p[1]));
            return (ip, ip + size - 1);
        }
        var included = list.Select(R).OrderBy(r => r.Item1).ToList();
        var excluded = TunnelConfigs.LanRanges.Select(R).ToList();
        ulong total = 0; foreach (var r in included.Concat(excluded)) total += r.Item2 - r.Item1 + 1;
        Assert.Equal(0x1_0000_0000UL, total);
        foreach (var (s, e) in included)
            Assert.DoesNotContain(excluded, x => x.Item1 <= e && x.Item2 >= s);
        Assert.Contains("8.0.0.0/7", list);
    }

    private const string ServerProfile = """
        client
        dev tun
        proto udp
        remote opsvpn.tech 1194
        resolv-retry infinite
        nobind
        persist-key
        persist-tun
        remote-cert-tls server
        auth-user-pass
        auth-nocache
        data-ciphers AES-256-GCM:CHACHA20-POLY1305:AES-128-GCM
        auth SHA256
        verb 3
        <ca>
        -----BEGIN CERTIFICATE-----
        MIIBszCCAVmgAwIBAgIUQ+abc/def==
        -----END CERTIFICATE-----
        </ca>
        <tls-crypt>
        -----BEGIN OpenVPN Static key V1-----
        0123456789abcdef
        -----END OpenVPN Static key V1-----
        </tls-crypt>
        """;

    [Fact]
    public void OpenVpnServerProfileSurvives()
    {
        var p = TunnelConfigs.SanitizeOpenVpn(ServerProfile, "opsvpn.tech", bypassLan: true);
        Assert.Contains("remote opsvpn.tech 1194", p);
        Assert.Contains("<ca>", p);
        Assert.Contains("-----BEGIN CERTIFICATE-----", p);
        Assert.Contains("</tls-crypt>", p);
        Assert.Contains("script-security 1", p);
        Assert.Contains("block-outside-dns", p);
        Assert.Contains("route 192.168.0.0 255.255.0.0 net_gateway", p);
    }

    [Fact]
    public void PinnedAddresses()
    {
        Assert.Contains("remote 203.0.113.10 1194", TunnelConfigs.SanitizeOpenVpn(ServerProfile, "opsvpn.tech", false, "203.0.113.10"));
        Assert.Contains("Endpoint = 203.0.113.10:51820", TunnelConfigs.WireGuard(Wg(), "203.0.113.10"));
        Assert.Throws<ArgumentException>(() => TunnelConfigs.WireGuard(Wg(), "1.2.3.4\nPostUp = calc"));
    }

    [Theory]
    [InlineData("up \"C:\\\\evil.bat\"")]
    [InlineData("script-security 2")]
    [InlineData("plugin evil.dll")]
    [InlineData("route-up calc.exe")]
    [InlineData("tls-verify calc.exe")]
    [InlineData("management 0.0.0.0 1234")]
    [InlineData("log C:\\Windows\\System32\\drivers\\etc\\hosts")]
    [InlineData("config other.ovpn")]
    [InlineData("remote evil.example.com 1194")]
    public void OpenVpnDangerousDirectivesAreDropped(string line)
    {
        var p = TunnelConfigs.SanitizeOpenVpn(ServerProfile + "\n" + line + "\n", "opsvpn.tech", bypassLan: false);
        Assert.DoesNotContain(line, p);
        Assert.Equal(1, p.Split("\r\n").Count(l => l.StartsWith("remote ")));
    }

    [Fact]
    public void OpenVpnRejectsUnknownBlocksAndNeedsTheServer()
    {
        Assert.Throws<InvalidDataException>(() => TunnelConfigs.SanitizeOpenVpn(ServerProfile + "\n<connection>\nremote x 1\n</connection>\n", "opsvpn.tech", false));
        Assert.Throws<InvalidDataException>(() => TunnelConfigs.SanitizeOpenVpn(ServerProfile, "other.example.com", false));
        Assert.Throws<InvalidDataException>(() => TunnelConfigs.SanitizeOpenVpn("client\n<ca>\nabc\n", "opsvpn.tech", false));
    }
}
