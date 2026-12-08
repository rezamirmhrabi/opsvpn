using OpsVPN.Core.Validation;
using OpsVPN.Core.Vpn;

namespace OpsVPN.Tests;

public class ValidateTests
{
    [Theory]
    [InlineData("opsvpn.tech", true)]
    [InlineData("de1.opsvpn.tech", true)]
    [InlineData("OPSVPN.tech", false)]
    [InlineData("opsvpn.tech; calc.exe", false)]
    [InlineData("opsvpn.tech'", false)]
    [InlineData("-bad.example.com", false)]
    [InlineData("1.2.3.4", false)]
    [InlineData("localhost", false)]
    [InlineData("a b.com", false)]
    [InlineData("", false)]
    [InlineData(null, false)]
    public void Host(string? host, bool ok) => Assert.Equal(ok, Validate.IsHost(host));

    [Theory]
    [InlineData("8.8.8.8", true)]
    [InlineData("10.0.0.1", false)]
    [InlineData("192.168.1.1", false)]
    [InlineData("127.0.0.1", false)]
    [InlineData("100.64.0.1", false)]
    [InlineData("08.8.8.8", false)]
    [InlineData("::1", false)]
    public void PublicIpv4(string ip, bool ok) => Assert.Equal(ok, Validate.IsPublicIpv4(ip));

    [Theory]
    [InlineData("10.8.0.2/32", true)]
    [InlineData("10.8.0.2/33", false)]
    [InlineData("10.8.0.2/032", false)]
    [InlineData("10.8.0.2", false)]
    [InlineData("10.8.0.2/32\nPostUp = calc", false)]
    public void Cidr(string s, bool ok) => Assert.Equal(ok, Validate.IsIpv4Cidr(s));

    [Fact]
    public void WireGuardKey()
    {
        Assert.True(Validate.IsWgKey("yAnz5TF+lXXJte14tji3zlMNq+hd2rYUIgJBgB3fBmk="));
        Assert.False(Validate.IsWgKey("yAnz5TF+lXXJte14tji3zlMNq+hd2rYUIgJBgB3fBmk=\nPostUp=x"));
        Assert.False(Validate.IsWgKey("short="));
    }

    [Theory]
    [InlineData("normalPass123", true)]
    [InlineData("with space ok", true)]
    [InlineData("quote\"inject", false)]
    [InlineData("back\\slash", false)]
    [InlineData("new\nline", false)]
    [InlineData("", false)]
    public void Password(string s, bool ok) => Assert.Equal(ok, Validate.IsPassword(s));

    [Fact]
    public void ConnectRequestRejectsBadFields()
    {
        var good = new ConnectRequest
        {
            Protocol = VpnProtocolKind.OpenConnect, ServerId = "de1", ServerName = "Germany", ServerHost = "opsvpn.tech",
            Username = "alice", Password = "secret123",
        };
        Validate.ConnectRequest(good);
        Assert.Throws<ArgumentException>(() => Validate.ConnectRequest(good with { ServerHost = "opsvpn.tech -script calc" }));
        Assert.Throws<ArgumentException>(() => Validate.ConnectRequest(good with { Username = "a;b" }));
        Assert.Throws<ArgumentException>(() => Validate.ConnectRequest(good with { ServerId = "../x" }));
        Assert.Throws<ArgumentException>(() => Validate.ConnectRequest(good with { Dns = "1.1.1.1; x" }));
        Assert.Throws<ArgumentException>(() => Validate.ConnectRequest(good with { Protocol = VpnProtocolKind.WireGuard }));
    }
}
