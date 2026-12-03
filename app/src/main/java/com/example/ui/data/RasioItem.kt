package com.example.ui.data

data class RasioItem(
    val id: String = "",
    val name: String = "",
    val location: String = "",
    val size: String = "",
    @com.squareup.moshi.Json(name = "redaman_in") val redamanIn: String = "",
    @com.squareup.moshi.Json(name = "redaman_out_a") val redamanOutA: String = "",
    @com.squareup.moshi.Json(name = "redaman_out_b") val redamanOutB: String = "",
    val area: String = "",
    @com.squareup.moshi.Json(name = "port_input") val portInput: String = "",
    val latitude: String? = null,
    val longitude: String? = null,
    val portCount: Int = 2
) {
    companion object {
        const val FIXED_PORT_COUNT = 2
        val PORT_LABELS = listOf("A", "B")
    }
}
