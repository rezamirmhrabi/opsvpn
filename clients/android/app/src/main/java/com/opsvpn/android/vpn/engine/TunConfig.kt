package com.opsvpn.android.vpn.engine

import android.net.VpnService
import android.os.ParcelFileDescriptor
import android.util.Log

/** What the native core asked for; turned into a TUN with [establish]. */
class TunConfig {
    var address: String? = null
    var prefix: Int = 32
    var address6: String? = null
    var prefix6: Int = 128
    var mtu: Int = 1400
    val routes = mutableListOf<Pair<String, Int>>()
    val routes6 = mutableListOf<Pair<String, Int>>()
    val dns = mutableListOf<String>()
    var domain: String? = null

    fun establish(
        service: VpnService,
        session: String,
        excludedApps: Set<String>
    ): ParcelFileDescriptor? {
        val addr = address ?: return null
        val b = service.Builder().setSession(session).setMtu(mtu)
        b.addAddress(addr, prefix)
        address6?.let { runCatching { b.addAddress(it, prefix6) } }
        if (routes.isEmpty()) b.addRoute("0.0.0.0", 0)
        routes.forEach { (net, len) ->
            runCatching { b.addRoute(maskNetwork(net, len), len) }
                .onFailure { Log.w(TAG, "route $net/$len skipped: ${it.message}") }
        }
        routes6.forEach { (net, len) -> runCatching { b.addRoute(net, len) } }
        dns.forEach { runCatching { b.addDnsServer(it) } }
        domain?.let { runCatching { b.addSearchDomain(it) } }
        excludedApps.forEach { runCatching { b.addDisallowedApplication(it) } }
        return b.establish()
    }

    companion object {
        private const val TAG = "TunConfig"

        /** 255.255.0.0 -> 16. */
        fun maskToPrefix(mask: String): Int =
            mask.split('.').mapNotNull { it.toIntOrNull() }
                .sumOf { Integer.bitCount(it and 0xff) }

        /** "10.0.0.0/8" or "10.0.0.0/255.0.0.0" -> ("10.0.0.0", 8). */
        fun parseCidr(s: String): Pair<String, Int>? {
            val parts = s.trim().split('/')
            if (parts.size != 2) return null
            val len = parts[1].toIntOrNull() ?: if (parts[1].contains('.')) maskToPrefix(parts[1]) else return null
            return parts[0] to len
        }

        /** Clears host bits, which VpnService.Builder.addRoute rejects. */
        fun maskNetwork(ip: String, prefix: Int): String {
            val o = ip.split('.').map { it.toInt() }
            if (o.size != 4) return ip
            val v = (o[0] shl 24) or (o[1] shl 16) or (o[2] shl 8) or o[3]
            val m = if (prefix == 0) 0 else (-1 shl (32 - prefix))
            val n = v and m
            return "${(n ushr 24) and 0xff}.${(n ushr 16) and 0xff}.${(n ushr 8) and 0xff}.${n and 0xff}"
        }
    }
}
