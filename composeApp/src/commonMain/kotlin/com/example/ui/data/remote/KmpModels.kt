package com.example.ui.data.remote

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
data class LoginRequest(
    val username: String,
    val password: String
)

@Serializable
data class LoginResponse(
    val success: Boolean = false,
    val message: String? = null,
    val token: String? = null,
    val username: String? = null,
    val role: String? = null,
    @SerialName("db_name") val db_name: String? = null,
    @SerialName("allowed_areas") val allowed_areas: String? = null,
    @SerialName("allowed_menus") val allowed_menus: String? = null
)

@Serializable
data class GlobalAnnouncement(
    val id: String = "",
    val title: String = "",
    val message: String = "",
    val timestamp: String = "",
    val priority: String = "HIGH",
    val author: String = "Master Panel"
)

@Serializable
data class SavedTenantAccount(
    val id: String = "",
    val name: String = "",
    val username: String = "",
    val password: String? = null,
    val token: String = "",
    val role: String = "ADMIN",
    val dbName: String = "app_db",
    val vpsUrl: String = "https://amg.akbarmediagroup.my.id",
    val allowedAreas: String = "",
    val allowedMenus: String = ""
)

@Serializable
data class CustomerDto(
    val id: String = "",
    val name: String = "",
    val phone: String = "",
    val address: String = "",
    val area: String = "",
    @SerialName("package_name") val packageName: String = "",
    val price: String = "0",
    val discount: String = "0",
    val status: String = "Belum Bayar",
    @SerialName("pppoe_user") val pppoeUser: String = "",
    @SerialName("connection_type") val connectionType: String = "PPPOE",
    @SerialName("static_ip") val staticIp: String = "",
    @SerialName("sn_modem") val snModem: String = "",
    @SerialName("register_date") val registerDate: String = "",
    @SerialName("billing_date") val billingDate: String = "",
    @SerialName("isolate_date") val isolateDate: String = "",
    @SerialName("odp_id") val odpId: String = "",
    @SerialName("odp_port") val odpPort: String = "",
    val latitude: String = "",
    val longitude: String = "",
    @SerialName("additional_cost_1") val additionalCost1: String = "0",
    @SerialName("additional_desc_1") val additionalDesc1: String = "",
    @SerialName("additional_cost_2") val additionalCost2: String = "0",
    @SerialName("additional_desc_2") val additionalDesc2: String = ""
)

@Serializable
data class MapCoordinatesRequest(
    @SerialName("entity_type") val entityType: String = "CUSTOMER",
    val id: String = "",
    val latitude: String = "",
    val longitude: String = ""
)

@Serializable
data class GenericApiResponse(
    val success: Boolean = false,
    val message: String? = null,
    val error: String? = null
)

@Serializable
data class TenantDto(
    val id: Int = 0,
    val username: String = "",
    @SerialName("db_name") val dbName: String = "",
    @SerialName("company_name") val companyName: String = "",
    val status: String = "ACTIVE",
    @SerialName("expired_date") val expiredDate: String = "",
    @SerialName("max_customers") val maxCustomers: Int = 1000,
    val password: String? = null
)

@Serializable
data class AreaDto(
    val id: String = "",
    val name: String = "",
    @SerialName("router_ip") val routerIp: String = "",
    @SerialName("router_port") val routerPort: String = "8728",
    @SerialName("router_user") val routerUser: String = "",
    @SerialName("router_pass") val routerPass: String = "",
    @SerialName("auth_mode") val authMode: String = "MIKROTIK"
)

@Serializable
data class PackageDto(
    val id: String = "",
    val name: String = "",
    val price: String = "0",
    val speed: String = "",
    val profile: String = ""
)

@Serializable
data class MikrotikQueueDto(
    val id: String = "",
    val name: String = "",
    val target: String = "",
    @SerialName("max_limit") val maxLimit: String = "",
    val comment: String = "",
    val disabled: Boolean = false,
    @SerialName("area_name") val areaName: String = ""
)

@Serializable
data class PembukuanDto(
    val id: String = "",
    val title: String = "",
    val category: String = "PEMASUKAN",
    val amount: Long = 0L,
    val date: String = "",
    val admin: String = "",
    val note: String = ""
)

@Serializable
data class TroubleTicketDto(
    val id: String = "",
    @SerialName("customer_name") val customerName: String = "",
    val address: String = "",
    val description: String = "",
    val status: String = "OPEN",
    val priority: String = "NORMAL",
    val technician: String = "",
    @SerialName("created_at") val createdAt: String = ""
)

@Serializable
data class OdcOdpNodeDto(
    val id: String = "",
    val name: String = "",
    val type: String = "ODP",
    val capacity: Int = 8,
    val used: Int = 0,
    val latitude: String = "",
    val longitude: String = "",
    val address: String = ""
)
