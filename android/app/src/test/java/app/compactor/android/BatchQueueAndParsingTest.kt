package app.compactor.android

import app.compactor.android.domain.BatchQueueRunner
import app.compactor.android.domain.JobStatus
import app.compactor.android.domain.OutputArtifact
import app.compactor.android.domain.QueueItemState
import app.compactor.android.domain.formatBytes
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class BatchQueueAndParsingTest {
    @Test
    fun parsesPageRangesAndRejectsInvalidSegments() {
        assertEquals(listOf(0, 1, 2, 4), BatchQueueRunner.parseOneBasedPageRange("1-3, 5"))
        assertEquals(listOf(0, 1, 2), BatchQueueRunner.parseOneBasedPageRange("1-10, 0, -2, abc", maxPages = 3))
        assertEquals(emptyList<Int>(), BatchQueueRunner.parseOneBasedPageRange("5-2, 0, bad"))
    }

    @Test
    fun sanitizesFilenamesAndResolvesExtensions() {
        assertEquals("report.pdf", BatchQueueRunner.sanitizeFileName("../nested/report.pdf"))
        assertEquals("safe_name.txt", BatchQueueRunner.sanitizeFileName("C:\\tmp\\safe:name.txt"))
        assertEquals("file", BatchQueueRunner.sanitizeFileName("   ...  "))
        assertEquals("jpg", BatchQueueRunner.extensionForMime("image/jpeg", "photo.bin"))
        assertEquals("webp", BatchQueueRunner.extensionForMime("image/webp", "photo.png"))
        assertEquals("png", BatchQueueRunner.extensionForMime("application/octet-stream", "scan.png"))
    }

    @Test
    fun formatsLargeFileSizesAccurately() {
        assertEquals("0 B", formatBytes(0L))
        assertEquals("512.0 KB", formatBytes(512L * 1024L))
        assertEquals("1.50 MB", formatBytes((1.5 * 1024 * 1024).toLong()))
        assertEquals("2.00 GB", formatBytes(2L * 1024L * 1024L * 1024L))
    }

    @Test
    fun retainsSuccessfulOutputsThroughPartialFailure() = runTest {
        var latest: List<QueueItemState> = emptyList()
        val finalStates = BatchQueueRunner.runSequential(
            items = listOf("a.jpg", "corrupt.jpg", "c.jpg"),
            nameOf = { it },
            onStateChanged = { latest = it },
            processItem = { _, name ->
                if (name == "corrupt.jpg") throw IllegalStateException("Decode failed")
                OutputArtifact(name, "/tmp/$name", "image/jpeg", 1000L, 400L, "OK")
            },
        )
        assertEquals(JobStatus.SUCCEEDED, finalStates[0].status)
        assertEquals(JobStatus.FAILED, finalStates[1].status)
        assertEquals("Decode failed", finalStates[1].message)
        assertEquals(JobStatus.SUCCEEDED, finalStates[2].status)
        assertEquals(finalStates, latest)
    }

    @Test
    fun marksRemainingItemsCancelledWhenJobIsCancelled() = runTest {
        var latest: List<QueueItemState> = emptyList()
        val job = launch {
            try {
                BatchQueueRunner.runSequential(
                    items = listOf("one.jpg", "two.jpg", "three.jpg"),
                    nameOf = { it },
                    onStateChanged = { latest = it },
                    processItem = { idx, name ->
                        if (idx == 1) delay(5_000)
                        OutputArtifact(name, "/tmp/$name", "image/jpeg", 100L, 50L, "Done")
                    },
                )
            } catch (_: CancellationException) {
                // Expected cancellation propagation.
            }
        }
        delay(50)
        job.cancel()
        job.join()

        assertEquals(JobStatus.SUCCEEDED, latest[0].status)
        assertEquals(JobStatus.CANCELLED, latest[1].status)
        assertEquals(JobStatus.CANCELLED, latest[2].status)
        assertTrue(latest[0].output != null)
    }
}
