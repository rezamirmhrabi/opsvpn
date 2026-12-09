namespace OpsVPN.Service.Infra;

/// <summary>
/// Where the VPN programs are. Only folders that ordinary users cannot write to
/// (the OpsVPN install folder and Program Files) - never the PATH or the working dir.
/// </summary>
public static class Tools
{
    private static string ProgramFiles => Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
    private static string Bundled(params string[] parts) => Path.Combine([AppContext.BaseDirectory, "tools", .. parts]);

    public static string? WireGuard => First(Path.Combine(ProgramFiles, "WireGuard", "wireguard.exe"), Bundled("wireguard", "wireguard.exe"));
    public static string? Wg => First(Path.Combine(ProgramFiles, "WireGuard", "wg.exe"), Bundled("wireguard", "wg.exe"));
    public static string? OpenVpn => First(Bundled("openvpn", "openvpn.exe"), Path.Combine(ProgramFiles, "OpenVPN", "bin", "openvpn.exe"));
    public static string? OpenConnect => First(Bundled("openconnect", "openconnect.exe"),
        Path.Combine(ProgramFiles, "OpenConnect", "openconnect.exe"), Path.Combine(ProgramFiles, "OpenConnect-GUI", "openconnect.exe"));
    /// <summary>The script that configures the interface; it must sit next to the openconnect.exe that is used.</summary>
    public static string? VpncScript => OpenConnect is { } oc
        ? First(Path.Combine(Path.GetDirectoryName(oc)!, "vpnc-script-win.js"), Path.Combine(Path.GetDirectoryName(oc)!, "vpnc-script.js"))
        : null;

    private static string? First(params string[] paths) => paths.FirstOrDefault(File.Exists);
}
