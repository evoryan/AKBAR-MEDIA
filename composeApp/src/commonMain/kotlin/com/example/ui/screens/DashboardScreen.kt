package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Logout
import androidx.compose.material.icons.filled.AccountBalanceWallet
import androidx.compose.material.icons.filled.Campaign
import androidx.compose.material.icons.filled.Cloud
import androidx.compose.material.icons.filled.Group
import androidx.compose.material.icons.filled.ManageAccounts
import androidx.compose.material.icons.filled.NotificationsActive
import androidx.compose.material.icons.filled.PersonAdd
import androidx.compose.material.icons.filled.ReceiptLong
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Router
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Speed
import androidx.compose.material.icons.filled.SupportAgent
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.ui.data.SettingsManager
import com.example.ui.data.UserSession
import com.example.ui.data.remote.CustomerDto
import com.example.ui.data.remote.KmpApiClient
import kotlinx.coroutines.launch

@Composable
fun DashboardScreen(
    onNavigate: (String) -> Unit,
    onLogout: () -> Unit
) {
    val isDark = MaterialTheme.colorScheme.background.luminance() < 0.5f
    val bgColor = if (isDark) Color(0xFF0A0A0A) else Color(0xFFF4F7FA)
    val cardBg = if (isDark) Color(0xFF181822) else Color.White
    val cardBorder = if (isDark) Color(0xFF252836) else Color(0xFFE0E5EC)
    val textMain = if (isDark) Color.White else Color(0xFF1A1A1A)
    val textSub = if (isDark) Color(0xFF9E9E9E) else Color(0xFF666666)
    val neonCyan = if (isDark) Color(0xFF00E5FF) else Color(0xFF0066FF)
    val goldAmber = Color(0xFFFFD700)

    val currentUser by UserSession.currentUser.collectAsState()
    val globalAnnouncements by SettingsManager.globalAnnouncementsFlow.collectAsState()
    val tenantInfos by SettingsManager.tenantInfosFlow.collectAsState()
    val appVersion by SettingsManager.appVersionFlow.collectAsState()

    var customers by remember { mutableStateOf<List<CustomerDto>>(emptyList()) }
    var isLoading by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()

    fun refreshDashboard() {
        scope.launch {
            isLoading = true
            SettingsManager.syncSettingsFromRemote()
            customers = KmpApiClient.fetchCustomers()
            isLoading = false
        }
    }

    LaunchedEffect(currentUser?.db_name) {
        refreshDashboard()
    }

    val totalCustomers = customers.size
    val unpaidCustomers = customers.count { !it.status.equals("Lunas", ignoreCase = true) }
    val paidCustomers = customers.count { it.status.equals("Lunas", ignoreCase = true) }
    val isSuperAdmin = currentUser?.role?.equals("SUPERADMIN", ignoreCase = true) == true ||
        currentUser?.username?.equals("superadmin", ignoreCase = true) == true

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
                Column {
                    Text(
                        text = SettingsManager.companyName,
                        color = textMain,
                        fontWeight = FontWeight.ExtraBold,
                        fontSize = 20.sp
                    )
                    Text(
                        text = "${currentUser?.username ?: "Admin"} • ${currentUser?.role ?: "ADMIN"} • $appVersion",
                        color = neonCyan,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    IconButton(onClick = { refreshDashboard() }) {
                        Icon(Icons.Default.Refresh, contentDescription = "Refresh", tint = neonCyan)
                    }
                    IconButton(onClick = onLogout) {
                        Icon(Icons.AutoMirrored.Filled.Logout, contentDescription = "Keluar", tint = Color(0xFFFF5252))
                    }
                }
            }
        }

        // Real-time Card Informasi Sistem & Tenant + Master Panel Broadcasts
        item {
            Card(
                shape = RoundedCornerShape(16.dp),
                colors = CardDefaults.cardColors(containerColor = cardBg),
                border = BorderStroke(1.dp, if (globalAnnouncements.isNotEmpty()) goldAmber.copy(alpha = 0.6f) else cardBorder),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Icon(
                            imageVector = if (globalAnnouncements.isNotEmpty()) Icons.Default.Campaign else Icons.Default.NotificationsActive,
                            contentDescription = "Informasi Sistem & Tenant",
                            tint = if (globalAnnouncements.isNotEmpty()) goldAmber else neonCyan,
                            modifier = Modifier.size(20.dp)
                        )
                        Text(
                            text = "Informasi Sistem & Tenant",
                            color = textMain,
                            fontWeight = FontWeight.Bold,
                            fontSize = 14.sp
                        )
                    }

                    if (globalAnnouncements.isNotEmpty()) {
                        globalAnnouncements.forEach { ann ->
                            Surface(
                                color = goldAmber.copy(alpha = 0.12f),
                                shape = RoundedCornerShape(10.dp),
                                border = BorderStroke(1.dp, goldAmber.copy(alpha = 0.45f)),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Column(modifier = Modifier.padding(10.dp)) {
                                    Text(
                                        text = "★ ${ann.title.ifBlank { "Pemberitahuan Master Panel" }}",
                                        color = goldAmber,
                                        fontWeight = FontWeight.Bold,
                                        fontSize = 12.sp
                                    )
                                    Spacer(modifier = Modifier.height(2.dp))
                                    Text(
                                        text = ann.message,
                                        color = goldAmber.copy(alpha = 0.95f),
                                        fontSize = 12.sp
                                    )
                                }
                            }
                        }
                    }

                    if (tenantInfos.isNotEmpty()) {
                        tenantInfos.forEach { info ->
                            Text(
                                text = "• $info",
                                color = textMain,
                                fontSize = 12.sp
                            )
                        }
                    } else {
                        Text(
                            text = SettingsManager.dashboardInfo,
                            color = textSub,
                            fontSize = 12.sp
                        )
                        if (SettingsManager.dashboardInfo2.isNotBlank()) {
                            Text(
                                text = SettingsManager.dashboardInfo2,
                                color = textSub,
                                fontSize = 11.sp
                            )
                        }
                    }
                }
            }
        }

        // Summary Metric Cards
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                MetricSummaryCard(
                    title = "TOTAL PELANGGAN",
                    value = "$totalCustomers",
                    subtitle = if (isLoading) "Sinkronisasi..." else "Aktif & Terdaftar",
                    accent = neonCyan,
                    cardBg = cardBg,
                    cardBorder = cardBorder,
                    textMain = textMain,
                    modifier = Modifier.weight(1f).clickable { onNavigate("customers") }
                )
                MetricSummaryCard(
                    title = "BELUM BAYAR",
                    value = "$unpaidCustomers",
                    subtitle = "Lunas: $paidCustomers",
                    accent = Color(0xFFFF5252),
                    cardBg = cardBg,
                    cardBorder = cardBorder,
                    textMain = textMain,
                    modifier = Modifier.weight(1f).clickable { onNavigate("billing") }
                )
            }
        }

        // Main Menu Grid
        item {
            Text(
                text = "Menu Operasional",
                color = textMain,
                fontWeight = FontWeight.Bold,
                fontSize = 15.sp
            )
        }

        item {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                    DashboardActionCard(
                        title = "Data Pelanggan",
                        subtitle = "PPPoE, Static IP & Peta",
                        icon = Icons.Default.Group,
                        tint = neonCyan,
                        cardBg = cardBg,
                        cardBorder = cardBorder,
                        textMain = textMain,
                        textSub = textSub,
                        onClick = { onNavigate("customers") },
                        modifier = Modifier.weight(1f)
                    )
                    DashboardActionCard(
                        title = "Tambah Pelanggan",
                        subtitle = "Input PPPoE / Non-PPPoE",
                        icon = Icons.Default.PersonAdd,
                        tint = Color(0xFF00E676),
                        cardBg = cardBg,
                        cardBorder = cardBorder,
                        textMain = textMain,
                        textSub = textSub,
                        onClick = { onNavigate("add_customer") },
                        modifier = Modifier.weight(1f)
                    )
                }

                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                    DashboardActionCard(
                        title = "Tagihan & Struk",
                        subtitle = "Bayar & Kirim WA",
                        icon = Icons.Default.ReceiptLong,
                        tint = Color(0xFFFFB300),
                        cardBg = cardBg,
                        cardBorder = cardBorder,
                        textMain = textMain,
                        textSub = textSub,
                        onClick = { onNavigate("billing") },
                        modifier = Modifier.weight(1f)
                    )
                    DashboardActionCard(
                        title = "Menu Kolektor",
                        subtitle = "Filter Area & Alamat",
                        icon = Icons.Default.AccountBalanceWallet,
                        tint = Color(0xFFAB47BC),
                        cardBg = cardBg,
                        cardBorder = cardBorder,
                        textMain = textMain,
                        textSub = textSub,
                        onClick = { onNavigate("collector") },
                        modifier = Modifier.weight(1f)
                    )
                }

                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                    DashboardActionCard(
                        title = "Menu Teknisi & ODP",
                        subtitle = "Jaringan, ACS & Tiket",
                        icon = Icons.Default.SupportAgent,
                        tint = Color(0xFF26A69A),
                        cardBg = cardBg,
                        cardBorder = cardBorder,
                        textMain = textMain,
                        textSub = textSub,
                        onClick = { onNavigate("teknisi") },
                        modifier = Modifier.weight(1f)
                    )
                    DashboardActionCard(
                        title = "MikroTik, Queue & RADIUS",
                        subtitle = "Persistent API & Bandwidth",
                        icon = Icons.Default.Speed,
                        tint = Color(0xFF42A5F5),
                        cardBg = cardBg,
                        cardBorder = cardBorder,
                        textMain = textMain,
                        textSub = textSub,
                        onClick = { onNavigate("mikrotik_queue") },
                        modifier = Modifier.weight(1f)
                    )
                }

                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                    if (isSuperAdmin) {
                        DashboardActionCard(
                            title = "Master Panel Tenant",
                            subtitle = "Kelola DB & Broadcast Global",
                            icon = Icons.Default.ManageAccounts,
                            tint = goldAmber,
                            cardBg = cardBg,
                            cardBorder = cardBorder,
                            textMain = textMain,
                            textSub = textSub,
                            onClick = { onNavigate("manage_tenant") },
                            modifier = Modifier.weight(1f)
                        )
                    }
                    DashboardActionCard(
                        title = "Pengaturan & Multi-Akun",
                        subtitle = "Tema, Font, Profil & Akun",
                        icon = Icons.Default.Settings,
                        tint = Color(0xFF9D00FF),
                        cardBg = cardBg,
                        cardBorder = cardBorder,
                        textMain = textMain,
                        textSub = textSub,
                        onClick = { onNavigate("settings") },
                        modifier = Modifier.weight(1f)
                    )
                }
            }
        }
    }
}

@Composable
private fun MetricSummaryCard(
    title: String,
    value: String,
    subtitle: String,
    accent: Color,
    cardBg: Color,
    cardBorder: Color,
    textMain: Color,
    modifier: Modifier = Modifier
) {
    Card(
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = cardBg),
        border = BorderStroke(1.dp, cardBorder),
        modifier = modifier
    ) {
        Column(modifier = Modifier.padding(14.dp)) {
            Text(text = title, color = accent, fontSize = 11.sp, fontWeight = FontWeight.Bold)
            Spacer(modifier = Modifier.height(4.dp))
            Text(text = value, color = textMain, fontSize = 24.sp, fontWeight = FontWeight.ExtraBold)
            Spacer(modifier = Modifier.height(2.dp))
            Text(text = subtitle, color = accent.copy(alpha = 0.85f), fontSize = 11.sp)
        }
    }
}

@Composable
private fun DashboardActionCard(
    title: String,
    subtitle: String,
    icon: ImageVector,
    tint: Color,
    cardBg: Color,
    cardBorder: Color,
    textMain: Color,
    textSub: Color,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    Card(
        shape = RoundedCornerShape(14.dp),
        colors = CardDefaults.cardColors(containerColor = cardBg),
        border = BorderStroke(1.dp, cardBorder),
        modifier = modifier.clickable(onClick = onClick)
    ) {
        Row(
            modifier = Modifier.padding(14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Surface(
                color = tint.copy(alpha = 0.14f),
                shape = RoundedCornerShape(10.dp),
                border = BorderStroke(1.dp, tint.copy(alpha = 0.35f)),
                modifier = Modifier.size(40.dp)
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(icon, contentDescription = title, tint = tint, modifier = Modifier.size(20.dp))
                }
            }
            Column {
                Text(text = title, color = textMain, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                Text(text = subtitle, color = textSub, fontSize = 11.sp)
            }
        }
    }
}
