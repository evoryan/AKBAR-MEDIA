package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Campaign
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.Print
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.PlatformDeviceBridge
import com.example.ui.data.SettingsManager
import com.example.ui.data.UserSession
import com.example.ui.data.remote.CustomerDto
import com.example.ui.data.remote.KmpApiClient
import kotlinx.coroutines.launch

/**
 * Multiplatform CollectorDashboardScreen supporting access permissions by Area AND Address
 * (`allowed_areas` matching either `customer.area` or `customer.address`), billing collection,
 * invoice printing/sharing, and real-time Master Panel notifications.
 */
@Composable
fun CollectorDashboardScreen(
    onBack: () -> Unit,
    onOpenCustomerDetail: (CustomerDto) -> Unit
) {
    val isDark = MaterialTheme.colorScheme.background.luminance() < 0.5f
    val bgColor = if (isDark) Color(0xFF0A0A0A) else Color(0xFFF4F7FA)
    val cardBg = if (isDark) Color(0xFF181822) else Color.White
    val cardBorder = if (isDark) Color(0xFF252836) else Color(0xFFE0E5EC)
    val textMain = if (isDark) Color.White else Color(0xFF1A1A1A)
    val textSub = if (isDark) Color(0xFF9E9E9E) else Color(0xFF666666)
    val neonCyan = if (isDark) Color(0xFF00E5FF) else Color(0xFF0066FF)
    val goldAmber = Color(0xFFFFD700)

    val globalAnnouncements by SettingsManager.globalAnnouncementsFlow.collectAsState()
    var allCustomers by remember { mutableStateOf<List<CustomerDto>>(emptyList()) }
    var searchQuery by remember { mutableStateOf("") }
    var filterMode by remember { mutableStateOf("SEMUA") } // SEMUA, AREA, ALAMAT
    var selectedFilterValue by remember { mutableStateOf("") }
    val scope = rememberCoroutineScope()

    val allowedLocations = remember { UserSession.getCollectorAllowedLocations() }

    LaunchedEffect(Unit) {
        allCustomers = KmpApiClient.fetchCustomers()
    }

    // Apply collector access control based on allowed Area OR Address
    val accessibleCustomers = remember(allCustomers, allowedLocations) {
        if (allowedLocations.isEmpty()) {
            allCustomers
        } else {
            allCustomers.filter { cust ->
                allowedLocations.any { loc ->
                    cust.area.equals(loc, ignoreCase = true) ||
                        cust.address.equals(loc, ignoreCase = true) ||
                        cust.address.contains(loc, ignoreCase = true)
                }
            }
        }
    }

    val availableAddresses = remember(accessibleCustomers) {
        accessibleCustomers.map { it.address.trim() }.filter { it.isNotBlank() }.distinct().sorted()
    }
    val availableAreas = remember(accessibleCustomers) {
        accessibleCustomers.map { it.area.trim() }.filter { it.isNotBlank() }.distinct().sorted()
    }

    val filteredCustomers = remember(accessibleCustomers, searchQuery, filterMode, selectedFilterValue) {
        accessibleCustomers.filter { cust ->
            val matchesQuery = searchQuery.isBlank() ||
                cust.name.contains(searchQuery, ignoreCase = true) ||
                cust.address.contains(searchQuery, ignoreCase = true) ||
                cust.area.contains(searchQuery, ignoreCase = true)
            val matchesFilter = when (filterMode) {
                "AREA" -> selectedFilterValue.isBlank() || cust.area.equals(selectedFilterValue, ignoreCase = true)
                "ALAMAT" -> selectedFilterValue.isBlank() || cust.address.equals(selectedFilterValue, ignoreCase = true)
                else -> true
            }
            matchesQuery && matchesFilter
        }
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(bgColor)
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                IconButton(onClick = onBack) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Kembali", tint = textMain)
                }
                Column {
                    Text(
                        text = "Dashboard Kolektor Penagihan",
                        color = textMain,
                        fontWeight = FontWeight.ExtraBold,
                        fontSize = 18.sp
                    )
                    Text(
                        text = if (allowedLocations.isEmpty()) "Akses: Seluruh Area & Alamat"
                        else "Hak Akses Lokasi/Alamat: ${allowedLocations.joinToString(", ")}",
                        color = neonCyan,
                        fontSize = 11.sp
                    )
                }
            }
        }

        if (globalAnnouncements.isNotEmpty()) {
            item {
                Card(
                    shape = RoundedCornerShape(14.dp),
                    colors = CardDefaults.cardColors(containerColor = cardBg),
                    border = BorderStroke(1.dp, goldAmber.copy(alpha = 0.6f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            Icon(Icons.Default.Campaign, contentDescription = null, tint = goldAmber)
                            Text("Pemberitahuan Sistem & Master Panel", color = goldAmber, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                        }
                        globalAnnouncements.forEach { ann ->
                            Text("★ ${ann.title}: ${ann.message}", color = goldAmber, fontSize = 12.sp)
                        }
                    }
                }
            }
        }

        item {
            OutlinedTextField(
                value = searchQuery,
                onValueChange = { searchQuery = it },
                label = { Text("Cari Nama, Alamat, atau Area Pelanggan") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
        }

        item {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    text = "Filter Hak Akses berdasarkan Area / Alamat:",
                    color = textSub,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.SemiBold
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(
                        selected = filterMode == "SEMUA",
                        onClick = {
                            filterMode = "SEMUA"
                            selectedFilterValue = ""
                        },
                        label = { Text("Semua (${accessibleCustomers.size})") }
                    )
                    FilterChip(
                        selected = filterMode == "AREA",
                        onClick = {
                            filterMode = "AREA"
                            selectedFilterValue = availableAreas.firstOrNull() ?: ""
                        },
                        label = { Text("Per Area (${availableAreas.size})") }
                    )
                    FilterChip(
                        selected = filterMode == "ALAMAT",
                        onClick = {
                            filterMode = "ALAMAT"
                            selectedFilterValue = availableAddresses.firstOrNull() ?: ""
                        },
                        label = { Text("Per Alamat (${availableAddresses.size})") }
                    )
                }

                val activeList = when (filterMode) {
                    "AREA" -> availableAreas
                    "ALAMAT" -> availableAddresses
                    else -> emptyList()
                }
                if (activeList.isNotEmpty()) {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        activeList.take(4).forEach { opt ->
                            FilterChip(
                                selected = selectedFilterValue.equals(opt, ignoreCase = true),
                                onClick = { selectedFilterValue = opt },
                                label = { Text(opt, fontSize = 11.sp) }
                            )
                        }
                    }
                }
            }
        }

        items(filteredCustomers) { cust ->
            val isPaid = cust.status.equals("Lunas", ignoreCase = true)
            Card(
                shape = RoundedCornerShape(14.dp),
                colors = CardDefaults.cardColors(containerColor = cardBg),
                border = BorderStroke(1.dp, cardBorder),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(text = cust.name, color = textMain, fontWeight = FontWeight.Bold, fontSize = 15.sp)
                            Text(
                                text = "Alamat: ${cust.address.ifBlank { "-" }} • Area: ${cust.area.ifBlank { "-" }}",
                                color = textSub,
                                fontSize = 12.sp
                            )
                            Text(
                                text = "Paket: ${cust.packageName} • Tagihan: Rp ${cust.price}",
                                color = neonCyan,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold
                            )
                        }
                        Surface(
                            color = if (isPaid) Color(0xFF00E676).copy(alpha = 0.15f) else Color(0xFFFF5252).copy(alpha = 0.15f),
                            shape = RoundedCornerShape(8.dp)
                        ) {
                            Text(
                                text = if (isPaid) "LUNAS" else "BELUM BAYAR",
                                color = if (isPaid) Color(0xFF00E676) else Color(0xFFFF5252),
                                fontWeight = FontWeight.Bold,
                                fontSize = 11.sp,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp)
                            )
                        }
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        OutlinedButton(
                            onClick = { onOpenCustomerDetail(cust) },
                            shape = RoundedCornerShape(8.dp),
                            modifier = Modifier.weight(1f)
                        ) {
                            Icon(Icons.Default.LocationOn, contentDescription = null, tint = neonCyan)
                            Spacer(modifier = Modifier.padding(2.dp))
                            Text("Detail & Peta", fontSize = 12.sp)
                        }
                        if (!isPaid) {
                            Button(
                                onClick = {
                                    scope.launch {
                                        val ok = KmpApiClient.payCustomerBilling(cust.id, cust.price)
                                        if (ok) {
                                            allCustomers = allCustomers.map {
                                                if (it.id == cust.id) it.copy(status = "Lunas") else it
                                            }
                                        }
                                    }
                                },
                                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF00C853)),
                                shape = RoundedCornerShape(8.dp),
                                modifier = Modifier.weight(1f)
                            ) {
                                Icon(Icons.Default.CheckCircle, contentDescription = null, tint = Color.White)
                                Spacer(modifier = Modifier.padding(2.dp))
                                Text("Terima Bayar", color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                            }
                        } else {
                            OutlinedButton(
                                onClick = {
                                    val invoice = """
                                        ${SettingsManager.companyName}
                                        ${SettingsManager.companyAddress}
                                        -------------------------------
                                        Pelanggan : ${cust.name}
                                        Alamat    : ${cust.address}
                                        Paket     : ${cust.packageName}
                                        Nominal   : Rp ${cust.price}
                                        Status    : ${SettingsManager.invoiceFooter}
                                        -------------------------------
                                        ${SettingsManager.supportBy}
                                    """.trimIndent()
                                    PlatformDeviceBridge.shareOrPrintInvoice("Struk ${cust.name}", invoice)
                                },
                                shape = RoundedCornerShape(8.dp),
                                modifier = Modifier.weight(1f)
                            ) {
                                Icon(Icons.Default.Print, contentDescription = null, tint = neonCyan)
                                Spacer(modifier = Modifier.padding(2.dp))
                                Text("Cetak / Bagikan", fontSize = 12.sp)
                            }
                        }
                    }
                }
            }
        }
    }
}
