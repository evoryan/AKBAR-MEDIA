package com.example.ui.components

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.ExpandLess
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.MyLocation
import androidx.compose.material.icons.filled.OpenInFull
import androidx.compose.material.icons.filled.Save
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.example.PlatformCustomerPinMapView
import com.example.PlatformDeviceBridge

/**
 * Multiplatform CustomerCoordinateMapCard for Android and iOS.
 * Supports:
 * - `tapToExpand = true, readOnly = true` on CustomerDetailScreen
 * - `showGpsButton = true, showSaveButton = true` exclusively on EditCustomerScreen
 */
@Composable
fun CustomerCoordinateMapCard(
    latitude: String,
    longitude: String,
    onCoordinatesChange: (String, String) -> Unit,
    isDark: Boolean = true,
    customerName: String = "Lokasi Pelanggan",
    tapToExpand: Boolean = false,
    readOnly: Boolean = false,
    showGpsButton: Boolean = false,
    showSaveButton: Boolean = false,
    isSaving: Boolean = false,
    onSaveClick: (() -> Unit)? = null
) {
    val cardBg = if (isDark) Color(0xFF181822) else Color.White
    val cardBorder = if (isDark) Color(0xFF252836) else Color(0xFFE0E5EC)
    val textMain = if (isDark) Color.White else Color(0xFF1A1A1A)
    val textMuted = if (isDark) Color(0xFF9E9E9E) else Color(0xFF666666)
    val accentCyan = if (isDark) Color(0xFF00E5FF) else Color(0xFF0066FF)

    var isFetchingGps by remember { mutableStateOf(false) }
    var isExpanded by remember { mutableStateOf(!tapToExpand) }
    var showFullScreenMap by remember { mutableStateOf(false) }

    val parsedLat = latitude.trim().toDoubleOrNull()
    val parsedLng = longitude.trim().toDoubleOrNull()
    val hasValidCoords = parsedLat != null && parsedLng != null &&
        parsedLat in -90.0..90.0 && parsedLng in -180.0..180.0

    val initialLat = if (hasValidCoords) parsedLat!! else -7.405842
    val initialLng = if (hasValidCoords) parsedLng!! else 112.583512

    Card(
        shape = RoundedCornerShape(14.dp),
        colors = CardDefaults.cardColors(containerColor = cardBg),
        border = BorderStroke(1.dp, cardBorder),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(modifier = Modifier.padding(14.dp)) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .let { mod ->
                        if (tapToExpand) {
                            mod.clip(RoundedCornerShape(8.dp)).clickable { isExpanded = !isExpanded }
                        } else mod
                    },
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    modifier = Modifier.weight(1f)
                ) {
                    Icon(
                        imageVector = Icons.Default.LocationOn,
                        contentDescription = "Titik Koordinat Pelanggan",
                        tint = accentCyan,
                        modifier = Modifier.size(20.dp)
                    )
                    Column {
                        Text(
                            text = "Titik Koordinat & Peta Pelanggan",
                            color = textMain,
                            fontWeight = FontWeight.Bold,
                            fontSize = 14.sp
                        )
                        Text(
                            text = when {
                                tapToExpand && !isExpanded -> {
                                    if (hasValidCoords) "$latitude, $longitude • Ketuk untuk membuka peta"
                                    else "Belum diatur • Ketuk untuk membuka peta"
                                }
                                tapToExpand && isExpanded -> "Ketuk peta untuk perbesar layar penuh"
                                readOnly -> if (hasValidCoords) "$latitude, $longitude" else "Koordinat belum diatur"
                                else -> "Ketuk atau geser pin di peta untuk menentukan titik"
                            },
                            color = if (tapToExpand && !isExpanded) accentCyan else textMuted,
                            fontSize = 11.sp
                        )
                    }
                }

                if (showGpsButton && !readOnly) {
                    OutlinedButton(
                        onClick = {
                            isFetchingGps = true
                            PlatformDeviceBridge.requestCurrentGpsCoordinates { lat, lng ->
                                isFetchingGps = false
                                if (lat != null && lng != null) {
                                    onCoordinatesChange(lat.toString(), lng.toString())
                                }
                            }
                        },
                        shape = RoundedCornerShape(8.dp),
                        border = BorderStroke(1.dp, accentCyan.copy(alpha = 0.6f)),
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
                        modifier = Modifier.height(34.dp)
                    ) {
                        if (isFetchingGps) {
                            CircularProgressIndicator(
                                color = accentCyan,
                                strokeWidth = 2.dp,
                                modifier = Modifier.size(14.dp)
                            )
                        } else {
                            Icon(
                                imageVector = Icons.Default.MyLocation,
                                contentDescription = "Ambil Lokasi GPS",
                                tint = accentCyan,
                                modifier = Modifier.size(14.dp)
                            )
                        }
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("Lokasi GPS", color = accentCyan, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                    }
                } else if (tapToExpand) {
                    Surface(
                        color = accentCyan.copy(alpha = 0.12f),
                        shape = RoundedCornerShape(8.dp),
                        border = BorderStroke(1.dp, accentCyan.copy(alpha = 0.35f))
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp)
                        ) {
                            Text(
                                text = if (isExpanded) "Tutup Peta" else "Buka Peta",
                                color = accentCyan,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.SemiBold
                            )
                            Spacer(modifier = Modifier.width(4.dp))
                            Icon(
                                imageVector = if (isExpanded) Icons.Default.ExpandLess else Icons.Default.ExpandMore,
                                contentDescription = if (isExpanded) "Tutup Peta" else "Buka Peta",
                                tint = accentCyan,
                                modifier = Modifier.size(16.dp)
                            )
                        }
                    }
                }
            }

            AnimatedVisibility(
                visible = isExpanded,
                enter = expandVertically() + fadeIn(),
                exit = shrinkVertically() + fadeOut()
            ) {
                Column {
                    Spacer(modifier = Modifier.height(10.dp))

                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(if (tapToExpand) 210.dp else 220.dp)
                            .clip(RoundedCornerShape(10.dp))
                            .background(Color(0xFF0F172A))
                    ) {
                        PlatformCustomerPinMapView(
                            latitude = initialLat,
                            longitude = initialLng,
                            hasValidCoords = hasValidCoords,
                            readOnly = readOnly,
                            customerName = customerName,
                            onPinMoved = { lat, lng ->
                                if (!readOnly) {
                                    onCoordinatesChange(lat.toString(), lng.toString())
                                }
                            },
                            onTapInReadOnly = {
                                if (tapToExpand) {
                                    showFullScreenMap = true
                                }
                            },
                            modifier = Modifier.fillMaxSize()
                        )

                        if (tapToExpand) {
                            Surface(
                                color = Color(0xCC0F172A),
                                shape = RoundedCornerShape(8.dp),
                                border = BorderStroke(1.dp, accentCyan.copy(alpha = 0.5f)),
                                modifier = Modifier
                                    .align(Alignment.BottomEnd)
                                    .padding(8.dp)
                                    .clickable { showFullScreenMap = true }
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                                ) {
                                    Icon(
                                        imageVector = Icons.Default.OpenInFull,
                                        contentDescription = "Perbesar Peta",
                                        tint = accentCyan,
                                        modifier = Modifier.size(14.dp)
                                    )
                                    Spacer(modifier = Modifier.width(5.dp))
                                    Text(
                                        text = "Perbesar Peta",
                                        color = Color.White,
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.SemiBold
                                    )
                                }
                            }
                        }
                    }

                    if (!readOnly) {
                        Spacer(modifier = Modifier.height(10.dp))

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            OutlinedTextField(
                                value = latitude,
                                onValueChange = { newLat -> onCoordinatesChange(newLat, longitude) },
                                label = { Text("Latitude", fontSize = 11.sp) },
                                placeholder = { Text("-7.405842", fontSize = 11.sp) },
                                singleLine = true,
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                                modifier = Modifier.weight(1f),
                                colors = OutlinedTextFieldDefaults.colors(
                                    focusedBorderColor = accentCyan,
                                    unfocusedBorderColor = cardBorder,
                                    focusedTextColor = textMain,
                                    unfocusedTextColor = textMain
                                )
                            )
                            OutlinedTextField(
                                value = longitude,
                                onValueChange = { newLng -> onCoordinatesChange(latitude, newLng) },
                                label = { Text("Longitude", fontSize = 11.sp) },
                                placeholder = { Text("112.583512", fontSize = 11.sp) },
                                singleLine = true,
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                                modifier = Modifier.weight(1f),
                                colors = OutlinedTextFieldDefaults.colors(
                                    focusedBorderColor = accentCyan,
                                    unfocusedBorderColor = cardBorder,
                                    focusedTextColor = textMain,
                                    unfocusedTextColor = textMain
                                )
                            )
                        }
                    }

                    if (showSaveButton && onSaveClick != null) {
                        Spacer(modifier = Modifier.height(10.dp))
                        Button(
                            onClick = onSaveClick,
                            enabled = !isSaving,
                            shape = RoundedCornerShape(10.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF00C853)),
                            modifier = Modifier.fillMaxWidth().height(42.dp)
                        ) {
                            if (isSaving) {
                                CircularProgressIndicator(
                                    color = Color.White,
                                    strokeWidth = 2.dp,
                                    modifier = Modifier.size(16.dp)
                                )
                                Spacer(modifier = Modifier.width(8.dp))
                                Text("Menyimpan Koordinat...", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                            } else {
                                Icon(Icons.Default.Save, contentDescription = null, tint = Color.White, modifier = Modifier.size(16.dp))
                                Spacer(modifier = Modifier.width(8.dp))
                                Text("Simpan Titik Koordinat", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                            }
                        }
                    }
                }
            }
        }
    }

    if (showFullScreenMap) {
        Dialog(
            onDismissRequest = { showFullScreenMap = false },
            properties = DialogProperties(usePlatformDefaultWidth = false)
        ) {
            Surface(
                modifier = Modifier.fillMaxSize().padding(12.dp),
                shape = RoundedCornerShape(16.dp),
                color = cardBg,
                border = BorderStroke(1.dp, cardBorder)
            ) {
                Column(modifier = Modifier.fillMaxSize()) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(Color(0xFF0F172A))
                            .padding(horizontal = 14.dp, vertical = 10.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "Peta Lokasi: $customerName",
                                color = Color.White,
                                fontWeight = FontWeight.Bold,
                                fontSize = 14.sp
                            )
                            Text(
                                text = if (hasValidCoords) "Koordinat: $latitude, $longitude" else "Titik koordinat belum diatur",
                                color = accentCyan,
                                fontSize = 11.sp
                            )
                        }
                        IconButton(onClick = { showFullScreenMap = false }) {
                            Icon(
                                imageVector = Icons.Default.Close,
                                contentDescription = "Tutup Peta Layar Penuh",
                                tint = Color.White
                            )
                        }
                    }

                    Box(modifier = Modifier.fillMaxSize().background(Color(0xFF0F172A))) {
                        PlatformCustomerPinMapView(
                            latitude = initialLat,
                            longitude = initialLng,
                            hasValidCoords = hasValidCoords,
                            readOnly = true,
                            customerName = customerName,
                            onPinMoved = { _, _ -> },
                            onTapInReadOnly = {},
                            modifier = Modifier.fillMaxSize()
                        )
                    }
                }
            }
        }
    }
}
