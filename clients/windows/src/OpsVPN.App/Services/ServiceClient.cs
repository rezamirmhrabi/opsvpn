using System.IO.Pipes;
using System.Security.Principal;
using OpsVPN.Core;
using OpsVPN.Core.Vpn;

namespace OpsVPN.App.Services;

/// <summary>
/// Client side of the control pipe. Before sending anything (requests carry the VPN
/// password) it checks that the pipe belongs to SYSTEM, i.e. was created by the OpsVPN
/// service and not by another program squatting the name.
/// </summary>
public sealed class ServiceClient : IDisposable
{
    private NamedPipeClientStream? _pipe;
    private readonly SemaphoreSlim _lock = new(1, 1);

    public async Task<IpcStatus> SendAsync(IpcRequest request, TimeSpan? timeout = null)
    {
        await _lock.WaitAsync();
        try
        {
            using var cts = new CancellationTokenSource(timeout ?? TimeSpan.FromSeconds(10));
            for (var attempt = 0; ; attempt++)
            {
                try
                {
                    var pipe = await ConnectAsync(cts.Token);
                    await Ipc.WriteAsync(pipe, request, cts.Token);
                    return await Ipc.ReadAsync<IpcStatus>(pipe, cts.Token) ?? throw new IOException("empty");
                }
                catch (Exception e) when (e is IOException or EndOfStreamException or ObjectDisposedException && attempt == 0)
                {
                    Reset(); // the service restarted: reconnect once
                }
            }
        }
        catch (Exception e) when (e is TimeoutException or IOException or OperationCanceledException or UnauthorizedAccessException or EndOfStreamException)
        {
            Reset();
            throw new OpsError("err_service") { Detail = e is UnauthorizedAccessException ? "access denied" : null };
        }
        finally
        {
            _lock.Release();
        }
    }

    private async Task<NamedPipeClientStream> ConnectAsync(CancellationToken ct)
    {
        if (_pipe is { IsConnected: true }) return _pipe;
        Reset();
        var pipe = new NamedPipeClientStream(".", Ipc.PipeName, PipeDirection.InOut, PipeOptions.Asynchronous, TokenImpersonationLevel.Identification);
        await pipe.ConnectAsync(3000, ct);
        var owner = pipe.GetAccessControl().GetOwner(typeof(SecurityIdentifier)) as SecurityIdentifier;
        if (owner is null || !owner.IsWellKnown(WellKnownSidType.LocalSystemSid))
        {
            await pipe.DisposeAsync();
            throw new UnauthorizedAccessException("The control pipe is not owned by the OpsVPN service");
        }
        _pipe = pipe;
        return pipe;
    }

    private void Reset()
    {
        try { _pipe?.Dispose(); } catch { /* ignore */ }
        _pipe = null;
    }

    public void Dispose() => Reset();
}
