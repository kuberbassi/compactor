package app.compactor.android.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowForward
import androidx.compose.material.icons.outlined.FolderZip
import androidx.compose.material.icons.outlined.Image
import androidx.compose.material.icons.outlined.PictureAsPdf
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import app.compactor.android.domain.HistoryEntry
import app.compactor.android.domain.ToolKind
import app.compactor.android.domain.formatBytes
import app.compactor.android.theme.CompactorColors
import app.compactor.android.ui.components.PrivacyBanner

@Composable
fun HomeScreen(
    engineVersion: String,
    recentHistory: List<HistoryEntry>,
    onOpenTool: (ToolKind) -> Unit,
    onOpenHistory: () -> Unit,
) {
    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 16.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(
                    text = "COMPACTOR // ANDROID",
                    style = MaterialTheme.typography.labelSmall,
                    color = CompactorColors.Accent,
                )
                Text(
                    text = "Local file tools",
                    style = MaterialTheme.typography.headlineSmall,
                )
                Text(
                    text = "Fast offline compression, PDF edits, ZIP archives, and checksums powered by the shared Rust core.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = CompactorColors.Muted,
                )
            }
        }

        item {
            PrivacyBanner(engineVersion = engineVersion)
        }

        item {
            Text(
                text = "P0 TOOLS",
                style = MaterialTheme.typography.labelSmall,
                modifier = Modifier.padding(top = 6.dp),
            )
        }

        items(ToolKind.entries) { tool ->
            val icon = when (tool) {
                ToolKind.IMAGES -> Icons.Outlined.Image
                ToolKind.PDF -> Icons.Outlined.PictureAsPdf
                ToolKind.ARCHIVE -> Icons.Outlined.FolderZip
            }
            Surface(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable { onOpenTool(tool) },
                color = CompactorColors.Surface,
                shape = RoundedCornerShape(4.dp),
                border = BorderStroke(1.dp, CompactorColors.Border),
            ) {
                Row(
                    modifier = Modifier.padding(16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Icon(icon, contentDescription = null, tint = CompactorColors.Primary)
                    Column(modifier = Modifier.weight(1f)) {
                        Text(tool.title, style = MaterialTheme.typography.titleMedium)
                        Text(
                            tool.subtitle,
                            style = MaterialTheme.typography.bodyMedium,
                            color = CompactorColors.Muted,
                        )
                    }
                    Icon(
                        Icons.AutoMirrored.Outlined.ArrowForward,
                        contentDescription = "Open ${tool.title}",
                        tint = CompactorColors.Muted,
                    )
                }
            }
        }

        item {
            Surface(
                modifier = Modifier.fillMaxWidth(),
                color = CompactorColors.Surface,
                shape = RoundedCornerShape(4.dp),
                border = BorderStroke(1.dp, CompactorColors.Border),
            ) {
                Column(
                    modifier = Modifier.padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Text("SHARE TO COMPACTOR", style = MaterialTheme.typography.labelSmall, color = CompactorColors.Accent)
                    Text(
                        "Share images, PDFs, or ZIP files from any Android app directly into Compactor to process offline.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = CompactorColors.Muted,
                    )
                }
            }
        }

        if (recentHistory.isNotEmpty()) {
            item {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(top = 6.dp)
                        .clickable { onOpenHistory() },
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("RECENT ACTIVITY", style = MaterialTheme.typography.labelSmall)
                    Text("View all", style = MaterialTheme.typography.labelSmall, color = CompactorColors.Accent)
                }
            }
            items(recentHistory.take(4)) { entry ->
                Surface(
                    modifier = Modifier.fillMaxWidth(),
                    color = CompactorColors.Surface,
                    shape = RoundedCornerShape(4.dp),
                    border = BorderStroke(1.dp, CompactorColors.Border),
                ) {
                    Row(
                        modifier = Modifier.padding(12.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(entry.fileName, style = MaterialTheme.typography.bodyMedium)
                            Text(
                                "${entry.tool} · ${formatBytes(entry.originalBytes)} → ${formatBytes(entry.outputBytes)}",
                                style = MaterialTheme.typography.labelSmall,
                            )
                        }
                    }
                }
            }
        }
    }
}
