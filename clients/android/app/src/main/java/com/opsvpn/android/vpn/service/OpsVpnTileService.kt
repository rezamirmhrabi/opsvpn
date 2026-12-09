package com.opsvpn.android.vpn.service

import com.opsvpn.android.core.i18n.tr
import com.opsvpn.android.R
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import com.opsvpn.android.OpsVpnApplication
import com.opsvpn.android.vpn.engine.VpnProtocol
import com.opsvpn.android.vpn.engine.VpnState
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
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
                        tile.subtitle = state.serverName
                    }
                    is VpnState.Connecting -> {
                        tile.state = Tile.STATE_UNAVAILABLE
                        tile.subtitle = tr(R.string.tile_connecting)
                    }
                    else -> {
                        tile.state = Tile.STATE_INACTIVE
                        tile.subtitle = tr(R.string.tile_disconnected)
                    }
                }
                tile.updateTile()
            }
        }
    }

    override fun onStopListening() {
        stateJob?.cancel()
        stateJob = null
    }

    override fun onClick() {
        val app = application as OpsVpnApplication
        scope.launch {
            if (app.vpnController.state.value is VpnState.Connected) {
                app.vpnController.disconnect()
            } else {
                val server = app.cachedServers.firstOrNull {
                    it.id == app.storage.selectedServerId
                } ?: app.cachedServers.firstOrNull()
                if (server != null) {
                    val proto = VpnProtocol.entries.firstOrNull {
                        it.id == app.storage.selectedProtocol
                    } ?: VpnProtocol.WIREGUARD
                    if (app.vpnController.prepareVpnPermissionIntent(proto) == null) {
                        app.vpnController.connect(server, proto)
                    }
                }
            }
        }
    }
}
