package com.opsvpn.android

import android.app.Activity
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.*
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.opsvpn.android.core.network.LoginRequest
import com.opsvpn.android.core.network.ServerNode
import com.opsvpn.android.ui.screens.HomeScreen
import com.opsvpn.android.ui.screens.LoginScreen
import com.opsvpn.android.ui.screens.ServersScreen
import com.opsvpn.android.ui.screens.SettingsScreen
import com.opsvpn.android.ui.theme.OpsVpnTheme
import com.opsvpn.android.vpn.engine.VpnProtocol
import com.opsvpn.android.vpn.engine.VpnState
import kotlinx.coroutines.launch

private enum class Screen { LOGIN, HOME, SERVERS, SETTINGS }

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val app = application as OpsVpnApplication

        setContent {
            OpsVpnTheme {
                val scope = rememberCoroutineScope()
                var currentScreen by remember {
                    mutableStateOf(
                        if (app.storage.accessToken.isNullOrBlank()) Screen.LOGIN else Screen.HOME
                    )
                }

                var isLoggingIn by remember { mutableStateOf(false) }
                var loginError by remember { mutableStateOf<String?>(null) }
                var servers by remember { mutableStateOf(app.cachedServers) }
                var selectedServer by remember { mutableStateOf<ServerNode?>(null) }
                var selectedProtocol by remember {
                    mutableStateOf(
                        VpnProtocol.entries.firstOrNull { it.id == app.storage.selectedProtocol }
                            ?: VpnProtocol.WIREGUARD
                    )
                }
                var killSwitch by remember { mutableStateOf(app.storage.killSwitchEnabled) }
                var excludedAppsText by remember {
                    mutableStateOf(app.storage.excludedApps.joinToString(", "))
                }

                val vpnState by app.vpnController.state.collectAsStateWithLifecycle()
                val stats by app.vpnController.stats.collectAsStateWithLifecycle()

                suspend fun loadServers() {
                    runCatching { app.api.getServers() }.onSuccess { list ->
                        servers = list
                        app.cachedServers = list
                        selectedServer = list.firstOrNull { it.id == app.storage.selectedServerId }
                            ?: list.firstOrNull()
                    }
                }

                LaunchedEffect(currentScreen) {
                    if (currentScreen != Screen.LOGIN) {
                        while (true) {
                            loadServers()
                            kotlinx.coroutines.delay(5 * 60 * 1000L)
                        }
                    }
                }

                val vpnPermissionLauncher = rememberLauncherForActivityResult(
                    ActivityResultContracts.StartActivityForResult()
                ) { result ->
                    if (result.resultCode == Activity.RESULT_OK) {
                        val srv = selectedServer ?: return@rememberLauncherForActivityResult
                        scope.launch { app.vpnController.connect(srv, selectedProtocol) }
                    }
                }

                when (currentScreen) {
                    Screen.LOGIN -> LoginScreen(
                        isLoading = isLoggingIn,
                        errorMessage = loginError,
                        onLogin = { user, pass ->
                            scope.launch {
                                isLoggingIn = true
                                loginError = null
                                runCatching {
                                    val resp = app.api.login(LoginRequest(user, pass))
                                    app.storage.accessToken = resp.accessToken
                                    app.storage.refreshToken = resp.refreshToken
                                    app.storage.sessionExpiresAt = resp.expiresAt
                                    app.storage.username = resp.user.username
                                    app.storage.vpnPassword = resp.user.vpnPassword
                                    loadServers()
                                }.onSuccess {
                                    currentScreen = Screen.HOME
                                }.onFailure { err ->
                                    loginError = err.message ?: "Login failed"
                                }
                                isLoggingIn = false
                            }
                        }
                    )

                    Screen.HOME -> HomeScreen(
                        vpnState = vpnState,
                        stats = stats,
                        selectedServer = selectedServer,
                        selectedProtocol = selectedProtocol,
                        killSwitchEnabled = killSwitch,
                        onToggleConnection = {
                            scope.launch {
                                if (vpnState is VpnState.Connected || vpnState is VpnState.Connecting) {
                                    app.vpnController.disconnect()
                                } else {
                                    val srv = selectedServer ?: return@launch
                                    val permIntent = app.vpnController.prepareVpnPermissionIntent(selectedProtocol)
                                    if (permIntent != null) {
                                        vpnPermissionLauncher.launch(permIntent)
                                    } else {
                                        app.vpnController.connect(srv, selectedProtocol)
                                    }
                                }
                            }
                        },
                        onOpenServers = { currentScreen = Screen.SERVERS },
                        onOpenSettings = { currentScreen = Screen.SETTINGS }
                    )

                    Screen.SERVERS -> ServersScreen(
                        servers = servers,
                        selectedServerId = selectedServer?.id,
                        onSelect = { srv ->
                            selectedServer = srv
                            app.storage.selectedServerId = srv.id
                            currentScreen = Screen.HOME
                        },
                        onRefresh = { scope.launch { loadServers() } },
                        onBack = { currentScreen = Screen.HOME }
                    )

                    Screen.SETTINGS -> SettingsScreen(
                        username = app.storage.username ?: "User",
                        selectedProtocol = selectedProtocol,
                        killSwitchEnabled = killSwitch,
                        excludedAppsInput = excludedAppsText,
                        onSelectProtocol = { proto ->
                            selectedProtocol = proto
                            app.storage.selectedProtocol = proto.id
                        },
                        onToggleKillSwitch = { enabled ->
                            killSwitch = enabled
                            app.storage.killSwitchEnabled = enabled
                        },
                        onSaveExcludedApps = { raw ->
                            excludedAppsText = raw
                            val set = raw.split(",")
                                .map { it.trim() }
                                .filter { it.isNotEmpty() }
                                .toSet()
                            app.storage.excludedApps = set
                        },
                        onLogout = {
                            scope.launch {
                                app.vpnController.disconnect()
                                app.storage.clearAuth()
                                currentScreen = Screen.LOGIN
                            }
                        },
                        onBack = { currentScreen = Screen.HOME }
                    )
                }
            }
        }
    }
}
