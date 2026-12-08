using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using OpsVPN.Core;
using OpsVPN.Core.Vpn;
using OpsVPN.Service.Infra;

namespace OpsVPN.Service.Engines;

/// <summary>
/// OpenVPN (UDP or TCP). The profile from the API is filtered to an allow-list of
/// directives (no scripts, plugins or file access). The username and password never
/// touch the disk: OpenVPN asks for them over its management interface, which listens
/// on localhost only and is itself protected by a random one-time password.
/// </summary>
public sealed class OpenVpnEngine(ILogger log) : IVpnEngine
{
    private Process? _proc;
    private TcpClient? _mgmt;
    private StreamWriter? _writer;
    private string? _profilePath;
    private string? _pwPath;
    private readonly TaskCompletionSource<string> _connected = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private long _rx, _tx;
    private volatile bool _up;
    private volatile bool _stopping;
    private string _lastLog = "";

    public OpsError? Failure { get; private set; }

    public async Task<string> StartAsync(ConnectRequest r, IReadOnlyList<string> serverIps, CancellationToken ct)
    {
        var exe = Tools.OpenVpn ?? throw EngineHelpers.ToolMissing("OpenVPN");
        string profile;
        try
        {
            profile = TunnelConfigs.SanitizeOpenVpn(r.OvpnProfile!, r.ServerHost, r.BypassLan, serverIps[0]);
        }
        catch (InvalidDataException e)
        {
            throw EngineHelpers.Failed(r.Protocol, e.Message);
        }

        var mgmtPassword = Convert.ToHexString(RandomNumberGenerator.GetBytes(24));
        var id = Guid.NewGuid().ToString("N");
        _profilePath = SecureDirs.WriteFile("openvpn", $"{id}.ovpn", profile);
        _pwPath = SecureDirs.WriteFile("openvpn", $"{id}.pw", mgmtPassword + "\n");
        var port = FreePort();

        _proc = Process.Start(ProcessRunner.Info(exe,
        [
            "--config", _profilePath,
            "--management", "127.0.0.1", port.ToString(), _pwPath,
            "--management-query-passwords",
            "--management-hold",
            "--management-forget-disconnect",
            "--auth-retry", "none",
            "--connect-retry-max", "3",
        ])) ?? throw EngineHelpers.Failed(r.Protocol, "openvpn.exe did not start");
        _proc.OutputDataReceived += (_, e) => { if (e.Data is { Length: > 0 } d) _lastLog = d; };
        _proc.ErrorDataReceived += (_, e) => { if (e.Data is { Length: > 0 } d) _lastLog = d; };
        _proc.BeginOutputReadLine();
        _proc.BeginErrorReadLine();

        try
        {
            await ConnectManagementAsync(port, mgmtPassword, ct);
        }
        finally
        {
            SecureDirs.DeleteQuietly(_pwPath); // read at start-up, no longer needed
        }
        _ = Task.Run(() => ReadManagementAsync(r));
        await SendAsync("state on");
        await SendAsync("bytecount 2");
        await SendAsync("hold release");

        _pending = r;
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(r.Protocol == VpnProtocolKind.OpenVpnTcp ? 45 : 30));
        try
        {
            var ip = await _connected.Task.WaitAsync(timeout.Token);
            _up = true;
            _pending = null;
            return ip;
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            throw Failure ?? EngineHelpers.Timeout(r.Protocol, "step_tunnel");
        }
    }

    private ConnectRequest? _pending;

    private async Task ConnectManagementAsync(int port, string password, CancellationToken ct)
    {
        var until = DateTime.UtcNow.AddSeconds(10);
        while (true)
        {
            ct.ThrowIfCancellationRequested();
            if (_proc!.HasExited) throw EngineHelpers.Failed(VpnProtocolKind.OpenVpnUdp, _lastLog);
            try
            {
                _mgmt = new TcpClient();
                await _mgmt.ConnectAsync(IPAddress.Loopback, port, ct);
                break;
            }
            catch (SocketException) when (DateTime.UtcNow < until)
            {
                _mgmt?.Dispose();
                await Task.Delay(250, ct);
            }
        }
        var stream = _mgmt.GetStream();
        _writer = new StreamWriter(stream, new UTF8Encoding(false)) { NewLine = "\n", AutoFlush = true };
        // "ENTER PASSWORD:" comes without a newline; answer it straight away.
        var buf = new byte[64];
        var n = await stream.ReadAsync(buf, ct);
        if (!Encoding.ASCII.GetString(buf, 0, n).Contains("PASSWORD", StringComparison.OrdinalIgnoreCase))
            throw EngineHelpers.Failed(VpnProtocolKind.OpenVpnUdp, "Unexpected management greeting");
        await _writer.WriteLineAsync(password);
    }

    private readonly SemaphoreSlim _sendLock = new(1, 1);

    private async Task SendAsync(string line)
    {
        await _sendLock.WaitAsync();
        try { if (_writer is not null) await _writer.WriteLineAsync(line); }
        catch (IOException) { /* process ended */ }
        finally { _sendLock.Release(); }
    }

    /// <summary>Management interface quoting: values are validated (no quotes/backslashes), quoted anyway.</summary>
    private static string Quote(string s) => "\"" + s.Replace("\\", "\\\\").Replace("\"", "\\\"") + "\"";

    private async Task ReadManagementAsync(ConnectRequest r)
    {
        try
        {
            using var reader = new StreamReader(_mgmt!.GetStream(), Encoding.UTF8);
            while (await reader.ReadLineAsync() is { } line)
            {
                if (line.StartsWith(">PASSWORD:Need 'Auth'", StringComparison.Ordinal))
                {
                    await SendAsync($"username \"Auth\" {Quote(r.Username!)}");
                    await SendAsync($"password \"Auth\" {Quote(r.Password!)}");
                }
                else if (line.StartsWith(">PASSWORD:Verification Failed", StringComparison.Ordinal))
                {
                    Fail(new OpsError("err_login_failed"));
                }
                else if (line.StartsWith(">STATE:", StringComparison.Ordinal))
                {
                    // >STATE:time,STATE,detail,local_ip,remote_ip,...
                    var f = line[7..].Split(',');
                    if (f.Length > 3 && f[1] == "CONNECTED")
                    {
                        // CONNECTED,ERROR means a route could not be added (often a LAN route); the tunnel itself is up.
                        if (f[2] != "SUCCESS") log.LogWarning("OpenVPN connected with errors: {Log}", _lastLog);
                        _connected.TrySetResult(f[3]);
                    }
                    else if (f.Length > 1 && f[1] == "EXITING") Fail(new OpsError("err_connection_closed", EngineHelpers.DisplayName(r.Protocol)) { Detail = _lastLog });
                }
                else if (line.StartsWith(">BYTECOUNT:", StringComparison.Ordinal))
                {
                    var f = line[11..].Split(',');
                    if (f.Length == 2 && long.TryParse(f[0], out var rx) && long.TryParse(f[1], out var tx)) { _rx = rx; _tx = tx; }
                }
                else if (line.StartsWith(">FATAL:", StringComparison.Ordinal))
                {
                    Fail(EngineHelpers.Failed(r.Protocol, line[7..]));
                }
            }
        }
        catch (Exception e) when (e is IOException or ObjectDisposedException)
        {
            // management connection closed
        }
        if (!_stopping) Fail(new OpsError("err_connection_closed", EngineHelpers.DisplayName(r.Protocol)) { Detail = _lastLog });
    }

    private void Fail(OpsError e)
    {
        Failure ??= e;
        _connected.TrySetException(e);
        if (!_stopping) log.LogWarning("OpenVPN: {Key} {Detail}", e.Key, e.Detail);
    }

    public bool IsAlive => _up && Failure is null && _proc is { HasExited: false };

    public (long Rx, long Tx) Stats() => (_rx, _tx);

    public async Task StopAsync()
    {
        _stopping = true;
        _up = false;
        if (_proc is { HasExited: false })
        {
            await SendAsync("signal SIGTERM");
            try { await _proc.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(6)); }
            catch (TimeoutException) { try { _proc.Kill(true); } catch { /* gone */ } }
        }
        _mgmt?.Dispose();
        _proc?.Dispose();
        SecureDirs.DeleteQuietly(_profilePath);
        SecureDirs.DeleteQuietly(_pwPath);
    }

    private static int FreePort()
    {
        var l = new TcpListener(IPAddress.Loopback, 0);
        l.Start();
        var port = ((IPEndPoint)l.LocalEndpoint).Port;
        l.Stop();
        return port;
    }

    public async ValueTask DisposeAsync() => await StopAsync();
}
