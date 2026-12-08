package com.opsvpn.android.core.auth

import com.opsvpn.android.core.i18n.tr
import com.opsvpn.android.R
import android.app.Activity
import android.net.Uri
import androidx.browser.customtabs.CustomTabColorSchemeParams
import androidx.browser.customtabs.CustomTabsIntent
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.NoCredentialException
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.opsvpn.android.core.network.PanelApi

class SignInCancelled : Exception("Cancelled")

object SocialSignIn {
    /**
     * Shows the Google account picker (Credential Manager) and returns an ID
     * token whose audience is the panel's Web client ID ([serverClientId]).
     */
    suspend fun googleIdToken(activity: Activity, serverClientId: String): String {
        val option = GetSignInWithGoogleOption.Builder(serverClientId).build()
        val request = GetCredentialRequest.Builder().addCredentialOption(option).build()
        val result = try {
            CredentialManager.create(activity).getCredential(activity, request)
        } catch (e: GetCredentialCancellationException) {
            throw SignInCancelled()
        } catch (e: NoCredentialException) {
            throw IllegalStateException(activity.tr(R.string.err_no_google_account))
        }
        val credential = result.credential
        if (credential is CustomCredential &&
            credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
        ) {
            return GoogleIdTokenCredential.createFrom(credential.data).idToken
        }
        throw IllegalStateException("Google sign-in returned an unexpected credential")
    }

    /**
     * Android has no native Sign in with Apple: open the panel's Apple flow in a
     * Custom Tab. It returns to the app via opsvpn://auth?code=… (see MainActivity).
     */
    fun startApple(activity: Activity, toolbarColor: Int) {
        CustomTabsIntent.Builder()
            .setDefaultColorSchemeParams(CustomTabColorSchemeParams.Builder().setToolbarColor(toolbarColor).build())
            .setShowTitle(true)
            .build()
            .launchUrl(activity, Uri.parse(PanelApi.appleStartUrl))
    }
}
