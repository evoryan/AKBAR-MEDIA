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
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Send
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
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
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.ui.data.SettingsManager
import com.example.ui.data.remote.KmpApiClient
import com.example.ui.data.remote.TenantDto
import kotlinx.coroutines.launch

@Composable
fun ManageTenantScreen(
    onBack: () -> Unit
) {
    val isDark = MaterialTheme.colorScheme.background.luminance() < 0.5f
    val bgColor = if (isDark) Color(0xFF0A0A0A) else Color(0xFFF4F7FA)
    val cardBg = if (isDark) Color(0xFF181822) else Color.White
    val cardBorder = if (isDark) Color(0xFF252836) else Color(0xFFE0E5EC)
    val textMain = if (isDark) Color.White else Color(0xFF1A1A1A)
    val textSub = if (isDark) Color(0xFF9E9E9E) else Color(0xFF666666)
    val goldAmber = Color(0xFFFFD700)

    val globalAnnouncements by SettingsManager.globalAnnouncementsFlow.collectAsState()
    var tenants by remember { mutableStateOf<List<TenantDto>>(emptyList()) }
    var broadcastTitle by remember { mutableStateOf("") }
    var broadcastMessage by remember { mutableStateOf("") }
    var statusBanner by remember { mutableStateOf<String?>(null) }
    var isSending by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()

    LaunchedEffect(Unit) {
        tenants = KmpApiClient.fetchTenants()
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(bgColor)
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        item {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                IconButton(onClick = onBack) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Kembali", tint = textMain)
                }
                Column {
                    Text(
                        text = "Master Panel & Kelola Tenant",
                        color = textMain,
                        fontWeight = FontWeight.ExtraBold,
                        fontSize = 18.sp
                    )
                    Text(
                        text = "Sinkronisasi Pemberitahuan Global ke Seluruh User & Database Tenant",
                        color = goldAmber,
                        fontSize = 11.sp
                    )
                }
            }
        }

        if (!statusBanner.isNullOrBlank()) {
            item {
                Surface(
                    color = goldAmber.copy(alpha = 0.15f),
                    shape = RoundedCornerShape(10.dp),
                    border = BorderStroke(1.dp, goldAmber.copy(alpha = 0.5f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = statusBanner ?: "",
                        color = goldAmber,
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
                border = BorderStroke(1.dp, goldAmber.copy(alpha = 0.5f)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Icon(Icons.Default.Campaign, contentDescription = null, tint = goldAmber)
                        Text(
                            text = "Kirim Pemberitahuan Global (Seluruh User & DB)",
                            color = textMain,
                            fontWeight = FontWeight.Bold,
                            fontSize = 14.sp
                        )
                    }
                    Text(
                        text = "Pemberitahuan yang dibuat di sini akan disinkronkan secara global ke SEMUA database tenant dan langsung memicu real-time notification pada Card Informasi Sistem & Tenant.",
                        color = textSub,
                        fontSize = 11.sp
                    )
                    OutlinedTextField(
                        value = broadcastTitle,
                        onValueChange = { broadcastTitle = it },
                        label = { Text("Judul Pemberitahuan") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = broadcastMessage,
                        onValueChange = { broadcastMessage = it },
                        label = { Text("Isi Pesan Broadcast Global") },
                        minLines = 3,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Button(
                        onClick = {
                            if (broadcastMessage.isBlank()) return@Button
                            isSending = true
                            SettingsManager.publishGlobalAnnouncementToAllDatabases(
                                title = broadcastTitle.ifBlank { "Pengumuman Master Panel" },
                                message = broadcastMessage
                            ) { _, msg ->
                                isSending = false
                                broadcastTitle = ""
                                broadcastMessage = ""
                                statusBanner = msg
                            }
                        },
                        enabled = !isSending && broadcastMessage.isNotBlank(),
                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFD97706)),
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Icon(Icons.Default.Send, contentDescription = null, tint = Color.White)
                        Spacer(modifier = Modifier.padding(4.dp))
                        Text(
                            text = if (isSending) "Menyinkronkan ke Seluruh DB..." else "Broadcast ke Seluruh Database Tenant",
                            color = Color.White,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }
            }
        }

        if (globalAnnouncements.isNotEmpty()) {
            item {
                Text(
                    text = "Daftar Pemberitahuan Global Aktif (${globalAnnouncements.size})",
                    color = textMain,
                    fontWeight = FontWeight.Bold,
                    fontSize = 14.sp
                )
            }
            items(globalAnnouncements) { ann ->
                Card(
                    shape = RoundedCornerShape(12.dp),
                    colors = CardDefaults.cardColors(containerColor = cardBg),
                    border = BorderStroke(1.dp, cardBorder),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.padding(12.dp).fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(text = ann.title, color = goldAmber, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                            Text(text = ann.message, color = textMain, fontSize = 12.sp)
                        }
                        IconButton(
                            onClick = {
                                val remaining = globalAnnouncements.filterNot { it.id == ann.id }
                                SettingsManager.globalAnnouncements = remaining
                                scope.launch {
                                    KmpApiClient.broadcastGlobalAnnouncementsToAllTenants(
                                        kotlinx.serialization.json.Json.encodeToString(
                                            kotlinx.serialization.builtins.ListSerializer(com.example.ui.data.remote.GlobalAnnouncement.serializer()),
                                            remaining
                                        )
                                    )
                                }
                            }
                        ) {
                            Icon(Icons.Default.Delete, contentDescription = "Hapus", tint = Color(0xFFFF5252))
                        }
                    }
                }
            }
        }

        item {
            Text(
                text = "Daftar Database Tenant Terdaftar (${tenants.size})",
                color = textMain,
                fontWeight = FontWeight.Bold,
                fontSize = 14.sp
            )
        }

        items(tenants) { tenant ->
            Card(
                shape = RoundedCornerShape(12.dp),
                colors = CardDefaults.cardColors(containerColor = cardBg),
                border = BorderStroke(1.dp, cardBorder),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(14.dp)) {
                    Text(
                        text = "${tenant.companyName.ifBlank { tenant.username }} (${tenant.dbName})",
                        color = textMain,
                        fontWeight = FontWeight.Bold,
                        fontSize = 14.sp
                    )
                    Spacer(modifier = Modifier.height(2.dp))
                    Text(
                        text = "User: ${tenant.username} • Status: ${tenant.status} • Maks: ${tenant.maxCustomers} Pelanggan",
                        color = textSub,
                        fontSize = 11.sp
                    )
                }
            }
        }
    }
}
