package com.opsvpn.android.ui.screens

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.*
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ArrowDownward
import androidx.compose.material.icons.rounded.ArrowUpward
import androidx.compose.material.icons.rounded.PowerSettingsNew
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.opsvpn.android.core.network.ServerNode
import com.opsvpn.android.ui.components.*
import com.opsvpn.android.ui.theme.*
import com.opsvpn.android.vpn.engine.TrafficStats
import com.opsvpn.android.vpn.engine.VpnProtocol
import com.opsvpn.android.vpn.engine.VpnState
import kotlinx.coroutines.delay
import com.opsvpn.android.R
import androidx.compose.ui.res.stringResource

@Composable
fun HomeScreen(
    state: VpnState,
    stats: TrafficStats,
    server: ServerNode?,
    protocol: VpnProtocol,
    latencyMs: Int?,
    killSwitch: Boolean,
    onKillSwitch: (Boolean) -> Unit,
    onToggle: () -> Unit,
    onChangeLocation: () -> Unit,
    onProtocol: () -> Unit,
) {
    val c = Ops.colors
    val connected = state is VpnState.Connected
    val connecting = state is VpnState.Connecting
    val accent by animateColorAsState(if (connected) Green else if (connecting) Amber else c.accent, tween(500), label = "accent")

    Column(
        Modifier.fillMaxSize().background(c.canvas).statusBarsPadding().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        // top bar
        Row(Modifier.fillMaxWidth().height(60.dp), verticalAlignment = Alignment.CenterVertically) {
            OpsLockLogo(size = 34.dp, ringColor = c.canvas, shackleColor = if (c.isDark) Cream else Charcoal)
            Spacer(Modifier.width(10.dp))
            Text("OpsVPN", fontSize = 20.sp, fontWeight = FontWeight.ExtraBold, color = c.ink)
            Spacer(Modifier.weight(1f))
            Pill(if (connected) stringResource(R.string.status_protected) else if (connecting) stringResource(R.string.status_connecting) else stringResource(R.string.status_unprotected), accent)
        }

        Spacer(Modifier.height(18.dp))
        Text(
            when (state) {
                is VpnState.Connected -> stringResource(R.string.headline_protected)
                is VpnState.Connecting -> stringResource(R.string.headline_connecting)
                is VpnState.Error -> stringResource(R.string.headline_failed)
                else -> stringResource(R.string.headline_unprotected)
            },
            style = MaterialTheme.typography.headlineSmall, color = c.ink,
        )
        Spacer(Modifier.height(4.dp))
        if (connected) ConnectedTimer((state as VpnState.Connected).connectedAtMillis)
        else Text(if (state is VpnState.Error) state.message else stringResource(R.string.ip_visible), color = if (state is VpnState.Error) Red else c.muted, fontSize = 14.sp, maxLines = 2)

        Spacer(Modifier.height(26.dp))
        PowerButton(connected, connecting, accent, onToggle)
        Spacer(Modifier.height(18.dp))
        Text(
            if (connected) stringResource(R.string.tap_disconnect) else if (connecting) stringResource(R.string.tap_cancel) else stringResource(R.string.tap_connect),
            color = c.muted, fontSize = 15.sp, fontWeight = FontWeight.Medium,
        )

        if (connected) {
            Spacer(Modifier.height(18.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                StatChip(Icons.Rounded.ArrowDownward, stringResource(R.string.download), formatRate(stats.rxBytesPerSec), Modifier.weight(1f))
                StatChip(Icons.Rounded.ArrowUpward, stringResource(R.string.upload), formatRate(stats.txBytesPerSec), Modifier.weight(1f))
            }
        }

        Spacer(Modifier.height(26.dp))
        OpsCard {
            ToggleRow(stringResource(R.string.kill_switch), stringResource(R.string.kill_switch_home_desc), Icons.Rounded.Shield, killSwitch, onKillSwitch)
        }
        Spacer(Modifier.height(12.dp))
        LocationCard(server, protocol, latencyMs, state, onChangeLocation, onProtocol)
        Spacer(Modifier.height(120.dp))
    }
}

@Composable
private fun PowerButton(connected: Boolean, connecting: Boolean, accent: Color, onClick: () -> Unit) {
    val c = Ops.colors
    val inf = rememberInfiniteTransition(label = "power")
    val pulse by inf.animateFloat(0f, 1f, infiniteRepeatable(tween(2000, easing = LinearOutSlowInEasing)), label = "pulse")
    val spin by inf.animateFloat(0f, 360f, infiniteRepeatable(tween(1100, easing = LinearEasing)), label = "spin")
    val press = remember { MutableInteractionSource() }
    val scale by animateFloatAsState(if (connected) 1f else 0.97f, spring(dampingRatio = 0.5f), label = "scale")

    Box(Modifier.size(250.dp), contentAlignment = Alignment.Center) {
        Canvas(Modifier.fillMaxSize()) {
            val center = Offset(size.width / 2, size.height / 2)
            val base = 92.dp.toPx()
            // halo
            drawCircle(Brush.radialGradient(listOf(accent.copy(alpha = 0.22f), accent.copy(alpha = 0f)), center, size.width / 2), size.width / 2, center)
            if (connected || connecting) {
                drawCircle(accent.copy(alpha = (1 - pulse) * 0.35f), base + pulse * 32.dp.toPx(), center, style = Stroke(2.dp.toPx()))
            }
            // outer track
            drawCircle(accent.copy(alpha = 0.15f), base + 10.dp.toPx(), center, style = Stroke(6.dp.toPx()))
            if (connecting) {
                drawArc(accent, spin, 90f, false, Offset(center.x - base - 10.dp.toPx(), center.y - base - 10.dp.toPx()),
                    androidx.compose.ui.geometry.Size((base + 10.dp.toPx()) * 2, (base + 10.dp.toPx()) * 2), style = Stroke(6.dp.toPx(), cap = StrokeCap.Round))
            } else if (connected) {
                drawCircle(accent, base + 10.dp.toPx(), center, style = Stroke(6.dp.toPx()))
            }
        }
        Box(
            Modifier.size(170.dp).scale(scale).clip(CircleShape)
                .background(if (connected) Brush.linearGradient(listOf(Green, Color(0xFF0E8A3E))) else Brush.linearGradient(listOf(Plum, PlumDeep)))
                .border(6.dp, c.card.copy(alpha = 0.7f), CircleShape)
                .clickable(interactionSource = press, indication = ripple(color = Color.White), onClick = onClick),
            contentAlignment = Alignment.Center,
        ) {
            Icon(Icons.Rounded.PowerSettingsNew, stringResource(R.string.connect), tint = Color.White, modifier = Modifier.size(64.dp))
        }
    }
}

@Composable
private fun ConnectedTimer(since: Long) {
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(since) { while (true) { now = System.currentTimeMillis(); delay(1000) } }
    val s = ((now - since) / 1000).coerceAtLeast(0)
    Text("%02d:%02d:%02d".format(s / 3600, (s / 60) % 60, s % 60), color = Green, fontSize = 18.sp, fontWeight = FontWeight.SemiBold, letterSpacing = 1.sp)
}

@Composable
private fun StatChip(icon: androidx.compose.ui.graphics.vector.ImageVector, label: String, value: String, modifier: Modifier) {
    val c = Ops.colors
    Row(modifier.clip(RoundedCornerShape(16.dp)).background(c.card).border(1.dp, c.line, RoundedCornerShape(16.dp)).padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
        IconBubble(icon, size = 30)
        Spacer(Modifier.width(10.dp))
        Column {
            Text(label, color = c.muted, fontSize = 12.sp)
            Text(value, color = c.ink, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
        }
    }
}

@Composable
private fun LocationCard(server: ServerNode?, protocol: VpnProtocol, latencyMs: Int?, state: VpnState, onChange: () -> Unit, onProtocol: () -> Unit) {
    val c = Ops.colors
    OpsCard {
        Row(Modifier.fillMaxWidth().clickable(onClick = onChange).padding(18.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(46.dp).clip(CircleShape).background(c.soft), contentAlignment = Alignment.Center) {
                Text(server?.flagEmoji ?: "🌐", fontSize = 26.sp)
            }
            Spacer(Modifier.width(14.dp))
            Column(Modifier.weight(1f)) {
                Text(server?.city?.ifBlank { null } ?: server?.name ?: stringResource(R.string.choose_location), color = c.ink, fontWeight = FontWeight.SemiBold, fontSize = 17.sp)
                Text(server?.let { countryName(it.countryCode, currentLocale()) } ?: stringResource(R.string.tap_see_servers), color = c.muted, fontSize = 13.sp)
            }
            Text(stringResource(R.string.change), color = c.accent, fontWeight = FontWeight.Bold, fontSize = 14.sp,
                modifier = Modifier.clip(RoundedCornerShape(12.dp)).background(c.soft).padding(horizontal = 14.dp, vertical = 8.dp))
        }
        HorizontalDivider(color = c.line)
        Row(Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 14.dp)) {
            InfoCell(stringResource(R.string.protocol), protocol.displayName, Modifier.weight(1f).clickable(onClick = onProtocol))
            InfoCell(if (state is VpnState.Connected) stringResource(R.string.vpn_ip) else stringResource(R.string.server_ip),
                if (state is VpnState.Connected) state.assignedIp.ifBlank { server?.publicIp ?: "—" } else server?.publicIp ?: "—", Modifier.weight(1f))
            Column(Modifier.weight(0.6f), horizontalAlignment = Alignment.End) {
                Text(stringResource(R.string.ping), color = c.muted, fontSize = 12.sp)
                Spacer(Modifier.height(4.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    SignalBars(latencyMs)
                }
            }
        }
    }
}

@Composable
private fun InfoCell(label: String, value: String, modifier: Modifier) {
    val c = Ops.colors
    Column(modifier) {
        Text(label, color = c.muted, fontSize = 12.sp)
        Text(value, color = c.ink, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, maxLines = 1)
    }
}

fun formatRate(bps: Long): String = when {
    bps >= 1_000_000 -> "%.1f MB/s".format(bps / 1_000_000.0)
    bps >= 1_000 -> "%.0f KB/s".format(bps / 1_000.0)
    else -> "$bps B/s"
}
