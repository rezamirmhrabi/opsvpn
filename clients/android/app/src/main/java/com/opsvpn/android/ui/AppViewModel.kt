package com.opsvpn.android.ui

import com.opsvpn.android.core.i18n.tr
import com.opsvpn.android.core.i18n.AppLocale
import com.opsvpn.android.R
import android.app.Activity
import android.app.Application
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.opsvpn.android.OpsVpnApplication
import com.opsvpn.android.core.auth.SignInCancelled
import com.opsvpn.android.core.auth.SocialSignIn
import com.opsvpn.android.core.network.AppConfig
import com.opsvpn.android.core.network.AccountDevice
import com.opsvpn.android.core.network.AppCredentials
import com.opsvpn.android.core.network.CodeRequest
import com.opsvpn.android.core.network.DeleteAccountRequest
import com.opsvpn.android.core.network.IdTokenRequest
import com.opsvpn.android.core.network.LoginRequest
import com.opsvpn.android.core.network.MeResponse
import com.opsvpn.android.core.network.ServerNode
import com.opsvpn.android.core.network.SignupRequest
import com.opsvpn.android.core.network.readableMessage
import com.opsvpn.android.vpn.engine.VpnProtocol
import com.opsvpn.android.vpn.engine.isAvailable
import com.opsvpn.android.vpn.engine.VpnState
import android.os.Build
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.net.InetSocketAddress
import java.net.Socket

enum class Phase { SPLASH, AUTH, MAIN }

/** The node agent's HTTPS API / browser-proxy port (opsvpn-install.sh PROXY_PORT). */
private const val NODE_API_PORT = 9444

class AppViewModel(application: Application) : AndroidViewModel(application) {
    private val app = application as OpsVpnApplication
    private val storage = app.storage
    val vpn = app.vpnController

    var phase by mutableStateOf(Phase.SPLASH); private set
    var config by mutableStateOf(AppConfig()); private set
    var busy by mutableStateOf<String?>(null); private set // which auth action is running
    var authError by mutableStateOf<String?>(null)

    var servers by mutableStateOf(app.cachedServers); private set
    var selectedServer by mutableStateOf<ServerNode?>(null); private set
    val latency = mutableStateMapOf<String, Int>() // serverId -> ms, -1 = unreachable
    var me by mutableStateOf<MeResponse?>(null); private set
    var devices by mutableStateOf<List<AccountDevice>?>(null); private set
    var devicesError by mutableStateOf<String?>(null); private set
    private var pollJob: Job? = null

    var protocol by mutableStateOf(VpnProtocol.entries.firstOrNull { it.id == storage.selectedProtocol && it.isAvailable } ?: VpnProtocol.WIREGUARD); private set
    var killSwitch by mutableStateOf(storage.killSwitchEnabled); private set
    var autoConnect by mutableStateOf(storage.autoConnect); private set
    var connectionAlert by mutableStateOf(storage.connectionAlert); private set
    var excludedApps by mutableStateOf(storage.excludedApps.joinToString(", ")); private set
    var favorites by mutableStateOf(storage.favoriteServers); private set
    var themeMode by mutableStateOf(storage.themeMode); private set
    var languageTag by mutableStateOf(AppLocale.tag(application)); private set

    val username: String get() = storage.username ?: ""
    val provider: String get() = storage.authProvider ?: "password"

    init {
        viewModelScope.launch {
            val started = System.currentTimeMillis()
            launch { runCatching { app.panel.config() }.onSuccess { config = it } }
            val signedIn = !storage.accessToken.isNullOrBlank()
            if (signedIn) loadServers()
            // Let the splash animation play once, even on a fast network.
            delay((2200 - (System.currentTimeMillis() - started)).coerceAtLeast(0))
            phase = if (signedIn) Phase.MAIN else Phase.AUTH
            if (signedIn) afterSignIn()
        }
    }

    // ------------------------------------------------------------------ auth
    private suspend fun signInWith(creds: AppCredentials, provider: String) {
        val resp = try {
            app.api.login(LoginRequest(creds.username, creds.password, storage.getOrCreateDeviceId(), deviceName()))
        } catch (e: retrofit2.HttpException) {
            val removed = e.code() == 401 &&
                runCatching { e.response()?.errorBody()?.string() }.getOrNull().orEmpty().contains("\"device_removed\"")
            if (!removed) throw e
            // This install was removed from the account earlier; the person signing in now starts it afresh.
            storage.resetDeviceId()
            app.api.login(LoginRequest(creds.username, creds.password, storage.getOrCreateDeviceId(), deviceName()))
        }
        storage.deviceRemoved = false
        storage.accessToken = resp.accessToken
        storage.refreshToken = resp.refreshToken
        storage.sessionExpiresAt = resp.expiresAt
        storage.username = resp.user.username
        storage.vpnPassword = resp.user.vpnPassword
        storage.authProvider = provider
        loadServers()
        phase = Phase.MAIN
        afterSignIn()
    }

    private fun deviceName(): String {
        val maker = Build.MANUFACTURER.orEmpty().replaceFirstChar { it.uppercase() }
        val model = Build.MODEL.orEmpty()
        return (if (model.startsWith(maker, ignoreCase = true)) model else "$maker $model").trim().take(60)
    }

    private fun afterSignIn() {
        viewModelScope.launch { runCatching { app.api.me() }.onSuccess { me = it }.onFailure { checkRevoked() } }
        pollJob?.cancel()
        pollJob = viewModelScope.launch {
            var tick = 0
            while (true) {
                delay(60_000L)
                if (phase != Phase.MAIN) continue
                if (checkRevoked()) break
                if (++tick % 5 == 0) loadServers()
            }
        }
    }

    /**
     * The API client drops the session when the server refuses to refresh it, which is what
     * happens after this device is removed from the account on another device.
     */
    private fun checkRevoked(): Boolean {
        if (phase != Phase.MAIN || !storage.accessToken.isNullOrBlank()) return false
        pollJob?.cancel()
        viewModelScope.launch { vpn.disconnect() }
        me = null
        devices = null
        authError = if (storage.deviceRemoved) app.tr(R.string.err_device_removed) else null
        storage.deviceRemoved = false
        phase = Phase.AUTH
        return true
    }

    // ---------------------------------------------------------------- devices
    fun loadDevices() {
        viewModelScope.launch {
            devicesError = null
            runCatching { app.api.devices() }
                .onSuccess { r -> devices = r.devices.sortedWith(compareByDescending<AccountDevice> { it.current }.thenByDescending { it.lastSeen }) }
                .onFailure { if (!checkRevoked()) devicesError = it.readableMessage(app) }
        }
    }

    fun removeDevice(id: String, onDone: (String?) -> Unit) {
        viewModelScope.launch {
            val r = runCatching { app.api.removeDevice(id) }
            if (r.isSuccess) {
                devices = devices?.filterNot { it.deviceId == id }
                onDone(null)
            } else if (!checkRevoked()) onDone(r.exceptionOrNull()?.readableMessage(app))
        }
    }

    private fun runAuth(kind: String, block: suspend () -> Unit) {
        if (busy != null) return
        viewModelScope.launch {
            busy = kind
            authError = null
            try {
                block()
            } catch (_: SignInCancelled) {
            } catch (t: Throwable) {
                authError = t.readableMessage(app)
            } finally {
                busy = null
            }
        }
    }

    fun signIn(username: String, password: String) = runAuth("signin") {
        signInWith(AppCredentials(username.trim(), password), "password")
    }

    fun signUp(username: String, password: String) = runAuth("signup") {
        signInWith(app.panel.signup(SignupRequest(username.trim(), password)), "password")
    }

    fun google(activity: Activity) = runAuth("google") {
        val clientId = config.google.serverClientId
            ?: runCatching { app.panel.config() }.getOrNull()?.also { config = it }?.google?.serverClientId
            ?: error(app.tr(R.string.err_google_unavailable))
        val token = SocialSignIn.googleIdToken(activity, clientId)
        signInWith(app.panel.google(IdTokenRequest(token)), "google")
    }

    fun apple(activity: Activity) {
        if (!config.apple.enabled) {
            authError = app.tr(R.string.err_apple_unavailable)
            return
        }
        busy = "apple"
        // No browser installed (or all disabled): ActivityNotFoundException.
        runCatching { SocialSignIn.startApple(activity, 0xFF7B4A6A.toInt()) }.onFailure {
            busy = null
            authError = app.tr(R.string.err_apple_failed)
        }
    }

    /** opsvpn://auth?code=… or ?error=… from the Apple web flow. */
    fun onAuthRedirect(code: String?, error: String?) {
        busy = null
        when {
            code != null -> runAuth("apple") { signInWith(app.panel.exchange(CodeRequest(code)), "apple") }
            error == "cancelled" -> Unit
            error != null -> authError = if (error.length > 8 && error.contains(' ')) error else app.tr(R.string.err_apple_failed)
        }
    }

    /** Returning from the Custom Tab without finishing clears the spinner. */
    fun onResumeFromBrowser() {
        if (busy == "apple") busy = null
    }

    fun logout() {
        pollJob?.cancel()
        devices = null
        viewModelScope.launch {
            vpn.disconnect()
            storage.clearAuth()
            me = null
            phase = Phase.AUTH
        }
    }

    fun deleteAccount(onDone: (String?) -> Unit) {
        viewModelScope.launch {
            val user = storage.username
            val pass = storage.vpnPassword
            val result = runCatching {
                if (user == null || pass == null) error(app.tr(R.string.err_not_signed_in))
                app.panel.deleteAccount(DeleteAccountRequest(user, pass))
            }
            if (result.isSuccess) {
                vpn.disconnect()
                storage.clearAuth()
                me = null
                phase = Phase.AUTH
                onDone(null)
            } else {
                onDone(result.exceptionOrNull()?.readableMessage(app))
            }
        }
    }

    // --------------------------------------------------------------- servers
    suspend fun loadServers() {
        runCatching { app.api.getServers() }.onFailure { checkRevoked() }.onSuccess { list ->
            servers = list
            app.cachedServers = list
            selectedServer = list.firstOrNull { it.id == storage.selectedServerId } ?: selectedServer ?: list.firstOrNull()
            probeLatency(list)
        }
    }

    fun refreshServers() {
        viewModelScope.launch { loadServers() }
    }

    /** TCP connect time to each node's API port: a cheap, permission-free latency estimate. */
    private fun probeLatency(list: List<ServerNode>) {
        viewModelScope.launch {
            val results = withContext(Dispatchers.IO) {
                list.map { s ->
                    async {
                        s.id to runCatching {
                            val t = System.nanoTime()
                            // Every node answers on its API/proxy port; 443 is only open when ocserv runs.
                            Socket().use { it.connect(InetSocketAddress(s.domain.ifBlank { s.publicIp }, NODE_API_PORT), 2500) }
                            ((System.nanoTime() - t) / 1_000_000).toInt()
                        }.getOrDefault(-1)
                    }
                }.awaitAll()
            }
            results.forEach { (id, ms) -> latency[id] = ms }
        }
    }

    /** Lowest latency, then lowest load. */
    val optimalServer: ServerNode?
        get() = servers.minWithOrNull(
            compareBy<ServerNode> { latency[it.id]?.takeIf { ms -> ms >= 0 } ?: 9999 }.thenBy { it.load }
        )

    fun selectServer(server: ServerNode, reconnect: Boolean = true) {
        val changed = server.id != selectedServer?.id
        selectedServer = server
        storage.selectedServerId = server.id
        val st = vpn.state.value
        if (reconnect && changed && (st is VpnState.Connected || st is VpnState.Connecting)) {
            viewModelScope.launch { vpn.connect(server, protocol) }
        }
    }

    fun toggleFavorite(id: String) {
        favorites = if (id in favorites) favorites - id else favorites + id
        storage.favoriteServers = favorites
    }

    // ------------------------------------------------------------------ vpn
    fun connect() {
        val srv = selectedServer ?: optimalServer ?: return
        if (selectedServer == null) selectServer(srv, reconnect = false)
        viewModelScope.launch { vpn.connect(srv, protocol) }
    }

    fun disconnect() {
        viewModelScope.launch { vpn.disconnect() }
    }

    // ------------------------------------------------------------- settings
    fun updateProtocol(p: VpnProtocol) {
        val changed = p != protocol
        protocol = p
        storage.selectedProtocol = p.id
        // Switching protocol while connected/connecting reconnects with the new one.
        val st = vpn.state.value
        val srv = selectedServer
        if (changed && srv != null && (st is VpnState.Connected || st is VpnState.Connecting)) {
            viewModelScope.launch { vpn.connect(srv, p) }
        }
    }

    fun updateKillSwitch(v: Boolean) {
        killSwitch = v
        storage.killSwitchEnabled = v
    }

    fun updateAutoConnect(v: Boolean) {
        autoConnect = v
        storage.autoConnect = v
    }

    fun updateConnectionAlert(v: Boolean) {
        connectionAlert = v
        storage.connectionAlert = v
    }

    fun updateExcludedApps(raw: String) {
        excludedApps = raw
        storage.excludedApps = raw.split(",", "\n").map { it.trim() }.filter { it.isNotEmpty() }.toSet()
    }

    fun updateLanguage(tag: String) {
        languageTag = tag
        AppLocale.setTag(app, tag)
    }

    fun updateTheme(mode: String) {
        themeMode = mode
        storage.themeMode = mode
    }

    fun resetVpnSettings() {
        storage.resetVpnSettings()
        protocol = VpnProtocol.entries.firstOrNull { it.id == storage.selectedProtocol && it.isAvailable } ?: VpnProtocol.WIREGUARD
        killSwitch = storage.killSwitchEnabled
        autoConnect = storage.autoConnect
        connectionAlert = storage.connectionAlert
        excludedApps = ""
    }
}
