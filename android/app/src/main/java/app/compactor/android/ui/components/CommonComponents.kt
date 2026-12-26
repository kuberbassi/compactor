package app.compactor.android.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Download
import androidx.compose.material.icons.outlined.FolderOpen
import androidx.compose.material.icons.outlined.Share
import androidx.compose.material.icons.outlined.Shield
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.compactor.android.domain.JobStatus
import app.compactor.android.domain.OutputArtifact
import app.compactor.android.domain.QueueItemState
import app.compactor.android.domain.formatBytes
import app.compactor.android.theme.CompactorColors

@Composable
fun PrivacyBanner(engineVersion: String, modifier: Modifier = Modifier) {
    Surface(
        modifier = modifier.fillMaxWidth(),
        color = CompactorColors.Surface,
        shape = RoundedCornerShape(4.dp),
        border = BorderStroke(1.dp, CompactorColors.Border),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Icon(
                imageVector = Icons.Outlined.Shield,
                contentDescription = null,
                tint = CompactorColors.Accent,
            )
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = "0 B UPLOADED · OFFLINE RUST CORE",
                    style = MaterialTheme.typography.labelSmall,
                    color = CompactorColors.Accent,
                )
                Text(
                    text = "Shared compactor-core v$engineVersion runs locally on this device.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = CompactorColors.Muted,
                )
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun QueueStatusCard(
    items: List<QueueItemState>,
    onSave: (OutputArtifact) -> Unit,
    onSaveAs: (OutputArtifact) -> Unit,
    onShare: (OutputArtifact) -> Unit,
) {
    if (items.isEmpty()) return
    val done = items.count {
        it.status == JobStatus.SUCCEEDED || it.status == JobStatus.FAILED || it.status == JobStatus.CANCELLED
    }
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        LinearProgressIndicator(
            progress = { if (items.isEmpty()) 0f else done.toFloat() / items.size.toFloat() },
            modifier = Modifier.fillMaxWidth(),
            color = CompactorColors.Accent,
            trackColor = CompactorColors.SurfaceElevated,
        )
        Text(
            text = "Completed $done / ${items.size}",
            style = MaterialTheme.typography.labelSmall,
        )
        items.forEach { item ->
            Surface(
                modifier = Modifier.fillMaxWidth(),
                color = CompactorColors.Surface,
                shape = RoundedCornerShape(4.dp),
                border = BorderStroke(1.dp, CompactorColors.Border),
            ) {
                Column(
                    modifier = Modifier.padding(12.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = item.name,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f),
                            style = MaterialTheme.typography.bodyMedium,
                        )
                        val statusColor = when (item.status) {
                            JobStatus.SUCCEEDED -> CompactorColors.Accent
                            JobStatus.FAILED -> CompactorColors.Danger
                            JobStatus.CANCELLED -> CompactorColors.Muted
                            JobStatus.RUNNING -> CompactorColors.Primary
                            JobStatus.PENDING -> CompactorColors.Muted
                        }
                        Text(
                            text = item.status.name,
                            fontFamily = FontFamily.Monospace,
                            style = MaterialTheme.typography.labelSmall,
                            color = statusColor,
                        )
                    }
                    if (item.message.isNotBlank()) {
                        Text(
                            text = item.message,
                            style = MaterialTheme.typography.labelSmall,
                            color = if (item.status == JobStatus.FAILED) CompactorColors.Danger else CompactorColors.Muted,
                        )
                    }
                    item.output?.let { out ->
                        Text(
                            text = "${formatBytes(out.originalBytes)} → ${formatBytes(out.outputBytes)}",
                            style = MaterialTheme.typography.labelSmall,
                        )
                        FlowRow(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            OutlinedButton(
                                onClick = { onSave(out) },
                                border = BorderStroke(1.dp, CompactorColors.Border),
                                colors = ButtonDefaults.outlinedButtonColors(contentColor = CompactorColors.Primary),
                            ) {
                                Icon(Icons.Outlined.Download, contentDescription = null)
                                Text(" Save")
                            }
                            OutlinedButton(
                                onClick = { onSaveAs(out) },
                                border = BorderStroke(1.dp, CompactorColors.Border),
                                colors = ButtonDefaults.outlinedButtonColors(contentColor = CompactorColors.Primary),
                            ) {
                                Icon(Icons.Outlined.FolderOpen, contentDescription = null)
                                Text(" Save As")
                            }
                            OutlinedButton(
                                onClick = { onShare(out) },
                                border = BorderStroke(1.dp, CompactorColors.Border),
                                colors = ButtonDefaults.outlinedButtonColors(contentColor = CompactorColors.Primary),
                            ) {
                                Icon(Icons.Outlined.Share, contentDescription = null)
                                Text(" Share")
                            }
                        }
                    }
                }
            }
        }
    }
}
