package app.compactor.android.work

import android.content.Context
import android.content.pm.ServiceInfo
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.work.CoroutineWorker
import androidx.work.Data
import androidx.work.ForegroundInfo
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import app.compactor.android.CompactorApplication
import app.compactor.android.core.NativeCoreAdapter
import app.compactor.android.data.UriStorageHelper
import app.compactor.android.domain.BatchQueueRunner
import app.compactor.android.domain.ImageJobOptions
import java.io.File
import java.util.UUID

/**
 * Persistent background WorkManager job for image batches staged into app cache.
 * Allows large sequential processing queues to finish safely even if the user leaves the screen.
 */
class CompactorImageWorker(
    appContext: Context,
    params: WorkerParameters,
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val app = applicationContext as CompactorApplication
        val paths = inputData.getStringArray(KEY_INPUT_PATHS)?.toList().orEmpty()
        val names = inputData.getStringArray(KEY_INPUT_NAMES)?.toList().orEmpty()
        if (paths.isEmpty()) return Result.failure()

        val opts = ImageJobOptions(
            quality = inputData.getInt(KEY_QUALITY, 80),
            maxWidth = inputData.getInt(KEY_MAX_WIDTH, 0).takeIf { it > 0 },
            rotation = inputData.getInt(KEY_ROTATION, 0),
            grayscale = inputData.getBoolean(KEY_GRAYSCALE, false),
            formatMime = inputData.getString(KEY_FORMAT_MIME) ?: "preserve",
            scanFilter = inputData.getString(KEY_SCAN_FILTER) ?: "original",
        )

        setForegroundAsync(createForegroundInfo(0, paths.size))
        val exportDir = UriStorageHelper.exportDir(applicationContext)
        val outPaths = mutableListOf<String>()
        var succeeded = 0

        for ((idx, path) in paths.withIndex()) {
            if (isStopped) return Result.retry()
            val src = File(path)
            if (!src.isFile) continue
            val displayName = names.getOrElse(idx) { src.name }
            val tempOut = File(src.parentFile ?: exportDir, "work_out_$idx")
            try {
                val inBytes = src.length()
                val res = NativeCoreAdapter.processImage(src, tempOut, opts)
                val ext = BatchQueueRunner.extensionForMime(res.mime, displayName)
                val base = displayName.substringBeforeLast('.').ifBlank { "image" }
                val outName = "${base}_compactor.$ext"
                val finalFile = File(exportDir, "${UUID.randomUUID().toString().take(8)}_$outName")
                tempOut.copyTo(finalFile, overwrite = true)
                outPaths.add(finalFile.absolutePath)
                app.historyStore.record(
                    tool = "Image (BG)",
                    fileName = outName,
                    originalBytes = inBytes,
                    outputBytes = res.bytesWritten.toLong(),
                    detail = "${res.width}×${res.height}",
                )
                succeeded += 1
            } finally {
                tempOut.delete()
                src.delete()
                src.parentFile?.takeIf { it.name != "work" && it.list()?.isEmpty() == true }?.delete()
            }
            setForegroundAsync(createForegroundInfo(idx + 1, paths.size))
        }

        return if (succeeded > 0) {
            Result.success(
                Data.Builder()
                    .putInt(KEY_SUCCEEDED_COUNT, succeeded)
                    .putStringArray(KEY_OUTPUT_PATHS, outPaths.toTypedArray())
                    .build(),
            )
        } else {
            Result.failure()
        }
    }

    private fun createForegroundInfo(done: Int, total: Int): ForegroundInfo {
        val notification = NotificationCompat.Builder(applicationContext, CompactorApplication.JOBS_CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setContentTitle("Compactor processing images")
            .setContentText("$done / $total complete")
            .setProgress(total.coerceAtLeast(1), done, false)
            .setOngoing(true)
            .build()
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ForegroundInfo(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            ForegroundInfo(NOTIFICATION_ID, notification)
        }
    }

    companion object {
        private const val NOTIFICATION_ID = 4102
        const val KEY_INPUT_PATHS = "input_paths"
        const val KEY_INPUT_NAMES = "input_names"
        const val KEY_QUALITY = "quality"
        const val KEY_MAX_WIDTH = "max_width"
        const val KEY_ROTATION = "rotation"
        const val KEY_GRAYSCALE = "grayscale"
        const val KEY_FORMAT_MIME = "format_mime"
        const val KEY_SCAN_FILTER = "scan_filter"
        const val KEY_SUCCEEDED_COUNT = "succeeded_count"
        const val KEY_OUTPUT_PATHS = "output_paths"

        fun enqueue(
            context: Context,
            stagedFiles: List<Pair<String, File>>,
            options: ImageJobOptions,
        ): UUID {
            val data = Data.Builder()
                .putStringArray(KEY_INPUT_NAMES, stagedFiles.map { it.first }.toTypedArray())
                .putStringArray(KEY_INPUT_PATHS, stagedFiles.map { it.second.absolutePath }.toTypedArray())
                .putInt(KEY_QUALITY, options.quality)
                .putInt(KEY_MAX_WIDTH, options.maxWidth ?: 0)
                .putInt(KEY_ROTATION, options.rotation)
                .putBoolean(KEY_GRAYSCALE, options.grayscale)
                .putString(KEY_FORMAT_MIME, options.formatMime)
                .putString(KEY_SCAN_FILTER, options.scanFilter)
                .build()
            val req = OneTimeWorkRequestBuilder<CompactorImageWorker>()
                .setInputData(data)
                .build()
            WorkManager.getInstance(context).enqueue(req)
            return req.id
        }
    }
}
