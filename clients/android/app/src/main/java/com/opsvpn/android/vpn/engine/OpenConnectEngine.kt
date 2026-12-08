package com.opsvpn.android.vpn.engine

import android.content.Context
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.util.Log
import com.opsvpn.android.vpn.service.OpsPacketVpnService
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import org.infradead.libopenconnect.LibOpenConnect
import java.io.ByteArrayInputStream
import java.security.KeyStore
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import javax.net.ssl.TrustManagerFactory
import javax.net.ssl.X509TrustManager
import kotlin.concurrent.thread

/**
 * Cisco AnyConnect / ocserv (TCP/UDP 443) using the bundled libopenconnect
 * (jniLibs/<abi>/libopenconnect.so with its JNI glue; Java API in
 * org.infradead.libopenconnect).
 *
 * The server certificate is checked against Android's own trust store and the
 * host name, since OpenSSL in the app has no CA bundle of its own.
 */
class OpenConnectEngine(private val context: Context) : VpnEngine {
    override val protocol = VpnProtocol.OPENCONNECT

    private val _state = MutableStateFlow<VpnState>(VpnState.Disconnected)
    override val state: StateFlow<VpnState> = _state

    private val _stats = MutableStateFlow(TrafficStats())
    override val stats: StateFlow<TrafficStats> = _stats

    @Volatile private var client: Client? = null
    @Volatile private var worker: Thread? = null
    private var prev = Triple(0L, 0L, 0L)

    override suspend fun connect(config: EngineConfig) {
        val cfg = config as? EngineConfig.OpenConnect
            ?: error("OpenConnectEngine requires EngineConfig.OpenConnect")
        _state.value = VpnState.Connecting(cfg.serverName, protocol)
        val ready = CompletableDeferred<String>()
        try {
            withContext(Dispatchers.IO) {
                if (!NativeCores.supported) error("Cisco AnyConnect is not available on this device")
                // LibOpenConnect's static initializer calls into JNI, so the
                // library must be loaded before the first Client is created.
                NativeCores.loadOpenConnect()
                val svc = OpsPacketVpnService.awaitInstance(context)
                OpsPacketVpnService.onRevoked = { client?.stopping = true; client?.cancel(); _state.value = VpnState.Disconnected }
                val c = Client(svc, cfg, ready)
                client = c
                worker = thread(name = "openconnect", isDaemon = true) { c.run() }
                val ip = withTimeout(CONNECT_TIMEOUT_MS) { ready.await() }
                _state.value = VpnState.Connected(cfg.serverName, protocol, ip)
            }
        } catch (t: Throwable) {
            withContext(Dispatchers.IO) { stopInternal() }
            val msg = if (t is kotlinx.coroutines.TimeoutCancellationException)
                "Cisco AnyConnect: no answer from the server" + (client?.lastError?.let { " ($it)" } ?: "")
            else t.message ?: "Cisco AnyConnect connection failed"
            _state.value = VpnState.Error(msg)
            throw IllegalStateException(msg, t)
        }
    }

    override suspend fun disconnect() {
        withContext(Dispatchers.IO) { stopInternal() }
        OpsPacketVpnService.stop(context)
        _state.value = VpnState.Disconnected
        _stats.value = TrafficStats()
    }

    override suspend fun refreshStats() {
        client?.requestStats()
    }

    private fun stopInternal() {
        val c = client ?: return
        c.stopping = true
        c.cancel()
        worker?.join(3_000)
        runCatching { c.tun?.close() }
        client = null
        worker = null
        prev = Triple(0L, 0L, 0L)
    }

    private inner class Client(
        private val svc: OpsPacketVpnService,
        private val cfg: EngineConfig.OpenConnect,
        private val ready: CompletableDeferred<String>
    ) : LibOpenConnect("OpenConnect VPN Agent (OpsVPN Android)") {
        @Volatile var stopping = false
        @Volatile var lastError: String? = null
        @Volatile var tun: ParcelFileDescriptor? = null
        private var passwordTries = 0
        private val host = Uri.parse(cfg.serverUrl).host.orEmpty()

        fun run() {
            try {
                setLogLevel(PRG_INFO)
                setReportedOS("android")
                if (parseURL(cfg.serverUrl) != 0) error("Bad server address ${cfg.serverUrl}")
                if (obtainCookie() != 0) error(lastError ?: "Login failed")
                if (makeCSTPConnection() != 0) error(lastError ?: "Could not open the tunnel")
                setupDTLS(60)
                val ip = setupTun()
                ready.complete(ip)
                mainloop(300, RECONNECT_INTERVAL_MIN)
                if (!stopping) {
                    _state.value = VpnState.Error(lastError ?: "Cisco AnyConnect disconnected")
                }
            } catch (t: Throwable) {
                if (!ready.isCompleted) ready.completeExceptionally(t)
                else if (!stopping) _state.value = VpnState.Error(t.message ?: "Cisco AnyConnect stopped")
            } finally {
                runCatching { tun?.close() }
                tun = null
                destroy()
            }
        }

        /** Builds the TUN from what the server pushed and hands it to openconnect. */
        private fun setupTun(): String {
            val info = getIPInfo() ?: error("No IP configuration from the server")
            val t = TunConfig().apply {
                address = info.addr
                prefix = info.netmask?.let { TunConfig.maskToPrefix(it) }?.takeIf { it > 0 } ?: 32
                info.addr6?.let { a6 -> TunConfig.parseCidr(info.netmask6 ?: a6)?.let { address6 = it.first; prefix6 = it.second } }
                if (info.MTU > 0) mtu = info.MTU
                info.splitIncludes.mapNotNull { TunConfig.parseCidr(it) }
                    .filter { !it.first.contains(':') }.forEach { routes += it }
                dns += info.DNS.ifEmpty { listOf(cfg.dns) }
                domain = info.domain
            }
            val pfd = t.establish(svc, "OpsVPN ${cfg.serverName}", cfg.excludedApps)
                ?: error("Android refused to create the VPN interface")
            if (setupTunFD(pfd.fd) != 0) { pfd.close(); error("Could not attach the VPN interface") }
            runCatching { tun?.close() }
            tun = pfd
            return info.addr ?: ""
        }

        override fun onProcessAuthForm(authForm: AuthForm): Int {
            authForm.error?.let { lastError = it }
            var asksPassword = false
            for (opt in authForm.opts) {
                if ((opt.flags and OC_FORM_OPT_IGNORE.toLong()) != 0L) continue
                when (opt.type) {
                    OC_FORM_OPT_TEXT -> opt.value = cfg.username
                    OC_FORM_OPT_PASSWORD -> { opt.value = cfg.password; asksPassword = true }
                    OC_FORM_OPT_SELECT -> if (opt.value.isNullOrEmpty() && opt.choices.isNotEmpty()) opt.value = opt.choices[0].name
                }
            }
            if (asksPassword && ++passwordTries > 1) {
                lastError = "Wrong username or password"
                return OC_FORM_RESULT_CANCELLED
            }
            return OC_FORM_RESULT_OK
        }

        override fun onProgress(level: Int, msg: String) {
            val m = msg.trim()
            Log.i(TAG, m)
            if (level == PRG_ERR && m.isNotEmpty()) lastError = m
        }

        override fun onValidatePeerCert(msg: String?): Int =
            if (verifyServerCert()) 0 else { lastError = "Untrusted server certificate"; 1 }

        override fun onProtectSocket(fd: Int) {
            svc.protect(fd)
        }

        override fun onSetupTun() {
            // Called by the mainloop when it needs a (new) TUN, e.g. after a reconnect.
            runCatching { setupTun() }.onFailure { lastError = it.message }
        }

        override fun onStatsUpdate(stats: VPNStats?) {
            stats ?: return
            val now = System.currentTimeMillis()
            val (pRx, pTx, pTs) = prev
            val dt = ((now - pTs).coerceAtLeast(1000L)) / 1000.0
            val rxRate = if (pTs == 0L) 0L else ((stats.rxBytes - pRx).coerceAtLeast(0) / dt).toLong()
            val txRate = if (pTs == 0L) 0L else ((stats.txBytes - pTx).coerceAtLeast(0) / dt).toLong()
            prev = Triple(stats.rxBytes, stats.txBytes, now)
            _stats.value = TrafficStats(stats.rxBytes, stats.txBytes, rxRate, txRate)
        }

        private fun verifyServerCert(): Boolean = runCatching {
            val cf = CertificateFactory.getInstance("X.509")
            val chain = (getPeerCertChain() ?: arrayOf(getPeerCertDER()))
                .map { cf.generateCertificate(ByteArrayInputStream(it)) as X509Certificate }
                .toTypedArray()
            val tmf = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm())
            tmf.init(null as KeyStore?)
            val tm = tmf.trustManagers.filterIsInstance<X509TrustManager>().first()
            tm.checkServerTrusted(chain, if (chain[0].publicKey.algorithm == "EC") "ECDHE_ECDSA" else "ECDHE_RSA")
            hostMatches(chain[0], host)
        }.onFailure { Log.w(TAG, "certificate rejected: ${it.message}") }.getOrDefault(false)
    }

    private fun hostMatches(cert: X509Certificate, host: String): Boolean {
        val h = host.lowercase()
        val names = cert.subjectAlternativeNames.orEmpty()
            .filter { it.size >= 2 && it[0] == 2 }
            .map { (it[1] as String).lowercase() }
        return names.any { n ->
            n == h || (n.startsWith("*.") && h.endsWith(n.substring(1)) && h.count { it == '.' } == n.count { it == '.' })
        }
    }

    companion object {
        private const val TAG = "OpenConnectEngine"
        private const val CONNECT_TIMEOUT_MS = 45_000L
    }
}

/** Native OpenVPN/OpenConnect cores are built for these ABIs (native/build-native.sh). */
object NativeCores {
    val supported: Boolean
        get() = android.os.Build.SUPPORTED_ABIS.any { it == "arm64-v8a" || it == "armeabi-v7a" }

    private val openConnectLoaded by lazy { System.loadLibrary("openconnect"); true }

    fun loadOpenConnect() {
        openConnectLoaded
    }
}
