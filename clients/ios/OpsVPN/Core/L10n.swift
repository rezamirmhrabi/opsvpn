import Foundation
import SwiftUI

/// The shared translations (clients/i18n, 17 languages) bundled as Resources/i18n/<lang>.json.
/// The app has its own language picker, so it does not use Localizable.strings.
enum L10n {
    static let languages: [(code: String, name: String)] = [
        ("en", "English"), ("fa", "فارسی"), ("fr", "Français"), ("de", "Deutsch"), ("es", "Español"),
        ("pt", "Português"), ("ru", "Русский"), ("tr", "Türkçe"), ("it", "Italiano"), ("id", "Bahasa Indonesia"),
        ("hi", "हिन्दी"), ("zh", "简体中文"), ("ko", "한국어"), ("ar", "العربية"), ("ary", "الدارجة"), ("ja", "日本語"), ("uk", "Українська"),
    ]

    private(set) static var lang = "en"
    private static var strings: [String: Any] = [:]
    private static var english: [String: Any] = load("en")

    static var isRTL: Bool { ["fa", "ar", "ary"].contains(lang) }
    static var layoutDirection: LayoutDirection { isRTL ? .rightToLeft : .leftToRight }
    static var locale: Locale { Locale(identifier: lang == "ary" ? "ar_MA" : lang) }

    /// "" (or an unknown code) follows the iPhone's language.
    static func use(_ code: String) {
        var c = code
        if c.isEmpty || !languages.contains(where: { $0.code == c }) {
            let preferred = Locale.preferredLanguages.first ?? "en"
            let base = String(preferred.prefix(while: { $0 != "-" && $0 != "_" }))
            c = languages.contains(where: { $0.code == base }) ? base : "en"
        }
        lang = c
        strings = c == "en" ? english : load(c)
    }

    private static func load(_ code: String) -> [String: Any] {
        guard let url = Bundle.main.url(forResource: code, withExtension: "json", subdirectory: "i18n")
                ?? Bundle.main.url(forResource: code, withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
        else { return [:] }
        return obj
    }

    /// Text for a key; %1$s / %1$d placeholders are filled in order.
    static func t(_ key: String, _ args: CVarArg...) -> String {
        let s = (strings[key] as? String) ?? (english[key] as? String) ?? key
        return fill(s, args)
    }

    static func plural(_ key: String, _ n: Int) -> String {
        let forms = (strings[key] as? [String: String]) ?? (english[key] as? [String: String]) ?? [:]
        let s = forms[category(n)] ?? forms["other"] ?? key
        return fill(s, [n])
    }

    private static func fill(_ s: String, _ args: [CVarArg]) -> String {
        guard !args.isEmpty else { return s }
        var out = s
        for (i, a) in args.enumerated() {
            let value: String
            if let n = a as? Int { value = number(n) } else { value = "\(a)" }
            out = out.replacingOccurrences(of: "%\(i + 1)$s", with: value)
                .replacingOccurrences(of: "%\(i + 1)$d", with: value)
        }
        return out
    }

    static func number(_ n: Int) -> String {
        let f = NumberFormatter()
        f.locale = locale
        return f.string(from: NSNumber(value: n)) ?? "\(n)"
    }

    /// CLDR plural category (the same rules as the Windows app).
    static func category(_ n: Int) -> String {
        let m10 = n % 10, m100 = n % 100
        switch lang {
        case "ru", "uk":
            if m10 == 1 && m100 != 11 { return "one" }
            if (2...4).contains(m10) && !(12...14).contains(m100) { return "few" }
            return "many"
        case "ar", "ary":
            if n == 0 { return "zero" }
            if n == 1 { return "one" }
            if n == 2 { return "two" }
            if (3...10).contains(m100) { return "few" }
            if (11...99).contains(m100) { return "many" }
            return "other"
        case "fr", "hi", "fa", "pt": return n <= 1 ? "one" : "other"
        case "zh", "ja", "ko", "id": return "other"
        default: return n == 1 ? "one" : "other"
        }
    }

    static func date(_ iso: String?) -> String {
        guard let iso, let d = parseISO(iso) else { return "—" }
        let f = DateFormatter()
        f.locale = locale
        f.dateStyle = .medium
        f.timeStyle = .none
        return f.string(from: d)
    }

    static func parseISO(_ s: String) -> Date? {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let d = f.date(from: s) { return d }
        f.formatOptions = [.withInternetDateTime]
        return f.date(from: s)
    }

    static func bytes(_ b: UInt64) -> String {
        let f = ByteCountFormatter()
        f.countStyle = .binary
        return f.string(fromByteCount: Int64(clamping: b))
    }
}

/// Short alias used by the views.
func T(_ key: String, _ args: CVarArg...) -> String {
    var s = L10n.t(key)
    if !args.isEmpty {
        for (i, a) in args.enumerated() {
            let value = (a as? Int).map(L10n.number) ?? "\(a)"
            s = s.replacingOccurrences(of: "%\(i + 1)$s", with: value).replacingOccurrences(of: "%\(i + 1)$d", with: value)
        }
    }
    return s
}
