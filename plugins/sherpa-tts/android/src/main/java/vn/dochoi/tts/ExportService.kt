package vn.dochoi.tts

import android.annotation.SuppressLint
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.getcapacitor.JSObject

/**
 * Dịch vụ chạy nền khi đang xuất tệp nghe: giữ máy không ngủ và hiện thông báo tiến độ có nút Huỷ.
 * Việc tạo giọng thật sự nằm trong Exporter; dịch vụ này chỉ giữ cho Android không tắt app.
 */
class ExportService : Service() {

    companion object {
        private const val CHANNEL = "doc_ho_export"
        private const val NOTIF_ID = 1108
        private const val NOTIF_DONE = 1109
        const val ACTION_CANCEL = "vn.dochoi.tts.EXPORT_CANCEL"

        @Volatile private var instance: ExportService? = null
        @Volatile private var last: JSObject? = null
        private var lastPost = 0L

        fun start(ctx: Context) {
            if (instance != null) return
            try { ContextCompat.startForegroundService(ctx, Intent(ctx, ExportService::class.java)) } catch (_: Exception) {}
        }

        /** Cập nhật thanh tiến độ (tối đa ~1 lần/giây để không làm chậm máy). */
        fun update(ctx: Context, p: JSObject, now0: Boolean = false) {
            last = p
            val now = System.currentTimeMillis()
            if (!now0 && now - lastPost < 1000) return
            lastPost = now
            instance?.post()
        }

        /** Giữ / thả wakelock: thả khi đang chờ cắm sạc để máy được ngủ sâu. */
        fun hold(on: Boolean) {
            val w = instance?.wake ?: return
            try {
                if (on) { if (!w.isHeld) w.acquire(6 * 60 * 60 * 1000L) }
                else if (w.isHeld) w.release()
            } catch (_: Exception) {}
        }

        fun finish(ctx: Context, count: Int, title: String, err: String) {
            last = null
            instance?.let { s -> s.main.post { s.stopSelfNow() } }
            if (count == 0 && err.isEmpty()) return
            createChannel(ctx)
            val n = NotificationCompat.Builder(ctx, CHANNEL)
                .setSmallIcon(android.R.drawable.stat_sys_download_done)
                .setContentTitle(if (err.isNotEmpty() && count == 0) "Xuất tệp nghe bị lỗi" else "Đã xuất xong tệp nghe")
                .setContentText(if (err.isNotEmpty() && count == 0) err else if (count > 1) "$count cuốn · mở thẻ Tệp nghe" else "$title · mở thẻ Tệp nghe")
                .setContentIntent(openApp(ctx))
                .setAutoCancel(true)
                .build()
            notify(ctx, NOTIF_DONE, n)
        }

        @SuppressLint("MissingPermission")
        private fun notify(ctx: Context, id: Int, n: android.app.Notification) {
            try { NotificationManagerCompat.from(ctx).notify(id, n) } catch (_: SecurityException) {}
        }

        private fun openApp(ctx: Context): PendingIntent? {
            val i = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName) ?: return null
            i.flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            return PendingIntent.getActivity(ctx, 10, i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        }

        private fun createChannel(ctx: Context) {
            if (Build.VERSION.SDK_INT < 26) return
            val nm = ctx.getSystemService(NotificationManager::class.java)
            if (nm.getNotificationChannel(CHANNEL) == null) {
                nm.createNotificationChannel(NotificationChannel(CHANNEL, "Xuất tệp nghe", NotificationManager.IMPORTANCE_LOW).apply {
                    description = "Tiến độ xuất sách thành tệp âm thanh"
                    setShowBadge(false)
                })
            }
        }
    }

    private val main = android.os.Handler(android.os.Looper.getMainLooper())
    private var wake: PowerManager.WakeLock? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        instance = this
        createChannel(this)
        try {
            val type = if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC else 0
            ServiceCompat.startForeground(this, NOTIF_ID, build(), type)
        } catch (_: Exception) {}
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        wake = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "DocHo:export").apply {
            setReferenceCounted(false); if (!Exporter.waiting) acquire(6 * 60 * 60 * 1000L)
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_CANCEL) {
            Exporter.cancel(this, null)
            return START_NOT_STICKY
        }
        post()
        return START_NOT_STICKY
    }

    /** Android 15+: dịch vụ đồng bộ dữ liệu chỉ được chạy có hạn mỗi ngày. Dừng tạm, lần mở app sau làm tiếp. */
    override fun onTimeout(startId: Int, fgsType: Int) {
        Exporter.pauseAll()
        stopSelfNow()
    }

    override fun onDestroy() {
        instance = null
        try { wake?.release() } catch (_: Exception) {}
        wake = null
        super.onDestroy()
    }

    private fun stopSelfNow() {
        try { ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE) } catch (_: Exception) {}
        stopSelf()
    }

    private fun post() = main.post { notify(this, NOTIF_ID, build()) }

    private fun build(): android.app.Notification {
        val p = last
        val pct = p?.optInt("pct") ?: 0
        val why = p?.optString("wait") ?: ""
        val eta = p?.optLong("etaSec", -1) ?: -1
        val etaTxt = when {
            eta < 0 -> ""
            eta < 90 -> " · còn khoảng 1 phút"
            eta < 3600 -> " · còn khoảng ${eta / 60} phút"
            else -> " · còn khoảng ${eta / 3600} giờ ${(eta % 3600) / 60} phút"
        }
        val cancel = PendingIntent.getService(this, 11, Intent(this, ExportService::class.java).setAction(ACTION_CANCEL),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        return NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setContentTitle((if (why.isEmpty()) "Đang xuất: " else "Tạm dừng xuất: ") + (p?.optString("title")?.ifEmpty { null } ?: "tệp nghe"))
            .setContentText(when {
                p == null -> "Đang chuẩn bị giọng đọc…"
                why == "charge" -> "$pct% · cắm sạc để làm tiếp (giữ pin)"
                why == "low" -> "$pct% · pin yếu, cắm sạc để làm tiếp"
                else -> "$pct%" + (p.optString("chTitle").let { if (it.isNotEmpty()) " · $it" else "" }) + etaTxt
            })
            .setProgress(100, pct, p == null)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setContentIntent(openApp(this))
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Huỷ", cancel)
            .build()
    }
}
