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
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.CloseFullscreen
import androidx.compose.material.icons.filled.ExpandLess
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.MyLocation
import androidx.compose.material.icons.filled.OpenInFull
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
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.core.content.ContextCompat
import java.util.Locale

private class CustomerMapJsBridge(
    private val onLocationPicked: (String, String) -> Unit,
    private val onReadOnlyMapTap: (() -> Unit)? = null
) {
    @JavascriptInterface
    fun onPinChanged(lat: Double, lng: Double) {
        val latFormatted = String.format(Locale.US, "%.6f", lat)
        val lngFormatted = String.format(Locale.US, "%.6f", lng)
        onLocationPicked(latFormatted, lngFormatted)
    }

    @JavascriptInterface
    fun onMapTappedInReadOnly() {
        onReadOnlyMapTap?.invoke()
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
    tapToExpand: Boolean = false,
    readOnly: Boolean = false,
    showGpsButton: Boolean = false,
    showSaveButton: Boolean = false,
    isSaving: Boolean = false,
    onSaveClick: (() -> Unit)? = null
) {
    val context = LocalContext.current
    val mainHandler = remember { android.os.Handler(android.os.Looper.getMainLooper()) }
    var webViewRef by remember { mutableStateOf<WebView?>(null) }
    var isPageLoaded by remember { mutableStateOf(false) }
    var isMapExpanded by remember { mutableStateOf(!tapToExpand) }
    var showFullScreenDialog by remember { mutableStateOf(false) }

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
                webViewRef?.evaluateJavascript("window.setCustomerPin && window.setCustomerPin($latStr, $lngStr, true);", null)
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

    LaunchedEffect(latitude, longitude, isPageLoaded, isMapExpanded) {
        if (isPageLoaded) {
            val lat = latitude.toDoubleOrNull()
            val lng = longitude.toDoubleOrNull()
            webViewRef?.evaluateJavascript("window.setReadOnlyMode && window.setReadOnlyMode($readOnly);", null)
            if (lat != null && lng != null && kotlin.math.abs(lat) > 0.0001) {
                webViewRef?.evaluateJavascript("window.setCustomerPin && window.setCustomerPin($lat, $lng, false);", null)
            }
            webViewRef?.evaluateJavascript("if (window.map) { setTimeout(function(){ window.map.invalidateSize(true); }, 120); }", null)
        }
    }

    val mapHtml = remember {
        runCatching {
            context.assets.open("customer_pin_map.html").bufferedReader().use { it.readText() }
        }.getOrElse {
            """
            <!DOCTYPE html>
            <html>
            <head>
                <meta charset="utf-8" />
                <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
                <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css" />
                <style>
                    html, body, #map { position: absolute; top: 0; left: 0; right: 0; bottom: 0; width: 100%; height: 100%; min-height: 230px; margin: 0; padding: 0; background: #1e293b; }
                    .leaflet-container { width: 100%; height: 100%; min-height: 230px; background: #1e293b; }
                    .leaflet-pane, .leaflet-tile, .leaflet-marker-icon, .leaflet-marker-shadow,
                    .leaflet-tile-container, .leaflet-pane > svg, .leaflet-pane > canvas,
                    .leaflet-zoom-box, .leaflet-image-layer, .leaflet-layer { position: absolute; left: 0; top: 0; }
                </style>
            </head>
            <body><div id="map"></div></body>
            </html>
            """.trimIndent()
        }
    }

    DisposableEffect(Unit) {
        onDispose {
            isPageLoaded = false
            webViewRef?.destroy()
            webViewRef = null
        }
    }

    Card(
        modifier = Modifier
            .fillMaxWidth()
            .animateContentSize(),
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = cardBg),
        border = BorderStroke(1.dp, borderColor),
        elevation = CardDefaults.cardElevation(defaultElevation = 2.dp)
    ) {
        Column(modifier = Modifier.padding(16.dp)) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .then(
                        if (tapToExpand) {
                            Modifier.clickable { isMapExpanded = !isMapExpanded }
                        } else Modifier
                    ),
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
                            text = when {
                                hasValidCoords -> "$latitude, $longitude"
                                readOnly -> "Titik koordinat belum diatur (ubah di menu Edit Pelanggan)"
                                else -> "Ketuk peta untuk menentukan titik koordinat"
                            },
                            fontSize = 11.sp,
                            color = if (hasValidCoords) accentIndigo else textSecondary,
                            fontFamily = if (hasValidCoords) FontFamily.Monospace else FontFamily.Default
                        )
                    }
                }

                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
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

                    if (tapToExpand) {
                        Surface(
                            shape = RoundedCornerShape(8.dp),
                            color = accentIndigo.copy(alpha = 0.14f),
                            border = BorderStroke(1.dp, accentIndigo.copy(alpha = 0.35f)),
                            modifier = Modifier.clickable { isMapExpanded = !isMapExpanded }
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 5.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(
                                    imageVector = if (isMapExpanded) Icons.Default.ExpandLess else Icons.Default.ExpandMore,
                                    contentDescription = if (isMapExpanded) "Tutup Peta" else "Buka Peta",
                                    tint = accentIndigo,
                                    modifier = Modifier.size(15.dp)
                                )
                                Spacer(modifier = Modifier.width(3.dp))
                                Text(
                                    text = if (isMapExpanded) "Tutup" else "Lihat Peta",
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = accentIndigo
                                )
                            }
                        }
                    }
                }
            }

            if (tapToExpand && !isMapExpanded) {
                Spacer(modifier = Modifier.height(10.dp))
                Surface(
                    shape = RoundedCornerShape(10.dp),
                    color = if (isDark) Color(0xFF0F172A) else Color(0xFFF8FAFC),
                    border = BorderStroke(1.dp, accentIndigo.copy(alpha = 0.3f)),
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { isMapExpanded = true }
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 12.dp, vertical = 10.dp),
                        horizontalArrangement = Arrangement.Center,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            imageVector = Icons.Default.OpenInFull,
                            contentDescription = "Ketuk untuk Membuka Peta",
                            tint = accentIndigo,
                            modifier = Modifier.size(15.dp)
                        )
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(
                            text = "Ketuk untuk Menampilkan & Memperbesar Peta Lokasi",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = accentIndigo
                        )
                    }
                }
            }

            if (!tapToExpand || isMapExpanded) {
                Spacer(modifier = Modifier.height(12.dp))

                // Interactive Leaflet Map Canvas
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(if (tapToExpand) 280.dp else 235.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .border(1.dp, borderColor, RoundedCornerShape(12.dp))
                ) {
                    AndroidView(
                        modifier = Modifier.fillMaxSize(),
                        factory = { ctx ->
                            WebView(ctx).apply {
                                layoutParams = android.view.ViewGroup.LayoutParams(
                                    android.view.ViewGroup.LayoutParams.MATCH_PARENT,
                                    android.view.ViewGroup.LayoutParams.MATCH_PARENT
                                )
                                setBackgroundColor(android.graphics.Color.parseColor("#1E293B"))
                                settings.javaScriptEnabled = true
                                settings.domStorageEnabled = true
                                settings.useWideViewPort = true
                                settings.loadWithOverviewMode = true
                                settings.cacheMode = WebSettings.LOAD_DEFAULT
                                settings.mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
                                settings.userAgentString = "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36"
                                webChromeClient = android.webkit.WebChromeClient()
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
                                    CustomerMapJsBridge(
                                        onLocationPicked = { lat, lng ->
                                            if (!readOnly) {
                                                mainHandler.post {
                                                    onCoordinatesChange(lat, lng)
                                                }
                                            }
                                        },
                                        onReadOnlyMapTap = {
                                            if (tapToExpand) {
                                                mainHandler.post {
                                                    showFullScreenDialog = true
                                                }
                                            }
                                        }
                                    ),
                                    "AndroidMapBridge"
                                )
                                webViewClient = object : WebViewClient() {
                                    override fun onPageFinished(view: WebView?, url: String?) {
                                        super.onPageFinished(view, url)
                                        isPageLoaded = true
                                        view?.evaluateJavascript("window.setReadOnlyMode && window.setReadOnlyMode($readOnly);", null)
                                        val lat = latitude.toDoubleOrNull()
                                        val lng = longitude.toDoubleOrNull()
                                        if (lat != null && lng != null && kotlin.math.abs(lat) > 0.0001) {
                                            view?.evaluateJavascript("window.setCustomerPin && window.setCustomerPin($lat, $lng, true);", null)
                                        }
                                        view?.evaluateJavascript("if (window.map) { window.map.invalidateSize(true); }", null)
                                    }
                                }
                                loadDataWithBaseURL("https://maps.google.com", mapHtml, "text/html", "UTF-8", null)
                                webViewRef = this
                            }
                        },
                        update = { view ->
                            if (isPageLoaded) {
                                view.evaluateJavascript("window.setReadOnlyMode && window.setReadOnlyMode($readOnly);", null)
                                val lat = latitude.toDoubleOrNull()
                                val lng = longitude.toDoubleOrNull()
                                if (lat != null && lng != null && kotlin.math.abs(lat) > 0.0001) {
                                    view.evaluateJavascript("window.setCustomerPin && window.setCustomerPin($lat, $lng, false);", null)
                                }
                                view.evaluateJavascript("if (window.map) { window.map.invalidateSize(true); }", null)
                            }
                        }
                    )

                    if (tapToExpand) {
                        Surface(
                            shape = RoundedCornerShape(8.dp),
                            color = Color(0xFF0F172A).copy(alpha = 0.82f),
                            border = BorderStroke(1.dp, Color.White.copy(alpha = 0.25f)),
                            modifier = Modifier
                                .align(Alignment.TopStart)
                                .padding(start = 48.dp, top = 8.dp)
                                .clickable { showFullScreenDialog = true }
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 5.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(
                                    imageVector = Icons.Default.OpenInFull,
                                    contentDescription = "Perbesar Layar Penuh",
                                    tint = Color.White,
                                    modifier = Modifier.size(12.dp)
                                )
                                Spacer(modifier = Modifier.width(4.dp))
                                Text(
                                    text = "Layar Penuh",
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = Color.White
                                )
                            }
                        }
                    }
                }
            }

            if (!readOnly) {
                Spacer(modifier = Modifier.height(10.dp))

                // Latitude & Longitude Inputs (Hanya pada form Input / Edit Pelanggan)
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
            }

            // Tombol Lokasi GPS & Simpan Titik hanya ditampilkan jika diaktifkan (Menu Edit Pelanggan)
            if (showGpsButton || (showSaveButton && onSaveClick != null)) {
                Spacer(modifier = Modifier.height(10.dp))

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    if (showGpsButton) {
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

    // Dialog Peta Layar Penuh (Saat di-tap pada halaman Detail Pelanggan)
    if (showFullScreenDialog) {
        Dialog(
            onDismissRequest = { showFullScreenDialog = false },
            properties = DialogProperties(usePlatformDefaultWidth = false)
        ) {
            Surface(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(12.dp),
                shape = RoundedCornerShape(18.dp),
                color = cardBg,
                border = BorderStroke(1.dp, borderColor)
            ) {
                Column(modifier = Modifier.fillMaxSize()) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 16.dp, vertical = 12.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "Peta Lokasi: $customerName",
                                fontSize = 15.sp,
                                fontWeight = FontWeight.Bold,
                                color = textPrimary
                            )
                            Text(
                                text = if (hasValidCoords) "Koordinat: $latitude, $longitude" else "Titik koordinat belum diatur",
                                fontSize = 12.sp,
                                color = if (hasValidCoords) accentIndigo else textSecondary,
                                fontFamily = if (hasValidCoords) FontFamily.Monospace else FontFamily.Default
                            )
                        }
                        IconButton(onClick = { showFullScreenDialog = false }) {
                            Icon(
                                imageVector = Icons.Default.CloseFullscreen,
                                contentDescription = "Tutup Layar Penuh",
                                tint = textPrimary
                            )
                        }
                    }

                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .weight(1f)
                            .padding(horizontal = 12.dp)
                            .clip(RoundedCornerShape(14.dp))
                            .border(1.dp, borderColor, RoundedCornerShape(14.dp))
                    ) {
                        AndroidView(
                            modifier = Modifier.fillMaxSize(),
                            factory = { ctx ->
                                WebView(ctx).apply {
                                    layoutParams = android.view.ViewGroup.LayoutParams(
                                        android.view.ViewGroup.LayoutParams.MATCH_PARENT,
                                        android.view.ViewGroup.LayoutParams.MATCH_PARENT
                                    )
                                    setBackgroundColor(android.graphics.Color.parseColor("#1E293B"))
                                    settings.javaScriptEnabled = true
                                    settings.domStorageEnabled = true
                                    settings.useWideViewPort = true
                                    settings.loadWithOverviewMode = true
                                    settings.cacheMode = WebSettings.LOAD_DEFAULT
                                    settings.mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
                                    settings.userAgentString = "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36"
                                    webChromeClient = android.webkit.WebChromeClient()
                                    webViewClient = object : WebViewClient() {
                                        override fun onPageFinished(view: WebView?, url: String?) {
                                            super.onPageFinished(view, url)
                                            view?.evaluateJavascript("window.setReadOnlyMode && window.setReadOnlyMode(true);", null)
                                            val lat = latitude.toDoubleOrNull()
                                            val lng = longitude.toDoubleOrNull()
                                            if (lat != null && lng != null && kotlin.math.abs(lat) > 0.0001) {
                                                view?.evaluateJavascript("window.setCustomerPin && window.setCustomerPin($lat, $lng, true);", null)
                                            }
                                            view?.evaluateJavascript("if (window.map) { window.map.invalidateSize(true); }", null)
                                        }
                                    }
                                    loadDataWithBaseURL("https://maps.google.com", mapHtml, "text/html", "UTF-8", null)
                                }
                            }
                        )
                    }

                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(12.dp),
                        horizontalArrangement = Arrangement.End
                    ) {
                        Button(
                            onClick = { showFullScreenDialog = false },
                            shape = RoundedCornerShape(10.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = accentIndigo)
                        ) {
                            Icon(Icons.Default.Close, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(modifier = Modifier.width(6.dp))
                            Text("Tutup Peta", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }
        }
    }
}
