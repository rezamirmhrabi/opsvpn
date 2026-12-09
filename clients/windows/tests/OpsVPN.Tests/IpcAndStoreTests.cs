using OpsVPN.Core.Models;
using OpsVPN.Core.Security;
using OpsVPN.Core.Vpn;

namespace OpsVPN.Tests;

public class IpcAndStoreTests
{
    [Fact]
    public async Task IpcRoundTripAndSizeLimit()
    {
        var ms = new MemoryStream();
        await Ipc.WriteAsync(ms, new IpcRequest { Op = "STATUS" }, default);
        ms.Position = 0;
        var back = await Ipc.ReadAsync<IpcRequest>(ms, default);
        Assert.Equal("STATUS", back!.Op);

        var huge = new MemoryStream(BitConverter.GetBytes(Ipc.MaxMessageBytes + 1));
        await Assert.ThrowsAsync<InvalidDataException>(() => Ipc.ReadAsync<IpcRequest>(huge, default));
        var negative = new MemoryStream(BitConverter.GetBytes(-5));
        await Assert.ThrowsAsync<InvalidDataException>(() => Ipc.ReadAsync<IpcRequest>(negative, default));
    }

    [Fact]
    public void ServerListIsSanitized()
    {
        var list = ServerNode.Sanitize([
            new ServerNode { Id = "de1", Name = "Germany\u0007", Domain = "opsvpn.tech", CountryCode = "de", PublicIp = "10.0.0.1", Load = 300, Protocols = ["wireguard", "evil"] },
            new ServerNode { Id = "de1", Name = "dup", Domain = "opsvpn.tech" },
            new ServerNode { Id = "x y", Name = "bad id", Domain = "opsvpn.tech" },
            new ServerNode { Id = "nl1", Name = "NL", Domain = "nl.opsvpn.tech; calc" },
            null,
        ]);
        var s = Assert.Single(list);
        Assert.Equal("Germany", s.Name);
        Assert.Equal("DE", s.CountryCode);
        Assert.Null(s.PublicIp);
        Assert.Equal(100, s.Load);
        Assert.Equal(["wireguard"], s.Protocols);
    }

    private sealed class XorProtector : ISecretProtector
    {
        public byte[] Protect(byte[] d) => d.Select(b => (byte)(b ^ 0x5a)).ToArray();
        public byte[] Unprotect(byte[] d) => Protect(d);
    }

    [Fact]
    public void SecureStorePersistsEncryptedAndClearsAccount()
    {
        var dir = Path.Combine(Path.GetTempPath(), "opsvpn-test-" + Guid.NewGuid().ToString("N"));
        try
        {
            var store = new SecureStore(new XorProtector(), dir);
            var device = store.DeviceId();
            var (priv, pub) = store.WireGuardKeys();
            Assert.True(OpsVPN.Core.Validation.Validate.IsWgKey(priv));
            Assert.True(OpsVPN.Core.Validation.Validate.IsWgKey(pub));
            store.Update(s => { s.Username = "alice"; s.VpnPassword = "pw-123456"; });
            Assert.DoesNotContain("pw-123456", File.ReadAllText(Path.Combine(dir, "secrets.bin")));

            var again = new SecureStore(new XorProtector(), dir);
            Assert.True(again.SignedIn);
            Assert.Equal(pub, again.WireGuardKeys().PublicKey);

            again.ClearAccount();
            Assert.False(again.SignedIn);
            Assert.Equal(device, again.DeviceId());
            Assert.Null(again.Read().WireGuardPrivateKey);
        }
        finally
        {
            Directory.Delete(dir, true);
        }
    }
}
