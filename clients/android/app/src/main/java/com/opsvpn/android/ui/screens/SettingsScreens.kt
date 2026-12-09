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
import com.opsvpn.android.core.i18n.AppLocale
import com.opsvpn.android.core.network.AccountDevice
import com.opsvpn.android.core.network.MeResponse
import com.opsvpn.android.ui.components.*
import com.opsvpn.android.ui.theme.*
import com.opsvpn.android.vpn.engine.VpnProtocol
import com.opsvpn.android.vpn.engine.isAvailable
import com.opsvpn.android.vpn.engine.unavailableReason
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import com.opsvpn.android.R
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.res.pluralStringResource

private fun openUrl(ctx: android.content.Context, url: String) =
    runCatching { ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }

@Composable
private fun fmtDate(iso: String?): String? {
    val locale = currentLocale()
    return iso?.let {
        runCatching { DateTimeFormatter.ofLocalizedDate(java.time.format.FormatStyle.MEDIUM).withLocale(locale).withZone(ZoneId.systemDefault()).format(Instant.parse(it)) }.getOrNull()
    }
}

@Composable
private fun providerLabel(p: String) = when (p) { "google" -> stringResource(R.string.provider_google); "apple" -> stringResource(R.string.provider_apple); else -> stringResource(R.string.provider_password) }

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
    ScreenScaffold(stringResource(R.string.settings), onBack = null) {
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
                        providerLabel(provider) + " · " + (me?.maxDevices?.let { pluralStringResource(R.plurals.devices_count, it, it) } ?: "–"),
                        color = Color.White.copy(alpha = 0.8f), fontSize = 13.sp,
                    )
                }
                Icon(Icons.Rounded.ChevronRight, null, tint = Color.White)
            }

            SectionLabel(stringResource(R.string.preferences))
            OpsCard {
                SettingRow(stringResource(R.string.vpn_settings), stringResource(R.string.vpn_settings_desc), Icons.Rounded.VpnKey, onClick = onVpnSettings)
                RowDivider()
                SettingRow(stringResource(R.string.app_settings), stringResource(R.string.app_settings_desc), Icons.Rounded.Tune, onClick = onAppSettings)
            }
            SectionLabel(stringResource(R.string.support))
            OpsCard {
                SettingRow(stringResource(R.string.help_center), null, Icons.AutoMirrored.Rounded.HelpOutline, onClick = { openUrl(ctx, "${BuildConfig.WEBSITE_URL}/#faq") })
                RowDivider()
                SettingRow(stringResource(R.string.contact_support), null, Icons.Rounded.MailOutline, onClick = { openUrl(ctx, "mailto:support@opsvpn.live") })
                RowDivider()
                SettingRow(stringResource(R.string.privacy_policy), null, Icons.Rounded.PrivacyTip, onClick = { openUrl(ctx, "${BuildConfig.WEBSITE_URL}/#privacy") })
            }
            Spacer(Modifier.height(22.dp))
            Text(stringResource(R.string.version_line, BuildConfig.VERSION_NAME), color = c.muted, fontSize = 12.sp, modifier = Modifier.fillMaxWidth().wrapContentWidth())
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
    ScreenScaffold(stringResource(R.string.vpn_settings), onBack) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 20.dp)) {
            SectionLabel(stringResource(R.string.connection))
            OpsCard {
                SettingRow(stringResource(R.string.vpn_protocol), null, Icons.Rounded.SwapHoriz, value = protocol.displayName, onClick = onProtocol)
                RowDivider()
                ToggleRow(stringResource(R.string.kill_switch), stringResource(R.string.kill_switch_desc), Icons.Rounded.Shield, killSwitch, onKillSwitch)
                RowDivider()
                SettingRow(stringResource(R.string.always_on), stringResource(R.string.always_on_desc), Icons.Rounded.PowerSettingsNew,
                    onClick = { runCatching { ctx.startActivity(Intent(Settings.ACTION_VPN_SETTINGS)) } })
            }
            SectionLabel(stringResource(R.string.automation))
            OpsCard {
                ToggleRow(stringResource(R.string.connect_on_launch), stringResource(R.string.connect_on_launch_desc), Icons.Rounded.Wifi, autoConnect, onAutoConnect)
                RowDivider()
                ToggleRow(stringResource(R.string.disconnect_alert), stringResource(R.string.disconnect_alert_desc), Icons.Rounded.NotificationsActive, connectionAlert, onConnectionAlert)
            }
            SectionLabel(stringResource(R.string.split_tunneling))
            OpsCard {
                SettingRow(stringResource(R.string.bypass_apps), if (excludedApps.isBlank()) stringResource(R.string.all_apps_vpn) else excludedApps, Icons.Rounded.CallSplit, onClick = { editApps = true })
            }
            Spacer(Modifier.height(18.dp))
            OpsCard {
                SettingRow(stringResource(R.string.reset_vpn), null, Icons.Rounded.RestartAlt, titleColor = Red, showChevron = false, onClick = { confirmReset = true })
            }
            Spacer(Modifier.height(40.dp))
        }
    }
    if (confirmReset) {
        AlertDialog(
            onDismissRequest = { confirmReset = false },
            title = { Text(stringResource(R.string.reset_vpn_q)) },
            text = { Text(stringResource(R.string.reset_vpn_desc)) },
            confirmButton = { TextButton({ onReset(); confirmReset = false }) { Text(stringResource(R.string.reset), color = Red) } },
            dismissButton = { TextButton({ confirmReset = false }) { Text(stringResource(R.string.cancel), color = c.ink) } },
            containerColor = c.card,
        )
    }
    if (editApps) {
        var text by remember { mutableStateOf(excludedApps) }
        AlertDialog(
            onDismissRequest = { editApps = false },
            title = { Text(stringResource(R.string.bypass_apps)) },
            text = {
                Column {
                    Text(stringResource(R.string.bypass_desc), color = c.muted, fontSize = 13.sp)
                    Spacer(Modifier.height(10.dp))
                    OutlinedTextField(text, { text = it }, minLines = 3, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(14.dp))
                }
            },
            confirmButton = { TextButton({ onExcludedApps(text); editApps = false }) { Text(stringResource(R.string.save), color = c.accent) } },
            dismissButton = { TextButton({ editApps = false }) { Text(stringResource(R.string.cancel), color = c.ink) } },
            containerColor = c.card,
        )
    }
}

private val protocolInfo = mapOf(
    VpnProtocol.WIREGUARD to R.string.proto_wg_desc,
    VpnProtocol.IKEV2 to R.string.proto_ikev2_desc,
    VpnProtocol.OPENVPN_UDP to R.string.proto_ovpn_udp_desc,
    VpnProtocol.OPENVPN_TCP to R.string.proto_ovpn_tcp_desc,
    VpnProtocol.OPENCONNECT to R.string.proto_oc_desc,
)

@Composable
fun ProtocolScreen(selected: VpnProtocol, onSelect: (VpnProtocol) -> Unit, onBack: () -> Unit) {
    val c = Ops.colors
    ScreenScaffold(stringResource(R.string.vpn_protocol), onBack) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 20.dp)) {
            Text(stringResource(R.string.protocol_switch_note), color = c.muted, fontSize = 14.sp, modifier = Modifier.padding(start = 6.dp, bottom = 14.dp))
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
                                    Text(stringResource(p.unavailableReason), color = c.muted, fontSize = 11.sp, fontWeight = FontWeight.Bold,
                                        modifier = Modifier.clip(CircleShape).background(c.line.copy(alpha = 0.5f)).padding(horizontal = 8.dp, vertical = 2.dp))
                                } else if (p == VpnProtocol.WIREGUARD) {
                                    Spacer(Modifier.width(8.dp))
                                    Text(stringResource(R.string.recommended), color = Green, fontSize = 11.sp, fontWeight = FontWeight.Bold,
                                        modifier = Modifier.clip(CircleShape).background(Green.copy(alpha = 0.12f)).padding(horizontal = 8.dp, vertical = 2.dp))
                                }
                            }
                            Spacer(Modifier.height(4.dp))
                            Text(stringResource(protocolInfo.getValue(p)), color = c.muted, fontSize = 13.sp, lineHeight = 18.sp)
                            Text(stringResource(p.tag) + " • " + p.subtitle, color = c.muted.copy(alpha = 0.75f), fontSize = 12.sp, modifier = Modifier.padding(top = 4.dp))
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
fun AppSettingsScreen(themeMode: String, languageTag: String, onTheme: (String) -> Unit, onLanguage: () -> Unit, onBack: () -> Unit) {
    val c = Ops.colors
    ScreenScaffold(stringResource(R.string.app_settings), onBack) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 20.dp)) {
            SectionLabel(stringResource(R.string.appearance))
            OpsCard {
                listOf("light" to stringResource(R.string.theme_light), "dark" to stringResource(R.string.theme_dark), "system" to stringResource(R.string.theme_system)).forEachIndexed { i, (id, label) ->
                    if (i > 0) RowDivider()
                    SettingRow(label, null, when (id) { "light" -> Icons.Rounded.LightMode; "dark" -> Icons.Rounded.DarkMode; else -> Icons.Rounded.PhoneAndroid },
                        showChevron = false, onClick = { onTheme(id) }) {
                        RadioButton(themeMode == id, { onTheme(id) }, colors = RadioButtonDefaults.colors(selectedColor = c.accent, unselectedColor = c.line))
                    }
                }
            }
            SectionLabel(stringResource(R.string.language))
            OpsCard {
                SettingRow(stringResource(R.string.language), null, Icons.Rounded.Language,
                    value = AppLocale.nativeName(languageTag) ?: stringResource(R.string.lang_system), onClick = onLanguage)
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
    onDevices: () -> Unit,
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

    ScreenScaffold(stringResource(R.string.account), onBack) {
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
                            Text(stringResource(R.string.signed_in_with, providerLabel(provider)), color = c.muted, fontSize = 13.sp)
                        }
                    }
                    Spacer(Modifier.height(18.dp))
                    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(c.soft).padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(stringResource(R.string.plan), color = c.muted, fontSize = 12.sp)
                            Text(
                                when {
                                    me == null -> stringResource(R.string.loading)
                                    expires == null -> stringResource(R.string.active_no_expiry)
                                    expired -> stringResource(R.string.expired_on, fmtDate(expires) ?: "")
                                    else -> stringResource(R.string.active_till, fmtDate(expires) ?: "")
                                },
                                color = if (expired) Red else c.ink, fontSize = 16.sp, fontWeight = FontWeight.SemiBold,
                            )
                        }
                        Pill(if (expired) stringResource(R.string.expired) else stringResource(R.string.active), if (expired) Red else Green)
                    }
                }
            }
            SectionLabel(stringResource(R.string.account))
            OpsCard {
                SettingRow(stringResource(R.string.devices), stringResource(R.string.devices_manage_desc), Icons.Rounded.Devices, value = me?.maxDevices?.let { pluralStringResource(R.plurals.devices_count, it, it) }, onClick = onDevices)
                RowDivider()
                SettingRow(stringResource(R.string.member_since), null, Icons.Rounded.CalendarMonth, value = fmtDate(me?.createdAt) ?: "–", showChevron = false)
                RowDivider()
                SettingRow(stringResource(R.string.manage_account), stringResource(R.string.manage_account_desc), Icons.Rounded.OpenInNew, onClick = { openUrl(ctx, BuildConfig.WEBSITE_URL) })
            }
            Spacer(Modifier.height(18.dp))
            OpsCard {
                SettingRow(stringResource(R.string.log_out), null, Icons.AutoMirrored.Rounded.Logout, showChevron = false, onClick = { confirmLogout = true })
                RowDivider()
                SettingRow(stringResource(R.string.delete_account), stringResource(R.string.delete_account_desc), Icons.Rounded.DeleteForever, titleColor = Red, showChevron = false, onClick = { confirmDelete = true })
            }
            Spacer(Modifier.height(40.dp))
        }
    }
    if (confirmLogout) {
        AlertDialog(
            onDismissRequest = { confirmLogout = false },
            title = { Text(stringResource(R.string.log_out_q)) },
            text = { Text(stringResource(R.string.log_out_desc)) },
            confirmButton = { TextButton({ confirmLogout = false; onLogout() }) { Text(stringResource(R.string.log_out), color = c.accent) } },
            dismissButton = { TextButton({ confirmLogout = false }) { Text(stringResource(R.string.cancel), color = c.ink) } },
            containerColor = c.card,
        )
    }
    if (confirmDelete) {
        AlertDialog(
            onDismissRequest = { if (!deleting) confirmDelete = false },
            title = { Text(stringResource(R.string.delete_q)) },
            text = {
                Column {
                    Text(stringResource(R.string.delete_desc))
                    deleteError?.let { Text(it, color = Red, modifier = Modifier.padding(top = 10.dp)) }
                }
            },
            confirmButton = {
                TextButton({
                    deleting = true
                    deleteError = null
                    onDelete { err -> deleting = false; deleteError = err; if (err == null) confirmDelete = false }
                }, enabled = !deleting) { Text(if (deleting) stringResource(R.string.deleting) else stringResource(R.string.delete), color = Red) }
            },
            dismissButton = { TextButton({ confirmDelete = false }, enabled = !deleting) { Text(stringResource(R.string.cancel), color = c.ink) } },
            containerColor = c.card,
        )
    }
}

private fun platformIcon(p: String) = when (p) {
    "android" -> Icons.Rounded.PhoneAndroid
    "ios" -> Icons.Rounded.PhoneIphone
    "windows" -> Icons.Rounded.LaptopWindows
    "macos" -> Icons.Rounded.LaptopMac
    "linux" -> Icons.Rounded.Computer
    "chrome", "firefox", "edge" -> Icons.Rounded.Public
    else -> Icons.Rounded.Devices
}

private fun platformLabel(p: String) = when (p) {
    "android" -> "Android"; "ios" -> "iOS"; "windows" -> "Windows"; "macos" -> "macOS"; "linux" -> "Linux"
    "chrome" -> "Chrome"; "firefox" -> "Firefox"; "edge" -> "Edge"; else -> ""
}

@Composable
private fun relativeTime(iso: String): String? {
    val t = runCatching { Instant.parse(iso).toEpochMilli() }.getOrNull() ?: return null
    return android.text.format.DateUtils.getRelativeTimeSpanString(
        t, System.currentTimeMillis(), android.text.format.DateUtils.MINUTE_IN_MILLIS,
    ).toString()
}

/** Where this account is signed in; any other device can be removed from here. */
@Composable
fun DevicesScreen(
    devices: List<AccountDevice>?,
    error: String?,
    maxDevices: Int?,
    onLoad: () -> Unit,
    onRemove: (String, (String?) -> Unit) -> Unit,
    onBack: () -> Unit,
) {
    val c = Ops.colors
    LaunchedEffect(Unit) { onLoad() }
    var pending by remember { mutableStateOf<AccountDevice?>(null) }
    var removing by remember { mutableStateOf(false) }
    var removeError by remember { mutableStateOf<String?>(null) }

    ScreenScaffold(stringResource(R.string.devices), onBack) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 20.dp)) {
            Text(stringResource(R.string.devices_manage_desc), color = c.muted, fontSize = 14.sp, modifier = Modifier.padding(start = 6.dp, bottom = 6.dp))
            if (maxDevices != null) {
                Text(stringResource(R.string.devices_desc) + " · " + maxDevices, color = c.muted, fontSize = 13.sp, modifier = Modifier.padding(start = 6.dp, bottom = 8.dp))
            }
            when {
                devices == null && error != null -> OpsCard {
                    Column(Modifier.padding(20.dp)) {
                        Text(error, color = Red, fontSize = 14.sp)
                        TextButton(onLoad) { Text(stringResource(R.string.refresh), color = c.accent) }
                    }
                }
                devices == null -> Box(Modifier.fillMaxWidth().padding(40.dp), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(color = c.accent, strokeWidth = 2.5.dp, modifier = Modifier.size(28.dp))
                }
                else -> {
                    OpsCard {
                        devices.forEachIndexed { i, d ->
                            if (i > 0) RowDivider()
                            Row(Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 14.dp), verticalAlignment = Alignment.CenterVertically) {
                                Box(Modifier.size(40.dp).clip(CircleShape).background(c.soft), contentAlignment = Alignment.Center) {
                                    Icon(platformIcon(d.platform), null, tint = c.accent, modifier = Modifier.size(22.dp))
                                }
                                Spacer(Modifier.width(14.dp))
                                Column(Modifier.weight(1f)) {
                                    Text(d.name.ifBlank { stringResource(R.string.device_unknown) }, color = c.ink, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
                                    val sub = listOfNotNull(
                                        platformLabel(d.platform).ifBlank { null },
                                        relativeTime(d.lastSeen)?.let { stringResource(R.string.last_active, it) },
                                    ).joinToString(" · ")
                                    if (sub.isNotEmpty()) Text(sub, color = c.muted, fontSize = 13.sp, maxLines = 1)
                                }
                                if (d.current) Pill(stringResource(R.string.this_device), Green)
                                else TextButton({ removeError = null; pending = d }) { Text(stringResource(R.string.remove_device), color = Red) }
                            }
                        }
                    }
                    if (devices.none { !it.current }) {
                        Text(stringResource(R.string.no_other_devices), color = c.muted, fontSize = 14.sp, modifier = Modifier.padding(start = 6.dp, top = 14.dp))
                    }
                    error?.let { Text(it, color = Red, fontSize = 13.sp, modifier = Modifier.padding(start = 6.dp, top = 10.dp)) }
                }
            }
            Spacer(Modifier.height(40.dp))
        }
    }
    pending?.let { d ->
        val label = d.name.ifBlank { stringResource(R.string.device_unknown) }
        AlertDialog(
            onDismissRequest = { if (!removing) pending = null },
            title = { Text(stringResource(R.string.remove_device_q)) },
            text = {
                Column {
                    Text(stringResource(R.string.remove_device_desc, label))
                    removeError?.let { Text(it, color = Red, modifier = Modifier.padding(top = 10.dp)) }
                }
            },
            confirmButton = {
                TextButton({
                    removing = true
                    removeError = null
                    onRemove(d.deviceId) { err -> removing = false; removeError = err; if (err == null) pending = null }
                }, enabled = !removing) { Text(stringResource(R.string.remove_device), color = Red) }
            },
            dismissButton = { TextButton({ pending = null }, enabled = !removing) { Text(stringResource(R.string.cancel), color = c.ink) } },
            containerColor = c.card,
        )
    }
}

/** In-app language picker. Every name is shown in its own language. */
@Composable
fun LanguageScreen(selectedTag: String, onSelect: (String) -> Unit, onBack: () -> Unit) {
    val c = Ops.colors
    ScreenScaffold(stringResource(R.string.language), onBack) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 20.dp)) {
            OpsCard {
                val items = listOf(AppLocale.SYSTEM to stringResource(R.string.lang_system)) +
                    AppLocale.languages.map { it.tag to it.nativeName }
                items.forEachIndexed { i, (tag, name) ->
                    if (i > 0) RowDivider()
                    Row(
                        Modifier.fillMaxWidth().clickable { onSelect(tag) }.padding(horizontal = 18.dp, vertical = 16.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(name, color = c.ink, fontSize = 16.sp, modifier = Modifier.weight(1f))
                        if (tag == selectedTag) Icon(Icons.Rounded.Check, null, tint = c.accent)
                    }
                }
            }
            Spacer(Modifier.height(40.dp))
        }
    }
}
