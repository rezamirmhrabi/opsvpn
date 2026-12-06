package com.opsvpn.android.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

// Sampled directly from the official OpsVPN lock logo
val OpsBg = Color(0xFF140F15)              // Deep plum-obsidian background
val OpsSurface = Color(0xFF1F1721)         // Card surface
val OpsSurfaceElevated = Color(0xFF2B1F2B) // Exact shackle charcoal-plum
val OpsPurple = Color(0xFF7B4A6A)          // Exact padlock body plum
val OpsPurpleDeep = Color(0xFF5A334D)      // Deeper shade of #7B4A6A
val OpsPurpleGlow = Color(0xFFE27A9F)      // Exact coral-pink badge accent
val OpsEmerald = Color(0xFF10B981)         // Connected state
val OpsAmber = Color(0xFFF59E0B)           // Connecting state
val OpsDanger = Color(0xFFEF4444)          // Error / Sign out
val OpsTextPrimary = Color(0xFFF5F0ED)     // Exact "ops" cream-white text
val OpsTextMuted = Color(0xFFB8A5B3)       // Muted warm mauve-gray

private val OpsDarkScheme = darkColorScheme(
    primary = OpsPurple,
    onPrimary = OpsTextPrimary,
    secondary = OpsPurpleGlow,
    background = OpsBg,
    onBackground = OpsTextPrimary,
    surface = OpsSurface,
    onSurface = OpsTextPrimary,
    surfaceVariant = OpsSurfaceElevated,
    onSurfaceVariant = OpsTextMuted,
    error = OpsDanger
)

@Composable
fun OpsVpnTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = OpsDarkScheme,
        content = content
    )
}
