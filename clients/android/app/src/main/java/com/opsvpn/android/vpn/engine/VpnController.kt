package com.opsvpn.android.vpn.engine

import android.content.Context
import android.content.Intent
import android.net.VpnService
import android.os.Build
import com.opsvpn.android.core.network.OpsApiService
import com.opsvpn.android.core.network.ServerNode
import com.opsvpn.android.core.network.WireGuardRegisterRequest
import com.opsvpn.android.core.security.SecureStorage
import com.opsvpn.android.vpn.service.OpsVpnForegroundService
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

class VpnController(
    private val context: Context,
    private val storage: SecureStorage,
    private val api: OpsApiService
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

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
        return when (protocol) {
            VpnProtocol.IKEV2 -> (engines[VpnProtocol.IKEV2] as? Ikev2Engine)?.prepareConsentIntent()
            else -> VpnService.prepare(context)
        }
    }

    suspend fun connect(server: ServerNode, protocol: VpnProtocol) {
        disconnect()

        val engine = engines[protocol] ?: error("Unsupported protocol $protocol")
        activeEngine = engine

        val stateCollectJob = scope.launch {
            engine.state.collect { _state.value = it }
        }
        val statsCollectJob = scope.launch {
            engine.stats.collect { _stats.value = it }
        }

        try {
            if (!protocol.isAvailable) error("${protocol.displayName}: ${protocol.unavailableReason}. Please use WireGuard.")
            val excludedApps = storage.excludedApps
            val username = storage.username ?: error("Not logged in")
            val vpnPass = storage.vpnPassword ?: error("Missing VPN password")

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
                while (isActive && _state.value is VpnState.Connected) {
                    engine.refreshStats()
                    delay(1000L)
                }
                stateCollectJob.cancel()
                statsCollectJob.cancel()
            }
        } catch (t: Throwable) {
            stateCollectJob.cancel()
            statsCollectJob.cancel()
            runCatching { engine.disconnect() }
            activeEngine = null
            OpsVpnForegroundService.stop(context)
            _state.value = VpnState.Error(t.message ?: "Connection error")
        }
    }

    suspend fun disconnect() {
        monitorJob?.cancel()
        monitorJob = null
        activeEngine?.disconnect()
        activeEngine = null
        OpsVpnForegroundService.stop(context)
        _state.value = VpnState.Disconnected
        _stats.value = TrafficStats()
    }
}
