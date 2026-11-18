package vn.dochoi.tts

import android.content.Context
import android.os.BatteryManager
import android.os.SystemClock

/**
 * Chế độ "Tiết kiệm pin khi nghe" (công tắc trong Cài đặt → Nghe).
 *
 * Khi bật và máy KHÔNG cắm sạc:
 *  - Giọng AI tạo âm thanh theo đợt: tạo một mạch khoảng BURST_HIGH_SEC giây phía trước rồi cho CPU nghỉ,
 *    tới khi phần đã tạo còn dưới BURST_LOW_SEC giây mới tạo đợt tiếp (xem PcmEngine.nextJob).
 *    CPU được ngủ sâu giữa các đợt thay vì cứ vài giây lại thức dậy tạo một câu.
 *  - Không tạo trước lúc đang tạm dừng (kể cả máy chậm), không tự xuất trước các chương sắp nghe.
 * Đang cắm sạc thì mọi thứ chạy như bình thường.
 */
object PowerSaver {
    /** Phần đã tạo còn ít hơn chừng này giây thì bắt đầu một đợt mới. */
    const val BURST_LOW_SEC = 60f
    /** Mỗi đợt tạo tới khi có sẵn chừng này giây phía trước. */
    const val BURST_HIGH_SEC = 300f

    @Volatile var on = false; private set

    @Volatile private var chargingCache = false
    @Volatile private var checkedAt = 0L

    private val prefs by lazy { Player.app.getSharedPreferences("doc_ho", Context.MODE_PRIVATE) }

    /** Mặc định BẬT (ưu tiên pin); ai đã tự tắt thì giữ nguyên lựa chọn. */
    fun load() { on = prefs.getBoolean("powerSaver", true) }

    fun set(v: Boolean) {
        on = v
        prefs.edit().putBoolean("powerSaver", v).apply()
    }

    /** Máy đang cắm sạc (hỏi hệ thống tối đa mỗi 20 giây một lần). */
    fun charging(): Boolean {
        val now = SystemClock.elapsedRealtime()
        if (checkedAt == 0L || now - checkedAt > 20_000) {
            checkedAt = now
            chargingCache = try {
                (Player.app.getSystemService(Context.BATTERY_SERVICE) as BatteryManager).isCharging
            } catch (_: Exception) { false }
        }
        return chargingCache
    }

    /** Đang tiết kiệm pin thật sự: công tắc bật và không cắm sạc. */
    fun active(): Boolean = on && !charging()
}
