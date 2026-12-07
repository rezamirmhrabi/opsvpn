-keepclassmembers class com.opsvpn.android.core.network.** { *; }
-dontwarn okhttp3.**
-dontwarn retrofit2.**
# Credential Manager (Sign in with Google)
-if class androidx.credentials.CredentialManager
-keep class androidx.credentials.playservices.** { *; }
-keepclassmembers class com.opsvpn.android.core.auth.** { *; }
