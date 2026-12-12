package com.opsvpn.android.core.security

import android.content.Context
import android.content.SharedPreferences
import android.util.Log
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.wireguard.crypto.Key
import com.wireguard.crypto.KeyPair
import java.security.KeyStore
import java.util.UUID

class SecureStorage(context: Context) {

    private val prefs: SharedPreferences = openPrefs(context.applicationContext)

    var accessToken: String?
        get() = prefs.getString(KEY_ACCESS_TOKEN, null)
        set(value) = prefs.edit().putString(KEY_ACCESS_TOKEN, value).apply()

    var refreshToken: String?
        get() = prefs.getString(KEY_REFRESH_TOKEN, null)
        set(value) = prefs.edit().putString(KEY_REFRESH_TOKEN, value).apply()

    var sessionExpiresAt: String?
        get() = prefs.getString(KEY_SESSION_EXPIRES_AT, null)
        set(value) = prefs.edit().putString(KEY_SESSION_EXPIRES_AT, value).apply()

    var username: String?
        get() = prefs.getString(KEY_USERNAME, null)
        set(value) = prefs.edit().putString(KEY_USERNAME, value).apply()

    var vpnPassword: String?
        get() = prefs.getString(KEY_VPN_PASSWORD, null)
        set(value) = prefs.edit().putString(KEY_VPN_PASSWORD, value).apply()

    var selectedProtocol: String
        get() = prefs.getString(KEY_PROTOCOL, "wireguard") ?: "wireguard"
        set(value) = prefs.edit().putString(KEY_PROTOCOL, value).apply()

    var selectedServerId: String?
        get() = prefs.getString(KEY_SERVER_ID, null)
        set(value) = prefs.edit().putString(KEY_SERVER_ID, value).apply()

    var killSwitchEnabled: Boolean
        get() = prefs.getBoolean(KEY_KILL_SWITCH, true)
        set(value) = prefs.edit().putBoolean(KEY_KILL_SWITCH, value).apply()

    var excludedApps: Set<String>
        get() = prefs.getStringSet(KEY_EXCLUDED_APPS, emptySet()) ?: emptySet()
        set(value) = prefs.edit().putStringSet(KEY_EXCLUDED_APPS, value).apply()

    /** "system", "light" or "dark" */
    var themeMode: String
        get() = prefs.getString(KEY_THEME, "light") ?: "light"
        set(value) = prefs.edit().putString(KEY_THEME, value).apply()

    var favoriteServers: Set<String>
        get() = prefs.getStringSet(KEY_FAVORITES, emptySet()) ?: emptySet()
        set(value) = prefs.edit().putStringSet(KEY_FAVORITES, value).apply()

    var autoConnect: Boolean
        get() = prefs.getBoolean(KEY_AUTO_CONNECT, false)
        set(value) = prefs.edit().putBoolean(KEY_AUTO_CONNECT, value).apply()

    var connectionAlert: Boolean
        get() = prefs.getBoolean(KEY_CONN_ALERT, true)
        set(value) = prefs.edit().putBoolean(KEY_CONN_ALERT, value).apply()

    /** How the user signed in: password, google or apple. */
    var authProvider: String?
        get() = prefs.getString(KEY_PROVIDER, null)
        set(value) = prefs.edit().putString(KEY_PROVIDER, value).apply()

    fun resetVpnSettings() {
        prefs.edit()
            .remove(KEY_PROTOCOL)
            .remove(KEY_KILL_SWITCH)
            .remove(KEY_EXCLUDED_APPS)
            .remove(KEY_AUTO_CONNECT)
            .remove(KEY_CONN_ALERT)
            .apply()
    }

    /** Set when the server reported that this device was removed from the account. */
    @Volatile var deviceRemoved = false

    /** A removed device id stays blocked on the server, so the next sign-in uses a new one. */
    fun resetDeviceId() {
        prefs.edit().remove(KEY_DEVICE_ID).apply()
    }

    fun getOrCreateDeviceId(): String {
        val existing = prefs.getString(KEY_DEVICE_ID, null)
        if (!existing.isNullOrBlank()) return existing
        val created = UUID.randomUUID().toString()
        prefs.edit().putString(KEY_DEVICE_ID, created).apply()
        return created
    }

    /**
     * Generates and persists a Curve25519 WireGuard KeyPair locally.
     * The private key NEVER leaves the device.
     */
    fun getOrCreateWireGuardKeyPair(): KeyPair {
        val privB64 = prefs.getString(KEY_WG_PRIVATE, null)
        if (!privB64.isNullOrBlank()) {
            // A damaged key would otherwise make every WireGuard connect throw: make a new one.
            runCatching { return KeyPair(Key.fromBase64(privB64)) }
        }
        val pair = KeyPair()
        prefs.edit().putString(KEY_WG_PRIVATE, pair.privateKey.toBase64()).apply()
        return pair
    }

    fun clearAuth() {
        prefs.edit()
            .remove(KEY_ACCESS_TOKEN)
            .remove(KEY_REFRESH_TOKEN)
            .remove(KEY_SESSION_EXPIRES_AT)
            .remove(KEY_USERNAME)
            .remove(KEY_VPN_PASSWORD)
            .remove(KEY_PROVIDER)
            .apply()
    }

    companion object {
        private const val TAG = "SecureStorage"
        private const val FILE = "opsvpn_secure_prefs"
        private const val MASTER_KEY_ALIAS = MasterKey.DEFAULT_MASTER_KEY_ALIAS

        /**
         * Opening the encrypted store can fail after the Keystore key is lost or no longer
         * matches the file (OEM Keystore bugs, device-to-device transfer, restore). Without
         * this the app would crash on every launch. Recover by starting a fresh store (the user
         * signs in again); as a last resort keep the app usable with private, unencrypted prefs.
         */
        private fun openPrefs(context: Context): SharedPreferences {
            runCatching { return createEncrypted(context) }
                .onFailure { Log.w(TAG, "encrypted prefs unreadable, resetting", it) }
            runCatching {
                context.deleteSharedPreferences(FILE)
                KeyStore.getInstance("AndroidKeyStore").apply { load(null) }.deleteEntry(MASTER_KEY_ALIAS)
            }
            runCatching { return createEncrypted(context) }
                .onFailure { Log.e(TAG, "encrypted prefs unavailable, using private prefs", it) }
            return context.getSharedPreferences(FILE + "_fallback", Context.MODE_PRIVATE)
        }

        private fun createEncrypted(context: Context): SharedPreferences {
            val masterKey = MasterKey.Builder(context, MASTER_KEY_ALIAS)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build()
            val prefs = EncryptedSharedPreferences.create(
                context,
                FILE,
                masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
            )
            // Reading forces decryption, so a key/file mismatch shows up here and not later.
            prefs.all
            return prefs
        }

        private const val KEY_ACCESS_TOKEN = "access_token"
        private const val KEY_REFRESH_TOKEN = "refresh_token"
        private const val KEY_SESSION_EXPIRES_AT = "session_expires_at"
        private const val KEY_USERNAME = "username"
        private const val KEY_VPN_PASSWORD = "vpn_password"
        private const val KEY_DEVICE_ID = "device_id"
        private const val KEY_WG_PRIVATE = "wg_private_key"
        private const val KEY_PROTOCOL = "selected_protocol"
        private const val KEY_SERVER_ID = "selected_server_id"
        private const val KEY_KILL_SWITCH = "kill_switch"
        private const val KEY_EXCLUDED_APPS = "excluded_apps"
        private const val KEY_THEME = "theme_mode"
        private const val KEY_FAVORITES = "favorite_servers"
        private const val KEY_AUTO_CONNECT = "auto_connect"
        private const val KEY_CONN_ALERT = "connection_alert"
        private const val KEY_PROVIDER = "auth_provider"
    }
}
