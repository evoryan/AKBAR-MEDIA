package com.example.ui.util

import android.content.Context
import android.content.Intent
import androidx.core.content.FileProvider
import com.example.ui.data.remote.PembukuanItem
import java.io.File
import java.text.SimpleDateFormat
import java.util.Locale
import kotlin.math.abs

data class MutasiRowUi(
    val item: PembukuanItem,
    val debit: Long,
    val credit: Long,
    val setor: Long,
    val runningBalance: Long,
    val formattedDate: String
)

data class MutasiSummary(
    val rowsAscending: List<MutasiRowUi>,
    val rowsNewestFirst: List<MutasiRowUi>,
    val totalPemasukan: Long,
    val totalPengeluaran: Long,
    val totalSetor: Long,
    val netBalance: Long
)

object ExcelExporter {

    private fun sanitizeXml(raw: String?): String {
        if (raw.isNullOrEmpty()) return ""
        val sb = StringBuilder(raw.length)
        for (ch in raw) {
            val code = ch.code
            val valid = code == 0x9 || code == 0xA || code == 0xD ||
                (code in 0x20..0xD7FF) || (code in 0xE000..0xFFFD)
            if (!valid) continue
            when (ch) {
                '&' -> sb.append("&amp;")
                '<' -> sb.append("&lt;")
                '>' -> sb.append("&gt;")
                '"' -> sb.append("&quot;")
                '\'' -> sb.append("&apos;")
                else -> sb.append(ch)
            }
        }
        return sb.toString()
    }

    fun normalizeDateString(raw: String?): String {
        if (raw.isNullOrBlank()) return "-"
        val trimmed = raw.trim()
        val isoClean = trimmed.take(19).replace("T", " ")
        return try {
            val parser = SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US)
            val parsed = parser.parse(isoClean)
            if (parsed != null) {
                SimpleDateFormat("dd/MM/yyyy HH:mm", Locale.US).format(parsed)
            } else {
                isoClean
            }
        } catch (_: Exception) {
            isoClean
        }
    }

    private fun parseSortKey(item: PembukuanItem): Long {
        val raw = item.created_at?.trim()?.take(19)?.replace("T", " ")
        if (!raw.isNullOrBlank()) {
            try {
                val parsed = SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).parse(raw)
                if (parsed != null) return parsed.time
            } catch (_: Exception) {
            }
            try {
                val parsedDate = SimpleDateFormat("yyyy-MM-dd", Locale.US).parse(raw.take(10))
                if (parsedDate != null) return parsedDate.time
            } catch (_: Exception) {
            }
        }
        return item.id.toLongOrNull() ?: 0L
    }

    fun buildMutasiSummary(items: List<PembukuanItem>): MutasiSummary {
        val sortedAsc = items.sortedWith(
            compareBy<PembukuanItem> { parseSortKey(it) }
                .thenBy { it.id.toLongOrNull() ?: 0L }
        )

        var runningBalance = 0L
        var totalPemasukan = 0L
        var totalPengeluaran = 0L
        var totalSetor = 0L

        val rowsAsc = sortedAsc.map { item ->
            val rawType = item.type.lowercase(Locale.ROOT)
            val amt = abs(item.amount.toLong())

            val debit: Long
            val credit: Long
            val setor: Long

            when {
                rawType.contains("setor") -> {
                    debit = 0L
                    credit = 0L
                    setor = amt
                    totalSetor += amt
                }
                rawType.contains("pengeluaran") || item.amount < 0 -> {
                    debit = 0L
                    credit = amt
                    setor = 0L
                    totalPengeluaran += amt
                    runningBalance -= amt
                }
                else -> {
                    debit = amt
                    credit = 0L
                    setor = 0L
                    totalPemasukan += amt
                    runningBalance += amt
                }
            }

            MutasiRowUi(
                item = item,
                debit = debit,
                credit = credit,
                setor = setor,
                runningBalance = runningBalance,
                formattedDate = normalizeDateString(item.created_at)
            )
        }

        return MutasiSummary(
            rowsAscending = rowsAsc,
            rowsNewestFirst = rowsAsc.asReversed(),
            totalPemasukan = totalPemasukan,
            totalPengeluaran = totalPengeluaran,
            totalSetor = totalSetor,
            netBalance = totalPemasukan - totalPengeluaran
        )
    }

    fun generateMutasiPembukuanXls(
        items: List<PembukuanItem>,
        periodLabel: String,
        filterLabel: String,
        companyName: String
    ): ByteArray {
        val summary = buildMutasiSummary(items)
        val rows = summary.rowsAscending
        val exportedAt = RtcTimeManager.formatFullRealtimeClock()
        val safeCompany = sanitizeXml(companyName.ifBlank { "Akbar Media" })
        val safePeriod = sanitizeXml(periodLabel)
        val safeFilter = sanitizeXml(filterLabel)
        val safeExportedAt = sanitizeXml(exportedAt)

        val sb = StringBuilder(8192)
        sb.append(
            """<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:html="http://www.w3.org/TR/REC-html40">
 <DocumentProperties xmlns="urn:schemas-microsoft-com:office:office">
  <Title>Laporan Mutasi Pembukuan</Title>
  <Author>$safeCompany</Author>
 </DocumentProperties>
 <Styles>
  <Style ss:ID="Default" ss:Name="Normal">
   <Alignment ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="10" ss:Color="#0F172A"/>
  </Style>
  <Style ss:ID="sTitle">
   <Font ss:FontName="Calibri" ss:Size="14" ss:Bold="1" ss:Color="#0F172A"/>
  </Style>
  <Style ss:ID="sSubtitle">
   <Font ss:FontName="Calibri" ss:Size="10" ss:Italic="1" ss:Color="#475569"/>
  </Style>
  <Style ss:ID="sHeader">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/>
   </Borders>
   <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#1E3A8A" ss:Pattern="Solid"/>
  </Style>
  <Style ss:ID="sCell">
   <Alignment ss:Vertical="Center" ss:WrapText="1"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/>
   </Borders>
  </Style>
  <Style ss:ID="sCellCenter">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/>
   </Borders>
  </Style>
  <Style ss:ID="sNum">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/>
   </Borders>
   <NumberFormat ss:Format="#,##0"/>
  </Style>
  <Style ss:ID="sDebit">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/>
   </Borders>
   <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#047857"/>
   <NumberFormat ss:Format="#,##0"/>
  </Style>
  <Style ss:ID="sCredit">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/>
   </Borders>
   <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#B91C1C"/>
   <NumberFormat ss:Format="#,##0"/>
  </Style>
  <Style ss:ID="sSetor">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/>
   </Borders>
   <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#B45309"/>
   <NumberFormat ss:Format="#,##0"/>
  </Style>
  <Style ss:ID="sTotalLabel">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#94A3B8"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#94A3B8"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#94A3B8"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#94A3B8"/>
   </Borders>
   <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#0F172A"/>
   <Interior ss:Color="#E2E8F0" ss:Pattern="Solid"/>
  </Style>
  <Style ss:ID="sTotalNum">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#94A3B8"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#94A3B8"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#94A3B8"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#94A3B8"/>
   </Borders>
   <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#0F172A"/>
   <Interior ss:Color="#E2E8F0" ss:Pattern="Solid"/>
   <NumberFormat ss:Format="#,##0"/>
  </Style>
 </Styles>
 <Worksheet ss:Name="Mutasi Pembukuan">
  <Table>
   <Column ss:Width="36"/>
   <Column ss:Width="115"/>
   <Column ss:Width="90"/>
   <Column ss:Width="135"/>
   <Column ss:Width="230"/>
   <Column ss:Width="115"/>
   <Column ss:Width="110"/>
   <Column ss:Width="110"/>
   <Column ss:Width="105"/>
   <Column ss:Width="120"/>
   <Row ss:Height="24">
    <Cell ss:StyleID="sTitle"><Data ss:Type="String">LAPORAN MUTASI PEMBUKUAN - $safeCompany</Data></Cell>
   </Row>
   <Row ss:Height="18">
    <Cell ss:StyleID="sSubtitle"><Data ss:Type="String">Periode: $safePeriod | Filter: $safeFilter | Diekspor: $safeExportedAt</Data></Cell>
   </Row>
   <Row ss:Height="10"/>
   <Row ss:Height="24">
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">No</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Tanggal / Waktu</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Tipe</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Kategori</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Keterangan</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Admin / Petugas</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Pemasukan (Rp)</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Pengeluaran (Rp)</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Setor (Rp)</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Saldo Berjalan (Rp)</Data></Cell>
   </Row>
"""
        )

        rows.forEachIndexed { index, row ->
            val item = row.item
            val typeLabel = when {
                item.type.lowercase(Locale.ROOT).contains("setor") -> "Setor"
                item.type.lowercase(Locale.ROOT).contains("pengeluaran") || item.amount < 0 -> "Pengeluaran"
                else -> "Pemasukan"
            }
            val safeDate = sanitizeXml(row.formattedDate)
            val safeType = sanitizeXml(typeLabel)
            val safeCategory = sanitizeXml(item.category?.ifBlank { "-" } ?: "-")
            val safeDesc = sanitizeXml(item.description?.ifBlank { "-" } ?: "-")
            val safeAdmin = sanitizeXml(item.admin_name?.ifBlank { "Admin" } ?: "Admin")

            sb.append("   <Row ss:Height=\"20\">\n")
            sb.append("    <Cell ss:StyleID=\"sCellCenter\"><Data ss:Type=\"Number\">${index + 1}</Data></Cell>\n")
            sb.append("    <Cell ss:StyleID=\"sCellCenter\"><Data ss:Type=\"String\">$safeDate</Data></Cell>\n")
            sb.append("    <Cell ss:StyleID=\"sCellCenter\"><Data ss:Type=\"String\">$safeType</Data></Cell>\n")
            sb.append("    <Cell ss:StyleID=\"sCell\"><Data ss:Type=\"String\">$safeCategory</Data></Cell>\n")
            sb.append("    <Cell ss:StyleID=\"sCell\"><Data ss:Type=\"String\">$safeDesc</Data></Cell>\n")
            sb.append("    <Cell ss:StyleID=\"sCell\"><Data ss:Type=\"String\">$safeAdmin</Data></Cell>\n")
            sb.append("    <Cell ss:StyleID=\"sDebit\"><Data ss:Type=\"Number\">${row.debit}</Data></Cell>\n")
            sb.append("    <Cell ss:StyleID=\"sCredit\"><Data ss:Type=\"Number\">${row.credit}</Data></Cell>\n")
            sb.append("    <Cell ss:StyleID=\"sSetor\"><Data ss:Type=\"Number\">${row.setor}</Data></Cell>\n")
            sb.append("    <Cell ss:StyleID=\"sNum\"><Data ss:Type=\"Number\">${row.runningBalance}</Data></Cell>\n")
            sb.append("   </Row>\n")
        }

        sb.append(
            """   <Row ss:Height="24">
    <Cell ss:MergeAcross="5" ss:StyleID="sTotalLabel"><Data ss:Type="String">TOTAL MUTASI (${rows.size} Transaksi)</Data></Cell>
    <Cell ss:StyleID="sTotalNum"><Data ss:Type="Number">${summary.totalPemasukan}</Data></Cell>
    <Cell ss:StyleID="sTotalNum"><Data ss:Type="Number">${summary.totalPengeluaran}</Data></Cell>
    <Cell ss:StyleID="sTotalNum"><Data ss:Type="Number">${summary.totalSetor}</Data></Cell>
    <Cell ss:StyleID="sTotalNum"><Data ss:Type="Number">${summary.netBalance}</Data></Cell>
   </Row>
  </Table>
 </Worksheet>
</Workbook>
"""
        )

        return sb.toString().toByteArray(Charsets.UTF_8)
    }

    fun writeAndShareXls(
        context: Context,
        fileName: String,
        bytes: ByteArray,
        chooserTitle: String = "Bagikan Mutasi Pembukuan (.xls)"
    ) {
        val exportDir = File(context.cacheDir, "exports").apply { mkdirs() }
        val file = File(exportDir, fileName)
        file.writeBytes(bytes)
        val uri = FileProvider.getUriForFile(
            context,
            "${context.packageName}.fileprovider",
            file
        )
        val shareIntent = Intent(Intent.ACTION_SEND).apply {
            type = "application/vnd.ms-excel"
            putExtra(Intent.EXTRA_STREAM, uri)
            putExtra(Intent.EXTRA_SUBJECT, fileName)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        context.startActivity(Intent.createChooser(shareIntent, chooserTitle))
    }
}
