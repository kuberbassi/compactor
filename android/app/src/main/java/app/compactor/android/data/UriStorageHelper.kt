package app.compactor.android.data

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import androidx.core.content.FileProvider
import app.compactor.android.domain.BatchQueueRunner
import app.compactor.android.domain.OutputArtifact
import app.compactor.android.domain.PickedFile
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.util.UUID

sealed class SaveResult {
    data class Saved(val uri: Uri, val destinationLabel: String) : SaveResult()
    data object NeedsSafFallback : SaveResult()
    data class Failed(val reason: String) : SaveResult()
}

object UriStorageHelper {
    private const val STREAM_BUFFER_BYTES = 64 * 1024
    const val DEFAULT_RETENTION_MS = 24L * 60L * 60L * 1000L

    fun inspectUri(context: Context, uri: Uri): PickedFile {
        var name: String? = null
        var size = 0L
        runCatching {
            context.contentResolver.query(
                uri,
                arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE),
                null,
                null,
                null,
            )?.use { c ->
                if (c.moveToFirst()) {
                    val nameIdx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    val sizeIdx = c.getColumnIndex(OpenableColumns.SIZE)
                    if (nameIdx >= 0 && !c.isNull(nameIdx)) name = c.getString(nameIdx)
                    if (sizeIdx >= 0 && !c.isNull(sizeIdx)) size = c.getLong(sizeIdx).coerceAtLeast(0L)
                }
            }
        }
        val rawName = name?.takeIf { it.isNotBlank() }
            ?: uri.lastPathSegment?.takeIf { it.isNotBlank() }
            ?: "file"
        val sanitized = sanitizeFileName(rawName)
        val extFromName = sanitized.substringAfterLast('.', "").lowercase()
        val mimeFromExt = if (extFromName.isNotEmpty()) {
            MimeTypeMap.getSingleton().getMimeTypeFromExtension(extFromName)
        } else {
            null
        }
        val providerMime = runCatching { context.contentResolver.getType(uri) }
            .getOrNull()
            .orEmpty()
        val mime = when {
            providerMime.isNotBlank() && providerMime != "application/octet-stream" -> providerMime
            !mimeFromExt.isNullOrBlank() -> mimeFromExt
            else -> "application/octet-stream"
        }

        val finalName = if (!sanitized.contains('.') && mime != "application/octet-stream") {
            val inferredExt = MimeTypeMap.getSingleton().getExtensionFromMimeType(mime)
            if (!inferredExt.isNullOrBlank()) "$sanitized.$inferredExt" else sanitized
        } else {
            sanitized
        }

        return PickedFile(
            uri = uri,
            name = finalName,
            sizeBytes = size,
            mimeType = mime,
        )
    }

    fun sanitizeFileName(raw: String): String = BatchQueueRunner.sanitizeFileName(raw)

    fun workDir(context: Context): File =
        File(context.cacheDir, "work/${UUID.randomUUID()}").apply { mkdirs() }

    fun exportDir(context: Context): File =
        File(context.cacheDir, "exports").apply { mkdirs() }

    fun cleanupStaleCache(context: Context, maxAgeMs: Long = DEFAULT_RETENTION_MS) {
        val now = System.currentTimeMillis()
        listOf(File(context.cacheDir, "work"), File(context.cacheDir, "exports")).forEach { root ->
            if (!root.exists()) return@forEach
            root.listFiles()?.forEach { child ->
                val age = now - child.lastModified()
                if (age >= maxAgeMs) {
                    runCatching {
                        if (child.isDirectory) child.deleteRecursively() else child.delete()
                    }
                }
            }
        }
    }

    fun copyUriToFile(context: Context, uri: Uri, target: File): Long {
        target.parentFile?.mkdirs()
        val input = context.contentResolver.openInputStream(uri)
            ?: throw IllegalStateException("Cannot open selected file stream.")
        input.use { src ->
            FileOutputStream(target).use { dst ->
                val buf = ByteArray(STREAM_BUFFER_BYTES)
                var total = 0L
                while (true) {
                    val read = src.read(buf)
                    if (read <= 0) break
                    dst.write(buf, 0, read)
                    total += read
                }
                dst.flush()
                return total
            }
        }
    }

    suspend fun saveArtifactToDownloads(context: Context, artifact: OutputArtifact): SaveResult =
        withContext(Dispatchers.IO) {
            val src = File(artifact.localPath)
            if (!src.isFile) return@withContext SaveResult.Failed("Output file is no longer available in cache.")
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
                return@withContext SaveResult.NeedsSafFallback
            }

            val values = ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, sanitizeFileName(artifact.fileName))
                put(MediaStore.MediaColumns.MIME_TYPE, artifact.mimeType)
                put(MediaStore.MediaColumns.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/Compactor")
                put(MediaStore.MediaColumns.IS_PENDING, 1)
            }
            val resolver = context.contentResolver
            val targetUri = runCatching {
                resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
            }.getOrNull() ?: return@withContext SaveResult.NeedsSafFallback

            try {
                val stream = resolver.openOutputStream(targetUri)
                    ?: throw IllegalStateException("Could not open Downloads destination stream.")
                stream.use { out ->
                    FileInputStream(src).use { input ->
                        input.copyTo(out, STREAM_BUFFER_BYTES)
                    }
                }
                values.clear()
                values.put(MediaStore.MediaColumns.IS_PENDING, 0)
                resolver.update(targetUri, values, null, null)
                SaveResult.Saved(targetUri, "Downloads/Compactor")
            } catch (_: Exception) {
                runCatching { resolver.delete(targetUri, null, null) }
                SaveResult.NeedsSafFallback
            }
        }

    suspend fun saveArtifactToUri(
        context: Context,
        artifact: OutputArtifact,
        targetUri: Uri,
    ): SaveResult = withContext(Dispatchers.IO) {
        val src = File(artifact.localPath)
        if (!src.isFile) return@withContext SaveResult.Failed("Output file is no longer available in cache.")
        try {
            val out = context.contentResolver.openOutputStream(targetUri, "wt")
                ?: return@withContext SaveResult.Failed("Could not open selected destination.")
            out.use { dst ->
                FileInputStream(src).use { input ->
                    input.copyTo(dst, STREAM_BUFFER_BYTES)
                }
            }
            SaveResult.Saved(targetUri, artifact.fileName)
        } catch (err: Exception) {
            SaveResult.Failed(err.message ?: "Failed writing to selected destination.")
        }
    }

    fun shareArtifact(context: Context, artifact: OutputArtifact): Boolean {
        val file = File(artifact.localPath)
        if (!file.isFile) return false
        return runCatching {
            val authority = "${context.packageName}.fileprovider"
            val shareUri = FileProvider.getUriForFile(context, authority, file)
            val intent = Intent(Intent.ACTION_SEND).apply {
                type = artifact.mimeType
                putExtra(Intent.EXTRA_STREAM, shareUri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            context.startActivity(Intent.createChooser(intent, "Share ${artifact.fileName}"))
            true
        }.getOrDefault(false)
    }
}
