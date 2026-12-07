package com.opsvpn.android

import android.app.Application
import com.opsvpn.android.core.network.OpsApiService
import com.opsvpn.android.core.network.PanelApi
import com.opsvpn.android.core.network.ServerNode
import com.opsvpn.android.core.security.SecureStorage
import com.opsvpn.android.vpn.engine.VpnController

class OpsVpnApplication : Application() {
    lateinit var storage: SecureStorage
        private set

    lateinit var api: OpsApiService
        private set

    lateinit var vpnController: VpnController
        private set

    val panel: PanelApi by lazy { PanelApi.create() }

    @Volatile
    var cachedServers: List<ServerNode> = emptyList()

    override fun onCreate() {
        super.onCreate()
        storage = SecureStorage(this)
        api = OpsApiService.create(storage)
        vpnController = VpnController(this, storage, api)
    }
}
