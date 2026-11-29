package com.example

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.russhwolf.settings.Settings
import io.ktor.client.HttpClient
import io.ktor.client.engine.okhttp.OkHttp
import io.ktor.client.plugins.contentnegotiation.ContentNegotiation
import io.ktor.serialization.kotlinx.json.json
import kotlinx.serialization.json.Json
import java.util.concurrent.TimeUnit

actual object PlatformPushNotification {
    private val subscribedTopics = mutableSetOf<String>()

    actual fun subscribeToTenantTopic(dbName: String) {
        val sanitized = dbName.trim().lowercase().replace(Regex("[^a-z0-9_]"), "_")
        if (sanitized.isNotBlank()) {
            subscribedTopics.add("tenant_$sanitized")
        }
    }

    actual fun unsubscribeFromTenantTopic(dbName: String) {
        val sanitized = dbName.trim().lowercase().replace(Regex("[^a-z0-9_]"), "_")
        if (sanitized.isNotBlank()) {
            subscribedTopics.remove("tenant_$sanitized")
        }
    }

    actual fun showLocalNotification(title: String, body: String, data: Map<String, String>) {
        println("[FCM/AndroidNotification] $title - $body ($data)")
    }

    actual fun requestNotificationPermission() {
        // Handled by MainActivity Runtime Permission Launcher on Android 13+
    }
}

actual class PlatformKeyValueStorage actual constructor(private val name: String) {
    private val settings: Settings = try {
        Settings()
    } catch (_: Throwable) {
        InMemoryFallbackSettings()
    }

    private fun scopedKey(key: String): String = "${name}_$key"

    actual fun getString(key: String, defaultValue: String?): String? {
        val k = scopedKey(key)
        return if (settings.hasKey(k)) settings.getStringOrNull(k) ?: defaultValue else defaultValue
    }

    actual fun putString(key: String, value: String?) {
        val k = scopedKey(key)
        if (value == null) {
            settings.remove(k)
        } else {
            settings.putString(k, value)
        }
    }

    actual fun getBoolean(key: String, defaultValue: Boolean): Boolean {
        return settings.getBoolean(scopedKey(key), defaultValue)
    }

    actual fun putBoolean(key: String, value: Boolean) {
        settings.putBoolean(scopedKey(key), value)
    }

    actual fun getInt(key: String, defaultValue: Int): Int {
        return settings.getInt(scopedKey(key), defaultValue)
    }

    actual fun putInt(key: String, value: Int) {
        settings.putInt(scopedKey(key), value)
    }

    actual fun remove(key: String) {
        settings.remove(scopedKey(key))
    }

    actual fun clear() {
        settings.clear()
    }
}

private class InMemoryFallbackSettings : Settings {
    private val map = mutableMapOf<String, Any>()
    override val keys: Set<String> get() = map.keys
    override val size: Int get() = map.size
    override fun clear() = map.clear()
    override fun remove(key: String) { map.remove(key) }
    override fun hasKey(key: String): Boolean = map.containsKey(key)
    override fun putInt(key: String, value: Int) { map[key] = value }
    override fun getInt(key: String, defaultValue: Int): Int = (map[key] as? Int) ?: defaultValue
    override fun getIntOrNull(key: String): Int? = map[key] as? Int
    override fun putLong(key: String, value: Long) { map[key] = value }
    override fun getLong(key: String, defaultValue: Long): Long = (map[key] as? Long) ?: defaultValue
    override fun getLongOrNull(key: String): Long? = map[key] as? Long
    override fun putString(key: String, value: String) { map[key] = value }
    override fun getString(key: String, defaultValue: String): String = (map[key] as? String) ?: defaultValue
    override fun getStringOrNull(key: String): String? = map[key] as? String
    override fun putFloat(key: String, value: Float) { map[key] = value }
    override fun getFloat(key: String, defaultValue: Float): Float = (map[key] as? Float) ?: defaultValue
    override fun getFloatOrNull(key: String): Float? = map[key] as? Float
    override fun putDouble(key: String, value: Double) { map[key] = value }
    override fun getDouble(key: String, defaultValue: Double): Double = (map[key] as? Double) ?: defaultValue
    override fun getDoubleOrNull(key: String): Double? = map[key] as? Double
    override fun putBoolean(key: String, value: Boolean) { map[key] = value }
    override fun getBoolean(key: String, defaultValue: Boolean): Boolean = (map[key] as? Boolean) ?: defaultValue
    override fun getBooleanOrNull(key: String): Boolean? = map[key] as? Boolean
}

actual fun createPlatformHttpClient(): HttpClient {
    return HttpClient(OkHttp) {
        engine {
            config {
                connectTimeout(30, TimeUnit.SECONDS)
                readTimeout(30, TimeUnit.SECONDS)
                writeTimeout(30, TimeUnit.SECONDS)
            }
        }
        install(ContentNegotiation) {
            json(
                Json {
                    ignoreUnknownKeys = true
                    isLenient = true
                    encodeDefaults = true
                    coerceInputValues = true
                }
            )
        }
    }
}

actual object PlatformDeviceBridge {
    actual fun getPlatformName(): String = "Android"
    actual fun getAppVersionName(): String = "v1.6.1"

    actual fun openExternalUrl(url: String) {
        println("[AndroidBridge] Opening URL: $url")
    }

    actual fun openWhatsApp(phone: String, message: String) {
        val cleaned = phone.replace(Regex("[^0-9]"), "").let {
            if (it.startsWith("0")) "62${it.substring(1)}" else it
        }
        openExternalUrl("https://wa.me/$cleaned?text=$message")
    }

    actual fun shareOrPrintInvoice(title: String, invoiceText: String) {
        println("[AndroidBridge] Share/Print Invoice: $title\n$invoiceText")
    }

    actual fun requestCurrentGpsCoordinates(onResult: (Double?, Double?) -> Unit) {
        onResult(-7.405842, 112.583512)
    }
}

@Composable
actual fun PlatformCustomerPinMapView(
    latitude: Double,
    longitude: Double,
    hasValidCoords: Boolean,
    readOnly: Boolean,
    customerName: String,
    onPinMoved: (Double, Double) -> Unit,
    onTapInReadOnly: () -> Unit,
    modifier: Modifier
) {
    Box(
        modifier = modifier
            .background(Color(0xFF0F172A))
            .clickable {
                if (readOnly) {
                    onTapInReadOnly()
                } else {
                    onPinMoved(latitude, longitude)
                }
            },
        contentAlignment = Alignment.Center
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(4.dp),
            modifier = Modifier.padding(12.dp)
        ) {
            Text(
                text = customerName,
                color = Color(0xFF38BDF8),
                fontWeight = FontWeight.Bold,
                fontSize = 13.sp
            )
            Text(
                text = if (hasValidCoords) "Pin: $latitude, $longitude" else "Ketuk peta untuk menentukan titik koordinat",
                color = Color.White,
                fontSize = 11.sp
            )
        }
    }
}
