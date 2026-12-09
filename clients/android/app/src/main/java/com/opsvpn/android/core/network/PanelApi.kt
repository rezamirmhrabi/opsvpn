package com.opsvpn.android.core.network

import com.opsvpn.android.core.i18n.tr
import com.opsvpn.android.R
import com.jakewharton.retrofit2.converter.kotlinx.serialization.asConverterFactory
import com.opsvpn.android.BuildConfig
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import retrofit2.HttpException
import retrofit2.Retrofit
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.POST
import java.io.IOException
import java.util.concurrent.TimeUnit

/** Public sign-up API on the OpsVPN panel (opsvpn.live/api/app/v1). */
interface PanelApi {
    @GET("config")
    suspend fun config(): AppConfig

    @POST("signup")
    suspend fun signup(@Body body: SignupRequest): AppCredentials

    @POST("auth/google")
    suspend fun google(@Body body: IdTokenRequest): AppCredentials

    @POST("auth/exchange")
    suspend fun exchange(@Body body: CodeRequest): AppCredentials

    @POST("account/delete")
    suspend fun deleteAccount(@Body body: DeleteAccountRequest): OkResponse

    companion object {
        val appleStartUrl: String get() = "${BuildConfig.PANEL_API_URL}auth/apple/start"

        fun create(): PanelApi {
            val json = Json { ignoreUnknownKeys = true; coerceInputValues = true }
            val client = OkHttpClient.Builder()
                .connectTimeout(15, TimeUnit.SECONDS)
                .readTimeout(30, TimeUnit.SECONDS)
                .build()
            return Retrofit.Builder()
                .baseUrl(BuildConfig.PANEL_API_URL)
                .client(client)
                .addConverterFactory(json.asConverterFactory("application/json".toMediaType()))
                .build()
                .create(PanelApi::class.java)
        }
    }
}

/** A readable message from a failed API call ({"message": "..."} bodies included). */
fun Throwable.readableMessage(context: android.content.Context): String = when (this) {
    is HttpException -> {
        val body = runCatching { response()?.errorBody()?.string() }.getOrNull()
        val msg = runCatching {
            Json.parseToJsonElement(body ?: "").jsonObject["message"]?.jsonPrimitive?.content
        }.getOrNull()
        msg ?: when (code()) {
            401 -> context.tr(R.string.err_wrong_credentials)
            429 -> context.tr(R.string.err_too_many)
            else -> context.tr(R.string.err_server, code())
        }
    }
    is IOException -> context.tr(R.string.err_no_connection)
    else -> message ?: context.tr(R.string.err_generic)
}
