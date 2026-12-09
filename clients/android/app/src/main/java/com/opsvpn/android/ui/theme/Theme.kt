package com.opsvpn.android.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

// Brand colours sampled from the OpsVPN lock logo
val Plum = Color(0xFF7B4A6A)
val PlumDeep = Color(0xFF5A334D)
val PlumSoft = Color(0xFFF3E9EF)
val Charcoal = Color(0xFF2B1F2B)
val Pink = Color(0xFFE27A9F)
val Cream = Color(0xFFF5F0ED)
// "Connected" colour: a calm teal that sits well next to the plum brand colours.
val Green = Color(0xFF14B8A6)
val GreenDeep = Color(0xFF0F766E)
val Amber = Color(0xFFF59E0B)
val Red = Color(0xFFE5484D)

@Immutable
data class OpsColors(
    val canvas: Color,
    val card: Color,
    val ink: Color,
    val muted: Color,
    val line: Color,
    val soft: Color,
    val accent: Color,
    val isDark: Boolean,
)

val LightOps = OpsColors(
    canvas = Color(0xFFFAF7F5),
    card = Color.White,
    ink = Charcoal,
    muted = Color(0xFF8B7A86),
    line = Color(0xFFEEE6EA),
    soft = PlumSoft,
    accent = Plum,
    isDark = false,
)

val DarkOps = OpsColors(
    canvas = Color(0xFF0C0A0C),
    card = Color(0xFF17131A),
    ink = Cream,
    muted = Color(0xFFA89AA4),
    line = Color(0xFF29212A),
    soft = Color(0xFF241B26),
    accent = Color(0xFFC07FA6),
    isDark = true,
)

val LocalOps = staticCompositionLocalOf { LightOps }

object Ops {
    val colors: OpsColors
        @Composable get() = LocalOps.current
}

private val OpsType = Typography(
    headlineLarge = TextStyle(fontSize = 30.sp, fontWeight = FontWeight.Bold, letterSpacing = (-0.5).sp),
    headlineSmall = TextStyle(fontSize = 22.sp, fontWeight = FontWeight.Bold),
    titleLarge = TextStyle(fontSize = 20.sp, fontWeight = FontWeight.SemiBold),
    titleMedium = TextStyle(fontSize = 16.sp, fontWeight = FontWeight.SemiBold),
    bodyLarge = TextStyle(fontSize = 16.sp),
    bodyMedium = TextStyle(fontSize = 14.sp),
    labelLarge = TextStyle(fontSize = 15.sp, fontWeight = FontWeight.SemiBold),
)

@Composable
fun OpsVpnTheme(dark: Boolean = false, content: @Composable () -> Unit) {
    val c = if (dark) DarkOps else LightOps
    val scheme = if (dark) {
        darkColorScheme(
            primary = c.accent, onPrimary = Color.White, secondary = Pink, background = c.canvas,
            onBackground = c.ink, surface = c.card, onSurface = c.ink, surfaceVariant = c.soft,
            onSurfaceVariant = c.muted, outline = c.line, error = Red,
            surfaceContainerLow = c.card, surfaceContainer = c.card, surfaceContainerHigh = c.card,
        )
    } else {
        lightColorScheme(
            primary = Plum, onPrimary = Color.White, secondary = Pink, background = c.canvas,
            onBackground = c.ink, surface = c.card, onSurface = c.ink, surfaceVariant = c.soft,
            onSurfaceVariant = c.muted, outline = c.line, error = Red,
            surfaceContainerLow = c.card, surfaceContainer = c.card, surfaceContainerHigh = c.card,
        )
    }
    CompositionLocalProvider(LocalOps provides c) {
        MaterialTheme(colorScheme = scheme, typography = OpsType, content = content)
    }
}
