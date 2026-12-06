using System.Text.Json.Serialization;

namespace OpsVPN.Core.Models;

public record LoginRequest(string Username, string Password);

public record LoginUser(
    string Id,
    string Username,
    int MaxDevices,
    string VpnPassword);

public record LoginResponse(
    string AccessToken,
    string RefreshToken,
    LoginUser User);

public record ServerNode(
    string Id,
    string Name,
    string CountryCode,
    string City,
    string Domain,
    string PublicIp,
    List<string> Protocols,
    string Dns,
    int Load)
{
    public string FlagEmoji
    {
        get
        {
            var code = (CountryCode ?? string.Empty).Trim().ToUpperInvariant();
            if (code.Length != 2 || code[0] < 'A' || code[0] > 'Z' || code[1] < 'A' || code[1] > 'Z')
                return "🌐";
            return char.ConvertFromUtf32(0x1F1E6 + (code[0] - 'A'))
                 + char.ConvertFromUtf32(0x1F1E6 + (code[1] - 'A'));
        }
    }

    public string DisplayLabel => $"{FlagEmoji}  {Name}";
}

public record WireGuardRegisterRequest(
    string ServerId,
    string DeviceId,
    string DeviceName,
    string Platform,
    string PublicKey);

public record WireGuardPeerConfig(
    string Label,
    string AssignedIp,
    string ServerPublicKey,
    string PresharedKey,
    string Endpoint,
    string Dns,
    List<string> AllowedIps,
    int Mtu,
    int PersistentKeepalive);

public record Ikev2ProfileResponse(
    string ServerId,
    string ServerAddress,
    string RemoteId,
    string AuthMethod,
    string Dns);

public record OpenVpnProfileResponse(
    string Transport,
    int Port,
    string Dns,
    string OvpnProfile);

public record OpenConnectProfileResponse(
    string ServerId,
    string ServerUrl,
    int Port,
    [property: JsonPropertyName("protocol")] string Protocol,
    string Dns);
