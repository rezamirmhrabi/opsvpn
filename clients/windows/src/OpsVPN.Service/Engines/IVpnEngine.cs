using System.Net.NetworkInformation;
using System.Net.Sockets;
using OpsVPN.Core;
using OpsVPN.Core.Vpn;

namespace OpsVPN.Service.Engines;

public interface IVpnEngine : IAsyncDisposable
{
    /// <summary>Starts the tunnel and returns its local IPv4 address once traffic can flow.</summary>
    Task<string> StartAsync(ConnectRequest request, IReadOnlyList<string> serverIps, CancellationToken ct);
    Task StopAsync();
    /// <summary>False once the tunnel has gone down on its own.</summary>
    bool IsAlive { get; }
    (long Rx, long Tx) Stats();
    /// <summary>Why the tunnel went down, if it did.</summary>
    OpsError? Failure { get; }
}

internal static class EngineHelpers
{
    public static string DisplayName(VpnProtocolKind p) => p switch
    {
        VpnProtocolKind.WireGuard => "WireGuard",
        VpnProtocolKind.Ikev2 => "IKEv2",
        VpnProtocolKind.OpenVpnUdp => "OpenVPN UDP",
        VpnProtocolKind.OpenVpnTcp => "OpenVPN TCP",
        _ => "Cisco AnyConnect",
    };

    public static OpsError Timeout(VpnProtocolKind p, string stepKey) => new("err_timeout_step", DisplayName(p), new StepRef(stepKey));
    public static OpsError Failed(VpnProtocolKind p, string? detail = null) => new("err_connect_failed", DisplayName(p)) { Detail = detail };
    public static OpsError ToolMissing(string tool) => new("err_tool_missing", tool);

    public static NetworkInterface? Adapter(string name) =>
        NetworkInterface.GetAllNetworkInterfaces().FirstOrDefault(n => string.Equals(n.Name, name, StringComparison.OrdinalIgnoreCase));

    public static string? AdapterIpv4(string name) =>
        Adapter(name) is { OperationalStatus: OperationalStatus.Up } nic
            ? nic.GetIPProperties().UnicastAddresses.FirstOrDefault(a => a.Address.AddressFamily == AddressFamily.InterNetwork)?.Address.ToString()
            : null;

    public static (long, long) AdapterStats(string name)
    {
        try { return Adapter(name)?.GetIPv4Statistics() is { } s ? (s.BytesReceived, s.BytesSent) : (0, 0); }
        catch { return (0, 0); }
    }

    /// <summary>Polls <paramref name="check"/> until it returns a value, the deadline passes or <paramref name="fail"/> reports a failure.</summary>
    public static async Task<T?> WaitForAsync<T>(Func<T?> check, TimeSpan timeout, CancellationToken ct, Func<OpsError?>? fail = null) where T : class
    {
        var until = DateTime.UtcNow + timeout;
        while (DateTime.UtcNow < until)
        {
            ct.ThrowIfCancellationRequested();
            if (fail?.Invoke() is { } err) throw err;
            if (check() is { } v) return v;
            await Task.Delay(400, ct);
        }
        return null;
    }
}

/// <summary>An error argument that is itself a translation key (e.g. the step in err_timeout_step).</summary>
public sealed record StepRef(string Key)
{
    public override string ToString() => "@" + Key;
}
