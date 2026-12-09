package com.opsvpn.android.vpn.engine

import com.opsvpn.android.core.i18n.tr
import com.opsvpn.android.R
import android.content.Context
import android.content.Intent
import android.net.Ikev2VpnProfile
import android.net.VpnManager
import android.os.Build
import androidx.annotation.RequiresApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/**
 * Native Android IKEv2/IPsec engine using Ikev2VpnProfile (API 30+ / Android 11+).
 * Connects to strongSwan ikev2-eap (EAP-MSCHAPv2 via FreeRADIUS).
 *
 * Every reference to VpnManager / Ikev2VpnProfile lives in [Api30], which is only
 * loaded on Android 11+. On older phones (minSdk 26) this class must still be
 * constructible: the app creates all engines at start-up.
 */
class Ikev2Engine(private val context: Context) : VpnEngine {
    override val protocol = VpnProtocol.IKEV2

    private val _state = MutableStateFlow<VpnState>(VpnState.Disconnected)
    override val state: StateFlow<VpnState> = _state

    private val _stats = MutableStateFlow(TrafficStats())
    override val stats: StateFlow<TrafficStats> = _stats

    private val supported: Boolean get() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R

    fun prepareConsentIntent(): Intent? =
        if (supported) Api30.consentIntent(context) else null

    override suspend fun connect(config: EngineConfig) {
        val cfg = config as? EngineConfig.Ikev2
            ?: error("Ikev2Engine requires EngineConfig.Ikev2")

        if (!supported) {
            val msg = context.tr(R.string.err_ikev2_old_android)
            _state.value = VpnState.Error(msg)
            error(msg)
        }

        _state.value = VpnState.Connecting(cfg.serverName, protocol)
        try {
            Api30.start(context, cfg)
            _state.value = VpnState.Connected(
                serverName = cfg.serverName,
                protocol = protocol,
                assignedIp = "10.10.x.x (IKEv2)"
            )
        } catch (t: Throwable) {
            _state.value = VpnState.Error(t.message ?: context.tr(R.string.err_connect_failed, "IKEv2"))
            throw t
        }
    }

    override suspend fun disconnect() {
        if (supported) runCatching { Api30.stop(context) }
        _state.value = VpnState.Disconnected
        _stats.value = TrafficStats()
    }

    override suspend fun refreshStats() {
        // VpnManager does not expose per-session byte counters.
    }

    @RequiresApi(Build.VERSION_CODES.R)
    private object Api30 {
        private fun manager(context: Context): VpnManager =
            context.getSystemService(VpnManager::class.java)
                ?: error("VPN service unavailable on this device")

        fun consentIntent(context: Context): Intent? =
            manager(context).provisionVpnProfile(
                Ikev2VpnProfile.Builder("opsvpn.invalid", "opsvpn.invalid")
                    .setAuthUsernamePassword("check", "check", null)
                    .build()
            )

        fun start(context: Context, cfg: EngineConfig.Ikev2) {
            val vpn = manager(context)
            val profile = Ikev2VpnProfile.Builder(cfg.serverAddress, cfg.remoteId)
                .setAuthUsernamePassword(cfg.username, cfg.password, null)
                .setBypassable(true)
                .setMaxMtu(1400)
                .build()
            if (vpn.provisionVpnProfile(profile) != null) {
                throw SecurityException("VPN profile consent required from Activity")
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                vpn.startProvisionedVpnProfileSession()
            } else {
                @Suppress("DEPRECATION")
                vpn.startProvisionedVpnProfile()
            }
        }

        fun stop(context: Context) = manager(context).stopProvisionedVpnProfile()
    }
}
