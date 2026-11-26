package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.util.Locale

private data class RatioSplitSpec(val label: String, val dropLossDb: Double, val thruLossDb: Double)
private data class PlcSplitSpec(val label: String, val lossDb: Double)

private val RATIO_SPLITTER_SPECS = listOf(
    RatioSplitSpec("Tidak Pakai", 0.0, 0.0),
    RatioSplitSpec("1:99", 20.5, 0.35),
    RatioSplitSpec("2:98", 17.5, 0.40),
    RatioSplitSpec("5:95", 13.7, 0.55),
    RatioSplitSpec("10:90", 10.6, 0.75),
    RatioSplitSpec("15:85", 8.8, 0.95),
    RatioSplitSpec("20:80", 7.4, 1.25),
    RatioSplitSpec("25:75", 6.4, 1.50),
    RatioSplitSpec("30:70", 5.6, 1.85),
    RatioSplitSpec("35:65", 4.9, 2.20),
    RatioSplitSpec("40:60", 4.3, 2.60),
    RatioSplitSpec("45:55", 3.8, 3.00),
    RatioSplitSpec("50:50", 3.4, 3.40)
)

private val PLC_SPLITTER_SPECS = listOf(
    PlcSplitSpec("Tidak Pakai", 0.0),
    PlcSplitSpec("1:2", 3.5),
    PlcSplitSpec("1:4", 7.2),
    PlcSplitSpec("1:8", 10.5),
    PlcSplitSpec("1:16", 13.8),
    PlcSplitSpec("1:32", 17.2),
    PlcSplitSpec("1:64", 20.5)
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AttenuationCalculatorScreen(onBack: () -> Unit) {
    val isDark = MaterialTheme.colorScheme.background.luminance() < 0.5f
    val bgMain = if (isDark) Color(0xFF0A0A0A) else Color(0xFFF1F5F9)
    val headerBg = if (isDark) Color(0xFF10141F) else Color(0xFFFFFFFF)
    val cardBg = if (isDark) Color(0xFF131926) else Color(0xFFFFFFFF)
    val cardBorder = if (isDark) Color(0xFF263147) else Color(0xFFCBD5E1)
    val textMain = if (isDark) Color(0xFFFFFFFF) else Color(0xFF0F172A)
    val textSecondary = if (isDark) Color(0xFF94A3B8) else Color(0xFF475569)
    val accentAmber = Color(0xFFF59E0B)

    var txPowerText by remember { mutableStateOf("5.0") }
    var distanceMetersText by remember { mutableStateOf("1200") }
    var wavelengthLossPerKm by remember { mutableDoubleStateOf(0.35) } // 1310nm=0.35, 1490nm=0.25, 1550nm=0.22
    var spliceCountText by remember { mutableStateOf("4") }
    var connectorCountText by remember { mutableStateOf("4") }
    var selectedRatio by remember { mutableStateOf(RATIO_SPLITTER_SPECS[0]) }
    var useRatioThruPort by remember { mutableStateOf(false) }
    var selectedPlc1 by remember { mutableStateOf(PLC_SPLITTER_SPECS[3]) } // 1:8
    var selectedPlc2 by remember { mutableStateOf(PLC_SPLITTER_SPECS[0]) } // None

    val txDbm = txPowerText.replace(',', '.').toDoubleOrNull() ?: 5.0
    val distanceKm = ((distanceMetersText.replace(',', '.').toDoubleOrNull() ?: 0.0).coerceAtLeast(0.0)) / 1000.0
    val splices = (spliceCountText.toIntOrNull() ?: 0).coerceAtLeast(0)
    val connectors = (connectorCountText.toIntOrNull() ?: 0).coerceAtLeast(0)

    val fiberLossDb = distanceKm * wavelengthLossPerKm
    val spliceLossDb = splices * 0.10
    val connectorLossDb = connectors * 0.25
    val ratioLossDb = if (selectedRatio.label == "Tidak Pakai") 0.0 else if (useRatioThruPort) selectedRatio.thruLossDb else selectedRatio.dropLossDb
    val plcTotalLossDb = selectedPlc1.lossDb + selectedPlc2.lossDb
    val totalLossDb = fiberLossDb + spliceLossDb + connectorLossDb + ratioLossDb + plcTotalLossDb
    val rxEstimatedDbm = txDbm - totalLossDb
    val ontMarginDb = rxEstimatedDbm - (-27.0)

    val (healthLabel, healthColor, healthHint) = when {
        rxEstimatedDbm > -8.0 -> Triple("OVERLOAD", Color(0xFFEF4444), "Sinyal terlalu kuat (> -8 dBm). Tambahkan redaman / attenuator.")
        rxEstimatedDbm >= -24.0 -> Triple("IDEAL", Color(0xFF10B981), "Redaman optimal untuk operasi ONT FTTH (-8 s/d -24 dBm).")
        rxEstimatedDbm >= -27.0 -> Triple("BATAS KRITIS", accentAmber, "Masih bisa konek tetapi rawan putus saat kabel tekuk.")
        else -> Triple("LOS / TERLALU LEMAH", Color(0xFFEF4444), "Di bawah sensitivitas ONT (-27 dBm). Kurangi rasio/splitter.")
    }

    Scaffold(
        containerColor = bgMain,
        topBar = {
            TopAppBar(
                title = {
                    Column {
                        Text("Kalkulator Redaman FTTH", color = textMain, fontSize = 17.sp, fontWeight = FontWeight.Bold)
                        Text("Simulasi Link Budget OLT, Rasio & Splitter PLC", color = textSecondary, fontSize = 11.sp)
                    }
                },
                navigationIcon = {
                    IconButton(onClick = onBack, modifier = Modifier.testTag("btn_back_attenuation")) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Kembali", tint = textMain)
                    }
                },
                actions = {
                    IconButton(onClick = {
                        txPowerText = "5.0"
                        distanceMetersText = "1200"
                        wavelengthLossPerKm = 0.35
                        spliceCountText = "4"
                        connectorCountText = "4"
                        selectedRatio = RATIO_SPLITTER_SPECS[0]
                        useRatioThruPort = false
                        selectedPlc1 = PLC_SPLITTER_SPECS[3]
                        selectedPlc2 = PLC_SPLITTER_SPECS[0]
                    }) {
                        Icon(Icons.Default.RestartAlt, contentDescription = "Reset", tint = accentAmber)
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
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            // Live Result Hero Card
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(20.dp))
                    .background(
                        Brush.linearGradient(
                            if (isDark) listOf(Color(0xFF141E30), Color(0xFF1B2436))
                            else listOf(Color(0xFFFFFFFF), Color(0xFFF8FAFC))
                        )
                    )
                    .border(1.5.dp, healthColor.copy(alpha = 0.65f), RoundedCornerShape(20.dp))
                    .padding(16.dp)
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("ESTIMASI RX ONT PELANGGAN", color = textSecondary, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                        Surface(color = healthColor.copy(alpha = 0.16f), shape = CircleShape) {
                            Text(
                                text = healthLabel,
                                color = healthColor,
                                fontSize = 10.sp,
                                fontWeight = FontWeight.Bold,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                            )
                        }
                    }

                    Text(
                        text = String.format(Locale.US, "%.2f dBm", rxEstimatedDbm),
                        color = healthColor,
                        fontSize = 32.sp,
                        fontWeight = FontWeight.ExtraBold
                    )

                    Text(healthHint, color = textSecondary, fontSize = 12.sp)

                    HorizontalDivider(color = cardBorder)

                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        CalcStatItem("Total Loss", String.format(Locale.US, "%.2f dB", totalLossDb), textMain, textSecondary)
                        CalcStatItem("Kabel FO", String.format(Locale.US, "%.2f dB", fiberLossDb), textMain, textSecondary)
                        CalcStatItem("Splitter", String.format(Locale.US, "%.2f dB", ratioLossDb + plcTotalLossDb), textMain, textSecondary)
                        CalcStatItem(
                            "Margin -27",
                            String.format(Locale.US, "%+.2f dB", ontMarginDb),
                            if (ontMarginDb >= 0) Color(0xFF10B981) else Color(0xFFEF4444),
                            textSecondary
                        )
                    }
                }
            }

            // Section 1: OLT TX Power & Fiber Length
            Surface(
                color = cardBg,
                border = BorderStroke(1.dp, cardBorder),
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("1. Daya TX OLT & Jalur Kabel Fiber", color = textMain, fontWeight = FontWeight.Bold, fontSize = 14.sp)

                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.horizontalScroll(rememberScrollState())) {
                        listOf("3.0" to "SFP B+ (+3)", "5.0" to "SFP C+ (+5)", "7.0" to "SFP C++ (+7)").forEach { (valStr, lbl) ->
                            FilterChip(
                                selected = txPowerText == valStr,
                                onClick = { txPowerText = valStr },
                                label = { Text(lbl, fontSize = 11.sp) }
                            )
                        }
                    }

                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        OutlinedTextField(
                            value = txPowerText,
                            onValueChange = { txPowerText = it },
                            label = { Text("TX OLT (dBm)", fontSize = 11.sp) },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                            singleLine = true,
                            modifier = Modifier.weight(1f)
                        )
                        OutlinedTextField(
                            value = distanceMetersText,
                            onValueChange = { distanceMetersText = it },
                            label = { Text("Jarak Kabel (m)", fontSize = 11.sp) },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                            singleLine = true,
                            modifier = Modifier.weight(1f)
                        )
                    }

                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.horizontalScroll(rememberScrollState())) {
                        listOf(0.35 to "1310nm (0.35dB/km)", 0.25 to "1490nm (0.25dB/km)", 0.22 to "1550nm (0.22dB/km)").forEach { (lossVal, lbl) ->
                            FilterChip(
                                selected = wavelengthLossPerKm == lossVal,
                                onClick = { wavelengthLossPerKm = lossVal },
                                label = { Text(lbl, fontSize = 11.sp) }
                            )
                        }
                    }

                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        OutlinedTextField(
                            value = spliceCountText,
                            onValueChange = { spliceCountText = it },
                            label = { Text("Jml Splice (0.1dB)", fontSize = 11.sp) },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                            singleLine = true,
                            modifier = Modifier.weight(1f)
                        )
                        OutlinedTextField(
                            value = connectorCountText,
                            onValueChange = { connectorCountText = it },
                            label = { Text("Jml Adapter (0.25dB)", fontSize = 11.sp) },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                            singleLine = true,
                            modifier = Modifier.weight(1f)
                        )
                    }
                }
            }

            // Section 2: Ratio & PLC Splitters
            Surface(
                color = cardBg,
                border = BorderStroke(1.dp, cardBorder),
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("2. Splitter Rasio (Non-Balance) & PLC", color = textMain, fontWeight = FontWeight.Bold, fontSize = 14.sp)

                    Text("Rasio FBT:", color = textSecondary, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.horizontalScroll(rememberScrollState())) {
                        RATIO_SPLITTER_SPECS.forEach { spec ->
                            FilterChip(
                                selected = selectedRatio.label == spec.label,
                                onClick = { selectedRatio = spec },
                                label = { Text(spec.label, fontSize = 11.sp) }
                            )
                        }
                    }

                    if (selectedRatio.label != "Tidak Pakai") {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            FilterChip(
                                selected = !useRatioThruPort,
                                onClick = { useRatioThruPort = false },
                                label = { Text("Port Drop (-${selectedRatio.dropLossDb} dB)", fontSize = 11.sp) }
                            )
                            FilterChip(
                                selected = useRatioThruPort,
                                onClick = { useRatioThruPort = true },
                                label = { Text("Port Thru (-${selectedRatio.thruLossDb} dB)", fontSize = 11.sp) }
                            )
                        }
                    }

                    Text("Splitter PLC Tahap 1 (ODC / Distribusi):", color = textSecondary, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.horizontalScroll(rememberScrollState())) {
                        PLC_SPLITTER_SPECS.forEach { spec ->
                            FilterChip(
                                selected = selectedPlc1.label == spec.label,
                                onClick = { selectedPlc1 = spec },
                                label = {
                                    Text(
                                        if (spec.lossDb == 0.0) spec.label else "${spec.label} (-${spec.lossDb}dB)",
                                        fontSize = 11.sp
                                    )
                                }
                            )
                        }
                    }

                    Text("Splitter PLC Tahap 2 (ODP):", color = textSecondary, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.horizontalScroll(rememberScrollState())) {
                        PLC_SPLITTER_SPECS.forEach { spec ->
                            FilterChip(
                                selected = selectedPlc2.label == spec.label,
                                onClick = { selectedPlc2 = spec },
                                label = {
                                    Text(
                                        if (spec.lossDb == 0.0) spec.label else "${spec.label} (-${spec.lossDb}dB)",
                                        fontSize = 11.sp
                                    )
                                }
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun CalcStatItem(title: String, value: String, valueColor: Color, titleColor: Color) {
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        Text(title, color = titleColor, fontSize = 10.sp)
        Text(value, color = valueColor, fontSize = 12.sp, fontWeight = FontWeight.Bold)
    }
}
