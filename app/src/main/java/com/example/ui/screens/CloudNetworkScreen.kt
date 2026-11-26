package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

private data class CloudNetworkGridOption(
    val title: String,
    val subtitle: String,
    val badge: String,
    val icon: ImageVector,
    val accent: Color,
    val testTag: String,
    val onClick: () -> Unit
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CloudNetworkScreen(
    onBack: () -> Unit,
    onNavigateToMap: () -> Unit,
    onNavigateToTopology: () -> Unit,
    onNavigateToWifiAnalyzer: () -> Unit,
    onNavigateToAttenuationCalculator: () -> Unit
) {
    val isDark = MaterialTheme.colorScheme.background.luminance() < 0.5f
    val bgMain = if (isDark) Color(0xFF0A0A0A) else Color(0xFFF1F5F9)
    val headerBg = if (isDark) Color(0xFF10141F) else Color(0xFFFFFFFF)
    val cardBg = if (isDark) Color(0xFF131926) else Color(0xFFFFFFFF)
    val cardBorder = if (isDark) Color(0xFF263147) else Color(0xFFCBD5E1)
    val textMain = if (isDark) Color(0xFFFFFFFF) else Color(0xFF0F172A)
    val textSecondary = if (isDark) Color(0xFF94A3B8) else Color(0xFF475569)
    val neonCyan = if (isDark) Color(0xFF00E5FF) else Color(0xFF0284C7)

    val gridOptions = listOf(
        CloudNetworkGridOption(
            title = "Map",
            subtitle = "Google Maps GPS, overlay KMZ, lokasi saya & live PPPoE",
            badge = "LIVE 15d",
            icon = Icons.Default.Map,
            accent = Color(0xFF10B981),
            testTag = "cloud_menu_map",
            onClick = onNavigateToMap
        ),
        CloudNetworkGridOption(
            title = "Topologi",
            subtitle = "Pohon distribusi ODC, Rasio, ODP & status ONT aktif",
            badge = "FTTH TREE",
            icon = Icons.Default.AccountTree,
            accent = Color(0xFF38BDF8),
            testTag = "cloud_menu_topologi",
            onClick = onNavigateToTopology
        ),
        CloudNetworkGridOption(
            title = "Analisa Wifi",
            subtitle = "Pindai kanal 2.4/5 GHz, RSSI & audit Wi-Fi ONT ACS",
            badge = "SPEKTRUM",
            icon = Icons.Default.WifiFind,
            accent = Color(0xFFA855F7),
            testTag = "cloud_menu_analisa_wifi",
            onClick = onNavigateToWifiAnalyzer
        ),
        CloudNetworkGridOption(
            title = "Kalkulator Redaman",
            subtitle = "Simulasi link budget OLT TX, rasio, PLC & panjang FO",
            badge = "OPTIK dBm",
            icon = Icons.Default.Calculate,
            accent = Color(0xFFF59E0B),
            testTag = "cloud_menu_kalkulator_redaman",
            onClick = onNavigateToAttenuationCalculator
        )
    )

    Scaffold(
        containerColor = bgMain,
        topBar = {
            TopAppBar(
                title = {
                    Column {
                        Text(
                            text = "Cloud Network",
                            color = textMain,
                            fontSize = 18.sp,
                            fontWeight = FontWeight.Bold
                        )
                        Text(
                            text = "Peta, Topologi, Wi-Fi & Redaman Optik",
                            color = textSecondary,
                            fontSize = 11.sp
                        )
                    }
                },
                navigationIcon = {
                    IconButton(
                        onClick = onBack,
                        modifier = Modifier.testTag("btn_back_cloud_network")
                    ) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                            contentDescription = "Kembali",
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
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 14.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            // Hero overview banner
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(22.dp))
                    .background(
                        Brush.linearGradient(
                            colors = if (isDark) {
                                listOf(Color(0xFF0F2942), Color(0xFF111827))
                            } else {
                                listOf(Color(0xFFDBEAFE), Color(0xFFE0F2FE))
                            }
                        )
                    )
                    .border(1.dp, neonCyan.copy(alpha = 0.35f), RoundedCornerShape(22.dp))
                    .padding(18.dp)
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(14.dp)
                ) {
                    Box(
                        modifier = Modifier
                            .size(52.dp)
                            .clip(RoundedCornerShape(16.dp))
                            .background(neonCyan.copy(alpha = 0.16f))
                            .border(1.dp, neonCyan.copy(alpha = 0.45f), RoundedCornerShape(16.dp)),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            imageVector = Icons.Default.CloudQueue,
                            contentDescription = "Cloud Network",
                            tint = neonCyan,
                            modifier = Modifier.size(28.dp)
                        )
                    }
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "Pusat Jaringan Cloud Network",
                            color = textMain,
                            fontSize = 15.sp,
                            fontWeight = FontWeight.Bold
                        )
                        Spacer(modifier = Modifier.height(4.dp))
                        Text(
                            text = "Pilih modul di bawah untuk memantau Google Maps realtime, menelusuri topologi FTTH, menganalisa sinyal Wi-Fi, atau menghitung link budget redaman FO.",
                            color = textSecondary,
                            fontSize = 12.sp,
                            lineHeight = 16.sp
                        )
                    }
                }
            }

            Text(
                text = "Menu Cloud Network",
                color = textMain,
                fontSize = 15.sp,
                fontWeight = FontWeight.Bold
            )

            // 2x2 Grid Menu
            gridOptions.chunked(2).forEach { rowItems ->
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    rowItems.forEach { item ->
                        CloudNetworkMenuCard(
                            item = item,
                            cardBg = cardBg,
                            cardBorder = cardBorder,
                            textMain = textMain,
                            textSecondary = textSecondary,
                            modifier = Modifier.weight(1f)
                        )
                    }
                    if (rowItems.size < 2) {
                        Spacer(modifier = Modifier.weight(1f))
                    }
                }
            }
        }
    }
}

@Composable
private fun CloudNetworkMenuCard(
    item: CloudNetworkGridOption,
    cardBg: Color,
    cardBorder: Color,
    textMain: Color,
    textSecondary: Color,
    modifier: Modifier = Modifier
) {
    Surface(
        color = cardBg,
        border = BorderStroke(1.dp, cardBorder),
        shape = RoundedCornerShape(20.dp),
        tonalElevation = 2.dp,
        modifier = modifier
            .heightIn(min = 168.dp)
            .clip(RoundedCornerShape(20.dp))
            .clickable(onClick = item.onClick)
            .testTag(item.testTag)
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(16.dp),
            verticalArrangement = Arrangement.SpaceBetween
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.Top
            ) {
                Box(
                    modifier = Modifier
                        .size(46.dp)
                        .clip(RoundedCornerShape(14.dp))
                        .background(item.accent.copy(alpha = 0.16f))
                        .border(1.dp, item.accent.copy(alpha = 0.4f), RoundedCornerShape(14.dp)),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        imageVector = item.icon,
                        contentDescription = item.title,
                        tint = item.accent,
                        modifier = Modifier.size(24.dp)
                    )
                }

                Surface(
                    color = item.accent.copy(alpha = 0.14f),
                    shape = CircleShape,
                    border = BorderStroke(1.dp, item.accent.copy(alpha = 0.3f))
                ) {
                    Text(
                        text = item.badge,
                        color = item.accent,
                        fontSize = 9.sp,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                    )
                }
            }

            Spacer(modifier = Modifier.height(14.dp))

            Column {
                Text(
                    text = item.title,
                    color = textMain,
                    fontSize = 15.sp,
                    fontWeight = FontWeight.Bold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                Spacer(modifier = Modifier.height(4.dp))
                Text(
                    text = item.subtitle,
                    color = textSecondary,
                    fontSize = 11.sp,
                    lineHeight = 15.sp,
                    maxLines = 3,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }
    }
}
