package com.example.ui.data

data class OdcItem(val id: String, var name: String, var location: String, var portCount: Int = 0, var portInput: String = "", @com.squareup.moshi.Json(name="redaman_in") var redamanIn: String = "", @com.squareup.moshi.Json(name="redaman_out") var redamanOut: String = "", var area: String = "", var latitude: String? = null, var longitude: String? = null)

data class OdpItem(val id: String, var name: String, var odcId: String, var portCount: Int = 0, var portInput: String = "", @com.squareup.moshi.Json(name="redaman_in") var redamanIn: String = "", @com.squareup.moshi.Json(name="redaman_out") var redamanOut: String = "", var area: String = "", var latitude: String? = null, var longitude: String? = null)

fun isRasioMirrorOdp(odp: OdpItem, rasioList: List<RasioItem>): Boolean {
    val cleanName = odp.name.trim()
    if (cleanName.isBlank()) return false
    if (rasioList.any { it.name.trim().equals(cleanName, ignoreCase = true) }) return true
    val cleanInput = odp.portInput.trim()
    return cleanInput.isNotBlank() && cleanInput.equals(cleanName, ignoreCase = true)
}

fun effectiveOdpPortCount(odp: OdpItem, rasioList: List<RasioItem>): Int {
    return if (isRasioMirrorOdp(odp, rasioList)) 2 else odp.portCount
}
