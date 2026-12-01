package com.example.ui.screens
import kotlinx.coroutines.launch

import androidx.compose.foundation.background
import androidx.compose.foundation.border

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import android.widget.Toast
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import com.example.ui.data.UserSession
import com.example.ui.data.UserRole
import androidx.lifecycle.viewmodel.compose.viewModel

@Composable
fun DashboardScreen(
    onNavigateToCustomers: () -> Unit,
    onNavigateToBilling: () -> Unit,
    onNavigateToMikrotik: () -> Unit,
    onNavigateToPackages: () -> Unit,
    onNavigateToArea: () -> Unit,
    onNavigateToAcs: () -> Unit,
    onNavigateToQueue: () -> Unit,
    onNavigateToPembukuan: () -> Unit,
    onNavigateToStockBarang: () -> Unit,
    onNavigateToSetting: () -> Unit,
    onNavigateToJaringan: () -> Unit,
    onNavigateToProfile: () -> Unit,
    onNavigateToGangguan: () -> Unit,
    onNavigateToInfoTenant: () -> Unit = {},
    onNavigateToMap: () -> Unit = {},
    onNavigateToCloudNetwork: () -> Unit = onNavigateToMap,
    viewModel: DashboardViewModel = viewModel()
) {
    val uiState by viewModel.uiState.collectAsState()
    val currentUser by UserSession.currentUser.collectAsState()

    
    val mContext = LocalContext.current
    val coroutineScope = rememberCoroutineScope()
    var rtcCurrentMonth by remember { mutableStateOf(com.example.ui.util.RtcTimeManager.currentIndoMonth()) }
    var rtcCurrentYear by remember { mutableStateOf(com.example.ui.util.RtcTimeManager.currentYearString()) }
    var selectedMonth by remember { mutableStateOf(rtcCurrentMonth) }
    var selectedYear by remember { mutableStateOf(rtcCurrentYear) }
    var expandedMonth by remember { mutableStateOf(false) }
    var expandedYear by remember { mutableStateOf(false) }
    
    var allowedAreas by remember { mutableStateOf<List<com.example.ui.screens.Area>>(emptyList()) }
    
    val db = remember { com.example.ui.data.local.AppDatabase.getDatabase(mContext) }
    val listGangguan by db.gangguanDao().getAllGangguan().collectAsState(initial = emptyList())
    val hasUnreadGangguan = remember(listGangguan, com.example.ui.data.SettingsManager.lastSeenGangguanId) {
        listGangguan.any { it.id > com.example.ui.data.SettingsManager.lastSeenGangguanId }
    }
    
    var currentDateTime by remember { mutableStateOf(com.example.ui.util.RtcTimeManager.formatFullRealtimeClock()) }
    LaunchedEffect(Unit) {
        while (true) {
            currentDateTime = com.example.ui.util.RtcTimeManager.formatFullRealtimeClock()
            val latestMonth = com.example.ui.util.RtcTimeManager.currentIndoMonth()
            val latestYear = com.example.ui.util.RtcTimeManager.currentYearString()
            if (latestMonth != rtcCurrentMonth || latestYear != rtcCurrentYear) {
                if (selectedMonth == rtcCurrentMonth && selectedYear == rtcCurrentYear) {
                    selectedMonth = latestMonth
                    selectedYear = latestYear
                }
                rtcCurrentMonth = latestMonth
                rtcCurrentYear = latestYear
            }
            kotlinx.coroutines.delay(1000)
        }
    }
    
    LaunchedEffect(Unit) {
        coroutineScope.launch {
            try {
                val fetchedAreas = com.example.ui.data.UserSession.getOrFetchAreas()
                allowedAreas = fetchedAreas.filter { it.routerIp.isNotEmpty() && com.example.ui.data.UserSession.isAreaIdAllowed(it.id) }
            } catch (e: Exception) {
                // Ignore silent fail
            }
        }
        coroutineScope.launch {
            if (!UserSession.hasCheckedForUpdate) {
                UserSession.hasCheckedForUpdate = true
                try {
                    val currentVersion = com.example.ui.data.SettingsManager.getEffectiveAppVersion(mContext)
                    val api = com.example.data.GithubApiService.create()
                    val release = api.getLatestRelease("evoryan", "AKBAR-MEDIA")
                    if (isVersionNewer(release.tag_name, currentVersion)) {
                        android.widget.Toast.makeText(mContext, "Update baru (${release.tag_name}) tersedia: ${release.name}", android.widget.Toast.LENGTH_LONG).show()
                    }
                } catch (e: Exception) {
                    // Ignore silent fail
                }
            }
        }

        coroutineScope.launch {
            while (true) {
                try {
                    com.example.ui.data.SettingsManager.syncSettingsFromRemote(mContext)
                } catch (e: Exception) {
                    // Ignore silent fail
                }
                kotlinx.coroutines.delay(8000) // Sync & check announcements every 8 seconds
            }
        }

        viewModel.fetchDashboardSummary()
    }

    val months = com.example.ui.util.RtcTimeManager.INDO_MONTHS
    val years = remember(rtcCurrentYear) { com.example.ui.util.RtcTimeManager.getSelectableYears() }

    val bgMain = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFF0A0A0A) else androidx.compose.ui.graphics.Color(0xFFF1F5F9)
    val headerBg = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFF1F0216) else androidx.compose.ui.graphics.Color(0xFFE2E8F0)
    val textMain = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFFFFFFF) else androidx.compose.ui.graphics.Color(0xFF0F172A)
    val primaryBg = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFF00FFFF) else androidx.compose.ui.graphics.Color(0xFF0265DC)
    val textSecondary = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFAAAAAA) else androidx.compose.ui.graphics.Color(0xFF475569)
    val cardBg = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFF11111A) else androidx.compose.ui.graphics.Color(0xFFFFFFFF)
    val cardBorder = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFF333333) else androidx.compose.ui.graphics.Color(0xFFCBD5E1)
    val gridSuccessBg = Color(0xFF00FF4D).copy(alpha = 0.1f)
    val gridSuccessBorder = Color(0xFF00FF4D).copy(alpha = 0.3f)
    val iconSuccess = Color(0xFF00FF4D)
    val gridErrorBg = Color(0xFFFF003C).copy(alpha = 0.1f)
    val gridErrorBorder = Color(0xFFFF003C).copy(alpha = 0.3f)
    val iconError = Color(0xFFFF003C)
    val textErrorPrimary = Color(0xFFFF003C)
    val textErrorSecondary = Color(0xFFFF003C).copy(alpha = 0.7f)

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(bgMain)
            .statusBarsPadding()
            .padding(top = 16.dp, start = 16.dp, end = 16.dp)
            .verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        // Header
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(bottom = 8.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column {
                val mContext = LocalContext.current
                val coroutineScope = rememberCoroutineScope()
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(com.example.ui.data.SettingsManager.companyName, fontWeight = FontWeight.Bold, fontSize = 28.sp, color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFFFFFFF) else androidx.compose.ui.graphics.Color(0xFF1A1A1A))
                    Spacer(modifier = Modifier.width(8.dp))
                    IconButton(onClick = { 
                        com.example.ui.data.SettingsManager.syncSettingsFromRemote(mContext)
                        viewModel.fetchDashboardSummary()
                        Toast.makeText(mContext, "Refreshing data...", Toast.LENGTH_SHORT).show()
                    }, modifier = Modifier.size(24.dp)) {
                        Icon(Icons.Default.Refresh, contentDescription = "Refresh", tint = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFAAAAAA) else androidx.compose.ui.graphics.Color(0xFF666666))
                    }
                }
                Spacer(modifier = Modifier.height(4.dp))
                Text("Halo, ${currentUser?.name ?: "Admin"}", fontSize = 16.sp, color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFAAAAAA) else androidx.compose.ui.graphics.Color(0xFF666666))
                if (currentDateTime.isNotEmpty()) {
                    Spacer(modifier = Modifier.height(2.dp))
                    Text(currentDateTime, fontSize = 12.sp, color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFF888888) else androidx.compose.ui.graphics.Color(0xFF888888), fontWeight = FontWeight.Normal)
                }
            }
            Box(
                modifier = Modifier
                    .size(56.dp)
                    .clip(CircleShape)
                    .background(cardBg)
                    .border(1.dp, cardBorder, CircleShape)
                    .clickable { onNavigateToProfile() },
                contentAlignment = Alignment.Center
            ) {
                Icon(Icons.Default.Person, contentDescription = "Profile", tint = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFFFFFFF) else androidx.compose.ui.graphics.Color(0xFF1A1A1A), modifier = Modifier.size(32.dp))
            }
        }
        
        // Stack Informasi (Rectangle Shape)
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(16.dp))
                .background(cardBg)
                .border(1.dp, primaryBg.copy(alpha = 0.3f), RoundedCornerShape(16.dp))
                .clickable { onNavigateToInfoTenant() }
                .padding(16.dp)
        ) {
            val tenantInfos by com.example.ui.data.SettingsManager.tenantInfosFlow.collectAsState()
            val globalAnnouncements by com.example.ui.data.SettingsManager.globalAnnouncementsFlow.collectAsState()
            val totalAnnouncementsCount = globalAnnouncements.size + tenantInfos.size

            Column {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Default.Info, contentDescription = null, tint = primaryBg, modifier = Modifier.size(20.dp))
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(
                            "Informasi Sistem & Tenant",
                            fontWeight = FontWeight.Bold,
                            fontSize = 14.sp,
                            color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFFFFFFF) else androidx.compose.ui.graphics.Color(0xFF1A1A1A)
                        )
                    }
                    Text(
                        if (totalAnnouncementsCount > 0) "$totalAnnouncementsCount Info • Detail" else "Detail",
                        fontSize = 11.sp,
                        color = primaryBg,
                        fontWeight = FontWeight.SemiBold
                    )
                }
                Spacer(modifier = Modifier.height(10.dp))
                Column(
                    modifier = Modifier.fillMaxWidth()
                ) {
                    // PEMBERITAHUAN GLOBAL DARI MASTER PANEL (akbar2026) DENGAN WARNA FONT KHUSUS
                    if (globalAnnouncements.isNotEmpty()) {
                        globalAnnouncements.forEach { broadcast ->
                            Surface(
                                color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) 
                                    androidx.compose.ui.graphics.Color(0xFF78350F).copy(alpha = 0.35f) else androidx.compose.ui.graphics.Color(0xFFFEF3C7),
                                shape = RoundedCornerShape(8.dp),
                                border = androidx.compose.foundation.BorderStroke(
                                    1.dp, 
                                    if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFF59E0B) else androidx.compose.ui.graphics.Color(0xFFD97706)
                                ),
                                modifier = Modifier.fillMaxWidth().padding(bottom = 6.dp)
                            ) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
                                    verticalAlignment = Alignment.Top
                                ) {
                                    Text("📢 ", fontSize = 13.sp)
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            text = "[PUSAT] ${broadcast.message}",
                                            color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) 
                                                androidx.compose.ui.graphics.Color(0xFFFBBF24) else androidx.compose.ui.graphics.Color(0xFFB45309),
                                            fontSize = 12.sp,
                                            fontWeight = FontWeight.Bold,
                                            lineHeight = 16.sp
                                        )
                                        Spacer(modifier = Modifier.height(2.dp))
                                        Text(
                                            text = "${broadcast.title.ifBlank { "PENGUMUMAN PUSAT" }} (${broadcast.priority}) • Pengirim: ${broadcast.author.ifBlank { "akbar2026" }}",
                                            color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) 
                                                androidx.compose.ui.graphics.Color(0xFFFCD34D) else androidx.compose.ui.graphics.Color(0xFF92400E),
                                            fontSize = 10.sp
                                        )
                                    }
                                }
                            }
                        }
                    }

                    if (tenantInfos.isNotEmpty()) {
                        tenantInfos.forEach { info ->
                            Text("• $info", color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFF00FFFF) else androidx.compose.ui.graphics.Color(0xFF0066FF), fontSize = 12.sp, fontWeight = FontWeight.Bold)
                            Spacer(modifier = Modifier.height(4.dp))
                        }
                    } else if (globalAnnouncements.isEmpty()) {
                        Text("• Belum ada informasi tenant dari Super Admin", color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFAAAAAA) else androidx.compose.ui.graphics.Color(0xFF666666), fontSize = 12.sp)
                        Spacer(modifier = Modifier.height(4.dp))
                    }

                    Text("• ${com.example.ui.data.SettingsManager.dashboardInfo1}", color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFAAAAAA) else androidx.compose.ui.graphics.Color(0xFF666666), fontSize = 12.sp)
                    Spacer(modifier = Modifier.height(4.dp))
                    Text("• ${com.example.ui.data.SettingsManager.dashboardInfo2}", color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFAAAAAA) else androidx.compose.ui.graphics.Color(0xFF666666), fontSize = 12.sp)
                }
            }
        }

        
        // Filter Bulan & Tahun
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            // Dropdown Bulan
            Box(modifier = Modifier.weight(1f)) {
                OutlinedButton(
                    onClick = { expandedMonth = true },
                    modifier = Modifier.fillMaxWidth(),
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = textMain),
                    border = androidx.compose.foundation.BorderStroke(1.dp, cardBorder),
                    shape = RoundedCornerShape(12.dp),
                    contentPadding = PaddingValues(16.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(selectedMonth, color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFFFFFFF) else androidx.compose.ui.graphics.Color(0xFF1A1A1A), fontWeight = FontWeight.Medium)
                        Icon(Icons.Default.ArrowDropDown, contentDescription = null, tint = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFFFFFFF) else androidx.compose.ui.graphics.Color(0xFF1A1A1A))
                    }
                }
                DropdownMenu(
                    expanded = expandedMonth,
                    onDismissRequest = { expandedMonth = false },
                    modifier = Modifier.background(cardBg).border(1.dp, cardBorder)
                ) {
                    months.forEach { month ->
                        DropdownMenuItem(
                            text = { Text(month, color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFFFFFFF) else androidx.compose.ui.graphics.Color(0xFF1A1A1A)) },
                            onClick = {
                                selectedMonth = month
                                expandedMonth = false
                            }
                        )
                    }
                }
            }
            
            // Dropdown Tahun
            Box(modifier = Modifier.weight(1f)) {
                OutlinedButton(
                    onClick = { expandedYear = true },
                    modifier = Modifier.fillMaxWidth(),
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = textMain),
                    border = androidx.compose.foundation.BorderStroke(1.dp, cardBorder),
                    shape = RoundedCornerShape(12.dp),
                    contentPadding = PaddingValues(16.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(selectedYear, color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFFFFFFF) else androidx.compose.ui.graphics.Color(0xFF1A1A1A), fontWeight = FontWeight.Medium)
                        Icon(Icons.Default.ArrowDropDown, contentDescription = null, tint = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFFFFFFF) else androidx.compose.ui.graphics.Color(0xFF1A1A1A))
                    }
                }
                DropdownMenu(
                    expanded = expandedYear,
                    onDismissRequest = { expandedYear = false },
                    modifier = Modifier.background(cardBg).border(1.dp, cardBorder)
                ) {
                    years.forEach { year ->
                        DropdownMenuItem(
                            text = { Text(year, color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFFFFFFF) else androidx.compose.ui.graphics.Color(0xFF1A1A1A)) },
                            onClick = {
                                selectedYear = year
                                expandedYear = false
                            }
                        )
                    }
                }
            }
        }
        
        // Total Lunas Bayar (Swipeable)
        val pagerState = rememberPagerState(pageCount = { 2 })
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(28.dp))
                .background(cardBg)
                .border(1.dp, cardBorder, RoundedCornerShape(28.dp))
                .padding(20.dp)
        ) {
            Column {
                HorizontalPager(state = pagerState) { page ->
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Box(
                                modifier = Modifier
                                    .size(36.dp)
                                    .clip(CircleShape)
                                    .background(primaryBg.copy(alpha = 0.1f)),
                                contentAlignment = Alignment.Center
                            ) {
                                Icon(Icons.Default.AccountBalanceWallet, contentDescription = null, tint = primaryBg, modifier = Modifier.size(20.dp))
                            }
                            Spacer(modifier = Modifier.width(12.dp))
                            Text(
                                if (page == 0) "Total Lunas Bayar ($selectedMonth $selectedYear)" else "Total Akumulasi Tagihan Pelanggan",
                                fontWeight = FontWeight.Medium, fontSize = 14.sp, color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFAAAAAA) else androidx.compose.ui.graphics.Color(0xFF666666)
                            )
                        }
                        
                        when (val state = uiState) {
                            is DashboardState.Loading -> Text("Rp ...", fontWeight = FontWeight.Bold, fontSize = 32.sp, color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFFFFFFF) else androidx.compose.ui.graphics.Color(0xFF1A1A1A))
                            is DashboardState.Success -> {
                                val formatter = remember { java.text.NumberFormat.getNumberInstance(java.util.Locale.forLanguageTag("id-ID")) }
                                val customers = remember(state.pelangganList) {
                                    state.pelangganList.map { it.toCustomer() }
                                        .filter { it.status != "TERHAPUS" && com.example.ui.data.UserSession.isCustomerAllowed(it.area, it.address ?: it.alamat, it.packageName) }
                                }
                                val paidBillsAmount = remember(customers, state.tagihanList, selectedMonth, selectedYear) {
                                    calculateTotalPaidBills(customers, state.tagihanList, selectedMonth, selectedYear)
                                }
                                val totalAccumulatedAmount = remember(customers) {
                                    customers.sumOf { it.getTotalBillAmount() }
                                }
                                val amount = if (page == 0) paidBillsAmount else totalAccumulatedAmount
                                Text("Rp. ${formatter.format(amount)}", fontWeight = FontWeight.Bold, fontSize = 32.sp, color = primaryBg)
                            }
                            is DashboardState.Error -> Text("-", fontWeight = FontWeight.Bold, fontSize = 32.sp, color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFFFFFFF) else androidx.compose.ui.graphics.Color(0xFF1A1A1A))
                        }
                    }
                }
                Spacer(modifier = Modifier.height(12.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.Center
                ) {
                    repeat(2) { iteration ->
                        val color = if (pagerState.currentPage == iteration) primaryBg else cardBorder
                        Box(
                            modifier = Modifier
                                .padding(2.dp)
                                .clip(CircleShape)
                                .background(color)
                                .size(6.dp)
                        )
                    }
                }
            }
        }

        // Summary Grid
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            // Active Customers
            Box(
                modifier = Modifier
                    .weight(1f)
                    .clip(RoundedCornerShape(16.dp))
                    .background(gridSuccessBg)
                    .border(1.dp, gridSuccessBorder, RoundedCornerShape(16.dp))
                    .padding(12.dp)
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Icon(Icons.Default.CheckCircle, contentDescription = null, tint = iconSuccess, modifier = Modifier.size(20.dp))
                    Column {
                        when (val state = uiState) {
                            is DashboardState.Loading -> Text("...", fontWeight = FontWeight.Bold, fontSize = 22.sp, color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFFFFFFF) else androidx.compose.ui.graphics.Color(0xFF1A1A1A))
                            is DashboardState.Success -> Text("${state.data.totalCustomers}", fontWeight = FontWeight.Bold, fontSize = 22.sp, color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFFFFFFF) else androidx.compose.ui.graphics.Color(0xFF1A1A1A))
                            is DashboardState.Error -> Text("-", fontWeight = FontWeight.Bold, fontSize = 22.sp, color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFFFFFFF) else androidx.compose.ui.graphics.Color(0xFF1A1A1A))
                        }
                        Text("Aktif", fontWeight = FontWeight.Medium, fontSize = 12.sp, color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFAAAAAA) else androidx.compose.ui.graphics.Color(0xFF666666))
                    }
                }
            }

            // Overdue Payments
            Box(
                modifier = Modifier
                    .weight(1f)
                    .clip(RoundedCornerShape(16.dp))
                    .background(gridErrorBg)
                    .border(1.dp, gridErrorBorder, RoundedCornerShape(16.dp))
                    .padding(12.dp)
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Icon(Icons.Default.Error, contentDescription = null, tint = iconError, modifier = Modifier.size(20.dp))
                    Column {
                        when (val state = uiState) {
                            is DashboardState.Loading -> Text("...", fontWeight = FontWeight.Bold, fontSize = 22.sp, color = textErrorPrimary)
                            is DashboardState.Success -> {
                                val unpaidCount = remember(state.pelangganList, state.tagihanList, selectedMonth, selectedYear) {
                                    val filteredCustomers = state.pelangganList.map { it.toCustomer() }
                                        .filter { it.status != "TERHAPUS" && com.example.ui.data.UserSession.isCustomerAllowed(it.area, it.address ?: it.alamat, it.packageName) }
                                    val monthTagihanByCustomer = state.tagihanList
                                        .filter { t -> isTagihanInMonthRecap(t, selectedMonth, selectedYear) }
                                        .groupBy { it.customer_id }
                                    val hasAnyTagihanInMonth = monthTagihanByCustomer.isNotEmpty()
                                    filteredCustomers.count { customer ->
                                        isRegisteredBeforeOrInMonth(customer, selectedMonth, selectedYear) &&
                                        !isCustomerPaidForMonth(
                                            customer = customer,
                                            month = selectedMonth,
                                            year = selectedYear,
                                            tagihanList = state.tagihanList,
                                            monthTagihanByCustomer = monthTagihanByCustomer,
                                            hasAnyTagihanInMonthOverride = hasAnyTagihanInMonth
                                        )
                                    }
                                }
                                Text("$unpaidCount", fontWeight = FontWeight.Bold, fontSize = 22.sp, color = textErrorPrimary)
                            }
                            is DashboardState.Error -> Text("-", fontWeight = FontWeight.Bold, fontSize = 22.sp, color = textErrorPrimary)
                        }
                        Text("Belum Bayar", fontWeight = FontWeight.Medium, fontSize = 12.sp, color = textErrorSecondary)
                    }
                }
            }
        }
        
        // Shortcut Menu Cepat
        Text("Akses Cepat", fontWeight = FontWeight.Bold, fontSize = 16.sp, color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFFFFFFF) else androidx.compose.ui.graphics.Color(0xFF1A1A1A))
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            ShortcutItem(Icons.Default.PersonAdd, "Tambah\nPelanggan", primaryBg, modifier = Modifier.weight(1f), onClick = onNavigateToCustomers)
            ShortcutItem(Icons.Default.Payment, "Bayar\nTagihan", gridSuccessBg, modifier = Modifier.weight(1f), onClick = onNavigateToBilling)
            ShortcutItem(Icons.Default.Warning, "Data\nGangguan", gridErrorBg, modifier = Modifier.weight(1f), showBadge = hasUnreadGangguan, onClick = onNavigateToGangguan)
        }

        // Menu Utama Card
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(28.dp))
                .background(cardBg)
                .border(1.dp, cardBorder, RoundedCornerShape(28.dp))
                .padding(20.dp)
        ) {
            Column(modifier = Modifier.fillMaxWidth()) {
                Text("Menu Utama", fontWeight = FontWeight.Bold, fontSize = 16.sp, color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFFFFFFF) else androidx.compose.ui.graphics.Color(0xFF1A1A1A), modifier = Modifier.padding(bottom = 16.dp))
                
                val menuItems = mutableListOf<@Composable RowScope.() -> Unit>()
                menuItems.add { MenuItem(icon = Icons.Default.Group, title = "Pelanggan", tint = primaryBg, onClick = onNavigateToCustomers) }
                menuItems.add { MenuItem(icon = Icons.Default.Receipt, title = "Tagihan", tint = textErrorPrimary, onClick = onNavigateToBilling) }
                menuItems.add { MenuItem(icon = Icons.Default.Inventory, title = "Paket", tint = primaryBg, onClick = onNavigateToPackages) }
                menuItems.add { MenuItem(icon = Icons.Default.LocationOn, title = "Area", tint = primaryBg, onClick = onNavigateToArea) }
                menuItems.add { MenuItem(icon = Icons.Default.Router, title = "Mikrotik", tint = primaryBg, onClick = onNavigateToMikrotik) }
                menuItems.add { MenuItem(icon = Icons.Default.Dns, title = "ACS", tint = primaryBg, onClick = onNavigateToAcs) }
                menuItems.add { MenuItem(icon = Icons.Default.Speed, title = "Queue", tint = primaryBg, onClick = onNavigateToQueue) }
                menuItems.add { MenuItem(icon = Icons.Default.AccountTree, title = "Jaringan", tint = primaryBg, onClick = onNavigateToJaringan) }
                menuItems.add { MenuItem(icon = Icons.Default.Book, title = "Pembukuan", tint = primaryBg, onClick = onNavigateToPembukuan) }
                menuItems.add { MenuItem(icon = Icons.Default.Storage, title = "Stock Barang", tint = primaryBg, onClick = onNavigateToStockBarang) }
                menuItems.add { MenuItem(icon = Icons.Default.CloudQueue, title = "Cloud Network", tint = primaryBg, testTag = "menu_cloud_network", onClick = onNavigateToCloudNetwork) }
                menuItems.add { MenuItem(icon = Icons.Default.Settings, title = "Setting", tint = primaryBg, onClick = onNavigateToSetting) }

                menuItems.chunked(4).forEach { rowItems ->
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        rowItems.forEach { it() }
                        repeat(4 - rowItems.size) { Box(modifier = Modifier.weight(1f)) }
                    }
                    Spacer(modifier = Modifier.height(16.dp))
                }
            }
        }
        
        // PPPoE Offline Users (Swipeable)
        val pageCountValue = if (allowedAreas.isEmpty()) 1 else allowedAreas.size
        val pppoePagerState = rememberPagerState(pageCount = { pageCountValue })
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(28.dp))
                .background(cardBg)
                .border(1.dp, cardBorder, RoundedCornerShape(28.dp))
                .padding(20.dp)
        ) {
            Column(modifier = Modifier.fillMaxWidth()) {
                HorizontalPager(state = pppoePagerState) { page ->
                    if (allowedAreas.isEmpty()) {
                        Column(modifier = Modifier.fillMaxWidth()) {
                            Text("PPPoE Offline", fontWeight = FontWeight.Bold, fontSize = 16.sp, color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFFFFFFF) else androidx.compose.ui.graphics.Color(0xFF1A1A1A))
                            Spacer(modifier = Modifier.height(16.dp))
                            Text("Tidak ada area terkonfigurasi atau diizinkan", color = textSecondary, fontSize = 14.sp)
                        }
                    } else {
                        val area = allowedAreas[page]
                        DashboardAreaSecretsPage(
                            area = area,
                            primaryBg = primaryBg,
                            textSecondary = textSecondary,
                            onNavigateToMikrotik = onNavigateToMikrotik
                        )
                    }
                }
                
                if (pageCountValue > 1) {
                    Spacer(modifier = Modifier.height(12.dp))
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.Center
                    ) {
                        repeat(pageCountValue) { iteration ->
                            val color = if (pppoePagerState.currentPage == iteration) primaryBg else cardBorder
                            Box(
                                modifier = Modifier
                                    .padding(2.dp)
                                    .clip(CircleShape)
                                    .background(color)
                                    .size(6.dp)
                            )
                        }
                    }
                }
            }
        }
        
        // Log Mikrotik Card (Swipeable)
        val logsPagerState = rememberPagerState(pageCount = { pageCountValue })
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(28.dp))
                .background(cardBg)
                .border(1.dp, cardBorder, RoundedCornerShape(28.dp))
                .padding(20.dp)
        ) {
            Column(modifier = Modifier.fillMaxWidth()) {
                HorizontalPager(state = logsPagerState) { page ->
                    if (allowedAreas.isEmpty()) {
                        Column(modifier = Modifier.fillMaxWidth()) {
                            Text("Log Mikrotik (PPPoE, Warning, Error)", fontWeight = FontWeight.Bold, fontSize = 16.sp, color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFFFFFFF) else androidx.compose.ui.graphics.Color(0xFF1A1A1A))
                            Spacer(modifier = Modifier.height(16.dp))
                            Text("Tidak ada area terkonfigurasi atau diizinkan", color = textSecondary, fontSize = 14.sp)
                        }
                    } else {
                        val area = allowedAreas[page]
                        DashboardAreaLogsPage(
                            area = area,
                            primaryBg = primaryBg,
                            textSecondary = textSecondary,
                            onNavigateToMikrotik = onNavigateToMikrotik
                        )
                    }
                }
                
                if (pageCountValue > 1) {
                    Spacer(modifier = Modifier.height(12.dp))
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.Center
                    ) {
                        repeat(pageCountValue) { iteration ->
                            val color = if (logsPagerState.currentPage == iteration) primaryBg else cardBorder
                            Box(
                                modifier = Modifier
                                    .padding(2.dp)
                                    .clip(CircleShape)
                                    .background(color)
                                    .size(6.dp)
                            )
                        }
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(100.dp)) // Extra padding for floating nav bar
    }
}

@Composable
fun RowScope.MenuItem(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    title: String,
    tint: Color,
    testTag: String = "",
    onClick: () -> Unit
) {
    val isDark = androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f
    val iconBgColor = if (isDark) Color(0xFF1E1E1E) else Color(0xFFF0F0F0)
    val iconBorderColor = if (isDark) Color(0xFF333333) else Color(0xFFE0E0E0)
    val tagModifier = if (testTag.isNotEmpty()) Modifier.testTag(testTag) else Modifier

    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        modifier = Modifier.weight(1f).then(tagModifier).clickable(onClick = onClick)
    ) {
        Box(
            modifier = Modifier
                .size(48.dp)
                .clip(RoundedCornerShape(16.dp))
                .background(iconBgColor)
                .border(1.dp, iconBorderColor, RoundedCornerShape(16.dp)),
            contentAlignment = Alignment.Center
        ) {
            Icon(icon, contentDescription = null, tint = tint, modifier = Modifier.size(24.dp))
        }
        Spacer(modifier = Modifier.height(8.dp))
        Text(
            text = title,
            fontSize = 10.sp,
            lineHeight = 12.sp,
            maxLines = 2,
            textAlign = androidx.compose.ui.text.style.TextAlign.Center,
            color = if (isDark) androidx.compose.ui.graphics.Color(0xFFFFFFFF) else androidx.compose.ui.graphics.Color(0xFF1A1A1A),
            fontWeight = FontWeight.Medium
        )
    }
}

@Composable
fun ShortcutItem(icon: androidx.compose.ui.graphics.vector.ImageVector, title: String, bgColor: Color, modifier: Modifier = Modifier, showBadge: Boolean = false, onClick: () -> Unit) {
    Box(
        modifier = modifier
            .clip(RoundedCornerShape(16.dp))
            .background(if(androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFF11111A) else androidx.compose.ui.graphics.Color(0xFFFFFFFF))
            .border(1.dp, if(androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFF333333) else androidx.compose.ui.graphics.Color(0xFFE0E0E0), RoundedCornerShape(16.dp))
            .clickable(onClick = onClick)
            .padding(12.dp),
        contentAlignment = Alignment.Center
    ) {
        Box {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Icon(icon, contentDescription = null, tint = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFFFFFFF) else androidx.compose.ui.graphics.Color(0xFF1A1A1A), modifier = Modifier.size(24.dp))
                Spacer(modifier = Modifier.height(8.dp))
                Text(title, color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFFFFFFF) else androidx.compose.ui.graphics.Color(0xFF1A1A1A), fontSize = 10.sp, fontWeight = FontWeight.Medium, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
            }
            if (showBadge) {
                Box(
                    modifier = Modifier
                        .size(10.dp)
                        .clip(CircleShape)
                        .background(Color(0xFFFF3B30))
                        .align(Alignment.TopEnd)
                )
            }
        }
    }
}

@Composable
fun OfflineUserItem(username: String, time: String) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(
                modifier = Modifier
                    .size(36.dp)
                    .clip(CircleShape)
                    .background(Color(0xFFFF003C).copy(alpha = 0.1f)),
                contentAlignment = Alignment.Center
            ) {
                Icon(Icons.Default.PersonOff, contentDescription = null, tint = Color(0xFFFF003C), modifier = Modifier.size(20.dp))
            }
            Spacer(modifier = Modifier.width(12.dp))
            Text(username, color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFFFFFFF) else androidx.compose.ui.graphics.Color(0xFF1A1A1A), fontSize = 14.sp, fontWeight = FontWeight.Medium)
        }
        Text(time, color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFAAAAAA) else androidx.compose.ui.graphics.Color(0xFF666666), fontSize = 12.sp)
    }
}

@Composable
fun DashboardAreaSecretsPage(
    area: com.example.ui.screens.Area,
    primaryBg: Color,
    textSecondary: Color,
    onNavigateToMikrotik: () -> Unit
) {
    var secrets by remember { mutableStateOf<List<com.example.ui.screens.PPPoESecret>?>(null) }
    var isLoading by remember { mutableStateOf(false) }
    var isOffline by remember { mutableStateOf(false) }
    var errorMsg by remember { mutableStateOf<String?>(null) }
    var retryTrigger by remember { mutableStateOf(0) }

    LaunchedEffect(area.id, retryTrigger) {
        isLoading = true
        isOffline = false
        errorMsg = null
        try {
            val res = com.example.ui.data.remote.ApiClient.apiService.getMikrotikSecrets(area.id)
            secrets = res
        } catch (e: Exception) {
            isOffline = true
            errorMsg = e.message
        } finally {
            isLoading = false
        }
    }

    val isDark = androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f

    Column(modifier = Modifier.fillMaxWidth()) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
            modifier = Modifier.fillMaxWidth()
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    modifier = Modifier
                        .size(36.dp)
                        .clip(CircleShape)
                        .background(
                            if (isOffline) Color(0xFFFF003C).copy(alpha = 0.1f)
                            else if (isLoading) Color.Yellow.copy(alpha = 0.1f)
                            else Color(0xFF00FF4D).copy(alpha = 0.1f)
                        ),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        imageVector = Icons.Default.Router,
                        contentDescription = null,
                        tint = if (isOffline) Color(0xFFFF003C) else if (isLoading) Color.Yellow else Color(0xFF00FF4D),
                        modifier = Modifier.size(20.dp)
                    )
                }
                Spacer(modifier = Modifier.width(12.dp))
                Column {
                    Text(
                        "Mikrotik ${area.name} (${area.routerIp})",
                        fontWeight = FontWeight.Bold,
                        fontSize = 15.sp,
                        color = if (isDark) Color.White else Color(0xFF1A1A1A)
                    )
                    Text(
                        "PPPoE Offline",
                        fontSize = 11.sp,
                        color = textSecondary
                    )
                }
            }
            IconButton(onClick = { retryTrigger++ }, modifier = Modifier.size(36.dp)) {
                Icon(
                    Icons.Default.Refresh,
                    contentDescription = "Refresh Area",
                    tint = textSecondary,
                    modifier = Modifier.size(18.dp)
                )
            }
        }
        Spacer(modifier = Modifier.height(16.dp))

        if (isLoading) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(120.dp),
                contentAlignment = Alignment.Center
            ) {
                CircularProgressIndicator(color = primaryBg, modifier = Modifier.size(24.dp))
            }
        } else if (isOffline) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(120.dp)
                    .clickable { retryTrigger++ },
                contentAlignment = Alignment.Center
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Icon(
                        Icons.Default.Warning,
                        contentDescription = null,
                        tint = Color(0xFFFF003C),
                        modifier = Modifier.size(36.dp)
                    )
                    Spacer(modifier = Modifier.height(8.dp))
                    Text(
                        "Mikrotik Offline",
                        color = Color(0xFFFF003C),
                        fontWeight = FontWeight.Bold,
                        fontSize = 16.sp
                    )
                    Spacer(modifier = Modifier.height(4.dp))
                    Text(
                        "Ketuk untuk mencoba lagi",
                        color = textSecondary,
                        fontSize = 12.sp
                    )
                }
            }
        } else {
            val list = (secrets ?: emptyList()).filter { it.status.equals("offline", ignoreCase = true) }
            if (list.isEmpty()) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(120.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Text("Tidak ada PPPoE offline", color = textSecondary, fontSize = 14.sp)
                }
            } else {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    list.take(5).forEach { secret ->
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column {
                                Text(
                                    secret.name,
                                    fontWeight = FontWeight.SemiBold,
                                    fontSize = 14.sp,
                                    color = if (isDark) Color.White else Color(0xFF1A1A1A)
                                )
                                Text(
                                    "Profile: ${secret.profile}",
                                    fontSize = 11.sp,
                                    color = textSecondary
                                )
                            }
                            
                            val statusColor = when (secret.status) {
                                "Online" -> Color(0xFF00FF4D)
                                "Offline" -> Color(0xFFFF003C)
                                else -> Color.Gray
                            }
                            
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(4.dp))
                                    .background(statusColor.copy(alpha = 0.15f))
                                    .padding(horizontal = 8.dp, vertical = 2.dp)
                                    .clickable { onNavigateToMikrotik() }
                            ) {
                                Text(
                                    secret.status,
                                    color = statusColor,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                        }
                    }
                    if (list.size > 5) {
                        Text(
                            "dan ${list.size - 5} secret lainnya...",
                            fontSize = 12.sp,
                            color = primaryBg,
                            modifier = Modifier
                                .clickable { onNavigateToMikrotik() }
                                .padding(top = 4.dp)
                        )
                    }
                }
            }
        }
    }
}

@Composable
fun DashboardAreaLogsPage(
    area: com.example.ui.screens.Area,
    primaryBg: Color,
    textSecondary: Color,
    onNavigateToMikrotik: () -> Unit
) {
    var logs by remember { mutableStateOf<List<com.example.ui.data.remote.MikrotikLog>?>(null) }
    var isLoading by remember { mutableStateOf(false) }
    var isOffline by remember { mutableStateOf(false) }
    var errorMsg by remember { mutableStateOf<String?>(null) }
    var retryTrigger by remember { mutableStateOf(0) }

    LaunchedEffect(area.id, retryTrigger) {
        isLoading = true
        isOffline = false
        errorMsg = null
        try {
            val res = com.example.ui.data.remote.ApiClient.apiService.getMikrotikLogs(area.id)
            logs = res
        } catch (e: Exception) {
            isOffline = true
            errorMsg = e.message
        } finally {
            isLoading = false
        }
    }

    val isDark = androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f

    Column(modifier = Modifier.fillMaxWidth()) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
            modifier = Modifier.fillMaxWidth()
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    modifier = Modifier
                        .size(36.dp)
                        .clip(CircleShape)
                        .background(
                            if (isOffline) Color(0xFFFF003C).copy(alpha = 0.1f)
                            else if (isLoading) Color.Yellow.copy(alpha = 0.1f)
                            else Color(0xFF00FF4D).copy(alpha = 0.1f)
                        ),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        imageVector = Icons.Default.ReceiptLong,
                        contentDescription = null,
                        tint = if (isOffline) Color(0xFFFF003C) else if (isLoading) Color.Yellow else Color(0xFF00FF4D),
                        modifier = Modifier.size(20.dp)
                    )
                }
                Spacer(modifier = Modifier.width(12.dp))
                Column {
                    Text(
                        "Mikrotik ${area.name} (${area.routerIp})",
                        fontWeight = FontWeight.Bold,
                        fontSize = 15.sp,
                        color = if (isDark) Color.White else Color(0xFF1A1A1A)
                    )
                    Text(
                        "Log Mikrotik (PPPoE, Warning & Error)",
                        fontSize = 11.sp,
                        color = textSecondary
                    )
                }
            }
            IconButton(onClick = { retryTrigger++ }, modifier = Modifier.size(36.dp)) {
                Icon(
                    Icons.Default.Refresh,
                    contentDescription = "Refresh Logs",
                    tint = textSecondary,
                    modifier = Modifier.size(18.dp)
                )
            }
        }
        Spacer(modifier = Modifier.height(12.dp))

        var selectedFilter by remember { mutableStateOf("Semua") }

        val allLogs = logs ?: emptyList()
        val isWarningLog: (com.example.ui.data.remote.MikrotikLog) -> Boolean = { l ->
            l.topics.contains("warning", ignoreCase = true) ||
            l.message.contains("warning", ignoreCase = true) ||
            l.message.contains("warn", ignoreCase = true)
        }
        val isErrorLog: (com.example.ui.data.remote.MikrotikLog) -> Boolean = { l ->
            l.topics.contains("error", ignoreCase = true) ||
            l.message.contains("fail", ignoreCase = true) ||
            l.message.contains("err", ignoreCase = true) ||
            l.message.contains("down", ignoreCase = true) ||
            l.message.contains("disconnect", ignoreCase = true) ||
            l.message.contains("timeout", ignoreCase = true) ||
            l.message.contains("terminate", ignoreCase = true) ||
            l.message.contains("critical", ignoreCase = true)
        }
        val isPppoeLog: (com.example.ui.data.remote.MikrotikLog) -> Boolean = { l ->
            l.topics.contains("pppoe", ignoreCase = true) ||
            l.topics.contains("ppp", ignoreCase = true) ||
            l.message.contains("pppoe", ignoreCase = true) ||
            l.message.contains("ppp", ignoreCase = true)
        }

        val warningCount = remember(allLogs) { allLogs.count { isWarningLog(it) } }
        val errorCount = remember(allLogs) { allLogs.count { isErrorLog(it) } }
        val pppoeCount = remember(allLogs) { allLogs.count { isPppoeLog(it) } }

        // Filter chips row
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            val filters = listOf(
                "Semua" to allLogs.size,
                "Warning" to warningCount,
                "Error" to errorCount,
                "PPPoE" to pppoeCount
            )
            filters.forEach { (filterName, count) ->
                val isSelected = selectedFilter == filterName
                val chipColor = when (filterName) {
                    "Warning" -> Color(0xFFFF9800)
                    "Error" -> Color(0xFFFF3B30)
                    "PPPoE" -> primaryBg
                    else -> primaryBg
                }
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(8.dp))
                        .background(if (isSelected) chipColor.copy(alpha = 0.2f) else Color.Transparent)
                        .border(
                            1.dp,
                            if (isSelected) chipColor else Color.Gray.copy(alpha = 0.3f),
                            RoundedCornerShape(8.dp)
                        )
                        .clickable { selectedFilter = filterName }
                        .padding(horizontal = 8.dp, vertical = 4.dp)
                ) {
                    Text(
                        text = "$filterName ($count)",
                        fontSize = 11.sp,
                        fontWeight = if (isSelected) FontWeight.Bold else FontWeight.Normal,
                        color = if (isSelected) chipColor else textSecondary
                    )
                }
            }
        }

        Spacer(modifier = Modifier.height(14.dp))

        if (isLoading) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(120.dp),
                contentAlignment = Alignment.Center
            ) {
                CircularProgressIndicator(color = primaryBg, modifier = Modifier.size(24.dp))
            }
        } else if (isOffline) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(120.dp)
                    .clickable { retryTrigger++ },
                contentAlignment = Alignment.Center
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Icon(
                        Icons.Default.Warning,
                        contentDescription = null,
                        tint = Color(0xFFFF003C),
                        modifier = Modifier.size(36.dp)
                    )
                    Spacer(modifier = Modifier.height(8.dp))
                    Text(
                        "Gagal Memuat Log",
                        color = Color(0xFFFF003C),
                        fontWeight = FontWeight.Bold,
                        fontSize = 14.sp
                    )
                    Text(
                        "Ketuk untuk mencoba lagi",
                        color = textSecondary,
                        fontSize = 12.sp
                    )
                }
            }
        } else {
            val filteredList = when (selectedFilter) {
                "Warning" -> allLogs.filter { isWarningLog(it) }
                "Error" -> allLogs.filter { isErrorLog(it) }
                "PPPoE" -> allLogs.filter { isPppoeLog(it) }
                else -> allLogs
            }

            if (filteredList.isEmpty()) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(100.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Text("Tidak ada log $selectedFilter", color = textSecondary, fontSize = 13.sp)
                }
            } else {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    filteredList.take(6).forEach { log ->
                        val isErr = isErrorLog(log)
                        val isWarn = isWarningLog(log)
                        val badgeColor = if (isErr) Color(0xFFFF3B30) else if (isWarn) Color(0xFFFF9800) else primaryBg
                        val badgeLabel = if (isErr) "ERROR" else if (isWarn) "WARNING" else "PPPOE"

                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable { onNavigateToMikrotik() }
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Surface(
                                        color = badgeColor.copy(alpha = 0.15f),
                                        shape = RoundedCornerShape(4.dp)
                                    ) {
                                        Text(
                                            badgeLabel,
                                            color = badgeColor,
                                            fontSize = 9.sp,
                                            fontWeight = FontWeight.Bold,
                                            modifier = Modifier.padding(horizontal = 4.dp, vertical = 2.dp)
                                        )
                                    }
                                    Spacer(modifier = Modifier.width(6.dp))
                                    Text(
                                        log.time,
                                        fontWeight = FontWeight.Bold,
                                        fontSize = 12.sp,
                                        color = primaryBg
                                    )
                                }
                                Text(
                                    log.topics,
                                    fontSize = 10.sp,
                                    color = textSecondary,
                                    fontWeight = FontWeight.Light
                                )
                            }
                            Spacer(modifier = Modifier.height(2.dp))
                            Text(
                                log.message,
                                fontSize = 13.sp,
                                color = if (isErr) Color(0xFFFF5252) else if (isWarn) Color(0xFFFFB74D) else if (isDark) Color.White else Color(0xFF1A1A1A),
                                fontWeight = if (isErr || isWarn) FontWeight.Medium else FontWeight.Normal
                            )
                        }
                    }
                    if (filteredList.size > 6) {
                        Text(
                            "dan ${filteredList.size - 6} log lainnya...",
                            fontSize = 12.sp,
                            color = primaryBg,
                            modifier = Modifier
                                .clickable { onNavigateToMikrotik() }
                                .padding(top = 4.dp)
                        )
                    }
                }
            }
        }
    }
}
