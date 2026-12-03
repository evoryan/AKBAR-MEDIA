package com.example.ui.navigation

import kotlinx.serialization.Serializable

@Serializable
object SplashRoute

@Serializable
object LoginRoute

@Serializable
object DashboardRoute

@Serializable
object CustomersRoute

@Serializable
data class BillingRoute(val initialTab: Int = 0)

@Serializable
object MikrotikRoute

@Serializable
data class AcsRoute(val searchQuery: String = "")

@Serializable
data class ManageSecretsRoute(val areaId: String, val initialFilter: String = "ALL")

@Serializable
object AddCustomerRoute

@Serializable
data class EditCustomerRoute(val customerId: String)

@Serializable
data class CustomerDetailRoute(val customerId: String)

@Serializable
data class PaymentRoute(val customerId: String, val initialMonth: String? = null)

@Serializable
data class PaymentSuccessRoute(
    val customerId: String, 
    val totalAmount: String, 
    val months: String,
    val status: String = "LUNAS"
)

@Serializable
object PackagesRoute

@Serializable
object AreaRoute

@Serializable
object QueueRoute

@Serializable
object BotWaRoute

@Serializable
object PembukuanRoute

@Serializable
object UangDiAdminRoute

@Serializable
data class PembayaranByAdminRoute(
    val adminName: String? = null,
    val fromCollector: Boolean = false
)

@Serializable
data class SemuaPembukuanRoute(val initialType: String = "")

@Serializable
object RangkumanRoute

@Serializable
data class MutasiPembukuanRoute(
    val initialMonth: String = "",
    val initialYear: String = ""
)

@Serializable
object StockBarangRoute

@Serializable
object InventoryRoute

@Serializable
object KategoriRoute

@Serializable
object HistoryStockRoute

@Serializable
object SettingRoute

@Serializable
object UpdateEmailRoute

@Serializable
object UpdateProfilRoute

@Serializable
object GantiPasswordRoute

@Serializable
object GantiPinRoute

@Serializable
object DaftarAdminRoute

@Serializable
object OdcRoute

@Serializable
object OdpRoute

@Serializable
object GatewayPaymentRoute

@Serializable
object CompanySettingsRoute

@Serializable
object BackupRestoreRoute

@Serializable
object InvoiceSettingsRoute

@Serializable
object JaringanRoute
@Serializable
object RasioRoute
@Serializable
object ProfileRoute
@Serializable
object GangguanRoute
@Serializable
object NocDashboardRoute
@Serializable
object InfoTenantRoute
@Serializable
object SinkronisasiRoute
@Serializable
object CollectorDashboardRoute
@Serializable
object ManageTenantRoute
@Serializable
object MapRoute
@Serializable
object CloudNetworkRoute
@Serializable
object TopologyRoute
@Serializable
object WifiAnalyzerRoute
@Serializable
object AttenuationCalculatorRoute

@Serializable
object RadiusSettingsRoute