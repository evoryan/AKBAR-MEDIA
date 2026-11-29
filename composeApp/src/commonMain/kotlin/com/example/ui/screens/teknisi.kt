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
import androidx.compose.material.icons.filled.Build
import androidx.compose.material.icons.filled.Campaign
import androidx.compose.material.icons.filled.DeviceHub
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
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
import com.example.ui.data.remote.OdcOdpNodeDto
import com.example.ui.data.remote.TroubleTicketDto

/**
 * Multiplatform Teknisi Screen (`teknisi.kt`) displaying real-time Master Panel broadcasts,
 * ODC/ODP network nodes, and active customer trouble tickets.
 */
@Composable
fun TeknisiDashboardScreen(
    onBack: () -> Unit
) {
    val isDark = MaterialTheme.colorScheme.background.luminance() < 0.5f
    val bgColor = if (isDark) Color(0xFF0A0A0A) else Color(0xFFF4F7FA)
    val cardBg = if (isDark) Color(0xFF181822) else Color.White
    val cardBorder = if (isDark) Color(0xFF252836) else Color(0xFFE0E5EC)
    val textMain = if (isDark) Color.White else Color(0xFF1A1A1A)
    val textSub = if (isDark) Color(0xFF9E9E9E) else Color(0xFF666666)
    val neonCyan = if (isDark) Color(0xFF00E5FF) else Color(0xFF0066FF)
    val goldAmber = Color(0xFFFFD700)

    val globalAnnouncements by SettingsManager.globalAnnouncementsFlow.collectAsState()
    var nodes by remember { mutableStateOf<List<OdcOdpNodeDto>>(emptyList()) }
    var tickets by remember { mutableStateOf<List<TroubleTicketDto>>(emptyList()) }

    LaunchedEffect(Unit) {
        nodes = KmpApiClient.fetchOdcOdpNodes()
        tickets = KmpApiClient.fetchTroubleTickets()
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(bgColor)
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                IconButton(onClick = onBack) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Kembali", tint = textMain)
                }
                Column {
                    Text(
                        text = "Dashboard Teknisi & Infrastruktur ODC/ODP",
                        color = textMain,
                        fontWeight = FontWeight.ExtraBold,
                        fontSize = 18.sp
                    )
                    Text(
                        text = "Monitoring Jaringan, Peta ODP & Tiket Gangguan",
                        color = neonCyan,
                        fontSize = 11.sp
                    )
                }
            }
        }

        if (globalAnnouncements.isNotEmpty()) {
            item {
                Card(
                    shape = RoundedCornerShape(14.dp),
                    colors = CardDefaults.cardColors(containerColor = cardBg),
                    border = BorderStroke(1.dp, goldAmber.copy(alpha = 0.6f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            Icon(Icons.Default.Campaign, contentDescription = null, tint = goldAmber)
                            Text("Informasi Sistem & Master Panel", color = goldAmber, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                        }
                        globalAnnouncements.forEach { ann ->
                            Text("★ ${ann.title}: ${ann.message}", color = goldAmber, fontSize = 12.sp)
                        }
                    }
                }
            }
        }

        item {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Icon(Icons.Default.Build, contentDescription = null, tint = Color(0xFFFFB300))
                Text(
                    text = "Tiket Gangguan Pelanggan (${tickets.size})",
                    color = textMain,
                    fontWeight = FontWeight.Bold,
                    fontSize = 15.sp
                )
            }
        }

        items(tickets) { ticket ->
            Card(
                shape = RoundedCornerShape(12.dp),
                colors = CardDefaults.cardColors(containerColor = cardBg),
                border = BorderStroke(1.dp, cardBorder),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(14.dp)) {
                    Text(text = ticket.customerName, color = textMain, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                    Text(text = ticket.description, color = neonCyan, fontSize = 12.sp)
                    Spacer(modifier = Modifier.height(4.dp))
                    Text(
                        text = "Alamat: ${ticket.address} • Status: ${ticket.status} • Teknisi: ${ticket.technician.ifBlank { "-" }}",
                        color = textSub,
                        fontSize = 11.sp
                    )
                }
            }
        }

        item {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Icon(Icons.Default.DeviceHub, contentDescription = null, tint = neonCyan)
                Text(
                    text = "Daftar Node Jaringan ODC / ODP (${nodes.size})",
                    color = textMain,
                    fontWeight = FontWeight.Bold,
                    fontSize = 15.sp
                )
            }
        }

        items(nodes) { node ->
            Card(
                shape = RoundedCornerShape(12.dp),
                colors = CardDefaults.cardColors(containerColor = cardBg),
                border = BorderStroke(1.dp, cardBorder),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(14.dp)) {
                    Text(
                        text = "[${node.type}] ${node.name}",
                        color = textMain,
                        fontWeight = FontWeight.Bold,
                        fontSize = 14.sp
                    )
                    Text(
                        text = "Port Terpakai: ${node.used}/${node.capacity} • Koordinat: ${node.latitude}, ${node.longitude}",
                        color = neonCyan,
                        fontSize = 12.sp
                    )
                    if (node.address.isNotBlank()) {
                        Text(text = node.address, color = textSub, fontSize = 11.sp)
                    }
                }
            }
        }
    }
}
