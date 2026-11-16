package vn.dochoi.tts

import android.annotation.SuppressLint
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.media.AudioManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.support.v4.media.MediaMetadataCompat
import android.support.v4.media.session.MediaSessionCompat
import android.support.v4.media.session.PlaybackStateCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import androidx.media.AudioAttributesCompat
import androidx.media.AudioFocusRequestCompat
import androidx.media.AudioManagerCompat

/**
 * Dịch vụ chạy nền (foreground service) giúp app tiếp tục đọc khi tắt màn hình.
 * Nó cũng lo:
 *  - thông báo có nút ⏮ ⏯ ⏭ trên thanh thông báo và màn hình khoá
 *  - nút trên tai nghe (qua MediaSession)
 *  - tạm dừng khi có cuộc gọi / app khác phát nhạc (audio focus)
 *  - tạm dừng khi rút tai nghe
 */
class PlaybackService : Service() {

    companion object {
        private const val CHANNEL = "doc_ho_playback"
        private const val NOTIF_ID = 1107
        const val ACTION_TOGGLE = "vn.dochoi.tts.TOGGLE"
        const val ACTION_NEXT = "vn.dochoi.tts.NEXT"
        const val ACTION_PREV = "vn.dochoi.tts.PREV"
        const val ACTION_CLOSE = "vn.dochoi.tts.CLOSE"

        @Volatile var instance: PlaybackService? = null

        fun ensureRunning(ctx: Context) {
            instance?.let { it.refresh(); return }
            val i = Intent(ctx, PlaybackService::class.java)
            try { ContextCompat.startForegroundService(ctx, i) } catch (_: Exception) {}
        }
    }

    private lateinit var session: MediaSessionCompat
    private var wakeLock: PowerManager.WakeLock? = null
    private var focusRequest: AudioFocusRequestCompat? = null
    private var lastKey = ""

    private val noisyReceiver = object : BroadcastReceiver() {
        override fun onReceive(c: Context, i: Intent) {
            if (i.action == AudioManager.ACTION_AUDIO_BECOMING_NOISY) { Player.pause(); Ambient.stopAll() }
        }
    }

    override fun onCreate() {
        super.onCreate()
        instance = this
        Player.init(this)
        createChannel()
        session = MediaSessionCompat(this, "DocHo").apply {
            setCallback(object : MediaSessionCompat.Callback() {
                override fun onPlay() { Player.play() }
                override fun onPause() { Player.pause() }
                override fun onSkipToNext() { Player.nextSentence() }
                override fun onSkipToPrevious() { Player.prevSentence() }
                override fun onStop() { Player.pause() }
            })
            isActive = true
        }
        Player.onChange = { refresh() }
        ContextCompat.registerReceiver(
            this, noisyReceiver, IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY),
            ContextCompat.RECEIVER_NOT_EXPORTED
        )
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // Android bắt buộc gọi startForeground ngay khi dịch vụ được khởi động kiểu foreground
        startForegroundSafe()
        when (intent?.action) {
            ACTION_TOGGLE -> Player.toggle()
            ACTION_NEXT -> Player.nextSentence()
            ACTION_PREV -> Player.prevSentence()
            ACTION_CLOSE -> { Player.closeAll(); stopForegroundCompat(true); stopSelf() }
        }
        if (!Player.playing && intent?.action == null) { lastKey = ""; refresh() }
        return START_NOT_STICKY
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onTaskRemoved(rootIntent: Intent?) {
        // Vuốt app khỏi danh sách gần đây: nếu đang dừng thì tắt hẳn dịch vụ
        if (!Player.playing && !Ambient.background) { stopForegroundCompat(true); stopSelf() }
    }

    override fun onDestroy() {
        instance = null
        Player.onChange = null
        try { unregisterReceiver(noisyReceiver) } catch (_: Exception) {}
        abandonFocus(); releaseWake()
        session.release()
        super.onDestroy()
    }

    /* ---------------- Cập nhật thông báo + MediaSession ---------------- */

    fun refresh() {
        val playing = Player.playing
        session.setPlaybackState(
            PlaybackStateCompat.Builder()
                .setActions(
                    PlaybackStateCompat.ACTION_PLAY or PlaybackStateCompat.ACTION_PAUSE or
                        PlaybackStateCompat.ACTION_PLAY_PAUSE or PlaybackStateCompat.ACTION_SKIP_TO_NEXT or
                        PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS or PlaybackStateCompat.ACTION_STOP
                )
                .setState(
                    if (playing) PlaybackStateCompat.STATE_PLAYING else PlaybackStateCompat.STATE_PAUSED,
                    PlaybackStateCompat.PLAYBACK_POSITION_UNKNOWN, 1f
                )
                .build()
        )
        // Chỉ dựng lại thông báo khi đổi chương hoặc đổi trạng thái, không phải mỗi câu
        // Nhạc nền phát một mình (khi dừng đọc) cũng cần giữ dịch vụ chạy nền
        val active = playing || Ambient.background
        val key = "${Player.bookId}|${Player.ch}|$playing|$active"
        if (key == lastKey) return
        lastKey = key
        session.setMetadata(
            MediaMetadataCompat.Builder()
                .putString(MediaMetadataCompat.METADATA_KEY_TITLE, Player.currentChapterTitle)
                .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, Player.bookTitle)
                .putString(MediaMetadataCompat.METADATA_KEY_ALBUM, Player.bookTitle)
                .build()
        )
        if (active) {
            requestFocus(); acquireWake()
            startForegroundSafe()
        } else {
            releaseWake()
            notifySafe()
            stopForegroundCompat(false) // giữ thông báo để bấm phát tiếp, nhưng cho phép vuốt bỏ
        }
    }

    private fun buildNotification() = NotificationCompat.Builder(this, CHANNEL)
        .setSmallIcon(android.R.drawable.ic_media_play)
        .setContentTitle(Player.bookTitle.ifEmpty { "AudioBook" })
        .setContentText(if (Player.playing && Player.prep?.buffering == true) "Đang tạo giọng… · " + Player.currentChapterTitle else Player.currentChapterTitle)
        .setContentIntent(openAppIntent())
        .setDeleteIntent(serviceIntent(ACTION_CLOSE, 4))
        .setOngoing(Player.playing)
        .setOnlyAlertOnce(true)
        .setSilent(true)
        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        .addAction(android.R.drawable.ic_media_previous, "Câu trước", serviceIntent(ACTION_PREV, 1))
        .addAction(
            if (Player.playing) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play,
            if (Player.playing) "Tạm dừng" else "Phát",
            serviceIntent(ACTION_TOGGLE, 2)
        )
        .addAction(android.R.drawable.ic_media_next, "Câu sau", serviceIntent(ACTION_NEXT, 3))
        .setStyle(
            androidx.media.app.NotificationCompat.MediaStyle()
                .setMediaSession(session.sessionToken)
                .setShowActionsInCompactView(0, 1, 2)
        )
        .build()

    private fun startForegroundSafe() {
        try {
            val type = if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK else 0
            ServiceCompat.startForeground(this, NOTIF_ID, buildNotification(), type)
        } catch (_: Exception) {
            // Một số trường hợp Android không cho chạy foreground từ nền; vẫn đọc tiếp nhờ wake lock
        }
    }

    @SuppressLint("MissingPermission")
    private fun notifySafe() {
        try { NotificationManagerCompat.from(this).notify(NOTIF_ID, buildNotification()) } catch (_: SecurityException) {}
    }

    private fun stopForegroundCompat(remove: Boolean) {
        ServiceCompat.stopForeground(this, if (remove) ServiceCompat.STOP_FOREGROUND_REMOVE else ServiceCompat.STOP_FOREGROUND_DETACH)
    }

    private fun serviceIntent(action: String, code: Int): PendingIntent {
        val i = Intent(this, PlaybackService::class.java).setAction(action)
        val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        return if (Build.VERSION.SDK_INT >= 26) PendingIntent.getForegroundService(this, code, i, flags)
        else PendingIntent.getService(this, code, i, flags)
    }

    private fun openAppIntent(): PendingIntent? {
        val i = packageManager.getLaunchIntentForPackage(packageName) ?: return null
        i.flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        return PendingIntent.getActivity(this, 0, i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    private fun createChannel() {
        if (Build.VERSION.SDK_INT < 26) return
        val nm = getSystemService(NotificationManager::class.java)
        if (nm.getNotificationChannel(CHANNEL) == null) {
            nm.createNotificationChannel(
                NotificationChannel(CHANNEL, "Đang nghe sách", NotificationManager.IMPORTANCE_LOW).apply {
                    description = "Nút điều khiển khi đang nghe sách"
                    setShowBadge(false)
                }
            )
        }
    }

    /* ---------------- Audio focus + wake lock ---------------- */

    private fun requestFocus() {
        if (focusRequest != null) return
        val am = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val req = AudioFocusRequestCompat.Builder(AudioManagerCompat.AUDIOFOCUS_GAIN)
            .setAudioAttributes(
                AudioAttributesCompat.Builder()
                    .setUsage(AudioAttributesCompat.USAGE_MEDIA)
                    .setContentType(AudioAttributesCompat.CONTENT_TYPE_SPEECH)
                    .build()
            )
            .setOnAudioFocusChangeListener { change ->
                if (change == AudioManager.AUDIOFOCUS_LOSS || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
                    Player.pause(); Ambient.stopAll()
                    if (change == AudioManager.AUDIOFOCUS_LOSS) abandonFocus()
                }
            }
            .build()
        if (AudioManagerCompat.requestAudioFocus(am, req) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED) focusRequest = req
    }

    private fun abandonFocus() {
        val req = focusRequest ?: return
        val am = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        AudioManagerCompat.abandonAudioFocusRequest(am, req)
        focusRequest = null
    }

    @SuppressLint("WakelockTimeout")
    private fun acquireWake() {
        if (wakeLock?.isHeld == true) return
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "DocHo:reading").apply {
            setReferenceCounted(false); acquire()
        }
    }

    private fun releaseWake() {
        try { if (wakeLock?.isHeld == true) wakeLock?.release() } catch (_: Exception) {}
    }
}
