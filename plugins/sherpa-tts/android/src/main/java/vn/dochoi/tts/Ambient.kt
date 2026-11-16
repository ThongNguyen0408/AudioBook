package vn.dochoi.tts

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.Handler
import android.os.Looper
import android.os.Process
import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.PI
import kotlin.math.exp
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

/**
 * Nhạc nền (tiếng mưa, sóng biển, gió, lửa tí tách, đêm rừng, tiếng ồn trắng/hồng/nâu).
 *
 * Toàn bộ âm thanh được TẠO RA bằng công thức ngay trên máy (lọc tiếng ồn, điều biến chậm,
 * tiếng nổ lách tách ngẫu nhiên), nên không cần tải tệp nào và không vướng bản quyền.
 * Chạy trên một AudioTrack riêng, một luồng riêng, 22 050 Hz mono: tốn rất ít CPU.
 *
 * Nhạc nền phát cùng lúc với giọng đọc và theo vòng đời của Player/PlaybackService,
 * nên vẫn chạy khi tắt màn hình.
 */
object Ambient {
    const val RATE = 22050
    private const val BLOCK = 1024
    val TYPES = listOf("off", "rain", "ocean", "wind", "fire", "night", "white", "pink", "brown")

    /** Nhạc người dùng tự thêm có type dạng "user:<mã>" (tệp nằm trong filesDir/ambient, xem AmbientFiles). */
    fun isUser(t: String) = t.startsWith("user:")
    /** Ngoài các loại trên: nhạc do app tạo sẵn thành đoạn lặp (AmbientGen), có tệp thì phát được. */
    fun isValid(t: String) = t in TYPES || isUser(t) || (try { AmbientGen.find(Player.app, t) != null } catch (_: Exception) { false })

    @Volatile var type = "off"; private set
    @Volatile var volume = 0.35f; private set
    /** true: vẫn phát nhạc nền khi giọng đọc tạm dừng. */
    @Volatile var alone = false; private set

    @Volatile private var narrating = false
    /** Đã được phát trong phiên này (để chế độ "phát một mình" không tự bật khi vừa mở app). */
    @Volatile private var armed = false
    private val main = Handler(Looper.getMainLooper())
    private var lastBackground = false
    @Volatile private var previewUntil = 0L
    @Volatile private var thread: Thread? = null
    @Volatile private var running = false

    /** Nhạc nền cần phát lâu dài (cùng giọng đọc, hoặc một mình). PlaybackService dùng để giữ dịch vụ chạy nền. */
    val background: Boolean get() = type != "off" && (narrating || (alone && armed))

    /** Nhạc nền đang (hoặc sắp) phát, kể cả phát thử vài giây khi chỉnh. */
    private val active: Boolean get() = background || (type != "off" && System.currentTimeMillis() < previewUntil)

    /** Gọi khi người dùng chỉnh nhạc nền. preview = phát thử vài giây dù đang dừng đọc. */
    fun configure(newType: String?, newVolume: Float?, newAlone: Boolean?, preview: Boolean) {
        newType?.let { if (isValid(it)) type = it }
        newVolume?.let { volume = it.coerceIn(0f, 1f) }
        newAlone?.let { alone = it }
        if (type == "off") armed = false
        if (preview && type != "off") {
            previewUntil = System.currentTimeMillis() + 8000; armed = true
            // Nhạc tự thêm không chạy qua vòng tạo âm nên tự hẹn giờ dừng phát thử
            main.postDelayed({ if (previewUntil != 0L && System.currentTimeMillis() >= previewUntil) { previewUntil = 0; update() } }, 8200)
        }
        update()
    }

    /** Player báo giọng đọc bắt đầu / dừng. */
    fun onNarration(playing: Boolean) {
        narrating = playing
        if (playing) armed = true
        update()
    }

    /** Dừng hẳn (đóng thông báo, mất audio focus, rút tai nghe). */
    fun stopAll() {
        narrating = false; previewUntil = 0; armed = false
        update(forceStop = true)
    }

    @Synchronized
    private fun update(forceStop: Boolean = false) {
        val on = !forceStop && active
        val user = isUser(type)
        main.post { syncUser(on && user) }
        val want = on && !user
        if (want) {
            running = true // nếu luồng cũ đang tắt dần, nó sẽ tăng âm lượng trở lại
            if (thread == null) thread = Thread({ loop() }, "DocHo-ambient").apply { isDaemon = true; start() }
        } else {
            running = false // luồng tự giảm dần âm lượng rồi thoát
        }
        // Báo PlaybackService cập nhật (giữ / thả chế độ chạy nền)
        val bg = !forceStop && background
        if (bg != lastBackground) { lastBackground = bg; main.post { Player.onChange?.invoke() } }
    }

    /* ---------------- Vòng tạo âm thanh ---------------- */

    private fun loop() {
        try { Process.setThreadPriority(Process.THREAD_PRIORITY_AUDIO) } catch (_: Exception) {}
        val minBuf = AudioTrack.getMinBufferSize(RATE, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_FLOAT)
        val track = try {
            AudioTrack.Builder()
                .setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build()
                )
                .setAudioFormat(
                    AudioFormat.Builder()
                        .setEncoding(AudioFormat.ENCODING_PCM_FLOAT)
                        .setSampleRate(RATE)
                        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                        .build()
                )
                .setBufferSizeInBytes((max(minBuf, BLOCK * 4 * 4) + 3) / 4 * 4) // bội số của 4 byte (float mono)
                .setTransferMode(AudioTrack.MODE_STREAM)
                .build()
        } catch (_: Exception) { running = false; return }

        val buf = FloatArray(BLOCK)
        var cur: Gen? = null
        var curType = ""
        var old: Gen? = null
        var xfade = 1f              // 0 → 1: chuyển dần từ âm cũ sang âm mới
        var gain = 0f               // âm lượng thực, đuổi theo âm lượng mong muốn cho êm
        val xStep = 1f / (RATE * 0.8f)
        val gStep = 1f / (RATE * 1.2f)
        try {
            track.play()
            while (true) {
                if (previewUntil != 0L && System.currentTimeMillis() >= previewUntil) {
                    previewUntil = 0; update()
                }
                val t = type
                if (t != curType) {
                    old = cur; cur = if (t == "off" || isUser(t)) null else makeGen(t); curType = t; xfade = 0f
                }
                val target = if (running && cur != null) volume else 0f
                for (i in 0 until BLOCK) {
                    gain += when {
                        gain < target -> min(gStep, target - gain)
                        gain > target -> -min(gStep * 2, gain - target)
                        else -> 0f
                    }
                    var s = cur?.next() ?: 0f
                    if (xfade < 1f) {
                        xfade = min(1f, xfade + xStep)
                        s = s * xfade + (old?.next() ?: 0f) * (1f - xfade)
                        if (xfade >= 1f) old = null
                    }
                    // Giới hạn mềm, tránh rè khi cộng dồn
                    val v = s * gain
                    buf[i] = if (v > 1f) 1f else if (v < -1f) -1f else v
                }
                track.write(buf, 0, BLOCK, AudioTrack.WRITE_BLOCKING)
                if (!running && gain <= 0.0005f) break
            }
        } catch (_: Exception) {
        } finally {
            try { track.pause(); track.flush(); track.release() } catch (_: Exception) {}
            synchronized(this) {
                thread = null
                // Trong lúc đang tắt dần, người dùng lại bật: chạy lại
                if (running) { running = false; update() }
            }
        }
    }

    /* ---------------- Nhạc người dùng tự thêm (phát lặp lại bằng MediaPlayer) ---------------- */

    private var userMp: android.media.MediaPlayer? = null
    private var userPath = ""
    private var userGain = 0f
    private var userReady = false
    private var userTarget = 0f
    private val userRamp = object : Runnable {
        override fun run() {
            val p = userMp ?: return
            val step = 0.06f
            userGain = if (userGain < userTarget) min(userTarget, userGain + step) else max(userTarget, userGain - step)
            try { p.setVolume(userGain, userGain) } catch (_: Exception) {}
            if (userGain <= 0f && userTarget <= 0f) {
                // Vẫn đang chọn bản này: chỉ tạm dừng để lần sau phát tiếp từ chỗ cũ, không phát lại từ đầu
                if (isUser(type)) { try { if (userReady && p.isPlaying) p.pause() } catch (_: Exception) {} } else releaseUser()
                return
            }
            if (userGain != userTarget) main.postDelayed(this, 40)
        }
    }

    private fun releaseUser() {
        main.removeCallbacks(userRamp)
        userMp?.let { try { it.release() } catch (_: Exception) {} }
        userMp = null; userPath = ""; userGain = 0f; userReady = false
    }

    /** Chạy trên luồng chính: bật / tắt / đổi bản nhạc tự thêm, âm lượng lên xuống từ từ. */
    private fun syncUser(want: Boolean) {
        val f = if (want) (try { AmbientFiles.fileOf(Player.app, type.removePrefix("user:")) } catch (_: Exception) { null }) else null
        if (f == null) {
            if (userMp != null) { userTarget = 0f; main.removeCallbacks(userRamp); main.post(userRamp) }
            return
        }
        if (userMp == null || userPath != f.path) {
            releaseUser()
            try {
                val p = android.media.MediaPlayer()
                p.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
                p.setDataSource(f.path)
                p.isLooping = true
                p.setVolume(0f, 0f)
                p.setOnErrorListener { _, _, _ -> main.post { releaseUser() }; true }
                p.setOnPreparedListener {
                    userReady = true
                    try { if (userTarget > 0f) it.start() } catch (_: Exception) {}
                }
                p.prepareAsync()
                userMp = p; userPath = f.path
            } catch (_: Exception) { releaseUser(); return }
        }
        userTarget = volume
        try { if (userReady && userMp?.isPlaying == false) userMp?.start() } catch (_: Exception) {}
        main.removeCallbacks(userRamp); main.post(userRamp)
    }

    /** Một bản nhạc tự thêm vừa bị xoá: nếu đang phát thì thả tệp. */
    fun onUserDeleted(id: String) { main.post { if (userPath.isNotEmpty() && type == "user:$id") { type = "off"; releaseUser(); update() } else if (!isUser(type)) releaseUser() } }

    private fun makeGen(t: String): Gen? = when (t) {
        "rain" -> Rain()
        "ocean" -> Ocean()
        "wind" -> Wind()
        "fire" -> Fire()
        "night" -> Night()
        "white" -> White()
        "pink" -> Pink()
        "brown" -> Brown()
        else -> (try { AmbientGen.find(Player.app, t) } catch (_: Exception) { null })?.let { AmbientGen.load(it) }?.let { PcmLoop(it) }
    }

    /** Phát lặp một đoạn nhạc đã tạo sẵn (AmbientGen). */
    private class PcmLoop(private val pcm: ShortArray) : Gen {
        private var p = 0
        override fun next(): Float { val v = pcm[p] / 32768f; if (++p >= pcm.size) p = 0; return v }
    }

    /* ---------------- Khối dựng âm thanh ---------------- */

    private val seeds = AtomicInteger((System.nanoTime() and 0x7fffffffL).toInt())

    /** Số ngẫu nhiên nhanh (xorshift), trả về -1..1. Mỗi bộ một hạt giống khác nhau. */
    private class Rng(seed: Int = (seeds.addAndGet(0x9E3779B1.toInt()) or 1)) {
        private var x = seed
        fun next(): Float {
            x = x xor (x shl 13); x = x xor (x ushr 17); x = x xor (x shl 5)
            return x * 4.656613e-10f
        }
        /** 0..1 */
        fun unit() = next() * 0.5f + 0.5f
    }

    /** Bộ lọc thông thấp một cực. */
    private class LowPass(hz: Float) {
        private var a = 0f; private var y = 0f
        init { set(hz) }
        fun set(hz: Float) { a = 1f - exp(-2f * PI.toFloat() * hz / RATE) }
        fun f(x: Float): Float { y += a * (x - y); return y }
    }

    /** Bộ lọc thông dải (state variable filter), cộng hưởng nhẹ: cho tiếng gió hú. */
    private class BandPass(hz: Float, private val q: Float) {
        private var f = 0f; private var low = 0f; private var band = 0f
        init { set(hz) }
        fun set(hz: Float) { f = 2f * sin(PI.toFloat() * min(hz, RATE / 6f) / RATE) }
        fun f(x: Float): Float {
            low += f * band
            val high = x - low - band / q
            band += f * high
            return band
        }
    }

    /** Biến thiên chậm, ngẫu nhiên, mượt (dùng cho cường độ mưa, cơn gió…). Trả về 0..1. */
    private class Drift(private val rng: Rng, private val seconds: Float) {
        private var v = rng.unit(); private var target = rng.unit(); private var t = 0
        private val period = (RATE * seconds).toInt()
        fun next(): Float {
            if (++t >= period) { t = 0; target = rng.unit() }
            v += (target - v) / (period * 0.5f)
            return v
        }
    }

    private interface Gen { fun next(): Float }

    private class White : Gen {
        val r = Rng()
        override fun next() = r.next() * 0.35f
    }

    /** Tiếng ồn hồng (Paul Kellet, bản rút gọn): êm hơn tiếng ồn trắng. */
    private class Pink : Gen {
        val r = Rng(); var b0 = 0f; var b1 = 0f; var b2 = 0f
        override fun next(): Float {
            val w = r.next()
            b0 = 0.99765f * b0 + w * 0.0990460f
            b1 = 0.96300f * b1 + w * 0.2965164f
            b2 = 0.57000f * b2 + w * 1.0526913f
            return (b0 + b1 + b2 + w * 0.1848f) * 0.12f
        }
    }

    /** Tiếng ồn nâu: trầm, giống tiếng ù xa. */
    private class Brown : Gen {
        val r = Rng(); var y = 0f
        override fun next(): Float {
            y = (y + 0.02f * r.next()) / 1.02f
            return y * 2.6f
        }
    }

    /** Mưa: tiếng rào rào (ồn hồng lọc), cường độ thay đổi chậm, cộng các giọt rơi lách tách. */
    private class Rain : Gen {
        val r = Rng(); val pink = Pink(); val hp = LowPass(500f); val lp = LowPass(5200f)
        val rumble = Brown(); val intensity = Drift(r, 6f)
        var drop = 0f; var dropEnv = 0f; var dropDecay = 0.99f
        val dropBp = BandPass(2500f, 2.5f)
        override fun next(): Float {
            val k = 0.65f + 0.35f * intensity.next()
            val p = pink.next()
            val hiss = lp.f(p - hp.f(p)) * 2.2f * k
            // Giọt mưa: trung bình ~40 giọt/giây
            if (r.unit() < 40f / RATE * k) {
                dropEnv = 0.25f + 0.75f * r.unit()
                dropDecay = 0.985f + 0.012f * r.unit()
                dropBp.set(1200f + 4000f * r.unit())
            }
            dropEnv *= dropDecay
            drop = dropBp.f(r.next() * dropEnv) * 0.9f
            return hiss + drop * 0.6f + rumble.next() * 0.25f
        }
    }

    /** Sóng biển: ồn nâu/hồng qua bộ lọc mở ra – khép lại theo nhịp sóng 7–12 giây. */
    private class Ocean : Gen {
        val r = Rng(); val pink = Pink(); val brown = Brown(); val lp = LowPass(400f)
        var phase = 0f; var period = 9f; var t = 0
        override fun next(): Float {
            phase += 1f / (RATE * period)
            if (phase >= 1f) { phase -= 1f; period = 7f + 5f * r.unit() }
            // Sóng dâng chậm, vỡ nhanh hơn
            val sw = if (phase < 0.6f) phase / 0.6f else 1f - (phase - 0.6f) / 0.4f
            val env = 0.12f + 0.88f * sw * sw
            if (++t >= 64) { t = 0; lp.set(250f + 2200f * env) }
            val n = pink.next() * 0.8f + brown.next() * 0.6f
            return lp.f(n) * (0.4f + 1.4f * env)
        }
    }

    /** Gió: ồn hồng qua bộ lọc thông dải, tần số và độ mạnh trôi theo từng cơn. */
    private class Wind : Gen {
        val r = Rng(); val pink = Pink(); val gust = Drift(r, 4f); val tone = Drift(r, 7f)
        val bp = BandPass(500f, 3f); val body = LowPass(300f); var t = 0
        override fun next(): Float {
            val g = gust.next(); val f = tone.next()
            if (++t >= 32) { t = 0; bp.set(220f + 700f * f + 300f * g) }
            val n = pink.next()
            return bp.f(n) * (0.6f + 1.6f * g) + body.f(n) * 0.5f * (0.3f + g)
        }
    }

    /** Lửa: tiếng ù trầm của ngọn lửa + tiếng nổ tí tách ngẫu nhiên, thỉnh thoảng nổ lớn. */
    private class Fire : Gen {
        val r = Rng(); val brown = Brown(); val roar = LowPass(180f); val flick = Drift(r, 0.7f)
        var env = 0f; var decay = 0.9f; var tone = 0f
        val hp = LowPass(1500f); var burst = 0
        override fun next(): Float {
            val base = roar.f(brown.next() * 2f) * (0.5f + 0.5f * flick.next())
            // Tí tách: ~6 lần/giây, đôi khi thành chuỗi liên tiếp
            if (burst > 0 && r.unit() < 0.0015f) { burst--; spark(false) }
            else if (r.unit() < 6f / RATE) { burst = (r.unit() * 4).toInt(); spark(r.unit() < 0.08f) }
            env *= decay
            val n = r.next()
            val click = (n - hp.f(n)) * env + tone * env
            return base * 1.1f + click
        }
        private fun spark(big: Boolean) {
            env = if (big) 0.9f + 0.1f * r.unit() else 0.15f + 0.45f * r.unit()
            decay = if (big) 0.9965f else 0.97f + 0.025f * r.unit()
            tone = if (big) r.next() * 0.3f else 0f
        }
    }

    /** Đêm rừng: gió nhẹ + tiếng dế kêu từng hồi (hai con dế, nhịp khác nhau). */
    private class Night : Gen {
        val wind = Wind(); val c1 = Cricket(4300f, 0.85f, 0.18f); val c2 = Cricket(4700f, 1.3f, 0.10f)
        override fun next() = wind.next() * 0.35f + c1.next() + c2.next()
    }

    private class Cricket(private val hz: Float, private val gap: Float, private val amp: Float) : Gen {
        val r = Rng(); var ph = 0f; var t = 0; var next = (RATE * gap).toInt()
        var pulses = 0; var pt = 0; var level = 1f; val lvl = Drift(r, 10f)
        val pulseLen = (RATE * 0.018f).toInt(); val pulseGap = (RATE * 0.03f).toInt()
        override fun next(): Float {
            if (pulses == 0) {
                if (++t >= next) {
                    t = 0; pulses = 3 + (r.unit() * 2).toInt(); pt = 0
                    next = (RATE * gap * (0.8f + 0.4f * r.unit())).toInt()
                    level = 0.3f + 0.7f * lvl.next()
                }
                return 0f
            }
            pt++
            if (pt >= pulseLen + pulseGap) { pt = 0; pulses-- }
            if (pt >= pulseLen) return 0f
            ph += hz / RATE; if (ph >= 1f) ph -= 1f
            val e = sin(PI.toFloat() * pt / pulseLen)
            return sin(2f * PI.toFloat() * ph) * e * e * amp * level
        }
    }
}
