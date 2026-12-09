using OpsVPN.Core;
using OpsVPN.Core.Validation;
using OpsVPN.Core.Vpn;
using OpsVPN.Service.Infra;

namespace OpsVPN.Service.Engines;

/// <summary>
/// IKEv2 with the VPN client built into Windows (EAP-MSCHAPv2, server certificate
/// checked by Windows). The connection is created for all users by the service, with
/// ciphers matching the node (AES-256-GCM, SHA-384, ECP-384). Every value placed in the
/// PowerShell script is validated first and the script is passed encoded.
/// </summary>
public sealed class Ikev2Engine : IVpnEngine
{
    public const string ConnectionName = "OpsVPN IKEv2";
    private static string Phonebook => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData),
        "Microsoft", "Network", "Connections", "Pbk", "rasphone.pbk");
    private volatile bool _up;

    public OpsError? Failure { get; private set; }

    public async Task<string> StartAsync(ConnectRequest r, IReadOnlyList<string> serverIps, CancellationToken ct)
    {
        if (!Validate.IsHost(r.ServerHost)) throw new ArgumentException("host");
        await HangUpAsync();
        var script = $$"""
            $ErrorActionPreference = 'Stop'
            $name = '{{ConnectionName}}'
            Get-VpnConnection -AllUserConnection -Name $name -ErrorAction SilentlyContinue | Remove-VpnConnection -AllUserConnection -Force
            Add-VpnConnection -AllUserConnection -Name $name -ServerAddress '{{r.ServerHost}}' -TunnelType Ikev2 -EncryptionLevel Maximum -AuthenticationMethod Eap -SplitTunneling:$false -RememberCredential:$false -Force
            Set-VpnConnectionIPsecConfiguration -AllUserConnection -ConnectionName $name -AuthenticationTransformConstants GCMAES256 -CipherTransformConstants GCMAES256 -EncryptionMethod GCMAES256 -IntegrityCheckMethod SHA384 -DHGroup ECP384 -PfsGroup None -Force
            """;
        var setup = await ProcessRunner.PowerShellAsync(script, TimeSpan.FromSeconds(40), ct);
        if (setup.ExitCode != 0) throw EngineHelpers.Failed(r.Protocol, setup.Output.Trim());

        var dial = await ProcessRunner.RunAsync(ProcessRunner.System32("rasdial.exe"),
            [ConnectionName, r.Username!, r.Password!, $"/PHONEBOOK:{Phonebook}"], TimeSpan.FromSeconds(45), ct);
        if (dial.ExitCode != 0) throw Classify(r.Protocol, dial);

        var ip = await EngineHelpers.WaitForAsync(() => EngineHelpers.AdapterIpv4(ConnectionName), TimeSpan.FromSeconds(10), ct);
        if (ip is null) throw EngineHelpers.Timeout(r.Protocol, "step_interface");
        _up = true;
        return ip;
    }

    /// <summary>rasdial exit codes are RAS error numbers.</summary>
    private static OpsError Classify(VpnProtocolKind p, ProcessRunner.Result dial) => dial.ExitCode switch
    {
        691 or 812 => new OpsError("err_login_failed") { Detail = dial.Output.Trim() },
        13801 or 13806 or 13810 => new OpsError("err_untrusted_cert") { Detail = dial.Output.Trim() },
        809 or 13868 => EngineHelpers.Timeout(p, "step_reaching"),
        _ => EngineHelpers.Failed(p, dial.Output.Trim()),
    };

    public bool IsAlive
    {
        get
        {
            if (!_up) return false;
            if (EngineHelpers.AdapterIpv4(ConnectionName) is null) { Failure ??= new OpsError("err_connection_closed", "IKEv2"); return false; }
            return true;
        }
    }

    public (long Rx, long Tx) Stats() => EngineHelpers.AdapterStats(ConnectionName);

    public async Task StopAsync()
    {
        _up = false;
        await HangUpAsync();
    }

    private static async Task HangUpAsync()
    {
        try { await ProcessRunner.RunAsync(ProcessRunner.System32("rasdial.exe"), [ConnectionName, "/DISCONNECT"], TimeSpan.FromSeconds(20)); }
        catch { /* not connected */ }
    }

    public async ValueTask DisposeAsync() => await StopAsync();
}
