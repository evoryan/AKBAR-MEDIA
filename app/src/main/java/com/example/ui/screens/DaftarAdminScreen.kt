package com.example.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.Map
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.*
import androidx.compose.runtime.*
import kotlinx.coroutines.launch
import com.example.ui.data.remote.ApiClient
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.ui.data.AdminUser
import com.example.ui.data.UserRole
import com.example.ui.data.UserSession

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DaftarAdminScreen(onBack: () -> Unit) {
    val isDark = androidx.compose.material3.MaterialTheme.colorScheme.background.luminance() < 0.5f
    val bgMain = if (isDark) Color(0xFF0A0A0A) else Color(0xFFF1F5F9)
    val textMain = if (isDark) Color(0xFFFFFFFF) else Color(0xFF0F172A)
    val primaryBg = if (isDark) Color(0xFF00FFFF) else Color(0xFF0265DC)
    val accentPurple = if (isDark) Color(0xFFAF52DE) else Color(0xFF7C3AED)
    val textSecondary = if (isDark) Color(0xFFAAAAAA) else Color(0xFF475569)
    val cardBg = if (isDark) Color(0xFF11111A) else Color(0xFFFFFFFF)
    val cardBorder = if (isDark) Color(0xFF333333) else Color(0xFFCBD5E1)

    val adminList = remember { mutableStateListOf<AdminUser>() }
    var globalAreas by remember { mutableStateOf<List<com.example.ui.screens.Area>>(emptyList()) }
    var globalAddresses by remember { mutableStateOf<List<String>>(emptyList()) }

    LaunchedEffect(Unit) {
        try {
            val res = ApiClient.apiService.getAdmins()
            adminList.clear()
            adminList.addAll(res)
            globalAreas = try { ApiClient.apiService.getAreas() } catch (_: Exception) { emptyList() }
            globalAddresses = try { ApiClient.apiService.getCustomerAddresses() } catch (_: Exception) { emptyList() }
        } catch (e: Exception) {
            // handle error
        }
    }

    val currentUser by UserSession.currentUser.collectAsState()
    val coroutineScope = rememberCoroutineScope()
    var showDialog by remember { mutableStateOf(false) }
    var editItem by remember { mutableStateOf<AdminUser?>(null) }

    Scaffold(
        containerColor = bgMain,
        topBar = {
            TopAppBar(
                title = { Text("Daftar Admin", color = textMain, fontWeight = FontWeight.SemiBold, fontSize = 18.sp) },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = textMain)
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = Color.Transparent)
            )
        },
        floatingActionButton = {
            if (currentUser?.role == UserRole.SUPER_ADMIN || currentUser?.role == UserRole.ADMIN) {
                FloatingActionButton(
                    onClick = {
                        editItem = null
                        showDialog = true
                    },
                    containerColor = primaryBg,
                    contentColor = Color.Black,
                    modifier = Modifier.testTag("add_admin_fab")
                ) {
                    Icon(Icons.Default.Add, contentDescription = "Tambah Akun")
                }
            }
        }
    ) { innerPadding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
                .padding(horizontal = 16.dp)
        ) {
            val filteredAdmins = adminList.filter { item ->
                val curr = currentUser ?: return@filter false
                if (curr.role == UserRole.SUPER_ADMIN) {
                    item.id == curr.id || item.role != UserRole.SUPER_ADMIN
                } else if (curr.role == UserRole.ADMIN) {
                    item.id == curr.id || UserSession.canManageAdmin(item)
                } else {
                    false
                }
            }

            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                verticalArrangement = Arrangement.spacedBy(12.dp),
                contentPadding = PaddingValues(top = 16.dp, bottom = 80.dp)
            ) {
                items(filteredAdmins) { item ->
                    val isAddressCollector = item.role == UserRole.COLLECTOR &&
                        item.access_type.equals("address", ignoreCase = true)
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .background(cardBg)
                            .border(1.dp, cardBorder, RoundedCornerShape(12.dp))
                            .padding(16.dp)
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                                Icon(
                                    Icons.Default.Person,
                                    contentDescription = "Admin",
                                    tint = if (item.role == UserRole.COLLECTOR) accentPurple else primaryBg,
                                    modifier = Modifier.size(32.dp)
                                )
                                Spacer(modifier = Modifier.width(16.dp))
                                Column {
                                    Text(item.name, color = textMain, fontWeight = FontWeight.Medium, fontSize = 16.sp)
                                    Spacer(modifier = Modifier.height(4.dp))
                                    Text("Username: ${item.username}", color = textSecondary, fontSize = 14.sp)
                                    Spacer(modifier = Modifier.height(4.dp))
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                                    ) {
                                        Text(
                                            "Role: ${item.role.name}",
                                            color = if (item.role == UserRole.COLLECTOR) accentPurple else primaryBg,
                                            fontWeight = FontWeight.SemiBold,
                                            fontSize = 13.sp
                                        )
                                        if (isAddressCollector) {
                                            Box(
                                                modifier = Modifier
                                                    .clip(RoundedCornerShape(6.dp))
                                                    .background(accentPurple.copy(alpha = 0.16f))
                                                    .border(1.dp, accentPurple.copy(alpha = 0.4f), RoundedCornerShape(6.dp))
                                                    .padding(horizontal = 6.dp, vertical = 2.dp)
                                            ) {
                                                Text(
                                                    "Via Alamat",
                                                    color = accentPurple,
                                                    fontSize = 10.sp,
                                                    fontWeight = FontWeight.Bold
                                                )
                                            }
                                        }
                                    }
                                    Spacer(modifier = Modifier.height(4.dp))
                                    if (isAddressCollector) {
                                        val addrList = UserSession.parseAllowedAddresses(item.allowed_addresses)
                                        val addrText = if (addrList.isEmpty()) "Semua Alamat" else addrList.joinToString(", ")
                                        Row(verticalAlignment = Alignment.CenterVertically) {
                                            Icon(
                                                Icons.Default.LocationOn,
                                                contentDescription = null,
                                                tint = accentPurple,
                                                modifier = Modifier.size(14.dp)
                                            )
                                            Spacer(modifier = Modifier.width(4.dp))
                                            Text(
                                                "Alamat: $addrText",
                                                color = textSecondary,
                                                fontSize = 12.sp,
                                                maxLines = 2,
                                                overflow = TextOverflow.Ellipsis
                                            )
                                        }
                                    } else if (item.area_id != null && item.area_id != "semua") {
                                        val areaNames = item.area_id?.split(",")?.map { id ->
                                            globalAreas.find { it.id == id }?.name ?: id
                                        }?.joinToString(", ") ?: item.area_id
                                        Text("Area: $areaNames", color = textSecondary, fontSize = 12.sp)
                                    } else {
                                        Text("Area: Semua", color = textSecondary, fontSize = 12.sp)
                                    }
                                }
                            }
                            val canEdit = currentUser?.role == UserRole.SUPER_ADMIN ||
                                (currentUser?.role == UserRole.ADMIN && (item.id == currentUser?.id || UserSession.canManageAdmin(item)))
                            if (canEdit && item.id != "1") {
                                Row {
                                    IconButton(
                                        onClick = {
                                            editItem = item
                                            showDialog = true
                                        },
                                        modifier = Modifier.testTag("edit_admin_${item.id}")
                                    ) {
                                        Icon(Icons.Default.Edit, contentDescription = "Edit", tint = primaryBg)
                                    }
                                    IconButton(
                                        onClick = {
                                            coroutineScope.launch {
                                                try {
                                                    ApiClient.apiService.deleteAdmin(item.id)
                                                    adminList.remove(item)
                                                } catch (e: Exception) {
                                                }
                                            }
                                        },
                                        modifier = Modifier.testTag("delete_admin_${item.id}")
                                    ) {
                                        Icon(Icons.Default.Delete, contentDescription = "Hapus", tint = Color(0xFFFF003C))
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if (showDialog) {
        var name by remember(editItem) { mutableStateOf(editItem?.name ?: "") }
        var username by remember(editItem) { mutableStateOf(editItem?.username ?: "") }
        var password by remember(editItem) { mutableStateOf("") }
        var selectedRole by remember(editItem) { mutableStateOf(editItem?.role ?: UserRole.ADMIN) }
        var roleExpanded by remember { mutableStateOf(false) }

        var areas by remember { mutableStateOf(globalAreas) }
        var selectedArea by remember(editItem) { mutableStateOf(editItem?.area_id ?: "semua") }
        var selectedPackageType by remember(editItem) {
            mutableStateOf(UserSession.normalizePackageType(editItem?.package_type))
        }

        var selectedAccessType by remember(editItem) {
            mutableStateOf(
                if (editItem?.role == UserRole.COLLECTOR && editItem?.access_type.equals("address", ignoreCase = true)) {
                    "address"
                } else {
                    "area"
                }
            )
        }
        var availableAddresses by remember { mutableStateOf(globalAddresses) }
        var selectedAddresses by remember(editItem) {
            mutableStateOf(UserSession.parseAllowedAddresses(editItem?.allowed_addresses))
        }
        var isAllAddresses by remember(editItem) {
            mutableStateOf(
                UserSession.parseAllowedAddresses(editItem?.allowed_addresses).isEmpty()
            )
        }
        var addressSearch by remember { mutableStateOf("") }
        var customAddressInput by remember { mutableStateOf("") }

        LaunchedEffect(Unit) {
            try {
                if (areas.isEmpty()) areas = ApiClient.apiService.getAreas()
                val fetchedAddresses = ApiClient.apiService.getCustomerAddresses()
                availableAddresses = (fetchedAddresses + selectedAddresses)
                    .map { it.trim() }
                    .filter { it.isNotBlank() }
                    .distinctBy { it.lowercase() }
                    .sortedBy { it.lowercase() }
                globalAddresses = fetchedAddresses
            } catch (_: Exception) {}
        }

        val allDisplayAddresses = remember(availableAddresses, selectedAddresses, addressSearch) {
            val combined = (availableAddresses + selectedAddresses)
                .map { it.trim() }
                .filter { it.isNotBlank() }
                .distinctBy { it.lowercase() }
                .sortedBy { it.lowercase() }
            if (addressSearch.isBlank()) combined
            else combined.filter { it.contains(addressSearch.trim(), ignoreCase = true) }
        }

        AlertDialog(
            onDismissRequest = { showDialog = false },
            containerColor = cardBg,
            titleContentColor = textMain,
            textContentColor = textSecondary,
            title = { Text(if (editItem == null) "Tambah Akun" else "Edit Akun", fontWeight = FontWeight.Bold) },
            text = {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(max = 520.dp)
                        .verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    OutlinedTextField(
                        value = name,
                        onValueChange = { name = it },
                        label = { Text("Nama") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("admin_name_input"),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = primaryBg,
                            unfocusedBorderColor = cardBorder,
                            focusedTextColor = textMain,
                            unfocusedTextColor = textMain
                        )
                    )
                    OutlinedTextField(
                        value = username,
                        onValueChange = { username = it },
                        label = { Text("Username") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("admin_username_input"),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = primaryBg,
                            unfocusedBorderColor = cardBorder,
                            focusedTextColor = textMain,
                            unfocusedTextColor = textMain
                        )
                    )

                    OutlinedTextField(
                        value = password,
                        onValueChange = { password = it },
                        label = { Text(if (editItem == null) "Password" else "Password (kosongkan jika tetap)") },
                        singleLine = true,
                        visualTransformation = androidx.compose.ui.text.input.PasswordVisualTransformation(),
                        modifier = Modifier.fillMaxWidth().testTag("admin_password_input"),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = primaryBg,
                            unfocusedBorderColor = cardBorder,
                            focusedTextColor = textMain,
                            unfocusedTextColor = textMain
                        )
                    )

                    Box {
                        OutlinedButton(
                            onClick = { roleExpanded = true },
                            modifier = Modifier.fillMaxWidth().testTag("admin_role_selector"),
                            colors = ButtonDefaults.outlinedButtonColors(contentColor = textMain),
                            border = androidx.compose.foundation.BorderStroke(1.dp, cardBorder)
                        ) {
                            Text("Role: ${selectedRole.name}")
                        }
                        DropdownMenu(
                            expanded = roleExpanded,
                            onDismissRequest = { roleExpanded = false },
                            modifier = Modifier.background(cardBg).border(1.dp, cardBorder)
                        ) {
                            UserRole.entries.forEach { role ->
                                if (role != UserRole.SUPER_ADMIN) {
                                    DropdownMenuItem(
                                        text = { Text(role.name, color = textMain) },
                                        onClick = {
                                            selectedRole = role
                                            if (role != UserRole.COLLECTOR) {
                                                selectedAccessType = "area"
                                            }
                                            roleExpanded = false
                                        }
                                    )
                                }
                            }
                        }
                    }

                    // Filter Privilege Hak Akses Berdasarkan Tipe Paket (Dedicated / Reguler / Semua) untuk Admin, Teknisi, dan Kolektor
                    Text(
                        "Hak Akses Tipe Paket Pelanggan",
                        color = textMain,
                        fontWeight = FontWeight.Bold,
                        fontSize = 13.sp
                    )
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        val packageOptions = listOf(
                            Triple("semua", "Semua Paket", primaryBg),
                            Triple("reguler", "Reguler", Color(0xFF00E676)),
                            Triple("dedicated", "Dedicated", Color(0xFFFF9800))
                        )
                        packageOptions.forEach { (key, label, activeColor) ->
                            val isSelected = selectedPackageType == key
                            Box(
                                modifier = Modifier
                                    .weight(1f)
                                    .minimumInteractiveComponentSize()
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(if (isSelected) activeColor.copy(alpha = 0.18f) else Color.Transparent)
                                    .border(
                                        1.5.dp,
                                        if (isSelected) activeColor else cardBorder,
                                        RoundedCornerShape(10.dp)
                                    )
                                    .clickable { selectedPackageType = key }
                                    .padding(horizontal = 6.dp, vertical = 10.dp)
                                    .testTag("admin_package_type_$key"),
                                contentAlignment = Alignment.Center
                            ) {
                                Text(
                                    text = label,
                                    color = if (isSelected) activeColor else textSecondary,
                                    fontWeight = if (isSelected) FontWeight.Bold else FontWeight.Medium,
                                    fontSize = 12.sp,
                                    maxLines = 1
                                )
                            }
                        }
                    }

                    // Collector Access Type Selector (Berdasarkan Area vs Berdasarkan Alamat)
                    if (selectedRole == UserRole.COLLECTOR) {
                        Text(
                            "Hak Akses Collector Berdasarkan",
                            color = textMain,
                            fontWeight = FontWeight.Bold,
                            fontSize = 13.sp
                        )
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            val isAreaSelected = selectedAccessType != "address"
                            val isAddrSelected = selectedAccessType == "address"
                            Box(
                                modifier = Modifier
                                    .weight(1f)
                                    .minimumInteractiveComponentSize()
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(if (isAreaSelected) primaryBg.copy(alpha = 0.18f) else Color.Transparent)
                                    .border(
                                        1.5.dp,
                                        if (isAreaSelected) primaryBg else cardBorder,
                                        RoundedCornerShape(10.dp)
                                    )
                                    .clickable { selectedAccessType = "area" }
                                    .padding(horizontal = 10.dp, vertical = 10.dp)
                                    .testTag("collector_access_area"),
                                contentAlignment = Alignment.Center
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    Icon(
                                        Icons.Default.Map,
                                        contentDescription = null,
                                        tint = if (isAreaSelected) primaryBg else textSecondary,
                                        modifier = Modifier.size(16.dp)
                                    )
                                    Text(
                                        "Area",
                                        color = if (isAreaSelected) primaryBg else textSecondary,
                                        fontWeight = if (isAreaSelected) FontWeight.Bold else FontWeight.Medium,
                                        fontSize = 13.sp
                                    )
                                }
                            }
                            Box(
                                modifier = Modifier
                                    .weight(1f)
                                    .minimumInteractiveComponentSize()
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(if (isAddrSelected) accentPurple.copy(alpha = 0.18f) else Color.Transparent)
                                    .border(
                                        1.5.dp,
                                        if (isAddrSelected) accentPurple else cardBorder,
                                        RoundedCornerShape(10.dp)
                                    )
                                    .clickable { selectedAccessType = "address" }
                                    .padding(horizontal = 10.dp, vertical = 10.dp)
                                    .testTag("collector_access_address"),
                                contentAlignment = Alignment.Center
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    Icon(
                                        Icons.Default.LocationOn,
                                        contentDescription = null,
                                        tint = if (isAddrSelected) accentPurple else textSecondary,
                                        modifier = Modifier.size(16.dp)
                                    )
                                    Text(
                                        "Alamat",
                                        color = if (isAddrSelected) accentPurple else textSecondary,
                                        fontWeight = if (isAddrSelected) FontWeight.Bold else FontWeight.Medium,
                                        fontSize = 13.sp
                                    )
                                }
                            }
                        }
                    }

                    if (selectedRole == UserRole.COLLECTOR && selectedAccessType == "address") {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text("Pilih Akses Alamat", color = textMain, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                            Text(
                                text = if (isAllAddresses || selectedAddresses.isEmpty()) "Semua Alamat" else "${selectedAddresses.size} dipilih",
                                color = accentPurple,
                                fontWeight = FontWeight.SemiBold,
                                fontSize = 12.sp
                            )
                        }

                        // Search filter
                        OutlinedTextField(
                            value = addressSearch,
                            onValueChange = { addressSearch = it },
                            placeholder = { Text("Cari alamat pelanggan...", fontSize = 12.sp) },
                            leadingIcon = {
                                Icon(Icons.Default.Search, contentDescription = "Cari Alamat", tint = textSecondary, modifier = Modifier.size(18.dp))
                            },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().testTag("collector_address_search"),
                            colors = OutlinedTextFieldDefaults.colors(
                                focusedBorderColor = accentPurple,
                                unfocusedBorderColor = cardBorder,
                                focusedTextColor = textMain,
                                unfocusedTextColor = textMain
                            )
                        )

                        // Add custom address/keyword input
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            OutlinedTextField(
                                value = customAddressInput,
                                onValueChange = { customAddressInput = it },
                                placeholder = { Text("Tambah alamat / dusun / RT...", fontSize = 12.sp) },
                                singleLine = true,
                                modifier = Modifier.weight(1f).testTag("collector_custom_address_input"),
                                colors = OutlinedTextFieldDefaults.colors(
                                    focusedBorderColor = accentPurple,
                                    unfocusedBorderColor = cardBorder,
                                    focusedTextColor = textMain,
                                    unfocusedTextColor = textMain
                                )
                            )
                            FilledIconButton(
                                onClick = {
                                    val trimmed = customAddressInput.trim()
                                    if (trimmed.isNotBlank()) {
                                        if (availableAddresses.none { it.equals(trimmed, ignoreCase = true) }) {
                                            availableAddresses = (availableAddresses + trimmed).sortedBy { it.lowercase() }
                                        }
                                        if (selectedAddresses.none { it.equals(trimmed, ignoreCase = true) }) {
                                            selectedAddresses = selectedAddresses + trimmed
                                        }
                                        isAllAddresses = false
                                        customAddressInput = ""
                                    }
                                },
                                colors = IconButtonDefaults.filledIconButtonColors(
                                    containerColor = accentPurple,
                                    contentColor = Color.White
                                ),
                                modifier = Modifier.size(48.dp).testTag("collector_add_custom_address_button")
                            ) {
                                Icon(Icons.Default.Add, contentDescription = "Tambah Alamat")
                            }
                        }

                        // Multi-select address checklist
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .heightIn(min = 90.dp, max = 180.dp)
                                .border(1.dp, accentPurple.copy(alpha = 0.5f), RoundedCornerShape(8.dp))
                                .padding(horizontal = 8.dp, vertical = 4.dp)
                        ) {
                            val addrScroll = rememberScrollState()
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .verticalScroll(addrScroll)
                            ) {
                                // "Semua Alamat" Option
                                if (currentUser?.role == UserRole.SUPER_ADMIN) {
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clickable {
                                                isAllAddresses = true
                                                selectedAddresses = emptyList()
                                            }
                                            .padding(vertical = 4.dp),
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Checkbox(
                                            checked = isAllAddresses || selectedAddresses.isEmpty(),
                                            onCheckedChange = { checked ->
                                                if (checked) {
                                                    isAllAddresses = true
                                                    selectedAddresses = emptyList()
                                                }
                                            },
                                            colors = CheckboxDefaults.colors(
                                                checkedColor = accentPurple,
                                                uncheckedColor = textSecondary
                                            )
                                        )
                                        Spacer(modifier = Modifier.width(8.dp))
                                        Text("Semua Alamat", color = textMain, fontSize = 13.sp, fontWeight = FontWeight.Medium)
                                    }
                                }

                                if (allDisplayAddresses.isEmpty()) {
                                    Text(
                                        text = "Belum ada alamat pelanggan terdeteksi. Anda dapat mengetik alamat/dusun/RT di kolom atas lalu tekan tombol +.",
                                        color = textSecondary,
                                        fontSize = 12.sp,
                                        modifier = Modifier.padding(8.dp)
                                    )
                                } else {
                                    allDisplayAddresses.forEach { addr ->
                                        val isChecked = !isAllAddresses && selectedAddresses.any { it.equals(addr, ignoreCase = true) }
                                        val toggleAddr: () -> Unit = {
                                            if (isAllAddresses) {
                                                isAllAddresses = false
                                                selectedAddresses = listOf(addr)
                                            } else {
                                                val updated = selectedAddresses.toMutableList()
                                                val existingIdx = updated.indexOfFirst { it.equals(addr, ignoreCase = true) }
                                                if (existingIdx >= 0) {
                                                    updated.removeAt(existingIdx)
                                                } else {
                                                    updated.add(addr)
                                                }
                                                selectedAddresses = updated
                                                if (updated.isEmpty()) {
                                                    isAllAddresses = true
                                                }
                                            }
                                        }
                                        Row(
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .clickable { toggleAddr() }
                                                .padding(vertical = 2.dp),
                                            verticalAlignment = Alignment.CenterVertically
                                        ) {
                                            Checkbox(
                                                checked = isChecked,
                                                onCheckedChange = { toggleAddr() },
                                                colors = CheckboxDefaults.colors(
                                                    checkedColor = accentPurple,
                                                    uncheckedColor = textSecondary
                                                )
                                            )
                                            Spacer(modifier = Modifier.width(8.dp))
                                            Text(
                                                addr,
                                                color = textMain,
                                                fontSize = 13.sp,
                                                maxLines = 2,
                                                overflow = TextOverflow.Ellipsis
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    } else {
                        Text("Akses Area", color = textMain, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .heightIn(max = 150.dp)
                                .border(1.dp, cardBorder, RoundedCornerShape(8.dp))
                                .padding(horizontal = 8.dp, vertical = 4.dp)
                        ) {
                            val scrollState = rememberScrollState()
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .verticalScroll(scrollState)
                            ) {
                                // "Semua Area" Option (Super Admin only)
                                if (currentUser?.role == UserRole.SUPER_ADMIN) {
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clickable {
                                                selectedArea = "semua"
                                            }
                                            .padding(vertical = 4.dp),
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Checkbox(
                                            checked = selectedArea == "semua",
                                            onCheckedChange = { checked ->
                                                if (checked) {
                                                    selectedArea = "semua"
                                                }
                                            },
                                            colors = CheckboxDefaults.colors(
                                                checkedColor = primaryBg,
                                                uncheckedColor = textSecondary
                                            )
                                        )
                                        Spacer(modifier = Modifier.width(8.dp))
                                        Text("Semua Area", color = textMain, fontSize = 13.sp)
                                    }
                                }

                                // Specific Area Options
                                val filteredAreas = areas.filter { UserSession.isAreaIdAllowed(it.id) }
                                filteredAreas.forEach { area ->
                                    val isChecked = remember(selectedArea) {
                                        if (selectedArea == "semua") {
                                            false
                                        } else {
                                            selectedArea.split(",").contains(area.id)
                                        }
                                    }
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clickable {
                                                if (selectedArea == "semua") {
                                                    selectedArea = area.id
                                                } else {
                                                    val currentList = selectedArea.split(",").filter { it.isNotBlank() }.toMutableList()
                                                    if (currentList.contains(area.id)) {
                                                        currentList.remove(area.id)
                                                    } else {
                                                        currentList.add(area.id)
                                                    }
                                                    selectedArea = if (currentList.isEmpty()) "semua" else currentList.joinToString(",")
                                                }
                                            }
                                            .padding(vertical = 4.dp),
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Checkbox(
                                            checked = isChecked,
                                            onCheckedChange = { checked ->
                                                if (selectedArea == "semua") {
                                                    selectedArea = area.id
                                                } else {
                                                    val currentList = selectedArea.split(",").filter { it.isNotBlank() }.toMutableList()
                                                    if (checked) {
                                                        if (!currentList.contains(area.id)) currentList.add(area.id)
                                                    } else {
                                                        currentList.remove(area.id)
                                                    }
                                                    selectedArea = if (currentList.isEmpty()) "semua" else currentList.joinToString(",")
                                                }
                                            },
                                            colors = CheckboxDefaults.colors(
                                                checkedColor = primaryBg,
                                                uncheckedColor = textSecondary
                                            )
                                        )
                                        Spacer(modifier = Modifier.width(8.dp))
                                        Text(area.name, color = textMain, fontSize = 13.sp)
                                    }
                                }
                            }
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        val effectiveAccessType = if (selectedRole == UserRole.COLLECTOR) selectedAccessType else "area"
                        val allowedAddressesPayload = if (effectiveAccessType == "address") {
                            if (isAllAddresses || selectedAddresses.isEmpty()) {
                                "semua"
                            } else {
                                org.json.JSONArray(selectedAddresses).toString()
                            }
                        } else {
                            "semua"
                        }
                        val normalizedPkgType = UserSession.normalizePackageType(selectedPackageType)
                        val adminMap = mapOf(
                            "name" to name.trim(),
                            "username" to username.trim(),
                            "role" to selectedRole.name,
                            "password" to password,
                            "area_id" to selectedArea,
                            "access_type" to effectiveAccessType,
                            "allowed_addresses" to allowedAddressesPayload,
                            "package_type" to normalizedPkgType
                        )
                        if (editItem == null) {
                            coroutineScope.launch {
                                try {
                                    ApiClient.apiService.addAdminMap(adminMap)
                                    val res = ApiClient.apiService.getAdmins()
                                    adminList.clear()
                                    adminList.addAll(res)
                                } catch (_: Exception) {}
                            }
                        } else {
                            val index = adminList.indexOfFirst { it.id == editItem?.id }
                            val current = editItem
                            if (index != -1 && current != null) {
                                coroutineScope.launch {
                                    try {
                                        ApiClient.apiService.updateAdminMap(current.id, adminMap)
                                        adminList[index] = current.copy(
                                            name = name.trim(),
                                            username = username.trim(),
                                            role = selectedRole,
                                            area_id = selectedArea,
                                            access_type = effectiveAccessType,
                                            allowed_addresses = allowedAddressesPayload,
                                            package_type = normalizedPkgType
                                        )
                                    } catch (_: Exception) {}
                                }
                            }
                        }
                        showDialog = false
                    },
                    modifier = Modifier.testTag("save_admin_button")
                ) {
                    Text("Simpan", color = primaryBg, fontWeight = FontWeight.Bold)
                }
            },
            dismissButton = {
                TextButton(onClick = { showDialog = false }) {
                    Text("Batal", color = textSecondary)
                }
            }
        )
    }
}
