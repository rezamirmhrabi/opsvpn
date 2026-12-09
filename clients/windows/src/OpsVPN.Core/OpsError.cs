namespace OpsVPN.Core;

/// <summary>
/// An error the UI shows in the user's language: <see cref="Key"/> is a key of the
/// shared translations (clients/i18n) and <see cref="Args"/> fills its placeholders.
/// </summary>
public sealed class OpsError : Exception
{
    public string Key { get; }
    public object[] Args { get; }
    public int Status { get; init; }
    public string? Detail { get; init; }
    /// <summary>Machine-readable reason from the API, e.g. "device_removed".</summary>
    public string? Code { get; init; }

    public OpsError(string key, params object[] args) : base(key)
    {
        Key = key;
        Args = args;
    }
}
