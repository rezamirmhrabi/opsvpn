import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
    id("org.jetbrains.kotlin.plugin.serialization")
}

android {
    namespace = "com.opsvpn.android"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.opsvpn.android"
        minSdk = 26
        targetSdk = 35
        versionCode = 7
        versionName = "1.4.1"

        // VPN node API (login, servers, WireGuard, profiles)
        buildConfigField("String", "API_BASE_URL", "\"https://opsvpn.tech:9444/api/v1/\"")
        // Panel app API (sign-up, Google / Apple sign-in, delete account)
        buildConfigField("String", "PANEL_API_URL", "\"https://opsvpn.live/api/app/v1/\"")
        buildConfigField("String", "WEBSITE_URL", "\"https://opsvpn.live\"")
    }

    // A fixed signing key, so the SHA-1 registered for Google sign-in (Android
    // OAuth client) stays the same across machines and builds. Not a secret
    // store: use your own release key / Play App Signing for store builds.
    signingConfigs {
        getByName("debug") {
            storeFile = rootProject.file("keystore/opsvpn-debug.keystore")
            storePassword = "android"
            keyAlias = "androiddebugkey"
            keyPassword = "android"
        }
        // Release key for the website APK and the Play upload. Never committed: put it in
        // keystore/release.properties (storeFile, storePassword, keyAlias, keyPassword) or in
        // the OPSVPN_KEYSTORE / OPSVPN_KEYSTORE_PASSWORD / OPSVPN_KEY_ALIAS / OPSVPN_KEY_PASSWORD
        // environment variables. Without it the release build is left unsigned.
        val props = Properties().apply {
            rootProject.file("keystore/release.properties").takeIf { it.exists() }?.inputStream()?.use { load(it) }
        }
        fun secret(key: String, env: String): String? = props.getProperty(key) ?: System.getenv(env)
        val releaseStore = secret("storeFile", "OPSVPN_KEYSTORE")
        if (releaseStore != null) {
            create("release") {
                storeFile = rootProject.file(releaseStore)
                storePassword = secret("storePassword", "OPSVPN_KEYSTORE_PASSWORD")
                keyAlias = secret("keyAlias", "OPSVPN_KEY_ALIAS")
                keyPassword = secret("keyPassword", "OPSVPN_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            signingConfigs.findByName("release")?.let { signingConfig = it }
            isMinifyEnabled = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
        isCoreLibraryDesugaringEnabled = true
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    // libovpnexec.so is an executable: it must be extracted to nativeLibraryDir.
    packaging {
        jniLibs { useLegacyPackaging = true }
    }

    // The in-app language picker needs every translation on the device, so the Play
    // bundle must not split them by the system language.
    bundle {
        language { enableSplit = false }
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }
}

dependencies {
    coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.2")

    // Compose BOM
    val composeBom = platform("androidx.compose:compose-bom:2024.10.01")
    implementation(composeBom)
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-graphics")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.navigation:navigation-compose:2.8.4")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.7")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.8.7")

    // Official WireGuard Android Tunnel (Apache 2.0)
    implementation("com.wireguard.android:tunnel:1.0.20230706")

    // Networking & Serialization
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("com.squareup.retrofit2:retrofit:2.11.0")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.7.3")
    implementation("com.jakewharton.retrofit:retrofit2-kotlinx-serialization-converter:1.0.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")

    // Sign in with Google (Credential Manager) and Apple (Custom Tab web flow)
    implementation("androidx.credentials:credentials:1.3.0")
    implementation("androidx.credentials:credentials-play-services-auth:1.3.0")
    implementation("com.google.android.libraries.identity.googleid:googleid:1.1.1")
    implementation("androidx.browser:browser:1.8.0")

    // Security (Keystore + EncryptedSharedPreferences)
    implementation("androidx.security:security-crypto:1.1.0-alpha06")
}
