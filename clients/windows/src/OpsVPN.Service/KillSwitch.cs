using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Text.Json;
using OpsVPN.Core.Vpn;
using OpsVPN.Service.Infra;

namespace OpsVPN.Service;

/// <summary>
/// Kill switch and DNS leak guard on Windows Firewall (see <see cref="KillSwitchRules"/>).
/// Rules are replaced add-new-then-delete-old so there is never a moment without them.
/// If a firewall profile is off it is switched on while the rules are active and
/// switched back afterwards; that state is kept on disk to survive a crash.
/// </summary>
public sealed class KillSwitch(ILogger<KillSwitch> log)
{
    private readonly SemaphoreSlim _gate = new(1, 1);
    private List<string> _activeNames = [];
    private int _generation;

    public bool Active => _activeNames.Count > 0;

    private sealed record Saved(List<string> ProfilesTurnedOn);
    private static string StatePath => Path.Combine(SecureDirs.Get(), "firewall-state.json");
    private static string Netsh => ProcessRunner.System32("netsh.exe");

    /// <summary>Blocks everything except the VPN server (and the tunnel, once <paramref name="tunnelIp"/> is known).</summary>
    public async Task ApplyAsync(IReadOnlyCollection<string> serverIps, string? tunnelIp, bool bypassLan, bool killSwitch)
    {
        await _gate.WaitAsync();
        try
        {
            var rules = new List<string[]>();
            if (killSwitch) rules.AddRange(KillSwitchRules.Build(serverIps, tunnelIp, bypassLan, LocalInfrastructure()));
            else if (tunnelIp is not null) rules.AddRange(KillSwitchRules.BuildDnsGuard(tunnelIp));
            if (rules.Count == 0) { await RemoveLockedAsync(); return; }

            await EnsureFirewallOnAsync();
            var gen = ++_generation;
            var names = new List<string>();
            foreach (var rule in rules)
            {
                var named = rule.Select(a => a.StartsWith("name=") ? $"{a} #{gen}" : a).ToArray();
                var r = await ProcessRunner.RunAsync(Netsh, named, TimeSpan.FromSeconds(20));
                if (r.ExitCode != 0) throw new InvalidOperationException($"netsh: {r.Output.Trim()}");
                names.Add(named.First(a => a.StartsWith("name="))[5..]);
            }
            var old = _activeNames;
            _activeNames = names;
            foreach (var n in old) await DeleteRuleAsync(n);
            log.LogInformation("Firewall rules applied ({Kind}, tunnel {Tunnel})", killSwitch ? "kill switch" : "DNS guard", tunnelIp ?? "-");
        }
        finally
        {
            _gate.Release();
        }
    }

    public async Task RemoveAsync()
    {
        await _gate.WaitAsync();
        try { await RemoveLockedAsync(); }
        finally { _gate.Release(); }
    }

    private async Task RemoveLockedAsync()
    {
        // Delete the whole group: also catches rules left by a crashed or older service.
        await ProcessRunner.RunAsync(Netsh, KillSwitchRules.DeleteAll(), TimeSpan.FromSeconds(20));
        _activeNames = [];
        await RestoreFirewallStateAsync();
    }

    private static List<string> LocalInfrastructure()
    {
        var list = new List<string>();
        foreach (var nic in NetworkInterface.GetAllNetworkInterfaces())
        {
            if (nic.OperationalStatus != OperationalStatus.Up) continue;
            var p = nic.GetIPProperties();
            list.AddRange(p.GatewayAddresses.Select(g => g.Address).Concat(p.DhcpServerAddresses)
                .Where(a => a.AddressFamily == AddressFamily.InterNetwork && !IPAddress.Any.Equals(a)).Select(a => a.ToString()));
        }
        return list;
    }

    private async Task DeleteRuleAsync(string name) =>
        await ProcessRunner.RunAsync(Netsh, ["advfirewall", "firewall", "delete", "rule", $"name={name}"], TimeSpan.FromSeconds(20));

    private async Task EnsureFirewallOnAsync()
    {
        if (File.Exists(StatePath)) return; // already handled for this session
        var turnedOn = new List<string>();
        foreach (var profile in new[] { "domainprofile", "privateprofile", "publicprofile" })
        {
            var r = await ProcessRunner.RunAsync(Netsh, ["advfirewall", "show", profile, "state"], TimeSpan.FromSeconds(15));
            if (r.Output.Contains("OFF", StringComparison.OrdinalIgnoreCase))
            {
                await ProcessRunner.RunAsync(Netsh, ["advfirewall", "set", profile, "state", "on"], TimeSpan.FromSeconds(15));
                turnedOn.Add(profile);
            }
        }
        File.WriteAllText(StatePath, JsonSerializer.Serialize(new Saved(turnedOn)));
    }

    private async Task RestoreFirewallStateAsync()
    {
        if (!File.Exists(StatePath)) return;
        try
        {
            var saved = JsonSerializer.Deserialize<Saved>(File.ReadAllText(StatePath));
            foreach (var profile in saved?.ProfilesTurnedOn ?? [])
                if (profile is "domainprofile" or "privateprofile" or "publicprofile")
                    await ProcessRunner.RunAsync(Netsh, ["advfirewall", "set", profile, "state", "off"], TimeSpan.FromSeconds(15));
        }
        catch (Exception e)
        {
            log.LogWarning(e, "Could not restore the firewall state");
        }
        SecureDirs.DeleteQuietly(StatePath);
    }
}
