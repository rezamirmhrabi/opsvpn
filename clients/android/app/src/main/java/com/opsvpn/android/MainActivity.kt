package com.opsvpn.android

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.LaunchedEffect
import android.graphics.Color as AColor
import com.opsvpn.android.ui.AppViewModel
import com.opsvpn.android.ui.OpsApp
import com.opsvpn.android.ui.theme.OpsVpnTheme

class MainActivity : ComponentActivity() {
    private val vm: AppViewModel by viewModels()

    override fun attachBaseContext(newBase: android.content.Context) {
        super.attachBaseContext(com.opsvpn.android.core.i18n.AppLocale.wrap(newBase))
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // After a recreation the launch intent comes back too: don't replay an old sign-in code.
        if (savedInstanceState == null) handleAuthIntent(intent)
        setContent {
            val dark = when (vm.themeMode) {
                "dark" -> true
                "light" -> false
                else -> isSystemInDarkTheme()
            }
            LaunchedEffect(dark) {
                val style = if (dark) SystemBarStyle.dark(AColor.TRANSPARENT) else SystemBarStyle.light(AColor.TRANSPARENT, AColor.TRANSPARENT)
                enableEdgeToEdge(statusBarStyle = style, navigationBarStyle = style)
            }
            OpsVpnTheme(dark = dark) { OpsApp(vm) }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleAuthIntent(intent)
    }

    override fun onResume() {
        super.onResume()
        vm.onResumeFromBrowser()
    }

    /** opsvpn://auth?code=… from the Sign in with Apple web flow. */
    private fun handleAuthIntent(intent: Intent?) {
        val data = intent?.data ?: return
        if (data.scheme == "opsvpn" && data.host == "auth") {
            vm.onAuthRedirect(data.getQueryParameter("code"), data.getQueryParameter("error"))
            intent.data = null
        }
    }
}
