package com.example.ui.data.remote

import com.example.createPlatformHttpClient
import com.example.ui.data.SettingsManager
import com.example.ui.data.UserSession
import io.ktor.client.HttpClient
import io.ktor.client.call.body
import io.ktor.client.request.HttpRequestBuilder
import io.ktor.client.request.delete
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.request.post
import io.ktor.client.request.put
import io.ktor.client.request.setBody
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.contentType
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull

/**
 * Multiplatform Ktor REST API Client connecting Android and iOS to the existing VPS backend (`server.js`).
 * Automatically attaches `Authorization: Bearer <token>` and `X-DB-Name: <tenant_db>` headers.
 */
object KmpApiClient {
    private val httpClient: HttpClient by lazy { createPlatformHttpClient() }
    private val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        encodeDefaults = true
        coerceInputValues = true
    }

    private fun baseUrl(): String = SettingsManager.apiBaseUrl.trimEnd('/')

    private fun HttpRequestBuilder.applyTenantHeaders(overrideDbName: String? = null) {
        val token = UserSession.getActiveToken()
        if (!token.isNullOrBlank()) {
            header("Authorization", "Bearer $token")
        }
        val dbName = overrideDbName ?: UserSession.getActiveDbName()
        if (dbName.isNotBlank()) {
            header("X-DB-Name", dbName)
        }
    }

    suspend fun login(username: String, password: String, customBaseUrl: String? = null): LoginResponse {
        val targetBase = (customBaseUrl ?: baseUrl()).trimEnd('/')
        val responseText = httpClient.post("$targetBase/api/login") {
            contentType(ContentType.Application.Json)
            setBody(LoginRequest(username = username.trim(), password = password))
        }.bodyAsText()
        return json.decodeFromString<LoginResponse>(responseText)
    }

    suspend fun fetchSettingsMap(overrideDbName: String? = null): Map<String, String> {
        val responseText = httpClient.get("${baseUrl()}/api/settings") {
            applyTenantHeaders(overrideDbName)
        }.bodyAsText()
        val root = json.parseToJsonElement(responseText)
        val result = mutableMapOf<String, String>()
        when (root) {
            is JsonObject -> {
                val dataObj = (root["data"] as? JsonObject) ?: (root["settings"] as? JsonObject) ?: root
                dataObj.forEach { (k, v) ->
                    when (v) {
                        is JsonPrimitive -> v.contentOrNull?.let { result[k] = it }
                        else -> result[k] = v.toString()
                    }
                }
            }
            is JsonArray -> {
                root.forEach { item ->
                    if (item is JsonObject) {
                        val key = item["setting_key"]?.jsonPrimitive?.contentOrNull
                            ?: item["key"]?.jsonPrimitive?.contentOrNull
                        val value = item["setting_value"]?.jsonPrimitive?.contentOrNull
                            ?: item["value"]?.jsonPrimitive?.contentOrNull
                        if (!key.isNullOrBlank() && value != null) {
                            result[key] = value
                        }
                    }
                }
            }
            else -> {}
        }
        return result
    }

    suspend fun saveSettingsMap(settings: Map<String, String>, overrideDbName: String? = null): Boolean {
        return try {
            httpClient.post("${baseUrl()}/api/settings") {
                applyTenantHeaders(overrideDbName)
                contentType(ContentType.Application.Json)
                setBody(settings)
            }
            true
        } catch (_: Exception) {
            false
        }
    }

    suspend fun broadcastGlobalAnnouncementsToAllTenants(globalAnnouncementsJson: String): Boolean {
        return try {
            val payload = mapOf("global_announcements" to globalAnnouncementsJson)
            saveSettingsMap(payload)
            val tenants = fetchTenants()
            tenants.forEach { t ->
                if (t.dbName.isNotBlank()) {
                    saveSettingsMap(payload, overrideDbName = t.dbName)
                }
            }
            true
        } catch (_: Exception) {
            false
        }
    }

    suspend fun fetchCustomers(): List<CustomerDto> {
        return try {
            val text = httpClient.get("${baseUrl()}/api/customers") {
                applyTenantHeaders()
            }.bodyAsText()
            val elem = json.parseToJsonElement(text)
            val arr = when (elem) {
                is JsonArray -> elem
                is JsonObject -> elem["data"]?.jsonArray ?: elem["customers"]?.jsonArray ?: JsonArray(emptyList())
                else -> JsonArray(emptyList())
            }
            arr.mapNotNull { item ->
                val obj = item as? JsonObject ?: return@mapNotNull null
                CustomerDto(
                    id = obj["id"]?.jsonPrimitive?.contentOrNull ?: "",
                    name = obj["name"]?.jsonPrimitive?.contentOrNull ?: obj["nama"]?.jsonPrimitive?.contentOrNull ?: "",
                    phone = obj["phone"]?.jsonPrimitive?.contentOrNull ?: obj["no_hp"]?.jsonPrimitive?.contentOrNull ?: "",
                    address = obj["address"]?.jsonPrimitive?.contentOrNull ?: obj["alamat"]?.jsonPrimitive?.contentOrNull ?: "",
                    area = obj["area"]?.jsonPrimitive?.contentOrNull ?: "",
                    packageName = obj["package_name"]?.jsonPrimitive?.contentOrNull ?: obj["paket"]?.jsonPrimitive?.contentOrNull ?: "",
                    price = obj["price"]?.jsonPrimitive?.contentOrNull ?: obj["harga"]?.jsonPrimitive?.contentOrNull ?: "0",
                    discount = obj["discount"]?.jsonPrimitive?.contentOrNull ?: "0",
                    status = obj["status"]?.jsonPrimitive?.contentOrNull ?: "Belum Bayar",
                    pppoeUser = obj["pppoe_user"]?.jsonPrimitive?.contentOrNull ?: obj["secret"]?.jsonPrimitive?.contentOrNull ?: "",
                    connectionType = obj["connection_type"]?.jsonPrimitive?.contentOrNull ?: "PPPOE",
                    staticIp = obj["static_ip"]?.jsonPrimitive?.contentOrNull ?: "",
                    snModem = obj["sn_modem"]?.jsonPrimitive?.contentOrNull ?: "",
                    registerDate = obj["register_date"]?.jsonPrimitive?.contentOrNull ?: "",
                    billingDate = obj["billing_date"]?.jsonPrimitive?.contentOrNull ?: "",
                    isolateDate = obj["isolate_date"]?.jsonPrimitive?.contentOrNull ?: "",
                    odpId = obj["odp_id"]?.jsonPrimitive?.contentOrNull ?: "",
                    odpPort = obj["odp_port"]?.jsonPrimitive?.contentOrNull ?: "",
                    latitude = obj["latitude"]?.jsonPrimitive?.contentOrNull ?: "",
                    longitude = obj["longitude"]?.jsonPrimitive?.contentOrNull ?: "",
                    additionalCost1 = obj["additional_cost_1"]?.jsonPrimitive?.contentOrNull ?: "0",
                    additionalDesc1 = obj["additional_desc_1"]?.jsonPrimitive?.contentOrNull ?: "",
                    additionalCost2 = obj["additional_cost_2"]?.jsonPrimitive?.contentOrNull ?: "0",
                    additionalDesc2 = obj["additional_desc_2"]?.jsonPrimitive?.contentOrNull ?: ""
                )
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    suspend fun saveCustomer(customer: CustomerDto, isEdit: Boolean): Boolean {
        return try {
            val url = if (isEdit && customer.id.isNotBlank()) {
                "${baseUrl()}/api/customers/${customer.id}"
            } else {
                "${baseUrl()}/api/customers"
            }
            if (isEdit && customer.id.isNotBlank()) {
                httpClient.put(url) {
                    applyTenantHeaders()
                    contentType(ContentType.Application.Json)
                    setBody(customer)
                }
            } else {
                httpClient.post(url) {
                    applyTenantHeaders()
                    contentType(ContentType.Application.Json)
                    setBody(customer)
                }
            }
            true
        } catch (_: Exception) {
            false
        }
    }

    suspend fun updateMapCoordinates(request: MapCoordinatesRequest): Boolean {
        return try {
            httpClient.post("${baseUrl()}/api/map/coordinates") {
                applyTenantHeaders()
                contentType(ContentType.Application.Json)
                setBody(request)
            }
            true
        } catch (_: Exception) {
            false
        }
    }

    suspend fun payCustomerBilling(customerId: String, amount: String, method: String = "Tunai / Cash"): Boolean {
        return try {
            httpClient.post("${baseUrl()}/api/billing/pay") {
                applyTenantHeaders()
                contentType(ContentType.Application.Json)
                setBody(mapOf("customer_id" to customerId, "amount" to amount, "payment_method" to method))
            }
            true
        } catch (_: Exception) {
            false
        }
    }

    suspend fun fetchTenants(): List<TenantDto> {
        return try {
            val text = httpClient.get("${baseUrl()}/api/tenants") {
                applyTenantHeaders()
            }.bodyAsText()
            val elem = json.parseToJsonElement(text)
            val arr = when (elem) {
                is JsonArray -> elem
                is JsonObject -> elem["data"]?.jsonArray ?: elem["tenants"]?.jsonArray ?: JsonArray(emptyList())
                else -> JsonArray(emptyList())
            }
            arr.mapNotNull { item ->
                val obj = item as? JsonObject ?: return@mapNotNull null
                TenantDto(
                    id = obj["id"]?.jsonPrimitive?.intOrNull ?: 0,
                    username = obj["username"]?.jsonPrimitive?.contentOrNull ?: "",
                    dbName = obj["db_name"]?.jsonPrimitive?.contentOrNull ?: "",
                    companyName = obj["company_name"]?.jsonPrimitive?.contentOrNull ?: "",
                    status = obj["status"]?.jsonPrimitive?.contentOrNull ?: "ACTIVE",
                    expiredDate = obj["expired_date"]?.jsonPrimitive?.contentOrNull ?: "",
                    maxCustomers = obj["max_customers"]?.jsonPrimitive?.intOrNull ?: 1000
                )
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    suspend fun fetchAreas(): List<AreaDto> {
        return try {
            val text = httpClient.get("${baseUrl()}/api/areas") {
                applyTenantHeaders()
            }.bodyAsText()
            val elem = json.parseToJsonElement(text)
            val arr = when (elem) {
                is JsonArray -> elem
                is JsonObject -> elem["data"]?.jsonArray ?: elem["areas"]?.jsonArray ?: JsonArray(emptyList())
                else -> JsonArray(emptyList())
            }
            arr.mapNotNull { item ->
                val obj = item as? JsonObject ?: return@mapNotNull null
                AreaDto(
                    id = obj["id"]?.jsonPrimitive?.contentOrNull ?: "",
                    name = obj["name"]?.jsonPrimitive?.contentOrNull ?: "",
                    routerIp = obj["router_ip"]?.jsonPrimitive?.contentOrNull ?: "",
                    routerPort = obj["router_port"]?.jsonPrimitive?.contentOrNull ?: "8728",
                    routerUser = obj["router_user"]?.jsonPrimitive?.contentOrNull ?: "",
                    authMode = obj["auth_mode"]?.jsonPrimitive?.contentOrNull ?: "MIKROTIK"
                )
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    suspend fun fetchPackages(): List<PackageDto> {
        return try {
            val text = httpClient.get("${baseUrl()}/api/packages") {
                applyTenantHeaders()
            }.bodyAsText()
            val elem = json.parseToJsonElement(text)
            val arr = when (elem) {
                is JsonArray -> elem
                is JsonObject -> elem["data"]?.jsonArray ?: elem["packages"]?.jsonArray ?: JsonArray(emptyList())
                else -> JsonArray(emptyList())
            }
            arr.mapNotNull { item ->
                val obj = item as? JsonObject ?: return@mapNotNull null
                PackageDto(
                    id = obj["id"]?.jsonPrimitive?.contentOrNull ?: "",
                    name = obj["name"]?.jsonPrimitive?.contentOrNull ?: "",
                    price = obj["price"]?.jsonPrimitive?.contentOrNull ?: "0",
                    speed = obj["speed"]?.jsonPrimitive?.contentOrNull ?: "",
                    profile = obj["profile"]?.jsonPrimitive?.contentOrNull ?: ""
                )
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    suspend fun fetchMikrotikQueues(): List<MikrotikQueueDto> {
        return try {
            val text = httpClient.get("${baseUrl()}/api/mikrotik/queues") {
                applyTenantHeaders()
            }.bodyAsText()
            val elem = json.parseToJsonElement(text)
            val arr = when (elem) {
                is JsonArray -> elem
                is JsonObject -> elem["data"]?.jsonArray ?: elem["queues"]?.jsonArray ?: JsonArray(emptyList())
                else -> JsonArray(emptyList())
            }
            arr.mapNotNull { item ->
                val obj = item as? JsonObject ?: return@mapNotNull null
                MikrotikQueueDto(
                    id = obj[".id"]?.jsonPrimitive?.contentOrNull ?: obj["id"]?.jsonPrimitive?.contentOrNull ?: "",
                    name = obj["name"]?.jsonPrimitive?.contentOrNull ?: "",
                    target = obj["target"]?.jsonPrimitive?.contentOrNull ?: "",
                    maxLimit = obj["max-limit"]?.jsonPrimitive?.contentOrNull ?: obj["max_limit"]?.jsonPrimitive?.contentOrNull ?: "",
                    comment = obj["comment"]?.jsonPrimitive?.contentOrNull ?: "",
                    disabled = obj["disabled"]?.jsonPrimitive?.booleanOrNull ?: false,
                    areaName = obj["area_name"]?.jsonPrimitive?.contentOrNull ?: ""
                )
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    suspend fun fetchPembukuan(): List<PembukuanDto> {
        return try {
            val text = httpClient.get("${baseUrl()}/api/pembukuan") {
                applyTenantHeaders()
            }.bodyAsText()
            val elem = json.parseToJsonElement(text)
            val arr = when (elem) {
                is JsonArray -> elem
                is JsonObject -> elem["data"]?.jsonArray ?: JsonArray(emptyList())
                else -> JsonArray(emptyList())
            }
            arr.mapNotNull { item ->
                val obj = item as? JsonObject ?: return@mapNotNull null
                PembukuanDto(
                    id = obj["id"]?.jsonPrimitive?.contentOrNull ?: "",
                    title = obj["title"]?.jsonPrimitive?.contentOrNull ?: obj["keterangan"]?.jsonPrimitive?.contentOrNull ?: "",
                    category = obj["category"]?.jsonPrimitive?.contentOrNull ?: obj["jenis"]?.jsonPrimitive?.contentOrNull ?: "PEMASUKAN",
                    amount = obj["amount"]?.jsonPrimitive?.longOrNull ?: obj["nominal"]?.jsonPrimitive?.longOrNull ?: 0L,
                    date = obj["date"]?.jsonPrimitive?.contentOrNull ?: obj["tanggal"]?.jsonPrimitive?.contentOrNull ?: "",
                    admin = obj["admin"]?.jsonPrimitive?.contentOrNull ?: "Admin"
                )
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    suspend fun fetchTroubleTickets(): List<TroubleTicketDto> {
        return try {
            val text = httpClient.get("${baseUrl()}/api/tickets") {
                applyTenantHeaders()
            }.bodyAsText()
            val elem = json.parseToJsonElement(text)
            val arr = when (elem) {
                is JsonArray -> elem
                is JsonObject -> elem["data"]?.jsonArray ?: JsonArray(emptyList())
                else -> JsonArray(emptyList())
            }
            arr.mapNotNull { item ->
                val obj = item as? JsonObject ?: return@mapNotNull null
                TroubleTicketDto(
                    id = obj["id"]?.jsonPrimitive?.contentOrNull ?: "",
                    customerName = obj["customer_name"]?.jsonPrimitive?.contentOrNull ?: "",
                    address = obj["address"]?.jsonPrimitive?.contentOrNull ?: "",
                    description = obj["description"]?.jsonPrimitive?.contentOrNull ?: "",
                    status = obj["status"]?.jsonPrimitive?.contentOrNull ?: "OPEN",
                    priority = obj["priority"]?.jsonPrimitive?.contentOrNull ?: "NORMAL",
                    technician = obj["technician"]?.jsonPrimitive?.contentOrNull ?: ""
                )
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    suspend fun fetchOdcOdpNodes(): List<OdcOdpNodeDto> {
        return try {
            val text = httpClient.get("${baseUrl()}/api/odp") {
                applyTenantHeaders()
            }.bodyAsText()
            val elem = json.parseToJsonElement(text)
            val arr = when (elem) {
                is JsonArray -> elem
                is JsonObject -> elem["data"]?.jsonArray ?: JsonArray(emptyList())
                else -> JsonArray(emptyList())
            }
            arr.mapNotNull { item ->
                val obj = item as? JsonObject ?: return@mapNotNull null
                OdcOdpNodeDto(
                    id = obj["id"]?.jsonPrimitive?.contentOrNull ?: "",
                    name = obj["name"]?.jsonPrimitive?.contentOrNull ?: "",
                    type = obj["type"]?.jsonPrimitive?.contentOrNull ?: "ODP",
                    capacity = obj["capacity"]?.jsonPrimitive?.intOrNull ?: 8,
                    used = obj["used"]?.jsonPrimitive?.intOrNull ?: 0,
                    latitude = obj["latitude"]?.jsonPrimitive?.contentOrNull ?: "",
                    longitude = obj["longitude"]?.jsonPrimitive?.contentOrNull ?: "",
                    address = obj["address"]?.jsonPrimitive?.contentOrNull ?: ""
                )
            }
        } catch (_: Exception) {
            emptyList()
        }
    }
}
