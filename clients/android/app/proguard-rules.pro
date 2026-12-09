-keepclassmembers class com.opsvpn.android.core.network.** { *; }
-dontwarn okhttp3.**
-dontwarn retrofit2.**
# Credential Manager (Sign in with Google)
-if class androidx.credentials.CredentialManager
-keep class androidx.credentials.playservices.** { *; }
-keepclassmembers class com.opsvpn.android.core.auth.** { *; }

# OpenConnect JNI calls back into these classes by name.
-keep class org.infradead.libopenconnect.** { *; }
-keep class * extends org.infradead.libopenconnect.LibOpenConnect { *; }
