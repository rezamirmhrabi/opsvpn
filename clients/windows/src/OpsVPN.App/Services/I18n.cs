using System.Globalization;
using System.Text.Json;
using System.Windows;

namespace OpsVPN.App.Services;

/// <summary>The shared translations (clients/i18n, 16 languages) embedded in the app.</summary>
public static class I18n
{
    public static readonly (string Code, string Name)[] Languages =
    [
        ("en", "English"), ("fa", "فارسی"), ("fr", "Français"), ("de", "Deutsch"), ("es", "Español"),
        ("pt", "Português"), ("ru", "Русский"), ("tr", "Türkçe"), ("it", "Italiano"), ("id", "Bahasa Indonesia"),
        ("hi", "हिन्दी"), ("zh", "简体中文"), ("ko", "한국어"), ("ar", "العربية"), ("ary", "الدارجة"), ("ja", "日本語"), ("uk", "Українська"),
    ];

    private static Dictionary<string, JsonElement> _strings = new();
    private static Dictionary<string, JsonElement> _english = new();

    public static string Lang { get; private set; } = "en";
    public static bool Rtl => Lang is "fa" or "ar" or "ary";
    public static FlowDirection Flow => Rtl ? FlowDirection.RightToLeft : FlowDirection.LeftToRight;
    public static CultureInfo Culture { get; private set; } = CultureInfo.GetCultureInfo("en");

    /// <param name="code">A language code, or "" for the Windows display language.</param>
    public static void Use(string code)
    {
        if (string.IsNullOrEmpty(code))
        {
            var ui = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName;
            code = ui == "in" ? "id" : ui;
        }
        if (!Languages.Any(l => l.Code == code)) code = "en";
        _english = Load("en");
        _strings = code == "en" ? _english : Load(code);
        Lang = code;
        Culture = CultureInfo.GetCultureInfo(code switch { "zh" => "zh-Hans", "ary" => "ar-MA", _ => code });
    }

    private static Dictionary<string, JsonElement> Load(string code)
    {
        using var s = typeof(I18n).Assembly.GetManifestResourceStream($"i18n.{code}.json");
        return s is null ? new() : JsonSerializer.Deserialize<Dictionary<string, JsonElement>>(s) ?? new();
    }

    /// <summary>A string with Android-style placeholders (%1$s, %2$d) filled in.</summary>
    public static string T(string key, params object[] args)
    {
        var raw = Get(key) is { ValueKind: JsonValueKind.String } v ? v.GetString()! : key;
        return Fill(raw, args);
    }

    public static string Plural(string key, int n)
    {
        var el = Get(key);
        if (el is not { ValueKind: JsonValueKind.Object } obj) return T(key, n);
        var cat = PluralCategory(Lang, n);
        var text = obj.TryGetProperty(cat, out var c) ? c.GetString() : obj.TryGetProperty("other", out var o) ? o.GetString() : key;
        return Fill(text ?? key, [n]);
    }

    /// <summary>An error from the service or API: arguments starting with "@" are translation keys themselves.</summary>
    public static string Error(string key, IEnumerable<object>? args, string? detail = null)
    {
        var resolved = (args ?? []).Select(a => a?.ToString() is { Length: > 1 } s && s[0] == '@' ? T(s[1..]) : a ?? "").ToArray();
        var text = T(key, resolved);
        return string.IsNullOrWhiteSpace(detail) ? text : $"{text} ({detail})";
    }

    private static JsonElement? Get(string key) =>
        _strings.TryGetValue(key, out var v) ? v : _english.TryGetValue(key, out var e) ? e : null;

    private static string Fill(string s, object[] args)
    {
        for (var i = 0; i < args.Length; i++)
        {
            var value = args[i] is IFormattable f ? f.ToString(null, Culture) : args[i]?.ToString() ?? "";
            s = s.Replace($"%{i + 1}$s", value).Replace($"%{i + 1}$d", value);
        }
        return s.Replace("%%", "%");
    }

    /// <summary>CLDR cardinal plural rules for the 16 languages (integers).</summary>
    public static string PluralCategory(string lang, int n)
    {
        int m10 = n % 10, m100 = n % 100;
        return lang switch
        {
            "ru" or "uk" => m10 == 1 && m100 != 11 ? "one" : m10 is >= 2 and <= 4 && m100 is < 12 or > 14 ? "few" : "many",
            "ar" => n == 0 ? "zero" : n == 1 ? "one" : n == 2 ? "two" : m100 is >= 3 and <= 10 ? "few" : m100 is >= 11 and <= 99 ? "many" : "other",
            "fr" or "hi" or "fa" or "pt" => n is 0 or 1 ? "one" : "other",
            "zh" or "ja" or "ko" or "id" => "other",
            _ => n == 1 ? "one" : "other",
        };
    }

    public static string Date(string? iso) =>
        DateTimeOffset.TryParse(iso, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var d)
            ? d.ToLocalTime().ToString("d MMM yyyy", Culture) : "—";

    public static string Bytes(long b)
    {
        string[] units = ["B", "KB", "MB", "GB", "TB"];
        double v = b;
        var i = 0;
        while (v >= 1024 && i < units.Length - 1) { v /= 1024; i++; }
        return (i == 0 ? v.ToString("0", Culture) : v.ToString(v < 10 ? "0.0" : "0", Culture)) + " " + units[i];
    }
}
