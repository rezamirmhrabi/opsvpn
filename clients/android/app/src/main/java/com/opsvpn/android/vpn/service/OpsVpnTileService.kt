package com.opsvpn.android.vpn.service

import com.opsvpn.android.core.i18n.tr
import com.opsvpn.android.R
import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.Intent
import android.os.Build
import android.service.quicksettings.Tile
import com.opsvpn.android.MainActivity
import android.service.quicksettings.TileService
import com.opsvpn.android.OpsVpnApplication
import com.opsvpn.android.vpn.engine.VpnProtocol
import com.opsvpn.android.vpn.engine.VpnState
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

class OpsVpnTileService : TileService() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var stateJob: Job? = null

    override fun onStartListening() {
        val app = application as OpsVpnApplication
        stateJob?.cancel()
        stateJob = scope.launch {
            app.vpnController.state.collect { state ->
                val tile = qsTile ?: return@collect
                when (state) {
                    is VpnState.Connected -> {
                        tile.state = Tile.STATE_ACTIVE
                        setSubtitle(tile, state.serverName)
                    }
                    is VpnState.Connecting -> {
                        // Stays tappable so a stuck attempt can be cancelled from the tile.
                        tile.state = Tile.STATE_ACTIVE
                        setSubtitle(tile, tr(R.string.tile_connecting))
                    }
                    else -> {
                        tile.state = Tile.STATE_INACTIVE
                        setSubtitle(tile, tr(R.string.tile_disconnected))
                    }
                }
                tile.updateTile()
            }
        }
    }

    /** Tile.setSubtitle exists only on Android 10+; calling it on 8 or 9 crashes. */
    private fun setSubtitle(tile: Tile, text: String) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) tile.subtitle = text
    }

    /** Opens the app (sign-in, server list or the VPN permission prompt need it). */
    @SuppressLint("StartActivityAndCollapseDeprecated")
    private fun openApp() {
        val intent = Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        runCatching {
            if (Build.VERSION.SDK_INT >= 34) {
                startActivityAndCollapse(
                    PendingIntent.getActivity(this, 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
                )
            } else {
                @Suppress("DEPRECATION")
                startActivityAndCollapse(intent)
            }
        }
    }

    override fun onDestroy() {
        scope.cancel()
        super.onDestroy()
    }

    override fun onStopListening() {
        stateJob?.cancel()
        stateJob = null
    }

    override fun onClick() {
        val app = application as OpsVpnApplication
        scope.launch {
            val current = app.vpnController.state.value
            if (current is VpnState.Connected || current is VpnState.Connecting) {
                app.vpnController.disconnect()
                return@launch
            }
            val server = app.cachedServers.firstOrNull {
                it.id == app.storage.selectedServerId
            } ?: app.cachedServers.firstOrNull()
            val proto = VpnProtocol.entries.firstOrNull {
                it.id == app.storage.selectedProtocol
            } ?: VpnProtocol.WIREGUARD
            if (server == null || app.vpnController.prepareVpnPermissionIntent(proto) != null) {
                openApp()
            } else {
                app.vpnController.connect(server, proto)
            }
        }
    }
}
