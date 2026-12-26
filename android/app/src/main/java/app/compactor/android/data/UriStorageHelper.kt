package app.compactor.android.data

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.provider.OpenableColumns
import androidx.core.content.FileProvider
import app.compactor.android.domain.OutputArtifact
import app.compactor.android.domain.PickedFile
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.util.UUID

object UriStorageHelper {
    private const val STREAM_BUFFER_BYTES = 64 * 1024

    fun inspectUri(context: Context, uri: Uri): PickedFile {
        var name = "file"
        var size = 0L
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
            if (c.moveToFirst()) {
                val nameIdx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                val sizeIdx = c.getColumnIndex(OpenableColumns.SIZE)
                if (nameIdx >= 0) name = c.getString(nameIdx) ?: name
                if (sizeIdx >= 0 && !c.isNull(sizeIdx)) size = c.getLong(sizeIdx)
            }
        }
        val mime = context.contentResolver.getType(uri) ?: "application/octet-stream"
        return PickedFile(
            uri = uri,
            name = sanitizeFileName(name),
            sizeBytes = size,
            mimeType = mime,
        )
    }

    fun sanitizeFileName(raw: String): String =
        raw.substringAfterLast('/')
            .substringAfterLast('\\')
            .replace(Regex("[\\r\\n\\t\\u0000]"), "_")
            .ifBlank { "file" }

    fun workDir(context: Context): File =
        File(context.cacheDir, "work/${UUID.randomUUID()}").apply { mkdirs() }

    fun exportDir(context: Context): File =
        File(context.cacheDir, "exports").apply { mkdirs() }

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

    fun saveArtifactToDownloads(context: Context, artifact: OutputArtifact): Uri? {
        val src = File(artifact.localPath)
        if (!src.isFile) return null
        val values = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, sanitizeFileName(artifact.fileName))
            put(MediaStore.MediaColumns.MIME_TYPE, artifact.mimeType)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                put(MediaStore.MediaColumns.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/Compactor")
                put(MediaStore.MediaColumns.IS_PENDING, 1)
            }
        }
        val resolver = context.contentResolver
        val collection = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            MediaStore.Downloads.EXTERNAL_CONTENT_URI
        } else {
            return null
        }
        val targetUri = resolver.insert(collection, values) ?: return null
        return try {
            resolver.openOutputStream(targetUri)?.use { out ->
                FileInputStream(src).use { input ->
                    input.copyTo(out, STREAM_BUFFER_BYTES)
                }
            } ?: return null
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                values.clear()
                values.put(MediaStore.MediaColumns.IS_PENDING, 0)
                resolver.update(targetUri, values, null, null)
            }
            targetUri
        } catch (_: Exception) {
            resolver.delete(targetUri, null, null)
            null
        }
    }

    fun shareArtifact(context: Context, artifact: OutputArtifact) {
        val file = File(artifact.localPath)
        if (!file.isFile) return
        val authority = "${context.packageName}.fileprovider"
        val shareUri = FileProvider.getUriForFile(context, authority, file)
        val intent = Intent(Intent.ACTION_SEND).apply {
            type = artifact.mimeType
            putExtra(Intent.EXTRA_STREAM, shareUri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        context.startActivity(Intent.createChooser(intent, "Share ${artifact.fileName}"))
    }
}
