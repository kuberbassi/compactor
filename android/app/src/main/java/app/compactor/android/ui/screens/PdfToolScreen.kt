package app.compactor.android.ui.screens

import androidx.activity.compose.rememberLauncherForActivityResult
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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ArrowDownward
import androidx.compose.material.icons.outlined.ArrowUpward
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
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
import app.compactor.android.domain.JobStatus
import app.compactor.android.domain.OutputArtifact
import app.compactor.android.domain.PdfAction
import app.compactor.android.domain.PickedFile
import app.compactor.android.domain.QueueItemState
import app.compactor.android.domain.formatBytes
import app.compactor.android.theme.CompactorColors
import app.compactor.android.ui.components.QueueStatusCard
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import java.io.File
import java.util.UUID

private fun parseOneBasedPageRange(raw: String): List<Int> {
    val indices = mutableListOf<Int>()
    raw.split(',').map { it.trim() }.filter { it.isNotEmpty() }.forEach { part ->
        val dash = part.indexOf('-')
        if (dash > 0) {
            val start = part.substring(0, dash).trim().toIntOrNull()
            val end = part.substring(dash + 1).trim().toIntOrNull()
            if (start != null && end != null && start >= 1 && end >= start) {
                for (p in start..end) indices.add(p - 1)
            }
        } else {
            val page = part.toIntOrNull()
            if (page != null && page >= 1) indices.add(page - 1)
        }
    }
    return indices
}

@Composable
fun PdfToolScreen(
    incomingFiles: List<PickedFile>,
    onConsumeIncoming: () -> Unit,
    onSaveArtifact: (OutputArtifact) -> Unit,
    onShareArtifact: (OutputArtifact) -> Unit,
    onNotifyJob: (title: String, body: String) -> Unit,
) {
    val context = LocalContext.current
    val app = context.applicationContext as CompactorApplication
    val scope = rememberCoroutineScope()

    var action by remember { mutableStateOf(PdfAction.COMPRESS) }
    var selectedFiles by remember { mutableStateOf<List<PickedFile>>(emptyList()) }
    var removeMetadata by remember { mutableStateOf(true) }
    var pageRangeInput by remember { mutableStateOf("1") }
    var rotationDegrees by remember { mutableIntStateOf(90) }
    var cropMarginPct by remember { mutableFloatStateOf(5f) }
    var pageSize by remember { mutableStateOf("fit") }
    var pageCountResult by remember { mutableStateOf<String?>(null) }
    var queue by remember { mutableStateOf<List<QueueItemState>>(emptyList()) }
    var activeJob by remember { mutableStateOf<Job?>(null) }

    LaunchedEffect(incomingFiles) {
        if (incomingFiles.isNotEmpty()) {
            selectedFiles = incomingFiles
            action = if (incomingFiles.all { it.mimeType.startsWith("image/") }) {
                PdfAction.IMAGES_TO_PDF
            } else if (incomingFiles.size > 1) {
                PdfAction.MERGE
            } else {
                PdfAction.COMPRESS
            }
            queue = emptyList()
            pageCountResult = null
            onConsumeIncoming()
        }
    }

    val pdfPicker = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenMultipleDocuments(),
    ) { uris ->
        if (uris.isNotEmpty()) {
            selectedFiles = uris.map { UriStorageHelper.inspectUri(context, it) }
            queue = emptyList()
            pageCountResult = null
        }
    }

    val isRunning = activeJob?.isActive == true

    fun runAction() {
        if (selectedFiles.isEmpty() || isRunning) return
        val filesSnapshot = selectedFiles.toList()
        pageCountResult = null
        val jobId = UUID.randomUUID().toString()
        val label = when (action) {
            PdfAction.MERGE -> "Merged PDF (${filesSnapshot.size} files)"
            PdfAction.IMAGES_TO_PDF -> "Images to PDF (${filesSnapshot.size} image(s))"
            else -> filesSnapshot.first().name
        }
        queue = listOf(QueueItemState(id = jobId, name = label, status = JobStatus.RUNNING, message = "Processing…"))

        activeJob = scope.launch {
            val workDir = UriStorageHelper.workDir(context)
            val exportDir = UriStorageHelper.exportDir(context)
            try {
                when (action) {
                    PdfAction.COMPRESS -> {
                        val f = filesSnapshot.first()
                        val src = File(workDir, UriStorageHelper.sanitizeFileName(f.name))
                        val inBytes = UriStorageHelper.copyUriToFile(context, f.uri, src)
                        val outName = "${f.name.substringBeforeLast('.')}_compressed.pdf"
                        val dst = File(exportDir, "${UUID.randomUUID().toString().take(8)}_${outName}")
                        val outBytes = NativeCoreAdapter.compressPdf(src, dst, removeMetadata)
                        val art = OutputArtifact(outName, dst.absolutePath, "application/pdf", inBytes, outBytes, "Compress")
                        app.historyStore.record("PDF Compress", outName, inBytes, outBytes, if (removeMetadata) "metadata stripped" else "")
                        queue = listOf(QueueItemState(jobId, f.name, JobStatus.SUCCEEDED, "Compressed locally", art))
                        onNotifyJob("PDF compressed", "${formatBytes(inBytes)} → ${formatBytes(outBytes)}")
                    }

                    PdfAction.MERGE -> {
                        if (filesSnapshot.size < 2) {
                            throw IllegalArgumentException("Select at least 2 PDF files to merge.")
                        }
                        var totalIn = 0L
                        val srcFiles = filesSnapshot.mapIndexed { i, pf ->
                            val target = File(workDir, "in_${i}.pdf")
                            totalIn += UriStorageHelper.copyUriToFile(context, pf.uri, target)
                            target
                        }
                        val outName = "merged_compactor.pdf"
                        val dst = File(exportDir, "${UUID.randomUUID().toString().take(8)}_${outName}")
                        val outBytes = NativeCoreAdapter.mergePdfs(srcFiles, dst)
                        val art = OutputArtifact(outName, dst.absolutePath, "application/pdf", totalIn, outBytes, "${srcFiles.size} merged")
                        app.historyStore.record("PDF Merge", outName, totalIn, outBytes, "${srcFiles.size} files")
                        queue = listOf(QueueItemState(jobId, outName, JobStatus.SUCCEEDED, "${srcFiles.size} PDFs merged", art))
                        onNotifyJob("PDF merged", "$outName ready (${formatBytes(outBytes)}).")
                    }

                    PdfAction.EXTRACT -> {
                        val f = filesSnapshot.first()
                        val indices = parseOneBasedPageRange(pageRangeInput)
                        if (indices.isEmpty()) {
                            throw IllegalArgumentException("Enter valid 1-based pages (e.g. 1-3, 5).")
                        }
                        val src = File(workDir, UriStorageHelper.sanitizeFileName(f.name))
                        val inBytes = UriStorageHelper.copyUriToFile(context, f.uri, src)
                        val outName = "${f.name.substringBeforeLast('.')}_extracted.pdf"
                        val dst = File(exportDir, "${UUID.randomUUID().toString().take(8)}_${outName}")
                        val outBytes = NativeCoreAdapter.extractPages(src, dst, indices)
                        val art = OutputArtifact(outName, dst.absolutePath, "application/pdf", inBytes, outBytes, "${indices.size} page(s)")
                        app.historyStore.record("PDF Split", outName, inBytes, outBytes, "${indices.size} page(s)")
                        queue = listOf(QueueItemState(jobId, outName, JobStatus.SUCCEEDED, "Extracted ${indices.size} page(s)", art))
                        onNotifyJob("PDF split complete", "$outName (${indices.size} page(s)).")
                    }

                    PdfAction.ROTATE -> {
                        val f = filesSnapshot.first()
                        val src = File(workDir, UriStorageHelper.sanitizeFileName(f.name))
                        val inBytes = UriStorageHelper.copyUriToFile(context, f.uri, src)
                        val outName = "${f.name.substringBeforeLast('.')}_rot${rotationDegrees}.pdf"
                        val dst = File(exportDir, "${UUID.randomUUID().toString().take(8)}_${outName}")
                        val outBytes = NativeCoreAdapter.rotatePdf(src, dst, rotationDegrees)
                        val art = OutputArtifact(outName, dst.absolutePath, "application/pdf", inBytes, outBytes, "+${rotationDegrees}°")
                        app.historyStore.record("PDF Rotate", outName, inBytes, outBytes, "+${rotationDegrees}°")
                        queue = listOf(QueueItemState(jobId, outName, JobStatus.SUCCEEDED, "Rotated ${rotationDegrees}°", art))
                        onNotifyJob("PDF rotated", "$outName (+${rotationDegrees}°).")
                    }

                    PdfAction.CROP -> {
                        val f = filesSnapshot.first()
                        val src = File(workDir, UriStorageHelper.sanitizeFileName(f.name))
                        val inBytes = UriStorageHelper.copyUriToFile(context, f.uri, src)
                        val outName = "${f.name.substringBeforeLast('.')}_cropped.pdf"
                        val dst = File(exportDir, "${UUID.randomUUID().toString().take(8)}_${outName}")
                        val outBytes = NativeCoreAdapter.cropPdf(src, dst, cropMarginPct)
                        val art = OutputArtifact(outName, dst.absolutePath, "application/pdf", inBytes, outBytes, "${cropMarginPct.toInt()}% margin")
                        app.historyStore.record("PDF Crop", outName, inBytes, outBytes, "${cropMarginPct.toInt()}% margin")
                        queue = listOf(QueueItemState(jobId, outName, JobStatus.SUCCEEDED, "Cropped ${cropMarginPct.toInt()}% margins", art))
                        onNotifyJob("PDF cropped", "$outName (${cropMarginPct.toInt()}% margin).")
                    }

                    PdfAction.PAGE_COUNT -> {
                        val f = filesSnapshot.first()
                        val src = File(workDir, UriStorageHelper.sanitizeFileName(f.name))
                        val inBytes = UriStorageHelper.copyUriToFile(context, f.uri, src)
                        val count = NativeCoreAdapter.countPdfPages(src)
                        pageCountResult = "${f.name}: $count page(s) (${formatBytes(inBytes)})"
                        app.historyStore.record("PDF Count", f.name, inBytes, inBytes, "$count page(s)")
                        queue = listOf(QueueItemState(jobId, f.name, JobStatus.SUCCEEDED, "$count page(s)"))
                    }

                    PdfAction.IMAGES_TO_PDF -> {
                        var totalIn = 0L
                        val srcFiles = filesSnapshot.mapIndexed { i, pf ->
                            val ext = pf.name.substringAfterLast('.', "img")
                            val target = File(workDir, "img_${i}.${ext}")
                            totalIn += UriStorageHelper.copyUriToFile(context, pf.uri, target)
                            target
                        }
                        val outName = "images_compactor.pdf"
                        val dst = File(exportDir, "${UUID.randomUUID().toString().take(8)}_${outName}")
                        val outBytes = NativeCoreAdapter.compileImagesToPdf(srcFiles, dst, pageSize = pageSize)
                        val art = OutputArtifact(outName, dst.absolutePath, "application/pdf", totalIn, outBytes, "${srcFiles.size} image(s)")
                        app.historyStore.record("Images→PDF", outName, totalIn, outBytes, "${srcFiles.size} image(s) · $pageSize")
                        queue = listOf(QueueItemState(jobId, outName, JobStatus.SUCCEEDED, "Built PDF (${srcFiles.size} pages)", art))
                        onNotifyJob("Images to PDF", "$outName ready (${formatBytes(outBytes)}).")
                    }
                }
            } catch (err: Throwable) {
                queue = listOf(QueueItemState(jobId, label, JobStatus.FAILED, NativeCoreAdapter.formatError(err)))
            } finally {
                workDir.deleteRecursively()
            }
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
                Text("PDF WORKBENCH", style = MaterialTheme.typography.labelSmall, color = CompactorColors.Accent)
                Text("PDF tools", style = MaterialTheme.typography.headlineSmall)
                Text(
                    "Structural compression, merge, split, rotate, margin crop, page count, and Images-to-PDF via compactor-core.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = CompactorColors.Muted,
                )
            }
        }

        item {
            Row(
                modifier = Modifier.horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                PdfAction.entries.forEach { mode ->
                    FilterChip(
                        selected = action == mode,
                        onClick = {
                            action = mode
                            queue = emptyList()
                            pageCountResult = null
                        },
                        label = { Text(mode.label) },
                        enabled = !isRunning,
                    )
                }
            }
        }

        item {
            val mimeTypes = if (action == PdfAction.IMAGES_TO_PDF) arrayOf("image/*") else arrayOf("application/pdf")
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(
                    onClick = { pdfPicker.launch(mimeTypes) },
                    enabled = !isRunning,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = CompactorColors.Primary,
                        contentColor = CompactorColors.OnPrimary,
                    ),
                ) {
                    Text(if (action == PdfAction.IMAGES_TO_PDF) "Pick Images" else "Pick PDF(s)")
                }
                if (selectedFiles.isNotEmpty() && !isRunning) {
                    OutlinedButton(
                        onClick = {
                            selectedFiles = emptyList()
                            queue = emptyList()
                            pageCountResult = null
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
                Surface(
                    modifier = Modifier.fillMaxWidth(),
                    color = CompactorColors.Surface,
                    shape = RoundedCornerShape(4.dp),
                    border = BorderStroke(1.dp, CompactorColors.Border),
                ) {
                    Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        selectedFiles.forEachIndexed { idx, file ->
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Text(
                                    "${idx + 1}. ${file.name} (${formatBytes(file.sizeBytes)})",
                                    style = MaterialTheme.typography.labelSmall,
                                    modifier = Modifier.weight(1f),
                                )
                                if (selectedFiles.size > 1 && (action == PdfAction.MERGE || action == PdfAction.IMAGES_TO_PDF)) {
                                    Row {
                                        IconButton(
                                            onClick = {
                                                if (idx > 0) {
                                                    selectedFiles = selectedFiles.toMutableList().also {
                                                        val tmp = it[idx - 1]; it[idx - 1] = it[idx]; it[idx] = tmp
                                                    }
                                                }
                                            },
                                            enabled = idx > 0 && !isRunning,
                                        ) {
                                            Icon(Icons.Outlined.ArrowUpward, contentDescription = "Move up")
                                        }
                                        IconButton(
                                            onClick = {
                                                if (idx < selectedFiles.lastIndex) {
                                                    selectedFiles = selectedFiles.toMutableList().also {
                                                        val tmp = it[idx + 1]; it[idx + 1] = it[idx]; it[idx] = tmp
                                                    }
                                                }
                                            },
                                            enabled = idx < selectedFiles.lastIndex && !isRunning,
                                        ) {
                                            Icon(Icons.Outlined.ArrowDownward, contentDescription = "Move down")
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        item {
            when (action) {
                PdfAction.COMPRESS -> {
                    Surface(
                        modifier = Modifier.fillMaxWidth(),
                        color = CompactorColors.Surface,
                        shape = RoundedCornerShape(4.dp),
                        border = BorderStroke(1.dp, CompactorColors.Border),
                    ) {
                        Row(
                            modifier = Modifier.padding(14.dp).fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text("Strip Info / XMP metadata", style = MaterialTheme.typography.bodyMedium)
                            Switch(checked = removeMetadata, onCheckedChange = { removeMetadata = it }, enabled = !isRunning)
                        }
                    }
                }

                PdfAction.EXTRACT -> {
                    OutlinedTextField(
                        value = pageRangeInput,
                        onValueChange = { pageRangeInput = it },
                        label = { Text("Pages (1-based, e.g. 1-3, 5)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                        enabled = !isRunning,
                    )
                }

                PdfAction.ROTATE -> {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        listOf(90, 180, 270).forEach { deg ->
                            FilterChip(
                                selected = rotationDegrees == deg,
                                onClick = { rotationDegrees = deg },
                                label = { Text("+${deg}°") },
                                enabled = !isRunning,
                            )
                        }
                    }
                }

                PdfAction.CROP -> {
                    Column {
                        Text("MARGIN CROP: ${cropMarginPct.toInt()}%", style = MaterialTheme.typography.labelSmall)
                        Slider(
                            value = cropMarginPct,
                            onValueChange = { cropMarginPct = it },
                            valueRange = 2f..25f,
                            enabled = !isRunning,
                        )
                    }
                }

                PdfAction.IMAGES_TO_PDF -> {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        listOf("fit" to "Fit Image", "a4" to "A4", "letter" to "Letter").forEach { (id, label) ->
                            FilterChip(
                                selected = pageSize == id,
                                onClick = { pageSize = id },
                                label = { Text(label) },
                                enabled = !isRunning,
                            )
                        }
                    }
                }

                else -> Unit
            }
        }

        item {
            Button(
                onClick = ::runAction,
                enabled = selectedFiles.isNotEmpty() && !isRunning,
                colors = ButtonDefaults.buttonColors(
                    containerColor = CompactorColors.Accent,
                    contentColor = CompactorColors.OnPrimary,
                ),
            ) {
                Text(if (isRunning) "Running…" else "Run ${action.label}")
            }
        }

        pageCountResult?.let { msg ->
            item {
                Surface(
                    modifier = Modifier.fillMaxWidth(),
                    color = CompactorColors.Surface,
                    shape = RoundedCornerShape(4.dp),
                    border = BorderStroke(1.dp, CompactorColors.Accent),
                ) {
                    Text(msg, modifier = Modifier.padding(14.dp), style = MaterialTheme.typography.bodyMedium)
                }
            }
        }

        item {
            QueueStatusCard(items = queue, onSave = onSaveArtifact, onShare = onShareArtifact)
        }
    }
}
