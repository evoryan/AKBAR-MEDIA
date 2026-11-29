package com.example.ui.data

import android.content.Context
import com.google.firebase.messaging.FirebaseMessaging
import com.russhwolf.settings.SharedPreferencesSettings
import com.russhwolf.settings.Settings
import io.ktor.client.HttpClient
import io.ktor.client.engine.okhttp.OkHttp
import io.ktor.client.plugins.contentnegotiation.ContentNegotiation
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.statement.bodyAsText
import io.ktor.serialization.kotlinx.json.json
import kotlinx.serialization.json.Json
import java.util.concurrent.TimeUnit

/**
 * Multiplatform Ktor Client, Multiplatform Settings, and Push Notification bridge for Android target (:app),
 * mirroring the commonMain/iosMain architecture in :composeApp.
 */
object MultiplatformBridge {
    val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        encodeDefaults = true
        coerceInputValues = true
    }

    val ktorClient: HttpClient by lazy {
        HttpClient(OkHttp) {
            engine {
                config {
                    connectTimeout(30, TimeUnit.SECONDS)
                    readTimeout(30, TimeUnit.SECONDS)
                    writeTimeout(30, TimeUnit.SECONDS)
                }
            }
            install(ContentNegotiation) {
                json(json)
            }
        }
    }

    fun createMultiplatformSettings(context: Context, name: String = "app_settings"): Settings {
        val prefs = context.applicationContext.getSharedPreferences(name, Context.MODE_PRIVATE)
        return SharedPreferencesSettings(prefs)
    }

    fun subscribeTenantPushTopic(dbName: String) {
        val topic = UserSession.getTenantTopic(dbName) ?: return
        try {
            FirebaseMessaging.getInstance().subscribeToTopic(topic)
        } catch (_: Throwable) {}
    }

    fun unsubscribeTenantPushTopic(dbName: String) {
        val topic = UserSession.getTenantTopic(dbName) ?: return
        try {
            FirebaseMessaging.getInstance().unsubscribeFromTopic(topic)
        } catch (_: Throwable) {}
    }

    suspend fun pingVpsWithKtor(): Boolean {
        return try {
            val base = SettingsManager.apiBaseUrl.trimEnd('/')
            val token = UserSession.currentUser.value?.token
            val dbName = UserSession.currentUser.value?.db_name ?: "app_db"
            val text = ktorClient.get("$base/api/ping") {
                if (!token.isNullOrBlank()) header("Authorization", "Bearer $token")
                header("X-DB-Name", dbName)
            }.bodyAsText()
            text.isNotBlank()
        } catch (_: Exception) {
            false
        }
    }
}
