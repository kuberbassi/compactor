package app.compactor.android

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import app.compactor.android.data.HistoryStore
import app.compactor.android.data.UriStorageHelper
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

class CompactorApplication : Application() {
    lateinit var historyStore: HistoryStore
        private set

    private val appScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun onCreate() {
        super.onCreate()
        historyStore = HistoryStore(this)
        createNotificationChannel()
        appScope.launch {
            // Reclaim stale temporary work/export files older than 24 hours.
            UriStorageHelper.cleanupStaleCache(this@CompactorApplication)
        }
    }

    private fun createNotificationChannel() {
        val channel = NotificationChannel(
            JOBS_CHANNEL_ID,
            "Compactor Processing Jobs",
            NotificationManager.IMPORTANCE_LOW,
        ).apply {
            description = "Status updates for local image, PDF, archive, and hash jobs."
        }
        getSystemService(NotificationManager::class.java)?.createNotificationChannel(channel)
    }

    companion object {
        const val JOBS_CHANNEL_ID = "compactor_jobs"
    }
}
