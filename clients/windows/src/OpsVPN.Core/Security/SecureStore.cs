using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using NSec.Cryptography;

namespace OpsVPN.Core.Security;

public sealed class SecureState
{
    public string? AccessToken { get; set; }
    public string? RefreshToken { get; set; }
    public string? Username { get; set; }
    public string? VpnPassword { get; set; }
    public string? DeviceId { get; set; }
    public string? WireGuardPrivateKey { get; set; }
    public string? SelectedServerId { get; set; }
    public string SelectedProtocol { get; set; } = "wireguard";
    public bool KillSwitchEnabled { get; set; } = true;
}

/// <summary>
/// Persists secrets encrypted per-user with Windows DPAPI (ProtectedData).
/// Generates WireGuard Curve25519 keys locally so private keys never leave the PC.
/// </summary>
public sealed class SecureStore
{
    private readonly string _filePath;
    private SecureState _state;

    public SecureStore()
    {
        var dir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "OpsVPN");
        Directory.CreateDirectory(dir);
        _filePath = Path.Combine(dir, "state.dat");
        _state = Load();
    }

    public SecureState State => _state;

    public string GetOrCreateDeviceId()
    {
        if (!string.IsNullOrWhiteSpace(_state.DeviceId))
            return _state.DeviceId;

        _state.DeviceId = Guid.NewGuid().ToString();
        Save();
        return _state.DeviceId;
    }

    public (string PrivateKeyBase64, string PublicKeyBase64) GetOrCreateWireGuardKeyPair()
    {
        var algorithm = KeyAgreementAlgorithm.X25519;

        if (!string.IsNullOrWhiteSpace(_state.WireGuardPrivateKey))
        {
            var raw = Convert.FromBase64String(_state.WireGuardPrivateKey);
            using var existing = Key.Import(algorithm, raw, KeyBlobFormat.RawPrivateKey);
            return (_state.WireGuardPrivateKey, Convert.ToBase64String(existing.PublicKey.Export(KeyBlobFormat.RawPublicKey)));
        }

        using var key = new Key(algorithm, new KeyCreationParameters { ExportPolicy = KeyExportPolicies.AllowPlaintextExport });
        var privB64 = Convert.ToBase64String(key.Export(KeyBlobFormat.RawPrivateKey));
        var pubB64 = Convert.ToBase64String(key.PublicKey.Export(KeyBlobFormat.RawPublicKey));

        _state.WireGuardPrivateKey = privB64;
        Save();
        return (privB64, pubB64);
    }

    public void Save()
    {
        var json = JsonSerializer.Serialize(_state);
        var bytes = Encoding.UTF8.GetBytes(json);
        var protectedBytes = ProtectedData.Protect(bytes, null, DataProtectionScope.CurrentUser);
        File.WriteAllBytes(_filePath, protectedBytes);
    }

    public void ClearAuth()
    {
        _state.AccessToken = null;
        _state.RefreshToken = null;
        _state.Username = null;
        _state.VpnPassword = null;
        Save();
    }

    private SecureState Load()
    {
        if (!File.Exists(_filePath)) return new SecureState();
        try
        {
            var protectedBytes = File.ReadAllBytes(_filePath);
            var bytes = ProtectedData.Unprotect(protectedBytes, null, DataProtectionScope.CurrentUser);
            return JsonSerializer.Deserialize<SecureState>(bytes) ?? new SecureState();
        }
        catch
        {
            return new SecureState();
        }
    }
}
