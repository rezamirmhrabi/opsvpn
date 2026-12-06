namespace OpsVPN.Core.Vpn;

public enum VpnProtocolKind
{
    WireGuard,
    Ikev2,
    OpenVpnUdp,
    OpenVpnTcp,
    OpenConnect
}

public enum ConnectionStatus
{
    Disconnected,
    Connecting,
    Connected,
    Error
}

public sealed record TunnelConnectCommand
{
    public required VpnProtocolKind Protocol { get; init; }
    public required string ServerName { get; init; }
    public bool KillSwitchEnabled { get; init; } = true;

    // WireGuard
    public string? WgQuickConfig { get; init; }

    // IKEv2 / OpenVPN / OpenConnect
    public string? ServerAddress { get; init; }
    public string? RemoteId { get; init; }
    public string? Username { get; init; }
    public string? Password { get; init; }
    public string? OvpnProfile { get; init; }
    public string? Dns { get; init; }
}

public sealed record PipeRequest(string Action, TunnelConnectCommand? Connect = null);

public sealed record PipeResponse(
    ConnectionStatus Status,
    string? ServerName = null,
    VpnProtocolKind? Protocol = null,
    string? ErrorMessage = null);

public interface IVpnEngine
{
    VpnProtocolKind Protocol { get; }
    Task ConnectAsync(TunnelConnectCommand command, CancellationToken ct = default);
    Task DisconnectAsync(CancellationToken ct = default);
}

public static class OpsPipeConstants
{
    public const string PipeName = "OpsVPN_Control_Pipe_v1";
}
