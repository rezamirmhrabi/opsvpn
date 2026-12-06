using System.IO;
using System.IO.Pipes;
using System.Text;
using System.Text.Json;
using OpsVPN.Core.Vpn;

namespace OpsVPN.App;

public sealed class PipeControlClient
{
    public async Task<PipeResponse> SendAsync(PipeRequest request, CancellationToken ct = default)
    {
        await using var client = new NamedPipeClientStream(
            ".",
            OpsPipeConstants.PipeName,
            PipeDirection.InOut,
            PipeOptions.Asynchronous);

        await client.ConnectAsync(3000, ct);

        var json = JsonSerializer.Serialize(request) + "\n";
        var bytes = Encoding.UTF8.GetBytes(json);
        await client.WriteAsync(bytes, ct);
        await client.FlushAsync(ct);

        using var reader = new StreamReader(client, Encoding.UTF8, leaveOpen: true);
        var respLine = await reader.ReadLineAsync(ct);
        if (string.IsNullOrWhiteSpace(respLine))
            return new PipeResponse(ConnectionStatus.Disconnected);

        return JsonSerializer.Deserialize<PipeResponse>(respLine)
               ?? new PipeResponse(ConnectionStatus.Disconnected);
    }
}
