package com.opsvpn.android.vpn.service

import android.content.Context
import android.content.Intent
import android.net.VpnService
import android.os.ParcelFileDescriptor

/**
 * Shared Android VpnService used by OpenVPN and OpenConnect engines to allocate the TUN fd.
 */
class OpsPacketVpnService : VpnService() {

    override fun onCreate() {
        super.onCreate()
        activeInstance = this
    }

    override fun onDestroy() {
        activeInstance = null
        super.onDestroy()
    }

    override fun onRevoke() {
        activeInstance = null
        stopSelf()
    }

    companion object {
        @Volatile
        private var activeInstance: OpsPacketVpnService? = null

        fun openTun(
            context: Context,
            sessionName: String,
            addressCidr: String,
            dnsIp: String,
            excludedApps: Set<String>
        ): ParcelFileDescriptor? {
            if (activeInstance == null) {
                context.startService(Intent(context, OpsPacketVpnService::class.java))
            }
            val svc = activeInstance ?: return null
            val parts = addressCidr.split("/")
            val ip = parts[0]
            val prefix = parts.getOrNull(1)?.toIntOrNull() ?: 16

            val builder = svc.Builder()
                .setSession(sessionName)
                .addAddress(ip, prefix)
                .addRoute("0.0.0.0", 0)
                .addDnsServer(dnsIp)
                .setMtu(1400)

            excludedApps.forEach { pkg ->
                runCatching { builder.addDisallowedApplication(pkg) }
            }
            return builder.establish()
        }
    }
}
