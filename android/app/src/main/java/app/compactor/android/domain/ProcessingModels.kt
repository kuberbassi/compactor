package app.compactor.android.domain

import android.net.Uri

enum class ToolKind(val title: String, val subtitle: String, val route: String) {
    IMAGES("Images", "Compress, convert, scan clean & resize", "images"),
    PDF("PDF Tools", "Compress, merge, split, rotate & images-to-PDF", "pdf"),
    ARCHIVE("ZIP & Hash", "Create/extract ZIP and verify SHA-256", "archive"),
}

enum class JobStatus {
    PENDING,
    RUNNING,
    SUCCEEDED,
    FAILED,
    CANCELLED,
}

data class PickedFile(
    val uri: Uri,
    val name: String,
    val sizeBytes: Long,
    val mimeType: String,
)

data class OutputArtifact(
    val fileName: String,
    val localPath: String,
    val mimeType: String,
    val originalBytes: Long,
    val outputBytes: Long,
    val detail: String = "",
)

data class QueueItemState(
    val id: String,
    val name: String,
    val status: JobStatus = JobStatus.PENDING,
    val message: String = "",
    val output: OutputArtifact? = null,
)

data class HistoryEntry(
    val id: String,
    val timestampMs: Long,
    val tool: String,
    val fileName: String,
    val originalBytes: Long,
    val outputBytes: Long,
    val detail: String,
)

data class ImageJobOptions(
    val quality: Int = 80,
    val maxWidth: Int? = null,
    val maxHeight: Int? = null,
    val rotation: Int = 0,
    val flipH: Boolean = false,
    val flipV: Boolean = false,
    val grayscale: Boolean = false,
    val formatMime: String = "preserve",
    val scanFilter: String = "original",
)

enum class PdfAction(val label: String) {
    COMPRESS("Compress"),
    MERGE("Merge"),
    EXTRACT("Split / Extract"),
    ROTATE("Rotate All"),
    CROP("Crop Margins"),
    PAGE_COUNT("Page Count"),
    IMAGES_TO_PDF("Images to PDF"),
}

fun formatBytes(bytes: Long): String {
    if (bytes <= 0L) return "0 B"
    val kb = bytes / 1024.0
    if (kb < 1024.0) return String.format("%.1f KB", kb)
    val mb = kb / 1024.0
    if (mb < 1024.0) return String.format("%.2f MB", mb)
    return String.format("%.2f GB", mb / 1024.0)
}
