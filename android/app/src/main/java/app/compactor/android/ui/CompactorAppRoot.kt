package app.compactor.android.ui

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.FolderZip
import androidx.compose.material.icons.outlined.History
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Image
import androidx.compose.material.icons.outlined.PictureAsPdf
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import app.compactor.android.CompactorApplication
import app.compactor.android.core.NativeCoreAdapter
import app.compactor.android.data.SaveResult
import app.compactor.android.data.UriStorageHelper
import app.compactor.android.domain.OutputArtifact
import app.compactor.android.domain.PickedFile
import app.compactor.android.domain.ToolKind
import app.compactor.android.theme.CompactorColors
import app.compactor.android.ui.screens.ArchiveHashScreen
import app.compactor.android.ui.screens.HistoryScreen
import app.compactor.android.ui.screens.HomeScreen
import app.compactor.android.ui.screens.ImageToolScreen
import app.compactor.android.ui.screens.PdfToolScreen
import kotlinx.coroutines.launch

private enum class AppRoute(val label: String) {
    HOME("Home"),
    IMAGES("Images"),
    PDF("PDF"),
    ARCHIVE("ZIP/Hash"),
    HISTORY("History"),
}

@Composable
fun CompactorAppRoot(
    incomingSharedFiles: List<PickedFile>,
    onIncomingConsumed: () -> Unit,
) {
    val context = LocalContext.current
    val app = context.applicationContext as CompactorApplication
    val history by app.historyStore.entries.collectAsState()
    val snackbarHostState = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()
    val engineVersion = remember { NativeCoreAdapter.engineVersion() }

    var route by remember { mutableStateOf(AppRoute.HOME) }
    var pendingForImages by remember { mutableStateOf<List<PickedFile>>(emptyList()) }
    var pendingForPdf by remember { mutableStateOf<List<PickedFile>>(emptyList()) }
    var pendingForArchive by remember { mutableStateOf<List<PickedFile>>(emptyList()) }
    var pendingSaveAs by remember { mutableStateOf<OutputArtifact?>(null) }

    val saveAsLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.CreateDocument("*/*"),
    ) { targetUri ->
        val art = pendingSaveAs
        pendingSaveAs = null
        if (targetUri == null || art == null) return@rememberLauncherForActivityResult
        scope.launch {
            val result = UriStorageHelper.saveArtifactToUri(context, art, targetUri)
            snackbarHostState.showSnackbar(
                when (result) {
                    is SaveResult.Saved -> "Saved ${art.fileName}"
                    is SaveResult.Failed -> result.reason
                    SaveResult.NeedsSafFallback -> "Unable to write ${art.fileName}"
                },
            )
        }
    }

    LaunchedEffect(incomingSharedFiles) {
        if (incomingSharedFiles.isNotEmpty()) {
            val allImages = incomingSharedFiles.all { it.mimeType.startsWith("image/") }
            val anyPdf = incomingSharedFiles.any {
                it.mimeType == "application/pdf" || it.name.endsWith(".pdf", true)
            }
            when {
                allImages -> {
                    pendingForImages = incomingSharedFiles
                    route = AppRoute.IMAGES
                }
                anyPdf -> {
                    pendingForPdf = incomingSharedFiles
                    route = AppRoute.PDF
                }
                else -> {
                    pendingForArchive = incomingSharedFiles
                    route = AppRoute.ARCHIVE
                }
            }
            onIncomingConsumed()
        }
    }

    val requestSaveAs: (OutputArtifact) -> Unit = { artifact ->
        pendingSaveAs = artifact
        saveAsLauncher.launch(UriStorageHelper.sanitizeFileName(artifact.fileName))
    }

    val saveArtifact: (OutputArtifact) -> Unit = { artifact ->
        scope.launch {
            when (val res = UriStorageHelper.saveArtifactToDownloads(context, artifact)) {
                is SaveResult.Saved ->
                    snackbarHostState.showSnackbar("Saved ${artifact.fileName} to ${res.destinationLabel}")
                SaveResult.NeedsSafFallback ->
                    requestSaveAs(artifact)
                is SaveResult.Failed ->
                    snackbarHostState.showSnackbar(res.reason)
            }
        }
    }

    val shareArtifact: (OutputArtifact) -> Unit = { artifact ->
        if (!UriStorageHelper.shareArtifact(context, artifact)) {
            scope.launch {
                snackbarHostState.showSnackbar("Unable to share ${artifact.fileName}")
            }
        }
    }

    val notifyJob: (String, String) -> Unit = { title, body ->
        scope.launch { snackbarHostState.showSnackbar("$title: $body") }
        val allowed = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        if (allowed) {
            runCatching {
                val notification = NotificationCompat.Builder(context, CompactorApplication.JOBS_CHANNEL_ID)
                    .setSmallIcon(android.R.drawable.stat_sys_download_done)
                    .setContentTitle(title)
                    .setContentText(body)
                    .setAutoCancel(true)
                    .build()
                NotificationManagerCompat.from(context).notify((System.currentTimeMillis() and 0x7fff).toInt(), notification)
            }
        }
    }

    Scaffold(
        containerColor = CompactorColors.Background,
        snackbarHost = { SnackbarHost(snackbarHostState) },
        bottomBar = {
            NavigationBar(containerColor = CompactorColors.Surface) {
                AppRoute.entries.forEach { dest ->
                    val icon = when (dest) {
                        AppRoute.HOME -> Icons.Outlined.Home
                        AppRoute.IMAGES -> Icons.Outlined.Image
                        AppRoute.PDF -> Icons.Outlined.PictureAsPdf
                        AppRoute.ARCHIVE -> Icons.Outlined.FolderZip
                        AppRoute.HISTORY -> Icons.Outlined.History
                    }
                    NavigationBarItem(
                        selected = route == dest,
                        onClick = { route = dest },
                        icon = { Icon(icon, contentDescription = dest.label) },
                        label = { Text(dest.label) },
                    )
                }
            }
        },
    ) { padding ->
        Box(modifier = Modifier.padding(padding)) {
            when (route) {
                AppRoute.HOME -> HomeScreen(
                    engineVersion = engineVersion,
                    recentHistory = history,
                    onOpenTool = { tool ->
                        route = when (tool) {
                            ToolKind.IMAGES -> AppRoute.IMAGES
                            ToolKind.PDF -> AppRoute.PDF
                            ToolKind.ARCHIVE -> AppRoute.ARCHIVE
                        }
                    },
                    onOpenHistory = { route = AppRoute.HISTORY },
                )

                AppRoute.IMAGES -> ImageToolScreen(
                    incomingFiles = pendingForImages,
                    onConsumeIncoming = { pendingForImages = emptyList() },
                    onSaveArtifact = saveArtifact,
                    onSaveAsArtifact = requestSaveAs,
                    onShareArtifact = shareArtifact,
                    onNotifyJob = notifyJob,
                )

                AppRoute.PDF -> PdfToolScreen(
                    incomingFiles = pendingForPdf,
                    onConsumeIncoming = { pendingForPdf = emptyList() },
                    onSaveArtifact = saveArtifact,
                    onSaveAsArtifact = requestSaveAs,
                    onShareArtifact = shareArtifact,
                    onNotifyJob = notifyJob,
                )

                AppRoute.ARCHIVE -> ArchiveHashScreen(
                    incomingFiles = pendingForArchive,
                    onConsumeIncoming = { pendingForArchive = emptyList() },
                    onSaveArtifact = saveArtifact,
                    onSaveAsArtifact = requestSaveAs,
                    onShareArtifact = shareArtifact,
                    onNotifyJob = notifyJob,
                )

                AppRoute.HISTORY -> HistoryScreen(
                    entries = history,
                    onClear = { app.historyStore.clear() },
                )
            }
        }
    }
}
