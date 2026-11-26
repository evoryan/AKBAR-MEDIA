package com.example.ui.screens

import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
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
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.ui.data.remote.ApiClient
import com.example.ui.data.remote.RadiusConfigRequest
import com.example.ui.data.remote.RadiusSyncRequest
import com.example.ui.data.remote.RadiusTestResponse
import kotlinx.coroutines.launch

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun RadiusSettingsScreen(
    onBack: () -> Unit,
    onNavigateToRadiusSecrets: () -> Unit = {}
) {
    val isDark = MaterialTheme.colorScheme.background.luminance() < 0.5f
    val bgMain = if (isDark) Color(0xFF0A0A0A) else Color(0xFFF1F5F9)
    val headerBg = if (isDark) Color(0xFF1F0216) else Color(0xFFE2E8F0)
    val cardBg = if (isDark) Color(0xFF11111A) else Color(0xFFFFFFFF)
    val cardBorder = if (isDark) Color(0xFF28283C) else Color(0xFFCBD5E1)
    val textMain = if (isDark) Color(0xFFFFFFFF) else Color(0xFF0F172A)
    val textSecondary = if (isDark) Color(0xFFAAAAAA) else Color(0xFF475569)
    val accent = if (isDark) Color(0xFF00FFFF) else Color(0xFF0265DC)
    val successGreen = if (isDark) Color(0xFF00E676) else Color(0xFF16A34A)
    val errorRed = Color(0xFFEF4444)
    val warningAmber = Color(0xFFF59E0B)

    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var isLoading by remember { mutableStateOf(true) }
    var isSaving by remember { mutableStateOf(false) }
    var isTesting by remember { mutableStateOf(false) }
    var isSyncing by remember { mutableStateOf(false) }

    var enabled by remember { mutableStateOf(false) }
    var mode by remember { mutableStateOf("radius") } // mikrotik, radius, both
    var useSameDb by remember { mutableStateOf(true) }
    var dbHost by remember { mutableStateOf("127.0.0.1") }
    var dbPort by remember { mutableStateOf("3306") }
    var dbUser by remember { mutableStateOf("radius") }
    var dbName by remember { mutableStateOf("radius") }
    var dbPassword by remember { mutableStateOf("") }
    var hasDbPassword by remember { mutableStateOf(false) }
    var showDbPassword by remember { mutableStateOf(false) }

    var isolirMethod by remember { mutableStateOf("reject") } // reject, group
    var isolirGroup by remember { mutableStateOf("ISOLIR") }

    var coaEnabled by remember { mutableStateOf(true) }
    var coaPort by remember { mutableStateOf("3799") }
    var coaSecret by remember { mutableStateOf("") }
    var hasCoaSecret by remember { mutableStateOf(false) }
    var showCoaSecret by remember { mutableStateOf(false) }

    var autoSyncCustomer by remember { mutableStateOf(true) }

    var testResult by remember { mutableStateOf<RadiusTestResponse?>(null) }
    var errorMessage by remember { mutableStateOf<String?>(null) }

    var showSyncDialog by remember { mutableStateOf(false) }
    var syncDefaultPassword by remember { mutableStateOf("123456") }
    var syncOverwrite by remember { mutableStateOf(false) }

    fun buildRequest(): RadiusConfigRequest {
        val parsedDbPort = dbPort.toIntOrNull()?.coerceIn(1, 65535) ?: 3306
        val parsedCoaPort = coaPort.toIntOrNull()?.coerceIn(1, 65535) ?: 3799
        val effectiveMode = if (!enabled) "mikrotik" else mode
        return RadiusConfigRequest(
            enabled = enabled,
            mode = effectiveMode,
            useSameDb = useSameDb,
            dbHost = dbHost.trim().ifEmpty { "127.0.0.1" },
            dbPort = parsedDbPort,
            dbUser = dbUser.trim(),
            dbName = dbName.trim().ifEmpty { "radius" },
            dbPassword = dbPassword.ifEmpty { null },
            isolirMethod = isolirMethod,
            isolirGroup = isolirGroup.trim().ifEmpty { "ISOLIR" },
            coaEnabled = coaEnabled,
            coaPort = parsedCoaPort,
            coaSecret = coaSecret.ifEmpty { null },
            autoSyncCustomer = autoSyncCustomer
        )
    }

    LaunchedEffect(Unit) {
        try {
            isLoading = true
            errorMessage = null
            val cfg = ApiClient.apiService.getRadiusConfig()
            enabled = cfg.enabled
            mode = if (cfg.mode == "mikrotik" && !cfg.enabled) "radius" else cfg.mode
            useSameDb = cfg.useSameDb
            dbHost = cfg.dbHost
            dbPort = cfg.dbPort.toString()
            dbUser = cfg.dbUser
            dbName = cfg.dbName
            hasDbPassword = cfg.hasDbPassword
            isolirMethod = cfg.isolirMethod
            isolirGroup = cfg.isolirGroup
            coaEnabled = cfg.coaEnabled
            coaPort = cfg.coaPort.toString()
            hasCoaSecret = cfg.hasCoaSecret
            autoSyncCustomer = cfg.autoSyncCustomer
        } catch (e: Exception) {
            errorMessage = "Gagal memuat konfigurasi RADIUS: ${e.message}"
        } finally {
            isLoading = false
        }
    }

    Scaffold(
        containerColor = bgMain,
        topBar = {
            TopAppBar(
                title = {
                    Column {
                        Text(
                            "Pengaturan RADIUS",
                            color = textMain,
                            fontSize = 18.sp,
                            fontWeight = FontWeight.Bold
                        )
                        Text(
                            "FreeRADIUS SQL & CoA Disconnect (PPPoE)",
                            color = textSecondary,
                            fontSize = 11.sp
                        )
                    }
                },
                navigationIcon = {
                    IconButton(onClick = onBack, modifier = Modifier.testTag("radius_back_button")) {
                        Icon(
                            Icons.AutoMirrored.Filled.ArrowBack,
                            contentDescription = "Kembali",
                            tint = textMain
                        )
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = headerBg)
            )
        }
    ) { innerPadding ->
        if (isLoading) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(innerPadding),
                contentAlignment = Alignment.Center
            ) {
                CircularProgressIndicator(color = accent)
            }
        } else {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(innerPadding)
                    .verticalScroll(rememberScrollState())
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp)
            ) {
                if (errorMessage != null) {
                    Surface(
                        color = errorRed.copy(alpha = 0.14f),
                        shape = RoundedCornerShape(12.dp),
                        border = BorderStroke(1.dp, errorRed.copy(alpha = 0.4f)),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier.padding(12.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Icon(Icons.Default.ErrorOutline, contentDescription = null, tint = errorRed)
                            Text(errorMessage!!, color = textMain, fontSize = 12.sp)
                        }
                    }
                }

                // 1. STATUS & MODE RADIUS
                RadiusSectionCard(
                    title = "Mode Manajemen Secret PPPoE",
                    icon = Icons.Default.Dns,
                    accent = accent,
                    cardBg = cardBg,
                    cardBorder = cardBorder,
                    textMain = textMain
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Aktifkan Dukungan RADIUS", color = textMain, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                            Text(
                                "Kelola secret PPPoE pelanggan melalui database FreeRADIUS SQL.",
                                color = textSecondary,
                                fontSize = 12.sp
                            )
                        }
                        Switch(
                            checked = enabled,
                            onCheckedChange = {
                                enabled = it
                                if (it && mode == "mikrotik") mode = "radius"
                            },
                            modifier = Modifier.testTag("radius_enable_switch"),
                            colors = SwitchDefaults.colors(checkedThumbColor = Color.Black, checkedTrackColor = accent)
                        )
                    }

                    if (enabled) {
                        HorizontalDivider(color = cardBorder)
                        Text("Sumber Data Secret Pelanggan", color = textSecondary, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            RadiusChoiceChip(
                                label = "RADIUS Saja",
                                selected = mode == "radius",
                                accent = accent,
                                textMain = textMain,
                                textSecondary = textSecondary,
                                modifier = Modifier.weight(1f).testTag("radius_mode_radius")
                            ) { mode = "radius" }
                            RadiusChoiceChip(
                                label = "Hybrid (Keduanya)",
                                selected = mode == "both",
                                accent = accent,
                                textMain = textMain,
                                textSecondary = textSecondary,
                                modifier = Modifier.weight(1f).testTag("radius_mode_both")
                            ) { mode = "both" }
                        }
                        Text(
                            text = if (mode == "both")
                                "Mode Hybrid: Secret disinkronkan ke RADIUS & MikroTik sekaligus, status online digabung."
                            else
                                "Mode RADIUS Saja: Semua tambah/edit/isolir/buka-isolir secret langsung ke database FreeRADIUS.",
                            color = textSecondary,
                            fontSize = 11.sp
                        )

                        HorizontalDivider(color = cardBorder)
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text("Auto-Sync Pelanggan Baru", color = textMain, fontWeight = FontWeight.Medium, fontSize = 13.sp)
                                Text(
                                    "Otomatis simpan secret ke RADIUS saat tambah/edit pelanggan.",
                                    color = textSecondary,
                                    fontSize = 11.sp
                                )
                            }
                            Switch(
                                checked = autoSyncCustomer,
                                onCheckedChange = { autoSyncCustomer = it },
                                modifier = Modifier.testTag("radius_autosync_switch"),
                                colors = SwitchDefaults.colors(checkedThumbColor = Color.Black, checkedTrackColor = accent)
                            )
                        }
                    }
                }

                // 2. DATABASE FREERADIUS
                RadiusSectionCard(
                    title = "Koneksi Database FreeRADIUS (MySQL)",
                    icon = Icons.Default.Storage,
                    accent = accent,
                    cardBg = cardBg,
                    cardBorder = cardBorder,
                    textMain = textMain
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Gunakan Database Server Ini", color = textMain, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                            Text(
                                "Tabel radcheck, radusergroup, radreply & radacct dibuat otomatis di DB tenant.",
                                color = textSecondary,
                                fontSize = 11.sp
                            )
                        }
                        Switch(
                            checked = useSameDb,
                            onCheckedChange = { useSameDb = it },
                            modifier = Modifier.testTag("radius_samedb_switch"),
                            colors = SwitchDefaults.colors(checkedThumbColor = Color.Black, checkedTrackColor = accent)
                        )
                    }

                    if (!useSameDb) {
                        HorizontalDivider(color = cardBorder)
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(
                                value = dbHost,
                                onValueChange = { dbHost = it },
                                label = { Text("Host / IP MySQL") },
                                singleLine = true,
                                modifier = Modifier.weight(2f).testTag("radius_db_host_input"),
                                colors = OutlinedTextFieldDefaults.colors(
                                    focusedBorderColor = accent,
                                    unfocusedBorderColor = cardBorder,
                                    focusedTextColor = textMain,
                                    unfocusedTextColor = textMain
                                )
                            )
                            OutlinedTextField(
                                value = dbPort,
                                onValueChange = { dbPort = it.filter { ch -> ch.isDigit() } },
                                label = { Text("Port") },
                                singleLine = true,
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                                modifier = Modifier.weight(1f).testTag("radius_db_port_input"),
                                colors = OutlinedTextFieldDefaults.colors(
                                    focusedBorderColor = accent,
                                    unfocusedBorderColor = cardBorder,
                                    focusedTextColor = textMain,
                                    unfocusedTextColor = textMain
                                )
                            )
                        }
                        OutlinedTextField(
                            value = dbName,
                            onValueChange = { dbName = it },
                            label = { Text("Nama Database FreeRADIUS") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().testTag("radius_db_name_input"),
                            colors = OutlinedTextFieldDefaults.colors(
                                focusedBorderColor = accent,
                                unfocusedBorderColor = cardBorder,
                                focusedTextColor = textMain,
                                unfocusedTextColor = textMain
                            )
                        )
                        OutlinedTextField(
                            value = dbUser,
                            onValueChange = { dbUser = it },
                            label = { Text("Username Database") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().testTag("radius_db_user_input"),
                            colors = OutlinedTextFieldDefaults.colors(
                                focusedBorderColor = accent,
                                unfocusedBorderColor = cardBorder,
                                focusedTextColor = textMain,
                                unfocusedTextColor = textMain
                            )
                        )
                        OutlinedTextField(
                            value = dbPassword,
                            onValueChange = { dbPassword = it },
                            label = {
                                Text(if (hasDbPassword) "Password DB (kosongkan jika tidak diubah)" else "Password Database")
                            },
                            singleLine = true,
                            visualTransformation = if (showDbPassword) VisualTransformation.None else PasswordVisualTransformation(),
                            trailingIcon = {
                                IconButton(onClick = { showDbPassword = !showDbPassword }) {
                                    Icon(
                                        if (showDbPassword) Icons.Default.VisibilityOff else Icons.Default.Visibility,
                                        contentDescription = "Toggle password",
                                        tint = textSecondary
                                    )
                                }
                            },
                            modifier = Modifier.fillMaxWidth().testTag("radius_db_password_input"),
                            colors = OutlinedTextFieldDefaults.colors(
                                focusedBorderColor = accent,
                                unfocusedBorderColor = cardBorder,
                                focusedTextColor = textMain,
                                unfocusedTextColor = textMain
                            )
                        )
                    }
                }

                // 3. ISOLIR & COA DISCONNECT
                RadiusSectionCard(
                    title = "Isolir & Pemutusan Sesi (CoA RFC 5176)",
                    icon = Icons.Default.Security,
                    accent = accent,
                    cardBg = cardBg,
                    cardBorder = cardBorder,
                    textMain = textMain
                ) {
                    Text("Metode Isolir di RADIUS", color = textSecondary, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        RadiusChoiceChip(
                            label = "Auth-Type Reject",
                            selected = isolirMethod == "reject",
                            accent = accent,
                            textMain = textMain,
                            textSecondary = textSecondary,
                            modifier = Modifier.weight(1f).testTag("radius_isolir_reject")
                        ) { isolirMethod = "reject" }
                        RadiusChoiceChip(
                            label = "Pindah Group Isolir",
                            selected = isolirMethod == "group",
                            accent = accent,
                            textMain = textMain,
                            textSecondary = textSecondary,
                            modifier = Modifier.weight(1f).testTag("radius_isolir_group")
                        ) { isolirMethod = "group" }
                    }

                    if (isolirMethod == "group") {
                        OutlinedTextField(
                            value = isolirGroup,
                            onValueChange = { isolirGroup = it },
                            label = { Text("Nama Group / Profil Isolir (radusergroup)") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().testTag("radius_isolir_group_input"),
                            colors = OutlinedTextFieldDefaults.colors(
                                focusedBorderColor = accent,
                                unfocusedBorderColor = cardBorder,
                                focusedTextColor = textMain,
                                unfocusedTextColor = textMain
                            )
                        )
                    }

                    HorizontalDivider(color = cardBorder)
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Kirim CoA Disconnect-Request", color = textMain, fontWeight = FontWeight.Medium, fontSize = 13.sp)
                            Text(
                                "Putus sesi PPPoE aktif di NAS/MikroTik via UDP saat isolir atau kick.",
                                color = textSecondary,
                                fontSize = 11.sp
                            )
                        }
                        Switch(
                            checked = coaEnabled,
                            onCheckedChange = { coaEnabled = it },
                            modifier = Modifier.testTag("radius_coa_switch"),
                            colors = SwitchDefaults.colors(checkedThumbColor = Color.Black, checkedTrackColor = accent)
                        )
                    }

                    if (coaEnabled) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(
                                value = coaPort,
                                onValueChange = { coaPort = it.filter { ch -> ch.isDigit() } },
                                label = { Text("Port CoA") },
                                singleLine = true,
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                                modifier = Modifier.weight(1f).testTag("radius_coa_port_input"),
                                colors = OutlinedTextFieldDefaults.colors(
                                    focusedBorderColor = accent,
                                    unfocusedBorderColor = cardBorder,
                                    focusedTextColor = textMain,
                                    unfocusedTextColor = textMain
                                )
                            )
                            OutlinedTextField(
                                value = coaSecret,
                                onValueChange = { coaSecret = it },
                                label = { Text(if (hasCoaSecret) "CoA Secret (tersimpan)" else "CoA Shared Secret") },
                                singleLine = true,
                                visualTransformation = if (showCoaSecret) VisualTransformation.None else PasswordVisualTransformation(),
                                trailingIcon = {
                                    IconButton(onClick = { showCoaSecret = !showCoaSecret }) {
                                        Icon(
                                            if (showCoaSecret) Icons.Default.VisibilityOff else Icons.Default.Visibility,
                                            contentDescription = "Toggle CoA secret",
                                            tint = textSecondary
                                        )
                                    }
                                },
                                modifier = Modifier.weight(2f).testTag("radius_coa_secret_input"),
                                colors = OutlinedTextFieldDefaults.colors(
                                    focusedBorderColor = accent,
                                    unfocusedBorderColor = cardBorder,
                                    focusedTextColor = textMain,
                                    unfocusedTextColor = textMain
                                )
                            )
                        }
                    }
                }

                // HASIL TEST KONEKSI
                if (testResult != null) {
                    val ok = testResult!!.connected
                    val bannerColor = if (ok) successGreen else errorRed
                    Surface(
                        color = bannerColor.copy(alpha = 0.12f),
                        shape = RoundedCornerShape(12.dp),
                        border = BorderStroke(1.dp, bannerColor.copy(alpha = 0.45f)),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(
                            modifier = Modifier.padding(14.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Icon(
                                    if (ok) Icons.Default.CheckCircle else Icons.Default.Warning,
                                    contentDescription = null,
                                    tint = bannerColor
                                )
                                Text(
                                    if (ok) "Koneksi RADIUS Terhubung" else "Koneksi RADIUS Gagal",
                                    color = bannerColor,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 14.sp
                                )
                            }
                            Text(
                                testResult!!.message.ifBlank { testResult!!.error ?: "" },
                                color = textMain,
                                fontSize = 12.sp
                            )
                            if (ok) {
                                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                    Text("Secret: ${testResult!!.totalSecrets}", color = textSecondary, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                                    Text("Online: ${testResult!!.activeSessions}", color = successGreen, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                                    Text("Disable: ${testResult!!.disabledSecrets}", color = warningAmber, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                                }
                            }
                        }
                    }
                }

                // TOMBOL AKSI UTAMA
                Row(
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    OutlinedButton(
                        onClick = {
                            if (isTesting) return@OutlinedButton
                            scope.launch {
                                isTesting = true
                                testResult = null
                                try {
                                    val res = ApiClient.apiService.testRadiusConnection(buildRequest())
                                    testResult = res
                                    Toast.makeText(context, res.message, Toast.LENGTH_LONG).show()
                                } catch (e: Exception) {
                                    testResult = RadiusTestResponse(connected = false, message = "Error: ${e.message}")
                                    Toast.makeText(context, "Gagal test RADIUS: ${e.message}", Toast.LENGTH_LONG).show()
                                } finally {
                                    isTesting = false
                                }
                            }
                        },
                        enabled = !isTesting && !isSaving,
                        border = BorderStroke(1.dp, accent),
                        colors = ButtonDefaults.outlinedButtonColors(contentColor = accent),
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.weight(1f).height(48.dp).testTag("radius_test_button")
                    ) {
                        if (isTesting) {
                            CircularProgressIndicator(modifier = Modifier.size(18.dp), color = accent, strokeWidth = 2.dp)
                        } else {
                            Icon(Icons.Default.Bolt, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(modifier = Modifier.width(6.dp))
                            Text("Test Koneksi", fontWeight = FontWeight.Bold, fontSize = 13.sp)
                        }
                    }

                    Button(
                        onClick = {
                            if (isSaving) return@Button
                            scope.launch {
                                isSaving = true
                                try {
                                    val res = ApiClient.apiService.saveRadiusConfig(buildRequest())
                                    if (res.config != null) {
                                        hasDbPassword = res.config.hasDbPassword
                                        hasCoaSecret = res.config.hasCoaSecret
                                        dbPassword = ""
                                        coaSecret = ""
                                    }
                                    Toast.makeText(context, res.message.ifBlank { "Konfigurasi RADIUS disimpan" }, Toast.LENGTH_SHORT).show()
                                } catch (e: Exception) {
                                    Toast.makeText(context, "Gagal menyimpan: ${e.message}", Toast.LENGTH_LONG).show()
                                } finally {
                                    isSaving = false
                                }
                            }
                        },
                        enabled = !isSaving,
                        colors = ButtonDefaults.buttonColors(
                            containerColor = accent,
                            contentColor = if (isDark) Color.Black else Color.White
                        ),
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.weight(1f).height(48.dp).testTag("radius_save_button")
                    ) {
                        if (isSaving) {
                            CircularProgressIndicator(modifier = Modifier.size(18.dp), color = if (isDark) Color.Black else Color.White, strokeWidth = 2.dp)
                        } else {
                            Icon(Icons.Default.Save, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(modifier = Modifier.width(6.dp))
                            Text("Simpan", fontWeight = FontWeight.Bold, fontSize = 13.sp)
                        }
                    }
                }

                // TOMBOL KELOLA & SINKRONISASI SECRET PELANGGAN
                RadiusSectionCard(
                    title = "Manajemen Data Secret Pelanggan",
                    icon = Icons.Default.Key,
                    accent = accent,
                    cardBg = cardBg,
                    cardBorder = cardBorder,
                    textMain = textMain
                ) {
                    Button(
                        onClick = onNavigateToRadiusSecrets,
                        colors = ButtonDefaults.buttonColors(
                            containerColor = Color(0xFF0EA5E9),
                            contentColor = Color.White
                        ),
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.fillMaxWidth().height(48.dp).testTag("radius_manage_secrets_button")
                    ) {
                        Icon(Icons.Default.VpnKey, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(modifier = Modifier.width(8.dp))
                        Text("Kelola Secret PPPoE RADIUS", fontWeight = FontWeight.Bold, fontSize = 14.sp)
                    }

                    OutlinedButton(
                        onClick = { showSyncDialog = true },
                        enabled = !isSyncing,
                        border = BorderStroke(1.dp, successGreen),
                        colors = ButtonDefaults.outlinedButtonColors(contentColor = successGreen),
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.fillMaxWidth().height(48.dp).testTag("radius_sync_customers_button")
                    ) {
                        if (isSyncing) {
                            CircularProgressIndicator(modifier = Modifier.size(18.dp), color = successGreen, strokeWidth = 2.dp)
                        } else {
                            Icon(Icons.Default.Sync, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(modifier = Modifier.width(8.dp))
                            Text("Sinkronkan Secret Pelanggan ke RADIUS", fontWeight = FontWeight.Bold, fontSize = 13.sp)
                        }
                    }
                    Text(
                        "Menyalin semua username PPPoE pelanggan yang sudah ada di database ke tabel FreeRADIUS (radcheck & radusergroup).",
                        color = textSecondary,
                        fontSize = 11.sp
                    )
                }

                Spacer(modifier = Modifier.height(16.dp))
            }
        }
    }

    if (showSyncDialog) {
        AlertDialog(
            onDismissRequest = { if (!isSyncing) showSyncDialog = false },
            containerColor = cardBg,
            title = { Text("Sinkronkan ke RADIUS", color = textMain, fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(
                        "Setiap pelanggan yang memiliki PPPoE Secret akan disinkronkan ke tabel FreeRADIUS beserta profil paket dan status isolirnya.",
                        color = textSecondary,
                        fontSize = 12.sp
                    )
                    OutlinedTextField(
                        value = syncDefaultPassword,
                        onValueChange = { syncDefaultPassword = it },
                        label = { Text("Password Default Secret Baru") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("radius_sync_default_pass_input"),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = accent,
                            unfocusedBorderColor = cardBorder,
                            focusedTextColor = textMain,
                            unfocusedTextColor = textMain
                        )
                    )
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text("Timpa password yang sudah ada", color = textMain, fontSize = 12.sp, modifier = Modifier.weight(1f))
                        Switch(
                            checked = syncOverwrite,
                            onCheckedChange = { syncOverwrite = it },
                            colors = SwitchDefaults.colors(checkedThumbColor = Color.Black, checkedTrackColor = accent)
                        )
                    }
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        scope.launch {
                            isSyncing = true
                            try {
                                val res = ApiClient.apiService.syncCustomersToRadius(
                                    RadiusSyncRequest(
                                        defaultPassword = syncDefaultPassword.trim().ifEmpty { "123456" },
                                        overwriteExisting = syncOverwrite
                                    )
                                )
                                showSyncDialog = false
                                Toast.makeText(context, res.message, Toast.LENGTH_LONG).show()
                            } catch (e: Exception) {
                                Toast.makeText(context, "Gagal sinkronisasi: ${e.message}", Toast.LENGTH_LONG).show()
                            } finally {
                                isSyncing = false
                            }
                        }
                    },
                    enabled = !isSyncing,
                    colors = ButtonDefaults.buttonColors(containerColor = successGreen, contentColor = Color.Black),
                    modifier = Modifier.testTag("radius_sync_confirm_button")
                ) {
                    Text(if (isSyncing) "Memproses..." else "Sinkronkan Sekarang", fontWeight = FontWeight.Bold)
                }
            },
            dismissButton = {
                TextButton(onClick = { showSyncDialog = false }, enabled = !isSyncing) {
                    Text("Batal", color = textSecondary)
                }
            }
        )
    }
}

@Composable
private fun RadiusSectionCard(
    title: String,
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    accent: Color,
    cardBg: Color,
    cardBorder: Color,
    textMain: Color,
    content: @Composable ColumnScope.() -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(cardBg)
            .border(1.dp, cardBorder, RoundedCornerShape(14.dp))
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Icon(icon, contentDescription = null, tint = accent, modifier = Modifier.size(20.dp))
            Text(title, color = textMain, fontWeight = FontWeight.Bold, fontSize = 15.sp)
        }
        content()
    }
}

@Composable
private fun RadiusChoiceChip(
    label: String,
    selected: Boolean,
    accent: Color,
    textMain: Color,
    textSecondary: Color,
    modifier: Modifier = Modifier,
    onClick: () -> Unit
) {
    Box(
        modifier = modifier
            .heightIn(min = 48.dp)
            .clip(RoundedCornerShape(10.dp))
            .background(if (selected) accent.copy(alpha = 0.18f) else Color.Transparent)
            .border(1.dp, if (selected) accent else textSecondary.copy(alpha = 0.35f), RoundedCornerShape(10.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 10.dp, vertical = 10.dp),
        contentAlignment = Alignment.Center
    ) {
        Text(
            text = label,
            color = if (selected) accent else textMain,
            fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
            fontSize = 12.sp
        )
    }
}
