package com.opsvpn.android.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.opsvpn.android.ui.theme.Ops
import com.opsvpn.android.ui.theme.Plum
import com.opsvpn.android.R
import androidx.compose.ui.res.stringResource

@Composable
fun OpsCard(modifier: Modifier = Modifier, onClick: (() -> Unit)? = null, content: @Composable ColumnScope.() -> Unit) {
    val c = Ops.colors
    Column(
        modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(22.dp))
            .background(c.card)
            .border(1.dp, c.line, RoundedCornerShape(22.dp))
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier),
        content = content,
    )
}

@Composable
fun IconBubble(icon: ImageVector, tint: Color = Ops.colors.accent, bg: Color = Ops.colors.soft, size: Int = 40) {
    Box(Modifier.size(size.dp).clip(RoundedCornerShape((size * 0.32f).dp)).background(bg), contentAlignment = Alignment.Center) {
        Icon(icon, null, tint = tint, modifier = Modifier.size((size * 0.52f).dp))
    }
}

@Composable
fun SettingRow(
    title: String,
    subtitle: String? = null,
    icon: ImageVector? = null,
    value: String? = null,
    titleColor: Color = Ops.colors.ink,
    showChevron: Boolean = true,
    onClick: (() -> Unit)? = null,
    trailing: (@Composable () -> Unit)? = null,
) {
    val c = Ops.colors
    Row(
        Modifier
            .fillMaxWidth()
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .padding(horizontal = 18.dp, vertical = 15.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icon != null) {
            IconBubble(icon, size = 36)
            Spacer(Modifier.width(14.dp))
        }
        Column(Modifier.weight(1f)) {
            Text(title, color = titleColor, style = MaterialTheme.typography.titleMedium.copy(fontSize = 15.sp))
            if (subtitle != null) Text(subtitle, color = c.muted, fontSize = 13.sp, lineHeight = 18.sp)
        }
        if (value != null) Text(value, color = c.muted, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(start = 8.dp))
        when {
            trailing != null -> trailing()
            showChevron && onClick != null -> Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, null, tint = c.muted)
        }
    }
}

@Composable
fun ToggleRow(title: String, subtitle: String? = null, icon: ImageVector? = null, checked: Boolean, onChange: (Boolean) -> Unit) {
    SettingRow(title, subtitle, icon, showChevron = false, onClick = { onChange(!checked) }) {
        OpsSwitch(checked, onChange)
    }
}

@Composable
fun OpsSwitch(checked: Boolean, onChange: (Boolean) -> Unit) {
    val c = Ops.colors
    Switch(
        checked = checked,
        onCheckedChange = onChange,
        colors = SwitchDefaults.colors(
            checkedThumbColor = Color.White,
            checkedTrackColor = c.accent,
            uncheckedThumbColor = Color.White,
            uncheckedTrackColor = c.line,
            uncheckedBorderColor = Color.Transparent,
        ),
    )
}

@Composable
fun RowDivider() = HorizontalDivider(Modifier.padding(start = 18.dp), color = Ops.colors.line)

@Composable
fun SectionLabel(text: String) {
    Text(text.uppercase(), color = Ops.colors.muted, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, letterSpacing = 1.sp, modifier = Modifier.padding(start = 6.dp, top = 18.dp, bottom = 8.dp))
}

@Composable
fun ScreenScaffold(title: String, onBack: (() -> Unit)?, content: @Composable ColumnScope.() -> Unit) {
    val c = Ops.colors
    Column(Modifier.fillMaxSize().background(c.canvas).statusBarsPadding()) {
        Row(Modifier.fillMaxWidth().height(60.dp).padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            if (onBack != null) {
                IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, stringResource(R.string.back), tint = c.ink) }
                Text(title, style = MaterialTheme.typography.titleLarge, color = c.ink)
            } else {
                Text(title, style = MaterialTheme.typography.headlineSmall, color = c.ink, modifier = Modifier.padding(start = 12.dp))
            }
        }
        content()
    }
}

@Composable
fun PrimaryButton(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, loading: Boolean = false, enabled: Boolean = true) {
    Button(
        onClick = onClick,
        enabled = enabled && !loading,
        modifier = modifier.fillMaxWidth().height(54.dp),
        shape = RoundedCornerShape(16.dp),
        colors = ButtonDefaults.buttonColors(containerColor = Plum, contentColor = Color.White, disabledContainerColor = Plum.copy(alpha = 0.45f), disabledContentColor = Color.White),
    ) {
        if (loading) CircularProgressIndicator(Modifier.size(22.dp), color = Color.White, strokeWidth = 2.5.dp)
        else Text(text, style = MaterialTheme.typography.labelLarge)
    }
}

@Composable
fun Pill(text: String, color: Color, modifier: Modifier = Modifier) {
    Row(modifier.clip(CircleShape).background(color.copy(alpha = 0.12f)).padding(horizontal = 10.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(7.dp).clip(CircleShape).background(color))
        Spacer(Modifier.width(6.dp))
        Text(text, color = color, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
    }
}

/** Four bars, more filled = lower latency. */
@Composable
fun SignalBars(latencyMs: Int?, modifier: Modifier = Modifier) {
    val c = Ops.colors
    val level = when {
        latencyMs == null -> 0
        latencyMs < 0 -> 0
        latencyMs < 80 -> 4
        latencyMs < 150 -> 3
        latencyMs < 250 -> 2
        else -> 1
    }
    val color = when (level) { 4, 3 -> com.opsvpn.android.ui.theme.Green; 2 -> com.opsvpn.android.ui.theme.Amber; 1 -> com.opsvpn.android.ui.theme.Red; else -> c.line }
    Row(modifier.height(16.dp), horizontalArrangement = Arrangement.spacedBy(2.dp), verticalAlignment = Alignment.Bottom) {
        for (i in 1..4) Box(Modifier.width(4.dp).fillMaxHeight(i / 4f).clip(RoundedCornerShape(2.dp)).background(if (i <= level) color else c.line))
    }
}

/** The app's current locale (follows the in-app language choice). */
@Composable
fun currentLocale(): java.util.Locale = androidx.compose.ui.platform.LocalConfiguration.current.locales[0]

fun countryName(code: String, locale: java.util.Locale = java.util.Locale.ENGLISH): String =
    runCatching { java.util.Locale("", code.uppercase()).getDisplayCountry(locale) }.getOrNull()?.takeIf { it.isNotBlank() } ?: code.uppercase()
