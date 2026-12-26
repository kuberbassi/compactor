package app.compactor.android.domain

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.ensureActive
import kotlin.coroutines.coroutineContext

/**
 * Pure Kotlin helpers for queue execution, filename safety, MIME extensions, and PDF page ranges.
 * Shared across UI screens, WorkManager jobs, and JVM unit tests.
 */
object BatchQueueRunner {
    fun sanitizeFileName(raw: String): String =
        raw.substringAfterLast('/')
            .substringAfterLast('\\')
            .replace(Regex("[\\r\\n\\t\\u0000:<>\"|?*]"), "_")
            .trim()
            .trim('.')
            .ifBlank { "file" }

    fun extensionForMime(mime: String, fallbackName: String): String = when (mime.lowercase()) {
        "image/jpeg", "image/jpg" -> "jpg"
        "image/png" -> "png"
        "image/webp" -> "webp"
        "application/pdf" -> "pdf"
        "application/zip" -> "zip"
        else -> fallbackName.substringAfterLast('.', "bin").ifBlank { "bin" }
    }

    /**
     * Parses 1-based page specs like `"1-3, 5, 8"` into validated 0-based indices.
     * Rejects zero, negative, inverted, and non-numeric segments cleanly.
     */
    fun parseOneBasedPageRange(raw: String, maxPages: Int? = null): List<Int> {
        val indices = mutableListOf<Int>()
        raw.split(',').map { it.trim() }.filter { it.isNotEmpty() }.forEach { part ->
            val dash = part.indexOf('-')
            if (dash > 0) {
                val start = part.substring(0, dash).trim().toIntOrNull()
                val end = part.substring(dash + 1).trim().toIntOrNull()
                if (start != null && end != null && start >= 1 && end >= start) {
                    val cappedEnd = if (maxPages != null) end.coerceAtMost(maxPages) else end
                    if (cappedEnd >= start && (cappedEnd - start) < 10_000) {
                        for (p in start..cappedEnd) indices.add(p - 1)
                    }
                }
            } else {
                val page = part.toIntOrNull()
                if (page != null && page >= 1 && (maxPages == null || page <= maxPages)) {
                    indices.add(page - 1)
                }
            }
        }
        return indices
    }

    /**
     * Executes items sequentially with cancellation propagation, partial-failure isolation,
     * and guaranteed cleanup via [processItem].
     */
    suspend fun <T> runSequential(
        items: List<T>,
        nameOf: (T) -> String,
        onStateChanged: (List<QueueItemState>) -> Unit,
        processItem: suspend (index: Int, item: T) -> OutputArtifact,
        formatError: (Throwable) -> String = { it.message ?: "Processing failed" },
    ): List<QueueItemState> {
        var states = items.mapIndexed { idx, item ->
            QueueItemState(id = "job-$idx-${nameOf(item)}", name = nameOf(item), status = JobStatus.PENDING)
        }
        onStateChanged(states)

        for ((idx, item) in items.withIndex()) {
            try {
                coroutineContext.ensureActive()
            } catch (ce: CancellationException) {
                states = states.mapIndexed { i, q ->
                    if (i >= idx && q.status != JobStatus.SUCCEEDED && q.status != JobStatus.FAILED) {
                        q.copy(status = JobStatus.CANCELLED, message = "Cancelled")
                    } else {
                        q
                    }
                }
                onStateChanged(states)
                throw ce
            }

            states = states.toMutableList().also {
                it[idx] = it[idx].copy(status = JobStatus.RUNNING, message = "Processing…")
            }
            onStateChanged(states)

            try {
                val artifact = processItem(idx, item)
                states = states.toMutableList().also {
                    it[idx] = it[idx].copy(
                        status = JobStatus.SUCCEEDED,
                        message = artifact.detail.ifBlank { "Completed" },
                        output = artifact,
                    )
                }
                onStateChanged(states)
            } catch (ce: CancellationException) {
                states = states.mapIndexed { i, q ->
                    if (i >= idx && q.status != JobStatus.SUCCEEDED && q.status != JobStatus.FAILED) {
                        q.copy(status = JobStatus.CANCELLED, message = "Cancelled")
                    } else {
                        q
                    }
                }
                onStateChanged(states)
                throw ce
            } catch (err: Throwable) {
                states = states.toMutableList().also {
                    it[idx] = it[idx].copy(
                        status = JobStatus.FAILED,
                        message = formatError(err),
                    )
                }
                onStateChanged(states)
            }
        }
        return states
    }
}
