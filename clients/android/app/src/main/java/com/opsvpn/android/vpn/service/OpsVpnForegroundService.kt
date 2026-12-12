package com.opsvpn.android.vpn.service

import com.opsvpn.android.core.i18n.tr
import com.opsvpn.android.R
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.IBinder
import android.content.pm.ServiceInfo
import android.util.Log
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import androidx.core.app.NotificationCompat
import com.opsvpn.android.MainActivity
import com.opsvpn.android.OpsVpnApplication
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

class OpsVpnForegroundService : Service() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        ensureChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_DISCONNECT) {
            scope.launch {
                runCatching { (application as OpsVpnApplication).vpnController.disconnect() }
                stopSelf()
            }
            return START_NOT_STICKY
        }

        val server = intent?.getStringExtra(EXTRA_SERVER) ?: "OpsVPN"
        val protocol = intent?.getStringExtra(EXTRA_PROTOCOL) ?: ""
        // A service started with startForegroundService() must call startForeground() even if
        // it is about to stop, or the system kills the app ("did not call startForeground").
        try {
            ServiceCompat.startForeground(
                this, NOTIFICATION_ID, buildNotification(server, protocol),
                if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE else 0
            )
        } catch (e: Exception) {
            // e.g. ForegroundServiceStartNotAllowedException: the VPN keeps working without it.
            Log.w(TAG, "startForeground failed", e)
        }
        startPending = false
        if (intent == null || stopRequested) {
            stopRequested = false
            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
            stopSelf()
        }
        // The tunnel lives in the VpnService, not here: never restart this on its own.
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        scope.cancel()
        super.onDestroy()
    }

    private fun buildNotification(server: String, protocol: String): Notification {
        val openIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        val disconnectIntent = PendingIntent.getService(
            this,
            1,
            Intent(this, OpsVpnForegroundService::class.java).apply { action = ACTION_DISCONNECT },
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("OpsVPN • $server")
            .apply { if (protocol.isNotBlank()) setContentText(tr(R.string.notif_text, protocol)) }
            .setSmallIcon(android.R.drawable.ic_lock_lock)
            .setOngoing(true)
            .setContentIntent(openIntent)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, tr(R.string.disconnect), disconnectIntent)
            .build()
    }

    private fun ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(NotificationManager::class.java)
            val channel = NotificationChannel(
                CHANNEL_ID,
                tr(R.string.notif_channel),
                NotificationManager.IMPORTANCE_LOW
            )
            nm.createNotificationChannel(channel)
        }
    }

    companion object {
        private const val TAG = "OpsVpnFgService"
        @Volatile private var startPending = false
        @Volatile private var stopRequested = false
        private const val CHANNEL_ID = "opsvpn_status_channel"
        private const val NOTIFICATION_ID = 1001
        private const val EXTRA_SERVER = "extra_server"
        private const val EXTRA_PROTOCOL = "extra_protocol"
        private const val ACTION_DISCONNECT = "com.opsvpn.android.ACTION_DISCONNECT"

        fun start(context: Context, serverName: String, protocolName: String) {
            val intent = Intent(context, OpsVpnForegroundService::class.java).apply {
                putExtra(EXTRA_SERVER, serverName)
                putExtra(EXTRA_PROTOCOL, protocolName)
            }
            stopRequested = false
            startPending = true
            try {
                ContextCompat.startForegroundService(context, intent)
            } catch (e: Exception) {
                // Starting from the background can be refused; the status notification is optional.
                startPending = false
                Log.w(TAG, "could not start status service", e)
            }
        }

        fun stop(context: Context) {
            // Stopping before onStartCommand ran would crash the app, so let the service stop
            // itself right after it has called startForeground().
            if (startPending) {
                stopRequested = true
                return
            }
            runCatching { context.stopService(Intent(context, OpsVpnForegroundService::class.java)) }
        }
    }
}
