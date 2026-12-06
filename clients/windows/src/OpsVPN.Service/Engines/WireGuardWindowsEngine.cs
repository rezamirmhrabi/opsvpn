using System.Diagnostics;
using OpsVPN.Core.Vpn;

namespace OpsVPN.Service.Engines;

/// <summary>
/// Manages the official WireGuardNT Windows tunnel service via wireguard.exe.
/// Note: WireGuard's Windows tunnel service enforces a built-in WFP kill switch
/// whenever AllowedIPs = 0.0.0.0/0 is present in the config.
/// </summary>
public sealed class WireGuardWindowsEngine : IVpnEngine
{
    public VpnProtocolKind Protocol => VpnProtocolKind.WireGuard;

    private static readonly string ConfigDir = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData),
        "OpsVPN");
    private static readonly string ConfPath = Path.Combine(ConfigDir, "opsvpn-wg0.conf");
    private const string TunnelServiceName = "WireGuardTunnel$opsvpn-wg0";

    public async Task ConnectAsync(TunnelConnectCommand command, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(command.WgQuickConfig))
            throw new InvalidOperationException("Missing WireGuard configuration.");

        await DisconnectAsync(ct);
        Directory.CreateDirectory(ConfigDir);
        await File.WriteAllTextAsync(ConfPath, command.WgQuickConfig, ct);

        var wgExe = ResolveWireGuardExe();
        await RunProcessAsync(wgExe, $"/installtunnelservice \"{ConfPath}\"", ct);
    }

    public async Task DisconnectAsync(CancellationToken ct = default)
    {
        var wgExe = ResolveWireGuardExe();
        try
        {
            await RunProcessAsync(wgExe, "/uninstalltunnelservice opsvpn-wg0", ct);
        }
        catch
        {
            // Ignore if not installed
        }

        if (File.Exists(ConfPath))
        {
            try { File.Delete(ConfPath); } catch { }
        }
    }

    private static string ResolveWireGuardExe()
    {
        var bundled = Path.Combine(AppContext.BaseDirectory, "Drivers", "WireGuard", "wireguard.exe");
        if (File.Exists(bundled)) return bundled;
        var programFiles = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
            "WireGuard", "wireguard.exe");
        return File.Exists(programFiles) ? programFiles : "wireguard.exe";
    }

    internal static async Task RunProcessAsync(string fileName, string args, CancellationToken ct)
    {
        using var proc = Process.Start(new ProcessStartInfo
        {
            FileName = fileName,
            Arguments = args,
            UseShellExecute = false,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            CreateNoWindow = true
        }) ?? throw new InvalidOperationException($"Failed to start {fileName}");

        await proc.WaitForExitAsync(ct);
        if (proc.ExitCode != 0)
        {
            var err = await proc.StandardError.ReadToEndAsync(ct);
            throw new InvalidOperationException($"{Path.GetFileName(fileName)} exited with {proc.ExitCode}: {err}");
        }
    }
}
