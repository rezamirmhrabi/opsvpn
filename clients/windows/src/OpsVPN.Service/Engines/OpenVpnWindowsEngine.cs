using System.Diagnostics;
using System.Net.Sockets;
using System.Text;
using OpsVPN.Core.Vpn;

namespace OpsVPN.Service.Engines;

/// <summary>
/// Manages openvpn.exe on Windows (UDP 1194 or TCP 8443) via a temporary auth file & management socket.
/// </summary>
public sealed class OpenVpnWindowsEngine : IVpnEngine
{
    public VpnProtocolKind Protocol { get; }
    private Process? _proc;
    private string? _tempDir;
    private const int MgmtPort = 7505;

    public OpenVpnWindowsEngine(VpnProtocolKind protocol)
    {
        Protocol = protocol;
    }

    public async Task ConnectAsync(TunnelConnectCommand command, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(command.OvpnProfile) ||
            string.IsNullOrWhiteSpace(command.Username) ||
            string.IsNullOrWhiteSpace(command.Password))
        {
            throw new InvalidOperationException("Missing OpenVPN profile or credentials.");
        }

        await DisconnectAsync(ct);

        _tempDir = Path.Combine(Path.GetTempPath(), $"opsvpn-ovpn-{Guid.NewGuid():N}");
        Directory.CreateDirectory(_tempDir);

        var authFile = Path.Combine(_tempDir, "auth.txt");
        await File.WriteAllTextAsync(authFile, $"{command.Username}\n{command.Password}\n", ct);

        var profilePath = Path.Combine(_tempDir, "client.ovpn");
        var sanitizedProfile = command.OvpnProfile.Replace(
            "auth-user-pass",
            $"auth-user-pass \"{authFile.Replace("\\", "/")}\"");
        await File.WriteAllTextAsync(profilePath, sanitizedProfile, ct);

        var exe = ResolveOpenVpnExe();
        _proc = Process.Start(new ProcessStartInfo
        {
            FileName = exe,
            Arguments = $"--config \"{profilePath}\" --management 127.0.0.1 {MgmtPort}",
            UseShellExecute = false,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            CreateNoWindow = true
        }) ?? throw new InvalidOperationException("Failed to start openvpn.exe");

        await Task.Delay(1500, ct);
        if (_proc.HasExited)
        {
            var err = await _proc.StandardError.ReadToEndAsync(ct);
            throw new InvalidOperationException($"OpenVPN exited early: {err}");
        }
    }

    public async Task DisconnectAsync(CancellationToken ct = default)
    {
        try
        {
            using var tcp = new TcpClient();
            await tcp.ConnectAsync("127.0.0.1", MgmtPort, ct);
            var bytes = Encoding.ASCII.GetBytes("signal SIGTERM\n");
            await tcp.GetStream().WriteAsync(bytes, ct);
        }
        catch { }

        if (_proc is { HasExited: false })
        {
            try { _proc.Kill(entireProcessTree: true); } catch { }
        }
        _proc?.Dispose();
        _proc = null;

        if (_tempDir != null && Directory.Exists(_tempDir))
        {
            try { Directory.Delete(_tempDir, true); } catch { }
        }
    }

    private static string ResolveOpenVpnExe()
    {
        var bundled = Path.Combine(AppContext.BaseDirectory, "Drivers", "OpenVPN", "openvpn.exe");
        if (File.Exists(bundled)) return bundled;
        var programFiles = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
            "OpenVPN", "bin", "openvpn.exe");
        return File.Exists(programFiles) ? programFiles : "openvpn.exe";
    }
}
