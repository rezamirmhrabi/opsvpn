import SwiftUI

enum OpsTheme {
    // Sampled directly from the official OpsVPN lock logo
    static let bg = Color(red: 0.078, green: 0.059, blue: 0.082)              // #140F15
    static let surface = Color(red: 0.122, green: 0.090, blue: 0.129)         // #1F1721
    static let surfaceElevated = Color(red: 0.169, green: 0.122, blue: 0.169) // #2B1F2B (shackle)
    static let purple = Color(red: 0.482, green: 0.290, blue: 0.416)          // #7B4A6A (lock body)
    static let purpleDeep = Color(red: 0.353, green: 0.200, blue: 0.302)      // #5A334D
    static let purpleGlow = Color(red: 0.886, green: 0.478, blue: 0.624)      // #E27A9F (coral-pink dot)
    static let emerald = Color(red: 0.063, green: 0.725, blue: 0.506)         // #10B981
    static let amber = Color(red: 0.961, green: 0.620, blue: 0.043)           // #F59E0B
    static let danger = Color(red: 0.937, green: 0.267, blue: 0.267)          // #EF4444
    static let textPrimary = Color(red: 0.961, green: 0.941, blue: 0.929)     // #F5F0ED ("ops" cream)
    static let textMuted = Color(red: 0.722, green: 0.647, blue: 0.702)       // #B8A5B3
}

struct OpsLockLogo: View {
    var size: CGFloat = 64
    var cutoutColor: Color = OpsTheme.bg

    var body: some View {
        ZStack {
            // Shackle
            RoundedRectangle(cornerRadius: size * 0.22)
                .stroke(OpsTheme.surfaceElevated, lineWidth: size * 0.11)
                .frame(width: size * 0.44, height: size * 0.46)
                .offset(y: -size * 0.16)

            // Rounded padlock body
            RoundedRectangle(cornerRadius: size * 0.20)
                .fill(OpsTheme.purple)
                .frame(width: size * 0.72, height: size * 0.56)
                .offset(y: size * 0.14)

            // "ops" text
            Text("ops")
                .font(.system(size: size * 0.29, weight: .heavy, design: .rounded))
                .foregroundColor(OpsTheme.textPrimary)
                .offset(y: size * 0.13)

            // Coral-pink notification dot with ring cutout
            Circle()
                .fill(cutoutColor)
                .frame(width: size * 0.27, height: size * 0.27)
                .offset(x: size * 0.29, y: -size * 0.12)

            Circle()
                .fill(OpsTheme.purpleGlow)
                .frame(width: size * 0.18, height: size * 0.18)
                .offset(x: size * 0.29, y: -size * 0.12)
        }
        .frame(width: size, height: size)
    }
}
