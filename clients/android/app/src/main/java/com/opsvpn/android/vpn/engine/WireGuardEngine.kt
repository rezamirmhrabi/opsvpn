package com.opsvpn.android.vpn.engine

import com.opsvpn.android.core.i18n.tr
import com.opsvpn.android.R
import android.content.Context
import com.wireguard.android.backend.GoBackend
import com.wireguard.android.backend.Tunnel
import com.wireguard.config.Config
import com.wireguard.config.InetEndpoint
import com.wireguard.config.InetNetwork
import com.wireguard.config.Interface
import com.wireguard.config.Peer
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.withContext
import java.net.InetAddress

class WireGuardEngine(context: Context) : VpnEngine {
    private val appContext = context.applicationContext
    override val protocol = VpnProtocol.WIREGUARD

    private val backend = GoBackend(context.applicationContext)
    private val _state = MutableStateFlow<VpnState>(VpnState.Disconnected)
    override val state: StateFlow<VpnState> = _state

    private val _stats = MutableStateFlow(TrafficStats())
    override val stats: StateFlow<TrafficStats> = _stats

    private var prevRx = 0L
    private var prevTx = 0L
    private var prevTs = 0L

    private val tunnel = object : Tunnel {
        override fun getName(): String = "opsvpn-wg0"
        override fun onStateChange(newState: Tunnel.State) {
            if (newState == Tunnel.State.DOWN && _state.value is VpnState.Connected) {
                _state.value = VpnState.Disconnected
                _stats.value = TrafficStats()
            }
        }
    }

    override suspend fun connect(config: EngineConfig) {
        val cfg = config as? EngineConfig.WireGuard
            ?: error("WireGuardEngine requires EngineConfig.WireGuard")

        _state.value = VpnState.Connecting(cfg.serverName, protocol)
        withContext(Dispatchers.IO) {
            try {
                val ifaceBuilder = Interface.Builder()
                    .parsePrivateKey(cfg.privateKeyBase64)
                    .addAddress(InetNetwork.parse(cfg.assignedIp))
                    .setMtu(if (cfg.mtu > 0) cfg.mtu else 1280)

                cfg.dns.split(',').map { it.trim() }.filter { it.isNotEmpty() }
                    .forEach { ifaceBuilder.addDnsServer(InetAddress.getByName(it)) }

                // GoBackend refuses the whole tunnel if one excluded package is not installed
                // (uninstalled since, or mistyped), so pass only apps that exist on this device.
                val installed = cfg.excludedApps.filter { pkg ->
                    runCatching { appContext.packageManager.getApplicationInfo(pkg, 0) }.isSuccess
                }
                if (installed.isNotEmpty()) ifaceBuilder.excludeApplications(installed)

                val peerBuilder = Peer.Builder()
                    .parsePublicKey(cfg.serverPublicKey)
                    .setEndpoint(InetEndpoint.parse(cfg.endpoint))
                if (cfg.presharedKey.isNotBlank()) peerBuilder.parsePreSharedKey(cfg.presharedKey)
                if (cfg.persistentKeepalive > 0) peerBuilder.setPersistentKeepalive(cfg.persistentKeepalive)

                cfg.allowedIps.forEach { cidr ->
                    peerBuilder.addAllowedIp(InetNetwork.parse(cidr))
                }

                val wgConfig = Config.Builder()
                    .setInterface(ifaceBuilder.build())
                    .addPeer(peerBuilder.build())
                    .build()

                backend.setState(tunnel, Tunnel.State.UP, wgConfig)
                prevRx = 0L
                prevTx = 0L
                prevTs = System.currentTimeMillis()
                _state.value = VpnState.Connected(
                    serverName = cfg.serverName,
                    protocol = protocol,
                    assignedIp = cfg.assignedIp
                )
            } catch (t: Throwable) {
                _state.value = VpnState.Error(t.message ?: appContext.tr(R.string.err_connect_failed, "WireGuard"))
                throw t
            }
        }
    }

    override suspend fun disconnect() {
        withContext(Dispatchers.IO) {
            runCatching { backend.setState(tunnel, Tunnel.State.DOWN, null) }
            _state.value = VpnState.Disconnected
            _stats.value = TrafficStats()
        }
    }

    override suspend fun refreshStats() {
        if (_state.value !is VpnState.Connected) return
        withContext(Dispatchers.IO) {
            runCatching {
                val s = backend.getStatistics(tunnel)
                val rx = s.totalRx()
                val tx = s.totalTx()
                val now = System.currentTimeMillis()
                val dt = ((now - prevTs).coerceAtLeast(1000L)) / 1000.0
                val rxRate = ((rx - prevRx).coerceAtLeast(0L) / dt).toLong()
                val txRate = ((tx - prevTx).coerceAtLeast(0L) / dt).toLong()
                prevRx = rx
                prevTx = tx
                prevTs = now
                _stats.value = TrafficStats(rx, tx, rxRate, txRate)
            }
        }
    }
}
