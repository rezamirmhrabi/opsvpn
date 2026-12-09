package com.opsvpn.android.vpn.engine

import com.opsvpn.android.core.i18n.tr
import com.opsvpn.android.R
import android.content.Context
import android.net.LocalSocket
import android.net.LocalSocketAddress
import android.os.ParcelFileDescriptor
import android.system.Os
import android.util.Log
import com.opsvpn.android.vpn.service.OpsPacketVpnService
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import java.io.File
import java.io.FileDescriptor
import kotlin.concurrent.thread

/**
 * OpenVPN (UDP 1194 / TCP 8443) using the bundled OpenVPN 2.6 core
 * (jniLibs/<abi>/libovpnexec.so, built by native/build-native.sh with
 * TARGET_ANDROID).
 *
 * The core runs as a child process. It never touches the network config itself:
 * over its management socket it asks us to protect its sockets (PROTECTFD), tells
 * us the addresses/routes/DNS it got pushed, and then asks for a TUN fd
 * (OPENTUN), which we create with VpnService and pass back as an ancillary fd.
 */
class OpenVpnEngine(
    private val context: Context,
    override val protocol: VpnProtocol
) : VpnEngine {

    private val _state = MutableStateFlow<VpnState>(VpnState.Disconnected)
    override val state: StateFlow<VpnState> = _state

    private val _stats = MutableStateFlow(TrafficStats())
    override val stats: StateFlow<TrafficStats> = _stats

    @Volatile private var process: Process? = null
    @Volatile private var socket: LocalSocket? = null
    @Volatile private var tun: ParcelFileDescriptor? = null
    @Volatile private var stopping = false
    @Volatile private var lastLog: String = ""
    private var serverName = ""
    private var prevBytes = Pair(0L, 0L)
    private var prevTs = 0L

    override suspend fun connect(config: EngineConfig) {
        val cfg = config as? EngineConfig.OpenVpn
            ?: error("OpenVpnEngine requires EngineConfig.OpenVpn")
        serverName = cfg.serverName
        stopping = false
        lastLog = ""
        _state.value = VpnState.Connecting(cfg.serverName, protocol)

        val ready = CompletableDeferred<String>()
        try {
            withContext(Dispatchers.IO) {
                val svc = OpsPacketVpnService.awaitInstance(context)
                OpsPacketVpnService.onRevoked = { thread { stopInternal() }; _state.value = VpnState.Disconnected }

                val exe = File(context.applicationInfo.nativeLibraryDir, "libovpnexec.so")
                if (!exe.exists()) error(context.tr(R.string.err_protocol_unavailable, "OpenVPN"))

                val dir = File(context.filesDir, "openvpn").apply { mkdirs() }
                val sock = File(context.cacheDir, "ovpn.sock").apply { delete() }
                val pidFile = File(dir, "openvpn.pid")
                killStale(pidFile)
                val conf = File(dir, "client.conf")
                conf.writeText(buildConfig(cfg.ovpnProfile, sock.absolutePath, pidFile.absolutePath))

                val p = ProcessBuilder(exe.absolutePath, "--config", conf.absolutePath)
                    .directory(dir)
                    .redirectErrorStream(true)
                    .start()
                process = p
                thread(name = "ovpn-log", isDaemon = true) {
                    runCatching {
                        p.inputStream.bufferedReader().forEachLine { line ->
                            Log.i(TAG, line)
                            if (line.isNotBlank()) lastLog = line.substringAfter(' ').trim()
                        }
                    }
                }

                val s = openManagement(sock, p)
                socket = s
                thread(name = "ovpn-mgmt", isDaemon = true) { manage(s, svc, cfg, ready) }
                val ip = withTimeout(CONNECT_TIMEOUT_MS) { ready.await() }
                _state.value = VpnState.Connected(cfg.serverName, protocol, ip)
            }
        } catch (t: Throwable) {
            withContext(kotlinx.coroutines.NonCancellable + Dispatchers.IO) { stopInternal() }
            if (t is kotlinx.coroutines.CancellationException && t !is kotlinx.coroutines.TimeoutCancellationException) {
                _state.value = VpnState.Disconnected
                throw t
            }
            val msg = when {
                t is kotlinx.coroutines.TimeoutCancellationException ->
                    context.tr(R.string.err_timeout, "OpenVPN") + (lastLog.takeIf { it.isNotBlank() }?.let { " ($it)" } ?: "")
                else -> t.message ?: context.tr(R.string.err_connect_failed, "OpenVPN")
            }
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
        // Byte counts arrive as >BYTECOUNT pushes (bytecount 1).
    }

    // ------------------------------------------------------------------ internals

    private fun buildConfig(profile: String, sockPath: String, pidPath: String): String {
        val kept = profile.lineSequence().filterNot { raw ->
            val l = raw.trim()
            l.startsWith("management") || l.startsWith("persist-tun") || l.startsWith("writepid") ||
                l.startsWith("up ") || l.startsWith("down ") || l.startsWith("script-security")
        }.joinToString("\n")
        return buildString {
            appendLine(kept)
            appendLine("# --- added by the OpsVPN app ---")
            appendLine("management $sockPath unix")
            appendLine("management-query-passwords")
            appendLine("management-hold")
            // If the app dies, the core restarts into hold (closing the tunnel)
            // instead of keeping a VPN nobody controls.
            appendLine("management-signal")
            appendLine("writepid $pidPath")
            appendLine("pull-filter ignore \"block-outside-dns\"")
            appendLine("pull-filter ignore \"register-dns\"")
            appendLine("connect-retry-max 3")
            appendLine("verb 3")
        }
    }

    private fun killStale(pidFile: File) {
        val pid = runCatching { pidFile.readText().trim().toInt() }.getOrNull() ?: return
        runCatching { android.os.Process.killProcess(pid) }
        pidFile.delete()
    }

    private suspend fun openManagement(sock: File, p: Process): LocalSocket {
        repeat(100) {
            if (!p.isAlive) error("OpenVPN core exited: ${lastLog.ifBlank { "exit ${p.exitValue()}" }}")
            if (sock.exists()) {
                val s = LocalSocket()
                val ok = runCatching { s.connect(LocalSocketAddress(sock.absolutePath, LocalSocketAddress.Namespace.FILESYSTEM)) }.isSuccess
                if (ok) return s
                runCatching { s.close() }
            }
            kotlinx.coroutines.delay(100)
        }
        error("OpenVPN core did not start")
    }

    private fun manage(
        s: LocalSocket,
        svc: OpsPacketVpnService,
        cfg: EngineConfig.OpenVpn,
        ready: CompletableDeferred<String>
    ) {
        val out = s.outputStream
        var tunCfg = TunConfig()
        val fds = ArrayDeque<FileDescriptor>()
        var authTries = 0
        var connected = false

        fun send(cmd: String, fd: FileDescriptor? = null) = synchronized(out) {
            if (fd != null) s.setFileDescriptorsForSend(arrayOf(fd))
            out.write((cmd + "\n").toByteArray())
            out.flush()
            if (fd != null) s.setFileDescriptorsForSend(null)
        }

        fun fail(msg: String) {
            if (!ready.isCompleted) ready.completeExceptionally(IllegalStateException(msg))
            else if (!stopping) _state.value = VpnState.Error(msg)
        }

        fun needOk(name: String, msg: String) {
            when (name) {
                "PROTECTFD" -> {
                    fds.removeFirstOrNull()?.let { fd ->
                        runCatching {
                            ParcelFileDescriptor.dup(fd).use { pfd -> svc.protect(pfd.fd) }
                            Os.close(fd)
                        }
                    }
                }
                "IFCONFIG" -> {
                    // "<local> <netmask|remote> <mtu> <topology>"
                    val p = msg.split(' ')
                    tunCfg.address = p.getOrNull(0)
                    tunCfg.prefix = if (p.getOrNull(3) == "subnet") TunConfig.maskToPrefix(p.getOrNull(1) ?: "") else 32
                    p.getOrNull(2)?.toIntOrNull()?.let { tunCfg.mtu = it }
                }
                "IFCONFIG6" -> TunConfig.parseCidr(msg)?.let { (a, l) -> tunCfg.address6 = a; tunCfg.prefix6 = l }
                "ROUTE" -> {
                    val p = msg.split(' ')
                    if (p.size >= 2) tunCfg.routes += p[0] to TunConfig.maskToPrefix(p[1])
                }
                "ROUTE6" -> TunConfig.parseCidr(msg)?.let { tunCfg.routes6 += it }
                "DNSSERVER", "DNS6SERVER" -> tunCfg.dns += msg.trim()
                "DNSDOMAIN" -> tunCfg.domain = msg.trim()
                "PERSIST_TUN_ACTION" -> { send("needok 'PERSIST_TUN_ACTION' OPEN_BEFORE_CLOSE"); return }
                "OPENTUN" -> {
                    val pfd = tunCfg.establish(svc, "OpsVPN ${cfg.serverName}", cfg.excludedApps)
                    if (pfd == null) {
                        send("needok 'OPENTUN' cancel")
                        fail(context.tr(R.string.err_vpn_interface))
                        return
                    }
                    send("needok 'OPENTUN' ok", pfd.fileDescriptor)
                    tun?.close()
                    tun = pfd
                    tunCfg = TunConfig()
                    return
                }
            }
            send("needok '$name' ok")
        }

        fun handle(line: String) {
            when {
                line.startsWith(">HOLD:") -> send("hold release")
                line.startsWith(">PASSWORD:Need 'Auth'") -> {
                    if (++authTries > 2) { fail(context.tr(R.string.err_wrong_credentials)); send("signal SIGTERM"); return }
                    send("username \"Auth\" ${quote(cfg.username)}")
                    send("password \"Auth\" ${quote(cfg.password)}")
                }
                line.startsWith(">PASSWORD:Verification Failed") -> {
                    fail(context.tr(R.string.err_wrong_credentials))
                    send("signal SIGTERM")
                }
                line.startsWith(">NEED-OK:Need '") -> {
                    val name = line.substringAfter("Need '").substringBefore('\'')
                    val msg = line.substringAfter("MSG:", "")
                    needOk(name, msg)
                }
                line.startsWith(">STATE:") -> {
                    val p = line.removePrefix(">STATE:").split(',')
                    when (p.getOrNull(1)) {
                        "CONNECTED" -> {
                            connected = true
                            val ip = p.getOrNull(3).orEmpty()
                            if (!ready.isCompleted) ready.complete(ip)
                            else _state.value = VpnState.Connected(serverName, protocol, ip)
                        }
                        "RECONNECTING" -> if (connected && !stopping) _state.value = VpnState.Connecting(serverName, protocol)
                        "EXITING" -> if (!stopping) fail(lastLog.ifBlank { context.tr(R.string.err_connection_closed, "OpenVPN") })
                    }
                }
                line.startsWith(">BYTECOUNT:") -> {
                    val p = line.removePrefix(">BYTECOUNT:").split(',')
                    val rx = p.getOrNull(0)?.toLongOrNull() ?: 0L
                    val tx = p.getOrNull(1)?.toLongOrNull() ?: 0L
                    val now = System.currentTimeMillis()
                    val dt = ((now - prevTs).coerceAtLeast(1000L)) / 1000.0
                    val rate = if (prevTs == 0L) Pair(0L, 0L) else
                        Pair(((rx - prevBytes.first).coerceAtLeast(0) / dt).toLong(), ((tx - prevBytes.second).coerceAtLeast(0) / dt).toLong())
                    prevBytes = rx to tx; prevTs = now
                    _stats.value = TrafficStats(rx, tx, rate.first, rate.second)
                }
                line.startsWith(">FATAL:") -> fail(line.removePrefix(">FATAL:").trim())
                line.startsWith(">LOG:") -> lastLog = line.substringAfterLast(',').trim()
            }
        }

        try {
            send("state on")
            send("bytecount 1")
            send("hold release")
            val input = s.inputStream
            val buf = ByteArray(4096)
            val pending = StringBuilder()
            while (true) {
                val n = input.read(buf)
                if (n < 0) break
                s.ancillaryFileDescriptors?.let { fds.addAll(it) }
                pending.append(String(buf, 0, n, Charsets.UTF_8))
                while (true) {
                    val i = pending.indexOf("\n")
                    if (i < 0) break
                    val line = pending.substring(0, i).trimEnd('\r')
                    pending.delete(0, i + 1)
                    runCatching { handle(line) }.onFailure { Log.w(TAG, "mgmt: ${it.message}") }
                }
            }
        } catch (t: Throwable) {
            Log.i(TAG, "management closed: ${t.message}")
        }
        if (!stopping) fail(lastLog.ifBlank { context.tr(R.string.err_connection_closed, "OpenVPN") })
    }

    private fun stopInternal() {
        stopping = true
        socket?.let { s ->
            runCatching { s.outputStream.write("signal SIGTERM\n".toByteArray()); s.outputStream.flush() }
        }
        process?.let { p ->
            runCatching { if (!p.waitFor(2, java.util.concurrent.TimeUnit.SECONDS)) p.destroy() }
        }
        runCatching { socket?.close() }
        runCatching { tun?.close() }
        socket = null; tun = null; process = null
        prevTs = 0L
    }

    private fun quote(v: String): String =
        "\"" + v.replace("\\", "\\\\").replace("\"", "\\\"") + "\""

    companion object {
        private const val TAG = "OpenVpnEngine"
        private const val CONNECT_TIMEOUT_MS = 45_000L
    }
}
