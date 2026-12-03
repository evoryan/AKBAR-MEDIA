package com.example.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.ui.data.UserSession
import com.example.ui.data.UserRole
import com.example.ui.data.remote.ApiClient
import kotlinx.coroutines.launch
import androidx.compose.ui.window.DialogProperties
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.result.PickVisualMediaRequest
import coil.compose.AsyncImage
import androidx.compose.ui.platform.LocalContext
import androidx.compose.foundation.shape.CircleShape
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.MultipartBody
import okhttp3.RequestBody.Companion.toRequestBody
import java.util.Calendar
import java.util.Locale
import java.text.SimpleDateFormat
import android.app.DatePickerDialog
import android.app.TimePickerDialog
import androidx.compose.ui.platform.testTag

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PembukuanScreen(
    onNavigateToBilling: (Int) -> Unit,
    onBack: () -> Unit,
    onNavigateToUangDiAdmin: () -> Unit,
    onNavigateToPembayaranByAdmin: () -> Unit,
    onNavigateToSemuaPembukuan: (String) -> Unit,
    onNavigateToRangkuman: () -> Unit,
    onNavigateToMutasiPembukuan: (String, String) -> Unit = { _, _ -> }
) {
    val bgMain = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFF0A0A0A) else androidx.compose.ui.graphics.Color(0xFFF1F5F9)
    val headerBg = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFF1F0216) else androidx.compose.ui.graphics.Color(0xFFE2E8F0)
    val textMain = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFFFFFFF) else androidx.compose.ui.graphics.Color(0xFF0F172A)
    val textSecondary = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFAAAAAA) else androidx.compose.ui.graphics.Color(0xFF475569)
    val cardBg = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFF11111A) else androidx.compose.ui.graphics.Color(0xFFFFFFFF)
    val successGreen = Color(0xFF00C853)
    val errorRed = Color(0xFFFF5252)
    val primaryCyan = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFF00FFFF) else androidx.compose.ui.graphics.Color(0xFF0265DC)
    var rtcCurrentMonth by remember { mutableStateOf(com.example.ui.util.RtcTimeManager.currentIndoMonth()) }
    var rtcCurrentYear by remember { mutableStateOf(com.example.ui.util.RtcTimeManager.currentYearString()) }
    val monthsList = com.example.ui.util.RtcTimeManager.INDO_MONTHS
    val yearsList = remember(rtcCurrentYear) { com.example.ui.util.RtcTimeManager.getSelectableYears() }

    var selectedMonth by remember { mutableStateOf(rtcCurrentMonth) }
    var selectedYear by remember { mutableStateOf(rtcCurrentYear) }
    var monthDropdownExpanded by remember { mutableStateOf(false) }
    var yearDropdownExpanded by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        while (true) {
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

    val currentUser by UserSession.currentUser.collectAsState()
    var pemasukan by remember { mutableStateOf(0.0) }
    var pengeluaran by remember { mutableStateOf(0.0) }
    var transaksiCash by remember { mutableStateOf(0.0) }
    var transaksiOnline by remember { mutableStateOf(0.0) }
    var categories by remember { mutableStateOf<Map<String, Double>>(emptyMap()) }
    var pengeluaranDetails by remember { mutableStateOf<List<com.example.ui.data.remote.PengeluaranItem>>(emptyList()) }
    val coroutineScope = rememberCoroutineScope()
    
    var showAddDialog by remember { mutableStateOf(false) }
    var selectedCategory by remember { mutableStateOf("") }
    var selectedType by remember { mutableStateOf("") }
    var inputAmount by remember { mutableStateOf("") }
    var inputDescription by remember { mutableStateOf("") }
    var selectedCalendar by remember { mutableStateOf(com.example.ui.util.RtcTimeManager.nowCalendar()) }
    var isSaving by remember { mutableStateOf(false) }

    val context = LocalContext.current
    var selectedImageUri by remember { mutableStateOf<Uri?>(null) }
    val photoPickerLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.PickVisualMedia()
    ) { uri ->
        selectedImageUri = uri
    }

    fun fetchData(m: String = selectedMonth, y: String = selectedYear) {
        coroutineScope.launch {
            try {
                val res = ApiClient.apiService.getPembukuan(month = m, year = y)
                pemasukan = res.pemasukan
                pengeluaran = res.pengeluaran
                categories = res.categories

                // Ambil total transaksi cash & online khusus pada bulan dan tahun terpilih
                transaksiCash = categories["Transaksi Cash"] ?: 0.0
                transaksiOnline = categories["Transaksi Online"] ?: categories["Online"] ?: 0.0
                
                try {
                    pengeluaranDetails = ApiClient.apiService.getPengeluaranDetail()
                } catch (e: Exception) {}
            } catch (e: Exception) {
            }
        }
    }
    LaunchedEffect(selectedMonth, selectedYear) {
        fetchData(selectedMonth, selectedYear)
    }



    
    Scaffold(
        containerColor = bgMain,
        topBar = {
            TopAppBar(
                title = { Text("Pembukuan", color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFFFFFFF) else androidx.compose.ui.graphics.Color(0xFF1A1A1A), fontSize = 18.sp, fontWeight = FontWeight.SemiBold) },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFFFFFFF) else androidx.compose.ui.graphics.Color(0xFF1A1A1A))
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = headerBg)
            )
        }
    ) { innerPadding ->
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            // Periode Bulan & Keterangan Mulai dari 0
            item {
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    colors = CardDefaults.cardColors(containerColor = cardBg),
                    shape = RoundedCornerShape(16.dp)
                ) {
                    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column {
                                Text(
                                    "Periode Pembukuan",
                                    color = textSecondary,
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Medium
                                )
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Box {
                                        Row(
                                            modifier = Modifier
                                                .clickable { monthDropdownExpanded = true }
                                                .padding(vertical = 4.dp),
                                            verticalAlignment = Alignment.CenterVertically
                                        ) {
                                            Text(
                                                selectedMonth,
                                                color = primaryCyan,
                                                fontSize = 16.sp,
                                                fontWeight = FontWeight.Bold
                                            )
                                            Icon(
                                                Icons.Default.ArrowDropDown,
                                                contentDescription = null,
                                                tint = primaryCyan
                                            )
                                        }
                                        DropdownMenu(
                                            expanded = monthDropdownExpanded,
                                            onDismissRequest = { monthDropdownExpanded = false },
                                            containerColor = cardBg
                                        ) {
                                            monthsList.forEach { m ->
                                                DropdownMenuItem(
                                                    text = { Text(m, color = textMain) },
                                                    onClick = {
                                                        selectedMonth = m
                                                        monthDropdownExpanded = false
                                                    }
                                                )
                                            }
                                        }
                                    }
                                    Spacer(modifier = Modifier.width(12.dp))
                                    Box {
                                        Row(
                                            modifier = Modifier
                                                .clickable { yearDropdownExpanded = true }
                                                .padding(vertical = 4.dp),
                                            verticalAlignment = Alignment.CenterVertically
                                        ) {
                                            Text(
                                                selectedYear,
                                                color = primaryCyan,
                                                fontSize = 16.sp,
                                                fontWeight = FontWeight.Bold
                                            )
                                            Icon(
                                                Icons.Default.ArrowDropDown,
                                                contentDescription = null,
                                                tint = primaryCyan
                                            )
                                        }
                                        DropdownMenu(
                                            expanded = yearDropdownExpanded,
                                            onDismissRequest = { yearDropdownExpanded = false },
                                            containerColor = cardBg
                                        ) {
                                            yearsList.forEach { y ->
                                                DropdownMenuItem(
                                                    text = { Text(y, color = textMain) },
                                                    onClick = {
                                                        selectedYear = y
                                                        yearDropdownExpanded = false
                                                    }
                                                )
                                            }
                                        }
                                    }
                                }
                            }

                            Button(
                                onClick = onNavigateToRangkuman,
                                colors = ButtonDefaults.buttonColors(containerColor = primaryCyan.copy(alpha = 0.15f)),
                                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp)
                            ) {
                                Icon(Icons.Default.PieChart, contentDescription = null, tint = primaryCyan, modifier = Modifier.size(16.dp))
                                Spacer(modifier = Modifier.width(6.dp))
                                Text("Rangkuman", color = primaryCyan, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                            }
                        }

                        Surface(
                            shape = RoundedCornerShape(8.dp),
                            color = primaryCyan.copy(alpha = 0.08f)
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 10.dp, vertical = 6.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(Icons.Default.Info, contentDescription = null, tint = primaryCyan, modifier = Modifier.size(16.dp))
                                Spacer(modifier = Modifier.width(6.dp))
                                Text(
                                    "Logika bulanan aktif: Mulai dari Rp 0 setiap awal bulan.",
                                    color = textMain,
                                    fontSize = 11.sp
                                )
                            }
                        }
                    }
                }
            }

            // Pemasukkan
            if (currentUser?.role == UserRole.SUPER_ADMIN || currentUser?.role == UserRole.ADMIN) {
            item {
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    colors = CardDefaults.cardColors(containerColor = cardBg)
                ) {
                    Column(modifier = Modifier.padding(16.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text("Pemasukkan", color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFFFFFFF) else androidx.compose.ui.graphics.Color(0xFF1A1A1A), fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text("Rp. ${String.format("%,d", pemasukan.toLong()).replace(",", ".")}", color = successGreen, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                                Spacer(modifier = Modifier.width(8.dp))
                                IconButton(onClick = { fetchData() }, modifier = Modifier.size(24.dp)) {
                                    Icon(Icons.Default.Refresh, contentDescription = "Refresh", tint = primaryCyan)
                                }
                            }
                        }
                        Divider(modifier = Modifier.padding(vertical = 12.dp), color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFAAAAAA) else androidx.compose.ui.graphics.Color(0xFF666666).copy(alpha = 0.2f))
                        
                        Row(modifier = Modifier.fillMaxWidth()) {
                            PembukuanItem("Transaksi Cash", "Rp. ${ transaksiCash.let { String.format("%,d", it.toLong()).replace(",", ".") } }", successGreen, modifier = Modifier.weight(1f).clickable { onNavigateToBilling(1) })
                            PembukuanItem("Transaksi Online", "Rp. ${ transaksiOnline.let { String.format("%,d", it.toLong()).replace(",", ".") } }", successGreen, modifier = Modifier.weight(1f))
                        }
                        Spacer(modifier = Modifier.height(16.dp))
                        Row(modifier = Modifier.fillMaxWidth()) {
                            PembukuanItem(
                                "Total Pemasukkan Lain2", 
                                "Rp. ${categories["Pemasukkan Lain2"] ?: 0.0.let { String.format("%,d", it.toLong()).replace(",", ".") }}", 
                                successGreen, 
                                modifier = Modifier.weight(1f).clickable {
                                    selectedCategory = "Pemasukkan Lain2"
                                    selectedType = "pemasukan"
                                    inputAmount = ""
                                    inputDescription = ""
                                    selectedCalendar = com.example.ui.util.RtcTimeManager.nowCalendar()
                                    showAddDialog = true
                                }
                            )
                            Box(modifier = Modifier.weight(1f))
                        }
                    }
                }
            }

            
            }
            if (currentUser?.role == UserRole.SUPER_ADMIN || currentUser?.role == UserRole.ADMIN) {
            // Pengeluaran
            item {
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    colors = CardDefaults.cardColors(containerColor = cardBg)
                ) {
                    Column(modifier = Modifier.padding(16.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text("Pengeluaran", color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFFFFFFF) else androidx.compose.ui.graphics.Color(0xFF1A1A1A), fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text("Rp. ${String.format("%,d", pengeluaran.toLong()).replace(",", ".")}", color = errorRed, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                                Spacer(modifier = Modifier.width(8.dp))
                                IconButton(onClick = { fetchData() }, modifier = Modifier.size(24.dp)) {
                                    Icon(Icons.Default.Refresh, contentDescription = "Refresh", tint = primaryCyan)
                                }
                            }
                        }
                        Divider(modifier = Modifier.padding(vertical = 12.dp), color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFAAAAAA) else androidx.compose.ui.graphics.Color(0xFF666666).copy(alpha = 0.2f))
                        
                        val pengeluaranItems = listOf(
                            "Gaji Karyawan", "Pasang Baru",
                            "Perbaikan Alat", "Bayar Bandwidth",
                            "Bayar Kang Tagih", "Listrik / PDAM / Pulsa",
                            "Bayar Marketing", "Lain-lain"
                        )
                        
                        for (i in pengeluaranItems.indices step 2) {
                            Row(modifier = Modifier.fillMaxWidth()) {
                                val cat1 = pengeluaranItems[i]
                                PembukuanItem(
                                    cat1, 
                                    "Rp. ${ (categories[cat1] ?: 0.0).let { String.format("%,d", it.toLong()).replace(",", ".") } }", 
                                    errorRed, 
                                    modifier = Modifier.weight(1f).clickable {
                                        if (cat1 == "Lain-lain") {
                                            onNavigateToSemuaPembukuan("Pengeluaran")
                                        } else {
                                            selectedCategory = cat1
                                            selectedType = "pengeluaran"
                                            val detail = pengeluaranDetails.find { it.category == cat1 }
                                            inputAmount = ""
                                            inputDescription = ""
                                            selectedCalendar = com.example.ui.util.RtcTimeManager.nowCalendar()
                                            showAddDialog = true
                                        }
                                    }
                                )
                                if (i + 1 < pengeluaranItems.size) {
                                    val cat2 = pengeluaranItems[i + 1]
                                    PembukuanItem(
                                        cat2, 
                                        "Rp. ${ (categories[cat2] ?: 0.0).let { String.format("%,d", it.toLong()).replace(",", ".") } }", 
                                        errorRed, 
                                        modifier = Modifier.weight(1f).clickable {
                                            if (cat2 == "Lain-lain") {
                                                onNavigateToSemuaPembukuan("Pengeluaran")
                                            } else {
                                                selectedCategory = cat2
                                                selectedType = "pengeluaran"
                                                val detail = pengeluaranDetails.find { it.category == cat2 }
                                                inputAmount = ""
                                                inputDescription = ""
                                                selectedCalendar = com.example.ui.util.RtcTimeManager.nowCalendar()
                                                showAddDialog = true
                                            }
                                        }
                                    )
                                } else {
                                    Box(modifier = Modifier.weight(1f))
                                }
                            }
                            if (i < pengeluaranItems.size - 2) {
                                Spacer(modifier = Modifier.height(16.dp))
                            }
                        }
                    }
                }
            }

            
            }
            if (currentUser?.role == UserRole.SUPER_ADMIN || currentUser?.role == UserRole.ADMIN) {
            // Total Pendapatan
            item {
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    colors = CardDefaults.cardColors(containerColor = cardBg)
                ) {
                    Column(modifier = Modifier.padding(16.dp)) {
                        Text("Total Pendapatan", color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFFFFFFF) else androidx.compose.ui.graphics.Color(0xFF1A1A1A), fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                        Divider(modifier = Modifier.padding(vertical = 12.dp), color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFAAAAAA) else androidx.compose.ui.graphics.Color(0xFF666666).copy(alpha = 0.2f))
                        
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceEvenly,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                Text("Total Pemasukkan", color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFFFFFFF) else androidx.compose.ui.graphics.Color(0xFF1A1A1A), fontSize = 12.sp)
                                Text("Rp. ${ String.format("%,d", pemasukan.toLong()).replace(",", ".") }", color = successGreen, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                            }
                            Text("-", color = errorRed, fontSize = 24.sp, fontWeight = FontWeight.Bold)
                            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                Text("Total Pengeluaran", color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFFFFFFF) else androidx.compose.ui.graphics.Color(0xFF1A1A1A), fontSize = 12.sp)
                                Text("Rp. ${ String.format("%,d", pengeluaran.toLong()).replace(",", ".") }", color = errorRed, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                            }
                        }
                        
                        Spacer(modifier = Modifier.height(16.dp))
                        
                        Box(
                            modifier = Modifier
                                .align(Alignment.CenterHorizontally)
                                .clip(RoundedCornerShape(16.dp))
                                .background(successGreen)
                                .padding(horizontal = 24.dp, vertical = 8.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                Text("Pendapatan", color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFFFFFFF) else androidx.compose.ui.graphics.Color(0xFF1A1A1A), fontSize = 12.sp)
                                Text("Rp. ${ String.format("%,d", (pemasukan - pengeluaran).toLong()).replace(",", ".") }", color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFFFFFFF) else androidx.compose.ui.graphics.Color(0xFF1A1A1A), fontSize = 16.sp, fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                }
            }

            
            }
    
        // Menu Lain
            item {
                Column(modifier = Modifier.fillMaxWidth()) {
                    Text(
                        text = "Menu Lain",
                        color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFAAAAAA) else androidx.compose.ui.graphics.Color(0xFF666666),
                        fontSize = 12.sp,
                        modifier = Modifier.fillMaxWidth(),
                        textAlign = TextAlign.End
                    )
                    Spacer(modifier = Modifier.height(8.dp))
                    
                    Row(modifier = Modifier.fillMaxWidth()) {
                        if (currentUser?.role == UserRole.SUPER_ADMIN || currentUser?.role == UserRole.ADMIN) {
                            MenuLainItem(
                                icon = Icons.Default.AccountCircle,
                                title = "Uang di Admin",
                                tint = Color(0xFFFF9800),
                                modifier = Modifier.weight(1f),
                                onClick = onNavigateToUangDiAdmin
                            )
                        } else {
                            Spacer(modifier = Modifier.weight(1f))
                        }
                        MenuLainItem(
                            icon = Icons.Default.List,
                            title = "Semua Pembukuan",
                            tint = Color(0xFF03A9F4),
                            modifier = Modifier.weight(1f),
                            onClick = { onNavigateToSemuaPembukuan("") }
                        )
                    }
                    Spacer(modifier = Modifier.height(16.dp))
                    Row(modifier = Modifier.fillMaxWidth()) {
                        if (currentUser?.role == UserRole.SUPER_ADMIN || currentUser?.role == UserRole.ADMIN || currentUser?.role == UserRole.COLLECTOR) {
                            MenuLainItem(
                                icon = Icons.Default.DirectionsRun,
                                title = "Pembyrn By Admin",
                                tint = Color(0xFF4CAF50),
                                modifier = Modifier.weight(1f),
                                onClick = onNavigateToPembayaranByAdmin
                            )
                        } else {
                            Spacer(modifier = Modifier.weight(1f))
                        }
                        
                        if (currentUser?.role == UserRole.SUPER_ADMIN || currentUser?.role == UserRole.ADMIN) {
                            MenuLainItem(
                                icon = Icons.Default.PieChart,
                                title = "Rangkuman Keuangan",
                                tint = Color(0xFFFFC107),
                                modifier = Modifier.weight(1f),
                                onClick = onNavigateToRangkuman
                            )
                        } else {
                            Spacer(modifier = Modifier.weight(1f))
                        }
                    }
                    Spacer(modifier = Modifier.height(16.dp))
                    Row(modifier = Modifier.fillMaxWidth()) {
                        MenuLainItem(
                            icon = Icons.Default.TableView,
                            title = "Mutasi Pembukuan",
                            tint = Color(0xFF00E5FF),
                            modifier = Modifier
                                .weight(1f)
                                .testTag("menu_mutasi_pembukuan"),
                            onClick = { onNavigateToMutasiPembukuan(selectedMonth, selectedYear) }
                        )
                        Spacer(modifier = Modifier.weight(1f))
                    }
                }
            }
        }
        if (showAddDialog) {
            AlertDialog(
                onDismissRequest = { showAddDialog = false; selectedImageUri = null },
                containerColor = cardBg,
                title = { Text("Input Nominal ($selectedCategory)", color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFFFFFFF) else androidx.compose.ui.graphics.Color(0xFF1A1A1A), fontWeight = FontWeight.Bold) },
                text = {
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        OutlinedTextField(
                            value = inputAmount,
                            onValueChange = { inputAmount = it },
                            label = { Text("Nominal (Rp)", color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFAAAAAA) else androidx.compose.ui.graphics.Color(0xFF666666)) },
                            keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = androidx.compose.ui.text.input.KeyboardType.Number),
                            colors = OutlinedTextFieldDefaults.colors(
                                focusedBorderColor = primaryCyan, unfocusedBorderColor = textSecondary,
                                focusedTextColor = textMain, unfocusedTextColor = textMain
                            ),
                            modifier = Modifier.fillMaxWidth()
                        )
                        OutlinedTextField(
                            value = inputDescription,
                            onValueChange = { inputDescription = it },
                            label = { Text("Keterangan", color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFAAAAAA) else androidx.compose.ui.graphics.Color(0xFF666666)) },
                            colors = OutlinedTextFieldDefaults.colors(
                                focusedBorderColor = primaryCyan, unfocusedBorderColor = textSecondary,
                                focusedTextColor = textMain, unfocusedTextColor = textMain
                            ),
                            modifier = Modifier.fillMaxWidth()
                        )

                        // Waktu & Tanggal Transaksi
                        val dateTimeDisplay = remember(selectedCalendar) {
                            SimpleDateFormat("dd MMMM yyyy, HH:mm", Locale("id", "ID")).format(selectedCalendar.time)
                        }
                        Column {
                            Text("Waktu & Tanggal Transaksi", color = textSecondary, fontSize = 12.sp)
                            Spacer(modifier = Modifier.height(4.dp))
                            Surface(
                                color = textSecondary.copy(alpha = 0.08f),
                                shape = RoundedCornerShape(8.dp),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(horizontal = 12.dp, vertical = 8.dp),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                                        Icon(Icons.Default.Schedule, contentDescription = null, tint = primaryCyan, modifier = Modifier.size(20.dp))
                                        Spacer(modifier = Modifier.width(8.dp))
                                        Text(dateTimeDisplay, color = textMain, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                                    }
                                    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                        IconButton(
                                            onClick = {
                                                val year = selectedCalendar.get(Calendar.YEAR)
                                                val month = selectedCalendar.get(Calendar.MONTH)
                                                val day = selectedCalendar.get(Calendar.DAY_OF_MONTH)
                                                DatePickerDialog(context, { _, y, m, d ->
                                                    val newCal = selectedCalendar.clone() as Calendar
                                                    newCal.set(Calendar.YEAR, y)
                                                    newCal.set(Calendar.MONTH, m)
                                                    newCal.set(Calendar.DAY_OF_MONTH, d)
                                                    selectedCalendar = newCal
                                                }, year, month, day).show()
                                            },
                                            modifier = Modifier.size(32.dp)
                                        ) {
                                            Icon(Icons.Default.CalendarToday, contentDescription = "Ubah Tanggal", tint = primaryCyan, modifier = Modifier.size(18.dp))
                                        }
                                        IconButton(
                                            onClick = {
                                                val hour = selectedCalendar.get(Calendar.HOUR_OF_DAY)
                                                val minute = selectedCalendar.get(Calendar.MINUTE)
                                                TimePickerDialog(context, { _, h, min ->
                                                    val newCal = selectedCalendar.clone() as Calendar
                                                    newCal.set(Calendar.HOUR_OF_DAY, h)
                                                    newCal.set(Calendar.MINUTE, min)
                                                    selectedCalendar = newCal
                                                }, hour, minute, true).show()
                                            },
                                            modifier = Modifier.size(32.dp)
                                        ) {
                                            Icon(Icons.Default.AccessTime, contentDescription = "Ubah Jam", tint = primaryCyan, modifier = Modifier.size(18.dp))
                                        }
                                    }
                                }
                            }
                        }

                        // Input Gambar/Foto Invoice (Opsional)
                        Column(modifier = Modifier.fillMaxWidth()) {
                            Text("Foto Invoice / Bukti (Opsional)", color = textSecondary, fontSize = 12.sp)
                            Spacer(modifier = Modifier.height(6.dp))
                            if (selectedImageUri != null) {
                                Box(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .height(130.dp)
                                        .clip(RoundedCornerShape(8.dp))
                                        .background(Color.Black.copy(alpha = 0.1f)),
                                    contentAlignment = Alignment.Center
                                ) {
                                    AsyncImage(
                                        model = selectedImageUri,
                                        contentDescription = "Preview Invoice",
                                        modifier = Modifier.fillMaxSize()
                                    )
                                    IconButton(
                                        onClick = { selectedImageUri = null },
                                        modifier = Modifier
                                            .align(Alignment.TopEnd)
                                            .padding(4.dp)
                                            .size(28.dp)
                                            .background(Color.Black.copy(alpha = 0.6f), CircleShape)
                                    ) {
                                        Icon(Icons.Default.Close, contentDescription = "Hapus Gambar", tint = Color.White, modifier = Modifier.size(16.dp))
                                    }
                                }
                            } else {
                                OutlinedButton(
                                    onClick = {
                                        photoPickerLauncher.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                                    },
                                    modifier = Modifier.fillMaxWidth(),
                                    shape = RoundedCornerShape(8.dp),
                                    colors = ButtonDefaults.outlinedButtonColors(contentColor = primaryCyan)
                                ) {
                                    Icon(Icons.Default.AddAPhoto, contentDescription = null, modifier = Modifier.size(18.dp))
                                    Spacer(modifier = Modifier.width(8.dp))
                                    Text("Pilih Foto Invoice", fontSize = 13.sp)
                                }
                            }
                        }
                    }
                },
                confirmButton = {
                    Button(
                        onClick = {
                            if (isSaving) return@Button
                            isSaving = true
                            coroutineScope.launch {
                                try {
                                    var imageUrl: String? = null
                                    val imgUri = selectedImageUri
                                    if (imgUri != null) {
                                        val bytes = com.example.ui.util.ImageCompressor.compressImageUri(context, imgUri)
                                        if (bytes != null) {
                                            val mimeType = "image/jpeg"
                                            val reqFile = bytes.toRequestBody(mimeType.toMediaTypeOrNull())
                                            val part = MultipartBody.Part.createFormData("image", "invoice_${System.currentTimeMillis()}.jpg", reqFile)
                                            val uploadRes = ApiClient.apiService.uploadInvoiceImage(part)
                                            imageUrl = uploadRes.url ?: uploadRes.image_url
                                        }
                                    }

                                    val amount = inputAmount.replace(Regex("[^0-9]"), "").toLongOrNull() ?: 0L
                                    val formattedCreatedAt = SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.getDefault()).format(selectedCalendar.time)
                                    ApiClient.apiService.addPembukuan(
                                        com.example.ui.data.remote.PembukuanRequest(
                                            selectedType,
                                            selectedCategory,
                                            amount.toDouble(),
                                            inputDescription,
                                            image_url = imageUrl,
                                            created_at = formattedCreatedAt
                                        )
                                    )
                                    fetchData()
                                    showAddDialog = false
                                    selectedImageUri = null
                                } catch (e: Exception) {
                                    e.printStackTrace()
                                } finally {
                                    isSaving = false
                                }
                            }
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = primaryCyan, contentColor = Color.Black),
                        enabled = !isSaving
                    ) {
                        Text(if (isSaving) "Menyimpan..." else "Simpan", fontWeight = FontWeight.Bold)
                    }
                },
                dismissButton = {
                    TextButton(onClick = { showAddDialog = false; selectedImageUri = null }) {
                        Text("Batal", color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFFFFFFF) else androidx.compose.ui.graphics.Color(0xFF1A1A1A))
                    }
                },
                properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
                modifier = Modifier.fillMaxWidth(0.9f)
            )
        }
    }
}

@Composable
fun PembukuanItem(title: String, value: String, valueColor: Color, modifier: Modifier = Modifier) {
    Column(
        modifier = modifier,
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(4.dp)
    ) {
        Text(title, color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFFFFFFF) else androidx.compose.ui.graphics.Color(0xFF1A1A1A), fontSize = 12.sp, textAlign = TextAlign.Center)
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(value, color = valueColor, fontSize = 14.sp, fontWeight = FontWeight.Bold)
            Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null, tint = Color.Gray, modifier = Modifier.size(16.dp))
        }
    }
}

@Composable
fun MenuLainItem(icon: ImageVector, title: String, tint: Color, modifier: Modifier = Modifier, onClick: () -> Unit = {}) {
    Column(
        modifier = modifier
            .clip(RoundedCornerShape(12.dp))
            .clickable(onClick = onClick)
            .padding(16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Icon(icon, contentDescription = null, tint = tint, modifier = Modifier.size(36.dp))
        Text(title, color = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFFFFFFF) else androidx.compose.ui.graphics.Color(0xFF1A1A1A), fontSize = 12.sp, textAlign = TextAlign.Center)
    }
}
