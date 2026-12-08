using System.Security.AccessControl;
using System.Security.Principal;

namespace OpsVPN.Service.Infra;

/// <summary>
/// %ProgramData%\OpsVPN, readable and writable only by SYSTEM and Administrators
/// (inheritance from ProgramData, which lets every user create files, is removed).
/// Tunnel configs, the OpenVPN management password and kill-switch state live here.
/// </summary>
public static class SecureDirs
{
    public static string Root => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "OpsVPN");

    private static readonly object Sync = new();
    private static bool _locked;

    public static string Get(string? sub = null)
    {
        var root = Root;
        lock (Sync)
        {
            if (!_locked) { Lock(root); _locked = true; }
        }
        if (sub is null) return root;
        var dir = Path.Combine(root, sub);
        Directory.CreateDirectory(dir);
        return dir;
    }

    private static void Lock(string path)
    {
        var sec = new DirectorySecurity();
        sec.SetAccessRuleProtection(isProtected: true, preserveInheritance: false);
        sec.SetOwner(new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null));
        foreach (var sid in new[] { WellKnownSidType.LocalSystemSid, WellKnownSidType.BuiltinAdministratorsSid })
        {
            sec.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(sid, null), FileSystemRights.FullControl,
                InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit, PropagationFlags.None, AccessControlType.Allow));
        }
        var dir = new DirectoryInfo(path);
        if (dir.Exists)
        {
            // A user could have pre-created the folder (to keep access to it) or made it a
            // junction pointing elsewhere. Only Administrators/SYSTEM can own it legitimately.
            var owner = dir.GetAccessControl().GetOwner(typeof(SecurityIdentifier)) as SecurityIdentifier;
            var trusted = owner is not null && (owner.IsWellKnown(WellKnownSidType.BuiltinAdministratorsSid) || owner.IsWellKnown(WellKnownSidType.LocalSystemSid));
            if (dir.Attributes.HasFlag(FileAttributes.ReparsePoint)) dir.Delete();
            else if (!trusted) dir.Delete(recursive: true);
            dir.Refresh();
        }
        if (dir.Exists) dir.SetAccessControl(sec);
        else dir.Create(sec);
    }

    /// <summary>Writes a file in a locked folder and returns its path.</summary>
    public static string WriteFile(string sub, string name, string content)
    {
        var path = Path.Combine(Get(sub), name);
        File.WriteAllText(path, content);
        return path;
    }

    public static void DeleteQuietly(string? path)
    {
        try { if (path is not null && File.Exists(path)) File.Delete(path); } catch { /* best effort */ }
    }
}
