package com.example.ui.data.remote


import com.example.ui.data.AdminUser
import com.example.ui.screens.Customer
import com.example.ui.screens.AcsDevice
import com.example.ui.screens.Area
import com.example.ui.data.OdcItem
import com.example.ui.data.RasioItem
import com.example.ui.data.OdpItem
import com.example.ui.data.CategoryItem
import com.example.ui.data.InventoryItem
import com.example.ui.data.StockHistory
import retrofit2.http.*
import com.squareup.moshi.Json
import com.example.data.DashboardSummaryResponse


data class LoginRequest(val username: String, val password: String = "password")

data class PembukuanResponse(
    val pemasukan: Double,
    val pengeluaran: Double,
    val categories: Map<String, Double> = emptyMap()
)

data class InvoiceUploadResponse(
    val status: String? = null,
    val message: String? = null,
    val url: String? = null,
    val image_url: String? = null
)

data class ProfilePictureUploadResponse(
    val status: String? = null,
    val message: String? = null,
    val avatar_url: String? = null,
    val url: String? = null
)

data class CustomerHeaderUploadResponse(
    val status: String? = null,
    val message: String? = null,
    val header_bg_url: String? = null,
    val url: String? = null
)

data class CompanyLogoUploadResponse(
    val status: String? = null,
    val message: String? = null,
    val company_logo: String? = null,
    val url: String? = null
)

data class UpdateProfileRequest(
    val name: String,
    val username: String,
    val password: String? = null,
    val avatar_url: String? = null
)

data class PembukuanRequest(
    val type: String,
    val category: String,
    val amount: Double,
    val description: String,
    val image_url: String? = null,
    val created_at: String? = null
)

data class PembukuanItem(
    val id: String,
    val type: String,
    val category: String?,
    val amount: Double,
    val description: String?,
    val created_at: String?,
    val admin_name: String? = null,
    val image_url: String? = null
)

data class SetoranRequest(
    val adminName: String,
    val amount: Double
)

data class PembayaranHistoryItem(
    val id: String,
    val bulan: String?,
    val tahun: Int?,
    val amount: Double?,
    val admin_name: String?,
    val created_at: String?,
    val customer_name: String?,
    val phone: String?,
    val area: String?,
    val customer_area: String? = null,
    val customer_address: String? = null
)

data class ApiResponse(val message: String, val id: String? = null)

data class UangAdminResponse(
    val adminName: String,
    val totalDiterima: Double? = 0.0,
    val setor: Double? = 0.0,
    val pengeluaran: Double? = 0.0,
    val jmlPlggn: Int? = 0
)

data class MikrotikStatus(val cpuLoad: String, val uptime: String, val activePppoe: String, val offlinePppoe: String)


data class OfflinePppoeUser(val name: String, val lastLogoff: String, val area: String)
data class PaymentRequest(val customerId: String, val adminName: String, val totalAmount: Double, val months: List<String>? = null, val skipNotification: Boolean? = null, val isBulk: Boolean? = null, val created_at: String? = null)
data class BulkPaymentRequest(val payments: List<PaymentRequest>, val skipNotification: Boolean = true, val isBulk: Boolean = true)
data class DeleteBillingRequest(val customerId: String)

data class MikrotikQueue(
    val id: String = "",
    val name: String = "",
    val target: String = "",
    @Json(name = "maxLimit") val maxLimit: String = "",
    @Json(name = "max-limit") val maxLimitDash: String? = null,
    @Json(name = "max_limit") val maxLimitSnake: String? = null,
    @Json(name = "uploadMaxLimit") val uploadMaxLimit: String? = null,
    @Json(name = "upload-max-limit") val uploadMaxLimitDash: String? = null,
    @Json(name = "upload_max_limit") val uploadMaxLimitSnake: String? = null,
    @Json(name = "downloadMaxLimit") val downloadMaxLimit: String? = null,
    @Json(name = "download-max-limit") val downloadMaxLimitDash: String? = null,
    @Json(name = "download_max_limit") val downloadMaxLimitSnake: String? = null,
    @Json(name = "limitAt") val limitAt: String = "",
    @Json(name = "limit-at") val limitAtDash: String? = null,
    @Json(name = "limit_at") val limitAtSnake: String? = null,
    val bytes: String = "",
    val totalBytes: String = "",
    val packets: String = "",
    val rate: String = "",
    val packetRate: String = "",
    val disabled: Boolean = false,
    val comment: String = "",
    val parent: String = "",
    val priority: String = "8/8",
    val queueType: String = "simple"
) {
    val effectiveUploadMaxLimit: String
        get() {
            val direct = uploadMaxLimit?.takeIf { it.isNotBlank() && it != "-" }
                ?: uploadMaxLimitDash?.takeIf { it.isNotBlank() && it != "-" }
                ?: uploadMaxLimitSnake?.takeIf { it.isNotBlank() && it != "-" }
            if (direct != null) return direct

            val combined = maxLimit.takeIf { it.isNotBlank() && it != "-" }
                ?: maxLimitDash?.takeIf { it.isNotBlank() && it != "-" }
                ?: maxLimitSnake?.takeIf { it.isNotBlank() && it != "-" }

            if (!combined.isNullOrBlank()) {
                val parts = combined.split("/").map { it.trim() }
                if (parts.isNotEmpty() && parts[0].isNotBlank()) return parts[0]
            }
            return ""
        }

    val effectiveDownloadMaxLimit: String
        get() {
            val direct = downloadMaxLimit?.takeIf { it.isNotBlank() && it != "-" }
                ?: downloadMaxLimitDash?.takeIf { it.isNotBlank() && it != "-" }
                ?: downloadMaxLimitSnake?.takeIf { it.isNotBlank() && it != "-" }
            if (direct != null) return direct

            val combined = maxLimit.takeIf { it.isNotBlank() && it != "-" }
                ?: maxLimitDash?.takeIf { it.isNotBlank() && it != "-" }
                ?: maxLimitSnake?.takeIf { it.isNotBlank() && it != "-" }

            if (!combined.isNullOrBlank()) {
                val parts = combined.split("/").map { it.trim() }
                if (parts.size > 1 && parts[1].isNotBlank()) return parts[1]
                if (parts.isNotEmpty() && parts[0].isNotBlank()) return parts[0]
            }
            return ""
        }

    val effectiveLimitAt: String
        get() {
            return limitAt.takeIf { it.isNotBlank() && it != "-" }
                ?: limitAtDash?.takeIf { it.isNotBlank() && it != "-" }
                ?: limitAtSnake?.takeIf { it.isNotBlank() && it != "-" }
                ?: ""
        }
}

data class MikrotikProfile(
    val id: String? = null,
    val name: String
)

data class MikrotikInterface(
    val name: String,
    val type: String,
    val rxByte: Long = 0,
    val txByte: Long = 0
)


data class TrafficResponse(
    @com.squareup.moshi.Json(name = "rx-bits-per-second") val rxBits: String? = null,
    @com.squareup.moshi.Json(name = "tx-bits-per-second") val txBits: String? = null,
    val rx: Long? = null,
    val tx: Long? = null,
    val download: Long? = null,
    val upload: Long? = null,
    @com.squareup.moshi.Json(name = "rx_byte") val rxByte: Long? = null,
    @com.squareup.moshi.Json(name = "tx_byte") val txByte: Long? = null,
    @com.squareup.moshi.Json(name = "rx_string") val rxString: String? = null,
    @com.squareup.moshi.Json(name = "tx_string") val txString: String? = null
)

data class WaHistoryItem(
    val id: Int,
    val customer_name: String?,
    val phone: String?,
    val message: String?,
    val media_url: String?,
    val status: String?,
    val created_at: String?
)

data class WaStatusResponse(
    val connected: Boolean,
    val status: String,
    val botNumber: String? = null
)

data class WaQrResponse(
    val connected: Boolean,
    val status: String,
    val qr: String? = null,
    val qrImage: String? = null
)

data class SendWaMessageRequest(
    val phone: String,
    val message: String
)

data class SendWaMessageResponse(
    val status: String,
    val info: String? = null,
    val error: String? = null
)

interface ApiService {
    
    @GET("api/tenant/whatsapp/status/{tenantId}")
    suspend fun getWaStatus(@Path("tenantId") tenantId: String): WaStatusResponse

    @GET("api/tenant/whatsapp/qr/{tenantId}")
    suspend fun getWaQr(@Path("tenantId") tenantId: String): WaQrResponse

    @POST("api/tenant/whatsapp/disconnect/{tenantId}")
    suspend fun disconnectWa(@Path("tenantId") tenantId: String): ApiResponse

    @POST("api/tenant/whatsapp/send/{tenantId}")
    suspend fun sendWaMessage(
        @Path("tenantId") tenantId: String,
        @Body request: SendWaMessageRequest
    ): SendWaMessageResponse

    @GET("api/wa/history")
    suspend fun getWaHistory(): List<WaHistoryItem>

    @DELETE("api/wa/history")
    suspend fun clearWaHistory(): ApiResponse

    @Multipart
    @POST("api/packages/{id}/image")
    suspend fun uploadPackageImage(
        @Path("id") id: String,
        @Part image: okhttp3.MultipartBody.Part
    ): ApiResponse

    @DELETE("api/packages/{id}/image")
    suspend fun deletePackageImage(
        @Path("id") id: String
    ): ApiResponse
    @GET("api/dashboard/pppoe-offline")
    suspend fun getPppoeOffline(): List<OfflinePppoeUser>

    @POST("api/billing/pay")
    suspend fun payBilling(@Body request: PaymentRequest): ApiResponse

    @POST("api/billing/pay-bulk")
    suspend fun payBillingBulk(@Body request: BulkPaymentRequest): ApiResponse

    @POST("api/billing/delete")
    suspend fun deleteBilling(@Body request: DeleteBillingRequest): ApiResponse

    @GET("api/dashboard/summary")
    suspend fun getDashboardSummary(): DashboardSummaryResponse

    @GET("api/sync")
    suspend fun syncData(): SyncResponse

    @GET("api/gangguan")
    suspend fun getGangguan(): List<com.example.ui.data.local.GangguanEntity>

    @POST("api/gangguan")
    suspend fun addGangguan(@Body request: com.example.ui.data.local.GangguanEntity): com.example.ui.data.local.GangguanEntity

    @PUT("api/gangguan/{id}")
    suspend fun updateGangguan(@Path("id") id: Int, @Body request: com.example.ui.data.local.GangguanEntity): ApiResponse

    @PUT("api/gangguan/{id}/status")
    suspend fun updateGangguanStatus(
        @Path("id") id: Int,
        @Body request: Map<String, String?>
    ): ApiResponse

    @DELETE("api/gangguan/{id}")
    suspend fun deleteGangguan(@Path("id") id: Int): ApiResponse

    @POST("api/login")
    suspend fun login(@Body request: LoginRequest): AdminUser

    @GET("api/customers")
    suspend fun getCustomers(): List<Customer>

    @GET("api/pembukuan")
    suspend fun getPembukuan(
        @Query("month") month: String? = null,
        @Query("year") year: String? = null,
        @Query("all") all: String? = null
    ): PembukuanResponse

    @GET("api/pembukuan/all")
    suspend fun getAllPembukuan(
        @Query("month") month: String? = null,
        @Query("year") year: String? = null,
        @Query("all") all: String? = null
    ): List<PembukuanItem>

    @GET("api/pembayaran")
    suspend fun getPembayaranHistory(
        @Query("month") month: String? = null,
        @Query("year") year: String? = null,
        @Query("all") all: String? = null
    ): List<PembayaranHistoryItem>

    @POST("api/pembukuan")
    suspend fun addPembukuan(@Body request: PembukuanRequest): ApiResponse
    
    @Multipart
    @POST("api/pembukuan/upload-invoice")
    suspend fun uploadInvoiceImage(
        @Part image: okhttp3.MultipartBody.Part
    ): InvoiceUploadResponse

    @Multipart
    @POST("api/user/profile-picture")
    suspend fun uploadProfilePicture(
        @Part image: okhttp3.MultipartBody.Part
    ): ProfilePictureUploadResponse

    @PUT("api/user/profile")
    suspend fun updateProfile(
        @Body request: UpdateProfileRequest
    ): ApiResponse

    @Multipart
    @POST("api/customers/{id}/header-bg")
    suspend fun uploadCustomerHeaderBg(
        @Path("id") id: String,
        @Part image: okhttp3.MultipartBody.Part
    ): CustomerHeaderUploadResponse

    @DELETE("api/customers/{id}/header-bg")
    suspend fun deleteCustomerHeaderBg(
        @Path("id") id: String
    ): ApiResponse

    @Multipart
    @POST("api/settings/upload-logo")
    suspend fun uploadCompanyLogo(
        @Part image: okhttp3.MultipartBody.Part
    ): CompanyLogoUploadResponse

    @PUT("api/pembukuan/{id}")
    suspend fun updatePembukuan(@Path("id") id: String, @Body request: PembukuanRequest): ApiResponse
    
    @DELETE("api/pembukuan/{id}")
    suspend fun deletePembukuan(@Path("id") id: String): ApiResponse

    @POST("api/setoran")
    suspend fun addSetoran(@Body request: SetoranRequest): ApiResponse

    @GET("api/uang-di-admin")
    suspend fun getUangDiAdmin(
        @Query("month") month: String? = null,
        @Query("year") year: String? = null,
        @Query("all") all: String? = null
    ): List<UangAdminResponse>

    @GET("api/pengeluaran")
    suspend fun getPengeluaranDetail(): List<PengeluaranItem>

    @POST("api/pengeluaran")
    suspend fun updatePengeluaranDetail(@Body request: PengeluaranRequest): ApiResponse


    @GET("api/areas")
    suspend fun getAreas(): List<Area>

    @DELETE("api/areas/{id}")
    suspend fun deleteArea(@Path("id") id: String)

    @GET("api/odc")
    suspend fun getOdcList(): List<OdcItem>
    @GET("api/rasio")
    suspend fun getRasioList(): List<RasioItem>

    @GET("api/odp")
    suspend fun getOdpList(): List<OdpItem>

    @GET("api/admins")
    suspend fun getAdmins(): List<AdminUser>

    @GET("api/customers/addresses")
    suspend fun getCustomerAddresses(): List<String>

    @GET("api/categories")
    suspend fun getCategories(): List<CategoryItem>

    @GET("api/inventory")
    suspend fun getInventory(): List<InventoryItem>

    @GET("api/stock_history")
    suspend fun getStockHistory(): List<StockHistory>

    @DELETE("api/admins/{id}")
    suspend fun deleteAdmin(@Path("id") id: String)

    @DELETE("api/categories/{id}")
    suspend fun deleteCategory(@Path("id") id: String)

    @DELETE("api/inventory/{id}")
    suspend fun deleteInventory(@Path("id") id: String)

    @DELETE("api/odc/{id}")
    suspend fun deleteOdc(@Path("id") id: String)
    @DELETE("api/rasio/{id}")
    suspend fun deleteRasio(@Path("id") id: String)

    @DELETE("api/odp/{id}")
    suspend fun deleteOdp(@Path("id") id: String)

    @POST("api/customers/{id}/isolir")
    suspend fun isolateCustomer(@Path("id") id: String): ApiResponse

    @POST("api/customers/{id}/buka-isolir")
    suspend fun unIsolateCustomer(@Path("id") id: String): ApiResponse

    @DELETE("api/customers/{id}")
    suspend fun deleteCustomer(@Path("id") id: String)

    
    @PUT("api/customers/{id}")
    suspend fun updateCustomer(@Path("id") id: String, @Body customer: com.example.ui.screens.Customer): ApiResponse

    @POST("api/customers")
    suspend fun addCustomer(@Body customer: com.example.ui.screens.Customer): ApiResponse

    @GET("api/customers/{id}/history")
    suspend fun getCustomerHistory(@Path("id") id: String): List<PaymentHistory>


    @GET("api/packages")
    suspend fun getPackages(): List<com.example.ui.screens.InternetPackage>

    @POST("api/packages")
    suspend fun addPackage(@Body pkg: com.example.ui.screens.InternetPackage): ApiResponse

    @DELETE("api/packages/{id}")
    suspend fun deletePackage(@Path("id") id: String)

    @retrofit2.http.PUT("api/packages/{id}")
    suspend fun updatePackage(@Path("id") id: String, @Body pkg: com.example.ui.screens.InternetPackage): ApiResponse

    @POST("api/areas")
    suspend fun addArea(@Body area: com.example.ui.screens.Area): ApiResponse

    @PUT("api/areas/{id}")
    suspend fun updateArea(@Path("id") id: String, @Body area: com.example.ui.screens.Area): ApiResponse

    @POST("api/odc")
    suspend fun addOdc(@Body item: com.example.ui.data.OdcItem): ApiResponse
    @POST("api/rasio")
    suspend fun addRasio(@Body item: com.example.ui.data.RasioItem): ApiResponse

    @POST("api/odp")
    suspend fun addOdp(@Body item: com.example.ui.data.OdpItem): ApiResponse

    @PUT("api/odc/{id}")
    suspend fun updateOdc(@Path("id") id: String, @Body item: com.example.ui.data.OdcItem): ApiResponse
    @PUT("api/rasio/{id}")
    suspend fun updateRasio(@Path("id") id: String, @Body item: com.example.ui.data.RasioItem): ApiResponse

    @PUT("api/odp/{id}")
    suspend fun updateOdp(@Path("id") id: String, @Body item: com.example.ui.data.OdpItem): ApiResponse

    @POST("api/map/coordinates")
    suspend fun updateMapCoordinates(@Body request: MapCoordinatesRequest): ApiResponse

    @GET("api/map/kmz")
    suspend fun getKmzLayers(): List<KmzLayerDto>

    @POST("api/map/kmz")
    suspend fun saveKmzLayer(@Body request: SaveKmzLayerRequest): KmzLayerDto

    @PUT("api/map/kmz/{id}")
    suspend fun updateKmzLayer(@Path("id") id: String, @Body request: UpdateKmzLayerRequest): ApiResponse

    @DELETE("api/map/kmz/{id}")
    suspend fun deleteKmzLayer(@Path("id") id: String): ApiResponse

    @POST("api/inventory")
    suspend fun addInventory(@Body item: com.example.ui.data.InventoryItem): ApiResponse

    @PUT("api/inventory/{id}")
    suspend fun updateInventory(@Path("id") id: String, @Body item: com.example.ui.data.InventoryItem): ApiResponse

    @POST("api/categories")
    suspend fun addCategory(@Body item: com.example.ui.data.CategoryItem): ApiResponse

    @PUT("api/categories/{id}")
    suspend fun updateCategory(@Path("id") id: String, @Body item: com.example.ui.data.CategoryItem): ApiResponse

    @POST("api/stock_history")
    suspend fun addStockHistory(@Body item: Map<String, String>): ApiResponse

    @POST("api/admins")
    suspend fun addAdmin(@Body item: com.example.ui.data.AdminUser): ApiResponse

    @POST("api/admins")
    suspend fun addAdminMap(@Body req: Map<String, String>): ApiResponse

    @PUT("api/admins/{id}")
    suspend fun updateAdminMap(@Path("id") id: String, @Body req: Map<String, String>): ApiResponse

    @PUT("api/admins/{id}")
    suspend fun updateAdmin(@Path("id") id: String, @Body req: Map<String, String>): ApiResponse

    @GET("api/mikrotik/status/{id}")
    suspend fun getMikrotikStatus(@Path("id") id: String): MikrotikStatus

    @GET("api/mikrotik/interfaces/{id}")
    suspend fun getMikrotikInterfaces(@Path("id") id: String): List<MikrotikInterface>

    @GET("api/mikrotik/logs/{id}")
    suspend fun getMikrotikLogs(
        @Path("id") id: String,
        @Query("filter") filter: String? = null
    ): List<MikrotikLog>

    

    @GET("api/mikrotik/profiles/{id}")
    suspend fun getMikrotikProfiles(@Path("id") id: String): List<MikrotikProfile>

    @GET("api/mikrotik/secrets/{id}")
    suspend fun getMikrotikSecrets(@Path("id") id: String): List<com.example.ui.screens.PPPoESecret>

    @GET("api/mikrotik/queues/{id}")
    suspend fun getMikrotikQueues(@Path("id") id: String): List<MikrotikQueue>

    @GET("api/mikrotik/queue-traffic/{id}")
    suspend fun getMikrotikQueueTraffic(
        @Path("id") areaId: String,
        @Query("name") name: String,
        @Query("target") target: String = ""
    ): List<TrafficResponse>

    @GET("api/mikrotik/traffic/{id}")
    suspend fun getMikrotikTraffic(@Path("id") areaId: String, @Query("interface") interfaceName: String): List<TrafficResponse>

    @POST("api/mikrotik/secrets/{id}")
    suspend fun addMikrotikSecret(@Path("id") id: String, @Body request: Map<String, String>): ApiResponse

    @POST("api/mikrotik/secrets/{id}/disable")
    suspend fun disableMikrotikSecret(@Path("id") areaId: String, @Body request: Map<String, String>): ApiResponse
    
    @POST("api/mikrotik/secrets/{id}/enable")
    suspend fun enableMikrotikSecret(@Path("id") areaId: String, @Body request: Map<String, String>): ApiResponse
    
    @POST("api/mikrotik/secrets/{id}/remove-active")
    suspend fun removeActiveMikrotikSecret(@Path("id") areaId: String, @Body request: Map<String, String>): ApiResponse

    @POST("api/mikrotik/secrets/{id}/delete")
    suspend fun deleteMikrotikSecret(@Path("id") areaId: String, @Body request: Map<String, String>): ApiResponse

    // --- RADIUS SERVER (FreeRADIUS SQL + CoA) ---
    @GET("api/radius/config")
    suspend fun getRadiusConfig(): RadiusConfigDto

    @POST("api/radius/config")
    suspend fun saveRadiusConfig(@Body request: RadiusConfigRequest): RadiusConfigSaveResponse

    @POST("api/radius/test")
    suspend fun testRadiusConnection(@Body request: RadiusConfigRequest): RadiusTestResponse

    @GET("api/radius/profiles")
    suspend fun getRadiusProfiles(): List<MikrotikProfile>

    @GET("api/radius/secrets")
    suspend fun getRadiusSecrets(): List<com.example.ui.screens.PPPoESecret>

    @POST("api/radius/secrets")
    suspend fun addRadiusSecret(@Body request: Map<String, String>): ApiResponse

    @POST("api/radius/secrets/disable")
    suspend fun disableRadiusSecret(@Body request: Map<String, String>): ApiResponse

    @POST("api/radius/secrets/enable")
    suspend fun enableRadiusSecret(@Body request: Map<String, String>): ApiResponse

    @POST("api/radius/secrets/delete")
    suspend fun deleteRadiusSecret(@Body request: Map<String, String>): ApiResponse

    @POST("api/radius/secrets/disconnect")
    suspend fun disconnectRadiusSecret(@Body request: Map<String, String>): ApiResponse

    @POST("api/radius/sync-customers")
    suspend fun syncCustomersToRadius(@Body request: RadiusSyncRequest): RadiusSyncResponse



    @GET("api/acs/devices")
    suspend fun getAcsDevices(): List<AcsDevice>
    
    @POST("api/acs/devices/{id}/action")
    suspend fun acsAction(@Path("id") id: String, @Body request: Map<String, String>): ApiResponse

    @POST("api/acs/test")
    suspend fun testAcs(@Body request: Map<String, String>): ApiResponse

    @GET("api/ping")
    suspend fun ping(): PingResponse

    @GET("api/settings")
    suspend fun getAppSettings(): Map<String, String>

    @POST("api/settings")
    suspend fun saveAppSettings(@Body settings: Map<String, String>): ApiResponse

    @POST("api/settings/{key}")
    suspend fun saveAppSetting(@Path("key") key: String, @Body body: Map<String, String>): ApiResponse

    // --- MANAJEMEN TENANT (manage_tenant.sh) ---
    @GET("api/manage-tenant/list")
    suspend fun getTenantsList(): List<TenantItem>

    @POST("api/manage-tenant/add")
    suspend fun createTenant(@Body request: CreateTenantRequest): ManageTenantActionResponse

    @POST("api/manage-tenant/reset-password")
    suspend fun resetTenantPassword(@Body request: ResetPasswordTenantRequest): ManageTenantActionResponse

    @POST("api/manage-tenant/disable")
    suspend fun disableTenant(@Body request: TenantActionRequest): ManageTenantActionResponse

    @POST("api/manage-tenant/enable")
    suspend fun enableTenant(@Body request: TenantActionRequest): ManageTenantActionResponse

    @POST("api/manage-tenant/toggle-demo")
    suspend fun toggleDemoTenant(@Body request: TenantActionRequest): ManageTenantActionResponse

    @GET("api/manage-tenant/stats/{username}")
    suspend fun getTenantStats(@Path("username") username: String): TenantStatsResponse

    @POST("api/manage-tenant/backup")
    suspend fun backupTenantDatabase(@Body request: BackupTenantRequest): ManageTenantActionResponse

    @POST("api/manage-tenant/restore")
    suspend fun restoreTenantDatabase(@Body request: RestoreTenantRequest): ManageTenantActionResponse

    @POST("api/manage-tenant/update-db")
    suspend fun updateTenantDatabases(@Body request: UpdateDbRequest): ManageTenantActionResponse

    @POST("api/manage-tenant/delete")
    suspend fun deleteTenant(@Body request: DeleteTenantRequest): ManageTenantActionResponse

    @GET("api/manage-tenant/broadcast")
    suspend fun getGlobalBroadcasts(): List<GlobalAnnouncement>

    @POST("api/manage-tenant/broadcast")
    suspend fun sendGlobalBroadcast(@Body request: BroadcastRequest): ManageTenantActionResponse

    @DELETE("api/manage-tenant/broadcast/{id}")
    suspend fun deleteGlobalBroadcast(@Path("id") id: String): ManageTenantActionResponse
}

@kotlinx.serialization.Serializable
data class PengeluaranItem(
    val category: String,
    val amount: Long = 0,
    val description: String = "",
    val updated_at: String = ""
)

@kotlinx.serialization.Serializable
data class PengeluaranRequest(
    val category: String,
    val amount: Long,
    val description: String
)

data class PaymentHistory(
    val id: String,
    val type: String,
    val amount: String,
    val description: String,
    @com.squareup.moshi.Json(name = "created_at") val createdAt: String? = null
)

data class SyncResponse(
    val customers: List<CustomerSyncItem> = emptyList(),
    val tagihan: List<TagihanSyncItem> = emptyList(),
    val routerStatus: List<RouterStatusSyncItem> = emptyList(),
    val gangguan: List<com.example.ui.data.local.GangguanEntity>? = null
)

data class CustomerSyncItem(
    val id: String = "",
    val name: String? = null,
    val phone: String? = null,
    val area: String? = null,
    val address: String? = null,
    val alamat: String? = null,
    val username: String? = null,
    val billingDate: String? = null,
    val status: String? = null,
    val price: String? = null,
    val discount: String? = null,
    val register_date: String? = null,
    val isolate_date: String? = null,
    val package_name: String? = null,
    val pppoe_secret: String? = null,
    val odp_id: String? = null,
    val odp_port: String? = null,
    val additionalCost1: String? = null,
    val additionalCost2: String? = null,
    @com.squareup.moshi.Json(name = "additional_cost1") val additional_cost1: String? = null,
    @com.squareup.moshi.Json(name = "additional_cost2") val additional_cost2: String? = null,
    val additionalCostDesc1: String? = null,
    val additionalCostDesc2: String? = null,
    @com.squareup.moshi.Json(name = "additional_cost_desc1") val additional_cost_desc1: String? = null,
    @com.squareup.moshi.Json(name = "additional_cost_desc2") val additional_cost_desc2: String? = null,
    @com.squareup.moshi.Json(name = "sn_modem") val sn_modem: String? = null,
    @com.squareup.moshi.Json(name = "serial_number") val serial_number: String? = null,
    val latitude: String? = null,
    val longitude: String? = null,
    val connection_type: String? = null,
    val connectionType: String? = null,
    val static_ip: String? = null,
    val staticIp: String? = null
) {
    fun getEffectiveCost1(): String? = additionalCost1?.takeIf { it.isNotBlank() } ?: additional_cost1?.takeIf { it.isNotBlank() }
    fun getEffectiveCost2(): String? = additionalCost2?.takeIf { it.isNotBlank() } ?: additional_cost2?.takeIf { it.isNotBlank() }
    fun getEffectiveDesc1(): String? = additionalCostDesc1?.takeIf { it.isNotBlank() } ?: additional_cost_desc1?.takeIf { it.isNotBlank() }
    fun getEffectiveDesc2(): String? = additionalCostDesc2?.takeIf { it.isNotBlank() } ?: additional_cost_desc2?.takeIf { it.isNotBlank() }
    fun getEffectiveSnModem(): String? = sn_modem?.takeIf { it.isNotBlank() } ?: serial_number?.takeIf { it.isNotBlank() }
    fun getEffectiveConnectionType(): String = (connection_type?.takeIf { it.isNotBlank() } ?: connectionType?.takeIf { it.isNotBlank() } ?: "PPPOE").uppercase()
    fun getEffectiveStaticIp(): String? = static_ip?.takeIf { it.isNotBlank() } ?: staticIp?.takeIf { it.isNotBlank() }
}

data class TagihanSyncItem(
    val id: String = "",
    val customer_id: String? = null,
    val bulan: String? = null,
    val tahun: Int? = null,
    val amount: String? = null,
    val status: String? = null,
    val admin_name: String? = null,
    val created_at: String? = null
)

data class RouterStatusSyncItem(
    val id: String = "",
    val area_id: String? = null,
    val area_name: String? = null,
    val cpu_load: String? = null,
    val uptime: String? = null,
    val active_pppoe: String? = null,
    val offline_pppoe: String? = null,
    val status: String? = null,
    val updated_at: String? = null
)

data class PingResponse(val status: String)

@kotlinx.serialization.Serializable
data class MikrotikLog(
    val id: String = "",
    val time: String = "",
    val topics: String = "",
    val message: String = ""
)

@kotlinx.serialization.Serializable
data class TenantItem(
    val id: Int = 0,
    val name: String = "",
    val username: String = "",
    val password: String? = "",
    val db_name: String = "",
    val role: String = "SUPER_ADMIN",
    val status: String = "ACTIVE",
    val is_demo: Int = 0,
    val created_at: String? = null,
    val db_exists: String? = "✅ Ada",
    val total_customers: String? = "0",
    val total_users: String? = "0"
)

@kotlinx.serialization.Serializable
data class TenantStatsResponse(
    val name: String = "",
    val username: String = "",
    val db_name: String = "",
    val status: String = "ACTIVE",
    val is_demo: Int = 0,
    val created_at: String? = null,
    val total_customers: Int = 0,
    val total_areas: Int = 0,
    val total_transactions: Int = 0,
    val total_invoices: Int = 0,
    val total_users: Int = 0
)

@kotlinx.serialization.Serializable
data class CreateTenantRequest(
    val db_name: String,
    val name: String,
    val username: String,
    val password: String,
    val is_demo: Boolean = false
)

@kotlinx.serialization.Serializable
data class ResetPasswordTenantRequest(
    val username: String,
    val new_password: String
)

@kotlinx.serialization.Serializable
data class TenantActionRequest(
    val username: String
)

@kotlinx.serialization.Serializable
data class DeleteTenantRequest(
    val username: String,
    val confirmation: String
)

@kotlinx.serialization.Serializable
data class BackupTenantRequest(
    val db_name: String
)

@kotlinx.serialization.Serializable
data class RestoreTenantRequest(
    val db_name: String,
    val sql_path: String
)

@kotlinx.serialization.Serializable
data class UpdateDbRequest(
    val target: String = "all"
)

@kotlinx.serialization.Serializable
data class ManageTenantActionResponse(
    val success: Boolean = true,
    val message: String = "",
    val details: String? = null
)

@kotlinx.serialization.Serializable
data class GlobalAnnouncement(
    val id: String = "",
    val title: String = "PENGUMUMAN PUSAT",
    val message: String = "",
    val priority: String = "PENTING",
    val author: String = "akbar2026",
    val created_at: String? = null
)

@kotlinx.serialization.Serializable
data class BroadcastRequest(
    val message: String,
    val priority: String = "PENTING",
    val title: String = "PENGUMUMAN PUSAT (MASTER)"
)

@kotlinx.serialization.Serializable
data class MapCoordinatesRequest(
    val entityType: String,
    val id: String,
    val latitude: String,
    val longitude: String
)

data class KmzLayerDto(
    val id: String = "",
    val name: String = "",
    val fileName: String = "",
    val featuresJson: String = "[]",
    val featureCount: Int = 0,
    val isVisible: Boolean = true,
    val createdAt: String = ""
)

data class SaveKmzLayerRequest(
    val name: String,
    val fileName: String,
    val featuresJson: String,
    val featureCount: Int,
    val isVisible: Boolean = true
)

data class UpdateKmzLayerRequest(
    val name: String? = null,
    val isVisible: Boolean? = null
)

data class RadiusConfigDto(
    val enabled: Boolean = false,
    val mode: String = "mikrotik", // "mikrotik", "radius", "both"
    val useSameDb: Boolean = true,
    val dbHost: String = "127.0.0.1",
    val dbPort: Int = 3306,
    val dbUser: String = "radius",
    val dbName: String = "radius",
    val dbPassword: String = "",
    val isolirMethod: String = "reject", // "reject", "group"
    val isolirGroup: String = "ISOLIR",
    val coaEnabled: Boolean = true,
    val coaPort: Int = 3799,
    val coaSecret: String = "",
    val autoSyncCustomer: Boolean = true,
    val hasDbPassword: Boolean = false,
    val hasCoaSecret: Boolean = false
)

data class RadiusConfigRequest(
    val enabled: Boolean,
    val mode: String,
    val useSameDb: Boolean,
    val dbHost: String,
    val dbPort: Int,
    val dbUser: String,
    val dbName: String,
    val dbPassword: String? = null,
    val isolirMethod: String,
    val isolirGroup: String,
    val coaEnabled: Boolean,
    val coaPort: Int,
    val coaSecret: String? = null,
    val autoSyncCustomer: Boolean
)

data class RadiusConfigSaveResponse(
    val success: Boolean = true,
    val message: String = "",
    val config: RadiusConfigDto? = null
)

data class RadiusTestResponse(
    val connected: Boolean = false,
    val target: String = "",
    val tablesFound: List<String> = emptyList(),
    val missingTables: List<String> = emptyList(),
    val totalSecrets: Int = 0,
    val activeSessions: Int = 0,
    val disabledSecrets: Int = 0,
    val message: String = "",
    val error: String? = null
)

data class RadiusSyncRequest(
    val defaultPassword: String = "123456",
    val overwriteExisting: Boolean = false
)

data class RadiusSyncResponse(
    val success: Boolean = true,
    val totalCustomers: Int = 0,
    val created: Int = 0,
    val updated: Int = 0,
    val skipped: Int = 0,
    val isolated: Int = 0,
    val message: String = ""
)



