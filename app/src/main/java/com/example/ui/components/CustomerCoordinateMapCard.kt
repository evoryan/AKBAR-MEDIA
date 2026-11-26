package com.example.ui.components

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.location.LocationManager
import android.net.Uri
import android.view.MotionEvent
import android.webkit.JavascriptInterface
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.MyLocation
import androidx.compose.material.icons.filled.OpenInNew
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Save
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import java.util.Locale

private class CustomerMapJsBridge(
    private val onLocationPicked: (String, String) -> Unit
) {
    @JavascriptInterface
    fun onPinChanged(lat: Double, lng: Double) {
        val latFormatted = String.format(Locale.US, "%.6f", lat)
        val lngFormatted = String.format(Locale.US, "%.6f", lng)
        onLocationPicked(latFormatted, lngFormatted)
    }
}

@SuppressLint("SetJavaScriptEnabled", "ClickableViewAccessibility")
@Composable
fun CustomerCoordinateMapCard(
    latitude: String,
    longitude: String,
    onCoordinatesChange: (String, String) -> Unit,
    isDark: Boolean = false,
    customerName: String = "Pelanggan",
    showSaveButton: Boolean = false,
    isSaving: Boolean = false,
    onSaveClick: (() -> Unit)? = null
) {
    val context = LocalContext.current
    val mainHandler = remember { android.os.Handler(android.os.Looper.getMainLooper()) }
    var webViewRef by remember { mutableStateOf<WebView?>(null) }
    var isPageLoaded by remember { mutableStateOf(false) }

    val cardBg = if (isDark) Color(0xFF1E293B) else Color.White
    val borderColor = if (isDark) Color(0xFF334155) else Color(0xFFE2E8F0)
    val textPrimary = if (isDark) Color(0xFFF8FAFC) else Color(0xFF1E293B)
    val textSecondary = if (isDark) Color(0xFF94A3B8) else Color(0xFF64748B)
    val accentIndigo = Color(0xFF4F46E5)
    val accentCyan = Color(0xFF0284C7)

    val hasValidCoords = remember(latitude, longitude) {
        val lat = latitude.toDoubleOrNull()
        val lng = longitude.toDoubleOrNull()
        lat != null && lng != null && kotlin.math.abs(lat) > 0.0001
    }

    fun applyGpsLocation() {
        try {
            val locationManager = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
            val hasFine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            val hasCoarse = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
            if (!hasFine && !hasCoarse) return

            val providers = listOf(
                LocationManager.GPS_PROVIDER,
                LocationManager.NETWORK_PROVIDER,
                LocationManager.PASSIVE_PROVIDER
            )
            var bestLocation: android.location.Location? = null
            for (provider in providers) {
                val loc = try { locationManager.getLastKnownLocation(provider) } catch (_: Exception) { null }
                if (loc != null && (bestLocation == null || loc.accuracy < bestLocation.accuracy)) {
                    bestLocation = loc
                }
            }

            if (bestLocation != null) {
                val latStr = String.format(Locale.US, "%.6f", bestLocation.latitude)
                val lngStr = String.format(Locale.US, "%.6f", bestLocation.longitude)
                onCoordinatesChange(latStr, lngStr)
                webViewRef?.evaluateJavascript("window.setCustomerPin($latStr, $lngStr, true);", null)
                Toast.makeText(context, "Titik GPS diterapkan: $latStr, $lngStr", Toast.LENGTH_SHORT).show()
            } else {
                Toast.makeText(context, "Sinyal GPS belum terkunci. Ketuk langsung pada peta untuk memilih titik.", Toast.LENGTH_SHORT).show()
            }
        } catch (e: Exception) {
            Toast.makeText(context, "Gagal membaca GPS: ${e.message}", Toast.LENGTH_SHORT).show()
        }
    }

    val locationPermissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestMultiplePermissions()
    ) { permissions ->
        val granted = permissions[Manifest.permission.ACCESS_FINE_LOCATION] == true ||
                permissions[Manifest.permission.ACCESS_COARSE_LOCATION] == true
        if (granted) {
            applyGpsLocation()
        } else {
            Toast.makeText(context, "Izin lokasi ditolak. Anda tetap bisa memilih titik langsung di peta.", Toast.LENGTH_SHORT).show()
        }
    }

    LaunchedEffect(latitude, longitude, isPageLoaded) {
        if (isPageLoaded) {
            val lat = latitude.toDoubleOrNull()
            val lng = longitude.toDoubleOrNull()
            if (lat != null && lng != null && kotlin.math.abs(lat) > 0.0001) {
                webViewRef?.evaluateJavascript("window.setCustomerPin($lat, $lng, false);", null)
            }
        }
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
                html, body, #map { width: 100%; height: 100%; margin: 0; padding: 0; background: #0f172a; }
                .leaflet-control-attribution { display: none !important; }
                .cust-pin {
                    width: 26px; height: 26px;
                    border-radius: 50% 50% 50% 0;
                    background: #4f46e5;
                    border: 2.5px solid #ffffff;
                    transform: rotate(-45deg);
                    box-shadow: 0 3px 10px rgba(0,0,0,0.45);
                }
                .cust-pin::after {
                    content: '';
                    width: 10px; height: 10px;
                    margin: 5.5px 0 0 5.5px;
                    background: #ffffff;
                    position: absolute;
                    border-radius: 50%;
                }
            </style>
        </head>
        <body>
            <div id="map"></div>
            <script>
                var defaultLat = -7.4478;
                var defaultLng = 112.7183;
                var googleHybrid = L.tileLayer('https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}', { maxZoom: 21 });
                var googleRoad = L.tileLayer('https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}', { maxZoom: 21 });

                var map = L.map('map', {
                    center: [defaultLat, defaultLng],
                    zoom: 14,
                    layers: [googleHybrid],
                    zoomControl: true
                });
                L.control.layers({ 'Satelit Hybrid': googleHybrid, 'Peta Jalan': googleRoad }).addTo(map);

                var pinIcon = L.divIcon({
                    className: 'custom-pin-wrap',
                    html: '<div class="cust-pin"></div>',
                    iconSize: [28, 36],
                    iconAnchor: [14, 32]
                });

                var marker = null;

                function updateMarker(lat, lng, panTo, notifyAndroid) {
                    if (!marker) {
                        marker = L.marker([lat, lng], { icon: pinIcon, draggable: true }).addTo(map);
                        marker.on('dragend', function(e) {
                            var pos = e.target.getLatLng();
                            if (window.AndroidMapBridge) {
                                window.AndroidMapBridge.onPinChanged(pos.lat, pos.lng);
                            }
                        });
                    } else {
                        marker.setLatLng([lat, lng]);
                    }
                    if (panTo) {
                        map.setView([lat, lng], Math.max(map.getZoom(), 18));
                    }
                    if (notifyAndroid && window.AndroidMapBridge) {
                        window.AndroidMapBridge.onPinChanged(lat, lng);
                    }
                }

                map.on('click', function(e) {
                    updateMarker(e.latlng.lat, e.latlng.lng, false, true);
                });

                window.setCustomerPin = function(lat, lng, panTo) {
                    if (!isNaN(lat) && !isNaN(lng)) {
                        updateMarker(lat, lng, Boolean(panTo), false);
                        if (!panTo) {
                            map.setView([lat, lng], 18);
                        }
                    }
                };

                window.clearCustomerPin = function() {
                    if (marker) {
                        map.removeLayer(marker);
                        marker = null;
                    }
                };
            </script>
        </body>
        </html>
        """.trimIndent()
    }

    Card(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = cardBg),
        border = BorderStroke(1.dp, borderColor),
        elevation = CardDefaults.cardElevation(defaultElevation = 2.dp)
    ) {
        Column(modifier = Modifier.padding(16.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.weight(1f)
                ) {
                    Box(
                        modifier = Modifier
                            .size(34.dp)
                            .clip(RoundedCornerShape(10.dp))
                            .background(accentIndigo.copy(alpha = 0.14f)),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            imageVector = Icons.Default.LocationOn,
                            contentDescription = "Pin Lokasi Pelanggan",
                            tint = accentIndigo,
                            modifier = Modifier.size(18.dp)
                        )
                    }
                    Spacer(modifier = Modifier.width(10.dp))
                    Column {
                        Text(
                            text = "Titik Koordinat & Peta Pelanggan",
                            fontSize = 14.sp,
                            fontWeight = FontWeight.Bold,
                            color = textPrimary
                        )
                        Text(
                            text = if (hasValidCoords) "$latitude, $longitude" else "Ketuk peta atau ambil GPS untuk menentukan titik",
                            fontSize = 11.sp,
                            color = if (hasValidCoords) accentIndigo else textSecondary,
                            fontFamily = if (hasValidCoords) FontFamily.Monospace else FontFamily.Default
                        )
                    }
                }

                if (hasValidCoords) {
                    Surface(
                        shape = RoundedCornerShape(8.dp),
                        color = Color(0xFF10B981).copy(alpha = 0.14f),
                        border = BorderStroke(1.dp, Color(0xFF10B981).copy(alpha = 0.35f)),
                        modifier = Modifier.clickable {
                            try {
                                val uri = Uri.parse("geo:$latitude,$longitude?q=$latitude,$longitude(${Uri.encode(customerName)})")
                                val intent = Intent(Intent.ACTION_VIEW, uri)
                                context.startActivity(intent)
                            } catch (e: Exception) {
                                val browserUri = Uri.parse("https://www.google.com/maps?q=$latitude,$longitude")
                                context.startActivity(Intent(Intent.ACTION_VIEW, browserUri))
                            }
                        }
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 5.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(
                                imageVector = Icons.Default.OpenInNew,
                                contentDescription = "Buka Google Maps",
                                tint = Color(0xFF10B981),
                                modifier = Modifier.size(13.dp)
                            )
                            Spacer(modifier = Modifier.width(4.dp))
                            Text(
                                text = "Maps",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                color = Color(0xFF10B981)
                            )
                        }
                    }
                }
            }

            Spacer(modifier = Modifier.height(12.dp))

            // Interactive Leaflet Map Canvas
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(215.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .border(1.dp, borderColor, RoundedCornerShape(12.dp))
            ) {
                AndroidView(
                    modifier = Modifier.fillMaxSize(),
                    factory = { ctx ->
                        WebView(ctx).apply {
                            settings.javaScriptEnabled = true
                            settings.domStorageEnabled = true
                            settings.cacheMode = WebSettings.LOAD_DEFAULT
                            setOnTouchListener { v, event ->
                                when (event.action) {
                                    MotionEvent.ACTION_DOWN, MotionEvent.ACTION_MOVE -> {
                                        v.parent?.requestDisallowInterceptTouchEvent(true)
                                    }
                                    MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                                        v.parent?.requestDisallowInterceptTouchEvent(false)
                                    }
                                }
                                false
                            }
                            addJavascriptInterface(
                                CustomerMapJsBridge { lat, lng ->
                                    mainHandler.post {
                                        onCoordinatesChange(lat, lng)
                                    }
                                },
                                "AndroidMapBridge"
                            )
                            webViewClient = object : WebViewClient() {
                                override fun onPageFinished(view: WebView?, url: String?) {
                                    super.onPageFinished(view, url)
                                    isPageLoaded = true
                                    val lat = latitude.toDoubleOrNull()
                                    val lng = longitude.toDoubleOrNull()
                                    if (lat != null && lng != null && kotlin.math.abs(lat) > 0.0001) {
                                        view?.evaluateJavascript("window.setCustomerPin($lat, $lng, false);", null)
                                    }
                                }
                            }
                            loadDataWithBaseURL("https://mt1.google.com", mapHtml, "text/html", "UTF-8", null)
                            webViewRef = this
                        }
                    }
                )
            }

            Spacer(modifier = Modifier.height(10.dp))

            // Latitude & Longitude Inputs
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                OutlinedTextField(
                    value = latitude,
                    onValueChange = { newLat ->
                        onCoordinatesChange(newLat, longitude)
                    },
                    label = { Text("Latitude", fontSize = 11.sp) },
                    placeholder = { Text("-7.447800", fontSize = 11.sp) },
                    singleLine = true,
                    modifier = Modifier.weight(1f),
                    shape = RoundedCornerShape(10.dp),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = accentIndigo,
                        unfocusedBorderColor = borderColor,
                        focusedTextColor = textPrimary,
                        unfocusedTextColor = textPrimary
                    )
                )
                OutlinedTextField(
                    value = longitude,
                    onValueChange = { newLng ->
                        onCoordinatesChange(latitude, newLng)
                    },
                    label = { Text("Longitude", fontSize = 11.sp) },
                    placeholder = { Text("112.718300", fontSize = 11.sp) },
                    singleLine = true,
                    modifier = Modifier.weight(1f),
                    shape = RoundedCornerShape(10.dp),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = accentIndigo,
                        unfocusedBorderColor = borderColor,
                        focusedTextColor = textPrimary,
                        unfocusedTextColor = textPrimary
                    )
                )
            }

            Spacer(modifier = Modifier.height(10.dp))

            // GPS, Reset, and Optional Save Action Buttons
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                OutlinedButton(
                    onClick = {
                        val hasFine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                        val hasCoarse = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
                        if (hasFine || hasCoarse) {
                            applyGpsLocation()
                        } else {
                            locationPermissionLauncher.launch(
                                arrayOf(
                                    Manifest.permission.ACCESS_FINE_LOCATION,
                                    Manifest.permission.ACCESS_COARSE_LOCATION
                                )
                            )
                        }
                    },
                    modifier = Modifier.weight(1f),
                    shape = RoundedCornerShape(10.dp),
                    border = BorderStroke(1.dp, accentCyan.copy(alpha = 0.45f)),
                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 8.dp)
                ) {
                    Icon(
                        imageVector = Icons.Default.MyLocation,
                        contentDescription = "Lokasi GPS Saya",
                        tint = accentCyan,
                        modifier = Modifier.size(15.dp)
                    )
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(
                        text = "Lokasi GPS",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        color = accentCyan
                    )
                }

                if (hasValidCoords && !showSaveButton) {
                    OutlinedButton(
                        onClick = {
                            onCoordinatesChange("", "")
                            webViewRef?.evaluateJavascript("window.clearCustomerPin();", null)
                        },
                        shape = RoundedCornerShape(10.dp),
                        border = BorderStroke(1.dp, borderColor),
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 8.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Default.Refresh,
                            contentDescription = "Reset Titik",
                            tint = textSecondary,
                            modifier = Modifier.size(15.dp)
                        )
                        Spacer(modifier = Modifier.width(4.dp))
                        Text(
                            text = "Reset",
                            fontSize = 12.sp,
                            color = textSecondary
                        )
                    }
                }

                if (showSaveButton && onSaveClick != null) {
                    Button(
                        onClick = onSaveClick,
                        enabled = !isSaving && hasValidCoords,
                        modifier = Modifier.weight(1f),
                        shape = RoundedCornerShape(10.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = accentIndigo),
                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp)
                    ) {
                        if (isSaving) {
                            CircularProgressIndicator(
                                modifier = Modifier.size(14.dp),
                                color = Color.White,
                                strokeWidth = 2.dp
                            )
                        } else {
                            Icon(
                                imageVector = Icons.Default.Save,
                                contentDescription = "Simpan Titik",
                                tint = Color.White,
                                modifier = Modifier.size(15.dp)
                            )
                        }
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(
                            text = if (isSaving) "Menyimpan..." else "Simpan Titik",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            color = Color.White
                        )
                    }
                }
            }
        }
    }
}
