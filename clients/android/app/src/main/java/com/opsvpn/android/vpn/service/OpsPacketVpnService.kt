package com.opsvpn.android.vpn.service

import android.content.Context
import android.content.Intent
import android.net.VpnService
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withTimeout

/**
 * The VpnService used by the OpenVPN and OpenConnect engines: it owns the TUN
 * interface (Builder/establish) and protects the engines' sockets from being
 * routed into the tunnel.
 */
class OpsPacketVpnService : VpnService() {

    override fun onCreate() {
        super.onCreate()
        current.value = this
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int = START_NOT_STICKY

    override fun onDestroy() {
        if (current.value === this) current.value = null
        super.onDestroy()
    }

    /** The user revoked the VPN or another VPN app took over. */
    override fun onRevoke() {
        onRevoked?.invoke()
        super.onRevoke()
    }

    companion object {
        private val current = MutableStateFlow<OpsPacketVpnService?>(null)

        /** Set by the running engine; called when Android revokes the VPN. */
        @Volatile
        var onRevoked: (() -> Unit)? = null

        /** Starts the service if needed and returns the live instance. */
        suspend fun awaitInstance(context: Context): OpsPacketVpnService {
            current.value?.let { return it }
            context.startService(Intent(context, OpsPacketVpnService::class.java))
            return withTimeout(5_000) { current.filterNotNull().first() }
        }

        fun stop(context: Context) {
            onRevoked = null
            context.stopService(Intent(context, OpsPacketVpnService::class.java))
        }
    }
}
