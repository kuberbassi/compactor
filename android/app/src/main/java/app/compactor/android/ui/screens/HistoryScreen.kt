package app.compactor.android.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import app.compactor.android.domain.HistoryEntry
import app.compactor.android.domain.formatBytes
import app.compactor.android.theme.CompactorColors
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@Composable
fun HistoryScreen(
    entries: List<HistoryEntry>,
    onClear: () -> Unit,
) {
    val formatter = SimpleDateFormat("MMM d, HH:mm", Locale.getDefault())
    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 16.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column {
                Text("LOCAL LOG", style = MaterialTheme.typography.labelSmall, color = CompactorColors.Accent)
                Text("Recent activity", style = MaterialTheme.typography.headlineSmall)
            }
            if (entries.isNotEmpty()) {
                OutlinedButton(
                    onClick = onClear,
                    border = BorderStroke(1.dp, CompactorColors.Border),
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = CompactorColors.Danger),
                ) {
                    Text("Clear")
                }
            }
        }

        if (entries.isEmpty()) {
            Surface(
                modifier = Modifier.fillMaxWidth(),
                color = CompactorColors.Surface,
                shape = RoundedCornerShape(4.dp),
                border = BorderStroke(1.dp, CompactorColors.Border),
            ) {
                Text(
                    "No files processed yet. History stays strictly on this device.",
                    modifier = Modifier.padding(16.dp),
                    color = CompactorColors.Muted,
                )
            }
        } else {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                items(entries, key = { it.id }) { entry ->
                    Surface(
                        modifier = Modifier.fillMaxWidth(),
                        color = CompactorColors.Surface,
                        shape = RoundedCornerShape(4.dp),
                        border = BorderStroke(1.dp, CompactorColors.Border),
                    ) {
                        Column(
                            modifier = Modifier.padding(12.dp),
                            verticalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Text(entry.fileName, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
                                Text(formatter.format(Date(entry.timestampMs)), style = MaterialTheme.typography.labelSmall)
                            }
                            Text(
                                "${entry.tool} · ${formatBytes(entry.originalBytes)} → ${formatBytes(entry.outputBytes)}" +
                                    if (entry.detail.isNotBlank()) " · ${entry.detail}" else "",
                                style = MaterialTheme.typography.labelSmall,
                                color = CompactorColors.Muted,
                            )
                        }
                    }
                }
            }
        }
    }
}
