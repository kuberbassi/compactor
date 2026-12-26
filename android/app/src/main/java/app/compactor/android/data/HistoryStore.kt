package app.compactor.android.data

import android.content.Context
import android.util.AtomicFile
import app.compactor.android.domain.HistoryEntry
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID

class HistoryStore(context: Context) {
    private val atomicFile = AtomicFile(File(context.filesDir, "processing_history.json"))
    private val _entries = MutableStateFlow(load())
    val entries: StateFlow<List<HistoryEntry>> = _entries.asStateFlow()

    @Synchronized
    fun record(
        tool: String,
        fileName: String,
        originalBytes: Long,
        outputBytes: Long,
        detail: String = "",
    ) {
        val next = buildList {
            add(
                HistoryEntry(
                    id = UUID.randomUUID().toString(),
                    timestampMs = System.currentTimeMillis(),
                    tool = tool,
                    fileName = fileName,
                    originalBytes = originalBytes,
                    outputBytes = outputBytes,
                    detail = detail,
                ),
            )
            addAll(_entries.value)
        }.take(MAX_ENTRIES)
        _entries.value = next
        persist(next)
    }

    @Synchronized
    fun clear() {
        _entries.value = emptyList()
        atomicFile.delete()
    }

    private fun load(): List<HistoryEntry> = runCatching {
        if (!atomicFile.baseFile.exists()) return emptyList()
        val raw = atomicFile.readFully().toString(Charsets.UTF_8)
        val arr = JSONArray(raw)
        buildList {
            for (i in 0 until arr.length()) {
                val obj = arr.getJSONObject(i)
                add(
                    HistoryEntry(
                        id = obj.optString("id"),
                        timestampMs = obj.optLong("timestampMs"),
                        tool = obj.optString("tool"),
                        fileName = obj.optString("fileName"),
                        originalBytes = obj.optLong("originalBytes"),
                        outputBytes = obj.optLong("outputBytes"),
                        detail = obj.optString("detail"),
                    ),
                )
            }
        }
    }.getOrDefault(emptyList())

    private fun persist(items: List<HistoryEntry>) {
        val arr = JSONArray()
        items.forEach { e ->
            arr.put(
                JSONObject()
                    .put("id", e.id)
                    .put("timestampMs", e.timestampMs)
                    .put("tool", e.tool)
                    .put("fileName", e.fileName)
                    .put("originalBytes", e.originalBytes)
                    .put("outputBytes", e.outputBytes)
                    .put("detail", e.detail),
            )
        }
        val stream = atomicFile.startWrite()
        try {
            stream.write(arr.toString().toByteArray(Charsets.UTF_8))
            atomicFile.finishWrite(stream)
        } catch (_: Exception) {
            atomicFile.failWrite(stream)
        }
    }

    companion object {
        private const val MAX_ENTRIES = 100
    }
}
