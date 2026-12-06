using System.IO.Pipes;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using System.Text.Json;
using OpsVPN.Core.Vpn;
using OpsVPN.Service.Engines;

namespace OpsVPN.Service;

public sealed class VpnServiceWorker : BackgroundService
{
    private readonly ILogger<VpnServiceWorker> _logger;
    private readonly Dictionary<VpnProtocolKind, IVpnEngine> _engines;

    private IVpnEngine? _activeEngine;
    private ConnectionStatus _status = ConnectionStatus.Disconnected;
    private string? _activeServer;
    private VpnProtocolKind? _activeProtocol;
    private string? _lastError;

    public VpnServiceWorker(ILogger<VpnServiceWorker> logger)
    {
        _logger = logger;
        _engines = new Dictionary<VpnProtocolKind, IVpnEngine>
        {
            [VpnProtocolKind.WireGuard] = new WireGuardWindowsEngine(),
            [VpnProtocolKind.Ikev2] = new Ikev2WindowsEngine(),
            [VpnProtocolKind.OpenVpnUdp] = new OpenVpnWindowsEngine(VpnProtocolKind.OpenVpnUdp),
            [VpnProtocolKind.OpenVpnTcp] = new OpenVpnWindowsEngine(VpnProtocolKind.OpenVpnTcp),
            [VpnProtocolKind.OpenConnect] = new OpenConnectWindowsEngine(),
        };
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        _logger.LogInformation("OpsVPN Service listening on Named Pipe {Pipe}", OpsPipeConstants.PipeName);

        while (!stoppingToken.IsCancellationRequested)
        {
            var security = new PipeSecurity();
            security.AddAccessRule(new PipeAccessRule(
                new SecurityIdentifier(WellKnownSidType.AuthenticatedUserSid, null),
                PipeAccessRights.ReadWrite,
                AccessControlType.Allow));

            await using var server = NamedPipeServerStreamAcl.Create(
                OpsPipeConstants.PipeName,
                PipeDirection.InOut,
                NamedPipeServerStream.MaxAllowedServerInstances,
                PipeTransmissionMode.Message,
                PipeOptions.Asynchronous,
                4096,
                4096,
                security);

            await server.WaitForConnectionAsync(stoppingToken);

            try
            {
                using var reader = new StreamReader(server, Encoding.UTF8, leaveOpen: true);
                var line = await reader.ReadLineAsync(stoppingToken);
                if (string.IsNullOrWhiteSpace(line)) continue;

                var req = JsonSerializer.Deserialize<PipeRequest>(line);
                var resp = await HandleRequestAsync(req, stoppingToken);

                var respJson = JsonSerializer.Serialize(resp) + "\n";
                var respBytes = Encoding.UTF8.GetBytes(respJson);
                await server.WriteAsync(respBytes, stoppingToken);
                await server.FlushAsync(stoppingToken);
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Pipe request error");
            }
        }
    }

    private async Task<PipeResponse> HandleRequestAsync(PipeRequest? req, CancellationToken ct)
    {
        if (req == null) return CurrentResponse();

        switch (req.Action)
        {
            case "STATUS":
                return CurrentResponse();

            case "DISCONNECT":
                if (_activeEngine != null)
                {
                    await _activeEngine.DisconnectAsync(ct);
                    _activeEngine = null;
                }
                _status = ConnectionStatus.Disconnected;
                _activeServer = null;
                _activeProtocol = null;
                _lastError = null;
                return CurrentResponse();

            case "CONNECT" when req.Connect != null:
                if (_activeEngine != null)
                {
                    await _activeEngine.DisconnectAsync(ct);
                    _activeEngine = null;
                }
                _status = ConnectionStatus.Connecting;
                _activeServer = req.Connect.ServerName;
                _activeProtocol = req.Connect.Protocol;
                _lastError = null;

                try
                {
                    var engine = _engines[req.Connect.Protocol];
                    await engine.ConnectAsync(req.Connect, ct);
                    _activeEngine = engine;
                    _status = ConnectionStatus.Connected;
                }
                catch (Exception ex)
                {
                    _status = ConnectionStatus.Error;
                    _lastError = ex.Message;
                }
                return CurrentResponse();

            default:
                return CurrentResponse();
        }
    }

    private PipeResponse CurrentResponse() =>
        new(_status, _activeServer, _activeProtocol, _lastError);
}
