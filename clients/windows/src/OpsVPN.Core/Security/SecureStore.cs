using System.Runtime.Versioning;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using NSec.Cryptography;

namespace OpsVPN.Core.Security;

/// <summary>Everything secret the app keeps. Never written to disk unencrypted, never logged.</summary>
public sealed class Secrets
{
    public string? AccessToken { get; set; }
    public string? RefreshToken { get; set; }
    public string? Username { get; set; }
    public string? VpnPassword { get; set; }
    public string? Provider { get; set; }
    public string? DeviceId { get; set; }
    public string? WireGuardPrivateKey { get; set; }
    /// <summary>WireGuard registrations are per server: server id → assigned address etc.</summary>
    public Dictionary<string, string> WireGuardPeers { get; set; } = new();
}

public interface ISecretProtector
{
    byte[] Protect(byte[] data);
    byte[] Unprotect(byte[] data);
}

/// <summary>Windows DPAPI, bound to the signed-in Windows user, with app-specific entropy.</summary>
[SupportedOSPlatform("windows")]
public sealed class DpapiProtector : ISecretProtector
{
    private static readonly byte[] Entropy = Encoding.UTF8.GetBytes("OpsVPN.Secrets.v2");
    public byte[] Protect(byte[] data) => ProtectedData.Protect(data, Entropy, DataProtectionScope.CurrentUser);
    public byte[] Unprotect(byte[] data) => ProtectedData.Unprotect(data, Entropy, DataProtectionScope.CurrentUser);
}

/// <summary>
/// Secrets encrypted with <see cref="ISecretProtector"/> (DPAPI on Windows) in the user's
/// local app data. Writes are atomic (temp file + replace) so a crash never leaves a
/// half-written file. WireGuard keys are generated here and never leave the PC.
/// </summary>
public sealed class SecureStore
{
    private readonly string _path;
    private readonly ISecretProtector _protector;
    private readonly object _lock = new();
    private Secrets _secrets;

    public SecureStore(ISecretProtector protector, string? directory = null)
    {
        _protector = protector;
        directory ??= AppPaths.UserDataDir;
        Directory.CreateDirectory(directory);
        _path = Path.Combine(directory, "secrets.bin");
        _secrets = Load();
    }

    public Secrets Read()
    {
        lock (_lock) return Clone(_secrets);
    }

    public void Update(Action<Secrets> change)
    {
        lock (_lock)
        {
            var next = Clone(_secrets);
            change(next);
            var plain = JsonSerializer.SerializeToUtf8Bytes(next);
            try
            {
                AtomicFile.Write(_path, _protector.Protect(plain));
                _secrets = next;
            }
            finally
            {
                CryptographicOperations.ZeroMemory(plain);
            }
        }
    }

    public bool SignedIn => Read() is { Username.Length: > 0, VpnPassword.Length: > 0 };

    public string DeviceId()
    {
        var id = Read().DeviceId;
        if (!string.IsNullOrEmpty(id)) return id;
        id = Guid.NewGuid().ToString("N");
        Update(s => s.DeviceId ??= id);
        return Read().DeviceId!;
    }

    /// <summary>A removed device id stays blocked on the server, so the next sign-in uses a new one.</summary>
    public void ResetDeviceId() => Update(s => s.DeviceId = null);

    /// <summary>The device's WireGuard key pair (Curve25519), created on first use.</summary>
    public (string PrivateKey, string PublicKey) WireGuardKeys()
    {
        var alg = KeyAgreementAlgorithm.X25519;
        var existing = Read().WireGuardPrivateKey;
        if (!string.IsNullOrEmpty(existing))
        {
            using var k = Key.Import(alg, Convert.FromBase64String(existing), KeyBlobFormat.RawPrivateKey);
            return (existing, Convert.ToBase64String(k.PublicKey.Export(KeyBlobFormat.RawPublicKey)));
        }
        using var key = new Key(alg, new KeyCreationParameters { ExportPolicy = KeyExportPolicies.AllowPlaintextExport });
        var priv = Convert.ToBase64String(key.Export(KeyBlobFormat.RawPrivateKey));
        Update(s => s.WireGuardPrivateKey = priv);
        return (priv, Convert.ToBase64String(key.PublicKey.Export(KeyBlobFormat.RawPublicKey)));
    }

    /// <summary>Sign out: drop account secrets, keep the device id (the server knows this device by it).</summary>
    public void ClearAccount() => Update(s =>
    {
        var device = s.DeviceId;
        foreach (var p in typeof(Secrets).GetProperties()) if (p.PropertyType == typeof(string)) p.SetValue(s, null);
        s.WireGuardPeers.Clear();
        s.DeviceId = device;
    });

    private Secrets Load()
    {
        try
        {
            if (!File.Exists(_path)) return new Secrets();
            var plain = _protector.Unprotect(File.ReadAllBytes(_path));
            try { return JsonSerializer.Deserialize<Secrets>(plain) ?? new Secrets(); }
            finally { CryptographicOperations.ZeroMemory(plain); }
        }
        catch
        {
            return new Secrets(); // unreadable (other user / tampered): start signed out
        }
    }

    private static Secrets Clone(Secrets s) => JsonSerializer.Deserialize<Secrets>(JsonSerializer.SerializeToUtf8Bytes(s))!;
}

public static class AtomicFile
{
    public static void Write(string path, byte[] data)
    {
        var tmp = path + ".tmp";
        using (var fs = new FileStream(tmp, FileMode.Create, FileAccess.Write, FileShare.None, 4096, FileOptions.WriteThrough))
            fs.Write(data);
        File.Move(tmp, path, overwrite: true);
    }
}

public static class AppPaths
{
    public static string UserDataDir => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "OpsVPN");
}
