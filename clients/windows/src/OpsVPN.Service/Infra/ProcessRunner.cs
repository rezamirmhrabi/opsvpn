using System.Diagnostics;
using System.Text;

namespace OpsVPN.Service.Infra;

/// <summary>
/// Starts programs by absolute path with an argument list (no shell, no string
/// concatenation, no PATH lookup: the service runs as SYSTEM).
/// </summary>
public static class ProcessRunner
{
    public static string System32(string exe) => Path.Combine(Environment.SystemDirectory, exe);
    public static string PowerShell => Path.Combine(Environment.SystemDirectory, "WindowsPowerShell", "v1.0", "powershell.exe");

    public sealed record Result(int ExitCode, string Output);

    public static ProcessStartInfo Info(string exe, IEnumerable<string> args)
    {
        if (!Path.IsPathFullyQualified(exe)) throw new ArgumentException("Absolute path required", nameof(exe));
        var psi = new ProcessStartInfo(exe)
        {
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            RedirectStandardInput = true,
            StandardOutputEncoding = Encoding.UTF8,
            StandardErrorEncoding = Encoding.UTF8,
            WorkingDirectory = Path.GetDirectoryName(exe)!,
        };
        foreach (var a in args) psi.ArgumentList.Add(a);
        return psi;
    }

    public static async Task<Result> RunAsync(string exe, IEnumerable<string> args, TimeSpan timeout, CancellationToken ct = default, string? stdin = null)
    {
        using var p = Process.Start(Info(exe, args)) ?? throw new InvalidOperationException($"Could not start {Path.GetFileName(exe)}");
        var output = new StringBuilder();
        var lockObj = new object();
        p.OutputDataReceived += (_, e) => { if (e.Data is not null) lock (lockObj) if (output.Length < 64_000) output.AppendLine(e.Data); };
        p.ErrorDataReceived += (_, e) => { if (e.Data is not null) lock (lockObj) if (output.Length < 64_000) output.AppendLine(e.Data); };
        p.BeginOutputReadLine();
        p.BeginErrorReadLine();
        if (stdin is not null) await p.StandardInput.WriteAsync(stdin);
        p.StandardInput.Close();
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        cts.CancelAfter(timeout);
        try
        {
            await p.WaitForExitAsync(cts.Token);
        }
        catch (OperationCanceledException)
        {
            try { p.Kill(entireProcessTree: true); } catch { /* already gone */ }
            throw new TimeoutException($"{Path.GetFileName(exe)} did not finish in time");
        }
        lock (lockObj) return new Result(p.ExitCode, output.ToString());
    }

    /// <summary>PowerShell with the script passed as -EncodedCommand (no quoting issues; values must still be validated).</summary>
    public static Task<Result> PowerShellAsync(string script, TimeSpan timeout, CancellationToken ct = default) =>
        RunAsync(PowerShell, ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand",
            Convert.ToBase64String(Encoding.Unicode.GetBytes(script))], timeout, ct);
}
