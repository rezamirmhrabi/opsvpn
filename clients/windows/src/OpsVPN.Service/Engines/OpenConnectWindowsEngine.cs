using System.Diagnostics;
using OpsVPN.Core.Vpn;

namespace OpsVPN.Service.Engines;

/// <summary>
/// Manages openconnect.exe on Windows (Cisco AnyConnect / ocserv TCP/UDP 443).
/// </summary>
public sealed class OpenConnectWindowsEngine : IVpnEngine
{
    public VpnProtocolKind Protocol => VpnProtocolKind.OpenConnect;
    private Process? _proc;

    public async Task ConnectAsync(TunnelConnectCommand command, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(command.ServerAddress) ||
            string.IsNullOrWhiteSpace(command.Username) ||
            string.IsNullOrWhiteSpace(command.Password))
        {
            throw new InvalidOperationException("Missing OpenConnect server or credentials.");
        }

        await DisconnectAsync(ct);

        var exe = ResolveOpenConnectExe();
        _proc = Process.Start(new ProcessStartInfo
        {
            FileName = exe,
            Arguments = $"--protocol=anyconnect --user=\"{command.Username}\" --passwd-on-stdin \"{command.ServerAddress}\"",
            UseShellExecute = false,
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            CreateNoWindow = true
        }) ?? throw new InvalidOperationException("Failed to start openconnect.exe");

        await _proc.StandardInput.WriteLineAsync(command.Password);
        await _proc.StandardInput.FlushAsync(ct);
        _proc.StandardInput.Close();

        await Task.Delay(1500, ct);
        if (_proc.HasExited)
        {
            var err = await _proc.StandardError.ReadToEndAsync(ct);
            throw new InvalidOperationException($"OpenConnect exited early: {err}");
        }
    }

    public Task DisconnectAsync(CancellationToken ct = default)
    {
        if (_proc is { HasExited: false })
        {
            try { _proc.Kill(entireProcessTree: true); } catch { }
        }
        _proc?.Dispose();
        _proc = null;
        return Task.CompletedTask;
    }

    private static string ResolveOpenConnectExe()
    {
        var bundled = Path.Combine(AppContext.BaseDirectory, "Drivers", "OpenConnect", "openconnect.exe");
        return File.Exists(bundled) ? bundled : "openconnect.exe";
    }
}
