package com.opsvpn.android.ui

import android.app.Activity
import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.ContextCompat
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.*
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Public
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.opsvpn.android.ui.components.ScreenScaffold
import com.opsvpn.android.ui.screens.*
import com.opsvpn.android.ui.theme.Ops
import com.opsvpn.android.vpn.engine.VpnState
import com.opsvpn.android.R
import androidx.compose.ui.res.stringResource

private enum class Tab(val label: Int, val icon: ImageVector) {
    VPN(R.string.tab_vpn, Icons.Rounded.Shield),
    LOCATIONS(R.string.locations, Icons.Rounded.Public),
    SETTINGS(R.string.settings, Icons.Rounded.Settings),
}

private enum class Sub { ACCOUNT, DEVICES, VPN_SETTINGS, PROTOCOL, APP_SETTINGS, LANGUAGE }

@Composable
fun OpsApp(vm: AppViewModel) {
    val c = Ops.colors
    AnimatedContent(vm.phase, transitionSpec = { fadeIn(tween(500)) togetherWith fadeOut(tween(300)) }, label = "phase") { phase ->
        when (phase) {
            Phase.SPLASH -> SplashScreen()
            Phase.AUTH -> {
                val activity = LocalContext.current as Activity
                AuthScreen(
                    config = vm.config,
                    busy = vm.busy,
                    error = vm.authError,
                    onClearError = { vm.authError = null },
                    onGoogle = { vm.google(activity) },
                    onApple = { vm.apple(activity) },
                    onSignIn = vm::signIn,
                    onSignUp = vm::signUp,
                )
            }
            Phase.MAIN -> MainShell(vm)
        }
    }
}

@Composable
private fun MainShell(vm: AppViewModel) {
    val c = Ops.colors
    val state by vm.vpn.state.collectAsStateWithLifecycle()
    val stats by vm.vpn.stats.collectAsStateWithLifecycle()
    var tab by rememberSaveable { mutableStateOf(Tab.VPN) }
    val stack = remember { mutableStateListOf<Sub>() }
    var sheet by remember { mutableStateOf(false) }

    val permission = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        if (r.resultCode == Activity.RESULT_OK) vm.connect()
    }
    val activity = LocalContext.current as Activity
    // Android 13+: the "connected" status notification is hidden until the user allows it.
    val notifPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { }
    var notifAsked by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        if (!notifAsked && Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(activity, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            notifAsked = true
            runCatching { notifPermission.launch(Manifest.permission.POST_NOTIFICATIONS) }
        }
    }
    val toggle: () -> Unit = {
        if (state is VpnState.Connected || state is VpnState.Connecting) vm.disconnect()
        else {
            val intent = vm.vpn.prepareVpnPermissionIntent(vm.protocol)
            // Some builds ship without the VPN dialog activity: report it instead of crashing.
            if (intent != null) runCatching { permission.launch(intent) }.onFailure { vm.connect() } else vm.connect()
        }
    }
    // Connect on launch
    var autoDone by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(vm.selectedServer) {
        if (!autoDone && vm.autoConnect && vm.selectedServer != null && state is VpnState.Disconnected) {
            autoDone = true
            if (vm.vpn.prepareVpnPermissionIntent(vm.protocol) == null) vm.connect()
        }
    }

    BackHandler(enabled = stack.isNotEmpty() || tab != Tab.VPN) {
        if (stack.isNotEmpty()) stack.removeAt(stack.lastIndex) else tab = Tab.VPN
    }

    Box(Modifier.fillMaxSize().background(c.canvas)) {
        val sub = stack.lastOrNull()
        AnimatedContent<Pair<Sub?, Tab>>(Pair(sub, tab), transitionSpec = {
            (fadeIn(tween(220)) + slideInHorizontally(tween(260)) { if (targetState.first != null && initialState.first == null) it / 6 else -it / 6 }) togetherWith fadeOut(tween(180))
        }, label = "nav") { (s, t) ->
            when (s) {
                Sub.ACCOUNT -> AccountScreen(vm.username, vm.provider, vm.me, onBack = { stack.removeLastOrNull() }, onDevices = { stack.add(Sub.DEVICES) }, onLogout = { stack.clear(); vm.logout() }, onDelete = { done -> vm.deleteAccount(done) })
                Sub.DEVICES -> DevicesScreen(vm.devices, vm.devicesError, vm.me?.maxDevices, onLoad = vm::loadDevices, onRemove = vm::removeDevice, onBack = { stack.removeLastOrNull() })
                Sub.VPN_SETTINGS -> VpnSettingsScreen(
                    vm.protocol, vm.killSwitch, vm.autoConnect, vm.connectionAlert, vm.excludedApps,
                    onBack = { stack.removeLastOrNull() }, onProtocol = { stack.add(Sub.PROTOCOL) },
                    onKillSwitch = vm::updateKillSwitch, onAutoConnect = vm::updateAutoConnect,
                    onConnectionAlert = vm::updateConnectionAlert, onExcludedApps = vm::updateExcludedApps, onReset = vm::resetVpnSettings,
                )
                Sub.PROTOCOL -> ProtocolScreen(vm.protocol, onSelect = { vm.updateProtocol(it); stack.removeLastOrNull() }, onBack = { stack.removeLastOrNull() })
                Sub.APP_SETTINGS -> AppSettingsScreen(vm.themeMode, vm.languageTag, vm::updateTheme, onLanguage = { stack.add(Sub.LANGUAGE) }, onBack = { stack.removeLastOrNull() })
                Sub.LANGUAGE -> LanguageScreen(vm.languageTag, onSelect = { tag ->
                    if (tag != vm.languageTag) {
                        vm.updateLanguage(tag)
                        // Recreate so every screen (and RTL layout) picks up the new language.
                        activity.recreate()
                    } else stack.removeLastOrNull()
                }, onBack = { stack.removeLastOrNull() })
                null -> when (t) {
                    Tab.VPN -> HomeScreen(
                        state = state, stats = stats, server = vm.selectedServer, protocol = vm.protocol,
                        latencyMs = vm.selectedServer?.let { vm.latency[it.id] },
                        killSwitch = vm.killSwitch, onKillSwitch = vm::updateKillSwitch,
                        onToggle = toggle, onChangeLocation = { sheet = true }, onProtocol = { stack.add(Sub.PROTOCOL) },
                    )
                    Tab.LOCATIONS -> ScreenScaffold(stringResource(R.string.locations), onBack = null) {
                        LocationsContent(
                            vm.servers, vm.selectedServer?.id, vm.favorites, vm.latency, vm.optimalServer,
                            onSelect = { vm.selectServer(it); tab = Tab.VPN }, onToggleFavorite = vm::toggleFavorite, onRefresh = vm::refreshServers,
                        )
                    }
                    Tab.SETTINGS -> SettingsScreen(
                        vm.username, vm.provider, vm.me,
                        onAccount = { stack.add(Sub.ACCOUNT) }, onVpnSettings = { stack.add(Sub.VPN_SETTINGS) }, onAppSettings = { stack.add(Sub.APP_SETTINGS) },
                    )
                }
            }
        }

        AnimatedVisibility(stack.isEmpty(), Modifier.align(Alignment.BottomCenter), enter = fadeIn() + slideInVertically { it }, exit = fadeOut() + slideOutVertically { it }) {
            FloatingNav(tab) { tab = it }
        }
    }

    if (sheet) {
        LocationsSheet(onDismiss = { sheet = false }) {
            LocationsContent(
                vm.servers, vm.selectedServer?.id, vm.favorites, vm.latency, vm.optimalServer,
                onSelect = { vm.selectServer(it); sheet = false }, onToggleFavorite = vm::toggleFavorite, onRefresh = vm::refreshServers,
            )
        }
    }
}

@Composable
private fun FloatingNav(current: Tab, onSelect: (Tab) -> Unit) {
    val c = Ops.colors
    Row(
        Modifier.navigationBarsPadding().padding(bottom = 16.dp)
            .shadow(18.dp, RoundedCornerShape(32.dp), ambientColor = Color(0x337B4A6A), spotColor = Color(0x337B4A6A))
            .clip(RoundedCornerShape(32.dp)).background(c.card).border(1.dp, c.line, RoundedCornerShape(32.dp)).padding(6.dp),
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Tab.entries.forEach { t ->
            val active = t == current
            Row(
                Modifier.clip(CircleShape).background(if (active) c.accent else Color.Transparent).clickable { onSelect(t) }
                    .padding(horizontal = if (active) 18.dp else 16.dp, vertical = 12.dp).animateContentSize(),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(t.icon, stringResource(t.label), tint = if (active) Color.White else c.muted, modifier = Modifier.size(22.dp))
                if (active) {
                    Spacer(Modifier.width(8.dp))
                    Text(stringResource(t.label), color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                }
            }
        }
    }
}
