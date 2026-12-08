using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using OpsVPN.Core;

namespace OpsVPN.App.Services;

/// <summary>
/// Browser sign-in for desktop apps (RFC 8252): the panel sends the browser back to
/// http://127.0.0.1:PORT/oauth/RANDOM?code=… . The random path makes the callback
/// unguessable, so another web page cannot feed this app someone else's sign-in.
/// A plain TcpListener is used (no HTTP.sys URL reservation needed).
/// </summary>
public static class LoopbackAuth
{
    public static async Task<string> SignInAsync(Func<string, Uri> startUrl, CancellationToken ct)
    {
        var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        try
        {
            var port = ((IPEndPoint)listener.LocalEndpoint).Port;
            var secret = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)).TrimEnd('=').Replace('+', '-').Replace('/', '_');
            var path = $"/oauth/{secret}";
            var url = startUrl($"http://127.0.0.1:{port}{path}");
            if (url.Scheme != Uri.UriSchemeHttps) throw new OpsError("err_generic");
            Process.Start(new ProcessStartInfo(url.AbsoluteUri) { UseShellExecute = true });

            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeout.CancelAfter(TimeSpan.FromMinutes(5));
            while (true)
            {
                TcpClient client;
                try { client = await listener.AcceptTcpClientAsync(timeout.Token); }
                catch (OperationCanceledException) { throw new OpsError("err_signin_cancelled"); }
                using (client)
                {
                    var target = await ReadRequestTargetAsync(client, timeout.Token);
                    if (target is null || !target.StartsWith(path + "?", StringComparison.Ordinal))
                    {
                        await RespondAsync(client, 404, "Not found");
                        continue; // not ours: keep waiting for the real callback
                    }
                    var query = System.Web.HttpUtility.ParseQueryString(target[(path.Length + 1)..]);
                    var code = query["code"];
                    var error = query["error"];
                    await RespondAsync(client, 200, I18n.T(code is not null ? "signin_done" : "err_signin_cancelled"));
                    if (code is not null) return code;
                    throw new OpsError(error == "cancelled" ? "err_signin_cancelled" : "err_generic") { Detail = error };
                }
            }
        }
        finally
        {
            listener.Stop();
        }
    }

    private static async Task<string?> ReadRequestTargetAsync(TcpClient client, CancellationToken ct)
    {
        var stream = client.GetStream();
        var buf = new byte[8192];
        var len = 0;
        using var t = CancellationTokenSource.CreateLinkedTokenSource(ct);
        t.CancelAfter(TimeSpan.FromSeconds(10));
        try
        {
            while (len < buf.Length)
            {
                var n = await stream.ReadAsync(buf.AsMemory(len), t.Token);
                if (n == 0) break;
                len += n;
                if (Encoding.ASCII.GetString(buf, 0, len).Contains("\r\n\r\n")) break;
            }
        }
        catch (OperationCanceledException) { return null; }
        var head = Encoding.ASCII.GetString(buf, 0, len);
        var first = head.Split("\r\n")[0].Split(' ');
        return first.Length == 3 && first[0] == "GET" ? first[1] : null;
    }

    private static async Task RespondAsync(TcpClient client, int status, string message)
    {
        var html = $"<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'><title>OpsVPN</title>"
                 + $"<body style='font:16px Segoe UI,sans-serif;display:grid;place-items:center;height:90vh;color:#2b1f2b;background:#faf7f5'>"
                 + $"<div style='text-align:center'><h2 style='color:#7b4a6a'>OpsVPN</h2><p>{WebUtility.HtmlEncode(message)}</p></div>";
        var body = Encoding.UTF8.GetBytes(html);
        var head = Encoding.ASCII.GetBytes($"HTTP/1.1 {status} {(status == 200 ? "OK" : "Not Found")}\r\nContent-Type: text/html; charset=utf-8\r\n"
            + $"Content-Length: {body.Length}\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nX-Content-Type-Options: nosniff\r\n"
            + "Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'\r\nConnection: close\r\n\r\n");
        try
        {
            var s = client.GetStream();
            await s.WriteAsync(head);
            await s.WriteAsync(body);
        }
        catch (IOException) { /* browser closed */ }
    }
}
