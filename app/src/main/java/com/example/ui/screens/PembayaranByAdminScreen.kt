package com.example.ui.screens

import androidx.compose.animation.*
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
import androidx.compose.material.icons.filled.ArrowDropDown
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.DateRange
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Place
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.ui.data.AdminUser
import com.example.ui.data.UserRole
import com.example.ui.data.UserSession
import com.example.ui.data.remote.ApiClient
import com.example.ui.screens.Area
import kotlinx.coroutines.launch

data class PembayaranData(
    val id: String,
    val name: String,
    val initial: String,
    val initialBg: Color,
    val phone: String,
    val payDate: String,
    val payMonth: String,
    val payYear: Int = 0,
    val amountVal: Double,
    val amountFormatted: String,
    val area: String,
    val adminName: String,
    val address: String = ""
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PembayaranByAdminScreen(
    onBack: () -> Unit,
    filterAdminName: String? = null,
    fromCollector: Boolean = false
) {
    val isDark = MaterialTheme.colorScheme.background.luminance() < 0.5f
    val bgMain = if (isDark) Color(0xFF0A0A0C) else Color(0xFFF1F5F9)
    val cardBg = if (isDark) Color(0xFF16161F) else Color(0xFFFFFFFF)
    val headerBg = if (isDark) Color(0xFF1E1E2A) else Color(0xFFE2E8F0)
    val textMain = if (isDark) Color(0xFFFFFFFF) else Color(0xFF0F172A)
    val textSecondary = if (isDark) Color(0xFFA0A0C0) else Color(0xFF475569)
    val primaryColor = if (isDark) Color(0xFF00E5FF) else Color(0xFF0265DC)
    val accentYellow = Color(0xFFFFC107)
    val accentGreen = Color(0xFF4CAF50)

    val currentUser by UserSession.currentUser.collectAsState()
    val isCollector = fromCollector || currentUser?.role == UserRole.COLLECTOR

    val relatedAdminName = remember(filterAdminName, currentUser) {
        filterAdminName?.takeIf { it.isNotBlank() }
            ?: currentUser?.name?.takeIf { it.isNotBlank() }
            ?: currentUser?.username?.takeIf { it.isNotBlank() }
            ?: "Admin"
    }
    val relatedAdminUsername = remember(currentUser) {
        currentUser?.username.orEmpty()
    }

    var rtcCurrentMonthName by remember { mutableStateOf(com.example.ui.util.RtcTimeManager.currentIndoMonth()) }
    var currentYear by remember { mutableIntStateOf(com.example.ui.util.RtcTimeManager.currentYearInt()) }

    var realData by remember { mutableStateOf<List<PembayaranData>>(emptyList()) }
    var registeredAdmins by remember { mutableStateOf<List<String>>(emptyList()) }
    var registeredAreas by remember { mutableStateOf<List<String>>(emptyList()) }
    var rawAreaList by remember { mutableStateOf<List<Area>>(emptyList()) }
    
    var isLoading by remember { mutableStateOf(false) }
    val coroutineScope = rememberCoroutineScope()

    var selectedBulan by remember { mutableStateOf(rtcCurrentMonthName) }

    LaunchedEffect(Unit) {
        while (true) {
            val latestMonth = com.example.ui.util.RtcTimeManager.currentIndoMonth()
            val latestYear = com.example.ui.util.RtcTimeManager.currentYearInt()
            if (latestMonth != rtcCurrentMonthName || latestYear != currentYear) {
                if (selectedBulan == rtcCurrentMonthName) {
                    selectedBulan = latestMonth
                }
                rtcCurrentMonthName = latestMonth
                currentYear = latestYear
            }
            kotlinx.coroutines.delay(1000)
        }
    }

    fun loadData(targetMonth: String = selectedBulan) {
        coroutineScope.launch {
            try {
                isLoading = true
                val payments = ApiClient.apiService.getPembayaranHistory(month = targetMonth, year = currentYear.toString())
                
                // Fetch registered admins and areas
                val admins = try { ApiClient.apiService.getAdmins() } catch (e: Exception) { emptyList() }
                val areas = try { ApiClient.apiService.getAreas() } catch (e: Exception) { emptyList() }
                
                rawAreaList = areas
                UserSession.cachedAreas = areas
                registeredAdmins = admins.map { it.name }.distinct()
                registeredAreas = areas.map { it.name }.distinct()

                realData = payments.map { item ->
                    val cName = item.customer_name ?: "Unknown"
                    val initials = cName.split(" ").filter { it.isNotEmpty() }.take(2).map { it.take(1) }.joinToString("").uppercase()
                    val rColor = when (initials.hashCode() % 5) {
                        0 -> Color(0xFFD1C4E9)
                        1 -> Color(0xFFB3E5FC)
                        2 -> Color(0xFFC8E6C9)
                        3 -> Color(0xFFFFCC80)
                        else -> Color(0xFFFFCDD2)
                    }
                    val itemYear = item.tahun ?: (item.created_at?.take(4)?.toIntOrNull() ?: currentYear)
                    PembayaranData(
                        id = item.id,
                        name = cName,
                        initial = if (initials.isNotEmpty()) initials else "U",
                        initialBg = rColor,
                        phone = item.phone ?: "-",
                        payDate = item.created_at?.take(10) ?: "",
                        payMonth = item.bulan?.takeIf { it.isNotBlank() } ?: targetMonth,
                        payYear = itemYear,
                        amountVal = item.amount ?: 0.0,
                        amountFormatted = "Rp. ${String.format("%,d", (item.amount ?: 0.0).toLong()).replace(",", ".")}",
                        area = item.customer_area?.takeIf { it.isNotBlank() } ?: item.area ?: "-",
                        adminName = item.admin_name ?: "Unknown",
                        address = item.customer_address?.takeIf { it.isNotBlank() } ?: item.area ?: ""
                    )
                }
            } catch (e: Exception) {
                e.printStackTrace()
            } finally {
                isLoading = false
            }
        }
    }

    LaunchedEffect(selectedBulan) {
        loadData(selectedBulan)
    }

    // Resolving areas based on rights of the Collector / Admin
    val allowedAreaNames by remember(currentUser, registeredAreas, rawAreaList, isCollector) {
        derivedStateOf {
            val user = currentUser
            if (!isCollector || user == null) {
                registeredAreas
            } else {
                val userAreaId = user.area_id?.trim()
                if (userAreaId.isNullOrBlank() || userAreaId.equals("semua", ignoreCase = true)) {
                    registeredAreas
                } else {
                    val allowedParts = userAreaId.split(",").map { it.trim() }.filter { it.isNotBlank() }
                    val names = allowedParts.map { part ->
                        rawAreaList.find { it.id.equals(part, ignoreCase = true) }?.name
                            ?: rawAreaList.find { it.name.equals(part, ignoreCase = true) }?.name
                            ?: part
                    }.distinct()
                    names.ifEmpty { registeredAreas }
                }
            }
        }
    }

    // Dynamic Filter Option Lists: Collector can ONLY see their own admin name and authorized areas
    val filterOptionsAdmin by remember(isCollector, relatedAdminName, registeredAdmins) {
        derivedStateOf {
            if (isCollector) {
                listOf(relatedAdminName)
            } else {
                listOf("Semua Admin") + registeredAdmins
            }
        }
    }

    val filterOptionsBulan = remember {
        listOf(
            "Januari", "Februari", "Maret", "April", "Mei", "Juni",
            "Juli", "Agustus", "September", "Oktober", "November", "Desember"
        )
    }

    val filterOptionsArea by remember(isCollector, allowedAreaNames, registeredAreas, realData) {
        derivedStateOf {
            if (isCollector) {
                if (allowedAreaNames.size > 1) {
                    listOf("Semua Area") + allowedAreaNames
                } else if (allowedAreaNames.isNotEmpty()) {
                    allowedAreaNames
                } else {
                    listOf("Semua Area")
                }
            } else {
                listOf("Semua Area") + (registeredAreas + realData.map { it.area }).distinct()
            }
        }
    }

    var selectedAdmin by remember(isCollector, relatedAdminName) {
        mutableStateOf(if (isCollector && relatedAdminName.isNotBlank()) relatedAdminName else "Semua Admin")
    }
    var selectedArea by remember(isCollector) { mutableStateOf("Semua Area") }

    LaunchedEffect(filterOptionsAdmin) {
        if (selectedAdmin !in filterOptionsAdmin && filterOptionsAdmin.isNotEmpty()) {
            selectedAdmin = filterOptionsAdmin.first()
        }
    }

    LaunchedEffect(filterOptionsArea) {
        if (selectedArea !in filterOptionsArea && filterOptionsArea.isNotEmpty()) {
            selectedArea = if (filterOptionsArea.contains("Semua Area")) "Semua Area" else filterOptionsArea.first()
        }
    }

    // Real-time Reactive Filtering with collector isolation and monthly cycle support
    val displayedData by remember(realData, selectedAdmin, selectedBulan, selectedArea, isCollector, allowedAreaNames, relatedAdminName, relatedAdminUsername) {
        derivedStateOf {
            realData.filter { item ->
                val matchAdmin = if (isCollector) {
                    item.adminName.trim().equals(relatedAdminName.trim(), ignoreCase = true) ||
                    (relatedAdminUsername.isNotBlank() && item.adminName.trim().equals(relatedAdminUsername.trim(), ignoreCase = true)) ||
                    (selectedAdmin.isNotBlank() && item.adminName.trim().equals(selectedAdmin.trim(), ignoreCase = true))
                } else {
                    selectedAdmin == "Semua Admin" || item.adminName.equals(selectedAdmin, ignoreCase = true)
                }

                val matchBulan = (selectedBulan == "Semua Bulan" || selectedBulan == "Bulan" || item.payMonth.equals(selectedBulan, ignoreCase = true))
                val matchYear = (selectedBulan == "Semua Bulan" || item.payYear == 0 || item.payYear == currentYear)
                
                val matchArea = if (isCollector) {
                    if (UserSession.isAddressAccessMode(currentUser)) {
                        val addrAllowed = UserSession.isAddressAllowed(item.address, currentUser)
                        addrAllowed && (selectedArea == "Semua Area" || item.area.equals(selectedArea, ignoreCase = true) || item.address.equals(selectedArea, ignoreCase = true))
                    } else if (selectedArea == "Semua Area") {
                        allowedAreaNames.isEmpty() ||
                        allowedAreaNames.any { it.equals(item.area, ignoreCase = true) } ||
                        UserSession.isAreaNameAllowed(item.area)
                    } else {
                        item.area.equals(selectedArea, ignoreCase = true)
                    }
                } else {
                    selectedArea == "Semua Area" || item.area.equals(selectedArea, ignoreCase = true)
                }

                matchAdmin && matchBulan && matchYear && matchArea
            }
        }
    }

    // Real-time Reactive Total Calculation
    val totalAmount by remember(displayedData) {
        derivedStateOf {
            displayedData.sumOf { it.amountVal }
        }
    }

    Scaffold(
        containerColor = bgMain,
        topBar = {
            TopAppBar(
                title = { 
                    Column {
                        Text(
                            text = if (isCollector) "Pembayaran by $relatedAdminName" else "Pembayaran by Admin", 
                            color = textMain, 
                            fontSize = 17.sp, 
                            fontWeight = FontWeight.Bold
                        )
                        if (isCollector) {
                            Text(
                                text = "Mode Kolektor • Khusus Akun Terkait",
                                color = primaryColor,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Medium
                            )
                        }
                    }
                },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Filled.ArrowBack, 
                            contentDescription = "Kembali", 
                            tint = textMain
                        )
                    }
                },
                actions = {
                    IconButton(onClick = { loadData() }) {
                        Icon(
                            imageVector = Icons.Default.Refresh, 
                            contentDescription = "Segarkan", 
                            tint = textMain
                        )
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
            // High-fidelity Filter Card (With collector restrictions applied)
            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(16.dp),
                shape = RoundedCornerShape(16.dp),
                colors = CardDefaults.cardColors(containerColor = cardBg),
                elevation = CardDefaults.cardElevation(defaultElevation = 2.dp)
            ) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = if (isCollector) "Filter Pembayaran Kolektor" else "Filter Laporan", 
                            color = textMain, 
                            fontSize = 14.sp, 
                            fontWeight = FontWeight.Bold
                        )
                        if (isCollector) {
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(6.dp))
                                    .background(primaryColor.copy(alpha = 0.15f))
                                    .padding(horizontal = 8.dp, vertical = 3.dp)
                            ) {
                                Text(
                                    text = "Akses Khusus",
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = primaryColor
                                )
                            }
                        }
                    }
                    
                    // Admin Dropdown - Only shows the related admin for Collector
                    CustomExposedDropdown(
                        label = if (isCollector) "Admin Penerima (Terkunci)" else "Admin Penerima",
                        selectedOption = selectedAdmin,
                        options = filterOptionsAdmin,
                        onOptionSelected = { selectedAdmin = it },
                        icon = Icons.Default.Person,
                        accentColor = primaryColor
                    )

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        // Dropdown Bulan
                        CustomExposedDropdown(
                            label = "Bulan",
                            selectedOption = selectedBulan,
                            options = filterOptionsBulan,
                            onOptionSelected = { selectedBulan = it },
                            icon = Icons.Default.DateRange,
                            accentColor = primaryColor,
                            modifier = Modifier.weight(1f)
                        )

                        // Dropdown Area - Only shows authorized areas for Collector
                        CustomExposedDropdown(
                            label = if (isCollector) "Hak Akses Area" else "Area",
                            selectedOption = selectedArea,
                            options = filterOptionsArea,
                            onOptionSelected = { selectedArea = it },
                            icon = Icons.Default.Place,
                            accentColor = primaryColor,
                            modifier = Modifier.weight(1f)
                        )
                    }
                }
            }

            // Dynamic Total Indicator Card
            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp),
                shape = RoundedCornerShape(16.dp),
                colors = CardDefaults.cardColors(
                    containerColor = if (isDark) Color(0xFF1E1E2F) else Color(0xFFE3F2FD)
                )
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(16.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column {
                        Text(
                            text = "Total Pembayaran Terfilter", 
                            color = textSecondary, 
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Medium
                        )
                        Spacer(modifier = Modifier.height(4.dp))
                        Text(
                            text = "Rp. ${String.format("%,d", totalAmount.toLong()).replace(",", ".")}", 
                            color = if (isDark) accentYellow else Color(0xFF0D47A1), 
                            fontSize = 20.sp, 
                            fontWeight = FontWeight.Bold
                        )
                    }
                    Box(
                        modifier = Modifier
                            .background(if (isDark) Color(0xFF33334D) else Color(0xFFBBDEFB), RoundedCornerShape(8.dp))
                            .padding(horizontal = 12.dp, vertical = 6.dp)
                    ) {
                        Text(
                            text = "${displayedData.size} Transaksi", 
                            color = if (isDark) Color.White else Color(0xFF0D47A1), 
                            fontSize = 12.sp, 
                            fontWeight = FontWeight.Bold
                        )
                    }
                }
            }

            Spacer(modifier = Modifier.height(8.dp))

            // Main Contents (Loading, Empty, or Beautiful Payments List)
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f)
            ) {
                if (isLoading) {
                    Box(
                        modifier = Modifier.fillMaxSize(),
                        contentAlignment = Alignment.Center
                    ) {
                        CircularProgressIndicator(color = primaryColor)
                    }
                } else if (displayedData.isEmpty()) {
                    Column(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(24.dp),
                        verticalArrangement = Arrangement.Center,
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        Icon(
                            imageVector = Icons.Default.Info, 
                            contentDescription = null, 
                            tint = textSecondary,
                            modifier = Modifier.size(48.dp)
                        )
                        Spacer(modifier = Modifier.height(12.dp))
                        Text(
                            text = "Tidak Ada Data Pembayaran", 
                            color = textMain, 
                            fontSize = 15.sp, 
                            fontWeight = FontWeight.Bold
                        )
                        Text(
                            text = "Tidak ditemukan data yang cocok dengan kriteria filter saat ini.", 
                            color = textSecondary, 
                            fontSize = 12.sp,
                            textAlign = TextAlign.Center,
                            modifier = Modifier.padding(horizontal = 24.dp)
                        )
                    }
                } else {
                    LazyColumn(
                        modifier = Modifier.fillMaxSize(),
                        contentPadding = PaddingValues(16.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        items(displayedData, key = { it.id }) { data ->
                            PembayaranItemCard(data, isDark, textMain, textSecondary, accentGreen)
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CustomExposedDropdown(
    label: String,
    selectedOption: String,
    options: List<String>,
    onOptionSelected: (String) -> Unit,
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    accentColor: Color,
    modifier: Modifier = Modifier
) {
    var expanded by remember { mutableStateOf(false) }

    ExposedDropdownMenuBox(
        expanded = expanded,
        onExpandedChange = { expanded = !expanded },
        modifier = modifier
    ) {
        OutlinedTextField(
            value = selectedOption,
            onValueChange = {},
            readOnly = true,
            label = { Text(label) },
            leadingIcon = { Icon(icon, contentDescription = null, tint = accentColor, modifier = Modifier.size(18.dp)) },
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = expanded) },
            colors = OutlinedTextFieldDefaults.colors(
                focusedBorderColor = accentColor,
                unfocusedBorderColor = MaterialTheme.colorScheme.outline.copy(alpha = 0.5f)
            ),
            shape = RoundedCornerShape(12.dp),
            modifier = Modifier
                .menuAnchor()
                .fillMaxWidth()
        )

        ExposedDropdownMenu(
            expanded = expanded,
            onDismissRequest = { expanded = false },
            modifier = Modifier.background(MaterialTheme.colorScheme.surface)
        ) {
            options.forEach { option ->
                DropdownMenuItem(
                    text = { 
                        Text(
                            text = option, 
                            fontWeight = if (option == selectedOption) FontWeight.Bold else FontWeight.Normal,
                            fontSize = 14.sp
                        ) 
                    },
                    onClick = {
                        onOptionSelected(option)
                        expanded = false
                    },
                    contentPadding = ExposedDropdownMenuDefaults.ItemContentPadding
                )
            }
        }
    }
}

@Composable
fun PembayaranItemCard(
    data: PembayaranData,
    isDark: Boolean,
    textMain: Color,
    textSecondary: Color,
    accentGreen: Color
) {
    Card(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(14.dp),
        colors = CardDefaults.cardColors(
            containerColor = if (isDark) Color(0xFF1E1E2A) else Color(0xFFFFFFFF)
        ),
        elevation = CardDefaults.cardElevation(defaultElevation = 1.dp)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(16.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Box(
                modifier = Modifier
                    .size(46.dp)
                    .clip(CircleShape)
                    .background(data.initialBg),
                contentAlignment = Alignment.Center
            ) {
                Text(
                    text = data.initial, 
                    color = Color(0xFF1E1E2A), 
                    fontSize = 18.sp, 
                    fontWeight = FontWeight.Bold
                )
            }

            Spacer(modifier = Modifier.width(14.dp))

            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = data.name, 
                    color = textMain, 
                    fontSize = 15.sp, 
                    fontWeight = FontWeight.Bold
                )
                Spacer(modifier = Modifier.height(2.dp))
                Text(
                    text = data.phone, 
                    color = textSecondary, 
                    fontSize = 12.sp
                )
                Spacer(modifier = Modifier.height(4.dp))
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    Box(
                        modifier = Modifier
                            .background(accentGreen.copy(alpha = 0.15f), RoundedCornerShape(4.dp))
                            .padding(horizontal = 6.dp, vertical = 2.dp)
                    ) {
                        Text(
                            text = data.payMonth, 
                            color = accentGreen, 
                            fontSize = 10.sp, 
                            fontWeight = FontWeight.Bold
                        )
                    }
                    Text(
                        text = "• ${data.payDate}", 
                        color = textSecondary, 
                        fontSize = 11.sp
                    )
                }
            }

            Column(horizontalAlignment = Alignment.End) {
                Text(
                    text = data.amountFormatted, 
                    color = textMain, 
                    fontSize = 14.sp, 
                    fontWeight = FontWeight.ExtraBold
                )
                Spacer(modifier = Modifier.height(4.dp))
                Text(
                    text = data.area, 
                    color = textSecondary, 
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Medium
                )
                Spacer(modifier = Modifier.height(2.dp))
                Box(
                    modifier = Modifier
                        .background(textSecondary.copy(alpha = 0.1f), RoundedCornerShape(4.dp))
                        .padding(horizontal = 6.dp, vertical = 2.dp)
                ) {
                    Text(
                        text = "By: ${data.adminName}", 
                        color = textMain, 
                        fontSize = 9.sp, 
                        fontWeight = FontWeight.SemiBold
                    )
                }
            }
        }
    }
}
