package com.opsvpn.android.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Bolt
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material.icons.rounded.StarBorder
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.opsvpn.android.core.network.ServerNode
import com.opsvpn.android.ui.components.SignalBars
import com.opsvpn.android.ui.components.countryName
import com.opsvpn.android.ui.components.currentLocale
import com.opsvpn.android.ui.theme.*
import com.opsvpn.android.R
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.res.pluralStringResource

private enum class LocTab(val label: Int) { ALL(R.string.all_locations), FAVORITES(R.string.favorites) }

/** Server list used both as a bottom sheet (Change) and as the Locations tab. */
@Composable
fun LocationsContent(
    servers: List<ServerNode>,
    selectedId: String?,
    favorites: Set<String>,
    latency: Map<String, Int>,
    optimal: ServerNode?,
    onSelect: (ServerNode) -> Unit,
    onToggleFavorite: (String) -> Unit,
    onRefresh: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val c = Ops.colors
    var query by remember { mutableStateOf("") }
    var tab by remember { mutableStateOf(LocTab.ALL) }
    var byLatency by remember { mutableStateOf(true) }
    val list = servers
        .filter { tab == LocTab.ALL || it.id in favorites }
        .filter { s -> query.isBlank() || listOf(s.name, s.city, countryName(s.countryCode), s.countryCode).any { it.contains(query.trim(), true) } }
        .let { l -> if (byLatency) l.sortedBy { latency[it.id]?.takeIf { ms -> ms >= 0 } ?: 9999 } else l.sortedBy { countryName(it.countryCode) + it.city } }

    Column(modifier.fillMaxWidth().padding(horizontal = 20.dp)) {
        // search
        Row(Modifier.fillMaxWidth().height(50.dp).clip(RoundedCornerShape(16.dp)).background(c.soft).padding(horizontal = 14.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Rounded.Search, null, tint = c.muted)
            Spacer(Modifier.width(10.dp))
            Box(Modifier.weight(1f)) {
                if (query.isEmpty()) Text(stringResource(R.string.search_hint), color = c.muted, fontSize = 15.sp)
                BasicTextField(query, { query = it }, singleLine = true, textStyle = TextStyle(color = c.ink, fontSize = 15.sp), cursorBrush = SolidColor(c.accent), modifier = Modifier.fillMaxWidth())
            }
        }
        Spacer(Modifier.height(14.dp))
        // tabs
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            LocTab.entries.forEach { t ->
                val active = t == tab
                Text(
                    stringResource(t.label) + if (t == LocTab.FAVORITES && favorites.isNotEmpty()) " (${favorites.size})" else "",
                    color = if (active) androidx.compose.ui.graphics.Color.White else c.ink, fontWeight = FontWeight.SemiBold, fontSize = 14.sp,
                    modifier = Modifier.clip(CircleShape).background(if (active) c.accent else c.card).clickable { tab = t }.padding(horizontal = 16.dp, vertical = 9.dp),
                )
            }
        }
        Spacer(Modifier.height(14.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(pluralStringResource(R.plurals.locations_count, list.size, list.size), color = c.muted, fontSize = 13.sp, modifier = Modifier.weight(1f))
            Text(if (byLatency) stringResource(R.string.sort_latency) else stringResource(R.string.sort_name), color = c.accent, fontSize = 13.sp, fontWeight = FontWeight.SemiBold,
                modifier = Modifier.clip(RoundedCornerShape(8.dp)).clickable { byLatency = !byLatency }.padding(6.dp))
            IconButton(onClick = onRefresh, modifier = Modifier.size(34.dp)) { Icon(Icons.Rounded.Refresh, stringResource(R.string.refresh), tint = c.muted, modifier = Modifier.size(20.dp)) }
        }
        Spacer(Modifier.height(6.dp))

        LazyColumn(Modifier.fillMaxWidth().weight(1f, fill = false), contentPadding = PaddingValues(bottom = 120.dp)) {
            if (optimal != null && tab == LocTab.ALL && query.isBlank()) {
                item {
                    Row(
                        Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(c.soft).clickable { onSelect(optimal) }.padding(14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Box(Modifier.size(42.dp).clip(CircleShape).background(c.accent), contentAlignment = Alignment.Center) {
                            Icon(Icons.Rounded.Bolt, null, tint = androidx.compose.ui.graphics.Color.White)
                        }
                        Spacer(Modifier.width(12.dp))
                        Column(Modifier.weight(1f)) {
                            Text(stringResource(R.string.optimal_location), color = c.ink, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
                            Text(optimal.flagEmoji + "  " + stringResource(R.string.fastest_for_you, optimal.city.ifBlank { optimal.name }), color = c.muted, fontSize = 13.sp)
                        }
                    }
                    Spacer(Modifier.height(10.dp))
                }
            }
            if (list.isEmpty()) {
                item {
                    Text(
                        if (servers.isEmpty()) stringResource(R.string.loading_servers) else if (tab == LocTab.FAVORITES) stringResource(R.string.favorites_empty) else stringResource(R.string.no_match, query),
                        color = c.muted, fontSize = 14.sp, modifier = Modifier.padding(vertical = 30.dp).fillMaxWidth(),
                    )
                }
            }
            items(list, key = { it.id }) { s ->
                val selected = s.id == selectedId
                val ms = latency[s.id]
                Row(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).clickable { onSelect(s) }.padding(vertical = 12.dp, horizontal = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    IconButton(onClick = { onToggleFavorite(s.id) }, modifier = Modifier.size(36.dp)) {
                        Icon(if (s.id in favorites) Icons.Rounded.Star else Icons.Rounded.StarBorder, stringResource(R.string.favorite), tint = if (s.id in favorites) Amber else c.muted)
                    }
                    Spacer(Modifier.width(4.dp))
                    Box(Modifier.size(42.dp).clip(CircleShape).background(c.soft), contentAlignment = Alignment.Center) { Text(s.flagEmoji, fontSize = 24.sp) }
                    Spacer(Modifier.width(12.dp))
                    Column(Modifier.weight(1f)) {
                        Text(countryName(s.countryCode, currentLocale()), color = c.ink, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
                        Text(listOf(s.city, s.name).filter { it.isNotBlank() }.distinct().first() + (if (ms != null && ms >= 0) " · $ms ms" else ""), color = c.muted, fontSize = 13.sp)
                    }
                    if (selected) {
                        Icon(Icons.Rounded.CheckCircle, stringResource(R.string.selected), tint = c.accent, modifier = Modifier.size(22.dp))
                        Spacer(Modifier.width(10.dp))
                    }
                    SignalBars(ms)
                    Spacer(Modifier.width(6.dp))
                }
                HorizontalDivider(color = c.line)
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LocationsSheet(onDismiss: () -> Unit, content: @Composable ColumnScope.() -> Unit) {
    val c = Ops.colors
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        containerColor = c.canvas,
        dragHandle = { BottomSheetDefaults.DragHandle(color = c.line) },
    ) {
        Text(stringResource(R.string.locations), style = MaterialTheme.typography.headlineSmall, color = c.ink, modifier = Modifier.padding(start = 20.dp, bottom = 14.dp))
        Column(Modifier.fillMaxHeight(0.92f), content = content)
    }
}
