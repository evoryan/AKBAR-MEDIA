package com.example.ui.data

import com.example.PlatformDeviceBridge
import com.example.PlatformKeyValueStorage
import com.example.PlatformPushNotification
import com.example.ui.data.remote.GlobalAnnouncement
import com.example.ui.data.remote.KmpApiClient
import com.example.ui.data.remote.LoginResponse
import com.example.ui.data.remote.SavedTenantAccount
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

/**
 * Multiplatform UserSession preserving active tenant database isolation (`db_name`),
 * collector allowed areas/addresses, role permissions, and push notification topic subscription.
 */
object UserSession {
    private val storage = PlatformKeyValueStorage("user_prefs")

    private val _currentUser = MutableStateFlow<LoginResponse?>(null)
    val currentUser: StateFlow<LoginResponse?> = _currentUser.asStateFlow()

    init {
        restoreFromStorage()
    }

    fun restoreFromStorage() {
        val token = storage.getString("user_token", null)
        val username = storage.getString("user_name", null)
        val role = storage.getString("user_role", null)
        val dbName = storage.getString("user_db_name", null)
        val allowedAreas = storage.getString("user_allowed_areas", null)
        val allowedMenus = storage.getString("user_allowed_menus", null)

        if (!token.isNullOrBlank() && !username.isNullOrBlank()) {
            _currentUser.value = LoginResponse(
                success = true,
                token = token,
                username = username,
                role = role ?: "ADMIN",
                db_name = dbName ?: "app_db",
                allowed_areas = allowedAreas,
                allowed_menus = allowedMenus
            )
            if (!dbName.isNullOrBlank()) {
                PlatformPushNotification.subscribeToTenantTopic(dbName)
            }
        }
    }

    fun setSession(response: LoginResponse) {
        val prevDb = _currentUser.value?.db_name ?: storage.getString("user_db_name", null)
        if (!prevDb.isNullOrBlank() && prevDb != response.db_name) {
            PlatformPushNotification.unsubscribeFromTenantTopic(prevDb)
        }
        _currentUser.value = response
        storage.putString("user_token", response.token)
        storage.putString("user_name", response.username)
        storage.putString("user_role", response.role ?: "ADMIN")
        storage.putString("user_db_name", response.db_name ?: "app_db")
        storage.putString("user_allowed_areas", response.allowed_areas ?: "")
        storage.putString("user_allowed_menus", response.allowed_menus ?: "")

        val activeDb = response.db_name ?: "app_db"
        PlatformPushNotification.subscribeToTenantTopic(activeDb)
        SettingsManager.reloadTenantInfosForActiveDatabase()
        SettingsManager.syncSettingsFromRemote()
    }

    fun clearSession() {
        val prevDb = _currentUser.value?.db_name ?: storage.getString("user_db_name", null)
        if (!prevDb.isNullOrBlank()) {
            PlatformPushNotification.unsubscribeFromTenantTopic(prevDb)
        }
        _currentUser.value = null
        storage.clear()
    }

    fun getActiveDbName(): String {
        return _currentUser.value?.db_name
            ?: storage.getString("user_db_name", "app_db")
            ?: "app_db"
    }

    fun getActiveToken(): String? {
        return _currentUser.value?.token
            ?: storage.getString("user_token", null)
    }

    fun getCollectorAllowedLocations(): List<String> {
        val raw = _currentUser.value?.allowed_areas
            ?: storage.getString("user_allowed_areas", "")
            ?: ""
        return raw.split(",", ";", "|")
            .map { it.trim() }
            .filter { it.isNotBlank() }
    }
}

/**
 * Multiplatform SettingsManager identical in capability to the Android SettingsManager.
 * Backed by PlatformKeyValueStorage (SharedPreferences on Android, NSUserDefaults on iOS)
 * and synchronized with VPS MySQL `/api/settings` including real-time Master Panel broadcasts.
 */
object SettingsManager {
    private val storage = PlatformKeyValueStorage("app_settings")
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        encodeDefaults = true
    }

    val themeStateFlow = MutableStateFlow(appTheme)
    val fontScaleStateFlow = MutableStateFlow(fontScale)
    val appVersionFlow = MutableStateFlow(PlatformDeviceBridge.getAppVersionName())
    val tenantInfosFlow = MutableStateFlow<List<String>>(emptyList())
    val globalAnnouncementsFlow = MutableStateFlow<List<GlobalAnnouncement>>(emptyList())

    private var isRealtimePollingStarted = false
    private var lastKnownAnnouncementId: String? = null

    fun init() {
        themeStateFlow.value = appTheme
        fontScaleStateFlow.value = fontScale
        appVersionFlow.value = getEffectiveAppVersion()
        globalAnnouncementsFlow.value = globalAnnouncements
        reloadTenantInfosForActiveDatabase()
        startRealtimeAnnouncementPolling()
        syncSettingsFromRemote()
    }

    var apiBaseUrl: String
        get() = storage.getString("api_base_url", "https://amg.akbarmediagroup.my.id")
            ?: "https://amg.akbarmediagroup.my.id"
        set(value) {
            val cleaned = value.trim().trimEnd('/')
            storage.putString("api_base_url", cleaned)
        }

    var companyName: String
        get() = storage.getString("company_name", "AKBAR MEDIA") ?: "AKBAR MEDIA"
        set(value) {
            storage.putString("company_name", value)
        }

    var companySlogan: String
        get() = storage.getString("company_slogan", "Layanan Internet Cepat & Stabil")
            ?: "Layanan Internet Cepat & Stabil"
        set(value) {
            storage.putString("company_slogan", value)
        }

    var companyAddress: String
        get() = storage.getString("company_address", "Jl. Raya Krian, Sidoarjo")
            ?: "Jl. Raya Krian, Sidoarjo"
        set(value) {
            storage.putString("company_address", value)
        }

    var companyContact: String
        get() = storage.getString("company_contact", "08123456789") ?: "08123456789"
        set(value) {
            storage.putString("company_contact", value)
        }

    var invoiceFooter: String
        get() = storage.getString("invoice_footer", "L U N A S") ?: "L U N A S"
        set(value) {
            storage.putString("invoice_footer", value)
        }

    var supportBy: String
        get() = storage.getString("support_by", "Akbar Media Group") ?: "Akbar Media Group"
        set(value) {
            storage.putString("support_by", value)
        }

    var dashboardInfo: String
        get() = storage.getString("dashboard_info", "Selamat datang di sistem manajemen ISP & penagihan Akbar Media.")
            ?: "Selamat datang di sistem manajemen ISP & penagihan Akbar Media."
        set(value) {
            storage.putString("dashboard_info", value)
        }

    var dashboardInfo2: String
        get() = storage.getString("dashboard_info_2", "Pastikan sinkronisasi data tagihan & router MikroTik berjalan lancar.")
            ?: "Pastikan sinkronisasi data tagihan & router MikroTik berjalan lancar."
        set(value) {
            storage.putString("dashboard_info_2", value)
        }

    var appTheme: String
        get() = storage.getString("app_theme", "Tema Gelap") ?: "Tema Gelap"
        set(value) {
            storage.putString("app_theme", value)
            themeStateFlow.value = value
        }

    var fontScale: String
        get() = storage.getString("font_scale", "Kecil") ?: "Kecil"
        set(value) {
            storage.putString("font_scale", value)
            fontScaleStateFlow.value = value
        }

    var appliedAppVersion: String?
        get() = storage.getString("applied_app_version", null)
        set(value) {
            storage.putString("applied_app_version", value)
            appVersionFlow.value = getEffectiveAppVersion()
        }

    fun getEffectiveAppVersion(): String {
        return appliedAppVersion?.takeIf { it.isNotBlank() }
            ?: PlatformDeviceBridge.getAppVersionName()
    }

    var globalAnnouncements: List<GlobalAnnouncement>
        get() {
            val raw = storage.getString("global_announcements_json", null) ?: return emptyList()
            return try {
                json.decodeFromString<List<GlobalAnnouncement>>(raw)
            } catch (_: Exception) {
                emptyList()
            }
        }
        set(value) {
            val encoded = json.encodeToString(value)
            storage.putString("global_announcements_json", encoded)
            globalAnnouncementsFlow.value = value
        }

    var tenantInfos: List<String>
        get() {
            val dbKey = "tenant_infos_${UserSession.getActiveDbName()}"
            val raw = storage.getString(dbKey, null) ?: return emptyList()
            return try {
                json.decodeFromString<List<String>>(raw)
            } catch (_: Exception) {
                emptyList()
            }
        }
        set(value) {
            val dbKey = "tenant_infos_${UserSession.getActiveDbName()}"
            storage.putString(dbKey, json.encodeToString(value))
            tenantInfosFlow.value = value
        }

    fun reloadTenantInfosForActiveDatabase() {
        tenantInfosFlow.value = tenantInfos
    }

    var savedAccounts: List<SavedTenantAccount>
        get() {
            val raw = storage.getString("saved_multi_accounts_json", null) ?: return emptyList()
            return try {
                json.decodeFromString<List<SavedTenantAccount>>(raw)
            } catch (_: Exception) {
                emptyList()
            }
        }
        set(value) {
            storage.putString("saved_multi_accounts_json", json.encodeToString(value))
        }

    fun addOrUpdateSavedAccount(account: SavedTenantAccount) {
        val current = savedAccounts.toMutableList()
        val idx = current.indexOfFirst {
            it.username.equals(account.username, ignoreCase = true) &&
                it.dbName.equals(account.dbName, ignoreCase = true)
        }
        if (idx >= 0) {
            current[idx] = account
        } else {
            current.add(account)
        }
        savedAccounts = current
    }

    fun removeSavedAccount(id: String) {
        savedAccounts = savedAccounts.filterNot { it.id == id }
    }

    fun startRealtimeAnnouncementPolling() {
        if (isRealtimePollingStarted) return
        isRealtimePollingStarted = true
        scope.launch {
            while (true) {
                delay(8000)
                if (!UserSession.getActiveToken().isNullOrBlank()) {
                    syncSettingsFromRemote()
                }
            }
        }
    }

    fun syncSettingsFromRemote() {
        scope.launch {
            try {
                val settingsMap = KmpApiClient.fetchSettingsMap()
                if (settingsMap.isEmpty()) return@launch

                settingsMap["company_name"]?.takeIf { it.isNotBlank() }?.let { companyName = it }
                settingsMap["company_slogan"]?.takeIf { it.isNotBlank() }?.let { companySlogan = it }
                settingsMap["company_address"]?.takeIf { it.isNotBlank() }?.let { companyAddress = it }
                settingsMap["company_contact"]?.takeIf { it.isNotBlank() }?.let { companyContact = it }
                settingsMap["invoice_footer"]?.takeIf { it.isNotBlank() }?.let { invoiceFooter = it }
                settingsMap["support_by"]?.takeIf { it.isNotBlank() }?.let { supportBy = it }
                settingsMap["dashboard_info"]?.takeIf { it.isNotBlank() }?.let { dashboardInfo = it }
                settingsMap["dashboard_info_2"]?.takeIf { it.isNotBlank() }?.let { dashboardInfo2 = it }
                settingsMap["applied_app_version"]?.takeIf { it.isNotBlank() }?.let { appliedAppVersion = it }

                // Parse tenant_infos
                val rawTenantInfos = settingsMap["tenant_infos"]
                if (!rawTenantInfos.isNullOrBlank()) {
                    try {
                        val list = json.decodeFromString<List<String>>(rawTenantInfos)
                        tenantInfos = list
                    } catch (_: Exception) {}
                }

                // Parse global_announcements (synchronized across all tenant DBs from Master Panel)
                val rawGlobal = settingsMap["global_announcements"]
                if (!rawGlobal.isNullOrBlank()) {
                    try {
                        val list = parseGlobalAnnouncementsJson(rawGlobal)
                        val newest = list.firstOrNull()
                        if (newest != null && lastKnownAnnouncementId != null && newest.id != lastKnownAnnouncementId) {
                            PlatformPushNotification.showLocalNotification(
                                title = newest.title.ifBlank { "Pengumuman Master Panel" },
                                body = newest.message,
                                data = mapOf("type" to "global_broadcast")
                            )
                        }
                        if (newest != null) {
                            lastKnownAnnouncementId = newest.id
                        }
                        globalAnnouncements = list
                    } catch (_: Exception) {}
                }
            } catch (_: Exception) {
                // Keep cached local settings on network offline
            }
        }
    }

    fun publishGlobalAnnouncementToAllDatabases(title: String, message: String, onComplete: (Boolean, String) -> Unit) {
        scope.launch {
            try {
                val updated = globalAnnouncements.toMutableList()
                val newItem = GlobalAnnouncement(
                    id = "ann_${kotlin.random.Random.nextInt(100000, 999999)}",
                    title = title.trim(),
                    message = message.trim(),
                    timestamp = "Baru saja",
                    priority = "HIGH",
                    author = "Master Panel"
                )
                updated.add(0, newItem)
                globalAnnouncements = updated
                lastKnownAnnouncementId = newItem.id

                val payloadJson = json.encodeToString(updated)
                val success = KmpApiClient.broadcastGlobalAnnouncementsToAllTenants(payloadJson)
                onComplete(success, if (success) "Pemberitahuan global berhasil dikirim ke seluruh database tenant!" else "Tersimpan lokal, sebagian tenant gagal disinkronkan.")
            } catch (e: Exception) {
                onComplete(false, e.message ?: "Gagal mengirim pengumuman global")
            }
        }
    }

    private fun parseGlobalAnnouncementsJson(raw: String): List<GlobalAnnouncement> {
        val elem = json.parseToJsonElement(raw)
        if (elem !is JsonArray) return emptyList()
        return elem.mapNotNull { item ->
            when (item) {
                is JsonObject -> GlobalAnnouncement(
                    id = item["id"]?.jsonPrimitive?.contentOrNull ?: "",
                    title = item["title"]?.jsonPrimitive?.contentOrNull ?: "Pengumuman Sistem",
                    message = item["message"]?.jsonPrimitive?.contentOrNull
                        ?: item["content"]?.jsonPrimitive?.contentOrNull ?: "",
                    timestamp = item["timestamp"]?.jsonPrimitive?.contentOrNull ?: "",
                    priority = item["priority"]?.jsonPrimitive?.contentOrNull ?: "HIGH",
                    author = item["author"]?.jsonPrimitive?.contentOrNull ?: "Master Panel"
                )
                is JsonPrimitive -> item.contentOrNull?.takeIf { it.isNotBlank() }?.let {
                    GlobalAnnouncement(id = it.hashCode().toString(), title = "Pengumuman Master Panel", message = it)
                }
                else -> null
            }
        }
    }
}
