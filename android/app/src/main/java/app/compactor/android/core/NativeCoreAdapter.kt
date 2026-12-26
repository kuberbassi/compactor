package app.compactor.android.core

import app.compactor.android.domain.ImageJobOptions
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import uniffi.compactor_mobile.MobileCoreException
import uniffi.compactor_mobile.MobileHashDigest
import uniffi.compactor_mobile.MobileImageFileOutput
import uniffi.compactor_mobile.MobileImageOptions
import uniffi.compactor_mobile.MobilePageCommand
import uniffi.compactor_mobile.MobilePdfLayoutOptions
import uniffi.compactor_mobile.MobileZipFileEntry
import uniffi.compactor_mobile.compressPdfFile
import uniffi.compactor_mobile.coreVersion
import uniffi.compactor_mobile.createZipFromFiles
import uniffi.compactor_mobile.cropPdfMargins
import uniffi.compactor_mobile.extractPdfPages
import uniffi.compactor_mobile.extractZipToDir
import uniffi.compactor_mobile.hashFile
import uniffi.compactor_mobile.imagesToPdfPaths
import uniffi.compactor_mobile.mergePdfPaths
import uniffi.compactor_mobile.pdfPageCount
import uniffi.compactor_mobile.processImageFile
import uniffi.compactor_mobile.reorganizePdf
import uniffi.compactor_mobile.rotateAllPdfPages
import java.io.File

/**
 * Thin Kotlin coroutine adapter over the UniFFI-generated `uniffi.compactor_mobile` bindings.
 * All image, PDF, archive, and hashing algorithms execute exclusively inside `compactor-core`.
 */
object NativeCoreAdapter {
    fun engineVersion(): String = runCatching { coreVersion() }.getOrDefault("unavailable")

    fun formatError(err: Throwable): String = when (err) {
        is MobileCoreException.InvalidInput -> err.detail
        is MobileCoreException.Encode -> err.detail
        else -> err.message ?: err::class.simpleName ?: "Processing failed"
    }

    suspend fun processImage(
        inputFile: File,
        outputFile: File,
        options: ImageJobOptions,
    ): MobileImageFileOutput = withContext(Dispatchers.IO) {
        val ffiOptions = MobileImageOptions(
            quality = options.quality.coerceIn(1, 100).toUByte(),
            maxWidth = options.maxWidth?.takeIf { it > 0 }?.toUInt(),
            maxHeight = options.maxHeight?.takeIf { it > 0 }?.toUInt(),
            rotation = options.rotation.coerceIn(0, 360).toUShort(),
            flipH = options.flipH,
            flipV = options.flipV,
            grayscale = options.grayscale,
            dpi = null,
            downsampleByDpi = false,
            formatMime = options.formatMime,
            crop = null,
            scanFilter = options.scanFilter,
        )
        processImageFile(inputFile.absolutePath, outputFile.absolutePath, ffiOptions)
    }

    suspend fun compressPdf(
        inputFile: File,
        outputFile: File,
        removeMetadata: Boolean,
    ): Long = withContext(Dispatchers.IO) {
        compressPdfFile(inputFile.absolutePath, outputFile.absolutePath, removeMetadata).toLong()
    }

    suspend fun mergePdfs(
        inputFiles: List<File>,
        outputFile: File,
    ): Long = withContext(Dispatchers.IO) {
        mergePdfPaths(inputFiles.map { it.absolutePath }, outputFile.absolutePath).toLong()
    }

    suspend fun countPdfPages(inputFile: File): Int = withContext(Dispatchers.IO) {
        pdfPageCount(inputFile.readBytes()).toInt()
    }

    suspend fun extractPages(
        inputFile: File,
        outputFile: File,
        zeroBasedIndices: List<Int>,
    ): Long = withContext(Dispatchers.IO) {
        val result = extractPdfPages(
            inputFile.readBytes(),
            zeroBasedIndices.map { it.toUInt() },
        )
        outputFile.writeBytes(result)
        result.size.toLong()
    }

    suspend fun rotatePdf(
        inputFile: File,
        outputFile: File,
        degrees: Int,
    ): Long = withContext(Dispatchers.IO) {
        val result = rotateAllPdfPages(inputFile.readBytes(), degrees)
        outputFile.writeBytes(result)
        result.size.toLong()
    }

    suspend fun cropPdf(
        inputFile: File,
        outputFile: File,
        marginPct: Float,
    ): Long = withContext(Dispatchers.IO) {
        val result = cropPdfMargins(inputFile.readBytes(), marginPct)
        outputFile.writeBytes(result)
        result.size.toLong()
    }

    suspend fun reorganizePdfFile(
        inputFile: File,
        outputFile: File,
        commands: List<Pair<Int, Int>>,
    ): Long = withContext(Dispatchers.IO) {
        val result = reorganizePdf(
            inputFile.readBytes(),
            commands.map { (pageNum, rotDeg) ->
                MobilePageCommand(pageNumber = pageNum.toUInt(), rotationDegrees = rotDeg)
            },
        )
        outputFile.writeBytes(result)
        result.size.toLong()
    }

    suspend fun compileImagesToPdf(
        inputFiles: List<File>,
        outputFile: File,
        pageSize: String = "fit",
        orientation: String = "auto",
        marginPts: Float = 0f,
    ): Long = withContext(Dispatchers.IO) {
        imagesToPdfPaths(
            inputFiles.map { it.absolutePath },
            outputFile.absolutePath,
            MobilePdfLayoutOptions(
                pageSize = pageSize,
                orientation = orientation,
                marginPts = marginPts,
            ),
        ).toLong()
    }

    suspend fun createZip(
        entries: List<Pair<String, File>>,
        outputFile: File,
        level: Int,
    ): Long = withContext(Dispatchers.IO) {
        val ffiEntries = entries.map { (name, file) ->
            MobileZipFileEntry(name = name, sourcePath = file.absolutePath)
        }
        createZipFromFiles(ffiEntries, outputFile.absolutePath, level.coerceIn(0, 9).toUByte()).toLong()
    }

    suspend fun extractZip(
        zipFile: File,
        destDir: File,
    ): List<String> = withContext(Dispatchers.IO) {
        destDir.mkdirs()
        extractZipToDir(zipFile.absolutePath, destDir.absolutePath)
    }

    suspend fun computeFileHash(file: File): MobileHashDigest = withContext(Dispatchers.IO) {
        hashFile(file.absolutePath)
    }
}
