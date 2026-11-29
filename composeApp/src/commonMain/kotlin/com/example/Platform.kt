package com.example

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import io.ktor.client.HttpClient

/**
 * Multiplatform expect/actual bridge for Push Notifications (FCM on Android, APNs/UNUserNotificationCenter on iOS).
 * Preserves per-tenant database topic isolation (`tenant_<db_name>`).
 */
expect object PlatformPushNotification {
    fun subscribeToTenantTopic(dbName: String)
    fun unsubscribeFromTenantTopic(dbName: String)
    fun showLocalNotification(title: String, body: String, data: Map<String, String> = emptyMap())
    fun requestNotificationPermission()
}

/**
 * Multiplatform key-value preferences storage backed by SharedPreferences on Android
 * and NSUserDefaults / Multiplatform Settings on iOS.
 */
expect class PlatformKeyValueStorage(name: String = "app_settings") {
    fun getString(key: String, defaultValue: String? = null): String?
    fun putString(key: String, value: String?)
    fun getBoolean(key: String, defaultValue: Boolean = false): Boolean
    fun putBoolean(key: String, value: Boolean)
    fun getInt(key: String, defaultValue: Int = 0): Int
    fun putInt(key: String, value: Int)
    fun remove(key: String)
    fun clear()
}

/**
 * Creates a platform-native Ktor HttpClient (OkHttp engine on Android, Darwin NSURLSession engine on iOS).
 */
expect fun createPlatformHttpClient(): HttpClient

/**
 * Multiplatform bridge for device utilities (GPS location, WhatsApp launch, Invoice Share/Print, App Version).
 */
expect object PlatformDeviceBridge {
    fun getPlatformName(): String
    fun getAppVersionName(): String
    fun openExternalUrl(url: String)
    fun openWhatsApp(phone: String, message: String)
    fun shareOrPrintInvoice(title: String, invoiceText: String)
    fun requestCurrentGpsCoordinates(onResult: (Double?, Double?) -> Unit)
}

/**
 * Multiplatform interactive Leaflet Customer Pin Map view (Android WebView on Android, WKWebView on iOS).
 */
@Composable
expect fun PlatformCustomerPinMapView(
    latitude: Double,
    longitude: Double,
    hasValidCoords: Boolean,
    readOnly: Boolean,
    customerName: String,
    onPinMoved: (Double, Double) -> Unit,
    onTapInReadOnly: () -> Unit,
    modifier: Modifier = Modifier
)
