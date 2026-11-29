package com.example.ui.navigation

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.PlatformPushNotification
import com.example.ui.data.SettingsManager
import com.example.ui.data.UserSession
import com.example.ui.data.remote.CustomerDto
import com.example.ui.data.remote.KmpApiClient
import com.example.ui.data.remote.MikrotikQueueDto
import com.example.ui.data.remote.SavedTenantAccount
import com.example.ui.screens.AddOrEditCustomerScreen
import com.example.ui.screens.CollectorDashboardScreen
import com.example.ui.screens.CustomerDetailScreen
import com.example.ui.screens.CustomerListScreen
import com.example.ui.screens.DashboardScreen
import com.example.ui.screens.ManageTenantScreen
import com.example.ui.screens.TeknisiDashboardScreen
import com.example.ui.theme.AppTheme
import kotlinx.coroutines.launch

@Composable
fun AkbarMediaKmpRoot() {
    LaunchedEffect(Unit) {
        SettingsManager.init()
        PlatformPushNotification.requestNotificationPermission()
    }

    val themeSetting by SettingsManager.themeStateFlow.collectAsState()
    val fontScaleSetting by SettingsManager.fontScaleStateFlow.collectAsState()
    val currentUser by UserSession.currentUser.collectAsState()

    val darkTheme = when (themeSetting) {
        "Tema Gelap" -> true
        "Tema Terang" -> false
        else -> isSystemInDarkTheme()
    }
    val fontScaleMultiplier = when (fontScaleSetting) {
        "Kecil" -> 0.95f
        "Sedang" -> 1.15f
        "Besar" -> 1.35f
        else -> 0.95f
    }

    var currentRoute by remember { mutableStateOf("dashboard") }
    var selectedCustomer by remember { mutableStateOf<CustomerDto?>(null) }

    AppTheme(darkTheme = darkTheme, fontScaleMultiplier = fontScaleMultiplier) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(MaterialTheme.colorScheme.background)
                .windowInsetsPadding(WindowInsets.safeDrawing)
        ) {
            if (currentUser == null) {
                KmpLoginScreen(
                    onLoginSuccess = { role ->
                        currentRoute = when (role.uppercase()) {
                            "COLLECTOR" -> "collector"
                            "TEKNISI" -> "teknisi"
                            else -> "dashboard"
                        }
                    }
                )
            } else {
                when (currentRoute) {
                    "dashboard" -> DashboardScreen(
                        onNavigate = { route ->
                            if (route == "add_customer") {
                                selectedCustomer = null
                            }
                            currentRoute = route
                        },
                        onLogout = {
                            UserSession.clearSession()
                            currentRoute = "dashboard"
                        }
                    )
                    "manage_tenant" -> ManageTenantScreen(
                        onBack = { currentRoute = "dashboard" }
                    )
                    "collector" -> CollectorDashboardScreen(
                        onBack = { currentRoute = "dashboard" },
                        onOpenCustomerDetail = { cust ->
                            selectedCustomer = cust
                            currentRoute = "customer_detail"
                        }
                    )
                    "teknisi" -> TeknisiDashboardScreen(
                        onBack = { currentRoute = "dashboard" }
                    )
                    "customers" -> CustomerListScreen(
                        onBack = { currentRoute = "dashboard" },
                        onAddCustomer = {
                            selectedCustomer = null
                            currentRoute = "add_customer"
                        },
                        onSelectCustomer = { cust ->
                            selectedCustomer = cust
                            currentRoute = "customer_detail"
                        }
                    )
                    "customer_detail" -> {
                        val cust = selectedCustomer
                        if (cust != null) {
                            CustomerDetailScreen(
                                customer = cust,
                                onBack = { currentRoute = "customers" },
                                onEditCustomer = { toEdit ->
                                    selectedCustomer = toEdit
                                    currentRoute = "edit_customer"
                                }
                            )
                        } else {
                            currentRoute = "customers"
                        }
                    }
                    "add_customer" -> AddOrEditCustomerScreen(
                        initialCustomer = null,
                        onBack = { currentRoute = "customers" },
                        onSaved = {
                            currentRoute = "customers"
                        }
                    )
                    "edit_customer" -> AddOrEditCustomerScreen(
                        initialCustomer = selectedCustomer,
                        onBack = { currentRoute = "customer_detail" },
                        onSaved = { updated ->
                            selectedCustomer = updated
                            currentRoute = "customer_detail"
                        }
                    )
                    "billing" -> CollectorDashboardScreen(
                        onBack = { currentRoute = "dashboard" },
                        onOpenCustomerDetail = { cust ->
                            selectedCustomer = cust
                            currentRoute = "customer_detail"
                        }
                    )
                    "mikrotik_queue" -> KmpMikrotikQueueScreen(
                        onBack = { currentRoute = "dashboard" }
                    )
                    "settings" -> KmpSettingsScreen(
                        onBack = { currentRoute = "dashboard" }
                    )
                    else -> DashboardScreen(
                        onNavigate = { currentRoute = it },
                        onLogout = { UserSession.clearSession() }
                    )
                }
            }
        }
    }
}

@Composable
private fun KmpLoginScreen(
    onLoginSuccess: (String) -> Unit
) {
    val isDark = MaterialTheme.colorScheme.background.luminance() < 0.5f
    val cardBg = if (isDark) Color(0xFF181822) else Color.White
    val cardBorder = if (isDark) Color(0xFF252836) else Color(0xFFE0E5EC)
    val textMain = if (isDark) Color.White else Color(0xFF1A1A1A)
    val neonCyan = if (isDark) Color(0xFF00E5FF) else Color(0xFF0066FF)

    var username by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var isLoading by remember { mutableStateOf(false) }
    var errorMsg by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    Box(
        modifier = Modifier.fillMaxSize().padding(20.dp),
        contentAlignment = Alignment.Center
    ) {
        Card(
            shape = RoundedCornerShape(20.dp),
            colors = CardDefaults.cardColors(containerColor = cardBg),
            border = BorderStroke(1.dp, cardBorder),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(
                modifier = Modifier.padding(24.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Text(
                    text = "AKBAR MEDIA",
                    color = textMain,
                    fontWeight = FontWeight.ExtraBold,
                    fontSize = 24.sp
                )
                Text(
                    text = "Sistem Manajemen ISP, Penagihan, MikroTik & RADIUS",
                    color = neonCyan,
                    fontSize = 12.sp
                )

                if (!errorMsg.isNullOrBlank()) {
                    Surface(
                        color = Color(0xFFFF5252).copy(alpha = 0.14f),
                        shape = RoundedCornerShape(10.dp),
                        border = BorderStroke(1.dp, Color(0xFFFF5252).copy(alpha = 0.4f)),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            text = errorMsg ?: "",
                            color = Color(0xFFFF5252),
                            fontSize = 12.sp,
                            modifier = Modifier.padding(10.dp)
                        )
                    }
                }

                OutlinedTextField(
                    value = username,
                    onValueChange = { username = it },
                    label = { Text("Username") },
                    leadingIcon = { Icon(Icons.Default.Person, contentDescription = null) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = password,
                    onValueChange = { password = it },
                    label = { Text("Password") },
                    leadingIcon = { Icon(Icons.Default.Lock, contentDescription = null) },
                    visualTransformation = PasswordVisualTransformation(),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )

                Button(
                    onClick = {
                        if (username.isBlank() || password.isBlank()) return@Button
                        scope.launch {
                            isLoading = true
                            errorMsg = null
                            try {
                                val resp = KmpApiClient.login(username, password)
                                if (resp.success && !resp.token.isNullOrBlank()) {
                                    UserSession.setSession(resp)
                                    SettingsManager.addOrUpdateSavedAccount(
                                        SavedTenantAccount(
                                            id = "acc_${resp.db_name ?: username}",
                                            name = resp.username ?: username,
                                            username = resp.username ?: username,
                                            password = password,
                                            token = resp.token,
                                            role = resp.role ?: "ADMIN",
                                            dbName = resp.db_name ?: "app_db",
                                            vpsUrl = SettingsManager.apiBaseUrl,
                                            allowedAreas = resp.allowed_areas ?: "",
                                            allowedMenus = resp.allowed_menus ?: ""
                                        )
                                    )
                                    onLoginSuccess(resp.role ?: "ADMIN")
                                } else {
                                    errorMsg = resp.message ?: "Username atau password salah!"
                                }
                            } catch (e: Exception) {
                                errorMsg = "Gagal terhubung ke server: ${e.message}"
                            } finally {
                                isLoading = false
                            }
                        }
                    },
                    enabled = !isLoading,
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF00C853)),
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.fillMaxWidth().height(48.dp)
                ) {
                    Text(
                        text = if (isLoading) "Memverifikasi Akun..." else "Masuk ke Aplikasi",
                        color = Color.White,
                        fontWeight = FontWeight.Bold
                    )
                }
            }
        }
    }
}

@Composable
private fun KmpMikrotikQueueScreen(
    onBack: () -> Unit
) {
    val isDark = MaterialTheme.colorScheme.background.luminance() < 0.5f
    val bgColor = if (isDark) Color(0xFF0A0A0A) else Color(0xFFF4F7FA)
    val cardBg = if (isDark) Color(0xFF181822) else Color.White
    val cardBorder = if (isDark) Color(0xFF252836) else Color(0xFFE0E5EC)
    val textMain = if (isDark) Color.White else Color(0xFF1A1A1A)
    val textSub = if (isDark) Color(0xFF9E9E9E) else Color(0xFF666666)
    val neonCyan = if (isDark) Color(0xFF00E5FF) else Color(0xFF0066FF)

    var queues by remember { mutableStateOf<List<MikrotikQueueDto>>(emptyList()) }
    val scope = rememberCoroutineScope()

    LaunchedEffect(Unit) {
        queues = KmpApiClient.fetchMikrotikQueues()
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize().background(bgColor).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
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
                        Text("MikroTik Queue & Persistent API", color = textMain, fontWeight = FontWeight.ExtraBold, fontSize = 18.sp)
                        Text("Manajemen Simple Queue (Static IP) & FreeRADIUS PPPoE", color = neonCyan, fontSize = 11.sp)
                    }
                }
                IconButton(onClick = { scope.launch { queues = KmpApiClient.fetchMikrotikQueues() } }) {
                    Icon(Icons.Default.Refresh, contentDescription = "Muat Ulang", tint = neonCyan)
                }
            }
        }

        items(queues) { q ->
            Card(
                shape = RoundedCornerShape(12.dp),
                colors = CardDefaults.cardColors(containerColor = cardBg),
                border = BorderStroke(1.dp, cardBorder),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(14.dp)) {
                    Text(text = q.name, color = textMain, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                    Text(text = "Target IP: ${q.target} • Max-Limit: ${q.maxLimit}", color = neonCyan, fontSize = 12.sp)
                    if (q.comment.isNotBlank()) {
                        Text(text = q.comment, color = textSub, fontSize = 11.sp)
                    }
                }
            }
        }
    }
}

@Composable
private fun KmpSettingsScreen(
    onBack: () -> Unit
) {
    val isDark = MaterialTheme.colorScheme.background.luminance() < 0.5f
    val bgColor = if (isDark) Color(0xFF0A0A0A) else Color(0xFFF4F7FA)
    val cardBg = if (isDark) Color(0xFF181822) else Color.White
    val cardBorder = if (isDark) Color(0xFF252836) else Color(0xFFE0E5EC)
    val textMain = if (isDark) Color.White else Color(0xFF1A1A1A)
    val neonCyan = if (isDark) Color(0xFF00E5FF) else Color(0xFF0066FF)

    val currentTheme by SettingsManager.themeStateFlow.collectAsState()
    val currentFontScale by SettingsManager.fontScaleStateFlow.collectAsState()
    var savedAccounts by remember { mutableStateOf(SettingsManager.savedAccounts) }

    LazyColumn(
        modifier = Modifier.fillMaxSize().background(bgColor).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = onBack) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Kembali", tint = textMain)
                }
                Text("Pengaturan & Multi-Akun", color = textMain, fontWeight = FontWeight.ExtraBold, fontSize = 18.sp)
            }
        }

        item {
            Card(
                shape = RoundedCornerShape(14.dp),
                colors = CardDefaults.cardColors(containerColor = cardBg),
                border = BorderStroke(1.dp, cardBorder),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Tema Tampilan", color = textMain, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        listOf("Tema Gelap", "Tema Terang").forEach { t ->
                            FilterChip(
                                selected = currentTheme == t,
                                onClick = { SettingsManager.appTheme = t },
                                label = { Text(t) }
                            )
                        }
                    }

                    Text("Ukuran Huruf", color = textMain, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        listOf("Kecil", "Sedang", "Besar").forEach { f ->
                            FilterChip(
                                selected = currentFontScale == f,
                                onClick = { SettingsManager.fontScale = f },
                                label = { Text(f) }
                            )
                        }
                    }
                }
            }
        }

        if (savedAccounts.isNotEmpty()) {
            item {
                Text("Multi-Akun Tersimpan (Ketuk untuk Beralih)", color = textMain, fontWeight = FontWeight.Bold, fontSize = 14.sp)
            }
            items(savedAccounts) { acc ->
                Card(
                    shape = RoundedCornerShape(12.dp),
                    colors = CardDefaults.cardColors(containerColor = cardBg),
                    border = BorderStroke(1.dp, cardBorder),
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable {
                            UserSession.setSession(
                                com.example.ui.data.remote.LoginResponse(
                                    success = true,
                                    token = acc.token,
                                    username = acc.username,
                                    role = acc.role,
                                    db_name = acc.dbName,
                                    allowed_areas = acc.allowedAreas,
                                    allowed_menus = acc.allowedMenus
                                )
                            )
                            savedAccounts = SettingsManager.savedAccounts
                            onBack()
                        }
                ) {
                    Row(
                        modifier = Modifier.padding(14.dp).fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column {
                            Text(text = acc.name.ifBlank { acc.username }, color = textMain, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                            Text(text = "${acc.username} • ${acc.role}", color = neonCyan, fontSize = 12.sp)
                        }
                        Text("Beralih", color = neonCyan, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                    }
                }
            }
        }
    }
}
