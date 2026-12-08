using System.ComponentModel;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Cryptography.X509Certificates;
using System.Security.Principal;
using System.Text;
using OpsVPN.Core;
using OpsVPN.Core.Vpn;

namespace OpsVPN.Service;

/// <summary>
/// The service's only door. Who may come in:
///  • the pipe's ACL lets SYSTEM, Administrators and interactively signed-in users
///    connect (no network logons, no services, no other sessions' remote access);
///  • the first instance is created with FILE_FLAG_FIRST_PIPE_INSTANCE so nobody can
///    squat the name before the service starts;
///  • every client process must be OpsVPN.exe from this service's own install folder
///    (Program Files, not user-writable) and, when the service is code-signed, signed
///    with the same certificate.
/// What they may ask: STATUS, CONNECT with a typed and validated request, DISCONNECT.
/// Messages are length-prefixed and limited to 256 KiB.
/// </summary>
public sealed class PipeServer(VpnController vpn, ILogger<PipeServer> log) : BackgroundService
{
    private const int MaxClients = 4;
    private static readonly string AppPath = Path.Combine(AppContext.BaseDirectory, "OpsVPN.exe");
    private static readonly Lazy<string?> OwnSigner = new(() => SignerThumbprint(Environment.ProcessPath!));

    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        var first = true;
        var clients = new List<Task>();
        while (!stop.IsCancellationRequested)
        {
            NamedPipeServerStream pipe;
            try
            {
                pipe = Create(first);
                first = false;
            }
            catch (Exception e)
            {
                log.LogError(e, "Cannot create the control pipe");
                await Task.Delay(2000, stop);
                continue;
            }
            try
            {
                await pipe.WaitForConnectionAsync(stop);
            }
            catch (OperationCanceledException)
            {
                await pipe.DisposeAsync();
                break;
            }
            clients.RemoveAll(t => t.IsCompleted);
            clients.Add(Task.Run(() => ServeAsync(pipe, stop), stop));
        }
        await vpn.DisposeAsync();
    }

    private static NamedPipeServerStream Create(bool first)
    {
        var acl = new PipeSecurity();
        acl.SetOwner(new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null));
        acl.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null), PipeAccessRights.FullControl, AccessControlType.Allow));
        acl.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null), PipeAccessRights.FullControl, AccessControlType.Allow));
        acl.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.InteractiveSid, null), PipeAccessRights.ReadWrite, AccessControlType.Allow));
        acl.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.NetworkSid, null), PipeAccessRights.FullControl, AccessControlType.Deny));
        var options = PipeOptions.Asynchronous | PipeOptions.WriteThrough | (first ? PipeOptions.FirstPipeInstance : 0);
        return NamedPipeServerStreamAcl.Create(Ipc.PipeName, PipeDirection.InOut, MaxClients, PipeTransmissionMode.Byte, options, 64 * 1024, 64 * 1024, acl);
    }

    private async Task ServeAsync(NamedPipeServerStream pipe, CancellationToken stop)
    {
        await using var _ = pipe;
        try
        {
            if (!IsTrustedClient(pipe, out var why))
            {
                log.LogWarning("Refused a control connection: {Reason}", why);
                return;
            }
            while (pipe.IsConnected && !stop.IsCancellationRequested)
            {
                IpcRequest? req;
                using (var idle = CancellationTokenSource.CreateLinkedTokenSource(stop))
                {
                    idle.CancelAfter(TimeSpan.FromMinutes(10));
                    req = await Ipc.ReadAsync<IpcRequest>(pipe, idle.Token);
                }
                if (req is null) break;
                await Ipc.WriteAsync(pipe, await HandleAsync(req), stop);
            }
        }
        catch (Exception e) when (e is EndOfStreamException or IOException or OperationCanceledException or InvalidDataException or System.Text.Json.JsonException)
        {
            // client went away or sent garbage
        }
        catch (Exception e)
        {
            log.LogError(e, "Control connection failed");
        }
    }

    private async Task<IpcStatus> HandleAsync(IpcRequest req)
    {
        try
        {
            return req.Op switch
            {
                "STATUS" => vpn.Status,
                "CONNECT" when req.Connect is not null => await vpn.ConnectAsync(req.Connect),
                "DISCONNECT" => await vpn.DisconnectAsync(),
                _ => vpn.Status with { ErrorKey = "err_generic", ErrorDetail = "Unknown request" },
            };
        }
        catch (ArgumentException e)
        {
            return vpn.Status with { Status = ConnectionStatus.Error, ErrorKey = "err_generic", ErrorDetail = e.Message };
        }
    }

    // ---------------------------------------------------------------- client check

    private static bool IsTrustedClient(NamedPipeServerStream pipe, out string why)
    {
        why = "";
        if (!GetNamedPipeClientProcessId(pipe.SafePipeHandle, out var pid)) { why = "no client pid"; return false; }
        var path = ProcessPath(pid);
        if (path is null) { why = $"cannot read process {pid}"; return false; }
        if (!string.Equals(Path.GetFullPath(path), Path.GetFullPath(AppPath), StringComparison.OrdinalIgnoreCase))
        {
            why = $"unexpected client {path}";
            return false;
        }
        if (OwnSigner.Value is { } signer && SignerThumbprint(path) != signer)
        {
            why = "client signature does not match";
            return false;
        }
        return true;
    }

    private static string? SignerThumbprint(string file)
    {
        try
        {
#pragma warning disable SYSLIB0057
            using var cert = new X509Certificate2(X509Certificate.CreateFromSignedFile(file));
#pragma warning restore SYSLIB0057
            return cert.Thumbprint;
        }
        catch
        {
            return null; // not signed
        }
    }

    private static string? ProcessPath(uint pid)
    {
        const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
        var h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
        if (h == IntPtr.Zero) return null;
        try
        {
            var sb = new StringBuilder(1024);
            var size = sb.Capacity;
            return QueryFullProcessImageName(h, 0, sb, ref size) ? sb.ToString() : null;
        }
        finally
        {
            CloseHandle(h);
        }
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool GetNamedPipeClientProcessId(Microsoft.Win32.SafeHandles.SafePipeHandle pipe, out uint clientProcessId);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool QueryFullProcessImageName(IntPtr process, int flags, StringBuilder name, ref int size);

    [DllImport("kernel32.dll")]
    private static extern bool CloseHandle(IntPtr handle);
}
