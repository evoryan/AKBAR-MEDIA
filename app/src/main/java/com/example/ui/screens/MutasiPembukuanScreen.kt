package com.example.ui.screens

import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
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
import com.example.ui.data.SettingsManager
import com.example.ui.data.remote.ApiClient
import com.example.ui.data.remote.PembukuanItem
import com.example.ui.util.ExcelExporter
import com.example.ui.util.MutasiRowUi
import com.example.ui.util.RtcTimeManager
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.text.NumberFormat
import java.util.Locale

private fun formatRupiahMutasi(amount: Long): String {
    val formatter = NumberFormat.getNumberInstance(Locale.forLanguageTag("id-ID"))
    return "Rp ${formatter.format(amount)}"
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MutasiPembukuanScreen(
    initialMonth: String = "",
    initialYear: String = "",
    onBack: () -> Unit
) {
    val context = LocalContext.current
    val coroutineScope = rememberCoroutineScope()
    val isDark = MaterialTheme.colorScheme.background.luminance() < 0.5f

    val bgMain = if (isDark) Color(0xFF0A0A0A) else Color(0xFFF1F5F9)
    val headerBg = if (isDark) Color(0xFF1F0216) else Color(0xFFE2E8F0)
    val cardBg = if (isDark) Color(0xFF11111A) else Color(0xFFFFFFFF)
    val surfaceVariantBg = if (isDark) Color(0xFF1A1D2B) else Color(0xFFF8FAFC)
    val textMain = if (isDark) Color(0xFFFFFFFF) else Color(0xFF0F172A)
    val textSecondary = if (isDark) Color(0xFF94A3B8) else Color(0xFF475569)
    val primaryAccent = if (isDark) Color(0xFF00E5FF) else Color(0xFF0265DC)
    val successGreen = Color(0xFF00C853)
    val errorRed = Color(0xFFFF5252)
    val warningAmber = Color(0xFFFF9800)

    var rtcCurrentMonth by remember { mutableStateOf(RtcTimeManager.currentIndoMonth()) }
    var rtcCurrentYear by remember { mutableStateOf(RtcTimeManager.currentYearString()) }

    val monthOptions = remember { listOf("Semua Bulan") + RtcTimeManager.INDO_MONTHS }
    val yearOptions = remember(rtcCurrentYear) {
        listOf("Semua Tahun") + RtcTimeManager.getSelectableYears()
    }

    var selectedMonth by remember {
        mutableStateOf(initialMonth.ifBlank { rtcCurrentMonth })
    }
    var selectedYear by remember {
        mutableStateOf(initialYear.ifBlank { rtcCurrentYear })
    }
    var monthDropdownExpanded by remember { mutableStateOf(false) }
    var yearDropdownExpanded by remember { mutableStateOf(false) }

    var selectedTypeFilter by remember { mutableStateOf("Semua") }
    var searchQuery by remember { mutableStateOf("") }
    var newestFirst by remember { mutableStateOf(true) }

    var rawItems by remember { mutableStateOf<List<PembukuanItem>>(emptyList()) }
    var isLoading by remember { mutableStateOf(true) }
    var isExporting by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(Unit) {
        while (true) {
            val latestMonth = RtcTimeManager.currentIndoMonth()
            val latestYear = RtcTimeManager.currentYearString()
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

    fun loadMutasi(m: String = selectedMonth, y: String = selectedYear) {
        coroutineScope.launch {
            isLoading = true
            errorMessage = null
            try {
                val allParam = if (m == "Semua Bulan" || y == "Semua Tahun") "true" else null
                val res = withContext(Dispatchers.IO) {
                    ApiClient.apiService.getAllPembukuan(
                        month = m,
                        year = y,
                        all = allParam
                    )
                }
                rawItems = res
            } catch (e: Exception) {
                errorMessage = e.message ?: "Gagal memuat data mutasi pembukuan"
            } finally {
                isLoading = false
            }
        }
    }

    LaunchedEffect(selectedMonth, selectedYear) {
        loadMutasi(selectedMonth, selectedYear)
    }

    val filteredItems by remember(rawItems, selectedTypeFilter, searchQuery) {
        derivedStateOf {
            rawItems.filter { item ->
                val rawType = item.type.lowercase(Locale.ROOT)
                val matchesType = when (selectedTypeFilter) {
                    "Pemasukan" -> rawType.contains("pemasukan") || (!rawType.contains("pengeluaran") && !rawType.contains("setor") && item.amount >= 0)
                    "Pengeluaran" -> rawType.contains("pengeluaran") || item.amount < 0
                    "Setor" -> rawType.contains("setor")
                    else -> true
                }
                if (!matchesType) return@filter false

                if (searchQuery.isBlank()) return@filter true
                val q = searchQuery.trim().lowercase(Locale.ROOT)
                (item.description ?: "").lowercase(Locale.ROOT).contains(q) ||
                    (item.category ?: "").lowercase(Locale.ROOT).contains(q) ||
                    (item.admin_name ?: "").lowercase(Locale.ROOT).contains(q)
            }
        }
    }

    val mutasiSummary by remember(filteredItems) {
        derivedStateOf { ExcelExporter.buildMutasiSummary(filteredItems) }
    }

    val displayedRows by remember(mutasiSummary, newestFirst) {
        derivedStateOf {
            if (newestFirst) mutasiSummary.rowsNewestFirst else mutasiSummary.rowsAscending
        }
    }

    val periodLabel = remember(selectedMonth, selectedYear) {
        when {
            selectedMonth == "Semua Bulan" && selectedYear == "Semua Tahun" -> "Semua Waktu"
            selectedMonth == "Semua Bulan" -> "Tahun $selectedYear"
            selectedYear == "Semua Tahun" -> "$selectedMonth (Semua Tahun)"
            else -> "$selectedMonth $selectedYear"
        }
    }

    val defaultFileName = remember(selectedMonth, selectedYear, selectedTypeFilter) {
        val mSlug = selectedMonth.replace(" ", "_")
        val ySlug = selectedYear.replace(" ", "_")
        val tSlug = if (selectedTypeFilter == "Semua") "" else "_${selectedTypeFilter}"
        "Mutasi_Pembukuan_${mSlug}_${ySlug}${tSlug}.xls"
    }

    val createXlsLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.CreateDocument("application/vnd.ms-excel")
    ) { uri ->
        if (uri != null) {
            isExporting = true
            coroutineScope.launch {
                try {
                    val bytes = withContext(Dispatchers.Default) {
                        ExcelExporter.generateMutasiPembukuanXls(
                            items = filteredItems,
                            periodLabel = periodLabel,
                            filterLabel = selectedTypeFilter,
                            companyName = SettingsManager.companyName
                        )
                    }
                    withContext(Dispatchers.IO) {
                        context.contentResolver.openOutputStream(uri)?.use { out ->
                            out.write(bytes)
                            out.flush()
                        } ?: throw IllegalStateException("Tidak dapat membuka file tujuan")
                    }
                    Toast.makeText(
                        context,
                        "Berhasil mengekspor ${filteredItems.size} mutasi ke .xls",
                        Toast.LENGTH_LONG
                    ).show()
                } catch (e: Exception) {
                    Toast.makeText(
                        context,
                        "Gagal menyimpan .xls: ${e.message}",
                        Toast.LENGTH_LONG
                    ).show()
                } finally {
                    isExporting = false
                }
            }
        }
    }

    Scaffold(
        containerColor = bgMain,
        topBar = {
            TopAppBar(
                title = {
                    Column {
                        Text(
                            "Mutasi Pembukuan",
                            color = textMain,
                            fontSize = 18.sp,
                            fontWeight = FontWeight.Bold
                        )
                        Text(
                            "Ekspor laporan keuangan (.xls)",
                            color = textSecondary,
                            fontSize = 11.sp
                        )
                    }
                },
                navigationIcon = {
                    IconButton(
                        onClick = onBack,
                        modifier = Modifier.testTag("btn_back_mutasi_pembukuan")
                    ) {
                        Icon(
                            Icons.AutoMirrored.Filled.ArrowBack,
                            contentDescription = "Kembali",
                            tint = textMain
                        )
                    }
                },
                actions = {
                    IconButton(
                        onClick = { newestFirst = !newestFirst },
                        modifier = Modifier.testTag("btn_toggle_sort_mutasi")
                    ) {
                        Icon(
                            Icons.Default.SwapVert,
                            contentDescription = if (newestFirst) "Urutkan Terlama" else "Urutkan Terbaru",
                            tint = primaryAccent
                        )
                    }
                    IconButton(
                        onClick = { loadMutasi() },
                        modifier = Modifier.testTag("btn_refresh_mutasi")
                    ) {
                        Icon(
                            Icons.Default.Refresh,
                            contentDescription = "Muat Ulang Data",
                            tint = primaryAccent
                        )
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = headerBg)
            )
        },
        bottomBar = {
            Surface(
                color = cardBg,
                tonalElevation = 8.dp,
                shadowElevation = 8.dp
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp, vertical = 12.dp),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    OutlinedButton(
                        onClick = {
                            if (filteredItems.isEmpty() || isExporting) return@OutlinedButton
                            isExporting = true
                            coroutineScope.launch {
                                try {
                                    val bytes = withContext(Dispatchers.Default) {
                                        ExcelExporter.generateMutasiPembukuanXls(
                                            items = filteredItems,
                                            periodLabel = periodLabel,
                                            filterLabel = selectedTypeFilter,
                                            companyName = SettingsManager.companyName
                                        )
                                    }
                                    ExcelExporter.writeAndShareXls(
                                        context = context,
                                        fileName = defaultFileName,
                                        bytes = bytes
                                    )
                                } catch (e: Exception) {
                                    Toast.makeText(
                                        context,
                                        "Gagal membagikan .xls: ${e.message}",
                                        Toast.LENGTH_LONG
                                    ).show()
                                } finally {
                                    isExporting = false
                                }
                            }
                        },
                        enabled = filteredItems.isNotEmpty() && !isExporting && !isLoading,
                        modifier = Modifier
                            .weight(1f)
                            .heightIn(min = 48.dp)
                            .testTag("btn_share_mutasi_xls"),
                        shape = RoundedCornerShape(12.dp)
                    ) {
                        Icon(
                            Icons.Default.Share,
                            contentDescription = "Bagikan File XLS",
                            modifier = Modifier.size(18.dp)
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("Bagikan .XLS", fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                    }

                    Button(
                        onClick = {
                            if (filteredItems.isEmpty() || isExporting) return@Button
                            createXlsLauncher.launch(defaultFileName)
                        },
                        enabled = filteredItems.isNotEmpty() && !isExporting && !isLoading,
                        colors = ButtonDefaults.buttonColors(
                            containerColor = successGreen,
                            contentColor = Color.White
                        ),
                        modifier = Modifier
                            .weight(1.3f)
                            .heightIn(min = 48.dp)
                            .testTag("btn_export_mutasi_xls"),
                        shape = RoundedCornerShape(12.dp)
                    ) {
                        if (isExporting) {
                            CircularProgressIndicator(
                                color = Color.White,
                                strokeWidth = 2.dp,
                                modifier = Modifier.size(18.dp)
                            )
                        } else {
                            Icon(
                                Icons.Default.FileDownload,
                                contentDescription = "Simpan File XLS",
                                modifier = Modifier.size(18.dp)
                            )
                        }
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(
                            if (isExporting) "Mengekspor..." else "Ekspor .XLS",
                            fontWeight = FontWeight.Bold,
                            fontSize = 13.sp
                        )
                    }
                }
            }
        }
    ) { innerPadding ->
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
                .padding(horizontal = 16.dp),
            contentPadding = PaddingValues(top = 14.dp, bottom = 20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            // Period Selector Card
            item {
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    colors = CardDefaults.cardColors(containerColor = cardBg),
                    shape = RoundedCornerShape(16.dp)
                ) {
                    Column(
                        modifier = Modifier.padding(14.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                "Periode Mutasi",
                                color = textSecondary,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Medium
                            )
                            Text(
                                "${displayedRows.size} Transaksi",
                                color = primaryAccent,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold
                            )
                        }

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Box(modifier = Modifier.weight(1.2f)) {
                                Surface(
                                    color = surfaceVariantBg,
                                    shape = RoundedCornerShape(10.dp),
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .heightIn(min = 48.dp)
                                        .clip(RoundedCornerShape(10.dp))
                                        .clickable { monthDropdownExpanded = true }
                                        .testTag("dropdown_mutasi_month")
                                ) {
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .padding(horizontal = 12.dp, vertical = 12.dp),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Text(
                                            selectedMonth,
                                            color = textMain,
                                            fontSize = 14.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                        Icon(
                                            Icons.Default.ArrowDropDown,
                                            contentDescription = "Pilih Bulan",
                                            tint = primaryAccent
                                        )
                                    }
                                }
                                DropdownMenu(
                                    expanded = monthDropdownExpanded,
                                    onDismissRequest = { monthDropdownExpanded = false },
                                    containerColor = cardBg
                                ) {
                                    monthOptions.forEach { month ->
                                        DropdownMenuItem(
                                            text = { Text(month, color = textMain) },
                                            onClick = {
                                                selectedMonth = month
                                                monthDropdownExpanded = false
                                            }
                                        )
                                    }
                                }
                            }

                            Box(modifier = Modifier.weight(0.9f)) {
                                Surface(
                                    color = surfaceVariantBg,
                                    shape = RoundedCornerShape(10.dp),
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .heightIn(min = 48.dp)
                                        .clip(RoundedCornerShape(10.dp))
                                        .clickable { yearDropdownExpanded = true }
                                        .testTag("dropdown_mutasi_year")
                                ) {
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .padding(horizontal = 12.dp, vertical = 12.dp),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Text(
                                            selectedYear,
                                            color = textMain,
                                            fontSize = 14.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                        Icon(
                                            Icons.Default.ArrowDropDown,
                                            contentDescription = "Pilih Tahun",
                                            tint = primaryAccent
                                        )
                                    }
                                }
                                DropdownMenu(
                                    expanded = yearDropdownExpanded,
                                    onDismissRequest = { yearDropdownExpanded = false },
                                    containerColor = cardBg
                                ) {
                                    yearOptions.forEach { year ->
                                        DropdownMenuItem(
                                            text = { Text(year, color = textMain) },
                                            onClick = {
                                                selectedYear = year
                                                yearDropdownExpanded = false
                                            }
                                        )
                                    }
                                }
                            }
                        }

                        // Filter Chips
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            listOf("Semua", "Pemasukan", "Pengeluaran", "Setor").forEach { typeOption ->
                                val selected = selectedTypeFilter == typeOption
                                FilterChip(
                                    selected = selected,
                                    onClick = { selectedTypeFilter = typeOption },
                                    label = {
                                        Text(
                                            typeOption,
                                            fontSize = 12.sp,
                                            fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium
                                        )
                                    },
                                    modifier = Modifier.testTag("chip_mutasi_${typeOption.lowercase(Locale.ROOT)}")
                                )
                            }
                        }

                        // Search Bar
                        OutlinedTextField(
                            value = searchQuery,
                            onValueChange = { searchQuery = it },
                            placeholder = {
                                Text(
                                    "Cari keterangan, kategori, atau admin...",
                                    color = textSecondary,
                                    fontSize = 13.sp
                                )
                            },
                            leadingIcon = {
                                Icon(
                                    Icons.Default.Search,
                                    contentDescription = "Cari Mutasi",
                                    tint = textSecondary
                                )
                            },
                            trailingIcon = {
                                if (searchQuery.isNotEmpty()) {
                                    IconButton(onClick = { searchQuery = "" }) {
                                        Icon(
                                            Icons.Default.Close,
                                            contentDescription = "Hapus Pencarian",
                                            tint = textSecondary
                                        )
                                    }
                                }
                            },
                            singleLine = true,
                            shape = RoundedCornerShape(12.dp),
                            colors = OutlinedTextFieldDefaults.colors(
                                focusedBorderColor = primaryAccent,
                                unfocusedBorderColor = textSecondary.copy(alpha = 0.35f),
                                focusedTextColor = textMain,
                                unfocusedTextColor = textMain
                            ),
                            modifier = Modifier
                                .fillMaxWidth()
                                .testTag("input_search_mutasi")
                        )
                    }
                }
            }

            // Summary Card
            item {
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    colors = CardDefaults.cardColors(containerColor = cardBg),
                    shape = RoundedCornerShape(16.dp)
                ) {
                    Column(
                        modifier = Modifier.padding(14.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            MutasiSummaryMetric(
                                label = "Total Pemasukan",
                                value = formatRupiahMutasi(mutasiSummary.totalPemasukan),
                                valueColor = successGreen,
                                containerColor = successGreen.copy(alpha = 0.1f),
                                modifier = Modifier.weight(1f)
                            )
                            MutasiSummaryMetric(
                                label = "Total Pengeluaran",
                                value = formatRupiahMutasi(mutasiSummary.totalPengeluaran),
                                valueColor = errorRed,
                                containerColor = errorRed.copy(alpha = 0.1f),
                                modifier = Modifier.weight(1f)
                            )
                        }

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            MutasiSummaryMetric(
                                label = "Total Setor Admin",
                                value = formatRupiahMutasi(mutasiSummary.totalSetor),
                                valueColor = warningAmber,
                                containerColor = warningAmber.copy(alpha = 0.1f),
                                modifier = Modifier.weight(1f)
                            )
                            val netColor = if (mutasiSummary.netBalance >= 0) primaryAccent else errorRed
                            MutasiSummaryMetric(
                                label = "Saldo Bersih (Net)",
                                value = formatRupiahMutasi(mutasiSummary.netBalance),
                                valueColor = netColor,
                                containerColor = netColor.copy(alpha = 0.1f),
                                modifier = Modifier.weight(1f)
                            )
                        }
                    }
                }
            }

            // Content State: Loading / Error / Empty / List
            if (isLoading) {
                item {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 40.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            CircularProgressIndicator(color = primaryAccent)
                            Spacer(modifier = Modifier.height(10.dp))
                            Text("Memuat mutasi pembukuan...", color = textSecondary, fontSize = 13.sp)
                        }
                    }
                }
            } else if (errorMessage != null) {
                item {
                    Card(
                        modifier = Modifier.fillMaxWidth(),
                        colors = CardDefaults.cardColors(containerColor = errorRed.copy(alpha = 0.12f)),
                        shape = RoundedCornerShape(14.dp)
                    ) {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(16.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Icon(Icons.Default.ErrorOutline, contentDescription = null, tint = errorRed)
                            Text(
                                errorMessage ?: "Terjadi kesalahan",
                                color = textMain,
                                fontSize = 13.sp
                            )
                            Button(onClick = { loadMutasi() }) {
                                Text("Coba Lagi")
                            }
                        }
                    }
                }
            } else if (displayedRows.isEmpty()) {
                item {
                    Card(
                        modifier = Modifier.fillMaxWidth(),
                        colors = CardDefaults.cardColors(containerColor = cardBg),
                        shape = RoundedCornerShape(16.dp)
                    ) {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(28.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Icon(
                                Icons.Default.TableView,
                                contentDescription = null,
                                tint = textSecondary.copy(alpha = 0.6f),
                                modifier = Modifier.size(44.dp)
                            )
                            Text(
                                "Belum ada data mutasi",
                                color = textMain,
                                fontSize = 15.sp,
                                fontWeight = FontWeight.SemiBold
                            )
                            Text(
                                "Tidak ada transaksi pada periode $periodLabel dengan filter saat ini.",
                                color = textSecondary,
                                fontSize = 12.sp
                            )
                        }
                    }
                }
            } else {
                items(displayedRows, key = { it.item.id }) { row ->
                    MutasiPreviewRowCard(
                        row = row,
                        cardBg = cardBg,
                        textMain = textMain,
                        textSecondary = textSecondary,
                        successGreen = successGreen,
                        errorRed = errorRed,
                        warningAmber = warningAmber,
                        primaryAccent = primaryAccent
                    )
                }
            }
        }
    }
}

@Composable
private fun MutasiSummaryMetric(
    label: String,
    value: String,
    valueColor: Color,
    containerColor: Color,
    modifier: Modifier = Modifier
) {
    Surface(
        modifier = modifier,
        color = containerColor,
        shape = RoundedCornerShape(12.dp)
    ) {
        Column(
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            Text(
                label,
                color = valueColor.copy(alpha = 0.9f),
                fontSize = 11.sp,
                fontWeight = FontWeight.Medium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            Text(
                value,
                color = valueColor,
                fontSize = 14.sp,
                fontWeight = FontWeight.Bold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@Composable
private fun MutasiPreviewRowCard(
    row: MutasiRowUi,
    cardBg: Color,
    textMain: Color,
    textSecondary: Color,
    successGreen: Color,
    errorRed: Color,
    warningAmber: Color,
    primaryAccent: Color
) {
    val item = row.item
    val (badgeLabel, badgeColor, amountText) = when {
        row.setor > 0 -> Triple("SETOR", warningAmber, formatRupiahMutasi(row.setor))
        row.credit > 0 -> Triple("KELUAR", errorRed, "- ${formatRupiahMutasi(row.credit)}")
        else -> Triple("MASUK", successGreen, "+ ${formatRupiahMutasi(row.debit)}")
    }

    Card(
        modifier = Modifier.fillMaxWidth(),
        colors = CardDefaults.cardColors(containerColor = cardBg),
        shape = RoundedCornerShape(14.dp)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.weight(1f)
                ) {
                    Surface(
                        color = badgeColor.copy(alpha = 0.16f),
                        shape = RoundedCornerShape(6.dp)
                    ) {
                        Text(
                            badgeLabel,
                            color = badgeColor,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.padding(horizontal = 7.dp, vertical = 3.dp)
                        )
                    }
                    Text(
                        item.category?.ifBlank { "-" } ?: "-",
                        color = textSecondary,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Medium,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }

                Text(
                    amountText,
                    color = badgeColor,
                    fontSize = 14.sp,
                    fontWeight = FontWeight.Bold
                )
            }

            Text(
                item.description?.ifBlank { "-" } ?: "-",
                color = textMain,
                fontSize = 14.sp,
                fontWeight = FontWeight.SemiBold,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis
            )

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    "${row.formattedDate} • ${item.admin_name?.ifBlank { "Admin" } ?: "Admin"}",
                    color = textSecondary,
                    fontSize = 11.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f)
                )
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    "Saldo: ${formatRupiahMutasi(row.runningBalance)}",
                    color = primaryAccent,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.SemiBold
                )
            }
        }
    }
}
