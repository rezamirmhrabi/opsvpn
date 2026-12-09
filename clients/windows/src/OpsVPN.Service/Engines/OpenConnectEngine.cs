using System.Diagnostics;
using OpsVPN.Core;
using OpsVPN.Core.Vpn;
using OpsVPN.Service.Infra;

namespace OpsVPN.Service.Engines;

/// <summary>
/// Cisco AnyConnect protocol (ocserv) through openconnect.exe. Arguments are passed as
/// a list, the password goes in on stdin (never on the command line), and the
/// interface-setup script is the one installed next to openconnect in Program Files.
/// The server certificate is checked against the Windows trust store.
/// </summary>
public sealed class OpenConnectEngine(ILogger log) : IVpnEngine
{
    public const string Interface = "OpsVPN-AnyConnect";
    private Process? _proc;
    private volatile bool _up;
    private string _lastLog = "";

    public OpsError? Failure { get; private set; }

    public async Task<string> StartAsync(ConnectRequest r, IReadOnlyList<string> serverIps, CancellationToken ct)
    {
        var exe = Tools.OpenConnect ?? throw EngineHelpers.ToolMissing("OpenConnect");
        var script = Tools.VpncScript ?? throw EngineHelpers.ToolMissing("vpnc-script-win.js");
        _proc = Process.Start(ProcessRunner.Info(exe,
        [
            "--protocol=anyconnect",
            $"--user={r.Username}",
            "--passwd-on-stdin",
            "--non-inter",
            $"--interface={Interface}",
            $"--script={script}",
            $"--resolve={r.ServerHost}:{serverIps[0]}", // the address the kill switch allows; no DNS while reconnecting
            "--reconnect-timeout=60",
            $"https://{r.ServerHost}:443/",
        ])) ?? throw EngineHelpers.Failed(r.Protocol, "openconnect.exe did not start");
        _proc.OutputDataReceived += (_, e) => OnLine(e.Data);
        _proc.ErrorDataReceived += (_, e) => OnLine(e.Data);
        _proc.BeginOutputReadLine();
        _proc.BeginErrorReadLine();
        await _proc.StandardInput.WriteLineAsync(r.Password);
        _proc.StandardInput.Close();

        var ip = await EngineHelpers.WaitForAsync(() => EngineHelpers.AdapterIpv4(Interface), TimeSpan.FromSeconds(30), ct,
            () => Failure ?? (_proc.HasExited ? Classify(r.Protocol) : null));
        if (ip is null) throw Failure ?? EngineHelpers.Timeout(r.Protocol, _lastLog.Contains("CONNECT", StringComparison.OrdinalIgnoreCase) ? "step_interface" : "step_reaching");
        _up = true;
        return ip;
    }

    private void OnLine(string? line)
    {
        if (string.IsNullOrWhiteSpace(line)) return;
        _lastLog = line.Length > 300 ? line[..300] : line;
        if (line.Contains("Login failed", StringComparison.OrdinalIgnoreCase) || line.Contains("Authentication failed", StringComparison.OrdinalIgnoreCase))
            Failure ??= new OpsError("err_login_failed");
        else if (line.Contains("certificate", StringComparison.OrdinalIgnoreCase) && line.Contains("fail", StringComparison.OrdinalIgnoreCase))
            Failure ??= new OpsError("err_untrusted_cert") { Detail = _lastLog };
    }

    private OpsError Classify(VpnProtocolKind p) => Failure ?? (_up
        ? new OpsError("err_connection_closed", EngineHelpers.DisplayName(p)) { Detail = _lastLog }
        : EngineHelpers.Failed(p, _lastLog));

    public bool IsAlive
    {
        get
        {
            if (!_up) return false;
            if (_proc is { HasExited: true }) { Failure ??= Classify(VpnProtocolKind.OpenConnect); return false; }
            return true;
        }
    }

    public (long Rx, long Tx) Stats() => EngineHelpers.AdapterStats(Interface);

    public async Task StopAsync()
    {
        _up = false;
        if (_proc is { HasExited: false })
        {
            // Ctrl+C is not available to a service; killing makes openconnect skip the logout,
            // which is harmless (the server drops the session on timeout). The vpnc script is
            // not run on kill, so the adapter is removed by Windows when the process ends.
            try { _proc.Kill(entireProcessTree: true); } catch { /* gone */ }
            try { await _proc.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(5)); } catch { /* ignore */ }
        }
        _proc?.Dispose();
        log.LogInformation("OpenConnect stopped");
    }

    public async ValueTask DisposeAsync() => await StopAsync();
}
