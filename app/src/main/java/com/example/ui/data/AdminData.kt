package com.example.ui.data

import android.content.Context
import kotlinx.coroutines.flow.MutableStateFlow
import com.google.firebase.messaging.FirebaseMessaging
import com.google.android.gms.common.GoogleApiAvailability
import com.google.android.gms.common.ConnectionResult
import android.util.Log

enum class UserRole {
    SUPER_ADMIN, ADMIN, TEKNISI, COLLECTOR
}

data class AdminUser(
    val id: String,
    var name: String,
    var username: String,
    var role: UserRole,
    val token: String? = null,
    val db_name: String? = null,
    var area_id: String? = null,
    var avatar_url: String? = null,
    var access_type: String? = "area",
    var allowed_addresses: String? = null,
    var package_type: String? = "semua"
)

object UserSession {
    val currentUser = MutableStateFlow<AdminUser?>(null)
    var hasCheckedForUpdate = false
    
    private val subscribedTopics = mutableSetOf<String>()

    fun getTenantTopic(dbName: String?): String? {
        if (dbName.isNullOrBlank()) return null
        val safeTopic = dbName.replace(Regex("[^a-zA-Z0-9-_~]"), "")
        return if (safeTopic.isNotBlank()) "tenant_$safeTopic" else null
    }

    private fun isGooglePlayServicesAvailable(context: Context): Boolean {
        return try {
            val availability = GoogleApiAvailability.getInstance()
            val resultCode = availability.isGooglePlayServicesAvailable(context)
            resultCode == ConnectionResult.SUCCESS
        } catch (e: Throwable) {
            false
        }
    }

    fun safeSubscribeToTopic(context: Context, topicName: String) {
        if (subscribedTopics.contains(topicName)) {
            return
        }
        if (!isGooglePlayServicesAvailable(context)) {
            Log.d("FCM", "Google Play Services tidak tersedia, melewati subscribe topik $topicName")
            return
        }
        try {
            val fcm = FirebaseMessaging.getInstance()
            fcm.token.addOnCompleteListener { tokenTask ->
                if (tokenTask.isSuccessful && !tokenTask.result.isNullOrBlank()) {
                    fcm.subscribeToTopic(topicName)
                        .addOnCompleteListener { task ->
                            if (task.isSuccessful) {
                                subscribedTopics.add(topicName)
                                Log.d("FCM", "Berhasil subscribe terisolasi ke topik $topicName")
                            } else {
                                Log.w("FCM", "Gagal subscribe ke topik $topicName: ${task.exception?.message}")
                            }
                        }
                } else {
                    Log.d("FCM", "FCM Token belum tersedia atau registrasi tidak aktif di lingkungan ini: ${tokenTask.exception?.message}")
                }
            }
        } catch (e: Throwable) {
            Log.w("FCM", "Gagal menginisialisasi subscribe ke topik $topicName: ${e.message}")
        }
    }

    fun safeUnsubscribeFromTopic(context: Context, topicName: String) {
        subscribedTopics.remove(topicName)
        if (!isGooglePlayServicesAvailable(context)) {
            return
        }
        try {
            val fcm = FirebaseMessaging.getInstance()
            fcm.token.addOnCompleteListener { tokenTask ->
                if (tokenTask.isSuccessful && !tokenTask.result.isNullOrBlank()) {
                    fcm.unsubscribeFromTopic(topicName)
                        .addOnCompleteListener { task ->
                            if (task.isSuccessful) {
                                Log.d("FCM", "Berhasil unsubscribe dari topik $topicName")
                            } else {
                                Log.w("FCM", "Gagal unsubscribe dari topik $topicName: ${task.exception?.message}")
                            }
                        }
                }
            }
        } catch (e: Throwable) {
            Log.w("FCM", "Gagal menginisialisasi unsubscribe dari topik $topicName: ${e.message}")
        }
    }

    private fun updateTenantNotificationSubscription(context: Context, newDbName: String?) {
        val sharedPrefs = context.getSharedPreferences("user_prefs", Context.MODE_PRIVATE)
        val lastTopic = sharedPrefs.getString("last_subscribed_tenant_topic", null)
        val newTopic = getTenantTopic(newDbName)

        // Hapus sisa subscribe topik global lama agar tidak pernah bocor antar tenant
        safeUnsubscribeFromTopic(context, "tenant_superadmin")

        // Jika ada database sebelumnya yang berbeda, segera unsubscribe
        if (!lastTopic.isNullOrBlank() && lastTopic != newTopic) {
            safeUnsubscribeFromTopic(context, lastTopic)
            sharedPrefs.edit().remove("last_subscribed_tenant_topic").apply()
        }

        // Daftarkan ke topik database tenant yang baru secara terisolasi
        if (!newTopic.isNullOrBlank()) {
            safeSubscribeToTopic(context, newTopic)
            sharedPrefs.edit().putString("last_subscribed_tenant_topic", newTopic).apply()
            Log.d("FCM", "Isolasi Notifikasi: Terdaftar eksklusif untuk database tenant [topik: $newTopic]")
        }
    }

    fun hasDeletePrivilege(): Boolean {
        return currentUser.value?.role == UserRole.SUPER_ADMIN
    }
    
    fun saveSession(context: Context, user: AdminUser) {
        currentUser.value = user
        cachedAreas = emptyList() // clear cache on session switch
        val sharedPrefs = context.getSharedPreferences("user_prefs", Context.MODE_PRIVATE)
        sharedPrefs.edit().apply {
            putString("user_id", user.id)
            putString("user_name", user.name)
            putString("user_username", user.username)
            putString("user_role", user.role.name)
            putString("user_token", user.token)
            putString("user_db_name", user.db_name)
            putString("user_area_id", user.area_id)
            putString("user_avatar_url", user.avatar_url)
            putString("user_access_type", user.access_type ?: "area")
            putString("user_allowed_addresses", user.allowed_addresses ?: "semua")
            putString("user_package_type", normalizePackageType(user.package_type))
            apply()
        }
        
        saveAccountToMultiList(context, user)

        // Isolasi notifikasi pembayaran secara ketat per database tenant
        updateTenantNotificationSubscription(context, user.db_name)
        // Sinkronkan isolasi info tenant per database
        SettingsManager.reloadTenantInfosForActiveDatabase(user.db_name)
        SettingsManager.syncSettingsFromRemote(context)
    }

    fun getSavedAccounts(context: Context): List<AdminUser> {
        val prefs = context.getSharedPreferences("user_prefs", Context.MODE_PRIVATE)
        val json = prefs.getString("saved_multi_accounts_json", null) ?: return emptyList()
        return try {
            val array = org.json.JSONArray(json)
            val list = mutableListOf<AdminUser>()
            for (i in 0 until array.length()) {
                val obj = array.getJSONObject(i)
                val roleStr = obj.optString("role", "ADMIN")
                val role = try { UserRole.valueOf(roleStr) } catch (_: Exception) { UserRole.ADMIN }
                list.add(
                    AdminUser(
                        id = obj.optString("id"),
                        name = obj.optString("name"),
                        username = obj.optString("username"),
                        role = role,
                        token = obj.optString("token"),
                        db_name = obj.optString("db_name"),
                        area_id = obj.optString("area_id"),
                        avatar_url = obj.optString("avatar_url"),
                        access_type = obj.optString("access_type", "area").ifBlank { "area" },
                        allowed_addresses = obj.optString("allowed_addresses", "semua"),
                        package_type = normalizePackageType(obj.optString("package_type", "semua"))
                    )
                )
            }
            list
        } catch (e: Exception) {
            emptyList()
        }
    }

    fun saveAccountToMultiList(context: Context, user: AdminUser) {
        val currentList = getSavedAccounts(context).toMutableList()
        currentList.removeAll { it.username.equals(user.username, ignoreCase = true) && (it.db_name == user.db_name || it.id == user.id) }
        currentList.add(0, user)
        val array = org.json.JSONArray()
        for (u in currentList) {
            val obj = org.json.JSONObject().apply {
                put("id", u.id)
                put("name", u.name)
                put("username", u.username)
                put("role", u.role.name)
                put("token", u.token ?: "")
                put("db_name", u.db_name ?: "")
                put("area_id", u.area_id ?: "")
                put("avatar_url", u.avatar_url ?: "")
                put("access_type", u.access_type ?: "area")
                put("allowed_addresses", u.allowed_addresses ?: "semua")
                put("package_type", normalizePackageType(u.package_type))
            }
            array.put(obj)
        }
        context.getSharedPreferences("user_prefs", Context.MODE_PRIVATE)
            .edit().putString("saved_multi_accounts_json", array.toString()).apply()
    }

    fun removeSavedAccount(context: Context, username: String, dbName: String?) {
        val currentList = getSavedAccounts(context).filterNot {
            it.username.equals(username, ignoreCase = true) && (it.db_name == dbName || dbName.isNullOrBlank())
        }
        val array = org.json.JSONArray()
        for (u in currentList) {
            val obj = org.json.JSONObject().apply {
                put("id", u.id)
                put("name", u.name)
                put("username", u.username)
                put("role", u.role.name)
                put("token", u.token ?: "")
                put("db_name", u.db_name ?: "")
                put("area_id", u.area_id ?: "")
                put("avatar_url", u.avatar_url ?: "")
                put("access_type", u.access_type ?: "area")
                put("allowed_addresses", u.allowed_addresses ?: "semua")
                put("package_type", normalizePackageType(u.package_type))
            }
            array.put(obj)
        }
        context.getSharedPreferences("user_prefs", Context.MODE_PRIVATE)
            .edit().putString("saved_multi_accounts_json", array.toString()).apply()
    }

    suspend fun switchAccount(context: Context, targetUser: AdminUser) {
        try {
            val db = com.example.ui.data.local.AppDatabase.getDatabase(context)
            db.pelangganDao().deleteAll()
            db.tagihanDao().deleteAll()
            db.gangguanDao().deleteAll()
        } catch (_: Exception) {}

        cachedAreas = emptyList()
        saveSession(context, targetUser)

        try {
            val syncRes = com.example.ui.data.remote.ApiClient.apiService.syncData()
            val db = com.example.ui.data.local.AppDatabase.getDatabase(context)
            val mappedPelanggan = syncRes.customers.map { item ->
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
            val mappedTagihan = syncRes.tagihan.map { item ->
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
            db.pelangganDao().insertAll(mappedPelanggan)
            db.tagihanDao().insertAll(mappedTagihan)
            if (!syncRes.gangguan.isNullOrEmpty()) {
                db.gangguanDao().insertAll(syncRes.gangguan)
            }
        } catch (_: Exception) {}
    }
    
    fun loadSession(context: Context): Boolean {
        val sharedPrefs = context.getSharedPreferences("user_prefs", Context.MODE_PRIVATE)
        val id = sharedPrefs.getString("user_id", null)
        val name = sharedPrefs.getString("user_name", null)
        val username = sharedPrefs.getString("user_username", null)
        val roleString = sharedPrefs.getString("user_role", null)
        val token = sharedPrefs.getString("user_token", null)
        val dbName = sharedPrefs.getString("user_db_name", null)
        val areaId = sharedPrefs.getString("user_area_id", "semua")
        val avatarUrl = sharedPrefs.getString("user_avatar_url", null)
        val accessType = sharedPrefs.getString("user_access_type", "area") ?: "area"
        val allowedAddresses = sharedPrefs.getString("user_allowed_addresses", "semua")
        val packageType = normalizePackageType(sharedPrefs.getString("user_package_type", "semua"))
        
        if (id != null && name != null && username != null && roleString != null) {
            val role = try {
                UserRole.valueOf(roleString)
            } catch (e: Exception) {
                UserRole.ADMIN
            }
            currentUser.value = AdminUser(
                id = id,
                name = name,
                username = username,
                role = role,
                token = token,
                db_name = dbName,
                area_id = areaId,
                avatar_url = avatarUrl,
                access_type = accessType,
                allowed_addresses = allowedAddresses,
                package_type = packageType
            )
            
            // Sinkronkan kembali isolasi notifikasi per database tenant saat session aktif dimuat
            updateTenantNotificationSubscription(context, dbName)
            // Sinkronkan isolasi info tenant per database
            SettingsManager.reloadTenantInfosForActiveDatabase(dbName)
            SettingsManager.syncSettingsFromRemote(context)
            return true
        }
        return false
    }

    var cachedAreas: List<com.example.ui.screens.Area> = emptyList()

    suspend fun getOrFetchAreas(forceRefresh: Boolean = false): List<com.example.ui.screens.Area> {
        if (cachedAreas.isEmpty() || forceRefresh) {
            try {
                cachedAreas = com.example.ui.data.remote.ApiClient.apiService.getAreas()
            } catch (e: Exception) {
                Log.e("UserSession", "Error fetching areas", e)
            }
        }
        return cachedAreas
    }

    fun isAreaIdAllowed(areaId: String?): Boolean {
        val user = currentUser.value ?: return true
        if (user.role == UserRole.SUPER_ADMIN) return true
        val target = areaId?.trim().orEmpty()
        if (target.isBlank()) return true
        val allowed = user.area_id?.split(",")?.map { it.trim() }?.filter { it.isNotBlank() } ?: return true
        if (allowed.isEmpty() || allowed.any { it.equals("semua", ignoreCase = true) }) return true
        if (allowed.any { it.equals(target, ignoreCase = true) }) return true
        val matchedArea = cachedAreas.find { it.name.equals(target, ignoreCase = true) }
        if (matchedArea != null && allowed.any { it.equals(matchedArea.id, ignoreCase = true) }) return true
        return false
    }

    fun isAreaNameAllowed(areaName: String?): Boolean {
        val user = currentUser.value ?: return true
        if (user.role == UserRole.SUPER_ADMIN) return true
        val target = areaName?.trim().orEmpty()
        if (target.isBlank()) return true
        val allowed = user.area_id?.split(",")?.map { it.trim() }?.filter { it.isNotBlank() } ?: return true
        if (allowed.isEmpty() || allowed.any { it.equals("semua", ignoreCase = true) }) return true
        
        // Direct match with allowed entries (which may be names or IDs)
        if (allowed.any { it.equals(target, ignoreCase = true) }) return true

        if (cachedAreas.isEmpty()) {
            return true
        }

        // Map allowed IDs to Area Names, and allowed Names to Area IDs
        val matchedNames = allowed.mapNotNull { a ->
            cachedAreas.find { it.id.equals(a, ignoreCase = true) }?.name
        }
        if (matchedNames.any { it.equals(target, ignoreCase = true) }) return true

        // Also check if target matches an area by ID whose name or id is in allowed
        val matchedAreaByTarget = cachedAreas.find { it.id.equals(target, ignoreCase = true) }
        if (matchedAreaByTarget != null && (allowed.any { it.equals(matchedAreaByTarget.name, ignoreCase = true) } || allowed.any { it.equals(matchedAreaByTarget.id, ignoreCase = true) })) {
            return true
        }

        return false
    }

    fun parseAllowedAddresses(raw: String?): List<String> {
        val str = raw?.trim().orEmpty()
        if (str.isBlank() || str.equals("semua", ignoreCase = true) || str == "[]") return emptyList()
        return try {
            val arr = org.json.JSONArray(str)
            val list = mutableListOf<String>()
            for (i in 0 until arr.length()) {
                val item = arr.optString(i).trim()
                if (item.isNotBlank() && !item.equals("semua", ignoreCase = true)) {
                    list.add(item)
                }
            }
            list.distinctBy { it.lowercase() }
        } catch (_: Exception) {
            str.split("||", "\n")
                .map { it.trim() }
                .filter { it.isNotBlank() && !it.equals("semua", ignoreCase = true) }
                .distinctBy { it.lowercase() }
        }
    }

    fun isAddressAccessMode(user: AdminUser? = currentUser.value): Boolean {
        val u = user ?: return false
        return u.role == UserRole.COLLECTOR && u.access_type.equals("address", ignoreCase = true)
    }

    fun isAddressAllowed(address: String?, user: AdminUser? = currentUser.value): Boolean {
        val u = user ?: return true
        if (u.role == UserRole.SUPER_ADMIN) return true
        if (!isAddressAccessMode(u)) return true
        val allowed = parseAllowedAddresses(u.allowed_addresses)
        if (allowed.isEmpty()) return true // "semua"
        val target = address?.trim().orEmpty()
        if (target.isBlank()) return false
        for (entry in allowed) {
            if (target.equals(entry, ignoreCase = true)) return true
            val escaped = Regex.escape(entry)
            val boundaryRegex = Regex("(?i)(^|[\\s,./\\-()])$escaped($|[\\s,./\\-()])")
            if (boundaryRegex.containsMatchIn(target)) return true
        }
        return false
    }

    fun normalizePackageType(raw: String?): String {
        val clean = raw?.trim()?.lowercase().orEmpty()
        return when (clean) {
            "dedicated" -> "dedicated"
            "reguler", "regular" -> "reguler"
            else -> "semua"
        }
    }

    fun isDedicatedPackageName(packageName: String?): Boolean {
        val pkg = packageName?.trim().orEmpty()
        return pkg.contains("dedicated", ignoreCase = true) || pkg.contains("1:1")
    }

    fun isPackageTypeAllowed(packageName: String?, user: AdminUser? = currentUser.value): Boolean {
        val u = user ?: return true
        if (u.role == UserRole.SUPER_ADMIN) return true
        val allowedPkgType = normalizePackageType(u.package_type)
        if (allowedPkgType == "semua") return true
        val isDedicated = isDedicatedPackageName(packageName)
        return if (allowedPkgType == "dedicated") isDedicated else !isDedicated
    }

    fun isCustomerAllowed(areaName: String?, address: String?, packageName: String? = null): Boolean {
        val user = currentUser.value ?: return true
        if (user.role == UserRole.SUPER_ADMIN) return true
        if (!isPackageTypeAllowed(packageName, user)) return false
        if (isAddressAccessMode(user)) {
            return isAddressAllowed(address, user)
        }
        return isAreaNameAllowed(areaName)
    }

    fun canManageAdmin(otherAdmin: AdminUser): Boolean {
        val user = currentUser.value ?: return false
        if (user.role == UserRole.SUPER_ADMIN) return true
        if (user.role != UserRole.ADMIN) return false // teknisi/collector can't manage anyone
        // Super admins (id="1" or SUPER_ADMIN role) cannot be managed by other admins
        if (otherAdmin.role == UserRole.SUPER_ADMIN || otherAdmin.id == "1") return false
        
        // Check if their areas overlap
        val myAllowed = user.area_id?.split(",")?.filter { it.isNotBlank() } ?: return true
        if (myAllowed.contains("semua")) return true

        // Allow managing address-scoped collectors created within the tenant
        if (otherAdmin.role == UserRole.COLLECTOR && otherAdmin.access_type.equals("address", ignoreCase = true)) {
            return true
        }
        
        val otherAllowed = otherAdmin.area_id?.split(",")?.filter { it.isNotBlank() } ?: return false
        if (otherAllowed.contains("semua")) return false // standard admin cannot manage an admin who has access to all areas
        
        return otherAllowed.any { myAllowed.contains(it) }
    }
    
    fun clearSession(context: Context) {
        val sharedPrefs = context.getSharedPreferences("user_prefs", Context.MODE_PRIVATE)
        val lastTopic = sharedPrefs.getString("last_subscribed_tenant_topic", null)
        val dbName = currentUser.value?.db_name ?: sharedPrefs.getString("user_db_name", null)
        
        currentUser.value = null
        cachedAreas = emptyList() // clear cache on logout

        // Unsubscribe dari topik tenant database aktif
        val currentTopic = getTenantTopic(dbName) ?: lastTopic
        if (!currentTopic.isNullOrBlank()) {
            safeUnsubscribeFromTopic(context, currentTopic)
        }
        if (!lastTopic.isNullOrBlank() && lastTopic != currentTopic) {
            safeUnsubscribeFromTopic(context, lastTopic)
        }
        safeUnsubscribeFromTopic(context, "tenant_superadmin")
        SettingsManager.onSessionCleared()
        sharedPrefs.edit().clear().apply()
    }
}
