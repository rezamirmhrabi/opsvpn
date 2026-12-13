import SwiftUI
import UIKit

/// OpsVPN colours (the same palette as the Android and Windows apps).
enum Ops {
    static let plum = Color(hex: 0x7B4A6A)
    static let plumDeep = Color(hex: 0x5A334D)
    static let pink = Color(hex: 0xE27A9F)
    static let cream = Color(hex: 0xF5F0ED)
    static let teal = Color(hex: 0x14B8A6)
    static let tealDeep = Color(hex: 0x0F766E)
    static let amber = Color(hex: 0xF59E0B)
    static let red = Color(hex: 0xE5484D)

    static let canvas = Color(light: 0xFAF7F5, dark: 0x0C0A0C)
    static let card = Color(light: 0xFFFFFF, dark: 0x17131A)
    static let soft = Color(light: 0xF3E9EF, dark: 0x241B26)
    static let text = Color(light: 0x2B1F2B, dark: 0xF5F0ED)
    static let muted = Color(light: 0x8B7A86, dark: 0xA89AA4)
    static let line = Color(light: 0xEEE6EA, dark: 0x29212A)
    static let accent = Color(light: 0x7B4A6A, dark: 0xC07FA6)
}

extension Color {
    init(hex: UInt32) {
        self.init(red: Double((hex >> 16) & 0xFF) / 255, green: Double((hex >> 8) & 0xFF) / 255, blue: Double(hex & 0xFF) / 255)
    }

    init(light: UInt32, dark: UInt32) {
        self.init(UIColor { $0.userInterfaceStyle == .dark ? UIColor(Color(hex: dark)) : UIColor(Color(hex: light)) })
    }
}

/// The padlock logo drawn in SwiftUI (same shapes as opsvpn-logo.svg).
struct LogoMark: View {
    var size: CGFloat = 64

    var body: some View {
        Canvas { ctx, sz in
            let s = sz.width / 120
            var shackle = Path()
            shackle.move(to: CGPoint(x: 34 * s, y: 62 * s))
            shackle.addLine(to: CGPoint(x: 34 * s, y: 40 * s))
            shackle.addArc(center: CGPoint(x: 60 * s, y: 40 * s), radius: 26 * s, startAngle: .degrees(180), endAngle: .degrees(0), clockwise: false)
            shackle.addLine(to: CGPoint(x: 86 * s, y: 62 * s))
            ctx.stroke(shackle, with: .color(Color(light: 0x2B1F2B, dark: 0xF5F0ED)), lineWidth: 13 * s)
            ctx.fill(Path(roundedRect: CGRect(x: 14 * s, y: 56 * s, width: 92 * s, height: 70 * s), cornerRadius: 20 * s), with: .color(Ops.plum))
            ctx.fill(Path(ellipseIn: CGRect(x: 50 * s, y: 74 * s, width: 20 * s, height: 20 * s)), with: .color(Ops.cream))
            ctx.fill(Path(roundedRect: CGRect(x: 56 * s, y: 86 * s, width: 8 * s, height: 24 * s), cornerRadius: 4 * s), with: .color(Ops.cream))
            ctx.fill(Path(ellipseIn: CGRect(x: 83 * s, y: 39 * s, width: 30 * s, height: 30 * s)), with: .color(Ops.canvas))
            ctx.fill(Path(ellipseIn: CGRect(x: 88 * s, y: 44 * s, width: 20 * s, height: 20 * s)), with: .color(Ops.pink))
        }
        .frame(width: size, height: size * 130 / 120)
        .accessibilityHidden(true)
    }
}

/// A round country flag from the bundled flag-icons set.
struct Flag: View {
    let code: String
    var size: CGFloat = 36

    var body: some View {
        Group {
            if let img = Self.image(code) {
                Image(uiImage: img).resizable().scaledToFill()
            } else {
                Image(systemName: "globe").resizable().scaledToFit().padding(size * 0.2).foregroundStyle(Ops.muted)
            }
        }
        .frame(width: size, height: size)
        .background(Ops.soft)
        .clipShape(Circle())
        .accessibilityHidden(true)
    }

    private static var cache: [String: UIImage] = [:]
    static func image(_ code: String) -> UIImage? {
        let c = code.lowercased()
        guard c.count == 2 else { return nil }
        if let img = cache[c] { return img }
        let url = Bundle.main.url(forResource: c, withExtension: "png", subdirectory: "flags")
            ?? Bundle.main.url(forResource: c, withExtension: "png")
        guard let url, let img = UIImage(contentsOfFile: url.path) else { return nil }
        cache[c] = img
        return img
    }
}

struct CardStyle: ViewModifier {
    func body(content: Content) -> some View {
        content
            .background(Ops.card)
            .clipShape(RoundedRectangle(cornerRadius: 22, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 22, style: .continuous).stroke(Ops.line, lineWidth: 1))
    }
}

extension View {
    func card() -> some View { modifier(CardStyle()) }
}

struct PrimaryButton: View {
    let title: String
    var busy = false
    var enabled = true
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 8) {
                if busy { ProgressView().tint(.white) }
                Text(title).font(.system(size: 16, weight: .semibold))
            }
            .frame(maxWidth: .infinity, minHeight: 52)
            .foregroundStyle(.white)
            .background(Ops.plum.opacity(enabled ? 1 : 0.45))
            .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
        }
        .disabled(!enabled || busy)
    }
}

struct ErrorBanner: View {
    let text: String

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: "exclamationmark.circle.fill").foregroundStyle(Ops.red)
            Text(text).font(.system(size: 14)).foregroundStyle(Ops.text).frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(14)
        .background(Ops.red.opacity(0.1))
        .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
    }
}
