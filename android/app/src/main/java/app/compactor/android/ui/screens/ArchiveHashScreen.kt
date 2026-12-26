package app.compactor.android.ui.screens

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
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
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Slider
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import app.compactor.android.CompactorApplication
import app.compactor.android.core.NativeCoreAdapter
import app.compactor.android.data.UriStorageHelper
import app.compactor.android.domain.JobStatus
import app.compactor.android.domain.OutputArtifact
import app.compactor.android.domain.PickedFile
import app.compactor.android.domain.QueueItemState
import app.compactor.android.domain.formatBytes
import app.compactor.android.theme.CompactorColors
import app.compactor.android.ui.components.QueueStatusCard
import kotlinx.coroutines.launch
import uniffi.compactor_mobile.MobileHashDigest
import java.io.File
import java.util.UUID

private enum class ArchiveTab(val label: String) {
    CREATE_ZIP("Create ZIP"),
    EXTRACT_ZIP("Extract ZIP"),
    CHECKSUM("Checksum"),
}

@Composable
fun ArchiveHashScreen(
    incomingFiles: List<PickedFile>,
    onConsumeIncoming: () -> Unit,
    onSaveArtifact: (OutputArtifact) -> Unit,
    onSaveAsArtifact: (OutputArtifact) -> Unit,
    onShareArtifact: (OutputArtifact) -> Unit,
    onNotifyJob: (title: String, body: String) -> Unit,
) {
    val context = LocalContext.current
    val clipboard = LocalClipboardManager.current
    val app = context.applicationContext as CompactorApplication
    val scope = rememberCoroutineScope()

    var activeTab by remember { mutableStateOf(ArchiveTab.CREATE_ZIP) }
    var selectedFiles by remember { mutableStateOf<List<PickedFile>>(emptyList()) }
    var zipLevel by remember { mutableFloatStateOf(6f) }
    var queue by remember { mutableStateOf<List<QueueItemState>>(emptyList()) }
    var extractedArtifacts by remember { mutableStateOf<List<OutputArtifact>>(emptyList()) }
    var hashResult by remember { mutableStateOf<MobileHashDigest?>(null) }
    var expectedHash by remember { mutableStateOf("") }
    var errorMsg by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }

    LaunchedEffect(incomingFiles) {
        if (incomingFiles.isNotEmpty()) {
            selectedFiles = incomingFiles
            activeTab = if (incomingFiles.size == 1 &&
                (incomingFiles.first().mimeType.contains("zip") || incomingFiles.first().name.endsWith(".zip", true))
            ) {
                ArchiveTab.EXTRACT_ZIP
            } else {
                ArchiveTab.CREATE_ZIP
            }
            queue = emptyList()
            extractedArtifacts = emptyList()
            hashResult = null
            errorMsg = null
            onConsumeIncoming()
        }
    }

    val multiPicker = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenMultipleDocuments(),
    ) { uris ->
        if (uris.isNotEmpty()) {
            selectedFiles = uris.map { UriStorageHelper.inspectUri(context, it) }
            queue = emptyList()
            extractedArtifacts = emptyList()
            hashResult = null
            errorMsg = null
        }
    }

    fun runCreateZip() {
        if (selectedFiles.isEmpty() || busy) return
        busy = true
        errorMsg = null
        val jobId = UUID.randomUUID().toString()
        queue = listOf(QueueItemState(jobId, "archive_compactor.zip", JobStatus.RUNNING, "Compressing…"))
        val snapshot = selectedFiles.toList()
        scope.launch {
            val workDir = UriStorageHelper.workDir(context)
            val exportDir = UriStorageHelper.exportDir(context)
            try {
                var totalIn = 0L
                val usedNames = mutableSetOf<String>()
                val pairs = snapshot.mapIndexed { idx, pf ->
                    var entryName = UriStorageHelper.sanitizeFileName(pf.name)
                    if (!usedNames.add(entryName.lowercase())) {
                        val base = entryName.substringBeforeLast('.')
                        val ext = entryName.substringAfterLast('.', "")
                        entryName = if (ext.isNotEmpty()) "${base}_${idx}.$ext" else "${base}_${idx}"
                        usedNames.add(entryName.lowercase())
                    }
                    val target = File(workDir, "z_${idx}_$entryName")
                    totalIn += UriStorageHelper.copyUriToFile(context, pf.uri, target)
                    entryName to target
                }
                val outName = "archive_compactor.zip"
                val dst = File(exportDir, "${UUID.randomUUID().toString().take(8)}_${outName}")
                val outBytes = NativeCoreAdapter.createZip(pairs, dst, zipLevel.toInt())
                val art = OutputArtifact(outName, dst.absolutePath, "application/zip", totalIn, outBytes, "${pairs.size} files")
                app.historyStore.record("Create ZIP", outName, totalIn, outBytes, "${pairs.size} files")
                queue = listOf(QueueItemState(jobId, outName, JobStatus.SUCCEEDED, "${pairs.size} files archived", art))
                onNotifyJob("ZIP created", "$outName (${formatBytes(outBytes)}).")
            } catch (err: Throwable) {
                queue = listOf(QueueItemState(jobId, "ZIP", JobStatus.FAILED, NativeCoreAdapter.formatError(err)))
            } finally {
                workDir.deleteRecursively()
                busy = false
            }
        }
    }

    fun runExtractZip() {
        val file = selectedFiles.firstOrNull() ?: return
        if (busy) return
        busy = true
        errorMsg = null
        extractedArtifacts = emptyList()
        scope.launch {
            val workDir = UriStorageHelper.workDir(context)
            val exportDir = File(UriStorageHelper.exportDir(context), "unzip_${UUID.randomUUID().toString().take(8)}")
            try {
                val src = File(workDir, UriStorageHelper.sanitizeFileName(file.name))
                val inBytes = UriStorageHelper.copyUriToFile(context, file.uri, src)
                val extractedNames = NativeCoreAdapter.extractZip(src, exportDir)
                val artifacts = extractedNames.mapNotNull { rel ->
                    val f = File(exportDir, rel)
                    if (!f.isFile) return@mapNotNull null
                    OutputArtifact(
                        fileName = f.name,
                        localPath = f.absolutePath,
                        mimeType = "application/octet-stream",
                        originalBytes = inBytes,
                        outputBytes = f.length(),
                        detail = rel,
                    )
                }
                extractedArtifacts = artifacts
                app.historyStore.record("Extract ZIP", file.name, inBytes, artifacts.sumOf { it.outputBytes }, "${artifacts.size} files")
                onNotifyJob("ZIP extracted", "${artifacts.size} file(s) extracted safely.")
            } catch (err: Throwable) {
                errorMsg = NativeCoreAdapter.formatError(err)
            } finally {
                workDir.deleteRecursively()
                busy = false
            }
        }
    }

    fun runHash() {
        val file = selectedFiles.firstOrNull() ?: return
        if (busy) return
        busy = true
        errorMsg = null
        hashResult = null
        scope.launch {
            val workDir = UriStorageHelper.workDir(context)
            try {
                val src = File(workDir, UriStorageHelper.sanitizeFileName(file.name))
                UriStorageHelper.copyUriToFile(context, file.uri, src)
                val digest = NativeCoreAdapter.computeFileHash(src)
                hashResult = digest
                app.historyStore.record("Hash", file.name, digest.totalBytes.toLong(), digest.totalBytes.toLong(), "SHA-256")
            } catch (err: Throwable) {
                errorMsg = NativeCoreAdapter.formatError(err)
            } finally {
                workDir.deleteRecursively()
                busy = false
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
                Text("ARCHIVE & INTEGRITY", style = MaterialTheme.typography.labelSmall, color = CompactorColors.Accent)
                Text("ZIP & Checksums", style = MaterialTheme.typography.headlineSmall)
                Text(
                    "Streaming ZIP creation, ZIP-slip-hardened extraction, and constant-memory SHA digests via compactor-core.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = CompactorColors.Muted,
                )
            }
        }

        item {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                ArchiveTab.entries.forEach { tab ->
                    FilterChip(
                        selected = activeTab == tab,
                        onClick = {
                            activeTab = tab
                            errorMsg = null
                        },
                        label = { Text(tab.label) },
                        enabled = !busy,
                    )
                }
            }
        }

        item {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(
                    onClick = {
                        val types = if (activeTab == ArchiveTab.EXTRACT_ZIP) {
                            arrayOf("application/zip", "application/x-zip-compressed", "*/*")
                        } else {
                            arrayOf("*/*")
                        }
                        multiPicker.launch(types)
                    },
                    enabled = !busy,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = CompactorColors.Primary,
                        contentColor = CompactorColors.OnPrimary,
                    ),
                ) {
                    Text(if (activeTab == ArchiveTab.CREATE_ZIP) "Pick Files" else "Pick File")
                }
                if (selectedFiles.isNotEmpty() && !busy) {
                    OutlinedButton(
                        onClick = {
                            selectedFiles = emptyList()
                            queue = emptyList()
                            extractedArtifacts = emptyList()
                            hashResult = null
                            errorMsg = null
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
                Text(
                    "${selectedFiles.size} file(s): ${selectedFiles.joinToString { it.name }}",
                    style = MaterialTheme.typography.labelSmall,
                )
            }
        }

        when (activeTab) {
            ArchiveTab.CREATE_ZIP -> {
                item {
                    Column {
                        Text("COMPRESSION LEVEL: ${zipLevel.toInt()}", style = MaterialTheme.typography.labelSmall)
                        Slider(
                            value = zipLevel,
                            onValueChange = { zipLevel = it },
                            valueRange = 0f..9f,
                            enabled = !busy,
                        )
                        Button(
                            onClick = ::runCreateZip,
                            enabled = selectedFiles.isNotEmpty() && !busy,
                            colors = ButtonDefaults.buttonColors(
                                containerColor = CompactorColors.Accent,
                                contentColor = CompactorColors.OnPrimary,
                            ),
                        ) {
                            Text(if (busy) "Archiving…" else "Create ZIP")
                        }
                    }
                }
                item {
                    QueueStatusCard(
                        items = queue,
                        onSave = onSaveArtifact,
                        onSaveAs = onSaveAsArtifact,
                        onShare = onShareArtifact,
                    )
                }
            }

            ArchiveTab.EXTRACT_ZIP -> {
                item {
                    Button(
                        onClick = ::runExtractZip,
                        enabled = selectedFiles.isNotEmpty() && !busy,
                        colors = ButtonDefaults.buttonColors(
                            containerColor = CompactorColors.Accent,
                            contentColor = CompactorColors.OnPrimary,
                        ),
                    ) {
                        Text(if (busy) "Extracting…" else "Extract ZIP")
                    }
                }
                items(extractedArtifacts) { art ->
                    Surface(
                        modifier = Modifier.fillMaxWidth(),
                        color = CompactorColors.Surface,
                        shape = RoundedCornerShape(4.dp),
                        border = BorderStroke(1.dp, CompactorColors.Border),
                    ) {
                        Row(
                            modifier = Modifier.padding(12.dp),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(art.detail.ifBlank { art.fileName }, style = MaterialTheme.typography.bodyMedium)
                                Text(formatBytes(art.outputBytes), style = MaterialTheme.typography.labelSmall)
                            }
                            OutlinedButton(onClick = { onSaveArtifact(art) }) { Text("Save") }
                            OutlinedButton(onClick = { onSaveAsArtifact(art) }) { Text("Save As") }
                            OutlinedButton(onClick = { onShareArtifact(art) }) { Text("Share") }
                        }
                    }
                }
            }

            ArchiveTab.CHECKSUM -> {
                item {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(
                            onClick = ::runHash,
                            enabled = selectedFiles.isNotEmpty() && !busy,
                            colors = ButtonDefaults.buttonColors(
                                containerColor = CompactorColors.Accent,
                                contentColor = CompactorColors.OnPrimary,
                            ),
                        ) {
                            Text(if (busy) "Hashing…" else "Compute SHA Checksums")
                        }
                        OutlinedTextField(
                            value = expectedHash,
                            onValueChange = { expectedHash = it },
                            label = { Text("Expected SHA-256 / SHA-1 / SHA-512 (optional)") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                }
                hashResult?.let { digest ->
                    item {
                        val trimmed = expectedHash.trim().lowercase()
                        val matchStatus = when {
                            trimmed.isEmpty() -> null
                            trimmed == digest.sha256.lowercase() -> "MATCHES SHA-256"
                            trimmed == digest.sha1.lowercase() -> "MATCHES SHA-1"
                            trimmed == digest.sha512.lowercase() -> "MATCHES SHA-512"
                            else -> "NO MATCH"
                        }
                        Surface(
                            modifier = Modifier.fillMaxWidth(),
                            color = CompactorColors.Surface,
                            shape = RoundedCornerShape(4.dp),
                            border = BorderStroke(
                                1.dp,
                                when {
                                    matchStatus == null -> CompactorColors.Border
                                    matchStatus.startsWith("MATCHES") -> CompactorColors.Accent
                                    else -> CompactorColors.Danger
                                },
                            ),
                        ) {
                            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                matchStatus?.let { status ->
                                    Text(
                                        status,
                                        style = MaterialTheme.typography.labelSmall,
                                        color = if (status.startsWith("MATCHES")) CompactorColors.Accent else CompactorColors.Danger,
                                    )
                                }
                                HashRow("SHA-256", digest.sha256) {
                                    clipboard.setText(AnnotatedString(digest.sha256))
                                }
                                HashRow("SHA-1", digest.sha1) {
                                    clipboard.setText(AnnotatedString(digest.sha1))
                                }
                                HashRow("SHA-512", digest.sha512) {
                                    clipboard.setText(AnnotatedString(digest.sha512))
                                }
                            }
                        }
                    }
                }
            }
        }

        errorMsg?.let { msg ->
            item {
                Surface(
                    modifier = Modifier.fillMaxWidth(),
                    color = CompactorColors.Surface,
                    shape = RoundedCornerShape(4.dp),
                    border = BorderStroke(1.dp, CompactorColors.Danger),
                ) {
                    Text(msg, modifier = Modifier.padding(12.dp), color = CompactorColors.Danger)
                }
            }
        }
    }
}

@Composable
private fun HashRow(label: String, value: String, onCopy: () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Text(label, style = MaterialTheme.typography.labelSmall, color = CompactorColors.Accent)
            OutlinedButton(onClick = onCopy) { Text("Copy") }
        }
        Text(value, fontFamily = FontFamily.Monospace, style = MaterialTheme.typography.labelSmall)
    }
}
