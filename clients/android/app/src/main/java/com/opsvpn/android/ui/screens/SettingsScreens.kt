package com.opsvpn.android.ui.screens

import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.HelpOutline
import androidx.compose.material.icons.automirrored.rounded.Logout
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.opsvpn.android.BuildConfig
import com.opsvpn.android.core.network.MeResponse
import com.opsvpn.android.ui.components.*
import com.opsvpn.android.ui.theme.*
import com.opsvpn.android.vpn.engine.VpnProtocol
import com.opsvpn.android.vpn.engine.isAvailable
import com.opsvpn.android.vpn.engine.unavailableReason
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

private fun openUrl(ctx: android.content.Context, url: String) =
    runCatching { ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }

private fun fmtDate(iso: String?): String? = iso?.let {
    runCatching { DateTimeFormatter.ofPattern("d MMM yyyy").withZone(ZoneId.systemDefault()).format(Instant.parse(it)) }.getOrNull()
}

private fun providerLabel(p: String) = when (p) { "google" -> "Google account"; "apple" -> "Apple ID"; else -> "Username & password" }

@Composable
fun SettingsScreen(
    username: String,
    provider: String,
    me: MeResponse?,
    onAccount: () -> Unit,
    onVpnSettings: () -> Unit,
    onAppSettings: () -> Unit,
) {
    val c = Ops.colors
    val ctx = LocalContext.current
    ScreenScaffold("Settings", onBack = null) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 20.dp)) {
            Spacer(Modifier.height(6.dp))
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp))
                    .background(Brush.linearGradient(listOf(Plum, PlumDeep))).clickable(onClick = onAccount).padding(20.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(Modifier.size(52.dp).clip(CircleShape).background(Color.White.copy(alpha = 0.18f)), contentAlignment = Alignment.Center) {
                    Text(username.take(1).uppercase(), color = Color.White, fontSize = 22.sp, fontWeight = FontWeight.Bold)
                }
                Spacer(Modifier.width(14.dp))
                Column(Modifier.weight(1f)) {
                    Text(username, color = Color.White, fontSize = 18.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
                    Text(
                        "${providerLabel(provider)} · ${me?.maxDevices ?: "–"} devices",
                        color = Color.White.copy(alpha = 0.8f), fontSize = 13.sp,
                    )
                }
                Icon(Icons.Rounded.ChevronRight, null, tint = Color.White)
            }

            SectionLabel("Preferences")
            OpsCard {
                SettingRow("VPN settings", "Protocol, kill switch, split tunneling", Icons.Rounded.VpnKey, onClick = onVpnSettings)
                RowDivider()
                SettingRow("App settings", "Theme and language", Icons.Rounded.Tune, onClick = onAppSettings)
            }
            SectionLabel("Support")
            OpsCard {
                SettingRow("Help center", null, Icons.AutoMirrored.Rounded.HelpOutline, onClick = { openUrl(ctx, "${BuildConfig.WEBSITE_URL}/#faq") })
                RowDivider()
                SettingRow("Contact support", null, Icons.Rounded.MailOutline, onClick = { openUrl(ctx, "mailto:support@opsvpn.live") })
                RowDivider()
                SettingRow("Privacy policy", null, Icons.Rounded.PrivacyTip, onClick = { openUrl(ctx, "${BuildConfig.WEBSITE_URL}/#privacy") })
            }
            Spacer(Modifier.height(22.dp))
            Text("OpsVPN for Android · version ${BuildConfig.VERSION_NAME}", color = c.muted, fontSize = 12.sp, modifier = Modifier.fillMaxWidth().wrapContentWidth())
            Spacer(Modifier.height(120.dp))
        }
    }
}

@Composable
fun VpnSettingsScreen(
    protocol: VpnProtocol,
    killSwitch: Boolean,
    autoConnect: Boolean,
    connectionAlert: Boolean,
    excludedApps: String,
    onBack: () -> Unit,
    onProtocol: () -> Unit,
    onKillSwitch: (Boolean) -> Unit,
    onAutoConnect: (Boolean) -> Unit,
    onConnectionAlert: (Boolean) -> Unit,
    onExcludedApps: (String) -> Unit,
    onReset: () -> Unit,
) {
    val ctx = LocalContext.current
    val c = Ops.colors
    var confirmReset by remember { mutableStateOf(false) }
    var editApps by remember { mutableStateOf(false) }
    ScreenScaffold("VPN settings", onBack) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 20.dp)) {
            SectionLabel("Connection")
            OpsCard {
                SettingRow("VPN protocol", null, Icons.Rounded.SwapHoriz, value = protocol.displayName, onClick = onProtocol)
                RowDivider()
                ToggleRow("Kill Switch", "Block traffic if the VPN connection drops", Icons.Rounded.Shield, killSwitch, onKillSwitch)
                RowDivider()
                SettingRow("Always-on VPN", "Turn on in Android settings so OpsVPN starts with your phone", Icons.Rounded.PowerSettingsNew,
                    onClick = { runCatching { ctx.startActivity(Intent(Settings.ACTION_VPN_SETTINGS)) } })
            }
            SectionLabel("Automation")
            OpsCard {
                ToggleRow("Connect on launch", "Connect automatically when you open the app", Icons.Rounded.Wifi, autoConnect, onAutoConnect)
                RowDivider()
                ToggleRow("Disconnection alert", "Notify me if the VPN disconnects", Icons.Rounded.NotificationsActive, connectionAlert, onConnectionAlert)
            }
            SectionLabel("Split tunneling")
            OpsCard {
                SettingRow("Bypass apps", if (excludedApps.isBlank()) "All apps use the VPN" else excludedApps, Icons.Rounded.CallSplit, onClick = { editApps = true })
            }
            Spacer(Modifier.height(18.dp))
            OpsCard {
                SettingRow("Reset VPN settings", null, Icons.Rounded.RestartAlt, titleColor = Red, showChevron = false, onClick = { confirmReset = true })
            }
            Spacer(Modifier.height(40.dp))
        }
    }
    if (confirmReset) {
        AlertDialog(
            onDismissRequest = { confirmReset = false },
            title = { Text("Reset VPN settings?") },
            text = { Text("Protocol, kill switch, automation and split tunneling go back to their defaults.") },
            confirmButton = { TextButton({ onReset(); confirmReset = false }) { Text("Reset", color = Red) } },
            dismissButton = { TextButton({ confirmReset = false }) { Text("Cancel", color = c.ink) } },
            containerColor = c.card,
        )
    }
    if (editApps) {
        var text by remember { mutableStateOf(excludedApps) }
        AlertDialog(
            onDismissRequest = { editApps = false },
            title = { Text("Bypass apps") },
            text = {
                Column {
                    Text("Package names that skip the VPN, separated by commas (e.g. com.bank.app).", color = c.muted, fontSize = 13.sp)
                    Spacer(Modifier.height(10.dp))
                    OutlinedTextField(text, { text = it }, minLines = 3, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(14.dp))
                }
            },
            confirmButton = { TextButton({ onExcludedApps(text); editApps = false }) { Text("Save", color = c.accent) } },
            dismissButton = { TextButton({ editApps = false }) { Text("Cancel", color = c.ink) } },
            containerColor = c.card,
        )
    }
}

private val protocolInfo = mapOf(
    VpnProtocol.WIREGUARD to "Modern and the fastest. Best choice for most people.",
    VpnProtocol.IKEV2 to "Built into Android. Reconnects quickly when you switch networks.",
    VpnProtocol.OPENVPN_UDP to "Reliable and widely trusted. Good balance of speed and security.",
    VpnProtocol.OPENVPN_TCP to "Slower, but gets through strict firewalls and restricted networks.",
    VpnProtocol.OPENCONNECT to "AnyConnect-compatible TLS on port 443. Looks like normal HTTPS.",
)

@Composable
fun ProtocolScreen(selected: VpnProtocol, onSelect: (VpnProtocol) -> Unit, onBack: () -> Unit) {
    val c = Ops.colors
    ScreenScaffold("VPN protocol", onBack) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 20.dp)) {
            Text("Changes apply the next time you connect.", color = c.muted, fontSize = 14.sp, modifier = Modifier.padding(start = 6.dp, bottom = 14.dp))
            VpnProtocol.entries.forEach { p ->
                val active = p == selected
                val ok = p.isAvailable
                OpsCard(Modifier.padding(bottom = 10.dp).alpha(if (ok) 1f else 0.5f), onClick = { if (ok) onSelect(p) }) {
                    Row(Modifier.padding(18.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text(p.displayName, color = c.ink, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
                                if (!ok) {
                                    Spacer(Modifier.width(8.dp))
                                    Text(p.unavailableReason, color = c.muted, fontSize = 11.sp, fontWeight = FontWeight.Bold,
                                        modifier = Modifier.clip(CircleShape).background(c.line.copy(alpha = 0.5f)).padding(horizontal = 8.dp, vertical = 2.dp))
                                } else if (p == VpnProtocol.WIREGUARD) {
                                    Spacer(Modifier.width(8.dp))
                                    Text("Recommended", color = Green, fontSize = 11.sp, fontWeight = FontWeight.Bold,
                                        modifier = Modifier.clip(CircleShape).background(Green.copy(alpha = 0.12f)).padding(horizontal = 8.dp, vertical = 2.dp))
                                }
                            }
                            Spacer(Modifier.height(4.dp))
                            Text(protocolInfo[p] ?: p.subtitle, color = c.muted, fontSize = 13.sp, lineHeight = 18.sp)
                            Text(p.subtitle, color = c.muted.copy(alpha = 0.75f), fontSize = 12.sp, modifier = Modifier.padding(top = 4.dp))
                        }
                        RadioButton(active, { if (ok) onSelect(p) }, enabled = ok, colors = RadioButtonDefaults.colors(selectedColor = c.accent, unselectedColor = c.line))
                    }
                }
            }
            Spacer(Modifier.height(30.dp))
        }
    }
}

@Composable
fun AppSettingsScreen(themeMode: String, onTheme: (String) -> Unit, onBack: () -> Unit) {
    val c = Ops.colors
    ScreenScaffold("App settings", onBack) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 20.dp)) {
            SectionLabel("Appearance")
            OpsCard {
                listOf("light" to "Light", "dark" to "Dark", "system" to "Same as system").forEachIndexed { i, (id, label) ->
                    if (i > 0) RowDivider()
                    SettingRow(label, null, when (id) { "light" -> Icons.Rounded.LightMode; "dark" -> Icons.Rounded.DarkMode; else -> Icons.Rounded.PhoneAndroid },
                        showChevron = false, onClick = { onTheme(id) }) {
                        RadioButton(themeMode == id, { onTheme(id) }, colors = RadioButtonDefaults.colors(selectedColor = c.accent, unselectedColor = c.line))
                    }
                }
            }
            SectionLabel("Language")
            OpsCard {
                SettingRow("Language", null, Icons.Rounded.Language, value = "English", showChevron = false)
            }
        }
    }
}

@Composable
fun AccountScreen(
    username: String,
    provider: String,
    me: MeResponse?,
    onBack: () -> Unit,
    onLogout: () -> Unit,
    onDelete: ((String?) -> Unit) -> Unit,
) {
    val c = Ops.colors
    val ctx = LocalContext.current
    var confirmLogout by remember { mutableStateOf(false) }
    var confirmDelete by remember { mutableStateOf(false) }
    var deleting by remember { mutableStateOf(false) }
    var deleteError by remember { mutableStateOf<String?>(null) }
    val expires = me?.accountExpiresAt
    val expired = expires?.let { runCatching { Instant.parse(it).isBefore(Instant.now()) }.getOrDefault(false) } ?: false

    ScreenScaffold("Account", onBack) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 20.dp)) {
            OpsCard {
                Column(Modifier.padding(20.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.size(48.dp).clip(CircleShape).background(c.soft), contentAlignment = Alignment.Center) {
                            Text(username.take(1).uppercase(), color = c.accent, fontSize = 20.sp, fontWeight = FontWeight.Bold)
                        }
                        Spacer(Modifier.width(14.dp))
                        Column(Modifier.weight(1f)) {
                            Text(username, color = c.ink, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
                            Text("Signed in with ${providerLabel(provider)}", color = c.muted, fontSize = 13.sp)
                        }
                    }
                    Spacer(Modifier.height(18.dp))
                    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(c.soft).padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text("OpsVPN plan", color = c.muted, fontSize = 12.sp)
                            Text(
                                when {
                                    me == null -> "Loading…"
                                    expires == null -> "Active · no expiry"
                                    expired -> "Expired on ${fmtDate(expires)}"
                                    else -> "Active till ${fmtDate(expires)}"
                                },
                                color = if (expired) Red else c.ink, fontSize = 16.sp, fontWeight = FontWeight.SemiBold,
                            )
                        }
                        Pill(if (expired) "Expired" else "Active", if (expired) Red else Green)
                    }
                }
            }
            SectionLabel("Account")
            OpsCard {
                SettingRow("Devices", "Connect up to this many devices at once", Icons.Rounded.Devices, value = me?.maxDevices?.toString() ?: "–", showChevron = false)
                RowDivider()
                SettingRow("Member since", null, Icons.Rounded.CalendarMonth, value = fmtDate(me?.createdAt) ?: "–", showChevron = false)
                RowDivider()
                SettingRow("Manage account", "Plans and billing on opsvpn.live", Icons.Rounded.OpenInNew, onClick = { openUrl(ctx, BuildConfig.WEBSITE_URL) })
            }
            Spacer(Modifier.height(18.dp))
            OpsCard {
                SettingRow("Log out", null, Icons.AutoMirrored.Rounded.Logout, showChevron = false, onClick = { confirmLogout = true })
                RowDivider()
                SettingRow("Delete account", "Permanently removes your account from every server", Icons.Rounded.DeleteForever, titleColor = Red, showChevron = false, onClick = { confirmDelete = true })
            }
            Spacer(Modifier.height(40.dp))
        }
    }
    if (confirmLogout) {
        AlertDialog(
            onDismissRequest = { confirmLogout = false },
            title = { Text("Log out?") },
            text = { Text("The VPN will disconnect on this device.") },
            confirmButton = { TextButton({ confirmLogout = false; onLogout() }) { Text("Log out", color = c.accent) } },
            dismissButton = { TextButton({ confirmLogout = false }) { Text("Cancel", color = c.ink) } },
            containerColor = c.card,
        )
    }
    if (confirmDelete) {
        AlertDialog(
            onDismissRequest = { if (!deleting) confirmDelete = false },
            title = { Text("Delete your account?") },
            text = {
                Column {
                    Text("Your account, devices and remaining time are removed from every OpsVPN server. This cannot be undone.")
                    deleteError?.let { Text(it, color = Red, modifier = Modifier.padding(top = 10.dp)) }
                }
            },
            confirmButton = {
                TextButton({
                    deleting = true
                    deleteError = null
                    onDelete { err -> deleting = false; deleteError = err; if (err == null) confirmDelete = false }
                }, enabled = !deleting) { Text(if (deleting) "Deleting…" else "Delete", color = Red) }
            },
            dismissButton = { TextButton({ confirmDelete = false }, enabled = !deleting) { Text("Cancel", color = c.ink) } },
            containerColor = c.card,
        )
    }
}
