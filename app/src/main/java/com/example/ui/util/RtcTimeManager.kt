package com.example.ui.util

import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

/**
 * Pusat sinkronisasi Waktu RTC (Real-Time Clock) untuk seluruh halaman aplikasi.
 * Selalu mengambil waktu perangkat secara real-time (tanpa tanggal statis atau fallback lama)
 * dan memastikan konsistensi nama bulan Bahasa Indonesia, tahun berjalan, serta format jam/tanggal.
 */
object RtcTimeManager {

    val INDO_LOCALE: Locale = Locale.forLanguageTag("id-ID")

    val INDO_MONTHS: List<String> = listOf(
        "Januari", "Februari", "Maret", "April", "Mei", "Juni",
        "Juli", "Agustus", "September", "Oktober", "November", "Desember"
    )

    val INDO_DAYS: Map<Int, String> = mapOf(
        Calendar.SUNDAY to "Minggu",
        Calendar.MONDAY to "Senin",
        Calendar.TUESDAY to "Selasa",
        Calendar.WEDNESDAY to "Rabu",
        Calendar.THURSDAY to "Kamis",
        Calendar.FRIDAY to "Jumat",
        Calendar.SATURDAY to "Sabtu"
    )

    /** Mengembalikan instance Calendar baru berdasarkan waktu RTC perangkat saat ini. */
    fun nowCalendar(): Calendar = Calendar.getInstance()

    /** Mengembalikan instance Date baru berdasarkan waktu RTC perangkat saat ini. */
    fun nowDate(): Date = Date(System.currentTimeMillis())

    /** Mengembalikan timestamp milidetik RTC saat ini. */
    fun nowMillis(): Long = System.currentTimeMillis()

    /** Mengembalikan indeks bulan RTC saat ini (0 = Januari .. 11 = Desember). */
    fun currentMonthIndex(): Int = nowCalendar().get(Calendar.MONTH)

    /** Mengembalikan nama bulan Bahasa Indonesia sesuai waktu RTC saat ini (misal: "November"). */
    fun currentIndoMonth(): String {
        val idx = currentMonthIndex()
        return INDO_MONTHS.getOrElse(idx) { "Januari" }
    }

    /** Mengembalikan angka bulan 2 digit sesuai waktu RTC saat ini (misal: "01" .. "12"). */
    fun currentMonthNumberPadded(): String {
        return String.format(Locale.US, "%02d", currentMonthIndex() + 1)
    }

    /** Mengembalikan tahun RTC saat ini sebagai Int (misal: 2026). */
    fun currentYearInt(): Int = nowCalendar().get(Calendar.YEAR)

    /** Mengembalikan tahun RTC saat ini sebagai String (misal: "2026"). */
    fun currentYearString(): String = currentYearInt().toString()

    /** Mengembalikan kombinasi "Bulan Tahun" sesuai waktu RTC saat ini (misal: "November 2026"). */
    fun currentMonthYearString(): String = "${currentIndoMonth()} ${currentYearString()}"

    /** Mengembalikan daftar pilihan tahun dinamis yang berpusat pada tahun RTC saat ini. */
    fun getSelectableYears(pastYears: Int = 2, futureYears: Int = 2): List<String> {
        val cur = currentYearInt()
        return ((cur - pastYears)..(cur + futureYears)).map { it.toString() }
    }

    /** Mengembalikan daftar pilihan "Bulan Tahun" untuk tahun RTC berjalan (Januari .. Desember). */
    fun getMonthYearOptionsForCurrentYear(): List<String> {
        val curYear = currentYearInt()
        return INDO_MONTHS.map { "$it $curYear" }
    }

    /** Format jam dan tanggal lengkap Bahasa Indonesia dari waktu RTC saat ini: "Senin, 30 November 2026 18:14:36" */
    fun formatFullRealtimeClock(): String {
        val cal = nowCalendar()
        val dayName = INDO_DAYS[cal.get(Calendar.DAY_OF_WEEK)] ?: ""
        val dayOfMonth = String.format(Locale.US, "%02d", cal.get(Calendar.DAY_OF_MONTH))
        val monthName = INDO_MONTHS.getOrElse(cal.get(Calendar.MONTH)) { "Januari" }
        val year = cal.get(Calendar.YEAR)
        val timePart = SimpleDateFormat("HH:mm:ss", Locale.US).format(cal.time)
        return "$dayName, $dayOfMonth $monthName $year $timePart"
    }

    /** Format jam ringkas Bahasa Indonesia dari waktu RTC saat ini: "18:14:36 - 30 Nov 2026" */
    fun formatCompactRealtimeClock(): String {
        val cal = nowCalendar()
        val dayOfMonth = String.format(Locale.US, "%02d", cal.get(Calendar.DAY_OF_MONTH))
        val monthShort = INDO_MONTHS.getOrElse(cal.get(Calendar.MONTH)) { "Januari" }.take(3)
        val year = cal.get(Calendar.YEAR)
        val timePart = SimpleDateFormat("HH:mm:ss", Locale.US).format(cal.time)
        return "$timePart - $dayOfMonth $monthShort $year"
    }

    /** Format timestamp database standar ("yyyy-MM-dd HH:mm:ss") dari waktu RTC saat ini. */
    fun formatCurrentDbTimestamp(): String {
        return SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(nowDate())
    }
}
