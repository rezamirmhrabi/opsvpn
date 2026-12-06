package com.opsvpn.android.vpn.engine

import android.content.Context
import android.content.Intent
import android.net.Ikev2VpnProfile
import android.net.VpnManager
import android.os.Build
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/**
 * Native Android IKEv2/IPsec engine using Ikev2VpnProfile (API 30+ / Android 11+).
 * Connects to strongSwan ikev2-eap (EAP-MSCHAPv2 via FreeRADIUS).
 */
class Ikev2Engine(private val context: Context) : VpnEngine {
    override val protocol = VpnProtocol.IKEV2

    private val vpnManager = context.getSystemService(VpnManager::class.java)
    private val _state = MutableStateFlow<VpnState>(VpnState.Disconnected)
    override val state: StateFlow<VpnState> = _state

    private val _stats = MutableStateFlow(TrafficStats())
    override val stats: StateFlow<TrafficStats> = _stats

    fun prepareConsentIntent(): Intent? {
        return vpnManager?.provisionVpnProfile(
            Ikev2VpnProfile.Builder("opsvpn.invalid", "opsvpn.invalid")
                .setAuthUsernamePassword("check", "check", null)
                .build()
        )
    }

    override suspend fun connect(config: EngineConfig) {
        val cfg = config as? EngineConfig.Ikev2
            ?: error("Ikev2Engine requires EngineConfig.Ikev2")

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            val msg = "Native IKEv2 requires Android 11 or newer. Please use WireGuard."
            _state.value = VpnState.Error(msg)
            error(msg)
        }

        _state.value = VpnState.Connecting(cfg.serverName, protocol)
        try {
            val profileBuilder = Ikev2VpnProfile.Builder(cfg.serverAddress, cfg.remoteId)
                .setAuthUsernamePassword(cfg.username, cfg.password, null)
                .setBypassable(true)
                .setMaxMtu(1400)

            val consentIntent = vpnManager.provisionVpnProfile(profileBuilder.build())
            if (consentIntent != null) {
                throw SecurityException("VPN profile consent required from Activity")
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                vpnManager.startProvisionedVpnProfileSession()
            } else {
                @Suppress("DEPRECATION")
                vpnManager.startProvisionedVpnProfile()
            }
            _state.value = VpnState.Connected(
                serverName = cfg.serverName,
                protocol = protocol,
                assignedIp = "10.10.x.x (IKEv2)"
            )
        } catch (t: Throwable) {
            _state.value = VpnState.Error(t.message ?: "IKEv2 connection failed")
            throw t
        }
    }

    override suspend fun disconnect() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            runCatching { vpnManager?.stopProvisionedVpnProfile() }
        }
        _state.value = VpnState.Disconnected
        _stats.value = TrafficStats()
    }

    override suspend fun refreshStats() {
        // Android VpnManager does not expose per-session byte counters directly;
        // TrafficStats from NetworkStatsManager can be added here if READ_NETWORK_USAGE_HISTORY is granted.
    }
}
