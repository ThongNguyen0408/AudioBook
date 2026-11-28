package vn.dochoi.tts

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Build
import android.os.SystemClock
import android.os.VibrationEffect
import android.os.Vibrator
import kotlin.math.sqrt

/**
 * Lắc máy để thêm giờ hẹn tắt (giống các app nghe sách quen thuộc).
 * Chỉ bật cảm biến khi thật sự cần: lúc hẹn giờ còn dưới vài phút, hoặc ngay sau khi hẹn giờ vừa dừng
 * (xem Player.updateShake). Ngoài lúc đó cảm biến tắt hẳn cho đỡ tốn pin.
 */
object ShakeExtend : SensorEventListener {
    private var sm: SensorManager? = null
    private var on = false
    private var firstAt = 0L
    private var count = 0
    private var lastShake = 0L

    fun update(ctx: Context, want: Boolean) {
        if (want == on) return
        val m = sm ?: (ctx.getSystemService(Context.SENSOR_SERVICE) as? SensorManager)?.also { sm = it } ?: return
        if (want) {
            val a = m.getDefaultSensor(Sensor.TYPE_ACCELEROMETER) ?: return
            on = m.registerListener(this, a, SensorManager.SENSOR_DELAY_UI)
        } else {
            m.unregisterListener(this); on = false
        }
    }

    override fun onSensorChanged(e: SensorEvent) {
        val x = e.values[0]; val y = e.values[1]; val z = e.values[2]
        val g = sqrt(x * x + y * y + z * z) / SensorManager.GRAVITY_EARTH
        if (g < 2.2f) return
        val now = SystemClock.elapsedRealtime()
        if (now - lastShake < 2000) return
        if (now - firstAt > 900) { firstAt = now; count = 0 }
        if (++count >= 3) { count = 0; lastShake = now; Player.onShake() }
    }

    override fun onAccuracyChanged(s: Sensor?, accuracy: Int) {}

    /** Rung nhẹ hai lần để báo đã thêm giờ (không cần nhìn màn hình). */
    @Suppress("DEPRECATION")
    fun buzz(ctx: Context) {
        try {
            val v = ctx.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator ?: return
            if (Build.VERSION.SDK_INT >= 26) v.vibrate(VibrationEffect.createWaveform(longArrayOf(0, 60, 90, 60), -1))
            else v.vibrate(longArrayOf(0, 60, 90, 60), -1)
        } catch (_: Exception) {}
    }
}
