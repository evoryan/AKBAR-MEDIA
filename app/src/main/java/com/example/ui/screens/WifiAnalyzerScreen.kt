package com.example.ui.screens

import android.Manifest
import android.annotation.SuppressLint
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.net.wifi.ScanResult
import android.net.wifi.WifiManager
import android.os.Build
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import com.example.ui.data.UserSession
import com.example.ui.data.remote.ApiClient
import kotlinx.coroutines.launch

private data class ScannedWifiAp(
    val ssid: String,
    val bssid: String,
    val rssi: Int,
    val frequencyMhz: Int,
    val channel: Int,
    val band: String,
    val security: String
)

private fun frequencyToChannel(freq: Int): Pair<Int, String> {
    return when {
        freq == 2484 -> 14 to "2.4 GHz"
        freq in 2412..2472 -> ((freq - 2412) / 5 + 1) to "2.4 GHz"
        freq in 5170..5825 -> ((freq - 5000) / 5) to "5 GHz"
        freq in 5955..7115 -> ((freq - 5950) / 5) to "6 GHz"
        else -> 0 to "${freq} MHz"
    }
}

private fun rssiQualityLabel(rssi: Int): Pair<String, Color> {
    return when {
        rssi >= -55 -> "Sangat Kuat" to Color(0xFF10B981)
        rssi >= -67 -> "Baik" to Color(0xFF38BDF8)
        rssi >= -75 -> "Sedang" to Color(0xFFF59E0B)
        else -> "Lemah" to Color(0xFFEF4444)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun WifiAnalyzerScreen(onBack: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val isDark = MaterialTheme.colorScheme.background.luminance() < 0.5f
    val bgMain = if (isDark) Color(0xFF0A0A0A) else Color(0xFFF1F5F9)
    val headerBg = if (isDark) Color(0xFF10141F) else Color(0xFFFFFFFF)
    val cardBg = if (isDark) Color(0xFF131926) else Color(0xFFFFFFFF)
    val cardBorder = if (isDark) Color(0xFF263147) else Color(0xFFCBD5E1)
    val textMain = if (isDark) Color(0xFFFFFFFF) else Color(0xFF0F172A)
    val textSecondary = if (isDark) Color(0xFF94A3B8) else Color(0xFF475569)
    val accentPurple = Color(0xFFA855F7)
    val accentCyan = if (isDark) Color(0xFF00E5FF) else Color(0xFF0284C7)

    val wifiManager = remember {
        context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
    }

    var activeTab by remember { mutableIntStateOf(0) } // 0 = Pindai Wi-Fi Sekitar, 1 = Audit Wi-Fi ONT ACS
    var hasPermission by remember {
        mutableStateOf(
            ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
        )
    }
    var isScanning by remember { mutableStateOf(false) }
    var scannedAps by remember { mutableStateOf<List<ScannedWifiAp>>(emptyList()) }
    var bandFilter by remember { mutableStateOf("ALL") } // ALL, 2.4, 5
    var connectedSummary by remember { mutableStateOf("Tidak terhubung Wi-Fi") }
    var connectedRssi by remember { mutableStateOf<Int?>(null) }

    // GenieACS ONT Wi-Fi tab state
    var acsLoading by remember { mutableStateOf(false) }
    var acsDevices by remember { mutableStateOf<List<AcsDevice>>(emptyList()) }
    var acsQuery by remember { mutableStateOf("") }

    @Suppress("DEPRECATION")
    @SuppressLint("MissingPermission")
    fun readWifiData() {
        val wm = wifiManager ?: return
        if (!hasPermission) return
        try {
            val info = wm.connectionInfo
            if (info != null && info.networkId != -1 && info.rssi > -120) {
                val rawSsid = info.ssid?.removePrefix("\"")?.removeSuffix("\"").orEmpty()
                val chPair = frequencyToChannel(info.frequency)
                connectedSummary = "${rawSsid.ifBlank { "Wi-Fi Terhubung" }} • Ch ${chPair.first} (${chPair.second}) • ${info.linkSpeed} Mbps"
                connectedRssi = info.rssi
            } else {
                connectedSummary = if (wm.isWifiEnabled) "Wi-Fi Aktif (Belum terhubung ke AP)" else "Wi-Fi Perangkat Nonaktif"
                connectedRssi = null
            }

            val rawResults: List<ScanResult> = wm.scanResults.orEmpty()
            scannedAps = rawResults
                .map { sr ->
                    val ssidName = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                        sr.wifiSsid?.toString()?.removePrefix("\"")?.removeSuffix("\"").orEmpty()
                    } else {
                        @Suppress("DEPRECATION")
                        sr.SSID.orEmpty()
                    }
                    val (ch, band) = frequencyToChannel(sr.frequency)
                    val sec = when {
                        sr.capabilities.contains("WPA3", true) -> "WPA3"
                        sr.capabilities.contains("WPA2", true) -> "WPA2"
                        sr.capabilities.contains("WPA", true) -> "WPA"
                        sr.capabilities.contains("WEP", true) -> "WEP"
                        else -> "OPEN"
                    }
                    ScannedWifiAp(
                        ssid = ssidName.ifBlank { "<Hidden SSID>" },
                        bssid = sr.BSSID.orEmpty(),
                        rssi = sr.level,
                        frequencyMhz = sr.frequency,
                        channel = ch,
                        band = band,
                        security = sec
                    )
                }
                .sortedByDescending { it.rssi }
        } catch (_: SecurityException) {
        }
    }

    fun triggerWifiScan() {
        val wm = wifiManager ?: return
        if (!hasPermission) return
        if (!wm.isWifiEnabled) {
            Toast.makeText(context, "Aktifkan Wi-Fi di perangkat untuk memindai jaringan sekitar.", Toast.LENGTH_SHORT).show()
            readWifiData()
            return
        }
        isScanning = true
        readWifiData()
        @Suppress("DEPRECATION")
        val started = runCatching { wm.startScan() }.getOrDefault(false)
        if (!started) {
            isScanning = false
        }
    }

    val permLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission()
    ) { granted ->
        hasPermission = granted
        if (granted) triggerWifiScan()
    }

    DisposableEffect(hasPermission) {
        if (!hasPermission) {
            onDispose { }
        } else {
            val receiver = object : BroadcastReceiver() {
                override fun onReceive(ctx: Context?, intent: Intent?) {
                    isScanning = false
                    readWifiData()
                }
            }
            val filter = IntentFilter(WifiManager.SCAN_RESULTS_AVAILABLE_ACTION)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                context.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED)
            } else {
                @Suppress("DEPRECATION")
                context.registerReceiver(receiver, filter)
            }
            triggerWifiScan()
            onDispose {
                runCatching { context.unregisterReceiver(receiver) }
            }
        }
    }

    fun loadAcsWifi() {
        scope.launch {
            acsLoading = true
            try {
                UserSession.getOrFetchAreas()
                val list = ApiClient.apiService.getAcsDevices()
                    .filter { d -> !(d.id?.startsWith("error_") == true) }
                    .filter { d -> UserSession.isAreaNameAllowed(d.areaName) }
                acsDevices = list
            } catch (e: Exception) {
                Toast.makeText(context, "Gagal memuat audit Wi-Fi ONT ACS: ${e.message}", Toast.LENGTH_SHORT).show()
            } finally {
                acsLoading = false
            }
        }
    }

    LaunchedEffect(activeTab) {
        if (activeTab == 1 && acsDevices.isEmpty()) {
            loadAcsWifi()
        }
    }

    val filteredAps = remember(scannedAps, bandFilter) {
        when (bandFilter) {
            "2.4" -> scannedAps.filter { it.band == "2.4 GHz" }
            "5" -> scannedAps.filter { it.band == "5 GHz" }
            else -> scannedAps
        }
    }

    // Channel congestion calculation for 2.4 GHz channels 1..13
    val ch24Counts = remember(scannedAps) {
        val map = (1..13).associateWith { 0 }.toMutableMap()
        scannedAps.filter { it.band == "2.4 GHz" && it.channel in 1..13 }.forEach { ap ->
            map[ap.channel] = (map[ap.channel] ?: 0) + 1
        }
        map
    }
    val bestNonOverlapCh = remember(scannedAps) {
        val list24 = scannedAps.filter { it.band == "2.4 GHz" }
        listOf(1, 6, 11).minByOrNull { target ->
            list24.count { kotlin.math.abs(it.channel - target) <= 2 }
        } ?: 1
    }

    Scaffold(
        containerColor = bgMain,
        topBar = {
            TopAppBar(
                title = {
                    Column {
                        Text("Analisa Wi-Fi", color = textMain, fontSize = 17.sp, fontWeight = FontWeight.Bold)
                        Text("Spektrum Kanal Sekitar & Audit ONT ACS", color = textSecondary, fontSize = 11.sp)
                    }
                },
                navigationIcon = {
                    IconButton(onClick = onBack, modifier = Modifier.testTag("btn_back_wifi")) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Kembali", tint = textMain)
                    }
                },
                actions = {
                    IconButton(
                        onClick = {
                            if (activeTab == 0) {
                                if (hasPermission) triggerWifiScan()
                                else permLauncher.launch(Manifest.permission.ACCESS_FINE_LOCATION)
                            } else {
                                loadAcsWifi()
                            }
                        },
                        modifier = Modifier.testTag("btn_refresh_wifi")
                    ) {
                        Icon(Icons.Default.Refresh, contentDescription = "Pindai Ulang", tint = accentPurple)
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = headerBg)
            )
        }
    ) { innerPadding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
        ) {
            TabRow(
                selectedTabIndex = activeTab,
                containerColor = cardBg,
                contentColor = accentPurple,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 8.dp)
                    .clip(RoundedCornerShape(12.dp))
            ) {
                Tab(
                    selected = activeTab == 0,
                    onClick = { activeTab = 0 },
                    text = { Text("Pindai Sekitar (${scannedAps.size})", fontSize = 12.sp, fontWeight = FontWeight.Bold) }
                )
                Tab(
                    selected = activeTab == 1,
                    onClick = { activeTab = 1 },
                    text = { Text("Wi-Fi ONT ACS (${acsDevices.size})", fontSize = 12.sp, fontWeight = FontWeight.Bold) }
                )
            }

            if (activeTab == 0) {
                if (isScanning) {
                    LinearProgressIndicator(modifier = Modifier.fillMaxWidth(), color = accentPurple, trackColor = cardBorder)
                }
                LazyColumn(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(horizontal = 16.dp),
                    contentPadding = PaddingValues(vertical = 8.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    if (!hasPermission) {
                        item {
                            Surface(
                                color = cardBg,
                                border = BorderStroke(1.dp, accentPurple.copy(alpha = 0.5f)),
                                shape = RoundedCornerShape(16.dp),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Column(
                                    modifier = Modifier.padding(16.dp),
                                    verticalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    Text("Izin Lokasi Diperlukan", color = textMain, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                                    Text(
                                        "Android mewajibkan izin lokasi aktif agar dapat membaca hasil pemindaian SSID dan kanal Wi-Fi di sekitar Anda.",
                                        color = textSecondary,
                                        fontSize = 12.sp
                                    )
                                    Button(
                                        onClick = { permLauncher.launch(Manifest.permission.ACCESS_FINE_LOCATION) },
                                        colors = ButtonDefaults.buttonColors(containerColor = accentPurple)
                                    ) {
                                        Text("Izinkan & Pindai Wi-Fi")
                                    }
                                }
                            }
                        }
                    }

                    // Active Wi-Fi summary
                    item {
                        val (qLabel, qColor) = connectedRssi?.let { rssiQualityLabel(it) } ?: ("-" to textSecondary)
                        Surface(
                            color = cardBg,
                            border = BorderStroke(1.dp, cardBorder),
                            shape = RoundedCornerShape(16.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                modifier = Modifier.padding(14.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text("KONEKSI WI-FI SAAT INI", color = accentCyan, fontSize = 10.sp, fontWeight = FontWeight.Bold)
                                    Spacer(Modifier.height(3.dp))
                                    Text(connectedSummary, color = textMain, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                                }
                                if (connectedRssi != null) {
                                    Surface(
                                        color = qColor.copy(alpha = 0.16f),
                                        border = BorderStroke(1.dp, qColor.copy(alpha = 0.4f)),
                                        shape = RoundedCornerShape(10.dp)
                                    ) {
                                        Text(
                                            text = "${connectedRssi} dBm • $qLabel",
                                            color = qColor,
                                            fontSize = 11.sp,
                                            fontWeight = FontWeight.Bold,
                                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                                        )
                                    }
                                }
                            }
                        }
                    }

                    // 2.4 GHz Channel Congestion Visual Bar Chart
                    item {
                        val maxCount = (ch24Counts.values.maxOrNull() ?: 1).coerceAtLeast(1)
                        Surface(
                            color = cardBg,
                            border = BorderStroke(1.dp, cardBorder),
                            shape = RoundedCornerShape(16.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text("Kepadatan Kanal 2.4 GHz (Ch 1–13)", color = textMain, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                                    Surface(
                                        color = Color(0xFF10B981).copy(alpha = 0.16f),
                                        shape = CircleShape
                                    ) {
                                        Text(
                                            "Saran: Ch $bestNonOverlapCh",
                                            color = Color(0xFF10B981),
                                            fontSize = 10.sp,
                                            fontWeight = FontWeight.Bold,
                                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                                        )
                                    }
                                }

                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .height(82.dp),
                                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                                    verticalAlignment = Alignment.Bottom
                                ) {
                                    (1..13).forEach { ch ->
                                        val cnt = ch24Counts[ch] ?: 0
                                        val ratio = if (cnt == 0) 0.08f else (cnt.toFloat() / maxCount.toFloat()).coerceIn(0.18f, 1f)
                                        val barCol = when {
                                            ch == bestNonOverlapCh && cnt <= 1 -> Color(0xFF10B981)
                                            cnt >= 3 -> Color(0xFFEF4444)
                                            cnt == 2 -> Color(0xFFF59E0B)
                                            cnt == 1 -> Color(0xFF38BDF8)
                                            else -> cardBorder
                                        }
                                        Column(
                                            modifier = Modifier.weight(1f),
                                            horizontalAlignment = Alignment.CenterHorizontally
                                        ) {
                                            if (cnt > 0) {
                                                Text("$cnt", fontSize = 9.sp, color = textSecondary)
                                            }
                                            Box(
                                                modifier = Modifier
                                                    .fillMaxWidth()
                                                    .height((48 * ratio).dp)
                                                    .clip(RoundedCornerShape(topStart = 4.dp, topEnd = 4.dp))
                                                    .background(barCol)
                                            )
                                            Spacer(Modifier.height(3.dp))
                                            Text("$ch", fontSize = 9.sp, color = if (ch == bestNonOverlapCh) Color(0xFF10B981) else textSecondary, fontWeight = FontWeight.Bold)
                                        }
                                    }
                                }
                            }
                        }
                    }

                    // Band filters
                    item {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            listOf("ALL" to "Semua (${scannedAps.size})", "2.4" to "2.4 GHz", "5" to "5 GHz").forEach { (code, lbl) ->
                                FilterChip(
                                    selected = bandFilter == code,
                                    onClick = { bandFilter = code },
                                    label = { Text(lbl, fontSize = 11.sp) }
                                )
                            }
                        }
                    }

                    if (filteredAps.isEmpty()) {
                        item {
                            Box(
                                modifier = Modifier.fillMaxWidth().padding(vertical = 32.dp),
                                contentAlignment = Alignment.Center
                            ) {
                                Text(
                                    text = if (hasPermission) "Belum ada AP terdeteksi. Ketuk Refresh di kanan atas." else "Izin lokasi dibutuhkan untuk menampilkan daftar AP.",
                                    color = textSecondary,
                                    fontSize = 12.sp
                                )
                            }
                        }
                    } else {
                        items(filteredAps, key = { "${it.bssid}_${it.channel}" }) { ap ->
                            val (qText, qCol) = rssiQualityLabel(ap.rssi)
                            val pct = ((ap.rssi + 100) * 2).coerceIn(5, 100)
                            Surface(
                                color = cardBg,
                                border = BorderStroke(1.dp, cardBorder),
                                shape = RoundedCornerShape(14.dp),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(ap.ssid, color = textMain, fontWeight = FontWeight.Bold, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                            Text("Ch ${ap.channel} • ${ap.band} (${ap.frequencyMhz} MHz) • ${ap.security}", color = textSecondary, fontSize = 11.sp)
                                        }
                                        Surface(
                                            color = qCol.copy(alpha = 0.16f),
                                            shape = RoundedCornerShape(8.dp)
                                        ) {
                                            Text(
                                                "${ap.rssi} dBm • $qText",
                                                color = qCol,
                                                fontSize = 11.sp,
                                                fontWeight = FontWeight.Bold,
                                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                                            )
                                        }
                                    }
                                    LinearProgressIndicator(
                                        progress = { pct / 100f },
                                        color = qCol,
                                        trackColor = cardBorder,
                                        modifier = Modifier.fillMaxWidth().height(5.dp).clip(CircleShape)
                                    )
                                }
                            }
                        }
                    }
                }
            } else {
                // Tab 2: Audit Wi-Fi ONT GenieACS
                if (acsLoading) {
                    LinearProgressIndicator(modifier = Modifier.fillMaxWidth(), color = accentPurple, trackColor = cardBorder)
                }
                val filteredOnt = remember(acsDevices, acsQuery) {
                    val q = acsQuery.trim()
                    acsDevices.filter { d ->
                        q.isBlank() ||
                            (d.username?.contains(q, true) == true) ||
                            (d.ssid?.contains(q, true) == true) ||
                            (d.serialNumber?.contains(q, true) == true)
                    }
                }
                LazyColumn(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(horizontal = 16.dp),
                    contentPadding = PaddingValues(vertical = 8.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    item {
                        OutlinedTextField(
                            value = acsQuery,
                            onValueChange = { acsQuery = it },
                            placeholder = { Text("Cari PPPoE, SSID Wi-Fi, atau SN Modem...", fontSize = 12.sp, color = textSecondary) },
                            leadingIcon = { Icon(Icons.Default.Search, contentDescription = null, tint = textSecondary) },
                            singleLine = true,
                            textStyle = LocalTextStyle.current.copy(fontSize = 13.sp, color = textMain),
                            colors = OutlinedTextFieldDefaults.colors(
                                focusedBorderColor = accentPurple,
                                unfocusedBorderColor = cardBorder,
                                focusedContainerColor = cardBg,
                                unfocusedContainerColor = cardBg
                            ),
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier.fillMaxWidth()
                        )
                    }

                    if (!acsLoading && filteredOnt.isEmpty()) {
                        item {
                            Box(modifier = Modifier.fillMaxWidth().padding(vertical = 36.dp), contentAlignment = Alignment.Center) {
                                Text("Belum ada data ONT GenieACS yang cocok.", color = textSecondary, fontSize = 13.sp)
                            }
                        }
                    } else {
                        items(filteredOnt, key = { it.id ?: it.serialNumber ?: it.hashCode().toString() }) { dev ->
                            val isOn = dev.isOnline == true
                            val stCol = if (isOn) Color(0xFF10B981) else Color(0xFFEF4444)
                            Surface(
                                color = cardBg,
                                border = BorderStroke(1.dp, cardBorder),
                                shape = RoundedCornerShape(14.dp),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Text(
                                            text = dev.username?.takeIf { it.isNotBlank() } ?: dev.serialNumber ?: "-",
                                            color = textMain,
                                            fontWeight = FontWeight.Bold,
                                            fontSize = 14.sp,
                                            modifier = Modifier.weight(1f)
                                        )
                                        Surface(color = stCol.copy(alpha = 0.16f), shape = CircleShape) {
                                            Text(
                                                text = if (isOn) "ONLINE" else "OFFLINE",
                                                color = stCol,
                                                fontSize = 10.sp,
                                                fontWeight = FontWeight.Bold,
                                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                                            )
                                        }
                                    }
                                    Text("SSID Wi-Fi: ${dev.ssid ?: "-"}", color = accentCyan, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                                    Text(
                                        "Rx Power: ${dev.rxPower ?: "-"} • ${dev.connectedUsers ?: 0} perangkat terhubung",
                                        color = textSecondary,
                                        fontSize = 11.sp
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
