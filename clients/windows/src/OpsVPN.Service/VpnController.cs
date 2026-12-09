using System.Net;
using System.Net.Sockets;
using OpsVPN.Core;
using OpsVPN.Core.Validation;
using OpsVPN.Core.Vpn;
using OpsVPN.Service.Engines;

namespace OpsVPN.Service;

/// <summary>
/// Owns the one active tunnel. Operations are serialized; a dropped tunnel is
/// reconnected automatically (kill switch kept on meanwhile) before giving up.
/// </summary>
public sealed class VpnController : IAsyncDisposable
{
    private static readonly TimeSpan[] RetryDelays = [TimeSpan.FromSeconds(2), TimeSpan.FromSeconds(5), TimeSpan.FromSeconds(10), TimeSpan.FromSeconds(20), TimeSpan.FromSeconds(30)];

    private readonly ILogger<VpnController> _log;
    private readonly ILoggerFactory _logs;
    private readonly KillSwitch _killSwitch;
    private readonly SemaphoreSlim _op = new(1, 1);
    private readonly Timer _watchdog;

    private IVpnEngine? _engine;
    private ConnectRequest? _request;
    private List<string> _serverIps = [];
    private CancellationTokenSource? _connectCts;
    private volatile IpcStatus _status = new();
    private int _retry;

    public VpnController(ILogger<VpnController> log, ILoggerFactory logs, KillSwitch killSwitch)
    {
        _log = log;
        _logs = logs;
        _killSwitch = killSwitch;
        _watchdog = new Timer(_ => _ = WatchAsync(), null, TimeSpan.FromSeconds(3), TimeSpan.FromSeconds(3));
        // Rules left by a previous run (crash, reboot): start clean.
        _ = _killSwitch.RemoveAsync();
    }

    public IpcStatus Status
    {
        get
        {
            var s = _status;
            if (s.Status == ConnectionStatus.Connected && _engine is { } e)
            {
                var (rx, tx) = e.Stats();
                s = s with { RxBytes = rx, TxBytes = tx };
            }
            return s with { KillSwitchActive = _killSwitch.Active };
        }
    }

    public async Task<IpcStatus> ConnectAsync(ConnectRequest request)
    {
        Validate.ConnectRequest(request); // throws ArgumentException → reported as err_generic
        _connectCts?.Cancel(); // a newer request wins over one still connecting
        await _op.WaitAsync();
        try
        {
            await StopEngineAsync(keepKillSwitch: request.KillSwitch);
            _request = request;
            _retry = 0;
            _connectCts = new CancellationTokenSource();
            await StartLockedAsync(_connectCts.Token);
        }
        finally
        {
            _op.Release();
        }
        return Status;
    }

    public async Task<IpcStatus> DisconnectAsync()
    {
        _connectCts?.Cancel();
        await _op.WaitAsync();
        try
        {
            _request = null;
            _status = _status with { Status = ConnectionStatus.Disconnecting };
            await StopEngineAsync(keepKillSwitch: false);
            _status = new IpcStatus();
        }
        finally
        {
            _op.Release();
        }
        return Status;
    }

    private async Task StartLockedAsync(CancellationToken ct)
    {
        var r = _request!;
        _status = new IpcStatus { Status = ConnectionStatus.Connecting, Protocol = r.Protocol, ServerId = r.ServerId, ServerName = r.ServerName };
        try
        {
            if (_serverIps.Count == 0 || _retry == 0) _serverIps = await ResolveAsync(r.ServerHost, ct);
            if (r.KillSwitch) await _killSwitch.ApplyAsync(_serverIps, null, r.BypassLan, killSwitch: true);

            _engine = r.Protocol switch
            {
                VpnProtocolKind.WireGuard => new WireGuardEngine(),
                VpnProtocolKind.OpenVpnUdp or VpnProtocolKind.OpenVpnTcp => new OpenVpnEngine(_logs.CreateLogger("OpenVPN")),
                VpnProtocolKind.OpenConnect => new OpenConnectEngine(_logs.CreateLogger("OpenConnect")),
                _ => new Ikev2Engine(),
            };
            var tunnelIp = await _engine.StartAsync(r, _serverIps, ct);
            if (!Validate.IsIpv4(tunnelIp)) throw EngineHelpers.Failed(r.Protocol, "No tunnel address");
            await _killSwitch.ApplyAsync(_serverIps, tunnelIp, r.BypassLan, r.KillSwitch);
            _retry = 0;
            _status = _status with { Status = ConnectionStatus.Connected, TunnelIp = tunnelIp, ConnectedAt = _status.ConnectedAt ?? DateTimeOffset.UtcNow };
            _log.LogInformation("Connected: {Protocol} to {Server}", r.Protocol, r.ServerId);
        }
        catch (Exception e)
        {
            await StopEngineAsync(keepKillSwitch: r.KillSwitch && !ct.IsCancellationRequested);
            if (ct.IsCancellationRequested) return;
            var err = e as OpsError ?? (e is ArgumentException or InvalidDataException
                ? new OpsError("err_generic") { Detail = e.Message }
                : EngineHelpers.Failed(r.Protocol, e.Message));
            _log.LogWarning("Connect failed: {Key} {Detail}", err.Key, err.Detail);
            _status = Error(err);
            if (!r.KillSwitch) _request = null;
        }
    }

    private IpcStatus Error(OpsError err) => _status with
    {
        Status = ConnectionStatus.Error,
        ErrorKey = err.Key,
        ErrorArgs = err.Args.Select(a => a.ToString() ?? "").ToArray(),
        ErrorDetail = err.Detail is { Length: > 300 } d ? d[..300] : err.Detail,
    };

    /// <summary>Notices a dropped tunnel and reconnects with backoff.</summary>
    private async Task WatchAsync()
    {
        if (_status.Status != ConnectionStatus.Connected || _engine is null || _engine.IsAlive) return;
        if (!await _op.WaitAsync(0)) return;
        try
        {
            if (_engine is null || _engine.IsAlive || _request is null) return;
            var failure = _engine.Failure ?? new OpsError("err_connection_closed", EngineHelpers.DisplayName(_request.Protocol));
            _log.LogWarning("Tunnel dropped: {Key} {Detail}", failure.Key, failure.Detail);
            var wantKill = _request.KillSwitch;
            await StopEngineAsync(keepKillSwitch: wantKill);
            // Wrong credentials will not fix themselves: stop instead of retrying.
            while (failure.Key != "err_login_failed" && _retry < RetryDelays.Length && _request is not null)
            {
                _status = _status with { Status = ConnectionStatus.Connecting };
                var ct = (_connectCts = new CancellationTokenSource()).Token;
                try { await Task.Delay(RetryDelays[_retry++], ct); } catch (OperationCanceledException) { return; }
                await StartLockedAsync(ct);
                if (_status.Status == ConnectionStatus.Connected) return;
            }
            _status = Error(failure) with { ConnectedAt = null };
        }
        finally
        {
            _op.Release();
        }
    }

    private async Task StopEngineAsync(bool keepKillSwitch)
    {
        if (_engine is { } e)
        {
            _engine = null;
            try { await e.StopAsync(); } catch (Exception ex) { _log.LogWarning(ex, "Stopping the tunnel failed"); }
        }
        if (!keepKillSwitch) await _killSwitch.RemoveAsync();
    }

    private static async Task<List<string>> ResolveAsync(string host, CancellationToken ct)
    {
        try
        {
            using var t = CancellationTokenSource.CreateLinkedTokenSource(ct);
            t.CancelAfter(TimeSpan.FromSeconds(10));
            var ips = (await Dns.GetHostAddressesAsync(host, AddressFamily.InterNetwork, t.Token))
                .Select(a => a.ToString()).Where(Validate.IsPublicIpv4).Distinct().Take(8).ToList();
            return ips.Count > 0 ? ips : throw new OpsError("err_no_connection");
        }
        catch (SocketException)
        {
            throw new OpsError("err_no_connection");
        }
    }

    public async ValueTask DisposeAsync()
    {
        await _watchdog.DisposeAsync();
        _connectCts?.Cancel();
        await StopEngineAsync(keepKillSwitch: false);
    }
}
