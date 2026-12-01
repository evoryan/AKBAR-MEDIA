package com.example.ui.screens

import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Chat
import androidx.compose.material.icons.filled.Send
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.ArrowDropDown
import androidx.compose.material.icons.filled.Warning

import android.widget.Toast

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.Receipt
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Router
import androidx.compose.material.icons.filled.Payments
import androidx.compose.material.icons.filled.DoneAll
import androidx.compose.foundation.BorderStroke
import androidx.compose.material3.*
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.combinedClickable
import com.example.ui.data.remote.LoginRequest
import com.example.ui.data.UserRole
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.runtime.LaunchedEffect
import com.example.ui.data.remote.ApiClient
import com.example.ui.data.remote.DeleteBillingRequest
import kotlinx.coroutines.launch
import com.example.ui.data.UserSession
import android.content.Intent
import androidx.compose.foundation.Image
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.core.content.FileProvider
import androidx.print.PrintHelper

import androidx.compose.material3.TabRowDefaults.tabIndicatorOffset
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

private val dateToMillisCache = java.util.concurrent.ConcurrentHashMap<String, Long>()
private val regDateToMillisCache = java.util.concurrent.ConcurrentHashMap<String, Long>()
private val monthDateRangeCache = java.util.concurrent.ConcurrentHashMap<String, Pair<Long, Long>>()

private val DEFAULT_INDO_MONTHS = listOf(
    "Januari", "Februari", "Maret", "April", "Mei", "Juni",
    "Juli", "Agustus", "September", "Oktober", "November", "Desember"
)
private val DEFAULT_ENG_MONTHS = listOf(
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
)

fun parseDateToMillis(dateStr: String?): Long? {
    if (dateStr.isNullOrBlank()) return null
    val key = dateStr.trim()
    val cached = dateToMillisCache[key]
    if (cached != null) return if (cached == -1L) null else cached

    val formats = listOf(
        "yyyy-MM-dd HH:mm:ss",
        "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",
        "yyyy-MM-dd'T'HH:mm:ss'Z'",
        "yyyy-MM-dd'T'HH:mm:ss",
        "yyyy-MM-dd",
        "dd/MM/yyyy HH:mm:ss",
        "dd/MM/yyyy",
        "dd-MM-yyyy HH:mm:ss",
        "dd-MM-yyyy",
        "yyyy/MM/dd"
    )
    for (fmt in formats) {
        try {
            val sdf = java.text.SimpleDateFormat(fmt, java.util.Locale.getDefault())
            sdf.isLenient = true
            val d = sdf.parse(key)
            if (d != null) {
                dateToMillisCache[key] = d.time
                return d.time
            }
        } catch (_: Exception) {}
    }
    dateToMillisCache[key] = -1L
    return null
}

fun getMonthDateRange(monthIdx: Int, yearInt: Int): Pair<Long, Long> {
    val cacheKey = "$yearInt-$monthIdx"
    monthDateRangeCache[cacheKey]?.let { return it }

    val startCal = java.util.Calendar.getInstance().apply {
        set(java.util.Calendar.YEAR, yearInt)
        set(java.util.Calendar.MONTH, monthIdx)
        set(java.util.Calendar.DAY_OF_MONTH, 1)
        set(java.util.Calendar.HOUR_OF_DAY, 0)
        set(java.util.Calendar.MINUTE, 0)
        set(java.util.Calendar.SECOND, 0)
        set(java.util.Calendar.MILLISECOND, 0)
    }
    val endCal = java.util.Calendar.getInstance().apply {
        set(java.util.Calendar.YEAR, yearInt)
        set(java.util.Calendar.MONTH, monthIdx)
        val maxDay = getActualMaximum(java.util.Calendar.DAY_OF_MONTH)
        set(java.util.Calendar.DAY_OF_MONTH, maxDay)
        set(java.util.Calendar.HOUR_OF_DAY, 23)
        set(java.util.Calendar.MINUTE, 59)
        set(java.util.Calendar.SECOND, 59)
        set(java.util.Calendar.MILLISECOND, 999)
    }
    val range = Pair(startCal.timeInMillis, endCal.timeInMillis)
    monthDateRangeCache[cacheKey] = range
    return range
}

fun isTagihanInMonthRecap(
    t: com.example.ui.data.local.TagihanEntity,
    month: String,
    year: String,
    monthsList: List<String> = DEFAULT_INDO_MONTHS
): Boolean {
    val monthIdx = monthsList.indexOfFirst { it.equals(month, ignoreCase = true) }
    if (monthIdx < 0) return false
    val yearInt = year.trim().toIntOrNull() ?: return false
    val yearStr = yearInt.toString()

    val monthNumberStr = if (monthIdx + 1 < 10) "0${monthIdx + 1}" else "${monthIdx + 1}"
    val monthNumberSingle = (monthIdx + 1).toString()
    val engMonthName = if (monthIdx in DEFAULT_ENG_MONTHS.indices) DEFAULT_ENG_MONTHS[monthIdx] else ""

    val tBulanTrim = t.bulan.trim()

    // 1. Jika field bulan tidak kosong, wajib cocok dengan bulan terpilih (jangan tertimpa oleh created_at bulan lain)
    if (tBulanTrim.isNotEmpty()) {
        val monthMatches = tBulanTrim.equals(month, ignoreCase = true) ||
                tBulanTrim.contains(month, ignoreCase = true) ||
                (engMonthName.isNotEmpty() && tBulanTrim.contains(engMonthName, ignoreCase = true)) ||
                (tBulanTrim == monthNumberStr || tBulanTrim.contains("-$monthNumberStr") || tBulanTrim.contains("/$monthNumberStr")) ||
                (tBulanTrim == monthNumberSingle)
        if (!monthMatches) return false

        if (t.tahun > 0) {
            return t.tahun == yearInt
        }
        val yearInBulanMatch = Regex("\\b(20\\d{2})\\b").find(tBulanTrim)
        if (yearInBulanMatch != null) {
            return yearInBulanMatch.groupValues[1] == yearStr
        }
        val createdAt = t.created_at
        if (!createdAt.isNullOrBlank()) {
            if (createdAt.startsWith(yearStr)) return true
            val createdMillis = parseDateToMillis(createdAt)
            if (createdMillis != null) {
                val cal = java.util.Calendar.getInstance().apply { timeInMillis = createdMillis }
                return cal.get(java.util.Calendar.YEAR) == yearInt
            }
        }
        return yearInt == com.example.ui.util.RtcTimeManager.currentYearInt()
    }

    // 2. Fallback hanya jika t.bulan kosong, cek dari tanggal created_at
    if (t.tahun > 0 && t.tahun != yearInt) return false
    val createdAt = t.created_at
    if (!createdAt.isNullOrBlank()) {
        if (createdAt.startsWith("$yearStr-$monthNumberStr")) return true
        val (startMillis, endMillis) = getMonthDateRange(monthIdx, yearInt)
        val createdMillis = parseDateToMillis(createdAt)
        if (createdMillis != null && createdMillis in startMillis..endMillis) {
            return true
        }
    }

    return false
}

fun isCustomerPaidForMonth(
    customer: Customer,
    month: String,
    year: String,
    tagihanList: List<com.example.ui.data.local.TagihanEntity>,
    monthsList: List<String> = DEFAULT_INDO_MONTHS,
    monthTagihanByCustomer: Map<Int, List<com.example.ui.data.local.TagihanEntity>>? = null,
    @Suppress("UNUSED_PARAMETER") hasAnyTagihanInMonthOverride: Boolean? = null
): Boolean {
    val custId = customer.id.toIntOrNull() ?: return false
    val tagihanForCustInMonth = if (monthTagihanByCustomer != null) {
        monthTagihanByCustomer[custId].orEmpty()
    } else {
        tagihanList.filter { t ->
            t.customer_id == custId && isTagihanInMonthRecap(t, month, year, monthsList)
        }
    }
    return tagihanForCustInMonth.any { t ->
        t.status.contains("LUNAS", ignoreCase = true) || t.status.contains("SUDAH", ignoreCase = true)
    }
}

fun calculateTotalPaidBills(
    customers: List<Customer>,
    tagihanList: List<com.example.ui.data.local.TagihanEntity>,
    month: String,
    year: String,
    monthsList: List<String> = DEFAULT_INDO_MONTHS,
    monthTagihanByCustomer: Map<Int, List<com.example.ui.data.local.TagihanEntity>>? = null
): Long {
    if (customers.isEmpty()) return 0L
    val custMap = customers.associateBy { it.id.toIntOrNull() }
    val allowedCustIds = custMap.keys.filterNotNull().toSet()
    if (allowedCustIds.isEmpty()) return 0L

    val groupedByCust = monthTagihanByCustomer ?: tagihanList
        .filter { isTagihanInMonthRecap(it, month, year, monthsList) }
        .groupBy { it.customer_id }

    // Hitung tagihan yang statusnya LUNAS pada bulan dan tahun terpilih (mulai dari 0 setiap awal bulan)
    var totalPaid = 0L

    for ((cId, custTagihans) in groupedByCust) {
        if (!allowedCustIds.contains(cId)) continue
        val paidRecord = custTagihans.firstOrNull { t ->
            t.status.contains("LUNAS", ignoreCase = true) || t.status.contains("SUDAH", ignoreCase = true)
        }
        if (paidRecord != null) {
            val amt = paidRecord.amount.toLong()
            val customerAmt = custMap[cId]?.getTotalBillAmount() ?: 0L
            totalPaid += if (amt > 0L) amt else customerAmt
        }
    }

    return totalPaid
}

fun parseCustomerRegistrationDateMillis(dateStr: String?): Long? {
    if (dateStr.isNullOrBlank()) return null
    val rawKey = dateStr.trim()
    val cached = regDateToMillisCache[rawKey]
    if (cached != null) return if (cached == -1L) null else cached

    val clean = rawKey.substringBefore('T').trim()
    val formats = listOf(
        "dd/MM/yyyy",
        "d/M/yyyy",
        "yyyy-MM-dd",
        "dd-MM-yyyy",
        "d-M-yyyy",
        "yyyy/MM/dd",
        "d MMMM yyyy",
        "dd MMMM yyyy",
        "MMMM yyyy",
        "yyyy-MM",
        "yyyy/MM"
    )
    val locales = listOf(java.util.Locale("id", "ID"), java.util.Locale.US)
    for (fmt in formats) {
        for (loc in locales) {
            try {
                val sdf = java.text.SimpleDateFormat(fmt, loc)
                sdf.isLenient = false
                val d = sdf.parse(clean)
                if (d != null) {
                    regDateToMillisCache[rawKey] = d.time
                    return d.time
                }
            } catch (_: Exception) {}
        }
    }
    val fullFormats = listOf(
        "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",
        "yyyy-MM-dd'T'HH:mm:ss.SSS",
        "yyyy-MM-dd'T'HH:mm:ss",
        "yyyy-MM-dd HH:mm:ss"
    )
    for (fmt in fullFormats) {
        try {
            val sdf = java.text.SimpleDateFormat(fmt, java.util.Locale.US)
            val d = sdf.parse(rawKey)
            if (d != null) {
                regDateToMillisCache[rawKey] = d.time
                return d.time
            }
        } catch (_: Exception) {}
    }
    regDateToMillisCache[rawKey] = -1L
    return null
}

fun parseCustomerRegistrationDate(dateStr: String?): java.util.Calendar? {
    val millis = parseCustomerRegistrationDateMillis(dateStr) ?: return null
    return java.util.Calendar.getInstance().apply { timeInMillis = millis }
}

fun isRegisteredBeforeOrInMonth(
    customer: Customer,
    month: String,
    year: String,
    monthsList: List<String> = DEFAULT_INDO_MONTHS
): Boolean {
    val regMillis = parseCustomerRegistrationDateMillis(customer.registerDate) ?: return true
    val monthIdx = monthsList.indexOfFirst { it.equals(month, ignoreCase = true) }.takeIf { it >= 0 } ?: 0
    val yearInt = year.trim().toIntOrNull() ?: java.util.Calendar.getInstance().get(java.util.Calendar.YEAR)
    val (_, endOfMonthMillis) = getMonthDateRange(monthIdx, yearInt)
    return regMillis <= endOfMonthMillis
}

fun getCustomerUnpaidPastMonths(
    customer: Customer,
    tagihanList: List<com.example.ui.data.local.TagihanEntity>,
    monthsList: List<String>
): List<String> {
    val custId = customer.id.toIntOrNull() ?: return emptyList()
    
    val regCal = parseCustomerRegistrationDate(customer.registerDate)
    val hasRegDate = regCal != null
    val regYear = regCal?.get(java.util.Calendar.YEAR) ?: 0
    val regMonthIdx = regCal?.get(java.util.Calendar.MONTH) ?: 0

    val customerTagihan = tagihanList.filter { it.customer_id == custId }
    val unpaidMonths = mutableListOf<String>()

    val checkCal = java.util.Calendar.getInstance()
    val sdfMonthOnly = java.text.SimpleDateFormat("MMMM", java.util.Locale("id", "ID"))

    // Periksa bulan-bulan lampau yang sudah lewat sebelum bulan berjalan (i = 1 adalah 1 bulan sebelum bulan aktif saat ini)
    for (i in 1..24) {
        checkCal.time = java.util.Date()
        checkCal.add(java.util.Calendar.MONTH, -i)
        val pastYear = checkCal.get(java.util.Calendar.YEAR)
        val pastMonthIdx = checkCal.get(java.util.Calendar.MONTH)

        // Jangan periksa bulan sebelum tanggal registrasi pelanggan
        if (hasRegDate) {
            if (pastYear < regYear || (pastYear == regYear && pastMonthIdx < regMonthIdx)) {
                break
            }
        } else if (i > 12) {
            break
        }

        val monthName = monthsList.getOrElse(pastMonthIdx) { sdfMonthOnly.format(checkCal.time) }
        val monthNumberStr = String.format("%02d", pastMonthIdx + 1)
        val monthNumberSingle = (pastMonthIdx + 1).toString()
        val monthYearName = "$monthName $pastYear"

        // Cek apakah ada input pembayaran (status lunas) untuk bulan lampau tersebut
        val isPaid = customerTagihan.any { t ->
            t.status.contains("LUNAS", ignoreCase = true) &&
            (t.tahun == 0 || t.tahun == pastYear || t.bulan.contains(pastYear.toString())) &&
            (
                t.bulan.contains(monthName, ignoreCase = true) ||
                t.bulan.equals(monthName, ignoreCase = true) ||
                t.bulan.trim() == monthNumberStr ||
                t.bulan.trim() == monthNumberSingle
            )
        }

        if (!isPaid) {
            unpaidMonths.add(monthYearName)
        }
    }

    return unpaidMonths
}

fun formatCreatedAtFromMonthYear(monthStr: String?): String {
    if (monthStr.isNullOrBlank()) {
        return java.text.SimpleDateFormat("yyyy-MM-dd HH:mm:ss", java.util.Locale.getDefault()).format(java.util.Date())
    }
    val monthsList = listOf("Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember")
    val parts = monthStr.trim().split(" ")
    val mName = parts.getOrNull(0) ?: ""
    val mIdx = monthsList.indexOfFirst { it.equals(mName, ignoreCase = true) }
    
    val nowCal = java.util.Calendar.getInstance()
    val curYear = nowCal.get(java.util.Calendar.YEAR)
    val curDay = nowCal.get(java.util.Calendar.DAY_OF_MONTH)
    val curHour = nowCal.get(java.util.Calendar.HOUR_OF_DAY)
    val curMin = nowCal.get(java.util.Calendar.MINUTE)
    val curSec = nowCal.get(java.util.Calendar.SECOND)

    val year = parts.getOrNull(1)?.toIntOrNull() ?: curYear
    val cal = java.util.Calendar.getInstance()
    cal.set(java.util.Calendar.YEAR, year)
    if (mIdx >= 0) {
        cal.set(java.util.Calendar.MONTH, mIdx)
    }
    val maxDays = cal.getActualMaximum(java.util.Calendar.DAY_OF_MONTH)
    cal.set(java.util.Calendar.DAY_OF_MONTH, curDay.coerceAtMost(maxDays))
    cal.set(java.util.Calendar.HOUR_OF_DAY, curHour)
    cal.set(java.util.Calendar.MINUTE, curMin)
    cal.set(java.util.Calendar.SECOND, curSec)

    val sdf = java.text.SimpleDateFormat("yyyy-MM-dd HH:mm:ss", java.util.Locale.getDefault())
    return sdf.format(cal.time)
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun BillingScreen(
    initialTab: Int = 0,
    onBack: () -> Unit,
    onNavigateToPayment: (String, String?) -> Unit,
    onNavigateToSuccess: (String, String, String, String) -> Unit
) {
    val bgMain = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFF0A0A0A) else androidx.compose.ui.graphics.Color(0xFFF1F5F9)
    val headerBg = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFF1F0216) else androidx.compose.ui.graphics.Color(0xFFE2E8F0)
    val textMain = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFFFFFFF) else androidx.compose.ui.graphics.Color(0xFF0F172A)
    val textSecondary = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFFAAAAAA) else androidx.compose.ui.graphics.Color(0xFF475569)
    val cardBg = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFF11111A) else androidx.compose.ui.graphics.Color(0xFFFFFFFF)
    val cardBorder = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) Color(0xFF00FFFF).copy(alpha = 0.3f) else Color(0xFFCBD5E1)
    val primaryPurple = Color(0xFF2B0B3F) // Dark Purple
    val neonCyan = if (androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.Color(0xFF00FFFF) else androidx.compose.ui.graphics.Color(0xFF0265DC)
    val neonPink = Color(0xFFFF00FF)
    val warningOrange = Color(0xFFFF9900)
    val errorRed = Color(0xFFFF003C)
    val successGreen = Color(0xFF00FF00)

    val months = com.example.ui.util.RtcTimeManager.INDO_MONTHS
    var rtcCurrentMonth by remember { mutableStateOf(com.example.ui.util.RtcTimeManager.currentIndoMonth()) }
    var rtcCurrentYear by remember { mutableStateOf(com.example.ui.util.RtcTimeManager.currentYearString()) }
    val years = remember(rtcCurrentYear) { com.example.ui.util.RtcTimeManager.getSelectableYears() }

    var selectedMonth by remember { mutableStateOf(rtcCurrentMonth) }
    var selectedYear by remember { mutableStateOf(rtcCurrentYear) }
    var expandedMonth by remember { mutableStateOf(false) }
    var expandedYear by remember { mutableStateOf(false) }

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

    val context = androidx.compose.ui.platform.LocalContext.current
    val db = remember { com.example.ui.data.local.AppDatabase.getDatabase(context) }
    val localPelangganList by db.pelangganDao().getAllPelanggan().collectAsState(initial = emptyList())
    val localTagihanList by db.tagihanDao().getAllTagihan().collectAsState(initial = emptyList())

    val currentUser by com.example.ui.data.UserSession.currentUser.collectAsState()
    val userPackagePrivilege = remember(currentUser) {
        if (currentUser?.role == com.example.ui.data.UserRole.SUPER_ADMIN) "semua"
        else com.example.ui.data.UserSession.normalizePackageType(currentUser?.package_type)
    }

    val customers = remember(localPelangganList, currentUser) {
        localPelangganList.map { it.toCustomer() }
            .filter { it.status != "TERHAPUS" && com.example.ui.data.UserSession.isCustomerAllowed(it.area, it.address ?: it.alamat, it.packageName) }
    }

    var showCancelDialog by remember { mutableStateOf(false) }
    var customerToCancel by remember { mutableStateOf<Customer?>(null) }
    var cancelPassword by remember { mutableStateOf("") }
    var isBulkPayMode by remember { mutableStateOf(false) }
    var selectedCustomerIdsForBulk by remember { mutableStateOf(setOf<String>()) }
    var showBulkConfirmDialog by remember { mutableStateOf(false) }
    var isProcessingBulkPay by remember { mutableStateOf(false) }
    var bulkProgressText by remember { mutableStateOf("") }
    
    var selectedPackageFilter by remember(userPackagePrivilege) {
        mutableStateOf(
            when (userPackagePrivilege) {
                "reguler" -> "Reguler"
                "dedicated" -> "Dedicated"
                else -> "Semua"
            }
        )
    }
    LaunchedEffect(userPackagePrivilege) {
        when (userPackagePrivilege) {
            "reguler" -> selectedPackageFilter = "Reguler"
            "dedicated" -> selectedPackageFilter = "Dedicated"
        }
    }
    var showWaTemplateDialog by remember { mutableStateOf(false) }
    var customerForWaDialog by remember { mutableStateOf<Customer?>(null) }
    var selectedWaTemplate by remember { mutableStateOf<com.example.ui.data.WaTemplateItem?>(null) }

    val coroutineScope = rememberCoroutineScope()
    
    fun fetchCustomers() {
        coroutineScope.launch {
            try {
                com.example.ui.data.UserSession.getOrFetchAreas()
                val syncResponse = ApiClient.apiService.syncData()
                val mapped = syncResponse.customers.map { item ->
                    val resolvedAddress = item.address?.takeIf { it.isNotBlank() } ?: item.alamat
                    com.example.ui.data.local.PelangganEntity(
                        id = item.id.toIntOrNull() ?: 0,
                        name = item.name ?: "",
                        phone = item.phone ?: "",
                        area = item.area ?: "",
                        address = resolvedAddress,
                        alamat = resolvedAddress,
                        username = item.username ?: "",
                        billingDate = item.billingDate ?: "",
                        status = item.status ?: "",
                        price = item.price ?: "",
                        discount = item.discount ?: "",
                        register_date = item.register_date,
                        isolate_date = item.isolate_date,
                        package_name = item.package_name,
                        pppoe_secret = item.pppoe_secret,
                        odp_id = item.odp_id?.toIntOrNull(),
                        odp_port = item.odp_port,
                        additionalCost1 = item.getEffectiveCost1(),
                        additionalCost2 = item.getEffectiveCost2(),
                        additionalCostDesc1 = item.getEffectiveDesc1(),
                        additionalCostDesc2 = item.getEffectiveDesc2(),
                        sn_modem = item.getEffectiveSnModem()
                    )
                }
                val tagihanMapped = syncResponse.tagihan.map { item ->
                    com.example.ui.data.local.TagihanEntity(
                        id = item.id.toIntOrNull() ?: 0,
                        customer_id = item.customer_id?.toIntOrNull() ?: 0,
                        bulan = item.bulan ?: "",
                        tahun = item.tahun ?: 0,
                        amount = item.amount?.toDoubleOrNull() ?: 0.0,
                        status = item.status ?: "BELUM BAYAR",
                        admin_name = item.admin_name,
                        created_at = item.created_at
                    )
                }
                db.pelangganDao().deleteAll()
                db.pelangganDao().insertAll(mapped)
                db.tagihanDao().deleteAll()
                db.tagihanDao().insertAll(tagihanMapped)
                if (!syncResponse.gangguan.isNullOrEmpty()) {
                    db.gangguanDao().insertAll(syncResponse.gangguan)
                }
            } catch (e: Exception) {}
        }
    }

    LaunchedEffect(Unit) {
        fetchCustomers()
    }

    val areas = remember(customers) {
        listOf("Semua") + customers.map { it.area }.distinct().sorted()
    }
    var selectedArea by remember { mutableStateOf("Semua") }
    
    var searchQuery by remember { mutableStateOf("") }
    
    var selectedTabIndex by remember { mutableIntStateOf(initialTab) }

    LaunchedEffect(selectedMonth, selectedYear, selectedArea, selectedTabIndex) {
        isBulkPayMode = false
        selectedCustomerIdsForBulk = emptySet()
    }
    
    val localFocusManager = LocalFocusManager.current

    val filteredByPackage = remember(customers, selectedArea, searchQuery, selectedPackageFilter) {
        val byArea = if (selectedArea == "Semua") customers else customers.filter { it.area == selectedArea }
        val bySearch = if (searchQuery.isBlank()) byArea else byArea.filter {
            it.name.contains(searchQuery, ignoreCase = true) ||
            it.username.contains(searchQuery, ignoreCase = true) ||
            it.phone.contains(searchQuery, ignoreCase = true)
        }
        when (selectedPackageFilter) {
            "Reguler" -> bySearch.filter { !(it.packageName?.contains("dedicated", ignoreCase = true) == true || it.packageName?.contains("1:1") == true) }
            "Dedicated" -> bySearch.filter { it.packageName?.contains("dedicated", ignoreCase = true) == true || it.packageName?.contains("1:1") == true }
            else -> bySearch
        }
    }

    // Pre-index tagihan for the selected month & year ONCE (O(M)) instead of scanning localTagihanList per customer (O(N*M))
    val monthTagihanByCustomer = remember(localTagihanList, selectedMonth, selectedYear) {
        localTagihanList
            .filter { isTagihanInMonthRecap(it, selectedMonth, selectedYear, months) }
            .groupBy { it.customer_id }
    }
    val hasAnyTagihanInSelectedMonth = monthTagihanByCustomer.isNotEmpty()

    val (unpaidCustomers, paidCustomers) = remember(filteredByPackage, monthTagihanByCustomer, hasAnyTagihanInSelectedMonth, selectedMonth, selectedYear) {
        val unpaid = ArrayList<Customer>(filteredByPackage.size)
        val paid = ArrayList<Customer>(filteredByPackage.size)
        for (customer in filteredByPackage) {
            val isPaid = isCustomerPaidForMonth(
                customer = customer,
                month = selectedMonth,
                year = selectedYear,
                tagihanList = localTagihanList,
                monthsList = months,
                monthTagihanByCustomer = monthTagihanByCustomer,
                hasAnyTagihanInMonthOverride = hasAnyTagihanInSelectedMonth
            )
            if (isPaid) {
                paid.add(customer)
            } else if (isRegisteredBeforeOrInMonth(customer, selectedMonth, selectedYear, months)) {
                unpaid.add(customer)
            }
        }
        Pair(unpaid, paid)
    }
    
    val formatter = remember { java.text.NumberFormat.getNumberInstance(java.util.Locale.forLanguageTag("id-ID")) }
    val unpaidSum = remember(unpaidCustomers, monthTagihanByCustomer) {
        unpaidCustomers.sumOf { customer ->
            val custId = customer.id.toIntOrNull()
            val tagihanRecord = if (custId != null) monthTagihanByCustomer[custId]?.firstOrNull() else null
            val tagihanAmount = tagihanRecord?.amount?.toLong()
            if (tagihanAmount != null && tagihanAmount > 0L) tagihanAmount else customer.getTotalBillAmount()
        }
    }
    val paidSum = remember(paidCustomers, monthTagihanByCustomer, selectedMonth, selectedYear) {
        calculateTotalPaidBills(paidCustomers, localTagihanList, selectedMonth, selectedYear, months, monthTagihanByCustomer)
    }
    val totalUnpaid = remember(unpaidSum) { "Rp. ${formatter.format(unpaidSum)}" }
    val totalPaid = remember(paidSum) { "Rp. ${formatter.format(paidSum)}" }

    val selectedCustomersList = remember(unpaidCustomers, selectedCustomerIdsForBulk) {
        if (selectedCustomerIdsForBulk.isEmpty()) emptyList()
        else unpaidCustomers.filter { selectedCustomerIdsForBulk.contains(it.id) }
    }
    val selectedBulkTotal = remember(selectedCustomersList, monthTagihanByCustomer) {
        selectedCustomersList.sumOf { customer ->
            val custId = customer.id.toIntOrNull()
            val tagihanRecord = if (custId != null) monthTagihanByCustomer[custId]?.firstOrNull() else null
            val tagihanAmount = tagihanRecord?.amount?.toLong()
            if (tagihanAmount != null && tagihanAmount > 0L) tagihanAmount else customer.getTotalBillAmount()
        }
    }
    val selectedBulkTotalFormatted = remember(selectedBulkTotal) { "Rp. ${formatter.format(selectedBulkTotal)}" }

    if (showCancelDialog && customerToCancel != null) {
        AlertDialog(
            onDismissRequest = { 
                showCancelDialog = false
                cancelPassword = ""
            },
            title = { Text("Batalkan Pembayaran", color = textMain) },
            text = { 
                Column {
                    Text("Masukkan password superadmin untuk membatalkan pembayaran ${customerToCancel?.name}:", color = textSecondary, fontSize = 14.sp)
                    Spacer(modifier = Modifier.height(8.dp))
                    OutlinedTextField(
                        value = cancelPassword,
                        onValueChange = { cancelPassword = it },
                        visualTransformation = PasswordVisualTransformation(),
                        modifier = Modifier.fillMaxWidth(),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = neonCyan,
                            unfocusedBorderColor = cardBorder,
                            focusedTextColor = textMain,
                            unfocusedTextColor = textMain
                        )
                    )
                }
            },
            containerColor = cardBg,
            confirmButton = {
                TextButton(onClick = {
                    coroutineScope.launch {
                        try {
                            val currentUser = com.example.ui.data.UserSession.currentUser.value
                            if (currentUser != null) {
                                val loginRes = com.example.ui.data.remote.ApiClient.apiService.login(
                                    com.example.ui.data.remote.LoginRequest(currentUser.username, cancelPassword)
                                )
                                if (loginRes.role.name == "SUPER_ADMIN" || loginRes.role.name == "ADMIN") {
                                    ApiClient.apiService.deleteBilling(DeleteBillingRequest(customerToCancel!!.id))
                                    val custId = customerToCancel!!.id.toIntOrNull()
                                    if (custId != null) {
                                        db.pelangganDao().updateStatus(custId, "BELUM BAYAR")
                                        db.tagihanDao().updateStatusByCustomer(custId, "BELUM BAYAR")
                                    }
                                    try {
                                        val syncData = ApiClient.apiService.syncData()
                                        val tagihanMapped = syncData.tagihan.map { item: com.example.ui.data.remote.TagihanSyncItem ->
                                            com.example.ui.data.local.TagihanEntity(
                                                id = item.id.toIntOrNull() ?: 0,
                                                customer_id = item.customer_id?.toIntOrNull() ?: 0,
                                                bulan = item.bulan ?: "",
                                                tahun = item.tahun ?: 0,
                                                amount = item.amount?.toDoubleOrNull() ?: 0.0,
                                                status = item.status ?: "BELUM BAYAR",
                                                admin_name = item.admin_name,
                                                created_at = item.created_at
                                            )
                                        }
                                        db.tagihanDao().insertAll(tagihanMapped)
                                    } catch (e: Exception) {}
                                    Toast.makeText(context, "Pembayaran dibatalkan", Toast.LENGTH_SHORT).show()
                                    showCancelDialog = false
                                    cancelPassword = ""
                                    customerToCancel = null
                                    fetchCustomers()
                                } else {
                                    Toast.makeText(context, "Akses ditolak. Butuh Super Admin", Toast.LENGTH_SHORT).show()
                                }
                            }
                        } catch (e: Exception) {
                            Toast.makeText(context, "Password salah", Toast.LENGTH_SHORT).show()
                        }
                    }
                }) {
                    Text("Batalkan", color = errorRed)
                }
            },
            dismissButton = {
                TextButton(onClick = { 
                    showCancelDialog = false
                    cancelPassword = ""
                }) {
                    Text("Tutup", color = textSecondary)
                }
            }
        )
    }

    if (showBulkConfirmDialog) {
        AlertDialog(
            onDismissRequest = { if (!isProcessingBulkPay) showBulkConfirmDialog = false },
            containerColor = cardBg,
            title = {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Default.Payments, contentDescription = null, tint = neonCyan)
                    Spacer(modifier = Modifier.width(8.dp))
                    Text("Konfirmasi Bayar Masal", color = textMain, fontWeight = FontWeight.Bold, fontSize = 17.sp)
                }
            },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        "Apakah Anda yakin ingin memproses pembayaran lunas untuk ${selectedCustomerIdsForBulk.size} pelanggan pada periode $selectedMonth $selectedYear?",
                        color = textSecondary,
                        fontSize = 13.sp
                    )

                    Surface(
                        color = neonCyan.copy(alpha = 0.1f),
                        border = BorderStroke(1.dp, neonCyan.copy(alpha = 0.3f)),
                        shape = RoundedCornerShape(8.dp),
                        modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp)
                    ) {
                        Column(modifier = Modifier.padding(10.dp)) {
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Text("Pelanggan Dipilih:", color = textSecondary, fontSize = 12.sp)
                                Text("${selectedCustomerIdsForBulk.size} Orang", color = textMain, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                            }
                            Spacer(modifier = Modifier.height(4.dp))
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Text("Total Tagihan:", color = textSecondary, fontSize = 12.sp)
                                Text(selectedBulkTotalFormatted, color = neonCyan, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                            }
                        }
                    }

                    if (isProcessingBulkPay) {
                        Spacer(modifier = Modifier.height(8.dp))
                        Text(bulkProgressText, color = neonCyan, fontSize = 12.sp, fontWeight = FontWeight.Medium)
                        Spacer(modifier = Modifier.height(4.dp))
                        LinearProgressIndicator(
                            modifier = Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(3.dp)),
                            color = neonCyan
                        )
                    }
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        isProcessingBulkPay = true
                        bulkProgressText = "Memproses ${selectedCustomerIdsForBulk.size} pelanggan..."
                        coroutineScope.launch {
                            try {
                                val currentUser = com.example.ui.data.UserSession.currentUser.value
                                val adminName = currentUser?.name ?: "Admin"
                                val periodStr = "$selectedMonth $selectedYear"
                                val formattedCreatedAt = formatCreatedAtFromMonthYear(periodStr)

                                val paymentsList = selectedCustomersList.map { cust ->
                                    val custId = cust.id.toIntOrNull()
                                    val tagihanRecord = if (custId != null) {
                                        localTagihanList.firstOrNull { t ->
                                            t.customer_id == custId && isTagihanInMonthRecap(t, selectedMonth, selectedYear, months)
                                        }
                                    } else null

                                    val amountVal = tagihanRecord?.amount
                                        ?: cust.getTotalBillAmount().toDouble()

                                    com.example.ui.data.remote.PaymentRequest(
                                        customerId = cust.id,
                                        adminName = adminName,
                                        totalAmount = amountVal,
                                        months = listOf(periodStr),
                                        skipNotification = true,
                                        isBulk = true,
                                        created_at = formattedCreatedAt
                                    )
                                }

                                // 1. Kirim bulk request ke backend tanpa notifikasi realtime
                                try {
                                    com.example.ui.data.remote.ApiClient.apiService.payBillingBulk(
                                        com.example.ui.data.remote.BulkPaymentRequest(
                                            payments = paymentsList,
                                            skipNotification = true,
                                            isBulk = true
                                        )
                                    )
                                } catch (apiErr: Exception) {
                                    // Fallback: proses individual dengan skipNotification = true
                                    for (req in paymentsList) {
                                        try {
                                            com.example.ui.data.remote.ApiClient.apiService.payBilling(
                                                req.copy(skipNotification = true, isBulk = true)
                                            )
                                        } catch (_: Exception) {}
                                    }
                                }

                                // 2. Perbarui Room DB seketika untuk sinkronisasi lokal instant
                                val selectedSet = selectedCustomerIdsForBulk
                                val updatedCustomerIds = mutableSetOf<Int>()
                                val updatedTagihans = localTagihanList.map { t ->
                                    if (selectedSet.contains(t.customer_id.toString()) &&
                                        isTagihanInMonthRecap(t, selectedMonth, selectedYear, months)) {
                                        updatedCustomerIds.add(t.customer_id)
                                        val cust = selectedCustomersList.find { it.id == t.customer_id.toString() }
                                        val amt = if (t.amount > 0.0) t.amount else (cust?.getTotalBillAmount()?.toDouble() ?: 0.0)
                                        t.copy(status = "LUNAS CASH", admin_name = adminName, amount = amt, created_at = formattedCreatedAt)
                                    } else {
                                        t
                                    }
                                }.toMutableList()

                                val selectedYearInt = selectedYear.trim().toIntOrNull() ?: com.example.ui.util.RtcTimeManager.currentYearInt()
                                var maxTagihanId = (localTagihanList.maxOfOrNull { it.id } ?: 0).coerceAtLeast(100000)
                                for (cust in selectedCustomersList) {
                                    val cId = cust.id.toIntOrNull() ?: continue
                                    if (!updatedCustomerIds.contains(cId)) {
                                        maxTagihanId += 1
                                        updatedTagihans.add(
                                            com.example.ui.data.local.TagihanEntity(
                                                id = maxTagihanId,
                                                customer_id = cId,
                                                bulan = selectedMonth,
                                                tahun = selectedYearInt,
                                                amount = cust.getTotalBillAmount().toDouble(),
                                                status = "LUNAS CASH",
                                                admin_name = adminName,
                                                created_at = formattedCreatedAt
                                            )
                                        )
                                    }
                                }
                                db.tagihanDao().insertAll(updatedTagihans)

                                for (custIdStr in selectedSet) {
                                    custIdStr.toIntOrNull()?.let { custIdInt ->
                                        db.pelangganDao().updateStatus(custIdInt, "LUNAS CASH")
                                    }
                                }

                                android.widget.Toast.makeText(
                                    context,
                                    "Sukses! ${selectedSet.size} tagihan berhasil dibayar masal.",
                                    android.widget.Toast.LENGTH_LONG
                                ).show()

                                showBulkConfirmDialog = false
                                isProcessingBulkPay = false
                                isBulkPayMode = false
                                selectedCustomerIdsForBulk = emptySet()
                                fetchCustomers()
                            } catch (e: Exception) {
                                isProcessingBulkPay = false
                                android.widget.Toast.makeText(
                                    context,
                                    "Gagal bayar masal: ${e.message}",
                                    android.widget.Toast.LENGTH_SHORT
                                ).show()
                            }
                        }
                    },
                    enabled = !isProcessingBulkPay,
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF00FFFF), contentColor = Color.Black)
                ) {
                    Text(if (isProcessingBulkPay) "Memproses..." else "Ya, Bayar Masal Sekarang", fontWeight = FontWeight.Bold)
                }
            },
            dismissButton = {
                if (!isProcessingBulkPay) {
                    TextButton(onClick = { showBulkConfirmDialog = false }) {
                        Text("Batal", color = textSecondary)
                    }
                }
            }
        )
    }

    if (showWaTemplateDialog && customerForWaDialog != null) {
        val availableTemplates = remember { com.example.ui.data.SettingsManager.getWaTemplates() }
        var currentSelectedTemplate by remember { mutableStateOf(selectedWaTemplate ?: availableTemplates.firstOrNull()) }
        val periodStr = "$selectedMonth $selectedYear"
        val activeCustomer = customerForWaDialog!!

        val renderedMessage = remember(currentSelectedTemplate, activeCustomer, periodStr) {
            val raw = currentSelectedTemplate?.content ?: ""
            raw.replace("{nama}", activeCustomer.name)
                .replace("{telepon}", activeCustomer.phone)
                .replace("{area}", activeCustomer.area)
                .replace("{paket}", activeCustomer.packageName ?: "-")
                .replace("{tagihan}", activeCustomer.getFormattedTotalBill())
                .replace("{nominal}", activeCustomer.getFormattedTotalBill())
                .replace("{bulan}", periodStr)
                .replace("{periode}", periodStr)
                .replace("{jatuh_tempo}", if (!activeCustomer.billingDate.isNullOrBlank()) activeCustomer.billingDate else "20 $periodStr")
                .replace("{link_invoice}", "")
        }

        AlertDialog(
            onDismissRequest = {
                showWaTemplateDialog = false
                customerForWaDialog = null
            },
            containerColor = cardBg,
            title = {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Default.Chat, contentDescription = null, tint = neonCyan)
                    Spacer(modifier = Modifier.width(8.dp))
                    Text("Pilih Template Pesan WA", color = textMain, fontWeight = FontWeight.Bold, fontSize = 16.sp)
                }
            },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(
                        "Pilih template pesan untuk ${activeCustomer.name}:",
                        color = textSecondary,
                        fontSize = 12.sp
                    )

                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        availableTemplates.forEach { tpl ->
                            val isSelected = currentSelectedTemplate?.id == tpl.id
                            Surface(
                                onClick = { currentSelectedTemplate = tpl },
                                shape = RoundedCornerShape(8.dp),
                                color = if (isSelected) neonCyan.copy(alpha = 0.2f) else cardBg,
                                border = BorderStroke(1.dp, if (isSelected) neonCyan else cardBorder),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Row(
                                    modifier = Modifier.padding(10.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Text(tpl.title, color = if (isSelected) neonCyan else textMain, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                                    if (isSelected) {
                                        Icon(Icons.Default.DoneAll, contentDescription = null, tint = neonCyan, modifier = Modifier.size(16.dp))
                                    }
                                }
                            }
                        }
                    }

                    HorizontalDivider(color = cardBorder)

                    Text("Pratinjau Pesan WA:", color = textSecondary, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                    Surface(
                        color = bgMain,
                        shape = RoundedCornerShape(8.dp),
                        border = BorderStroke(1.dp, cardBorder),
                        modifier = Modifier.fillMaxWidth().heightIn(max = 160.dp)
                    ) {
                        LazyColumn(modifier = Modifier.padding(8.dp)) {
                            item {
                                Text(renderedMessage, color = textMain, fontSize = 11.sp)
                            }
                        }
                    }
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        val formattedPhone = formatPhoneForWhatsapp(activeCustomer.phone)
                        val isCustomerIsolir = activeCustomer.status.contains("ISOL", ignoreCase = true) ||
                                               activeCustomer.status.contains("NONAKTIF", ignoreCase = true)
                        coroutineScope.launch(kotlinx.coroutines.Dispatchers.IO) {
                            try {
                                val isDedicatedPkg = activeCustomer.packageName?.contains("dedicated", ignoreCase = true) == true || activeCustomer.packageName?.contains("1:1") == true
                                val pngFile = com.example.ui.util.InvoiceGenerator.generateInvoicePngFile(
                                    context = context,
                                    customerName = activeCustomer.name,
                                    customerPhone = activeCustomer.phone,
                                    customerArea = activeCustomer.area,
                                    packageName = activeCustomer.packageName,
                                    months = periodStr,
                                    totalAmount = activeCustomer.getFormattedTotalBill(),
                                    status = if (isCustomerIsolir) "TERISOLIR" else "BELUM BAYAR",
                                    isDedicated = isDedicatedPkg,
                                    serviceType = if (isDedicatedPkg) "Dedicated" else "Reguler",
                                    packagePrice = activeCustomer.price,
                                    additionalCost1 = activeCustomer.additionalCost1,
                                    additionalCostDesc1 = activeCustomer.getEffectiveCostDesc1() ?: activeCustomer.additionalCostDesc1,
                                    additionalCost2 = activeCustomer.additionalCost2,
                                    additionalCostDesc2 = activeCustomer.getEffectiveCostDesc2() ?: activeCustomer.additionalCostDesc2,
                                    discount = activeCustomer.discount
                                )
                                kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.Main) {
                                    com.example.ui.util.InvoiceGenerator.sendWhatsappInvoiceWithPng(
                                        context = context,
                                        phone = formattedPhone,
                                        message = renderedMessage,
                                        pngFile = pngFile
                                    )
                                    showWaTemplateDialog = false
                                    customerForWaDialog = null
                                }
                            } catch (e: Exception) {
                                kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.Main) {
                                    Toast.makeText(context, "Gagal menyiapkan invoice: ${e.message}", Toast.LENGTH_SHORT).show()
                                }
                            }
                        }
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = neonCyan, contentColor = Color.Black)
                ) {
                    Icon(Icons.Default.Send, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(modifier = Modifier.width(6.dp))
                    Text("Kirim WA Sekarang", fontWeight = FontWeight.Bold)
                }
            },
            dismissButton = {
                TextButton(onClick = {
                    showWaTemplateDialog = false
                    customerForWaDialog = null
                }) {
                    Text("Batal", color = textSecondary)
                }
            }
        )
    }

    Scaffold(
        containerColor = bgMain,
        topBar = {
            TopAppBar(
                title = { 
                    Text(
                        if (isBulkPayMode) "Bayar Masal (${selectedCustomerIdsForBulk.size})" else "Tagihan", 
                        color = textMain, 
                        fontSize = 18.sp, 
                        fontWeight = FontWeight.SemiBold
                    ) 
                },
                navigationIcon = {
                    IconButton(onClick = {
                        if (isBulkPayMode) {
                            isBulkPayMode = false
                            selectedCustomerIdsForBulk = emptySet()
                        } else {
                            onBack()
                        }
                    }) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = textMain)
                    }
                },
                actions = {
                    if (selectedTabIndex == 0 && unpaidCustomers.isNotEmpty()) {
                        if (!isBulkPayMode) {
                            Button(
                                onClick = {
                                    isBulkPayMode = true
                                    selectedCustomerIdsForBulk = unpaidCustomers.map { it.id }.toSet()
                                },
                                colors = ButtonDefaults.buttonColors(
                                    containerColor = neonCyan.copy(alpha = 0.2f),
                                    contentColor = neonCyan
                                ),
                                shape = RoundedCornerShape(8.dp),
                                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                                modifier = Modifier.height(34.dp).padding(end = 8.dp)
                            ) {
                                Icon(Icons.Default.Payments, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(modifier = Modifier.width(4.dp))
                                Text("Bayar Masal", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                            }
                        } else {
                            TextButton(
                                onClick = {
                                    isBulkPayMode = false
                                    selectedCustomerIdsForBulk = emptySet()
                                }
                            ) {
                                Text("Batal", color = errorRed, fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(
                    containerColor = headerBg
                )
            )
        },
        bottomBar = {
            if (isBulkPayMode && selectedTabIndex == 0 && unpaidCustomers.isNotEmpty()) {
                Surface(
                    color = cardBg,
                    shadowElevation = 8.dp,
                    border = BorderStroke(1.dp, cardBorder)
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .navigationBarsPadding()
                            .padding(horizontal = 16.dp, vertical = 12.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column {
                            Text(
                                "${selectedCustomerIdsForBulk.size} Pelanggan Dipilih",
                                color = textSecondary,
                                fontSize = 11.sp
                            )
                            Text(
                                selectedBulkTotalFormatted,
                                color = neonCyan,
                                fontSize = 16.sp,
                                fontWeight = FontWeight.Bold
                            )
                        }
                        Button(
                            onClick = { showBulkConfirmDialog = true },
                            enabled = selectedCustomerIdsForBulk.isNotEmpty(),
                            colors = ButtonDefaults.buttonColors(
                                containerColor = Color(0xFF00FFFF),
                                contentColor = Color.Black,
                                disabledContainerColor = Color.DarkGray,
                                disabledContentColor = Color.LightGray
                            ),
                            shape = RoundedCornerShape(10.dp),
                            modifier = Modifier.height(44.dp)
                        ) {
                            Icon(Icons.Default.DoneAll, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(modifier = Modifier.width(6.dp))
                            Text(
                                "BAYAR SEKARANG (${selectedCustomerIdsForBulk.size})",
                                fontWeight = FontWeight.Bold,
                                fontSize = 12.sp
                            )
                        }
                    }
                }
            }
        }
    ) { innerPadding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
                .background(bgMain)
                .pointerInput(Unit) {
                    detectTapGestures(onTap = { localFocusManager.clearFocus() })
                }
        ) {
            // Dropdown Bulan & Tahun di Posisi Paling Atas
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                // Dropdown Bulan
                Box(modifier = Modifier.weight(1.4f)) {
                    OutlinedButton(
                        onClick = { expandedMonth = true },
                        modifier = Modifier.fillMaxWidth().height(48.dp),
                        colors = ButtonDefaults.outlinedButtonColors(contentColor = textMain),
                        border = androidx.compose.foundation.BorderStroke(1.dp, cardBorder),
                        shape = RoundedCornerShape(10.dp),
                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp)
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = selectedMonth,
                                color = textMain,
                                fontWeight = FontWeight.SemiBold,
                                fontSize = 13.sp,
                                maxLines = 1
                            )
                            Icon(
                                Icons.Default.ArrowDropDown,
                                contentDescription = null,
                                tint = neonCyan,
                                modifier = Modifier.size(20.dp)
                            )
                        }
                    }
                    DropdownMenu(
                        expanded = expandedMonth,
                        onDismissRequest = { expandedMonth = false },
                        modifier = Modifier.background(cardBg).heightIn(max = 280.dp)
                    ) {
                        months.forEach { month ->
                            DropdownMenuItem(
                                text = { 
                                    Text(
                                        month, 
                                        color = if (month == selectedMonth) neonCyan else textMain,
                                        fontWeight = if (month == selectedMonth) FontWeight.Bold else FontWeight.Normal,
                                        fontSize = 13.sp
                                    ) 
                                },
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
                        modifier = Modifier.fillMaxWidth().height(48.dp),
                        colors = ButtonDefaults.outlinedButtonColors(contentColor = textMain),
                        border = androidx.compose.foundation.BorderStroke(1.dp, cardBorder),
                        shape = RoundedCornerShape(10.dp),
                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp)
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = selectedYear,
                                color = textMain,
                                fontWeight = FontWeight.SemiBold,
                                fontSize = 13.sp,
                                maxLines = 1
                            )
                            Icon(
                                Icons.Default.ArrowDropDown,
                                contentDescription = null,
                                tint = neonCyan,
                                modifier = Modifier.size(20.dp)
                            )
                        }
                    }
                    DropdownMenu(
                        expanded = expandedYear,
                        onDismissRequest = { expandedYear = false },
                        modifier = Modifier.background(cardBg).heightIn(max = 240.dp)
                    ) {
                        years.forEach { year ->
                            DropdownMenuItem(
                                text = { 
                                    Text(
                                        year, 
                                        color = if (year == selectedYear) neonCyan else textMain,
                                        fontWeight = if (year == selectedYear) FontWeight.Bold else FontWeight.Normal,
                                        fontSize = 13.sp
                                    ) 
                                },
                                onClick = {
                                    selectedYear = year
                                    expandedYear = false
                                }
                            )
                        }
                    }
                }
            }

            // Tabs
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 4.dp)
                    .clip(RectangleShape)
                    .background(cardBg)
                    .border(1.dp, successGreen, RectangleShape)
            ) {
                val tabs = listOf("BELUM BAYAR", "SUDAH BAYAR")
                tabs.forEachIndexed { index, title ->
                    val isSelected = selectedTabIndex == index
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .clip(RectangleShape)
                            .background(if (isSelected) successGreen else Color.Transparent)
                            .clickable { selectedTabIndex = index }
                            .padding(vertical = 12.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            title, 
                            fontSize = 12.sp, 
                            fontWeight = FontWeight.Bold, 
                            color = if (isSelected) Color.Black else textSecondary
                        )
                    }
                }
            }

            // Package Filter Chips (Semua, Reguler, Dedicated)
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 2.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("Paket:", color = textSecondary, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                val pkgTabs = remember(userPackagePrivilege) {
                    when (userPackagePrivilege) {
                        "reguler" -> listOf("Reguler")
                        "dedicated" -> listOf("Dedicated")
                        else -> listOf("Semua", "Reguler", "Dedicated")
                    }
                }
                pkgTabs.forEach { pkgFilter ->
                    val isSelected = selectedPackageFilter == pkgFilter
                    FilterChip(
                        selected = isSelected,
                        onClick = { selectedPackageFilter = pkgFilter },
                        label = { Text(pkgFilter, fontSize = 11.sp, fontWeight = if (isSelected) FontWeight.Bold else FontWeight.Normal) },
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = neonCyan,
                            selectedLabelColor = Color.Black,
                            containerColor = cardBg,
                            labelColor = textMain
                        ),
                        border = FilterChipDefaults.filterChipBorder(
                            enabled = true,
                            selected = isSelected,
                            borderColor = cardBorder,
                            selectedBorderColor = neonCyan
                        )
                    )
                }
            }

            // Filter and Search Row
            var expanded by remember { mutableStateOf(false) }
            Row(modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Box(modifier = Modifier.weight(1f)) {
                    ExposedDropdownMenuBox(
                        expanded = expanded,
                        onExpandedChange = { expanded = !expanded }
                    ) {
                        OutlinedTextField(
                            value = selectedArea,
                            onValueChange = {},
                            readOnly = true,
                            placeholder = { Text("Area", color = textMain.copy(alpha = 0.7f), fontSize = 14.sp) },
                            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = expanded) },
                            modifier = Modifier.menuAnchor().fillMaxWidth(),
                            textStyle = androidx.compose.ui.text.TextStyle(fontSize = 14.sp),
                            colors = OutlinedTextFieldDefaults.colors(
                                focusedBorderColor = neonCyan, unfocusedBorderColor = textMain.copy(alpha = 0.5f),
                                focusedTextColor = textMain, unfocusedTextColor = textMain,
                                focusedTrailingIconColor = neonCyan, unfocusedTrailingIconColor = textMain.copy(alpha = 0.5f),
                                focusedLabelColor = neonCyan, unfocusedLabelColor = textMain.copy(alpha = 0.7f)
                            )
                        )
                        ExposedDropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }, containerColor = cardBg) {
                            areas.forEach { area ->
                                DropdownMenuItem(
                                    text = { Text(area, color = if (selectedArea == area) neonCyan else textMain, fontSize = 14.sp) },
                                    onClick = { selectedArea = area; expanded = false }
                                )
                            }
                        }
                    }
                }
                OutlinedTextField(
                    value = searchQuery,
                    onValueChange = { searchQuery = it },
                    placeholder = { Text("Cari", color = textMain.copy(alpha = 0.7f), fontSize = 14.sp) },
                    modifier = Modifier.weight(1f),
                    textStyle = androidx.compose.ui.text.TextStyle(fontSize = 14.sp),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = neonCyan, unfocusedBorderColor = textMain.copy(alpha = 0.5f),
                        focusedTextColor = textMain, unfocusedTextColor = textMain,
                        focusedLabelColor = neonCyan, unfocusedLabelColor = textMain.copy(alpha = 0.7f)
                    ),
                    singleLine = true
                )
            }

            // Content
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(horizontal = 16.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                if (selectedTabIndex == 0) {
                    // BELUM BAYAR Summary
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .background(errorRed.copy(alpha = 0.2f))
                            .border(1.dp, cardBorder, RoundedCornerShape(12.dp))
                            .padding(8.dp)
                    ) {
                        Column {
                            Text("Total Tagihan Belum Dibayar ($selectedMonth $selectedYear)", color = textSecondary, fontSize = 13.sp)
                            Spacer(modifier = Modifier.height(4.dp))
                            Text(totalUnpaid, color = errorRed, fontWeight = FontWeight.Bold, fontSize = 24.sp)
                        }
                    }
                    
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(top = 4.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        val isolirCount = remember(unpaidCustomers) {
                            unpaidCustomers.count { it.status.contains("ISOLIR", ignoreCase = true) }
                        }
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Text(
                                "Daftar Pelanggan Belum Bayar (${unpaidCustomers.size})", 
                                color = textMain, 
                                fontWeight = FontWeight.Bold, 
                                fontSize = 15.sp
                            )
                            if (isolirCount > 0) {
                                Surface(
                                    shape = RoundedCornerShape(12.dp),
                                    color = Color(0xFFFF3B30).copy(alpha = 0.2f),
                                    border = BorderStroke(1.dp, Color(0xFFFF3B30))
                                ) {
                                    Text(
                                        "$isolirCount Terisolir",
                                        color = Color(0xFFFF3B30),
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.Bold,
                                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp)
                                    )
                                }
                            }
                        }
                        if (unpaidCustomers.isNotEmpty() && !isBulkPayMode) {
                            FilledTonalButton(
                                onClick = {
                                    isBulkPayMode = true
                                    selectedCustomerIdsForBulk = unpaidCustomers.map { it.id }.toSet()
                                },
                                colors = ButtonDefaults.filledTonalButtonColors(
                                    containerColor = neonCyan.copy(alpha = 0.15f),
                                    contentColor = neonCyan
                                ),
                                shape = RoundedCornerShape(8.dp),
                                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp)
                            ) {
                                Icon(Icons.Default.Payments, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(modifier = Modifier.width(4.dp))
                                Text("Bayar Masal", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                            }
                        }
                    }

                    if (isBulkPayMode && unpaidCustomers.isNotEmpty()) {
                        val allSelected = selectedCustomerIdsForBulk.size == unpaidCustomers.size
                        Card(
                            modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
                            colors = CardDefaults.cardColors(containerColor = neonCyan.copy(alpha = 0.08f)),
                            border = BorderStroke(1.dp, neonCyan.copy(alpha = 0.3f)),
                            shape = RoundedCornerShape(10.dp)
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 10.dp, vertical = 6.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    modifier = Modifier.clickable {
                                        selectedCustomerIdsForBulk = if (allSelected) emptySet() else unpaidCustomers.map { it.id }.toSet()
                                    }
                                ) {
                                    Checkbox(
                                        checked = allSelected,
                                        onCheckedChange = { checked ->
                                            selectedCustomerIdsForBulk = if (checked) unpaidCustomers.map { it.id }.toSet() else emptySet()
                                        },
                                        colors = CheckboxDefaults.colors(checkedColor = neonCyan)
                                    )
                                    Spacer(modifier = Modifier.width(4.dp))
                                    Text(
                                        if (allSelected) "Batal Pilih Semua" else "Pilih Semua (${unpaidCustomers.size})",
                                        color = textMain,
                                        fontWeight = FontWeight.SemiBold,
                                        fontSize = 12.sp
                                    )
                                }

                                Text(
                                    "${selectedCustomerIdsForBulk.size} dari ${unpaidCustomers.size} dipilih",
                                    color = neonCyan,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 11.sp
                                )
                            }
                        }
                    }
                    
                    LazyColumn(
                        modifier = Modifier.fillMaxSize(),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        items(unpaidCustomers, key = { it.id }) { customer ->
                            val custId = customer.id.toIntOrNull()
                            val tagihanRecord = if (custId != null) {
                                monthTagihanByCustomer[custId]?.firstOrNull()
                            } else null
                            val isCustomerIsolir = customer.status.contains("ISOL", ignoreCase = true) ||
                                                   customer.status.contains("NONAKTIF", ignoreCase = true) ||
                                                   tagihanRecord?.status?.contains("ISOL", ignoreCase = true) == true ||
                                                   (!customer.isolateDate.isNullOrBlank() && customer.isolateDate != "-" && !customer.status.contains("LUNAS", ignoreCase = true))

                            BillingCustomerItem(
                                customer = customer, 
                                isPaid = false,
                                tagihanStatus = tagihanRecord?.status,
                                isSelectionMode = isBulkPayMode,
                                isSelected = selectedCustomerIdsForBulk.contains(customer.id),
                                onToggleSelect = {
                                    selectedCustomerIdsForBulk = if (selectedCustomerIdsForBulk.contains(customer.id)) {
                                        selectedCustomerIdsForBulk - customer.id
                                    } else {
                                        selectedCustomerIdsForBulk + customer.id
                                    }
                                },
                                cardBg = cardBg, 
                                cardBorder = cardBorder, 
                                textMain = textMain, 
                                textSecondary = textSecondary, 
                                neonCyan = neonCyan, 
                                neonPink = neonPink, 
                                onPayClick = { onNavigateToPayment(customer.id, "$selectedMonth $selectedYear") },
                                onDetailClick = {
                                    val amount = customer.getTotalBillAmount().toString()
                                    onNavigateToSuccess(customer.id, amount, "$selectedMonth $selectedYear", if (isCustomerIsolir) "ISOLIR" else "BELUM BAYAR")
                                },
                                onIsolirClick = {
                                    coroutineScope.launch {
                                        try {
                                            if (isCustomerIsolir) {
                                                val resp = com.example.ui.data.remote.ApiClient.apiService.unIsolateCustomer(customer.id)
                                                val custIdInt = customer.id.toIntOrNull() ?: 0
                                                if (custIdInt > 0) {
                                                    db.pelangganDao().updateStatus(custIdInt, "BELUM BAYAR")
                                                    db.tagihanDao().updateStatusByCustomer(custIdInt, "BELUM BAYAR")
                                                }
                                                android.widget.Toast.makeText(context, resp.message ?: "Berhasil membuka isolir pelanggan", android.widget.Toast.LENGTH_SHORT).show()
                                            } else {
                                                val resp = com.example.ui.data.remote.ApiClient.apiService.isolateCustomer(customer.id)
                                                val custIdInt = customer.id.toIntOrNull() ?: 0
                                                if (custIdInt > 0) {
                                                    db.pelangganDao().updateStatus(custIdInt, "ISOLIR")
                                                    db.tagihanDao().updateStatusByCustomer(custIdInt, "ISOLIR")
                                                }
                                                android.widget.Toast.makeText(context, resp.message ?: "Berhasil mengisolir pelanggan", android.widget.Toast.LENGTH_SHORT).show()
                                            }
                                        } catch (e: Exception) {
                                            val act = if (isCustomerIsolir) "membuka isolir" else "mengisolir"
                                            android.widget.Toast.makeText(context, "Gagal $act pelanggan: ${e.message}", android.widget.Toast.LENGTH_SHORT).show()
                                        }
                                    }
                                },
                                onWaClick = {
                                    customerForWaDialog = customer
                                    val templates = com.example.ui.data.SettingsManager.getWaTemplates()
                                    selectedWaTemplate = templates.firstOrNull()
                                    showWaTemplateDialog = true
                                }
                            )
                        }
                        item { Spacer(modifier = Modifier.height(8.dp)) }
                    }
                } else {
                    // SUDAH BAYAR Summary
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .background(successGreen.copy(alpha = 0.2f))
                            .border(1.dp, cardBorder, RoundedCornerShape(12.dp))
                            .padding(8.dp)
                    ) {
                        Column {
                            Text("Total Tagihan Sudah Dibayar ($selectedMonth $selectedYear)", color = textSecondary, fontSize = 13.sp)
                            Spacer(modifier = Modifier.height(4.dp))
                            Text(totalPaid, color = neonCyan, fontWeight = FontWeight.Bold, fontSize = 24.sp)
                        }
                    }
                    
                    Text(
                        "Daftar Pelanggan Sudah Bayar (${paidCustomers.size})", 
                        color = textMain, 
                        fontWeight = FontWeight.Bold, 
                        fontSize = 15.sp, 
                        modifier = Modifier.padding(top = 4.dp)
                    )
                    
                    LazyColumn(
                        modifier = Modifier.fillMaxSize(),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        items(paidCustomers, key = { it.id }) { customer ->
                            val custId = customer.id.toIntOrNull()
                            val tagihanRecord = if (custId != null) {
                                monthTagihanByCustomer[custId]?.firstOrNull { t ->
                                    t.status.contains("LUNAS", ignoreCase = true) || t.status.contains("SUDAH", ignoreCase = true)
                                }
                            } else null
                            BillingCustomerItem(
                                customer = customer, 
                                isPaid = true,
                                tagihanStatus = tagihanRecord?.status,
                                cardBg = cardBg, 
                                cardBorder = cardBorder, 
                                textMain = textMain, 
                                textSecondary = textSecondary, 
                                neonCyan = neonCyan, 
                                neonPink = neonPink, 
                                onPayClick = {},
                                onDetailClick = {
                                    val amount = tagihanRecord?.amount?.toLong()?.toString()
                                        ?: customer.getTotalBillAmount().toString()
                                    onNavigateToSuccess(customer.id, amount, "$selectedMonth $selectedYear", "LUNAS")
                                },
                                onLongPress = {
                                    customerToCancel = customer
                                    showCancelDialog = true
                                }
                            )
                        }
                        item { Spacer(modifier = Modifier.height(8.dp)) }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun BillingCustomerItem(
    customer: Customer,
    isPaid: Boolean,
    tagihanStatus: String? = null,
    cardBg: Color,
    cardBorder: Color,
    textMain: Color,
    textSecondary: Color,
    neonCyan: Color,
    neonPink: Color,
    onPayClick: () -> Unit,
    onDetailClick: () -> Unit,
    onDeleteClick: () -> Unit = {},
    onLongPress: () -> Unit = {},
    onIsolirClick: () -> Unit = {},
    onWaClick: () -> Unit = {},
    isSelectionMode: Boolean = false,
    isSelected: Boolean = false,
    onToggleSelect: () -> Unit = {}
) {
    val isIsolir = !isPaid && (
        customer.status.contains("ISOL", ignoreCase = true) ||
        customer.status.contains("NONAKTIF", ignoreCase = true) ||
        tagihanStatus?.contains("ISOL", ignoreCase = true) == true ||
        (!customer.isolateDate.isNullOrBlank() && customer.isolateDate != "-" && !customer.status.contains("LUNAS", ignoreCase = true))
    )

    val itemBg = when {
        isSelectionMode && isSelected -> neonCyan.copy(alpha = 0.12f)
        isIsolir -> Color(0xFFFF3B30).copy(alpha = 0.08f)
        else -> cardBg
    }
    val itemBorderColor = when {
        isSelectionMode && isSelected -> neonCyan
        isIsolir -> Color(0xFFFF3B30)
        else -> cardBorder
    }

    Box(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(itemBg)
            .border(if (isIsolir || (isSelectionMode && isSelected)) 1.5.dp else 1.dp, itemBorderColor, RoundedCornerShape(16.dp))
            .then(
                if (isSelectionMode) Modifier.clickable { onToggleSelect() }
                else Modifier.clickable { onDetailClick() }
            )
            .padding(horizontal = 12.dp, vertical = 8.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            if (isSelectionMode) {
                Checkbox(
                    checked = isSelected,
                    onCheckedChange = { onToggleSelect() },
                    colors = CheckboxDefaults.colors(checkedColor = neonCyan),
                    modifier = Modifier.padding(end = 6.dp)
                )
            }

            // Left content: Info and Price
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Text(customer.name, color = textMain, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                    if (isIsolir) {
                        Surface(
                            shape = RoundedCornerShape(4.dp),
                            color = Color(0xFFFF3B30).copy(alpha = 0.2f),
                            border = BorderStroke(1.dp, Color(0xFFFF3B30))
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(3.dp)
                            ) {
                                Icon(Icons.Default.Lock, contentDescription = null, tint = Color(0xFFFF3B30), modifier = Modifier.size(11.dp))
                                Text("ISOLIR", color = Color(0xFFFF3B30), fontSize = 10.sp, fontWeight = FontWeight.ExtraBold)
                            }
                        }
                    }
                }

                Text(customer.phone, color = textSecondary, fontSize = 11.sp)
                Text("Area: ${customer.area}", color = textSecondary, fontSize = 11.sp)

                if (isIsolir) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Text("Status: ", color = textSecondary, fontSize = 11.sp)
                        Text("TERISOLIR", color = Color(0xFFFF3B30), fontWeight = FontWeight.Bold, fontSize = 11.sp)
                        if (!customer.isolateDate.isNullOrBlank() && customer.isolateDate != "-") {
                            Text("• Tgl: ${customer.isolateDate}", color = textSecondary, fontSize = 10.sp)
                        }
                    }
                }
                
                Spacer(modifier = Modifier.height(4.dp))
                Text(customer.getFormattedTotalBill(), color = textMain, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                if (customer.getTotalAdditionalCost() > 0L || customer.getDiscountAmount() > 0L) {
                    val fmt = java.text.NumberFormat.getNumberInstance(java.util.Locale.forLanguageTag("id-ID"))
                    val details = buildList {
                        if (customer.price.isNotBlank()) add("Paket: ${customer.price}")
                        if (customer.getDiscountAmount() > 0L) add("Diskon: -Rp. ${fmt.format(customer.getDiscountAmount())}")
                        if (customer.getAdditionalCost1Amount() > 0L) add("Tambahan 1: +Rp. ${fmt.format(customer.getAdditionalCost1Amount())}")
                        if (customer.getAdditionalCost2Amount() > 0L) add("Tambahan 2: +Rp. ${fmt.format(customer.getAdditionalCost2Amount())}")
                    }.joinToString(" • ")
                    Text(details, color = textSecondary, fontSize = 10.sp)
                }
            }
            
            // Right content: Status, WA (if unpaid), and Actions
            Column(
                horizontalAlignment = Alignment.End,
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                // Status Badge
                val badgeBg = when {
                    isPaid -> neonCyan.copy(alpha = 0.2f)
                    isIsolir -> Color(0xFFFF3B30).copy(alpha = 0.25f)
                    else -> Color(0xFFFF003C).copy(alpha = 0.15f)
                }
                val badgeBorder = when {
                    isPaid -> neonCyan
                    isIsolir -> Color(0xFFFF3B30)
                    else -> Color(0xFFFF003C).copy(alpha = 0.4f)
                }
                val badgeText = when {
                    isPaid -> "LUNAS CASH"
                    isIsolir -> "ISOLIR"
                    else -> "BELUM BAYAR"
                }
                val badgeColor = when {
                    isPaid -> neonCyan
                    isIsolir -> Color(0xFFFF3B30)
                    else -> Color(0xFFFF003C)
                }
                Box(
                    modifier = Modifier
                        .width(110.dp)
                        .height(32.dp)
                        .clip(RoundedCornerShape(8.dp))
                        .background(badgeBg)
                        .border(1.dp, badgeBorder, RoundedCornerShape(8.dp)),
                    contentAlignment = Alignment.Center
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        if (isIsolir) {
                            Icon(Icons.Default.Lock, contentDescription = null, tint = badgeColor, modifier = Modifier.size(12.dp))
                        }
                        Text(
                            badgeText,
                            color = badgeColor,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }

                // WhatsApp Button (Only for unpaid bills)
                if (!isPaid) {
                    Button(
                        onClick = onWaClick,
                        modifier = Modifier.width(110.dp).height(32.dp),
                        contentPadding = PaddingValues(horizontal = 4.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = Color(0xFF25D366),
                            contentColor = Color.White
                        ),
                        shape = RoundedCornerShape(8.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Default.Chat,
                            contentDescription = "Kirim WA",
                            modifier = Modifier.size(14.dp)
                        )
                        Spacer(modifier = Modifier.width(4.dp))
                        Text("KIRIM WA", fontSize = 11.sp, fontWeight = FontWeight.Bold)
                    }
                }

                // Bottom actions row
                Row(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    if (!isPaid) {
                        IconButton(onClick = onDetailClick, modifier = Modifier.size(32.dp)) {
                            Icon(Icons.Default.Receipt, contentDescription = "Lihat Faktur Invoice", tint = neonCyan)
                        }
                        IconButton(onClick = onIsolirClick, modifier = Modifier.size(32.dp)) {
                            Icon(
                                Icons.Default.Lock, 
                                contentDescription = if (isIsolir) "Buka Isolir Pelanggan" else "Isolir Pelanggan", 
                                tint = if (isIsolir) Color(0xFFFF5252) else Color(0xFFD4AF37)
                            )
                        }
                        IconButton(onClick = onDeleteClick, modifier = Modifier.size(32.dp)) {
                            Icon(Icons.Default.Delete, contentDescription = "Hapus", tint = Color(0xFFFF003C))
                        }
                    } else {
                        Button(
                            onClick = onLongPress,
                            modifier = Modifier.height(32.dp),
                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 0.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = Color.Transparent, contentColor = Color(0xFFFF003C)),
                            border = androidx.compose.foundation.BorderStroke(1.dp, Color(0xFFFF003C)),
                            shape = RoundedCornerShape(8.dp)
                        ) {
                            Text("BATAL", fontSize = 11.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                    Button(
                        onClick = {
                            if (isSelectionMode) {
                                onToggleSelect()
                            } else if (!isPaid) {
                                onPayClick()
                            } else {
                                onDetailClick()
                            }
                        },
                        modifier = Modifier.width(110.dp).height(32.dp),
                        contentPadding = PaddingValues(horizontal = 4.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = if (isSelectionMode && isSelected) neonCyan.copy(alpha = 0.3f) else if (!isPaid) neonCyan else Color.Transparent,
                            contentColor = if (!isPaid) Color.Black else neonCyan
                        ),
                        border = if (isPaid) androidx.compose.foundation.BorderStroke(1.dp, neonCyan) else null,
                        shape = RoundedCornerShape(8.dp)
                    ) {
                        Text(
                            if (isSelectionMode) (if (isSelected) "DIPILIH" else "PILIH")
                            else if (!isPaid) "BAYAR" 
                            else "DETAIL", 
                            fontSize = 11.sp, 
                            fontWeight = FontWeight.Bold
                        )
                    }
                }
            }
        }
    }
}

private fun formatPhoneForWhatsapp(phone: String): String {
    val clean = phone.replace(Regex("[^0-9]"), "")
    return if (clean.startsWith("0")) {
        "62" + clean.substring(1)
    } else if (clean.startsWith("62")) {
        clean
    } else {
        if (clean.length >= 9 && !clean.startsWith("62")) "62$clean" else clean
    }
}
