package app.compactor.android.ui.screens

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Slider
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import app.compactor.android.CompactorApplication
import app.compactor.android.core.NativeCoreAdapter
import app.compactor.android.data.UriStorageHelper
import app.compactor.android.domain.ImageJobOptions
import app.compactor.android.domain.JobStatus
import app.compactor.android.domain.OutputArtifact
import app.compactor.android.domain.PickedFile
import app.compactor.android.domain.QueueItemState
import app.compactor.android.domain.formatBytes
import app.compactor.android.theme.CompactorColors
import app.compactor.android.ui.components.QueueStatusCard
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import java.io.File
import java.util.UUID

private fun extensionForMime(mime: String, fallbackName: String): String = when (mime.lowercase()) {
    "image/jpeg" -> "jpg"
    "image/png" -> "png"
    "image/webp" -> "webp"
    else -> fallbackName.substringAfterLast('.', "jpg")
}

@Composable
fun ImageToolScreen(
    incomingFiles: List<PickedFile>,
    onConsumeIncoming: () -> Unit,
    onSaveArtifact: (OutputArtifact) -> Unit,
    onShareArtifact: (OutputArtifact) -> Unit,
    onNotifyJob: (title: String, body: String) -> Unit,
) {
    val context = LocalContext.current
    val app = context.applicationContext as CompactorApplication
    val scope = rememberCoroutineScope()

    var selectedFiles by remember { mutableStateOf<List<PickedFile>>(emptyList()) }
    var quality by remember { mutableFloatStateOf(80f) }
    var maxWidth by remember { mutableStateOf<Int?>(null) }
    var rotation by remember { mutableIntStateOf(0) }
    var grayscale by remember { mutableStateOf(false) }
    var formatMime by remember { mutableStateOf("preserve") }
    var scanFilter by remember { mutableStateOf("original") }
    var queue by remember { mutableStateOf<List<QueueItemState>>(emptyList()) }
    var activeJob by remember { mutableStateOf<Job?>(null) }

    LaunchedEffect(incomingFiles) {
        if (incomingFiles.isNotEmpty()) {
            selectedFiles = incomingFiles
            queue = emptyList()
            onConsumeIncoming()
        }
    }

    val photoPicker = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.PickMultipleVisualMedia(maxItems = 50),
    ) { uris ->
        if (uris.isNotEmpty()) {
            selectedFiles = uris.map { UriStorageHelper.inspectUri(context, it) }
            queue = emptyList()
        }
    }

    val safPicker = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenMultipleDocuments(),
    ) { uris ->
        if (uris.isNotEmpty()) {
            selectedFiles = uris.map { UriStorageHelper.inspectUri(context, it) }
            queue = emptyList()
        }
    }

    val isRunning = activeJob?.isActive == true

    fun runBatch() {
        if (selectedFiles.isEmpty() || isRunning) return
        val opts = ImageJobOptions(
            quality = quality.toInt(),
            maxWidth = maxWidth,
            rotation = rotation,
            grayscale = grayscale,
            formatMime = formatMime,
            scanFilter = scanFilter,
        )
        val initialQueue = selectedFiles.map {
            QueueItemState(id = UUID.randomUUID().toString(), name = it.name, status = JobStatus.PENDING)
        }
        queue = initialQueue
        val filesSnapshot = selectedFiles.toList()

        activeJob = scope.launch {
            var succeeded = 0
            val exportDir = UriStorageHelper.exportDir(context)
            filesSnapshot.forEachIndexed { idx, file ->
                ensureActive()
                queue = queue.toMutableList().also {
                    it[idx] = it[idx].copy(status = JobStatus.RUNNING, message = "Processing…")
                }
                val workDir = UriStorageHelper.workDir(context)
                try {
                    val srcFile = File(workDir, UriStorageHelper.sanitizeFileName(file.name))
                    val inBytes = UriStorageHelper.copyUriToFile(context, file.uri, srcFile)
                    val tempOut = File(workDir, "out_${idx}")
                    val res = NativeCoreAdapter.processImage(srcFile, tempOut, opts)
                    val ext = extensionForMime(res.mime, file.name)
                    val base = file.name.substringBeforeLast('.').ifBlank { "image" }
                    val outName = "${base}_compactor.${ext}"
                    val finalFile = File(exportDir, "${UUID.randomUUID().toString().take(8)}_${outName}")
                    tempOut.copyTo(finalFile, overwrite = true)

                    val artifact = OutputArtifact(
                        fileName = outName,
                        localPath = finalFile.absolutePath,
                        mimeType = res.mime,
                        originalBytes = inBytes,
                        outputBytes = res.bytesWritten.toLong(),
                        detail = "${res.width}×${res.height}",
                    )
                    app.historyStore.record(
                        tool = "Image",
                        fileName = outName,
                        originalBytes = inBytes,
                        outputBytes = artifact.outputBytes,
                        detail = artifact.detail,
                    )
                    succeeded += 1
                    queue = queue.toMutableList().also {
                        it[idx] = it[idx].copy(
                            status = JobStatus.SUCCEEDED,
                            message = "${res.width}×${res.height} · ${res.mime}",
                            output = artifact,
                        )
                    }
                } catch (ce: CancellationException) {
                    queue = queue.mapIndexed { i, q ->
                        if (i >= idx && q.status != JobStatus.SUCCEEDED && q.status != JobStatus.FAILED) {
                            q.copy(status = JobStatus.CANCELLED, message = "Cancelled")
                        } else {
                            q
                        }
                    }
                    throw ce
                } catch (err: Throwable) {
                    queue = queue.toMutableList().also {
                        it[idx] = it[idx].copy(
                            status = JobStatus.FAILED,
                            message = NativeCoreAdapter.formatError(err),
                        )
                    }
                } finally {
                    workDir.deleteRecursively()
                }
            }
            onNotifyJob("Images complete", "$succeeded of ${filesSnapshot.size} image(s) processed locally.")
        }
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 16.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("IMAGE PIPELINE", style = MaterialTheme.typography.labelSmall, color = CompactorColors.Accent)
                Text("Compress & convert images", style = MaterialTheme.typography.headlineSmall)
                Text(
                    "Sequential streaming processing via compactor-core. JPEG, PNG, and WebP supported.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = CompactorColors.Muted,
                )
            }
        }

        item {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(
                    onClick = {
                        photoPicker.launch(
                            PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly),
                        )
                    },
                    enabled = !isRunning,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = CompactorColors.Primary,
                        contentColor = CompactorColors.OnPrimary,
                    ),
                ) {
                    Text("Pick Photos")
                }
                OutlinedButton(
                    onClick = { safPicker.launch(arrayOf("image/*")) },
                    enabled = !isRunning,
                    border = BorderStroke(1.dp, CompactorColors.Border),
                ) {
                    Text("Browse Files")
                }
                if (selectedFiles.isNotEmpty() && !isRunning) {
                    OutlinedButton(
                        onClick = {
                            selectedFiles = emptyList()
                            queue = emptyList()
                        },
                        border = BorderStroke(1.dp, CompactorColors.Border),
                    ) {
                        Text("Clear")
                    }
                }
            }
        }

        if (selectedFiles.isNotEmpty()) {
            item {
                val totalBytes = selectedFiles.sumOf { it.sizeBytes }
                Surface(
                    modifier = Modifier.fillMaxWidth(),
                    color = CompactorColors.Surface,
                    shape = RoundedCornerShape(4.dp),
                    border = BorderStroke(1.dp, CompactorColors.Border),
                ) {
                    Text(
                        text = "${selectedFiles.size} file(s) selected · ${formatBytes(totalBytes)}",
                        modifier = Modifier.padding(12.dp),
                        style = MaterialTheme.typography.labelSmall,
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
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Text("QUALITY: ${quality.toInt()}", style = MaterialTheme.typography.labelSmall)
                    Slider(
                        value = quality,
                        onValueChange = { quality = it },
                        valueRange = 10f..100f,
                        enabled = !isRunning,
                    )

                    Text("OUTPUT FORMAT", style = MaterialTheme.typography.labelSmall)
                    Row(
                        modifier = Modifier.horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        listOf(
                            "preserve" to "Keep",
                            "image/jpeg" to "JPEG",
                            "image/png" to "PNG",
                            "image/webp" to "WebP",
                        ).forEach { (mime, label) ->
                            FilterChip(
                                selected = formatMime == mime,
                                onClick = { formatMime = mime },
                                label = { Text(label) },
                                enabled = !isRunning,
                            )
                        }
                    }

                    Text("MAX WIDTH", style = MaterialTheme.typography.labelSmall)
                    Row(
                        modifier = Modifier.horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        listOf<Pair<Int?, String>>(
                            null to "Original",
                            2048 to "2048px",
                            1280 to "1280px",
                            800 to "800px",
                        ).forEach { (w, label) ->
                            FilterChip(
                                selected = maxWidth == w,
                                onClick = { maxWidth = w },
                                label = { Text(label) },
                                enabled = !isRunning,
                            )
                        }
                    }

                    Text("ROTATION", style = MaterialTheme.typography.labelSmall)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        listOf(0, 90, 180, 270).forEach { deg ->
                            FilterChip(
                                selected = rotation == deg,
                                onClick = { rotation = deg },
                                label = { Text("${deg}°") },
                                enabled = !isRunning,
                            )
                        }
                    }

                    Text("SCAN FILTER", style = MaterialTheme.typography.labelSmall)
                    Row(
                        modifier = Modifier.horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        listOf(
                            "original" to "None",
                            "smart-scan" to "Smart Scan",
                            "whiteboard" to "Whiteboard",
                            "bw" to "B&W",
                            "vibrant" to "Vibrant",
                        ).forEach { (id, label) ->
                            FilterChip(
                                selected = scanFilter == id,
                                onClick = { scanFilter = id },
                                label = { Text(label) },
                                enabled = !isRunning,
                            )
                        }
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text("Grayscale", style = MaterialTheme.typography.bodyMedium)
                        Switch(checked = grayscale, onCheckedChange = { grayscale = it }, enabled = !isRunning)
                    }
                }
            }
        }

        item {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(
                    onClick = ::runBatch,
                    enabled = selectedFiles.isNotEmpty() && !isRunning,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = CompactorColors.Accent,
                        contentColor = CompactorColors.OnPrimary,
                    ),
                ) {
                    Text(if (isRunning) "Processing…" else "Process ${selectedFiles.size} Image(s)")
                }
                if (isRunning) {
                    OutlinedButton(
                        onClick = { activeJob?.cancel() },
                        border = BorderStroke(1.dp, CompactorColors.Danger),
                        colors = ButtonDefaults.outlinedButtonColors(contentColor = CompactorColors.Danger),
                    ) {
                        Text("Cancel")
                    }
                }
            }
        }

        item {
            QueueStatusCard(
                items = queue,
                onSave = onSaveArtifact,
                onShare = onShareArtifact,
            )
        }
    }
}
