package com.example.ui.screens

import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.ui.data.OdcItem
import com.example.ui.data.OdpItem
import com.example.ui.data.RasioItem
import com.example.ui.data.UserSession
import com.example.ui.data.remote.ApiClient
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.math.max
import kotlin.math.roundToInt

private enum class TopoNodeKind {
    CLOUD, AREA, ODC, RASIO, ODP, CUSTOMER
}

private data class TopoTreeNode(
    val id: String,
    val kind: TopoNodeKind,
    val title: String,
    val subtitle: String,
    val linkLabel: String = "",
    val badgeText: String = "",
    val status: String = "ACTIVE", // ACTIVE, ONLINE, OFFLINE, ISOLIR, UNKNOWN
    val area: OdcOdpAreaRef = OdcOdpAreaRef(),
    val areaObj: Area? = null,
    val odcObj: OdcItem? = null,
    val rasioObj: RasioItem? = null,
    val odpObj: OdpItem? = null,
    val customerObj: Customer? = null,
    val pppoeSecret: PPPoESecret? = null,
    val acsDevice: AcsDevice? = null,
    val usedPorts: Int = 0,
    val totalPorts: Int = 0,
    val children: MutableList<TopoTreeNode> = mutableListOf()
)

private data class OdcOdpAreaRef(val name: String = "")

private data class PlacedTopoNode(
    val node: TopoTreeNode,
    val centerX: Float, // dp
    val topY: Float,    // dp
    val totalDescendantsCount: Int
)

private data class TopoEdge(
    val parent: PlacedTopoNode,
    val child: PlacedTopoNode
)

private data class TopoLayoutResult(
    val placedNodes: List<PlacedTopoNode>,
    val edges: List<TopoEdge>,
    val canvasWidthDp: Float,
    val canvasHeightDp: Float,
    val nodeById: Map<String, PlacedTopoNode>
)

private const val TOPO_NODE_W_DP = 116f
private const val TOPO_ICON_BOX_W_DP = 64f
private const val TOPO_ICON_BOX_H_DP = 44f
private const val TOPO_NODE_TOTAL_H_DP = 104f
private const val TOPO_H_GAP_DP = 18f
private const val TOPO_LEVEL_STEP_Y_DP = 152f
private const val TOPO_PAD_X_DP = 48f
private const val TOPO_PAD_Y_DP = 36f

private fun countAllDescendants(node: TopoTreeNode): Int {
    var total = 0
    for (c in node.children) {
        total += 1 + countAllDescendants(c)
    }
    return total
}

private fun layoutTopoTree(
    root: TopoTreeNode,
    collapsedIds: Set<String>
): TopoLayoutResult {
    val widthMemo = HashMap<String, Float>()
    val descMemo = HashMap<String, Int>()

    fun visibleChildren(node: TopoTreeNode): List<TopoTreeNode> {
        return if (node.id in collapsedIds) emptyList() else node.children
    }

    fun measureSubtreeWidth(node: TopoTreeNode): Float {
        descMemo[node.id] = countAllDescendants(node)
        val ch = visibleChildren(node)
        if (ch.isEmpty()) {
            widthMemo[node.id] = TOPO_NODE_W_DP
            return TOPO_NODE_W_DP
        }
        var sumW = 0f
        ch.forEachIndexed { idx, child ->
            sumW += measureSubtreeWidth(child)
            if (idx < ch.lastIndex) sumW += TOPO_H_GAP_DP
        }
        val finalW = max(TOPO_NODE_W_DP, sumW)
        widthMemo[node.id] = finalW
        return finalW
    }

    val totalW = measureSubtreeWidth(root)
    val placed = mutableListOf<PlacedTopoNode>()
    val edges = mutableListOf<TopoEdge>()
    val nodeById = HashMap<String, PlacedTopoNode>()
    var maxDepth = 0

    fun assignCoords(node: TopoTreeNode, leftDp: Float, depth: Int): PlacedTopoNode {
        if (depth > maxDepth) maxDepth = depth
        val subW = widthMemo[node.id] ?: TOPO_NODE_W_DP
        val centerX = leftDp + subW / 2f
        val topY = TOPO_PAD_Y_DP + depth * TOPO_LEVEL_STEP_Y_DP

        val pNode = PlacedTopoNode(
            node = node,
            centerX = centerX,
            topY = topY,
            totalDescendantsCount = descMemo[node.id] ?: 0
        )
        placed.add(pNode)
        nodeById[node.id] = pNode

        val ch = visibleChildren(node)
        if (ch.isNotEmpty()) {
            var childrenTotalW = 0f
            ch.forEachIndexed { idx, c ->
                childrenTotalW += (widthMemo[c.id] ?: TOPO_NODE_W_DP)
                if (idx < ch.lastIndex) childrenTotalW += TOPO_H_GAP_DP
            }
            var curLeft = leftDp + max(0f, (subW - childrenTotalW) / 2f)
            for (child in ch) {
                val cw = widthMemo[child.id] ?: TOPO_NODE_W_DP
                val childPlaced = assignCoords(child, curLeft, depth + 1)
                edges.add(TopoEdge(pNode, childPlaced))
                curLeft += cw + TOPO_H_GAP_DP
            }
        }
        return pNode
    }

    assignCoords(root, TOPO_PAD_X_DP, 0)

    val canvasW = max(totalW + TOPO_PAD_X_DP * 2f, 420f)
    val canvasH = TOPO_PAD_Y_DP * 2f + (maxDepth + 1) * TOPO_LEVEL_STEP_Y_DP
    return TopoLayoutResult(placed, edges, canvasW, canvasH, nodeById)
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TopologyScreen(
    onBack: () -> Unit,
    onNavigateToCustomerDetail: (String) -> Unit
) {
    val context = LocalContext.current
    val density = LocalDensity.current
    val scope = rememberCoroutineScope()
    val isDark = MaterialTheme.colorScheme.background.luminance() < 0.5f

    val bgMain = if (isDark) Color(0xFF0A0E17) else Color(0xFFF8FAFC)
    val canvasBg = if (isDark) Color(0xFF0D1320) else Color(0xFFFFFFFF)
    val headerBg = if (isDark) Color(0xFF101827) else Color(0xFFFFFFFF)
    val cardBg = if (isDark) Color(0xFF141D2E) else Color(0xFFFFFFFF)
    val cardBorder = if (isDark) Color(0xFF26334D) else Color(0xFFE2E8F0)
    val textMain = if (isDark) Color(0xFFF8FAFC) else Color(0xFF0F172A)
    val textSecondary = if (isDark) Color(0xFF94A3B8) else Color(0xFF64748B)
    val accentBlue = if (isDark) Color(0xFF38BDF8) else Color(0xFF2563EB)

    val lineFiberColor = Color(0xFF3B82F6)
    val lineOnlineColor = Color(0xFF10B981)
    val lineOfflineColor = if (isDark) Color(0xFF64748B) else Color(0xFFCBD5E1)
    val lineIsolirColor = Color(0xFFEF4444)

    var isLoading by remember { mutableStateOf(true) }
    var lastUpdatedText by remember { mutableStateOf("-") }
    var areaList by remember { mutableStateOf<List<Area>>(emptyList()) }
    var odcList by remember { mutableStateOf<List<OdcItem>>(emptyList()) }
    var odpList by remember { mutableStateOf<List<OdpItem>>(emptyList()) }
    var rasioList by remember { mutableStateOf<List<RasioItem>>(emptyList()) }
    var customerList by remember { mutableStateOf<List<Customer>>(emptyList()) }
    var pppoeMap by remember { mutableStateOf<Map<String, PPPoESecret>>(emptyMap()) }
    var acsMap by remember { mutableStateOf<Map<String, AcsDevice>>(emptyMap()) }

    var selectedArea by remember { mutableStateOf("Semua Area") }
    var searchQuery by remember { mutableStateOf("") }
    var statusFilter by remember { mutableStateOf("ALL") } // ALL, ONLINE, OFFLINE, ISOLIR
    var showCustomerNodes by remember { mutableStateOf(true) }
    var collapsedIds by remember { mutableStateOf<Set<String>>(emptySet()) }
    var selectedNode by remember { mutableStateOf<TopoTreeNode?>(null) }

    // Pan & Zoom state
    var scale by remember { mutableFloatStateOf(0.88f) }
    var panOffset by remember { mutableStateOf(Offset.Zero) }
    var viewportSize by remember { mutableStateOf(IntSize.Zero) }
    var hasAutoCentered by remember { mutableStateOf(false) }

    fun loadTopology() {
        scope.launch {
            isLoading = true
            try {
                UserSession.getOrFetchAreas()
                coroutineScope {
                    val areasJob = async { runCatching { ApiClient.apiService.getAreas() }.getOrDefault(emptyList()) }
                    val odcJob = async { runCatching { ApiClient.apiService.getOdcList() }.getOrDefault(emptyList()) }
                    val odpJob = async { runCatching { ApiClient.apiService.getOdpList() }.getOrDefault(emptyList()) }
                    val rasioJob = async { runCatching { ApiClient.apiService.getRasioList() }.getOrDefault(emptyList()) }
                    val custJob = async { runCatching { ApiClient.apiService.getCustomers() }.getOrDefault(emptyList()) }
                    val acsJob = async { runCatching { ApiClient.apiService.getAcsDevices() }.getOrDefault(emptyList()) }

                    val allowedAreas = areasJob.await().filter { UserSession.isAreaIdAllowed(it.id) }
                    areaList = allowedAreas
                    odcList = odcJob.await().filter { UserSession.isAreaNameAllowed(it.area) }
                    rasioList = rasioJob.await().filter { UserSession.isAreaNameAllowed(it.area) }
                    odpList = odpJob.await().filter { odp ->
                        val pArea = odcList.find { it.id == odp.odcId }?.area
                        UserSession.isAreaNameAllowed(odp.area.ifBlank { pArea.orEmpty() })
                    }
                    customerList = custJob.await().filter { it.status != "TERHAPUS" && UserSession.isCustomerAllowed(it.area, it.address ?: it.alamat, it.packageName) }

                    val nextAcs = mutableMapOf<String, AcsDevice>()
                    acsJob.await().forEach { dev ->
                        dev.username?.trim()?.lowercase()?.takeIf { it.isNotBlank() }?.let { nextAcs[it] = dev }
                        dev.serialNumber?.trim()?.lowercase()?.takeIf { it.isNotBlank() }?.let { nextAcs[it] = dev }
                    }
                    acsMap = nextAcs

                    val secretJobs = allowedAreas.take(10).map { area ->
                        async { runCatching { ApiClient.apiService.getMikrotikSecrets(area.id) }.getOrNull().orEmpty() }
                    }
                    val nextPppoe = mutableMapOf<String, PPPoESecret>()
                    secretJobs.awaitAll().forEach { list ->
                        list.forEach { sec ->
                            sec.name.trim().lowercase().takeIf { it.isNotBlank() }?.let { nextPppoe[it] = sec }
                        }
                    }
                    pppoeMap = nextPppoe
                    lastUpdatedText = SimpleDateFormat("yyyy/MM/dd HH:mm:ss", Locale.getDefault()).format(Date())
                }
            } catch (e: Exception) {
                Toast.makeText(context, "Gagal memuat topologi: ${e.message}", Toast.LENGTH_SHORT).show()
            } finally {
                isLoading = false
            }
        }
    }

    LaunchedEffect(Unit) { loadTopology() }

    fun resolveCustLive(c: Customer): Triple<String, PPPoESecret?, AcsDevice?> {
        val secKey = (c.pppoeSecret ?: c.username).trim().lowercase()
        val sec = pppoeMap[secKey] ?: pppoeMap[c.username.trim().lowercase()]
        val acs = acsMap[secKey] ?: acsMap[c.getEffectiveSnModem()?.trim()?.lowercase().orEmpty()]
        val isIso = c.status.contains("ISOLIR", ignoreCase = true) || sec?.status.equals("Disabled", ignoreCase = true)
        val state = when {
            isIso -> "ISOLIR"
            sec?.status.equals("Online", ignoreCase = true) || acs?.isOnline == true -> "ONLINE"
            sec?.status.equals("Offline", ignoreCase = true) || acs?.isOnline == false -> "OFFLINE"
            else -> "OFFLINE"
        }
        return Triple(state, sec, acs)
    }

    val treeRoot = remember(
        areaList, odcList, rasioList, odpList, customerList,
        pppoeMap, acsMap, selectedArea, searchQuery, statusFilter, showCustomerNodes
    ) {
        val visibleAreas = areaList.filter { selectedArea == "Semua Area" || it.name.equals(selectedArea, true) }
        val filteredOdcs = odcList.filter { selectedArea == "Semua Area" || it.area.equals(selectedArea, true) }
        val filteredRasios = rasioList.filter { selectedArea == "Semua Area" || it.area.equals(selectedArea, true) }
        val filteredOdps = odpList.filter { selectedArea == "Semua Area" || it.area.equals(selectedArea, true) || it.area.isBlank() }
        val q = searchQuery.trim()
        val filteredCustomers = customerList.filter { c ->
            val areaOk = selectedArea == "Semua Area" || c.area.equals(selectedArea, true)
            val st = resolveCustLive(c).first
            val stOk = when (statusFilter) {
                "ONLINE" -> st == "ONLINE"
                "OFFLINE" -> st == "OFFLINE"
                "ISOLIR" -> st == "ISOLIR"
                else -> true
            }
            val qOk = q.isBlank() || c.name.contains(q, true) || c.username.contains(q, true) ||
                c.pppoeSecret.orEmpty().contains(q, true)
            areaOk && stOk && qOk
        }

        val rootNode = TopoTreeNode(
            id = "CLOUD_ROOT",
            kind = TopoNodeKind.CLOUD,
            title = "Cloud Network",
            subtitle = "${visibleAreas.size} Area Server",
            linkLabel = "Core WAN",
            status = "ONLINE"
        )

        fun buildOdpTreeNode(odp: OdpItem, linkTag: String): TopoTreeNode? {
            val childCusts = filteredCustomers.filter { it.odpId == odp.id }
            val subOdps = filteredOdps.filter { it.odcId == "-100000${odp.id}" }
            val subOdpNodes = subOdps.mapNotNull { sub -> buildOdpTreeNode(sub, "Sub ODP") }

            val allCustOnOdp = customerList.count { it.odpId == odp.id }
            val odpMatchesQuery = q.isBlank() || odp.name.contains(q, true) || odp.area.contains(q, true)
            if (q.isNotBlank() && !odpMatchesQuery && childCusts.isEmpty() && subOdpNodes.isEmpty()) {
                return null
            }
            if (statusFilter != "ALL" && childCusts.isEmpty() && subOdpNodes.isEmpty()) {
                return null
            }

            val isRasioMirror = com.example.ui.data.isRasioMirrorOdp(odp, rasioList)
            val effectivePorts = if (isRasioMirror) 2 else odp.portCount
            val odpNode = TopoTreeNode(
                id = "ODP_${odp.id}",
                kind = TopoNodeKind.ODP,
                title = odp.name,
                subtitle = if (isRasioMirror) "$allCustOnOdp/2 Port (A & B)" else "$allCustOnOdp/$effectivePorts Port",
                linkLabel = linkTag,
                badgeText = "$allCustOnOdp/$effectivePorts",
                status = if (allCustOnOdp > 0) "ACTIVE" else "IDLE",
                area = OdcOdpAreaRef(odp.area),
                odpObj = odp,
                usedPorts = allCustOnOdp,
                totalPorts = effectivePorts
            )
            odpNode.children.addAll(subOdpNodes)
            if (showCustomerNodes) {
                childCusts.forEach { cust ->
                    val (st, sec, acs) = resolveCustLive(cust)
                    val rxStr = acs?.rxPower?.takeIf { it.isNotBlank() && it != "-" }
                    odpNode.children.add(
                        TopoTreeNode(
                            id = "CUST_${cust.id}",
                            kind = TopoNodeKind.CUSTOMER,
                            title = cust.name.ifBlank { cust.username },
                            subtitle = rxStr?.let { "$it dBm" } ?: cust.packageName.orEmpty().ifBlank { st },
                            linkLabel = if (!cust.odpPort.isNullOrBlank()) "Port ${cust.odpPort}" else (rxStr ?: "Drop FO"),
                            status = st,
                            area = OdcOdpAreaRef(cust.area),
                            customerObj = cust,
                            pppoeSecret = sec,
                            acsDevice = acs
                        )
                    )
                }
            }
            return odpNode
        }

        fun buildRasioTreeNode(rasio: RasioItem): TopoTreeNode? {
            val childOdps = filteredOdps.filter { it.odcId == "-${rasio.id}" }
            val odpNodes = childOdps.mapIndexedNotNull { idx, odp ->
                buildOdpTreeNode(odp, if (idx % 2 == 0) "Out A" else "Out B")
            }
            val rasioMatchesQuery = q.isBlank() || rasio.name.contains(q, true) || rasio.size.contains(q, true)
            if (q.isNotBlank() && !rasioMatchesQuery && odpNodes.isEmpty()) return null
            if (statusFilter != "ALL" && odpNodes.isEmpty()) return null

            return TopoTreeNode(
                id = "RASIO_${rasio.id}",
                kind = TopoNodeKind.RASIO,
                title = rasio.name,
                subtitle = "Rasio ${rasio.size.ifBlank { "-" }} • 2 Port (A & B)",
                linkLabel = rasio.portInput.ifBlank { "Feeder FO" }.take(12),
                badgeText = rasio.size,
                status = "ACTIVE",
                area = OdcOdpAreaRef(rasio.area),
                rasioObj = rasio,
                usedPorts = childOdps.size.coerceAtMost(2),
                totalPorts = 2,
                children = odpNodes.toMutableList()
            )
        }

        fun buildOdcTreeNode(odc: OdcItem): TopoTreeNode? {
            val rasioChildren = filteredRasios.filter {
                it.portInput.contains(odc.name, ignoreCase = true) ||
                    (it.portInput.isBlank() && it.area.equals(odc.area, true) && filteredOdcs.count { o -> o.area.equals(odc.area, true) } == 1)
            }
            val directOdps = filteredOdps.filter { it.odcId == odc.id }

            val childNodes = mutableListOf<TopoTreeNode>()
            rasioChildren.forEach { r -> buildRasioTreeNode(r)?.let { childNodes.add(it) } }
            directOdps.forEachIndexed { idx, odp ->
                buildOdpTreeNode(odp, "PON ${idx + 1}")?.let { childNodes.add(it) }
            }

            val odcMatches = q.isBlank() || odc.name.contains(q, true)
            if (q.isNotBlank() && !odcMatches && childNodes.isEmpty()) return null
            if (statusFilter != "ALL" && childNodes.isEmpty()) return null

            return TopoTreeNode(
                id = "ODC_${odc.id}",
                kind = TopoNodeKind.ODC,
                title = odc.name,
                subtitle = "${odc.portCount} Port OLT/ODC",
                linkLabel = odc.portInput.ifBlank { "Fiber Trunk" }.take(12),
                status = "ACTIVE",
                area = OdcOdpAreaRef(odc.area),
                odcObj = odc,
                usedPorts = childNodes.size,
                totalPorts = odc.portCount,
                children = childNodes
            )
        }

        val attachedRasioIds = mutableSetOf<String>()
        val attachedOdpIds = mutableSetOf<String>()
        val allOdcBuilt = mutableMapOf<String, TopoTreeNode>()

        filteredOdcs.forEach { odc ->
            buildOdcTreeNode(odc)?.let { built ->
                allOdcBuilt[odc.id] = built
                fun collectIds(n: TopoTreeNode) {
                    n.rasioObj?.let { attachedRasioIds.add(it.id) }
                    n.odpObj?.let { attachedOdpIds.add(it.id) }
                    n.children.forEach { collectIds(it) }
                }
                collectIds(built)
            }
        }

        val areaNodes = visibleAreas.mapNotNull { area ->
            val areaOdcs = filteredOdcs.filter { it.area.equals(area.name, true) }
                .mapNotNull { allOdcBuilt[it.id] }
            val areaOrphanRasios = filteredRasios.filter {
                it.id !in attachedRasioIds && it.area.equals(area.name, true)
            }.mapNotNull { r ->
                buildRasioTreeNode(r)?.also { built ->
                    fun collectOdp(n: TopoTreeNode) {
                        n.odpObj?.let { attachedOdpIds.add(it.id) }
                        n.children.forEach { collectOdp(it) }
                    }
                    collectOdp(built)
                }
            }
            val areaOrphanOdps = filteredOdps.filter {
                it.id !in attachedOdpIds && !it.odcId.startsWith("-100000") && it.area.equals(area.name, true)
            }.mapNotNull { buildOdpTreeNode(it, "Direct FO") }

            val allAreaChildren = areaOdcs + areaOrphanRasios + areaOrphanOdps
            if (q.isNotBlank() && !area.name.contains(q, true) && allAreaChildren.isEmpty()) return@mapNotNull null
            if (statusFilter != "ALL" && allAreaChildren.isEmpty()) return@mapNotNull null

            TopoTreeNode(
                id = "AREA_${area.id}",
                kind = TopoNodeKind.AREA,
                title = area.name,
                subtitle = area.routerIp.ifBlank { "Router Area" },
                linkLabel = "WAN1",
                status = if (area.routerIp.isNotBlank()) "ONLINE" else "ACTIVE",
                area = OdcOdpAreaRef(area.name),
                areaObj = area,
                children = allAreaChildren.toMutableList()
            )
        }

        rootNode.children.addAll(areaNodes)

        // Any ODC/Rasio/ODP not belonging to an Area
        val attachedAreaNames = visibleAreas.map { it.name.lowercase() }.toSet()
        val extraOdcs = filteredOdcs.filter { it.area.lowercase() !in attachedAreaNames }
            .mapNotNull { allOdcBuilt[it.id] }
        val extraOdps = filteredOdps.filter { it.id !in attachedOdpIds && !it.odcId.startsWith("-100000") }
            .mapNotNull { buildOdpTreeNode(it, "Standalone") }
        rootNode.children.addAll(extraOdcs)
        rootNode.children.addAll(extraOdps)

        rootNode
    }

    val layout = remember(treeRoot, collapsedIds) {
        layoutTopoTree(treeRoot, collapsedIds)
    }

    fun fitTreeToScreen(targetScale: Float? = null) {
        if (viewportSize.width <= 0 || viewportSize.height <= 0) return
        val canvasPxW = with(density) { layout.canvasWidthDp.dp.toPx() }
        val canvasPxH = with(density) { layout.canvasHeightDp.dp.toPx() }
        val autoScale = minOf(
            (viewportSize.width * 0.92f) / canvasPxW,
            (viewportSize.height * 0.85f) / canvasPxH,
            1.0f
        ).coerceIn(0.42f, 1.25f)
        val newScale = targetScale ?: autoScale
        scale = newScale
        val scaledW = canvasPxW * newScale
        val xOffset = (viewportSize.width - scaledW) / 2f
        val yOffset = with(density) { 12.dp.toPx() }
        panOffset = Offset(xOffset, yOffset)
    }

    LaunchedEffect(viewportSize, isLoading) {
        if (!hasAutoCentered && !isLoading && viewportSize.width > 0) {
            hasAutoCentered = true
            fitTreeToScreen()
        }
    }

    fun collectAllCollapsibleIds(node: TopoTreeNode, acc: MutableSet<String>) {
        if (node.children.isNotEmpty() && node.id != "CLOUD_ROOT") {
            acc.add(node.id)
        }
        node.children.forEach { collectAllCollapsibleIds(it, acc) }
    }

    val isAllExpanded = collapsedIds.isEmpty()

    val onCount = remember(customerList, pppoeMap, acsMap) { customerList.count { resolveCustLive(it).first == "ONLINE" } }
    val offCount = remember(customerList, pppoeMap, acsMap) { customerList.count { resolveCustLive(it).first == "OFFLINE" } }
    val isoCount = remember(customerList, pppoeMap, acsMap) { customerList.count { resolveCustLive(it).first == "ISOLIR" } }

    Scaffold(
        containerColor = bgMain,
        topBar = {
            TopAppBar(
                title = {
                    Column {
                        Text("Aktual Topologi FTTH", color = textMain, fontSize = 17.sp, fontWeight = FontWeight.Bold)
                        Text(
                            "Tap ikon perangkat untuk detail • $onCount Online • $offCount Offline • $isoCount Isolir",
                            color = textSecondary,
                            fontSize = 11.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                },
                navigationIcon = {
                    IconButton(onClick = onBack, modifier = Modifier.testTag("btn_back_topology")) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Kembali", tint = textMain)
                    }
                },
                actions = {
                    IconButton(
                        onClick = {
                            if (isAllExpanded) {
                                // Collapse ODP level so tree stays compact
                                val collapseOdps = mutableSetOf<String>()
                                fun walk(n: TopoTreeNode) {
                                    if (n.kind == TopoNodeKind.ODP && n.children.isNotEmpty()) collapseOdps.add(n.id)
                                    n.children.forEach { walk(it) }
                                }
                                walk(treeRoot)
                                collapsedIds = if (collapseOdps.isNotEmpty()) collapseOdps else buildSet {
                                    collectAllCollapsibleIds(treeRoot, this)
                                }
                            } else {
                                collapsedIds = emptySet()
                            }
                        },
                        modifier = Modifier.testTag("btn_toggle_expand_topology")
                    ) {
                        Icon(
                            imageVector = if (isAllExpanded) Icons.Default.UnfoldLess else Icons.Default.UnfoldMore,
                            contentDescription = "Buka/Tutup Cabang",
                            tint = textMain
                        )
                    }
                    IconButton(onClick = { loadTopology() }, modifier = Modifier.testTag("btn_refresh_topology")) {
                        Icon(Icons.Default.Refresh, contentDescription = "Segarkan Topologi", tint = accentBlue)
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = headerBg)
            )
        }
    ) { innerPadding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
        ) {
            if (isLoading) {
                LinearProgressIndicator(modifier = Modifier.fillMaxWidth(), color = accentBlue, trackColor = cardBorder)
            }

            // Compact Search + Filter Toolbar (matching Ruijie Cloud top bar)
            Surface(
                color = headerBg,
                border = BorderStroke(1.dp, cardBorder),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        OutlinedTextField(
                            value = searchQuery,
                            onValueChange = { searchQuery = it },
                            placeholder = { Text("Pilih / cari perangkat & pelanggan...", fontSize = 12.sp, color = textSecondary) },
                            leadingIcon = { Icon(Icons.Default.Search, contentDescription = null, tint = textSecondary, modifier = Modifier.size(18.dp)) },
                            trailingIcon = {
                                if (searchQuery.isNotEmpty()) {
                                    IconButton(onClick = { searchQuery = "" }) {
                                        Icon(Icons.Default.Close, contentDescription = "Hapus", tint = textSecondary, modifier = Modifier.size(16.dp))
                                    }
                                }
                            },
                            singleLine = true,
                            textStyle = LocalTextStyle.current.copy(fontSize = 12.sp, color = textMain),
                            colors = OutlinedTextFieldDefaults.colors(
                                focusedBorderColor = accentBlue,
                                unfocusedBorderColor = cardBorder,
                                focusedContainerColor = canvasBg,
                                unfocusedContainerColor = canvasBg
                            ),
                            shape = RoundedCornerShape(10.dp),
                            modifier = Modifier.weight(1f)
                        )

                        FilterChip(
                            selected = showCustomerNodes,
                            onClick = { showCustomerNodes = !showCustomerNodes },
                            leadingIcon = {
                                Icon(
                                    imageVector = if (showCustomerNodes) Icons.Default.Visibility else Icons.Default.VisibilityOff,
                                    contentDescription = null,
                                    modifier = Modifier.size(15.dp)
                                )
                            },
                            label = { Text("ONT", fontSize = 11.sp, fontWeight = FontWeight.SemiBold) }
                        )
                    }

                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        val areas = listOf("Semua Area") + areaList.map { it.name }.distinct()
                        areas.forEach { areaName ->
                            FilterChip(
                                selected = selectedArea == areaName,
                                onClick = { selectedArea = areaName },
                                label = { Text(areaName, fontSize = 11.sp) }
                            )
                        }
                        listOf("ALL" to "Semua Status", "ONLINE" to "Online", "OFFLINE" to "Offline", "ISOLIR" to "Isolir").forEach { (code, lbl) ->
                            FilterChip(
                                selected = statusFilter == code,
                                onClick = { statusFilter = code },
                                label = { Text(lbl, fontSize = 11.sp) }
                            )
                        }
                    }
                }
            }

            // Iconic Interactive Tree Viewport
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(canvasBg)
                    .onSizeChanged { viewportSize = it }
                    .pointerInput(Unit) {
                        detectTransformGestures { centroid, pan, zoom, _ ->
                            val oldScale = scale
                            val newScale = (oldScale * zoom).coerceIn(0.32f, 2.25f)
                            val factor = if (oldScale != 0f) newScale / oldScale else 1f
                            panOffset = (panOffset - centroid) * factor + centroid + pan
                            scale = newScale
                        }
                    }
            ) {
                // Transformed Tree Layer
                Box(
                    modifier = Modifier
                        .graphicsLayer {
                            translationX = panOffset.x
                            translationY = panOffset.y
                            scaleX = scale
                            scaleY = scale
                            transformOrigin = androidx.compose.ui.graphics.TransformOrigin(0f, 0f)
                        }
                        .size(layout.canvasWidthDp.dp, layout.canvasHeightDp.dp)
                ) {
                    // Edge & Bus Connector Canvas
                    Canvas(modifier = Modifier.fillMaxSize()) {
                        // Subtle diagram grid
                        val stepPx = 36.dp.toPx()
                        val gridColor = if (isDark) Color(0xFF1A2336) else Color(0xFFF1F5F9)
                        var gx = 0f
                        while (gx < size.width) {
                            drawLine(gridColor, Offset(gx, 0f), Offset(gx, size.height), strokeWidth = 1f)
                            gx += stepPx
                        }
                        var gy = 0f
                        while (gy < size.height) {
                            drawLine(gridColor, Offset(0f, gy), Offset(size.width, gy), strokeWidth = 1f)
                            gy += stepPx
                        }

                        // Group edges by parent to draw clean Ruijie-style orthogonal distribution bus
                        val edgesByParent = layout.edges.groupBy { it.parent.node.id }
                        edgesByParent.values.forEach { childEdges ->
                            if (childEdges.isEmpty()) return@forEach
                            val parent = childEdges.first().parent
                            val px = parent.centerX.dp.toPx()
                            val py = (parent.topY + TOPO_NODE_TOTAL_H_DP - 4f).dp.toPx()
                            val childTopOffsets = childEdges.map { it.child.topY.dp.toPx() }.minOrNull() ?: (py + 40.dp.toPx())
                            val busY = py + (childTopOffsets - py) * 0.44f

                            val stemColor = when (parent.node.kind) {
                                TopoNodeKind.CLOUD -> lineOnlineColor
                                else -> lineFiberColor
                            }
                            val strokeW = 2.dp.toPx()

                            if (childEdges.size == 1) {
                                val child = childEdges.first().child
                                val cx = child.centerX.dp.toPx()
                                val cy = (child.topY + 4f).dp.toPx()
                                val eColor = edgeColorForChild(child.node, lineOnlineColor, lineFiberColor, lineOfflineColor, lineIsolirColor)
                                val isDashed = child.node.kind == TopoNodeKind.CUSTOMER && child.node.status == "OFFLINE"
                                val effect = if (isDashed) PathEffect.dashPathEffect(floatArrayOf(10f, 8f), 0f) else null

                                if (kotlin.math.abs(cx - px) < 2f) {
                                    drawLine(eColor, Offset(px, py), Offset(cx, cy), strokeWidth = strokeW, pathEffect = effect)
                                } else {
                                    drawLine(eColor, Offset(px, py), Offset(px, busY), strokeWidth = strokeW, pathEffect = effect)
                                    drawLine(eColor, Offset(px, busY), Offset(cx, busY), strokeWidth = strokeW, pathEffect = effect)
                                    drawLine(eColor, Offset(cx, busY), Offset(cx, cy), strokeWidth = strokeW, pathEffect = effect)
                                }
                            } else {
                                // Parent stem down to bus
                                drawLine(stemColor, Offset(px, py), Offset(px, busY), strokeWidth = strokeW)

                                val minChildX = childEdges.minOf { it.child.centerX.dp.toPx() }
                                val maxChildX = childEdges.maxOf { it.child.centerX.dp.toPx() }
                                val busStartX = minOf(px, minChildX)
                                val busEndX = maxOf(px, maxChildX)
                                drawLine(stemColor, Offset(busStartX, busY), Offset(busEndX, busY), strokeWidth = strokeW)

                                // Drop vertical leg to each child
                                childEdges.forEach { edge ->
                                    val cx = edge.child.centerX.dp.toPx()
                                    val cy = (edge.child.topY + 4f).dp.toPx()
                                    val eColor = edgeColorForChild(edge.child.node, lineOnlineColor, lineFiberColor, lineOfflineColor, lineIsolirColor)
                                    val isDashed = edge.child.node.kind == TopoNodeKind.CUSTOMER && edge.child.node.status == "OFFLINE"
                                    val effect = if (isDashed) PathEffect.dashPathEffect(floatArrayOf(10f, 8f), 0f) else null
                                    drawLine(eColor, Offset(cx, busY), Offset(cx, cy), strokeWidth = strokeW, pathEffect = effect)
                                }
                            }
                        }
                    }

                    // Link Label Pills on Vertical Child Drops
                    layout.edges.forEach { edge ->
                        val label = edge.child.node.linkLabel
                        if (label.isNotBlank()) {
                            val cxPx = with(density) { (edge.child.centerX - 36f).dp.roundToPx() }
                            val dropTop = edge.parent.topY + TOPO_NODE_TOTAL_H_DP - 4f
                            val busYDp = dropTop + (edge.child.topY - dropTop) * 0.44f
                            val labelYDp = busYDp + (edge.child.topY - busYDp) * 0.34f
                            val labelYPx = with(density) { labelYDp.dp.roundToPx() }

                            Box(
                                modifier = Modifier
                                    .offset { IntOffset(cxPx, labelYPx) }
                                    .width(72.dp),
                                contentAlignment = Alignment.Center
                            ) {
                                Surface(
                                    color = canvasBg.copy(alpha = 0.94f),
                                    shape = RoundedCornerShape(4.dp)
                                ) {
                                    Text(
                                        text = label,
                                        color = textSecondary,
                                        fontSize = 8.sp,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.padding(horizontal = 4.dp, vertical = 1.dp)
                                    )
                                }
                            }
                        }
                    }

                    // Iconic Device Nodes
                    layout.placedNodes.forEach { placed ->
                        val node = placed.node
                        val xPx = with(density) { (placed.centerX - TOPO_NODE_W_DP / 2f).dp.roundToPx() }
                        val yPx = with(density) { placed.topY.dp.roundToPx() }
                        val isSelected = selectedNode?.id == node.id
                        val isCollapsed = node.id in collapsedIds
                        val hasChildren = node.children.isNotEmpty()

                        TopoDeviceNodeView(
                            node = node,
                            isSelected = isSelected,
                            isCollapsed = isCollapsed,
                            hasChildren = hasChildren,
                            descendantCount = placed.totalDescendantsCount,
                            isDark = isDark,
                            textMain = textMain,
                            textSecondary = textSecondary,
                            accentBlue = accentBlue,
                            onTapIcon = { selectedNode = node },
                            onToggleBranch = {
                                collapsedIds = if (isCollapsed) collapsedIds - node.id else collapsedIds + node.id
                            },
                            modifier = Modifier
                                .offset { IntOffset(xPx, yPx) }
                                .width(TOPO_NODE_W_DP.dp)
                                .height(TOPO_NODE_TOTAL_H_DP.dp)
                        )
                    }
                }

                // Empty State Overlay when no infrastructure exists
                if (!isLoading && treeRoot.children.isEmpty()) {
                    Box(
                        modifier = Modifier.fillMaxSize(),
                        contentAlignment = Alignment.Center
                    ) {
                        Surface(
                            color = cardBg,
                            border = BorderStroke(1.dp, cardBorder),
                            shape = RoundedCornerShape(16.dp),
                            modifier = Modifier.padding(24.dp)
                        ) {
                            Column(
                                modifier = Modifier.padding(20.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Icon(Icons.Default.AccountTree, contentDescription = null, tint = textSecondary, modifier = Modifier.size(36.dp))
                                Text("Belum ada node topologi yang cocok", color = textMain, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                                Text("Pastikan data ODC, Rasio, ODP, atau filter pencarian sudah sesuai.", color = textSecondary, fontSize = 12.sp, textAlign = TextAlign.Center)
                            }
                        }
                    }
                }

                // Bottom-Left Legend (matching Ruijie Cloud screenshot)
                Surface(
                    color = cardBg.copy(alpha = 0.92f),
                    border = BorderStroke(1.dp, cardBorder),
                    shape = RoundedCornerShape(10.dp),
                    shadowElevation = 2.dp,
                    modifier = Modifier
                        .align(Alignment.BottomStart)
                        .padding(12.dp)
                ) {
                    Column(
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        TopoLegendItem(lineOnlineColor, "Uplink / ONT Online", textSecondary)
                        TopoLegendItem(lineFiberColor, "Fiber (ODC / Rasio / ODP)", textSecondary)
                        TopoLegendItem(lineOfflineColor, "ONT Offline", textSecondary, dashed = true)
                        TopoLegendItem(lineIsolirColor, "Isolir / Gangguan", textSecondary)
                    }
                }

                // Bottom-Right Floating Zoom / Fit Controls (matching Ruijie Cloud screenshot)
                Column(
                    modifier = Modifier
                        .align(Alignment.BottomEnd)
                        .padding(12.dp),
                    horizontalAlignment = Alignment.End,
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Surface(
                        color = cardBg.copy(alpha = 0.95f),
                        border = BorderStroke(1.dp, cardBorder),
                        shape = RoundedCornerShape(12.dp),
                        shadowElevation = 3.dp
                    ) {
                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            IconButton(
                                onClick = { fitTreeToScreen() },
                                modifier = Modifier.size(40.dp).testTag("btn_topo_fit")
                            ) {
                                Icon(Icons.Default.FitScreen, contentDescription = "Reset Posisi & Zoom", tint = textMain, modifier = Modifier.size(18.dp))
                            }
                            HorizontalDivider(color = cardBorder, thickness = 1.dp, modifier = Modifier.width(28.dp))
                            IconButton(
                                onClick = { scale = (scale + 0.18f).coerceAtMost(2.25f) },
                                modifier = Modifier.size(40.dp).testTag("btn_topo_zoom_in")
                            ) {
                                Icon(Icons.Default.Add, contentDescription = "Perbesar", tint = textMain, modifier = Modifier.size(18.dp))
                            }
                            HorizontalDivider(color = cardBorder, thickness = 1.dp, modifier = Modifier.width(28.dp))
                            IconButton(
                                onClick = { scale = (scale - 0.18f).coerceAtLeast(0.32f) },
                                modifier = Modifier.size(40.dp).testTag("btn_topo_zoom_out")
                            ) {
                                Icon(Icons.Default.Remove, contentDescription = "Perkecil", tint = textMain, modifier = Modifier.size(18.dp))
                            }
                        }
                    }

                    if (lastUpdatedText != "-") {
                        Surface(
                            color = cardBg.copy(alpha = 0.92f),
                            border = BorderStroke(1.dp, cardBorder),
                            shape = RoundedCornerShape(8.dp)
                        ) {
                            Text(
                                text = "Diperbarui: $lastUpdatedText",
                                color = textSecondary,
                                fontSize = 9.sp,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                            )
                        }
                    }
                }
            }
        }
    }

    // Modal Bottom Sheet: Tap Icon to Display Info
    val activeDetailNode = selectedNode
    if (activeDetailNode != null) {
        ModalBottomSheet(
            onDismissRequest = { selectedNode = null },
            containerColor = cardBg,
            contentColor = textMain
        ) {
            TopoNodeInfoSheetContent(
                node = activeDetailNode,
                isCollapsed = activeDetailNode.id in collapsedIds,
                textMain = textMain,
                textSecondary = textSecondary,
                cardBorder = cardBorder,
                accentBlue = accentBlue,
                isDark = isDark,
                onToggleExpand = {
                    val id = activeDetailNode.id
                    collapsedIds = if (id in collapsedIds) collapsedIds - id else collapsedIds + id
                },
                onSelectChildNode = { child -> selectedNode = child },
                onOpenCustomerDetail = { custId ->
                    selectedNode = null
                    onNavigateToCustomerDetail(custId)
                },
                onClose = { selectedNode = null }
            )
        }
    }
}

private fun edgeColorForChild(
    child: TopoTreeNode,
    onlineColor: Color,
    fiberColor: Color,
    offlineColor: Color,
    isolirColor: Color
): Color {
    return when (child.kind) {
        TopoNodeKind.CUSTOMER -> when (child.status) {
            "ONLINE" -> onlineColor
            "ISOLIR" -> isolirColor
            else -> offlineColor
        }
        TopoNodeKind.AREA -> onlineColor
        else -> fiberColor
    }
}

@Composable
private fun TopoLegendItem(
    color: Color,
    label: String,
    textColor: Color,
    dashed: Boolean = false
) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Canvas(modifier = Modifier.width(18.dp).height(6.dp)) {
            drawLine(
                color = color,
                start = Offset(0f, size.height / 2f),
                end = Offset(size.width, size.height / 2f),
                strokeWidth = 2.dp.toPx(),
                pathEffect = if (dashed) PathEffect.dashPathEffect(floatArrayOf(6f, 4f), 0f) else null
            )
        }
        Text(label, color = textColor, fontSize = 10.sp)
    }
}

@Composable
private fun TopoDeviceNodeView(
    node: TopoTreeNode,
    isSelected: Boolean,
    isCollapsed: Boolean,
    hasChildren: Boolean,
    descendantCount: Int,
    isDark: Boolean,
    textMain: Color,
    textSecondary: Color,
    accentBlue: Color,
    onTapIcon: () -> Unit,
    onToggleBranch: () -> Unit,
    modifier: Modifier = Modifier
) {
    val ringColor = when {
        isSelected -> accentBlue
        node.kind == TopoNodeKind.CUSTOMER && node.status == "ISOLIR" -> Color(0xFFEF4444)
        else -> Color.Transparent
    }

    Column(
        modifier = modifier,
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        // Clickable Icon Hitbox (opens Info Drawer / Sheet)
        Box(
            modifier = Modifier
                .width(74.dp)
                .height(48.dp)
                .clip(RoundedCornerShape(10.dp))
                .then(
                    if (ringColor != Color.Transparent) {
                        Modifier
                            .background(ringColor.copy(alpha = 0.12f))
                            .border(1.5.dp, ringColor, RoundedCornerShape(10.dp))
                    } else {
                        Modifier
                    }
                )
                .clickable(onClick = onTapIcon)
                .testTag("topo_node_${node.id}"),
            contentAlignment = Alignment.Center
        ) {
            Canvas(
                modifier = Modifier
                    .width(TOPO_ICON_BOX_W_DP.dp)
                    .height(TOPO_ICON_BOX_H_DP.dp)
            ) {
                drawHardwareNodeIcon(node, isDark)
            }

            // Optional compact badge (e.g. ODP 4/8 port pill or status dot)
            if (node.kind == TopoNodeKind.CUSTOMER) {
                val stColor = when (node.status) {
                    "ONLINE" -> Color(0xFF10B981)
                    "ISOLIR" -> Color(0xFFEF4444)
                    else -> Color(0xFFF97316)
                }
                Box(
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(top = 3.dp, end = 6.dp)
                        .size(9.dp)
                        .clip(CircleShape)
                        .background(stColor)
                        .border(1.5.dp, if (isDark) Color(0xFF0D1320) else Color.White, CircleShape)
                )
            }
        }

        // Device Title
        Text(
            text = node.title,
            color = textMain,
            fontSize = 10.sp,
            fontWeight = FontWeight.Bold,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            textAlign = TextAlign.Center,
            modifier = Modifier.padding(horizontal = 4.dp)
        )

        // Device Subtitle
        Text(
            text = node.subtitle,
            color = textSecondary,
            fontSize = 9.sp,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            textAlign = TextAlign.Center,
            modifier = Modifier.padding(horizontal = 4.dp)
        )

        // Branch Collapse / Expand Pill if node has children
        if (hasChildren && node.kind != TopoNodeKind.CLOUD) {
            Spacer(Modifier.height(2.dp))
            Surface(
                color = if (isCollapsed) accentBlue.copy(alpha = 0.16f) else (if (isDark) Color(0xFF1E293B) else Color(0xFFF1F5F9)),
                border = BorderStroke(1.dp, if (isCollapsed) accentBlue else (if (isDark) Color(0xFF334155) else Color(0xFFCBD5E1))),
                shape = CircleShape,
                modifier = Modifier
                    .clip(CircleShape)
                    .clickable(onClick = onToggleBranch)
            ) {
                Text(
                    text = if (isCollapsed) "+$descendantCount" else "−",
                    color = if (isCollapsed) accentBlue else textSecondary,
                    fontSize = 9.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 1.dp)
                )
            }
        }
    }
}

private fun DrawScope.drawHardwareNodeIcon(node: TopoTreeNode, isDark: Boolean) {
    val w = size.width
    val h = size.height
    val chassisTop = if (isDark) Color(0xFF2D3952) else Color(0xFFE5E9F0)
    val chassisFace = if (isDark) Color(0xFF1C2538) else Color(0xFF1E2430)
    val chassisBorder = if (isDark) Color(0xFF475569) else Color(0xFFCBD5E1)

    when (node.kind) {
        TopoNodeKind.CLOUD -> {
            // Crisp Ruijie-style Blue Internet Globe
            val cx = w / 2f
            val cy = h / 2f
            val r = minOf(w, h) * 0.42f
            val blue = Color(0xFF0284C7)
            drawCircle(blue.copy(alpha = 0.14f), radius = r * 1.15f, center = Offset(cx, cy))
            drawCircle(blue, radius = r, center = Offset(cx, cy), style = Stroke(width = 2.dp.toPx()))
            drawOval(
                color = blue,
                topLeft = Offset(cx - r * 0.48f, cy - r),
                size = Size(r * 0.96f, r * 2f),
                style = Stroke(width = 1.6.dp.toPx())
            )
            drawLine(blue, Offset(cx - r, cy), Offset(cx + r, cy), strokeWidth = 1.6.dp.toPx())
            drawLine(blue, Offset(cx - r * 0.85f, cy - r * 0.45f), Offset(cx + r * 0.85f, cy - r * 0.45f), strokeWidth = 1.2.dp.toPx())
            drawLine(blue, Offset(cx - r * 0.85f, cy + r * 0.45f), Offset(cx + r * 0.85f, cy + r * 0.45f), strokeWidth = 1.2.dp.toPx())
        }

        TopoNodeKind.AREA -> {
            // Router Box (matching Ruijie "R" chassis in screenshot)
            val topPoly = Path().apply {
                moveTo(w * 0.14f, h * 0.30f)
                lineTo(w * 0.86f, h * 0.30f)
                lineTo(w * 0.94f, h * 0.54f)
                lineTo(w * 0.06f, h * 0.54f)
                close()
            }
            drawPath(topPoly, chassisTop)
            drawPath(topPoly, chassisBorder, style = Stroke(width = 1.dp.toPx()))
            // Front Panel
            drawRoundRect(
                color = chassisFace,
                topLeft = Offset(w * 0.06f, h * 0.54f),
                size = Size(w * 0.88f, h * 0.28f),
                cornerRadius = CornerRadius(2.dp.toPx())
            )
            // Port & LED row
            for (i in 0..5) {
                val lx = w * (0.26f + i * 0.09f)
                val dotColor = if (i < 4) Color(0xFF10B981) else Color(0xFF64748B)
                drawCircle(dotColor, radius = 1.8.dp.toPx(), center = Offset(lx, h * 0.68f))
            }
            // Power LED left
            drawCircle(Color(0xFF38BDF8), radius = 2.dp.toPx(), center = Offset(w * 0.14f, h * 0.68f))
        }

        TopoNodeKind.ODC -> {
            // Wide Switch / OLT Rack Chassis (matching Ruijie "SW" chassis)
            val topPoly = Path().apply {
                moveTo(w * 0.08f, h * 0.34f)
                lineTo(w * 0.92f, h * 0.34f)
                lineTo(w * 0.97f, h * 0.55f)
                lineTo(w * 0.03f, h * 0.55f)
                close()
            }
            drawPath(topPoly, chassisTop)
            drawPath(topPoly, chassisBorder, style = Stroke(width = 1.dp.toPx()))
            drawRoundRect(
                color = chassisFace,
                topLeft = Offset(w * 0.03f, h * 0.55f),
                size = Size(w * 0.94f, h * 0.27f),
                cornerRadius = CornerRadius(2.dp.toPx())
            )
            // Purple ODC accent badge left
            drawCircle(Color(0xFFA855F7), radius = 2.4.dp.toPx(), center = Offset(w * 0.11f, h * 0.68f))
            // SFP port blocks
            for (i in 0..7) {
                val px = w * (0.20f + i * 0.088f)
                drawRect(
                    color = if (i % 2 == 0) Color(0xFF10B981) else Color(0xFF38BDF8),
                    topLeft = Offset(px, h * 0.62f),
                    size = Size(w * 0.05f, h * 0.12f)
                )
            }
        }

        TopoNodeKind.RASIO -> {
            // Compact Optical Splitter Module (Amber Prism / Splitter Box)
            val topPoly = Path().apply {
                moveTo(w * 0.20f, h * 0.26f)
                lineTo(w * 0.80f, h * 0.26f)
                lineTo(w * 0.88f, h * 0.54f)
                lineTo(w * 0.12f, h * 0.54f)
                close()
            }
            drawPath(topPoly, Color(0xFFF59E0B).copy(alpha = if (isDark) 0.28f else 0.22f))
            drawPath(topPoly, Color(0xFFF59E0B), style = Stroke(width = 1.3.dp.toPx()))
            drawRoundRect(
                color = chassisFace,
                topLeft = Offset(w * 0.12f, h * 0.54f),
                size = Size(w * 0.76f, h * 0.26f),
                cornerRadius = CornerRadius(3.dp.toPx())
            )
            // Split Y-branch graphic inside top
            val midX = w * 0.5f
            drawLine(Color(0xFFF59E0B), Offset(midX, h * 0.30f), Offset(midX, h * 0.40f), strokeWidth = 1.6.dp.toPx())
            drawLine(Color(0xFFF59E0B), Offset(midX, h * 0.40f), Offset(w * 0.34f, h * 0.49f), strokeWidth = 1.6.dp.toPx())
            drawLine(Color(0xFFF59E0B), Offset(midX, h * 0.40f), Offset(w * 0.66f, h * 0.49f), strokeWidth = 1.6.dp.toPx())
            // Dual output port dots
            drawCircle(Color(0xFFF59E0B), radius = 2.dp.toPx(), center = Offset(w * 0.35f, h * 0.67f))
            drawCircle(Color(0xFF10B981), radius = 2.dp.toPx(), center = Offset(w * 0.65f, h * 0.67f))
        }

        TopoNodeKind.ODP -> {
            // Optical Distribution Box (Blue ODP Terminal)
            val topPoly = Path().apply {
                moveTo(w * 0.18f, h * 0.25f)
                lineTo(w * 0.82f, h * 0.25f)
                lineTo(w * 0.89f, h * 0.54f)
                lineTo(w * 0.11f, h * 0.54f)
                close()
            }
            drawPath(topPoly, Color(0xFF3B82F6).copy(alpha = if (isDark) 0.28f else 0.18f))
            drawPath(topPoly, Color(0xFF3B82F6), style = Stroke(width = 1.3.dp.toPx()))
            drawRoundRect(
                color = chassisFace,
                topLeft = Offset(w * 0.11f, h * 0.54f),
                size = Size(w * 0.78f, h * 0.28f),
                cornerRadius = CornerRadius(3.dp.toPx())
            )
            // ODP fiber port dots
            for (i in 0..3) {
                drawCircle(
                    color = Color(0xFF60A5FA),
                    radius = 1.8.dp.toPx(),
                    center = Offset(w * (0.28f + i * 0.15f), h * 0.68f)
                )
            }
        }

        TopoNodeKind.CUSTOMER -> {
            // Customer Wi-Fi ONT / CPE Router with dual antennas + live LED
            val statusColor = when (node.status) {
                "ONLINE" -> Color(0xFF10B981)
                "ISOLIR" -> Color(0xFFEF4444)
                else -> Color(0xFFF97316)
            }
            val antennaColor = if (isDark) Color(0xFF94A3B8) else Color(0xFF475569)
            // Left & Right antennas
            drawLine(antennaColor, Offset(w * 0.28f, h * 0.36f), Offset(w * 0.24f, h * 0.12f), strokeWidth = 2.2.dp.toPx(), cap = StrokeCap.Round)
            drawLine(antennaColor, Offset(w * 0.72f, h * 0.36f), Offset(w * 0.76f, h * 0.12f), strokeWidth = 2.2.dp.toPx(), cap = StrokeCap.Round)
            // ONT top shell
            val topPoly = Path().apply {
                moveTo(w * 0.20f, h * 0.34f)
                lineTo(w * 0.80f, h * 0.34f)
                lineTo(w * 0.88f, h * 0.57f)
                lineTo(w * 0.12f, h * 0.57f)
                close()
            }
            drawPath(topPoly, chassisTop)
            drawPath(topPoly, statusColor.copy(alpha = 0.75f), style = Stroke(width = 1.2.dp.toPx(), join = StrokeJoin.Round))
            // Front body
            drawRoundRect(
                color = chassisFace,
                topLeft = Offset(w * 0.12f, h * 0.57f),
                size = Size(w * 0.76f, h * 0.26f),
                cornerRadius = CornerRadius(3.dp.toPx())
            )
            // Status LED bar
            drawCircle(statusColor, radius = 2.4.dp.toPx(), center = Offset(w * 0.24f, h * 0.70f))
            drawCircle(statusColor, radius = 2.dp.toPx(), center = Offset(w * 0.38f, h * 0.70f))
            drawCircle(Color(0xFF38BDF8), radius = 2.dp.toPx(), center = Offset(w * 0.52f, h * 0.70f))
        }
    }
}

@Composable
private fun TopoNodeInfoSheetContent(
    node: TopoTreeNode,
    isCollapsed: Boolean,
    textMain: Color,
    textSecondary: Color,
    cardBorder: Color,
    accentBlue: Color,
    isDark: Boolean,
    onToggleExpand: () -> Unit,
    onSelectChildNode: (TopoTreeNode) -> Unit,
    onOpenCustomerDetail: (String) -> Unit,
    onClose: () -> Unit
) {
    val kindLabel = when (node.kind) {
        TopoNodeKind.CLOUD -> "CLOUD ROOT"
        TopoNodeKind.AREA -> "ROUTER AREA / GATEWAY"
        TopoNodeKind.ODC -> "ODC (OPTICAL CABINET)"
        TopoNodeKind.RASIO -> "SPLITTER RASIO"
        TopoNodeKind.ODP -> "ODP DISTRIBUSI"
        TopoNodeKind.CUSTOMER -> "ONT PELANGGAN"
    }
    val statusColor = when (node.status) {
        "ONLINE", "ACTIVE" -> Color(0xFF10B981)
        "ISOLIR" -> Color(0xFFEF4444)
        else -> Color(0xFFF97316)
    }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp)
            .padding(bottom = 28.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        // Header Row with Hardware Icon + Title + Status Badge
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Box(
                modifier = Modifier
                    .size(56.dp)
                    .clip(RoundedCornerShape(14.dp))
                    .background(if (isDark) Color(0xFF0F172A) else Color(0xFFF1F5F9))
                    .border(1.dp, cardBorder, RoundedCornerShape(14.dp)),
                contentAlignment = Alignment.Center
            ) {
                Canvas(modifier = Modifier.width(48.dp).height(34.dp)) {
                    drawHardwareNodeIcon(node, isDark)
                }
            }
            Column(modifier = Modifier.weight(1f)) {
                Text(kindLabel, color = accentBlue, fontSize = 10.sp, fontWeight = FontWeight.Bold)
                Text(node.title, color = textMain, fontSize = 17.sp, fontWeight = FontWeight.Bold)
                Text(node.subtitle, color = textSecondary, fontSize = 12.sp)
            }
            Surface(
                color = statusColor.copy(alpha = 0.14f),
                border = BorderStroke(1.dp, statusColor.copy(alpha = 0.4f)),
                shape = CircleShape
            ) {
                Text(
                    text = node.status,
                    color = statusColor,
                    fontSize = 10.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                )
            }
        }

        HorizontalDivider(color = cardBorder)

        // Detailed Spec Table per Node Kind
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            when (node.kind) {
                TopoNodeKind.CLOUD -> {
                    TopoDetailRow("Total Area Aktif", "${node.children.size} Area", textMain, textSecondary)
                    TopoDetailRow("Total Node Turunan", "${countAllDescendants(node)} Perangkat & Pelanggan", textMain, textSecondary)
                }
                TopoNodeKind.AREA -> {
                    val a = node.areaObj
                    TopoDetailRow("Nama Area", a?.name.orEmpty().ifBlank { node.title }, textMain, textSecondary)
                    TopoDetailRow("IP Router Mikrotik", a?.routerIp.orEmpty().ifBlank { "-" }, textMain, textSecondary, mono = true)
                    TopoDetailRow("Domain API", a?.apiDomain.orEmpty().ifBlank { "-" }, textMain, textSecondary)
                    TopoDetailRow("Keterangan", a?.description.orEmpty().ifBlank { "-" }, textMain, textSecondary)
                    TopoDetailRow("ODC / Cabang Langsung", "${node.children.size} node", textMain, textSecondary)
                }
                TopoNodeKind.ODC -> {
                    val o = node.odcObj
                    TopoDetailRow("Area", o?.area.orEmpty().ifBlank { "-" }, textMain, textSecondary)
                    TopoDetailRow("Lokasi", o?.location.orEmpty().ifBlank { "-" }, textMain, textSecondary)
                    TopoDetailRow("Kapasitas Port", "${o?.portCount ?: 0} Port", textMain, textSecondary)
                    TopoDetailRow("Feeder / Port Input", o?.portInput.orEmpty().ifBlank { "-" }, textMain, textSecondary)
                    TopoDetailRow("Redaman In / Out", "${o?.redamanIn.orEmpty().ifBlank { "-" }} / ${o?.redamanOut.orEmpty().ifBlank { "-" }} dBm", textMain, textSecondary, mono = true)
                    val gps = if (!o?.latitude.isNullOrBlank() && !o?.longitude.isNullOrBlank()) "${o?.latitude}, ${o?.longitude}" else "Belum diatur"
                    TopoDetailRow("Koordinat GPS", gps, textMain, textSecondary, mono = true)
                }
                TopoNodeKind.RASIO -> {
                    val r = node.rasioObj
                    TopoDetailRow("Area", r?.area.orEmpty().ifBlank { "-" }, textMain, textSecondary)
                    TopoDetailRow("Ukuran Splitter", r?.size.orEmpty().ifBlank { "-" }, textMain, textSecondary)
                    TopoDetailRow("Kapasitas Port", "2 Port (Port A & Port B)", textMain, textSecondary)
                    TopoDetailRow("Port Input", r?.portInput.orEmpty().ifBlank { "-" }, textMain, textSecondary)
                    TopoDetailRow("Redaman In", "${r?.redamanIn.orEmpty().ifBlank { "-" }} dBm", textMain, textSecondary, mono = true)
                    TopoDetailRow("Redaman Out A / B", "${r?.redamanOutA.orEmpty().ifBlank { "-" }} / ${r?.redamanOutB.orEmpty().ifBlank { "-" }} dBm", textMain, textSecondary, mono = true)
                    val gps = if (!r?.latitude.isNullOrBlank() && !r?.longitude.isNullOrBlank()) "${r?.latitude}, ${r?.longitude}" else "Belum diatur"
                    TopoDetailRow("Koordinat GPS", gps, textMain, textSecondary, mono = true)
                }
                TopoNodeKind.ODP -> {
                    val p = node.odpObj
                    TopoDetailRow("Area", p?.area.orEmpty().ifBlank { "-" }, textMain, textSecondary)
                    TopoDetailRow("Terpakai / Kapasitas", "${node.usedPorts} / ${node.totalPorts} Port", textMain, textSecondary)
                    TopoDetailRow("Port Input", p?.portInput.orEmpty().ifBlank { "-" }, textMain, textSecondary)
                    TopoDetailRow("Redaman In / Out", "${p?.redamanIn.orEmpty().ifBlank { "-" }} / ${p?.redamanOut.orEmpty().ifBlank { "-" }} dBm", textMain, textSecondary, mono = true)
                    val gps = if (!p?.latitude.isNullOrBlank() && !p?.longitude.isNullOrBlank()) "${p?.latitude}, ${p?.longitude}" else "Belum diatur"
                    TopoDetailRow("Koordinat GPS", gps, textMain, textSecondary, mono = true)
                }
                TopoNodeKind.CUSTOMER -> {
                    val c = node.customerObj
                    val sec = node.pppoeSecret
                    val acs = node.acsDevice
                    TopoDetailRow("PPPoE Username", c?.pppoeSecret?.ifBlank { c.username } ?: c?.username.orEmpty(), textMain, textSecondary, mono = true)
                    TopoDetailRow("Paket", c?.packageName.orEmpty().ifBlank { "-" }, textMain, textSecondary)
                    TopoDetailRow("Area / Port ODP", "${c?.area.orEmpty().ifBlank { "-" }} • Port ${c?.odpPort.orEmpty().ifBlank { "-" }}", textMain, textSecondary)
                    TopoDetailRow("IP Address Aktif", sec?.ipAddress.orEmpty().ifBlank { acs?.ipAddress.orEmpty().ifBlank { "-" } }, textMain, textSecondary, mono = true)
                    TopoDetailRow("Uptime", sec?.uptime.orEmpty().ifBlank { acs?.uptime.orEmpty().ifBlank { "-" } }, textMain, textSecondary)
                    TopoDetailRow("SN Modem", c?.getEffectiveSnModem().orEmpty().ifBlank { acs?.serialNumber.orEmpty().ifBlank { "-" } }, textMain, textSecondary, mono = true)
                    TopoDetailRow("Rx Power ONT", acs?.rxPower.orEmpty().ifBlank { "-" }, textMain, textSecondary, mono = true)
                    TopoDetailRow("SSID Wi-Fi ONT", acs?.ssid.orEmpty().ifBlank { "-" }, textMain, textSecondary)
                    TopoDetailRow("Perangkat Terhubung", "${acs?.connectedUsers ?: 0} perangkat", textMain, textSecondary)
                }
            }
        }

        // Quick Children Preview to Jump Directly
        if (node.children.isNotEmpty()) {
            HorizontalDivider(color = cardBorder)
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("Cabang Langsung (${node.children.size})", color = textMain, fontSize = 13.sp, fontWeight = FontWeight.Bold)
                if (node.kind != TopoNodeKind.CLOUD) {
                    TextButton(onClick = onToggleExpand) {
                        Text(if (isCollapsed) "Buka di Pohon" else "Tutup di Pohon", fontSize = 12.sp)
                    }
                }
            }
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                node.children.take(8).forEach { child ->
                    val cColor = when (child.status) {
                        "ONLINE", "ACTIVE" -> Color(0xFF10B981)
                        "ISOLIR" -> Color(0xFFEF4444)
                        else -> Color(0xFFF97316)
                    }
                    Surface(
                        color = if (isDark) Color(0xFF0F172A) else Color(0xFFF8FAFC),
                        border = BorderStroke(1.dp, cardBorder),
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(10.dp))
                            .clickable { onSelectChildNode(child) }
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.weight(1f)) {
                                Box(modifier = Modifier.size(8.dp).clip(CircleShape).background(cColor))
                                Column {
                                    Text(child.title, color = textMain, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Text("${child.kind.name} • ${child.subtitle}", color = textSecondary, fontSize = 10.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                }
                            }
                            Icon(Icons.Default.ChevronRight, contentDescription = null, tint = textSecondary, modifier = Modifier.size(16.dp))
                        }
                    }
                }
            }
        }

        // Action Buttons
        Row(
            modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            if (node.kind == TopoNodeKind.CUSTOMER && node.customerObj != null) {
                Button(
                    onClick = { onOpenCustomerDetail(node.customerObj.id) },
                    modifier = Modifier.weight(1f).height(46.dp),
                    shape = RoundedCornerShape(12.dp)
                ) {
                    Icon(Icons.Default.PersonSearch, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text("Buka Detail Pelanggan", fontSize = 13.sp, fontWeight = FontWeight.Bold)
                }
            }
            OutlinedButton(
                onClick = onClose,
                modifier = if (node.kind == TopoNodeKind.CUSTOMER) Modifier.height(46.dp) else Modifier.fillMaxWidth().height(46.dp),
                shape = RoundedCornerShape(12.dp)
            ) {
                Text("Tutup", fontSize = 13.sp)
            }
        }
    }
}

@Composable
private fun TopoDetailRow(
    label: String,
    value: String,
    textMain: Color,
    textSecondary: Color,
    mono: Boolean = false
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(label, color = textSecondary, fontSize = 12.sp, modifier = Modifier.weight(0.9f))
        Text(
            text = value,
            color = textMain,
            fontSize = 12.sp,
            fontWeight = FontWeight.SemiBold,
            fontFamily = if (mono) FontFamily.Monospace else FontFamily.Default,
            textAlign = TextAlign.End,
            modifier = Modifier.weight(1.1f)
        )
    }
}
