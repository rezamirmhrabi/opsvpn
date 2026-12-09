package com.opsvpn.android.core.network

import com.jakewharton.retrofit2.converter.kotlinx.serialization.asConverterFactory
import com.opsvpn.android.BuildConfig
import com.opsvpn.android.core.security.SecureStorage
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import retrofit2.Retrofit
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query
import java.util.concurrent.TimeUnit

interface OpsApiService {

    @POST("auth/login")
    suspend fun login(@Body request: LoginRequest): LoginResponse

    @POST("auth/refresh")
    suspend fun refresh(@Body request: RefreshRequest): LoginResponse

    @GET("auth/me")
    suspend fun me(): MeResponse

    @GET("servers")
    suspend fun getServers(): List<ServerNode>

    @POST("devices/wireguard/register")
    suspend fun registerWireGuard(
        @Body request: WireGuardRegisterRequest
    ): WireGuardPeerConfig

    @GET("devices")
    suspend fun devices(): DevicesResponse

    @DELETE("devices/{deviceId}")
    suspend fun removeDevice(@Path("deviceId") deviceId: String)

    @DELETE("devices/wireguard/{serverId}/{deviceId}")
    suspend fun revokeWireGuard(
        @Path("serverId") serverId: String,
        @Path("deviceId") deviceId: String
    )

    @GET("servers/{serverId}/profiles/ikev2")
    suspend fun getIkev2Profile(@Path("serverId") serverId: String): Ikev2ProfileResponse

    @GET("servers/{serverId}/profiles/openvpn")
    suspend fun getOpenVpnProfile(
        @Path("serverId") serverId: String,
        @Query("transport") transport: String
    ): OpenVpnProfileResponse

    @GET("servers/{serverId}/profiles/openconnect")
    suspend fun getOpenConnectProfile(
        @Path("serverId") serverId: String
    ): OpenConnectProfileResponse

    companion object {
        fun create(storage: SecureStorage): OpsApiService {
            val json = Json {
                ignoreUnknownKeys = true
                coerceInputValues = true
            }
            val refreshLock = Any()
            val plainClient = OkHttpClient.Builder()
                .connectTimeout(15, TimeUnit.SECONDS)
                .readTimeout(20, TimeUnit.SECONDS)
                .build()

            val client = OkHttpClient.Builder()
                .connectTimeout(15, TimeUnit.SECONDS)
                .readTimeout(20, TimeUnit.SECONDS)
                .addInterceptor { chain ->
                    val token = storage.accessToken
                    val req = if (!token.isNullOrBlank()) {
                        chain.request().newBuilder()
                            .addHeader("Authorization", "Bearer $token")
                            .build()
                    } else {
                        chain.request()
                    }
                    chain.proceed(req)
                }
                .authenticator { _, response ->
                    if (response.request.url.encodedPath.endsWith("/auth/login") ||
                        response.request.url.encodedPath.endsWith("/auth/refresh")
                    ) {
                        return@authenticator null
                    }
                    synchronized(refreshLock) {
                        val rt = storage.refreshToken ?: return@authenticator null
                        val currentToken = storage.accessToken
                        val sentAuth = response.request.header("Authorization")
                        if (!currentToken.isNullOrBlank() && sentAuth != "Bearer $currentToken") {
                            return@authenticator response.request.newBuilder()
                                .header("Authorization", "Bearer $currentToken")
                                .build()
                        }
                        val bodyJson = json.encodeToString(RefreshRequest.serializer(), RefreshRequest(rt))
                        val refreshReq = Request.Builder()
                            .url("${BuildConfig.API_BASE_URL}auth/refresh")
                            .post(bodyJson.toRequestBody("application/json".toMediaType()))
                            .build()
                        val refreshRes = runCatching { plainClient.newCall(refreshReq).execute() }.getOrNull()
                        if (refreshRes != null && refreshRes.isSuccessful) {
                            val raw = refreshRes.body?.string() ?: return@authenticator null
                            val parsed = runCatching {
                                json.decodeFromString(LoginResponse.serializer(), raw)
                            }.getOrNull() ?: return@authenticator null
                            storage.accessToken = parsed.accessToken
                            storage.refreshToken = parsed.refreshToken
                            storage.sessionExpiresAt = parsed.expiresAt
                            storage.username = parsed.user.username
                            storage.vpnPassword = parsed.user.vpnPassword
                            return@authenticator response.request.newBuilder()
                                .header("Authorization", "Bearer ${parsed.accessToken}")
                                .build()
                        } else {
                            if (refreshRes?.code == 401) {
                                val body = runCatching { refreshRes.body?.string() }.getOrNull().orEmpty()
                                if (body.contains("\"device_removed\"")) {
                                    storage.resetDeviceId()
                                    storage.deviceRemoved = true
                                }
                                storage.clearAuth()
                            }
                            return@authenticator null
                        }
                    }
                }
                .build()

            return Retrofit.Builder()
                .baseUrl(BuildConfig.API_BASE_URL)
                .client(client)
                .addConverterFactory(json.asConverterFactory("application/json".toMediaType()))
                .build()
                .create(OpsApiService::class.java)
        }
    }
}
