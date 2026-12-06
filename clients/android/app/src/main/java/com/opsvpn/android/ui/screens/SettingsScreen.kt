package com.opsvpn.android.ui.screens

import android.content.Intent
import android.provider.Settings
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.opsvpn.android.ui.theme.*
import com.opsvpn.android.vpn.engine.VpnProtocol

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SettingsScreen(
    username: String,
    selectedProtocol: VpnProtocol,
    killSwitchEnabled: Boolean,
    excludedAppsInput: String,
    onSelectProtocol: (VpnProtocol) -> Unit,
    onToggleKillSwitch: (Boolean) -> Unit,
    onSaveExcludedApps: (String) -> Unit,
    onLogout: () -> Unit,
    onBack: () -> Unit
) {
    val context = LocalContext.current
    var splitAppsText by remember(excludedAppsInput) { mutableStateOf(excludedAppsInput) }

    Scaffold(
        containerColor = OpsBg,
        topBar = {
            TopAppBar(
                colors = TopAppBarDefaults.topAppBarColors(containerColor = OpsBg),
                title = { Text("Settings", color = OpsTextPrimary) },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "Back", tint = OpsTextPrimary)
                    }
                }
            )
        }
    ) { padding ->
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .padding(horizontal = 16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            item {
                Text("Protocol", color = OpsPurpleGlow, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
            }
            item {
                Surface(color = OpsSurface, shape = RoundedCornerShape(16.dp)) {
                    Column(modifier = Modifier.padding(8.dp)) {
                        VpnProtocol.entries.forEach { proto ->
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 8.dp, vertical = 6.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                RadioButton(
                                    selected = proto == selectedProtocol,
                                    onClick = { onSelectProtocol(proto) }
                                )
                                Column(modifier = Modifier.padding(start = 8.dp)) {
                                    Text(proto.displayName, color = OpsTextPrimary, fontWeight = FontWeight.Medium)
                                    Text(proto.subtitle, color = OpsTextMuted, fontSize = 12.sp)
                                }
                            }
                        }
                    }
                }
            }

            item {
                Text("Security", color = OpsPurpleGlow, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
            }
            item {
                Surface(color = OpsSurface, shape = RoundedCornerShape(16.dp)) {
                    Column(modifier = Modifier.padding(16.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text("Kill Switch", color = OpsTextPrimary, fontWeight = FontWeight.Medium)
                                Text(
                                    "Use Android Always-On VPN & Block connections without VPN",
                                    color = OpsTextMuted,
                                    fontSize = 12.sp
                                )
                            }
                            Switch(checked = killSwitchEnabled, onCheckedChange = onToggleKillSwitch)
                        }
                        Spacer(Modifier.height(10.dp))
                        OutlinedButton(
                            onClick = { context.startActivity(Intent(Settings.ACTION_VPN_SETTINGS)) },
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text("Open System VPN Lockdown Settings")
                        }
                    }
                }
            }

            item {
                Text("Split Tunneling (Bypass VPN)", color = OpsPurpleGlow, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
            }
            item {
                Surface(color = OpsSurface, shape = RoundedCornerShape(16.dp)) {
                    Column(modifier = Modifier.padding(16.dp)) {
                        Text(
                            "Comma-separated package IDs to exclude from tunnel:",
                            color = OpsTextMuted,
                            fontSize = 12.sp
                        )
                        Spacer(Modifier.height(8.dp))
                        OutlinedTextField(
                            value = splitAppsText,
                            onValueChange = { splitAppsText = it },
                            placeholder = { Text("com.example.bank, com.whatsapp") },
                            modifier = Modifier.fillMaxWidth()
                        )
                        Spacer(Modifier.height(8.dp))
                        Button(
                            onClick = { onSaveExcludedApps(splitAppsText) },
                            colors = ButtonDefaults.buttonColors(containerColor = OpsPurple)
                        ) {
                            Text("Save Split Tunneling")
                        }
                    }
                }
            }

            item {
                Surface(color = OpsSurface, shape = RoundedCornerShape(16.dp)) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(16.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column {
                            Text("Signed in as", color = OpsTextMuted, fontSize = 12.sp)
                            Text(username, color = OpsTextPrimary, fontWeight = FontWeight.SemiBold)
                        }
                        TextButton(onClick = onLogout) {
                            Text("Sign Out", color = OpsDanger)
                        }
                    }
                }
                Spacer(Modifier.height(24.dp))
            }
        }
    }
}
