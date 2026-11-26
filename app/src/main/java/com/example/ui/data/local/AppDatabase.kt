package com.example.ui.data.local

import android.content.Context
import androidx.room.*
import kotlinx.coroutines.flow.Flow

@Entity(tableName = "pelanggan")
data class PelangganEntity(
    @PrimaryKey val id: Int,
    val name: String,
    val phone: String,
    val area: String,
    val address: String? = null,
    val alamat: String? = null,
    val username: String,
    val billingDate: String,
    val status: String,
    val price: String,
    val discount: String,
    val register_date: String? = null,
    val isolate_date: String? = null,
    val package_name: String? = null,
    val pppoe_secret: String? = null,
    val odp_id: Int? = null,
    val odp_port: String? = null,
    val additionalCost1: String? = null,
    val additionalCost2: String? = null,
    val additionalCostDesc1: String? = null,
    val additionalCostDesc2: String? = null,
    val sn_modem: String? = null,
    val latitude: String? = null,
    val longitude: String? = null,
    val connection_type: String? = "PPPOE",
    val static_ip: String? = null
) {
    fun getTotalBillAmount(): Long {
        val base = com.example.ui.util.InvoiceGenerator.parseInvoiceAmount(price)
        val disc = com.example.ui.util.InvoiceGenerator.parseInvoiceAmount(discount)
        val add1 = com.example.ui.util.InvoiceGenerator.parseInvoiceAmount(additionalCost1)
        val add2 = com.example.ui.util.InvoiceGenerator.parseInvoiceAmount(additionalCost2)
        return (base - disc + add1 + add2).coerceAtLeast(0L)
    }

    fun getFormattedTotalBill(): String {
        val formatter = java.text.NumberFormat.getNumberInstance(java.util.Locale.forLanguageTag("id-ID"))
        return "Rp. ${formatter.format(getTotalBillAmount())}"
    }

    fun toCustomer(): com.example.ui.screens.Customer {
        val resolvedAddress = address?.takeIf { it.isNotBlank() } ?: alamat
        return com.example.ui.screens.Customer(
            id = id.toString(),
            name = name,
            phone = phone,
            area = area,
            address = resolvedAddress,
            alamat = resolvedAddress,
            username = username,
            billingDate = billingDate,
            status = status,
            price = price,
            discount = discount,
            registerDate = register_date,
            isolateDate = isolate_date,
            packageName = package_name,
            additionalCost1 = additionalCost1,
            additionalCost2 = additionalCost2,
            additional_cost1 = additionalCost1,
            additional_cost2 = additionalCost2,
            additionalCostDesc1 = additionalCostDesc1,
            additionalCostDesc2 = additionalCostDesc2,
            additional_cost_desc1 = additionalCostDesc1,
            additional_cost_desc2 = additionalCostDesc2,
            pppoeSecret = pppoe_secret,
            odpId = odp_id?.toString(),
            odpPort = odp_port,
            snModem = sn_modem,
            latitude = latitude,
            longitude = longitude,
            connectionType = connection_type,
            staticIp = static_ip
        )
    }
}

@Entity(tableName = "tagihan")
data class TagihanEntity(
    @PrimaryKey val id: Int,
    val customer_id: Int,
    val bulan: String,
    val tahun: Int,
    val amount: Double,
    val status: String,
    val admin_name: String? = null,
    val created_at: String? = null
)

@Entity(tableName = "status_router_terakhir")
data class StatusRouterTerakhirEntity(
    @PrimaryKey val area_id: Int,
    val area_name: String,
    val cpu_load: String,
    val uptime: String,
    val active_pppoe: String,
    val offline_pppoe: String,
    val status: String,
    val updated_at: String? = null
)

@Entity(tableName = "gangguan")
data class GangguanEntity(
    @PrimaryKey(autoGenerate = true) val id: Int = 0,
    val customerName: String = "", // opsional
    val description: String = "",
    val status: String = "OTW", // "OTW", "SELESAI"
    val date: String = "",
    val reporter: String = "",
    val teknisi: String = "",
    val biaya: Double = 0.0,
    val resolverAdmin: String? = null
)

@Dao
interface PelangganDao {
    @Query("SELECT * FROM pelanggan ORDER BY name ASC")
    fun getAllPelanggan(): Flow<List<PelangganEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertAll(pelanggan: List<PelangganEntity>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insert(pelanggan: PelangganEntity)

    @Query("SELECT * FROM pelanggan WHERE id = :id LIMIT 1")
    suspend fun getPelangganById(id: Int): PelangganEntity?

    @Query("DELETE FROM pelanggan WHERE id = :id")
    suspend fun deleteById(id: Int)

    @Query("UPDATE pelanggan SET status = :status WHERE id = :id")
    suspend fun updateStatus(id: Int, status: String)

    @Query("DELETE FROM pelanggan")
    suspend fun deleteAll()
}

@Dao
interface TagihanDao {
    @Query("SELECT * FROM tagihan ORDER BY id DESC")
    fun getAllTagihan(): Flow<List<TagihanEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertAll(tagihan: List<TagihanEntity>)

    @Query("UPDATE tagihan SET status = :status, admin_name = NULL WHERE customer_id = :customerId")
    suspend fun updateStatusByCustomer(customerId: Int, status: String)

    @Query("DELETE FROM tagihan WHERE customer_id = :customerId")
    suspend fun deleteByCustomer(customerId: Int)

    @Query("DELETE FROM tagihan")
    suspend fun deleteAll()
}

@Dao
interface StatusRouterTerakhirDao {
    @Query("SELECT * FROM status_router_terakhir")
    fun getAllStatusRouter(): Flow<List<StatusRouterTerakhirEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertAll(statusRouter: List<StatusRouterTerakhirEntity>)

    @Query("DELETE FROM status_router_terakhir")
    suspend fun deleteAll()
}

@Dao
interface GangguanDao {
    @Query("SELECT * FROM gangguan ORDER BY id DESC")
    fun getAllGangguan(): Flow<List<GangguanEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertGangguan(gangguan: GangguanEntity)

    @Query("UPDATE gangguan SET status = :status WHERE id = :id")
    suspend fun updateStatus(id: Int, status: String)

    @Query("UPDATE gangguan SET status = :status, resolverAdmin = :resolverAdmin WHERE id = :id")
    suspend fun updateStatusAndResolver(id: Int, status: String, resolverAdmin: String)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertAll(list: List<GangguanEntity>)

    @Query("DELETE FROM gangguan WHERE id = :id")
    suspend fun deleteGangguan(id: Int)

    @Query("DELETE FROM gangguan")
    suspend fun deleteAll()
}

@Database(entities = [PelangganEntity::class, TagihanEntity::class, StatusRouterTerakhirEntity::class, GangguanEntity::class], version = 6, exportSchema = false)
abstract class AppDatabase : RoomDatabase() {
    abstract fun pelangganDao(): PelangganDao
    abstract fun tagihanDao(): TagihanDao
    abstract fun statusRouterDao(): StatusRouterTerakhirDao
    abstract fun gangguanDao(): GangguanDao

    companion object {
        @Volatile
        private var INSTANCE: AppDatabase? = null

        fun getDatabase(context: Context): AppDatabase {
            val dbName = com.example.ui.data.UserSession.currentUser.value?.db_name ?: "akbar_media"
            val filename = "akbar_media_room_${dbName}.db"
            return synchronized(this) {
                val current = INSTANCE
                if (current == null || current.openHelper.databaseName != filename) {
                    current?.close()
                    val instance = Room.databaseBuilder(
                        context.applicationContext,
                        AppDatabase::class.java,
                        filename
                    )
                    .fallbackToDestructiveMigration()
                    .build()
                    INSTANCE = instance
                    instance
                } else {
                    current
                }
            }
        }
    }
}
