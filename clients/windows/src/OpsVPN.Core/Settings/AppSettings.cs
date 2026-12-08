using System.Text.Json;
using OpsVPN.Core.Models;
using OpsVPN.Core.Security;
using OpsVPN.Core.Vpn;

namespace OpsVPN.Core.Settings;

/// <summary>Non-secret preferences and cached data (plain JSON in the user's app data).</summary>
public sealed record AppSettings
{
    public VpnProtocolKind Protocol { get; init; } = VpnProtocolKind.WireGuard;
    public bool KillSwitch { get; init; }
    public bool BypassLan { get; init; } = true;
    public bool ConnectOnLaunch { get; init; }
    public bool LaunchAtLogin { get; init; }
    public bool KeepInTray { get; init; } = true;
    public bool DisconnectAlert { get; init; } = true;
    /// <summary>light, dark or system.</summary>
    public string Theme { get; init; } = "system";
    /// <summary>A language code, or "" for the system language.</summary>
    public string Language { get; init; } = "";
    /// <summary>A server id, or "auto" for the fastest.</summary>
    public string SelectedId { get; init; } = "auto";
    public List<string> Favorites { get; init; } = [];
    public bool SortByName { get; init; }

    public List<ServerNode> Servers { get; init; } = [];
    public string? AccountExpiresAt { get; init; }
    public string? AccountCreatedAt { get; init; }
    public int? MaxDevices { get; init; }

    public AppSettings ResetVpn() => this with
    {
        Protocol = VpnProtocolKind.WireGuard, KillSwitch = false, BypassLan = true,
        ConnectOnLaunch = false, DisconnectAlert = true,
    };
}

public sealed class SettingsStore
{
    private readonly string _path;
    private readonly object _lock = new();
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        WriteIndented = true,
        Converters = { new System.Text.Json.Serialization.JsonStringEnumConverter() },
    };

    public AppSettings Current { get; private set; }

    public SettingsStore(string? directory = null)
    {
        directory ??= AppPaths.UserDataDir;
        Directory.CreateDirectory(directory);
        _path = Path.Combine(directory, "settings.json");
        Current = Load();
    }

    public AppSettings Update(Func<AppSettings, AppSettings> change)
    {
        lock (_lock)
        {
            Current = change(Current);
            AtomicFile.Write(_path, JsonSerializer.SerializeToUtf8Bytes(Current, Json));
            return Current;
        }
    }

    private AppSettings Load()
    {
        try
        {
            if (!File.Exists(_path)) return new AppSettings();
            var s = JsonSerializer.Deserialize<AppSettings>(File.ReadAllBytes(_path), Json) ?? new AppSettings();
            // The file is user-writable: re-check anything that ends up in a config or firewall rule.
            return s with { Servers = ServerNode.Sanitize(s.Servers), Favorites = s.Favorites.Where(Validation.Validate.IsId).Distinct().ToList() };
        }
        catch
        {
            return new AppSettings();
        }
    }
}
