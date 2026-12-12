package com.opsvpn.android.vpn.engine

import com.opsvpn.android.core.i18n.tr
import com.opsvpn.android.R
import android.content.Context
import android.content.Intent
import android.net.VpnService
import android.os.Build
import com.opsvpn.android.core.network.OpsApiService
import com.opsvpn.android.core.network.ServerNode
import com.opsvpn.android.core.network.WireGuardRegisterRequest
import com.opsvpn.android.core.security.SecureStorage
import com.opsvpn.android.vpn.service.OpsVpnForegroundService
import android.util.Log
import kotlinx.coroutines.CoroutineExceptionHandler
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

class VpnController(
    private val context: Context,
    private val storage: SecureStorage,
    private val api: OpsApiService
) {
    // A failure in one background job must never take the whole app down.
    private val scope = CoroutineScope(
        SupervisorJob() + Dispatchers.Main.immediate +
            CoroutineExceptionHandler { _, t -> Log.e("VpnController", "background job failed", t) }
    )

    private val engines: Map<VpnProtocol, VpnEngine> = mapOf(
        VpnProtocol.WIREGUARD to WireGuardEngine(context),
        VpnProtocol.IKEV2 to Ikev2Engine(context),
        VpnProtocol.OPENVPN_UDP to OpenVpnEngine(context, VpnProtocol.OPENVPN_UDP),
        VpnProtocol.OPENVPN_TCP to OpenVpnEngine(context, VpnProtocol.OPENVPN_TCP),
        VpnProtocol.OPENCONNECT to OpenConnectEngine(context)
    )

    private val _state = MutableStateFlow<VpnState>(VpnState.Disconnected)
    val state: StateFlow<VpnState> = _state

    private val _stats = MutableStateFlow(TrafficStats())
    val stats: StateFlow<TrafficStats> = _stats

    private var activeEngine: VpnEngine? = null
    private var monitorJob: Job? = null

    fun prepareVpnPermissionIntent(protocol: VpnProtocol): Intent? {
        // Called straight from a tap: a system error here must not crash the app. On failure
        // connect() runs anyway and reports what went wrong.
        return runCatching {
            when (protocol) {
                VpnProtocol.IKEV2 -> (engines[VpnProtocol.IKEV2] as? Ikev2Engine)?.prepareConsentIntent()
                else -> VpnService.prepare(context)
            }
        }.onFailure { Log.w("VpnController", "VPN permission check failed", it) }.getOrNull()
    }

    /** Serializes connect/disconnect so two engines never run at once. */
    private val lifecycle = Mutex()
    private var connectJob: Job? = null

    /**
     * Connects, replacing any connection or connection attempt in progress
     * (switching server or protocol while connecting cancels the old attempt).
     */
    suspend fun connect(server: ServerNode, protocol: VpnProtocol) {
        connectJob?.cancel()
        val job = scope.launch {
            lifecycle.withLock {
                stopActive()
                doConnect(server, protocol)
            }
        }
        connectJob = job
        job.join()
    }

    private suspend fun doConnect(server: ServerNode, protocol: VpnProtocol) {

        val engine = engines[protocol] ?: error("Unsupported protocol $protocol")
        activeEngine = engine

        val stateCollectJob = scope.launch {
            engine.state.collect { _state.value = it }
        }
        val statsCollectJob = scope.launch {
            engine.stats.collect { _stats.value = it }
        }

        try {
            if (!protocol.isAvailable) error(if (protocol == VpnProtocol.IKEV2) context.tr(R.string.err_ikev2_old_android) else context.tr(R.string.err_protocol_unavailable, protocol.displayName))
            val excludedApps = storage.excludedApps
            val username = storage.username ?: error(context.tr(R.string.err_not_signed_in))
            val vpnPass = storage.vpnPassword ?: error(context.tr(R.string.err_not_signed_in))

            val config: EngineConfig = when (protocol) {
                VpnProtocol.WIREGUARD -> {
                    val keyPair = storage.getOrCreateWireGuardKeyPair()
                    val peer = api.registerWireGuard(
                        WireGuardRegisterRequest(
                            serverId = server.id,
                            deviceId = storage.getOrCreateDeviceId(),
                            deviceName = "${Build.MANUFACTURER} ${Build.MODEL}",
                            platform = "android",
                            publicKey = keyPair.publicKey.toBase64()
                        )
                    )
                    EngineConfig.WireGuard(
                        serverName = server.name,
                        privateKeyBase64 = keyPair.privateKey.toBase64(),
                        assignedIp = peer.assignedIp,
                        serverPublicKey = peer.serverPublicKey,
                        presharedKey = peer.presharedKey,
                        endpoint = peer.endpoint,
                        dns = peer.dns,
                        allowedIps = peer.allowedIps,
                        mtu = peer.mtu,
                        persistentKeepalive = peer.persistentKeepalive,
                        excludedApps = excludedApps
                    )
                }

                VpnProtocol.IKEV2 -> {
                    val profile = api.getIkev2Profile(server.id)
                    EngineConfig.Ikev2(
                        serverName = server.name,
                        serverAddress = profile.serverAddress,
                        remoteId = profile.remoteId,
                        username = username,
                        password = vpnPass,
                        excludedApps = excludedApps
                    )
                }

                VpnProtocol.OPENVPN_UDP, VpnProtocol.OPENVPN_TCP -> {
                    val transport = if (protocol == VpnProtocol.OPENVPN_TCP) "tcp" else "udp"
                    val profile = api.getOpenVpnProfile(server.id, transport)
                    EngineConfig.OpenVpn(
                        serverName = server.name,
                        protocol = protocol,
                        ovpnProfile = profile.ovpnProfile,
                        username = username,
                        password = vpnPass,
                        excludedApps = excludedApps
                    )
                }

                VpnProtocol.OPENCONNECT -> {
                    val profile = api.getOpenConnectProfile(server.id)
                    EngineConfig.OpenConnect(
                        serverName = server.name,
                        serverUrl = profile.serverUrl,
                        username = username,
                        password = vpnPass,
                        dns = profile.dns,
                        excludedApps = excludedApps
                    )
                }
            }

            engine.connect(config)
            // Start the status notification only once the tunnel is up. Starting a
            // foreground service and stopping it again before it reaches
            // startForeground() (a fast failure) makes Android kill the app.
            OpsVpnForegroundService.start(context, server.name, protocol.displayName)

            monitorJob?.cancel()
            monitorJob = scope.launch {
                // OpenVPN briefly reports Connecting while it reconnects: keep following it.
                while (isActive && (_state.value is VpnState.Connected || _state.value is VpnState.Connecting)) {
                    if (_state.value is VpnState.Connected) runCatching { engine.refreshStats() }
                    delay(1000L)
                }
                stateCollectJob.cancel()
                statsCollectJob.cancel()
                // The tunnel dropped on its own (error, revoked by another VPN app, server gone):
                // release the engine and remove the "connected" notification.
                if (isActive) lifecycle.withLock {
                    if (activeEngine === engine) {
                        kotlinx.coroutines.withContext(kotlinx.coroutines.NonCancellable) { runCatching { engine.disconnect() } }
                        activeEngine = null
                        OpsVpnForegroundService.stop(context)
                        _stats.value = TrafficStats()
                    }
                }
            }
        } catch (t: Throwable) {
            stateCollectJob.cancel()
            statsCollectJob.cancel()
            kotlinx.coroutines.withContext(kotlinx.coroutines.NonCancellable) { runCatching { engine.disconnect() } }
            activeEngine = null
            OpsVpnForegroundService.stop(context)
            // A cancelled attempt (user cancelled / switched) is not an error.
            _state.value = if (t is CancellationException) VpnState.Disconnected
                           else VpnState.Error(t.message ?: context.tr(R.string.err_generic))
        }
    }

    suspend fun disconnect() {
        connectJob?.cancel()
        connectJob = null
        lifecycle.withLock { stopActive() }
        _state.value = VpnState.Disconnected
    }

    private suspend fun stopActive() {
        monitorJob?.cancel()
        monitorJob = null
        activeEngine?.let { e -> kotlinx.coroutines.withContext(kotlinx.coroutines.NonCancellable) { runCatching { e.disconnect() } } }
        activeEngine = null
        OpsVpnForegroundService.stop(context)
        _stats.value = TrafficStats()
    }
}
