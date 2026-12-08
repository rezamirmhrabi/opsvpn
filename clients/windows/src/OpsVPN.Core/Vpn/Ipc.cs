using System.Buffers.Binary;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace OpsVPN.Core.Vpn;

public enum VpnProtocolKind
{
    WireGuard,
    Ikev2,
    OpenVpnUdp,
    OpenVpnTcp,
    OpenConnect,
}

public enum ConnectionStatus
{
    Disconnected,
    Connecting,
    Connected,
    Disconnecting,
    Error,
}

/// <summary>
/// What the app asks the service to connect to. Only typed, validated fields:
/// the service never receives a ready-made config file it would run as SYSTEM
/// (WireGuard configs are built by the service; OpenVPN profiles are filtered
/// to an allow-list of directives).
/// </summary>
public sealed record ConnectRequest
{
    public required VpnProtocolKind Protocol { get; init; }
    public required string ServerId { get; init; }
    public required string ServerName { get; init; }
    /// <summary>The node's DNS name; the service resolves it itself for the kill switch.</summary>
    public required string ServerHost { get; init; }
    public bool KillSwitch { get; init; } = true;
    public bool BypassLan { get; init; } = true;

    public string? Username { get; init; }
    public string? Password { get; init; }
    public string? Dns { get; init; }

    // WireGuard
    public string? WgPrivateKey { get; init; }
    public string? WgAddress { get; init; }
    public int WgMtu { get; init; } = 1420;
    public string? WgPeerPublicKey { get; init; }
    public string? WgPresharedKey { get; init; }
    public int WgEndpointPort { get; init; }
    public int WgKeepalive { get; init; } = 25;

    // OpenVPN
    public string? OvpnProfile { get; init; }
}

public sealed record IpcRequest
{
    /// <summary>STATUS, CONNECT, DISCONNECT.</summary>
    public required string Op { get; init; }
    public ConnectRequest? Connect { get; init; }
}

public sealed record IpcStatus
{
    public ConnectionStatus Status { get; init; } = ConnectionStatus.Disconnected;
    public VpnProtocolKind? Protocol { get; init; }
    public string? ServerId { get; init; }
    public string? ServerName { get; init; }
    public string? TunnelIp { get; init; }
    public DateTimeOffset? ConnectedAt { get; init; }
    public long RxBytes { get; init; }
    public long TxBytes { get; init; }
    /// <summary>A key of the shared translations (clients/i18n), e.g. err_timeout_step.</summary>
    public string? ErrorKey { get; init; }
    public string[]? ErrorArgs { get; init; }
    /// <summary>Technical detail from the VPN tool (English), shown in brackets.</summary>
    public string? ErrorDetail { get; init; }
    public bool KillSwitchActive { get; init; }
    public int ServiceVersion { get; init; } = Ipc.Version;
}

/// <summary>Named-pipe framing shared by app and service: 4-byte length + UTF-8 JSON.</summary>
public static class Ipc
{
    public const string PipeName = "OpsVPN.Control.v2";
    public const int Version = 2;
    public const int MaxMessageBytes = 256 * 1024;

    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter() },
        MaxDepth = 16,
    };

    public static async Task WriteAsync<T>(Stream stream, T message, CancellationToken ct)
    {
        var body = JsonSerializer.SerializeToUtf8Bytes(message, Json);
        if (body.Length > MaxMessageBytes) throw new InvalidDataException("Message too large");
        var header = new byte[4];
        BinaryPrimitives.WriteInt32LittleEndian(header, body.Length);
        await stream.WriteAsync(header, ct);
        await stream.WriteAsync(body, ct);
        await stream.FlushAsync(ct);
    }

    public static async Task<T?> ReadAsync<T>(Stream stream, CancellationToken ct)
    {
        var header = new byte[4];
        await stream.ReadExactlyAsync(header, ct);
        var length = BinaryPrimitives.ReadInt32LittleEndian(header);
        if (length <= 0 || length > MaxMessageBytes) throw new InvalidDataException("Bad message length");
        var body = new byte[length];
        await stream.ReadExactlyAsync(body, ct);
        return JsonSerializer.Deserialize<T>(body, Json);
    }
}
