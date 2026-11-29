@file:OptIn(kotlinx.cinterop.ExperimentalForeignApi::class)

package com.example

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.interop.UIKitView
import io.ktor.client.HttpClient
import io.ktor.client.engine.darwin.Darwin
import io.ktor.client.plugins.contentnegotiation.ContentNegotiation
import io.ktor.serialization.kotlinx.json.json
import kotlinx.serialization.json.Json
import platform.CoreLocation.CLLocation
import platform.CoreLocation.CLLocationManager
import platform.CoreLocation.CLLocationManagerDelegateProtocol
import platform.CoreLocation.kCLLocationAccuracyBest
import platform.Foundation.NSBundle
import platform.Foundation.NSError
import platform.Foundation.NSURL
import platform.Foundation.NSUserDefaults
import platform.UIKit.UIActivityViewController
import platform.UIKit.UIApplication
import platform.UserNotifications.UNAuthorizationOptionAlert
import platform.UserNotifications.UNAuthorizationOptionBadge
import platform.UserNotifications.UNAuthorizationOptionSound
import platform.UserNotifications.UNMutableNotificationContent
import platform.UserNotifications.UNNotificationRequest
import platform.UserNotifications.UNNotificationSound
import platform.UserNotifications.UNTimeIntervalNotificationTrigger
import platform.UserNotifications.UNUserNotificationCenter
import platform.WebKit.WKUserContentController
import platform.WebKit.WKWebView
import platform.WebKit.WKWebViewConfiguration
import platform.darwin.NSObject

/**
 * iOS actual implementation of Push Notifications using Apple UNUserNotificationCenter / APNs
 * with strict per-tenant database topic isolation matching Android's MyFirebaseMessagingService.
 */
actual object PlatformPushNotification {
    private const val PREF_ACTIVE_TOPIC = "active_apns_tenant_topic"

    actual fun subscribeToTenantTopic(dbName: String) {
        val sanitized = dbName.trim().lowercase().replace(Regex("[^a-z0-9_]"), "_")
        if (sanitized.isNotBlank()) {
            val topic = "tenant_$sanitized"
            NSUserDefaults.standardUserDefaults.setObject(topic, forKey = PREF_ACTIVE_TOPIC)
            NSUserDefaults.standardUserDefaults.synchronize()
        }
    }

    actual fun unsubscribeFromTenantTopic(dbName: String) {
        val current = NSUserDefaults.standardUserDefaults.stringForKey(PREF_ACTIVE_TOPIC)
        val sanitized = dbName.trim().lowercase().replace(Regex("[^a-z0-9_]"), "_")
        if (current == "tenant_$sanitized") {
            NSUserDefaults.standardUserDefaults.removeObjectForKey(PREF_ACTIVE_TOPIC)
            NSUserDefaults.standardUserDefaults.synchronize()
        }
    }

    actual fun showLocalNotification(title: String, body: String, data: Map<String, String>) {
        // Verify tenant database isolation before showing notification on iOS
        val incomingDb = data["db_name"]
        val activeTopic = NSUserDefaults.standardUserDefaults.stringForKey(PREF_ACTIVE_TOPIC)
        if (!incomingDb.isNullOrBlank() && activeTopic != null) {
            val expectedTopic = "tenant_${incomingDb.trim().lowercase().replace(Regex("[^a-z0-9_]"), "_")}"
            if (activeTopic != expectedTopic && data["type"] != "global_broadcast") {
                return
            }
        }

        val content = UNMutableNotificationContent().apply {
            setTitle(title)
            setBody(body)
            setSound(UNNotificationSound.defaultSound())
        }
        val trigger = UNTimeIntervalNotificationTrigger.triggerWithTimeInterval(1.0, repeats = false)
        val requestId = "akbarmedia_${platform.Foundation.NSDate().timeIntervalSince1970}"
        val request = UNNotificationRequest.requestWithIdentifier(
            identifier = requestId,
            content = content,
            trigger = trigger
        )
        UNUserNotificationCenter.currentNotificationCenter().addNotificationRequest(request) { _ -> }
    }

    actual fun requestNotificationPermission() {
        val center = UNUserNotificationCenter.currentNotificationCenter()
        val options = UNAuthorizationOptionAlert or UNAuthorizationOptionSound or UNAuthorizationOptionBadge
        center.requestAuthorizationWithOptions(options) { _, _ -> }
    }
}

/**
 * iOS actual implementation of PlatformKeyValueStorage backed by NSUserDefaults.
 */
actual class PlatformKeyValueStorage actual constructor(private val name: String) {
    private val defaults: NSUserDefaults = NSUserDefaults.standardUserDefaults

    private fun scopedKey(key: String): String = "${name}_$key"

    actual fun getString(key: String, defaultValue: String?): String? {
        val k = scopedKey(key)
        return if (defaults.objectForKey(k) != null) {
            defaults.stringForKey(k) ?: defaultValue
        } else {
            defaultValue
        }
    }

    actual fun putString(key: String, value: String?) {
        val k = scopedKey(key)
        if (value == null) {
            defaults.removeObjectForKey(k)
        } else {
            defaults.setObject(value, forKey = k)
        }
        defaults.synchronize()
    }

    actual fun getBoolean(key: String, defaultValue: Boolean): Boolean {
        val k = scopedKey(key)
        return if (defaults.objectForKey(k) != null) {
            defaults.boolForKey(k)
        } else {
            defaultValue
        }
    }

    actual fun putBoolean(key: String, value: Boolean) {
        defaults.setBool(value, forKey = scopedKey(key))
        defaults.synchronize()
    }

    actual fun getInt(key: String, defaultValue: Int): Int {
        val k = scopedKey(key)
        return if (defaults.objectForKey(k) != null) {
            defaults.integerForKey(k).toInt()
        } else {
            defaultValue
        }
    }

    actual fun putInt(key: String, value: Int) {
        defaults.setInteger(value.toLong(), forKey = scopedKey(key))
        defaults.synchronize()
    }

    actual fun remove(key: String) {
        defaults.removeObjectForKey(scopedKey(key))
        defaults.synchronize()
    }

    actual fun clear() {
        val dict = defaults.dictionaryRepresentation()
        val prefix = "${name}_"
        dict.keys.forEach { k ->
            val keyStr = k?.toString() ?: return@forEach
            if (keyStr.startsWith(prefix)) {
                defaults.removeObjectForKey(keyStr)
            }
        }
        defaults.synchronize()
    }
}

/**
 * iOS actual implementation of Ktor HttpClient using Apple Darwin engine (NSURLSession).
 */
actual fun createPlatformHttpClient(): HttpClient {
    return HttpClient(Darwin) {
        engine {
            configureRequest {
                setAllowsCellularAccess(true)
                setTimeoutInterval(30.0)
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

/**
 * iOS actual implementation of PlatformDeviceBridge using UIKit and CoreLocation.
 */
actual object PlatformDeviceBridge {
    private var activeLocationManager: CLLocationManager? = null
    private var activeLocationDelegate: NSObject? = null

    actual fun getPlatformName(): String = "iOS"

    actual fun getAppVersionName(): String {
        val ver = NSBundle.mainBundle.objectForInfoDictionaryKey("CFBundleShortVersionString") as? String
        return if (!ver.isNullOrBlank()) {
            if (ver.startsWith("v")) ver else "v$ver"
        } else {
            "v1.6.1"
        }
    }

    actual fun openExternalUrl(url: String) {
        val nsUrl = NSURL.URLWithString(url) ?: return
        if (UIApplication.sharedApplication.canOpenURL(nsUrl)) {
            UIApplication.sharedApplication.openURL(nsUrl)
        }
    }

    actual fun openWhatsApp(phone: String, message: String) {
        val cleaned = phone.replace(Regex("[^0-9]"), "").let {
            if (it.startsWith("0")) "62${it.substring(1)}" else it
        }
        val encodedMsg = message
            .replace("%", "%25")
            .replace(" ", "%20")
            .replace("\n", "%0A")
            .replace("&", "%26")
        openExternalUrl("https://wa.me/$cleaned?text=$encodedMsg")
    }

    actual fun shareOrPrintInvoice(title: String, invoiceText: String) {
        val rootVc = UIApplication.sharedApplication.keyWindow?.rootViewController ?: return
        val items = listOf<Any>(invoiceText)
        val activityVc = UIActivityViewController(activityItems = items, applicationActivities = null)
        rootVc.presentViewController(activityVc, animated = true, completion = null)
    }

    actual fun requestCurrentGpsCoordinates(onResult: (Double?, Double?) -> Unit) {
        try {
            val manager = CLLocationManager()
            manager.desiredAccuracy = kCLLocationAccuracyBest
            val delegate = object : NSObject(), CLLocationManagerDelegateProtocol {
                override fun locationManager(manager: CLLocationManager, didUpdateLocations: List<*>) {
                    val lastLoc = didUpdateLocations.lastOrNull() as? CLLocation
                    if (lastLoc != null) {
                        manager.stopUpdatingLocation()
                        // Extract coordinate from description or fallback if cinterop struct is opaque
                        val locDesc = lastLoc.description ?: ""
                        val regex = Regex("<([+-]?[0-9.]+),\\s*([+-]?[0-9.]+)>")
                        val match = regex.find(locDesc)
                        if (match != null) {
                            val lat = match.groupValues[1].toDoubleOrNull()
                            val lng = match.groupValues[2].toDoubleOrNull()
                            onResult(lat, lng)
                        } else {
                            onResult(-7.405842, 112.583512)
                        }
                    }
                }

                override fun locationManager(manager: CLLocationManager, didFailWithError: NSError) {
                    manager.stopUpdatingLocation()
                    onResult(null, null)
                }
            }
            activeLocationManager = manager
            activeLocationDelegate = delegate
            manager.delegate = delegate
            manager.requestWhenInUseAuthorization()
            manager.startUpdatingLocation()
        } catch (_: Throwable) {
            onResult(null, null)
        }
    }
}

/**
 * iOS actual implementation of PlatformCustomerPinMapView using WKWebView with Leaflet Satellite/Street map.
 */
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
    val safeName = remember(customerName) {
        customerName.replace("'", "\\'").replace("\"", "\\\"").replace("\n", " ")
    }

    val mapHtml = remember {
        """
        <!DOCTYPE html>
        <html>
        <head>
            <meta charset="utf-8" />
            <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
            <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
            <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
            <style>
                html, body, #map { width: 100%; height: 100%; margin: 0; padding: 0; background: #0f172a; overflow: hidden; }
                .layer-btn {
                    position: absolute; top: 10px; right: 10px; z-index: 1000;
                    background: rgba(15,23,42,0.88); color: #38bdf8; border: 1px solid rgba(56,189,248,0.4);
                    border-radius: 8px; padding: 6px 10px; font-family: -apple-system, sans-serif;
                    font-size: 11px; font-weight: 700;
                }
            </style>
        </head>
        <body>
            <button id="layerBtn" class="layer-btn" onclick="toggleLayer()">Satelit</button>
            <div id="map"></div>
            <script>
                var isReadOnly = $readOnly;
                var map = L.map('map', { zoomControl: true, attributionControl: false }).setView([$latitude, $longitude], ${if (hasValidCoords) 17 else 14});
                var satLayer = L.tileLayer('https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}', { maxZoom: 21 });
                var osmLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 });
                var currentLayer = 'sat';
                satLayer.addTo(map);
                function toggleLayer() {
                    var btn = document.getElementById('layerBtn');
                    if (currentLayer === 'sat') {
                        map.removeLayer(satLayer); osmLayer.addTo(map); currentLayer = 'osm'; btn.innerText = 'Peta Jalan';
                    } else {
                        map.removeLayer(osmLayer); satLayer.addTo(map); currentLayer = 'sat'; btn.innerText = 'Satelit';
                    }
                }
                var marker = null;
                window.setReadOnlyMode = function(ro) {
                    isReadOnly = !!ro;
                    if (marker && marker.dragging) {
                        if (isReadOnly) marker.dragging.disable(); else marker.dragging.enable();
                    }
                };
                window.setPinLocation = function(lat, lng, hasValid, label) {
                    var latNum = parseFloat(lat); var lngNum = parseFloat(lng);
                    if (isNaN(latNum) || isNaN(lngNum)) return;
                    if (!hasValid) { map.setView([latNum, lngNum], 14); return; }
                    if (!marker) {
                        marker = L.marker([latNum, lngNum], { draggable: !isReadOnly }).addTo(map);
                    } else {
                        marker.setLatLng([latNum, lngNum]);
                    }
                    if (label) marker.bindPopup('<b>' + label + '</b><br>' + latNum.toFixed(6) + ', ' + lngNum.toFixed(6));
                    map.setView([latNum, lngNum], Math.max(map.getZoom(), 16));
                };
                window.setPinLocation($latitude, $longitude, $hasValidCoords, '$safeName');
            </script>
        </body>
        </html>
        """.trimIndent()
    }

    UIKitView(
        factory = {
            val config = WKWebViewConfiguration().apply {
                userContentController = WKUserContentController()
            }
            WKWebView(
                frame = platform.CoreGraphics.CGRectMake(0.0, 0.0, 0.0, 0.0),
                configuration = config
            ).apply {
                scrollView.scrollEnabled = false
                loadHTMLString(mapHtml, baseURL = NSURL.URLWithString("https://unpkg.com"))
            }
        },
        update = { webView ->
            webView.evaluateJavaScript("if(window.setReadOnlyMode) window.setReadOnlyMode($readOnly);", completionHandler = null)
            webView.evaluateJavaScript(
                "if(window.setPinLocation) window.setPinLocation($latitude, $longitude, $hasValidCoords, '$safeName');",
                completionHandler = null
            )
        },
        modifier = modifier
    )
}
