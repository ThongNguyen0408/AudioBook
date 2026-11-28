package vn.dochoi.tts

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.widget.RemoteViews

/**
 * Widget "Nghe tiếp" trên màn hình chính: tên sách, chương đang nghe và nút phát/tạm dừng.
 *
 * - Giọng đọc đang nạp sách (app còn chạy): nút gửi thẳng lệnh phát/dừng cho PlaybackService, không mở app.
 * - App đã bị tắt: nút mở app với lệnh WIDGET_PLAY; JS (books-studio.js) mở lại cuốn đó và phát tiếp.
 * Thông tin cuối cùng được lưu trong SharedPreferences để widget vẫn hiện đúng sau khi app bị tắt.
 */
class NowWidget : AppWidgetProvider() {
    override fun onUpdate(ctx: Context, mgr: AppWidgetManager, ids: IntArray) { push(ctx, mgr, ids) }

    companion object {
        const val ACTION_PLAY = "vn.dochoi.tts.WIDGET_PLAY"
        const val EXTRA_BOOK = "vn.dochoi.tts.BOOK"
        private var lastKey = ""
        private var lastSaved = ""

        /** Gọi khi sách/chương/trạng thái phát đổi. Không có widget nào thì chỉ lưu thông tin. */
        fun update(ctx: Context) {
            try {
                val app = ctx.applicationContext
                val p = app.getSharedPreferences("doc_ho", Context.MODE_PRIVATE)
                val saved = "${Player.bookId}|${Player.bookTitle}|${Player.currentChapterTitle}"
                if (Player.bookId.isNotEmpty() && saved != lastSaved) {
                    lastSaved = saved
                    p.edit().putString("w_book", Player.bookId).putString("w_title", Player.bookTitle)
                        .putString("w_sub", Player.currentChapterTitle).apply()
                }
                val mgr = AppWidgetManager.getInstance(app)
                val ids = mgr.getAppWidgetIds(ComponentName(app, NowWidget::class.java))
                if (ids.isEmpty()) return
                val key = "${p.getString("w_book", "")}|${p.getString("w_sub", "")}|${Player.playing}|${live()}"
                if (key == lastKey) return
                lastKey = key
                push(app, mgr, ids)
            } catch (_: Exception) {}
        }

        private fun live() = Player.bookId.isNotEmpty() && Player.chapters.isNotEmpty() && PlaybackService.instance != null

        private fun push(ctx: Context, mgr: AppWidgetManager, ids: IntArray) {
            val p = ctx.getSharedPreferences("doc_ho", Context.MODE_PRIVATE)
            val book = p.getString("w_book", "") ?: ""
            val title = p.getString("w_title", "") ?: ""
            val sub = p.getString("w_sub", "") ?: ""
            val playing = Player.playing && live()
            val v = RemoteViews(ctx.packageName, R.layout.dh_widget_now)
            v.setTextViewText(R.id.dh_w_title, if (title.isNotEmpty()) title else "AudioBook")
            v.setTextViewText(R.id.dh_w_sub, when {
                title.isEmpty() -> "Chạm để mở tủ sách"
                playing -> "Đang nghe · $sub"
                sub.isNotEmpty() -> "Nghe tiếp · $sub"
                else -> "Nghe tiếp"
            })
            v.setImageViewResource(R.id.dh_w_play, if (playing) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play)
            v.setContentDescription(R.id.dh_w_play, if (playing) "Tạm dừng" else "Nghe tiếp")
            v.setOnClickPendingIntent(R.id.dh_w_root, openApp(ctx, null, 20))
            v.setOnClickPendingIntent(R.id.dh_w_play, when {
                live() -> toggleService(ctx)
                book.isNotEmpty() -> openApp(ctx, book, 22)
                else -> openApp(ctx, null, 20)
            })
            mgr.updateAppWidget(ids, v)
        }

        private fun openApp(ctx: Context, book: String?, code: Int): PendingIntent {
            val i = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName) ?: Intent()
            i.flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            if (book != null) { i.action = ACTION_PLAY; i.putExtra(EXTRA_BOOK, book) }
            return PendingIntent.getActivity(ctx, code, i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        }

        private fun toggleService(ctx: Context): PendingIntent {
            val i = Intent(ctx, PlaybackService::class.java).setAction(PlaybackService.ACTION_TOGGLE)
            val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            return if (Build.VERSION.SDK_INT >= 26) PendingIntent.getForegroundService(ctx, 21, i, flags)
            else PendingIntent.getService(ctx, 21, i, flags)
        }
    }
}
