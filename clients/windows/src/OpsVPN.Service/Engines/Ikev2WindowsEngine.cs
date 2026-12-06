using OpsVPN.Core.Vpn;

namespace OpsVPN.Service.Engines;

/// <summary>
/// Native Windows IKEv2/IPsec engine matching strongSwan (AES256-GCM/SHA256/MODP2048 + EAP-MSCHAPv2).
/// </summary>
public sealed class Ikev2WindowsEngine : IVpnEngine
{
    public VpnProtocolKind Protocol => VpnProtocolKind.Ikev2;
    private const string ConnectionName = "OpsVPN-IKEv2";

    public async Task ConnectAsync(TunnelConnectCommand command, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(command.ServerAddress) ||
            string.IsNullOrWhiteSpace(command.Username) ||
            string.IsNullOrWhiteSpace(command.Password))
        {
            throw new InvalidOperationException("Missing IKEv2 server or credentials.");
        }

        await DisconnectAsync(ct);

        var psScript = $@"
Remove-VpnConnection -Name '{ConnectionName}' -Force -ErrorAction SilentlyContinue
Add-VpnConnection -Name '{ConnectionName}' -ServerAddress '{command.ServerAddress}' -TunnelType Ikev2 -EncryptionLevel Required -AuthenticationMethod Eap -SplitTunneling:$false -Force
Set-VpnConnectionIPsecConfiguration -ConnectionName '{ConnectionName}' -AuthenticationTransformConstants SHA256128 -CipherTransformConstants AES256 -EncryptionMethod AES256 -IntegrityCheckMethod SHA256 -DHGroup Group14 -PfsGroup PFS2048 -Force
";
        await WireGuardWindowsEngine.RunProcessAsync(
            "powershell.exe",
            $"-NoProfile -NonInteractive -ExecutionPolicy Bypass -Command \"{psScript.Replace("\"", "\\\"")}\"",
            ct);

        await WireGuardWindowsEngine.RunProcessAsync(
            "rasdial.exe",
            $"\"{ConnectionName}\" \"{command.Username}\" \"{command.Password}\"",
            ct);
    }

    public async Task DisconnectAsync(CancellationToken ct = default)
    {
        try
        {
            await WireGuardWindowsEngine.RunProcessAsync("rasdial.exe", $"\"{ConnectionName}\" /DISCONNECT", ct);
        }
        catch { }
    }
}
