package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Save
import androidx.compose.material.icons.filled.Send
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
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
import com.example.ui.components.CustomerCoordinateMapCard
import com.example.ui.data.remote.CustomerDto
import com.example.ui.data.remote.KmpApiClient
import com.example.ui.data.remote.MapCoordinatesRequest
import kotlinx.coroutines.launch

@Composable
fun CustomerListScreen(
    onBack: () -> Unit,
    onAddCustomer: () -> Unit,
    onSelectCustomer: (CustomerDto) -> Unit
) {
    val isDark = MaterialTheme.colorScheme.background.luminance() < 0.5f
    val bgColor = if (isDark) Color(0xFF0A0A0A) else Color(0xFFF4F7FA)
    val cardBg = if (isDark) Color(0xFF181822) else Color.White
    val cardBorder = if (isDark) Color(0xFF252836) else Color(0xFFE0E5EC)
    val textMain = if (isDark) Color.White else Color(0xFF1A1A1A)
    val textSub = if (isDark) Color(0xFF9E9E9E) else Color(0xFF666666)
    val neonCyan = if (isDark) Color(0xFF00E5FF) else Color(0xFF0066FF)

    var customers by remember { mutableStateOf<List<CustomerDto>>(emptyList()) }
    var searchQuery by remember { mutableStateOf("") }
    var connectionFilter by remember { mutableStateOf("ALL") } // ALL, PPPOE, STATIC

    LaunchedEffect(Unit) {
        customers = KmpApiClient.fetchCustomers()
    }

    val filtered = remember(customers, searchQuery, connectionFilter) {
        customers.filter { c ->
            val qMatch = searchQuery.isBlank() ||
                c.name.contains(searchQuery, ignoreCase = true) ||
                c.address.contains(searchQuery, ignoreCase = true) ||
                c.pppoeUser.contains(searchQuery, ignoreCase = true) ||
                c.staticIp.contains(searchQuery, ignoreCase = true)
            val typeMatch = when (connectionFilter) {
                "PPPOE" -> !c.connectionType.equals("STATIC", ignoreCase = true)
                "STATIC" -> c.connectionType.equals("STATIC", ignoreCase = true)
                else -> true
            }
            qMatch && typeMatch
        }
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(bgColor)
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Kembali", tint = textMain)
                    }
                    Column {
                        Text("Data Pelanggan", color = textMain, fontWeight = FontWeight.ExtraBold, fontSize = 18.sp)
                        Text("Dukungan PPPoE, RADIUS & Non-PPPoE (Static IP)", color = neonCyan, fontSize = 11.sp)
                    }
                }
                Button(
                    onClick = onAddCustomer,
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF00C853)),
                    shape = RoundedCornerShape(10.dp)
                ) {
                    Icon(Icons.Default.Add, contentDescription = "Tambah", tint = Color.White)
                    Text("Tambah", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                }
            }
        }

        item {
            OutlinedTextField(
                value = searchQuery,
                onValueChange = { searchQuery = it },
                label = { Text("Cari Nama, Alamat, PPPoE, atau IP Statis") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
        }

        item {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(
                    selected = connectionFilter == "ALL",
                    onClick = { connectionFilter = "ALL" },
                    label = { Text("Semua (${customers.size})") }
                )
                FilterChip(
                    selected = connectionFilter == "PPPOE",
                    onClick = { connectionFilter = "PPPOE" },
                    label = { Text("PPPoE / RADIUS") }
                )
                FilterChip(
                    selected = connectionFilter == "STATIC",
                    onClick = { connectionFilter = "STATIC" },
                    label = { Text("Non-PPPoE (Static IP)") }
                )
            }
        }

        items(filtered) { cust ->
            val isStatic = cust.connectionType.equals("STATIC", ignoreCase = true)
            Card(
                shape = RoundedCornerShape(14.dp),
                colors = CardDefaults.cardColors(containerColor = cardBg),
                border = BorderStroke(1.dp, cardBorder),
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable { onSelectCustomer(cust) }
            ) {
                Row(
                    modifier = Modifier.padding(14.dp).fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(text = cust.name, color = textMain, fontWeight = FontWeight.Bold, fontSize = 15.sp)
                        Text(
                            text = if (isStatic) "Static IP: ${cust.staticIp.ifBlank { "-" }} • Queue: ${cust.pppoeUser.ifBlank { "-" }}"
                            else "PPPoE Secret: ${cust.pppoeUser.ifBlank { "-" }}",
                            color = neonCyan,
                            fontSize = 12.sp
                        )
                        Text(
                            text = "${cust.area} • ${cust.address} • Rp ${cust.price}",
                            color = textSub,
                            fontSize = 11.sp
                        )
                    }
                    Surface(
                        color = if (isStatic) Color(0xFF9D00FF).copy(alpha = 0.16f) else neonCyan.copy(alpha = 0.14f),
                        shape = RoundedCornerShape(8.dp)
                    ) {
                        Text(
                            text = if (isStatic) "STATIC IP" else "PPPoE",
                            color = if (isStatic) Color(0xFFD05CE3) else neonCyan,
                            fontWeight = FontWeight.Bold,
                            fontSize = 10.sp,
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                        )
                    }
                }
            }
        }
    }
}

/**
 * CustomerDetailScreen with Tap-to-Expand map (`tapToExpand = true, readOnly = true, showGpsButton = false, showSaveButton = false`).
 */
@Composable
fun CustomerDetailScreen(
    customer: CustomerDto,
    onBack: () -> Unit,
    onEditCustomer: (CustomerDto) -> Unit
) {
    val isDark = MaterialTheme.colorScheme.background.luminance() < 0.5f
    val bgColor = if (isDark) Color(0xFF0A0A0A) else Color(0xFFF4F7FA)
    val cardBg = if (isDark) Color(0xFF181822) else Color.White
    val cardBorder = if (isDark) Color(0xFF252836) else Color(0xFFE0E5EC)
    val textMain = if (isDark) Color.White else Color(0xFF1A1A1A)
    val textSub = if (isDark) Color(0xFF9E9E9E) else Color(0xFF666666)
    val neonCyan = if (isDark) Color(0xFF00E5FF) else Color(0xFF0066FF)

    val isStatic = customer.connectionType.equals("STATIC", ignoreCase = true)

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(bgColor)
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Kembali", tint = textMain)
                    }
                    Column {
                        Text(
                            text = customer.name,
                            color = textMain,
                            fontWeight = FontWeight.ExtraBold,
                            fontSize = 18.sp
                        )
                        Text(
                            text = if (isStatic) "Pelanggan Non-PPPoE (Static IP)" else "Pelanggan PPPoE / RADIUS",
                            color = neonCyan,
                            fontSize = 12.sp
                        )
                    }
                }
                Button(
                    onClick = { onEditCustomer(customer) },
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF9D00FF)),
                    shape = RoundedCornerShape(10.dp)
                ) {
                    Icon(Icons.Default.Edit, contentDescription = "Edit", tint = Color.White)
                    Spacer(modifier = Modifier.padding(2.dp))
                    Text("Edit Pelanggan", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                }
            }
        }

        item {
            Card(
                shape = RoundedCornerShape(16.dp),
                colors = CardDefaults.cardColors(containerColor = cardBg),
                border = BorderStroke(1.dp, cardBorder),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    DetailInfoRow("Nama Pelanggan", customer.name, textMain, textSub)
                    HorizontalDivider(color = cardBorder)
                    DetailInfoRow("No. Telepon / WA", customer.phone.ifBlank { "-" }, textMain, textSub)
                    HorizontalDivider(color = cardBorder)
                    DetailInfoRow("Area / Router", customer.area.ifBlank { "-" }, textMain, textSub)
                    HorizontalDivider(color = cardBorder)
                    DetailInfoRow("Alamat", customer.address.ifBlank { "-" }, textMain, textSub)
                    HorizontalDivider(color = cardBorder)
                    DetailInfoRow("Tipe Koneksi", if (isStatic) "Non-PPPoE (Static IP)" else "PPPoE / RADIUS", textMain, textSub)
                    HorizontalDivider(color = cardBorder)
                    if (isStatic) {
                        DetailInfoRow("Alamat IP Statis", customer.staticIp.ifBlank { "-" }, textMain, textSub)
                        HorizontalDivider(color = cardBorder)
                        DetailInfoRow("Simple Queue", customer.pppoeUser.ifBlank { "-" }, textMain, textSub)
                    } else {
                        DetailInfoRow("Username PPPoE", customer.pppoeUser.ifBlank { "-" }, textMain, textSub)
                    }
                    HorizontalDivider(color = cardBorder)
                    DetailInfoRow("Paket & Tagihan", "${customer.packageName} (Rp ${customer.price})", textMain, textSub)
                    HorizontalDivider(color = cardBorder)
                    DetailInfoRow(
                        "Titik Koordinat",
                        if (customer.latitude.isNotBlank() && customer.longitude.isNotBlank()) "${customer.latitude}, ${customer.longitude}"
                        else "Belum diatur",
                        textMain,
                        textSub
                    )
                }
            }
        }

        // Tap-to-Expand Map on CustomerDetailScreen (readOnly = true, no GPS or Save buttons)
        item {
            CustomerCoordinateMapCard(
                latitude = customer.latitude,
                longitude = customer.longitude,
                onCoordinatesChange = { _, _ -> },
                isDark = isDark,
                customerName = customer.name.ifBlank { "Pelanggan" },
                tapToExpand = true,
                readOnly = true,
                showGpsButton = false,
                showSaveButton = false
            )
        }

        item {
            OutlinedButton(
                onClick = {
                    PlatformDeviceBridge.openWhatsApp(
                        phone = customer.phone,
                        message = "Halo ${customer.name}, berikut informasi layanan internet ${customer.packageName} Anda."
                    )
                },
                shape = RoundedCornerShape(10.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Icon(Icons.Default.Send, contentDescription = null, tint = Color(0xFF00E676))
                Spacer(modifier = Modifier.padding(4.dp))
                Text("Hubungi Pelanggan via WhatsApp", color = textMain, fontWeight = FontWeight.Bold)
            }
        }
    }
}

/**
 * AddCustomerScreen (no GPS/Save buttons on map card) and EditCustomerScreen (shows Lokasi GPS & Simpan Titik buttons on map card).
 */
@Composable
fun AddOrEditCustomerScreen(
    initialCustomer: CustomerDto?,
    onBack: () -> Unit,
    onSaved: (CustomerDto) -> Unit
) {
    val isEdit = initialCustomer != null
    val isDark = MaterialTheme.colorScheme.background.luminance() < 0.5f
    val bgColor = if (isDark) Color(0xFF0A0A0A) else Color(0xFFF4F7FA)
    val cardBg = if (isDark) Color(0xFF181822) else Color.White
    val cardBorder = if (isDark) Color(0xFF252836) else Color(0xFFE0E5EC)
    val textMain = if (isDark) Color.White else Color(0xFF1A1A1A)
    val neonCyan = if (isDark) Color(0xFF00E5FF) else Color(0xFF0066FF)

    var name by remember { mutableStateOf(initialCustomer?.name ?: "") }
    var phone by remember { mutableStateOf(initialCustomer?.phone ?: "") }
    var address by remember { mutableStateOf(initialCustomer?.address ?: "") }
    var area by remember { mutableStateOf(initialCustomer?.area ?: "") }
    var packageName by remember { mutableStateOf(initialCustomer?.packageName ?: "") }
    var price by remember { mutableStateOf(initialCustomer?.price ?: "150000") }
    var connectionType by remember { mutableStateOf(initialCustomer?.connectionType ?: "PPPOE") }
    var pppoeUser by remember { mutableStateOf(initialCustomer?.pppoeUser ?: "") }
    var staticIp by remember { mutableStateOf(initialCustomer?.staticIp ?: "") }
    var snModem by remember { mutableStateOf(initialCustomer?.snModem ?: "") }
    var latitude by remember { mutableStateOf(initialCustomer?.latitude ?: "") }
    var longitude by remember { mutableStateOf(initialCustomer?.longitude ?: "") }

    var isSavingCoordinates by remember { mutableStateOf(false) }
    var isSavingCustomer by remember { mutableStateOf(false) }
    var feedbackBanner by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(bgColor)
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = onBack) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Kembali", tint = textMain)
                }
                Column {
                    Text(
                        text = if (isEdit) "Edit Data Pelanggan" else "Input Data Pelanggan Baru",
                        color = textMain,
                        fontWeight = FontWeight.ExtraBold,
                        fontSize = 18.sp
                    )
                    Text(
                        text = "Mendukung Pelanggan PPPoE / RADIUS & Non-PPPoE (Static IP)",
                        color = neonCyan,
                        fontSize = 11.sp
                    )
                }
            }
        }

        if (!feedbackBanner.isNullOrBlank()) {
            item {
                Surface(
                    color = Color(0xFF00E676).copy(alpha = 0.16f),
                    shape = RoundedCornerShape(10.dp),
                    border = BorderStroke(1.dp, Color(0xFF00E676).copy(alpha = 0.45f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = feedbackBanner ?: "",
                        color = Color(0xFF00E676),
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.padding(12.dp)
                    )
                }
            }
        }

        item {
            Card(
                shape = RoundedCornerShape(16.dp),
                colors = CardDefaults.cardColors(containerColor = cardBg),
                border = BorderStroke(1.dp, cardBorder),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(
                            selected = connectionType == "PPPOE",
                            onClick = { connectionType = "PPPOE" },
                            label = { Text("PPPoE / RADIUS") }
                        )
                        FilterChip(
                            selected = connectionType == "STATIC",
                            onClick = { connectionType = "STATIC" },
                            label = { Text("Non-PPPoE (Static IP)") }
                        )
                    }

                    OutlinedTextField(
                        value = name,
                        onValueChange = { name = it },
                        label = { Text("Nama Lengkap Pelanggan") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = phone,
                        onValueChange = { phone = it },
                        label = { Text("No. WhatsApp / Telepon") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = area,
                        onValueChange = { area = it },
                        label = { Text("Area / Router") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = address,
                        onValueChange = { address = it },
                        label = { Text("Alamat Lengkap") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    if (connectionType == "STATIC") {
                        OutlinedTextField(
                            value = staticIp,
                            onValueChange = { staticIp = it },
                            label = { Text("Alamat IP Statis (Contoh: 192.168.10.25)") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                        OutlinedTextField(
                            value = pppoeUser,
                            onValueChange = { pppoeUser = it },
                            label = { Text("Nama Simple Queue MikroTik") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                    } else {
                        OutlinedTextField(
                            value = pppoeUser,
                            onValueChange = { pppoeUser = it },
                            label = { Text("Username Secret PPPoE / RADIUS") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                    }
                    OutlinedTextField(
                        value = packageName,
                        onValueChange = { packageName = it },
                        label = { Text("Nama Paket Internet") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = price,
                        onValueChange = { price = it },
                        label = { Text("Harga Tagihan Bulanan (Rp)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = snModem,
                        onValueChange = { snModem = it },
                        label = { Text("SN Modem (Opsional)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            }
        }

        // Coordinate Map Card:
        // - In EditCustomerScreen (isEdit == true): showGpsButton = true, showSaveButton = true
        // - In AddCustomerScreen (isEdit == false): showGpsButton = false, showSaveButton = false
        item {
            CustomerCoordinateMapCard(
                latitude = latitude,
                longitude = longitude,
                onCoordinatesChange = { lat, lng ->
                    latitude = lat
                    longitude = lng
                },
                isDark = isDark,
                customerName = name.ifBlank { "Pelanggan" },
                tapToExpand = false,
                readOnly = false,
                showGpsButton = isEdit,
                showSaveButton = isEdit,
                isSaving = isSavingCoordinates,
                onSaveClick = if (isEdit) {
                    {
                        val custId = initialCustomer?.id ?: ""
                        if (custId.isNotBlank()) {
                            scope.launch {
                                isSavingCoordinates = true
                                val ok = KmpApiClient.updateMapCoordinates(
                                    MapCoordinatesRequest(
                                        entityType = "CUSTOMER",
                                        id = custId,
                                        latitude = latitude.trim(),
                                        longitude = longitude.trim()
                                    )
                                )
                                isSavingCoordinates = false
                                feedbackBanner = if (ok) "Titik koordinat pelanggan berhasil disimpan!" else "Gagal menyimpan titik koordinat."
                            }
                        }
                    }
                } else null
            )
        }

        item {
            Button(
                onClick = {
                    if (name.isBlank()) return@Button
                    scope.launch {
                        isSavingCustomer = true
                        val updatedDto = (initialCustomer ?: CustomerDto()).copy(
                            name = name.trim(),
                            phone = phone.trim(),
                            address = address.trim(),
                            area = area.trim(),
                            packageName = packageName.trim(),
                            price = price.trim(),
                            connectionType = connectionType,
                            pppoeUser = pppoeUser.trim(),
                            staticIp = staticIp.trim(),
                            snModem = snModem.trim(),
                            latitude = latitude.trim(),
                            longitude = longitude.trim()
                        )
                        KmpApiClient.saveCustomer(updatedDto, isEdit = isEdit)
                        isSavingCustomer = false
                        onSaved(updatedDto)
                    }
                },
                enabled = !isSavingCustomer && name.isNotBlank(),
                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF9D00FF)),
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth().height(48.dp)
            ) {
                Icon(Icons.Default.Save, contentDescription = null, tint = Color.White)
                Spacer(modifier = Modifier.padding(4.dp))
                Text(
                    text = if (isSavingCustomer) "Menyimpan..." else if (isEdit) "Simpan Perubahan Pelanggan" else "Simpan Pelanggan Baru",
                    color = Color.White,
                    fontWeight = FontWeight.Bold
                )
            }
        }
    }
}

@Composable
private fun DetailInfoRow(
    label: String,
    value: String,
    textMain: Color,
    textSub: Color
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(text = label, color = textSub, fontSize = 12.sp)
        Text(text = value, color = textMain, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
    }
}
