package com.opsvpn.android.ui.screens

import androidx.compose.animation.core.*
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.opsvpn.android.core.network.ServerNode
import com.opsvpn.android.ui.components.OpsLockLogo
import com.opsvpn.android.ui.theme.*
import com.opsvpn.android.vpn.engine.TrafficStats
import com.opsvpn.android.vpn.engine.VpnProtocol
import com.opsvpn.android.vpn.engine.VpnState
import kotlinx.coroutines.delay

@Composable
fun HomeScreen(
    vpnState: VpnState,
    stats: TrafficStats,
    selectedServer: ServerNode?,
    selectedProtocol: VpnProtocol,
    killSwitchEnabled: Boolean,
    onToggleConnection: () -> Unit,
    onOpenServers: () -> Unit,
    onOpenSettings: () -> Unit
) {
    val isConnected = vpnState is VpnState.Connected
    val isConnecting = vpnState is VpnState.Connecting

    val infiniteTransition = rememberInfiniteTransition(label = "pulse")
    val pulseScale by infiniteTransition.animateFloat(
        initialValue = 1f,
        targetValue = if (isConnecting) 1.14f else if (isConnected) 1.07f else 1.02f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = if (isConnecting) 700 else 1600, easing = FastOutSlowInEasing),
            repeatMode = RepeatMode.Reverse
        ),
        label = "pulseScale"
    )

    val statusColor = when (vpnState) {
        is VpnState.Connected -> OpsEmerald
        is VpnState.Connecting -> OpsAmber
        is VpnState.Error -> OpsDanger
        VpnState.Disconnected -> OpsPurple
    }

    var elapsedSeconds by remember { mutableLongStateOf(0L) }
    LaunchedEffect(vpnState) {
        if (vpnState is VpnState.Connected) {
            while (true) {
                elapsedSeconds = (System.currentTimeMillis() - vpnState.connectedAtMillis) / 1000L
                delay(1000L)
            }
        } else {
            elapsedSeconds = 0L
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(OpsBg)
            .padding(horizontal = 20.dp, vertical = 16.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        // Header
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                OpsLockLogo(size = 34.dp)
                Spacer(Modifier.width(10.dp))
                Text(
                    text = "OpsVPN",
                    color = OpsTextPrimary,
                    fontSize = 20.sp,
                    fontWeight = FontWeight.Bold
                )
            }
            IconButton(onClick = onOpenSettings) {
                Icon(Icons.Rounded.Settings, contentDescription = "Settings", tint = OpsTextMuted)
            }
        }

        Spacer(Modifier.weight(1f))

        // Status pill
        Surface(
            color = statusColor.copy(alpha = 0.16f),
            shape = RoundedCornerShape(50.dp)
        ) {
            Row(
                modifier = Modifier.padding(horizontal = 14.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Box(
                    modifier = Modifier
                        .size(8.dp)
                        .clip(CircleShape)
                        .background(statusColor)
                )
                Spacer(Modifier.width(8.dp))
                Text(
                    text = when (vpnState) {
                        is VpnState.Connected -> "PROTECTED • ${formatDuration(elapsedSeconds)}"
                        is VpnState.Connecting -> "CONNECTING..."
                        is VpnState.Error -> "ERROR"
                        VpnState.Disconnected -> "NOT PROTECTED"
                    },
                    color = statusColor,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold
                )
            }
        }

        Spacer(Modifier.height(28.dp))

        // Large Connect Orb
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier.size(210.dp)
        ) {
            Box(
                modifier = Modifier
                    .size(204.dp)
                    .scale(pulseScale)
                    .clip(CircleShape)
                    .background(statusColor.copy(alpha = 0.14f))
            )
            Box(
                modifier = Modifier
                    .size(164.dp)
                    .clip(CircleShape)
                    .background(
                        Brush.verticalGradient(
                            if (isConnected) listOf(OpsEmerald, Color(0xFF047857))
                            else listOf(OpsPurple, OpsPurpleDeep)
                        )
                    )
                    .clickable(onClick = onToggleConnection),
                contentAlignment = Alignment.Center
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Icon(
                        imageVector = Icons.Rounded.PowerSettingsNew,
                        contentDescription = "Toggle VPN",
                        tint = Color.White,
                        modifier = Modifier.size(48.dp)
                    )
                    Spacer(Modifier.height(6.dp))
                    Text(
                        text = when {
                            isConnected -> "DISCONNECT"
                            isConnecting -> "CANCEL"
                            else -> "CONNECT"
                        },
                        color = Color.White,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Bold
                    )
                }
            }
        }

        if (vpnState is VpnState.Error) {
            Spacer(Modifier.height(14.dp))
            Text(
                text = vpnState.message,
                color = OpsDanger,
                fontSize = 13.sp
            )
        }

        Spacer(Modifier.height(24.dp))

        // Live throughput row
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            StatCard(
                label = "Download",
                value = formatRate(stats.rxBytesPerSec),
                sub = formatBytes(stats.rxBytes),
                modifier = Modifier.weight(1f)
            )
            StatCard(
                label = "Upload",
                value = formatRate(stats.txBytesPerSec),
                sub = formatBytes(stats.txBytes),
                modifier = Modifier.weight(1f)
            )
        }

        Spacer(Modifier.weight(1f))

        // Selected server card
        Surface(
            onClick = onOpenServers,
            color = OpsSurface,
            shape = RoundedCornerShape(18.dp),
            modifier = Modifier.fillMaxWidth()
        ) {
            Row(
                modifier = Modifier.padding(16.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                if (selectedServer != null) {
                    Text(
                        text = selectedServer.flagEmoji,
                        fontSize = 24.sp
                    )
                } else {
                    Icon(
                        imageVector = Icons.Rounded.Public,
                        contentDescription = null,
                        tint = OpsPurpleGlow,
                        modifier = Modifier.size(28.dp)
                    )
                }
                Spacer(Modifier.width(14.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = selectedServer?.name ?: "Select Location",
                        color = OpsTextPrimary,
                        fontWeight = FontWeight.SemiBold,
                        fontSize = 15.sp
                    )
                    Text(
                        text = "${selectedProtocol.displayName} • Kill Switch ${if (killSwitchEnabled) "On" else "Off"}",
                        color = OpsTextMuted,
                        fontSize = 12.sp
                    )
                }
                Icon(Icons.Rounded.ChevronRight, contentDescription = null, tint = OpsTextMuted)
            }
        }
    }
}

@Composable
private fun StatCard(label: String, value: String, sub: String, modifier: Modifier = Modifier) {
    Surface(
        color = OpsSurface,
        shape = RoundedCornerShape(16.dp),
        modifier = modifier
    ) {
        Column(modifier = Modifier.padding(14.dp)) {
            Text(text = label, color = OpsTextMuted, fontSize = 12.sp)
            Spacer(Modifier.height(4.dp))
            Text(text = value, color = OpsTextPrimary, fontSize = 16.sp, fontWeight = FontWeight.Bold)
            Text(text = sub, color = OpsTextMuted, fontSize = 11.sp)
        }
    }
}

private fun formatDuration(sec: Long): String {
    val h = sec / 3600
    val m = (sec % 3600) / 60
    val s = sec % 60
    return "%02d:%02d:%02d".format(h, m, s)
}

private fun formatRate(bytesPerSec: Long): String = when {
    bytesPerSec >= 1_048_576 -> "%.1f MB/s".format(bytesPerSec / 1_048_576.0)
    bytesPerSec >= 1024 -> "%.0f KB/s".format(bytesPerSec / 1024.0)
    else -> "$bytesPerSec B/s"
}

private fun formatBytes(bytes: Long): String = when {
    bytes >= 1_073_741_824 -> "%.2f GB".format(bytes / 1_073_741_824.0)
    bytes >= 1_048_576 -> "%.1f MB".format(bytes / 1_048_576.0)
    bytes >= 1024 -> "%.0f KB".format(bytes / 1024.0)
    else -> "$bytes B"
}
