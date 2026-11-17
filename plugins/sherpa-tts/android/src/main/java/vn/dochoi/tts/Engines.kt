package vn.dochoi.tts

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import com.k2fsa.sherpa.onnx.GeneratedAudio
import com.k2fsa.sherpa.onnx.GenerationConfig
import com.k2fsa.sherpa.onnx.OfflineTts
import com.k2fsa.sherpa.onnx.OfflineTtsConfig
import com.k2fsa.sherpa.onnx.OfflineTtsModelConfig
import com.k2fsa.sherpa.onnx.OfflineTtsVitsModelConfig
import java.io.File
import java.util.Locale
import java.util.concurrent.Callable
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.max
import kotlin.math.min

/**
 * Một "bộ đọc": nhận một câu, đọc to, rồi gọi onDone.
 * Player chỉ làm việc với interface này nên đổi giữa giọng AI và giọng hệ thống rất dễ.
 *
 * gen là "số thế hệ": mỗi lần người dùng bấm dừng/nhảy câu, Player tăng gen,
 * câu nào thuộc thế hệ cũ sẽ bị bỏ qua.
 */
interface Engine {
    fun speak(text: String, rate: Float, gen: Int, onDone: () -> Unit, onError: (String) -> Unit)
    fun prefetch(text: String, rate: Float) {}
    /** Kế hoạch tạo trước: các câu sẽ đọc, theo thứ tự (câu đầu là câu đang/sắp đọc). */
    fun plan(texts: List<String>, rate: Float) {}
    /** Thời gian tạo / thời lượng âm thanh đo được (0 = không biết hoặc không cần tạo). */
    val rtf: Float get() = 0f
    fun setPrepListener(l: ((Prep) -> Unit)?) {}
    /** Âm lượng giọng đọc 0..1, độc lập với nhạc nền. */
    fun setVolume(v: Float) {}
    fun stop()
    fun release()
}

/* ------------------------------------------------------------------ */
/* Giọng hệ thống Android (Google TTS, Samsung TTS…), không cần tải gì */
/* ------------------------------------------------------------------ */
class SystemEngine(ctx: Context) : Engine {
    private val main = Handler(Looper.getMainLooper())
    private val counter = AtomicInteger()
    private val callbacks = ConcurrentHashMap<String, Pair<() -> Unit, (String) -> Unit>>()
    private val pending = ArrayList<() -> Unit>()
    private var initDone = false
    private var ready = false
    @Volatile private var volume = 1f
    private lateinit var tts: TextToSpeech

    init {
        tts = TextToSpeech(ctx.applicationContext) { status ->
            main.post {
                initDone = true
                ready = status == TextToSpeech.SUCCESS
                if (ready) {
                    tts.setLanguage(Locale("vi", "VN"))
                    tts.setAudioAttributes(
                        AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                            .build()
                    )
                    tts.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                        override fun onStart(id: String) {}
                        override fun onDone(id: String) { callbacks.remove(id)?.first?.invoke() }
                        @Deprecated("Deprecated in Java")
                        override fun onError(id: String) { callbacks.remove(id)?.second?.invoke("Giọng hệ thống báo lỗi") }
                        override fun onError(id: String, errorCode: Int) { callbacks.remove(id)?.second?.invoke("Giọng hệ thống báo lỗi ($errorCode)") }
                        override fun onStop(id: String, interrupted: Boolean) { callbacks.remove(id) }
                    })
                }
                val run = ArrayList(pending); pending.clear(); run.forEach { it() }
            }
        }
    }

    override fun speak(text: String, rate: Float, gen: Int, onDone: () -> Unit, onError: (String) -> Unit) {
        val job = {
            if (!ready) onError("Không khởi động được giọng đọc của Android. Hãy cài Google Text-to-Speech.")
            else {
                tts.setSpeechRate(rate)
                val id = "u" + counter.incrementAndGet()
                callbacks[id] = onDone to onError
                val params = Bundle().apply { putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, volume) }
                if (tts.speak(text, TextToSpeech.QUEUE_FLUSH, params, id) != TextToSpeech.SUCCESS) {
                    callbacks.remove(id); onError("Giọng hệ thống không đọc được câu này")
                }
            }
        }
        main.post { if (initDone) job() else pending.add(job) }
    }

    override fun setVolume(v: Float) { volume = v.coerceIn(0f, 1f) }

    override fun stop() {
        callbacks.clear()
        main.post { pending.clear(); if (initDone) tts.stop() }
    }

    override fun release() {
        stop()
        main.post { try { tts.shutdown() } catch (_: Exception) {} }
    }
}

/* ------------------------------------------------------------------ */
/* Phần chung của các giọng AI chạy trên máy: tạo âm thanh rồi tự phát  */
/* ------------------------------------------------------------------ */
/** Tình trạng tạo giọng gửi lên giao diện. */
data class Prep(
    /** Đang phải chờ tạo giọng (không có tiếng). */
    val buffering: Boolean,
    /** Khi đang chờ: đã tạo trước được bao nhiêu phần trăm lượng cần (0 = đang tạo câu đầu). */
    val waitPct: Int,
    /** Số câu (tính từ câu đang đọc) đã tạo sẵn, trên tổng số câu định tạo trước. */
    val ready: Int,
    val total: Int,
    /** Luồng tạo giọng đang chạy. */
    val working: Boolean
)

/**
 * Phần chung của các giọng AI chạy trên máy.
 *
 * Một luồng tạo âm thanh chạy trước luồng phát theo "kế hoạch" Player đưa xuống (các câu sắp đọc).
 * Âm thanh đã tạo được lưu trên đĩa (thư mục cache), nên máy chậm có thể tạo trước cả chương
 * lúc đang tạm dừng, nghe lại không phải tạo lại.
 *
 * Khi tới lượt một câu mà chưa tạo xong, bộ phát chờ và báo "đang tạo giọng". Nếu máy tạo chậm hơn
 * tốc độ đọc (rtf > 1), nó chờ tới khi đủ âm thanh dự trữ để đọc liền mạch tới cuối kế hoạch
 * (tối đa MAX_BUFFER_SEC giây dự trữ), thay vì cứ đọc một câu lại ngắt một lúc.
 */
abstract class PcmEngine(rtfHint: Float = 0f) : Engine {
    protected val synthExec = Executors.newSingleThreadExecutor()
    private val playExec = Executors.newSingleThreadExecutor()

    /** Tạo âm thanh cho một câu (chạy trên synthExec). Câu không có gì để đọc trả về mảng rỗng. */
    protected abstract fun synthesize(text: String, rate: Float): GeneratedAudio
    /** Giải phóng mô hình (chạy trên synthExec). */
    protected abstract fun releaseModel()
    /** Tên thư mục lưu âm thanh đã tạo trên đĩa; null = chỉ giữ trong bộ nhớ. */
    protected open val diskName: String? = null
    /** Thông số khác làm âm thanh khác đi (ví dụ mức diễn cảm). */
    protected open fun tag(): String = ""
    /** false: mô hình không tự đọc nhanh/chậm, đổi tốc độ khi phát (giữ nguyên cao độ). */
    protected open val modelSpeed: Boolean = true

    private class Job(val text: String, val rate: Float, val key: String)

    private val lock = java.lang.Object()
    private var plan: List<Job> = emptyList()
    private var urgent: Job? = null
    private val mem = LinkedHashMap<String, GeneratedAudio>(16, 0.75f, true)
    private val failed = HashMap<String, Throwable>()
    private val secs = HashMap<String, Float>()
    private var working = false
    private var loopStarted = false
    @Volatile private var closed = false
    @Volatile private var rtfEma = rtfHint
    @Volatile private var secPerChar = 0.075f
    @Volatile private var buffering = false
    @Volatile private var waitPct = 0
    /** Tiết kiệm pin: đang trong một đợt tạo (xem PowerSaver). */
    private var bursting = false
    private var stores = 0
    private var prepListener: ((Prep) -> Unit)? = null
    private val dir: File? by lazy {
        diskName?.let { n -> File(File(Player.app.cacheDir, CACHE_ROOT), n).also { it.mkdirs() } }
    }

    @Volatile private var activeGen = -1
    @Volatile private var volume = 1f
    private var track: AudioTrack? = null
    private var trackRate = 0
    private var trackSpeed = 1f

    override val rtf: Float get() = rtfEma
    override fun setPrepListener(l: ((Prep) -> Unit)?) { prepListener = l }

    private fun job(text: String, rate: Float): Job {
        val r = if (modelSpeed) rate else 1f
        return Job(text, r, sha1("${tag()}|$r|$text"))
    }

    /**
     * Tạo âm thanh một câu cho việc xuất tệp (Exporter gọi từ luồng riêng, chờ tới khi xong).
     * Câu đã tạo trước lúc nghe (nằm trong thư mục cache) thì dùng lại luôn, không phải tạo lại.
     */
    fun render(text: String, rate: Float): GeneratedAudio {
        val j = job(text, rate)
        file(j.key)?.let { f -> try { readPcm(f) } catch (_: Exception) { null } }?.let { return it }
        return synthExec.submit(Callable {
            // Ưu tiên thấp: không làm giật máy khi đang dùng app
            android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_BACKGROUND)
            synthesize(j.text, j.rate)
        }).get()
    }

    /* ---------------- Luồng tạo giọng ---------------- */

    private fun file(k: String) = dir?.let { File(it, "$k.pcm") }
    /** Gọi khi đang giữ lock. */
    private fun have(k: String) = mem.containsKey(k) || file(k)?.exists() == true

    private fun ensureLoop() {
        if (loopStarted) return
        loopStarted = true
        synthExec.execute { loop() }
    }

    private fun nextJob(): Job? {
        urgent?.let { if (!have(it.key) && it.key !in failed) return it }
        val next = plan.firstOrNull { !have(it.key) && it.key !in failed } ?: run { bursting = false; return null }
        if (!batching()) { bursting = false; return next }
        // Tạo theo đợt: đủ dự trữ thì nghỉ, còn ít thì tạo một mạch tới BURST_HIGH_SEC
        val ahead = readyAhead()
        if (bursting && ahead >= PowerSaver.BURST_HIGH_SEC) bursting = false
        else if (!bursting && ahead < PowerSaver.BURST_LOW_SEC) bursting = true
        return if (bursting) next else null
    }

    /**
     * Tạo theo đợt chỉ khi bật tiết kiệm pin, không cắm sạc, có lưu trên đĩa (giữ được nhiều phút âm thanh)
     * và máy tạo nhanh hơn tốc độ đọc (máy chậm vẫn phải tạo liên tục mới kịp). Gọi khi đang giữ lock.
     */
    private fun batching(): Boolean {
        val r = rtfEma
        return dir != null && r > 0f && r <= BATCH_MAX_RTF && PowerSaver.active()
    }

    /** Số giây âm thanh liền nhau đã tạo xong tính từ đầu kế hoạch (câu đang/sắp đọc). Gọi khi đang giữ lock. */
    private fun readyAhead(): Float {
        var s = 0f
        for (j in plan) { if (!have(j.key) && j.key !in failed) break; s += durOf(j.key); if (s >= PowerSaver.BURST_HIGH_SEC) break }
        return s
    }

    private fun loop() {
        while (!closed) {
            val j = synchronized(lock) {
                var n = nextJob()
                // Đợi kế hoạch mới: Player gửi lại mỗi khi sang câu, nên đợt tạo kế tiếp bắt đầu đúng lúc
                while (n == null && !closed) { lock.wait(); n = nextJob() }
                if (closed || n == null) return
                working = true
                n!!
            }
            notifyPrep()
            val t0 = System.nanoTime()
            try {
                val a = synthesize(j.text, j.rate)
                val dt = (System.nanoTime() - t0) / 1e9f
                val dur = if (a.sampleRate > 0) a.samples.size / a.sampleRate.toFloat() else 0f
                if (dur > 0.5f) {
                    val r = dt / dur
                    rtfEma = if (rtfEma <= 0f) r else rtfEma * 0.7f + r * 0.3f
                    secPerChar = secPerChar * 0.8f + dur / j.text.length.coerceAtLeast(1) * 0.2f
                }
                store(j.key, a, dur)
            } catch (e: Throwable) {
                val cause = if (e is java.util.concurrent.ExecutionException) e.cause ?: e else e
                synchronized(lock) { failed[j.key] = cause }
            }
            synchronized(lock) { working = false; lock.notifyAll() }
            notifyPrep()
        }
    }

    private fun store(k: String, a: GeneratedAudio, dur: Float) {
        val f = file(k)
        if (f != null) try { writePcm(f, a) } catch (_: Exception) {}
        synchronized(lock) {
            mem[k] = a; secs[k] = dur
            while (mem.size > MEM_CAP) mem.remove(mem.keys.first())
        }
        if (f != null && ++stores % 25 == 0) try { trimDisk() } catch (_: Exception) {}
    }

    /** Độ dài (giây) của câu đã tạo; gọi khi đang giữ lock. */
    private fun durOf(k: String): Float = secs.getOrPut(k) {
        val f = file(k)
        if (f == null || !f.exists()) 0f else try {
            java.io.RandomAccessFile(f, "r").use { r -> val sr = r.readInt(); if (sr > 0) (f.length() - 4) / 2f / sr else 0f }
        } catch (_: Exception) { 0f }
    }

    /** Tình trạng tạo trước: số câu liền nhau đã sẵn tính từ đầu kế hoạch. */
    private fun notifyPrep() {
        val l = prepListener ?: return
        val p = synchronized(lock) {
            var n = 0
            while (n < plan.size && have(plan[n].key)) n++
            Prep(buffering, waitPct, n, plan.size, working)
        }
        l(p)
    }

    /** Đã đủ âm thanh dự trữ để bắt đầu phát câu j chưa (0..100). Gọi khi đang giữ lock. */
    private fun gatePct(j: Job): Int {
        if (!have(j.key)) return 0
        val i = plan.indexOfFirst { it.key == j.key }
        val r = rtfEma
        if (i < 0 || r <= 1f) return 100
        // Không còn gì để tạo (đã tạo hết, hoặc các câu còn lại bị lỗi): phát luôn
        if (!working && nextJob() == null) return 100
        var ahead = 0f; var k = i
        while (k < plan.size && (have(plan[k].key) || plan[k].key in failed)) { ahead += durOf(plan[k].key); k++ }
        if (k >= plan.size) return 100
        var rest = ahead
        for (m in k until plan.size) rest += plan[m].text.length * secPerChar
        val need = min(rest * (1f - 1f / r), MAX_BUFFER_SEC).coerceAtLeast(1f)
        return (ahead / need * 100f).toInt().coerceIn(0, 100)
    }

    /** Chờ câu j sẵn sàng (và đủ dự trữ nếu đã phải chờ). null nếu người dùng đã dừng/nhảy câu. */
    private fun waitFor(j: Job, gen: Int): GeneratedAudio? {
        var stalled = false
        try {
            while (true) {
                if (gen != activeGen) return null
                var err: Throwable? = null; var ready = false; var pct = 100
                synchronized(lock) {
                    err = failed[j.key]
                    ready = have(j.key)
                    if (!ready) stalled = true
                    if (stalled) pct = gatePct(j)
                }
                val e = err
                if (e != null) throw e
                if (ready && pct >= 100) break
                if (!buffering || waitPct != pct) { buffering = true; waitPct = pct; notifyPrep() }
                synchronized(lock) { lock.wait(400) }
            }
        } finally {
            if (buffering) { buffering = false; waitPct = 0; notifyPrep() }
        }
        val a = synchronized(lock) { mem[j.key] }
        return a ?: file(j.key)?.let { readPcm(it) } ?: throw IllegalStateException("Mất âm thanh đã tạo")
    }

    override fun plan(texts: List<String>, rate: Float) {
        val list = (if (diskName == null) texts.take(4) else texts).map { job(it, rate) }
        synchronized(lock) { plan = list; if (list.isNotEmpty()) ensureLoop(); lock.notifyAll() }
        notifyPrep()
    }

    /* ---------------- Phát ---------------- */

    override fun setVolume(v: Float) {
        volume = v.coerceIn(0f, 1f)
        try { track?.setVolume(volume) } catch (_: Exception) {}
    }

    override fun speak(text: String, rate: Float, gen: Int, onDone: () -> Unit, onError: (String) -> Unit) {
        activeGen = gen
        val j = job(text, rate)
        synchronized(lock) { failed.remove(j.key); urgent = j; ensureLoop(); lock.notifyAll() }
        val speed = if (modelSpeed) 1f else rate
        playExec.execute {
            try {
                if (gen != activeGen) return@execute
                val audio = waitFor(j, gen) ?: return@execute
                if (gen != activeGen) return@execute
                // Câu không có chữ đọc được (ví dụ "* * *"): bỏ qua, không coi là lỗi
                if (audio.samples.isEmpty()) { onDone(); return@execute }
                val t = ensureTrack(audio.sampleRate)
                if (speed != trackSpeed) {
                    try { t.playbackParams = t.playbackParams.setSpeed(speed).setPitch(1f); trackSpeed = speed } catch (_: Exception) {}
                }
                if (t.playState != AudioTrack.PLAYSTATE_PLAYING) t.play()
                write(t, audio.samples, gen)
                // Nghỉ ngắn giữa hai câu cho tự nhiên
                if (gen == activeGen) write(t, FloatArray(audio.sampleRate * 12 / 100), gen)
                if (gen == activeGen) onDone() else { t.pause(); t.flush() }
            } catch (e: Throwable) {
                val cause = if (e is java.util.concurrent.ExecutionException) e.cause ?: e else e
                if (gen == activeGen) onError("Giọng AI lỗi: " + (cause.message ?: cause.javaClass.simpleName))
            }
        }
    }

    private fun write(t: AudioTrack, s: FloatArray, gen: Int) {
        var off = 0
        while (off < s.size && gen == activeGen) {
            val n = t.write(s, off, min(4096, s.size - off), AudioTrack.WRITE_BLOCKING)
            if (n <= 0) break
            off += n
        }
    }

    private fun ensureTrack(rate: Int): AudioTrack {
        track?.let { if (trackRate == rate) return it }
        track?.release()
        val minBuf = AudioTrack.getMinBufferSize(rate, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_FLOAT)
        val t = AudioTrack.Builder()
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build()
            )
            .setAudioFormat(
                AudioFormat.Builder()
                    .setEncoding(AudioFormat.ENCODING_PCM_FLOAT)
                    .setSampleRate(rate)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build()
            )
            // Khoảng 0,25 giây. Phải là bội số của cỡ một khung (4 byte với PCM float mono),
            // nếu không Android báo "Invalid audio buffer size" (ví dụ 22050 byte với giọng 22 050 Hz).
            .setBufferSizeInBytes((max(minBuf, rate) + 3) / 4 * 4)
            .setTransferMode(AudioTrack.MODE_STREAM)
            .build()
        t.setVolume(volume)
        track = t; trackRate = rate; trackSpeed = 1f
        return t
    }

    override fun stop() {
        activeGen = -1
        synchronized(lock) { urgent = null; failed.clear(); lock.notifyAll() }
        // flush() giải phóng bộ đệm để luồng phát đang chờ ghi thoát ra ngay
        try { track?.pause(); track?.flush() } catch (_: Exception) {}
    }

    override fun release() {
        stop()
        closed = true
        synchronized(lock) { plan = emptyList(); lock.notifyAll() }
        playExec.execute { try { track?.release() } catch (_: Exception) {}; track = null }
        synthExec.execute { try { releaseModel() } catch (_: Throwable) {} }
        playExec.shutdown(); synthExec.shutdown()
    }

    companion object {
        const val CACHE_ROOT = "tts-ahead"
        private const val MEM_CAP = 8
        private const val MAX_BUFFER_SEC = 90f
        /** Tạo theo đợt chỉ khi máy tạo nhanh hơn tốc độ đọc khá nhiều (giống Player.SLOW_RTF). */
        private const val BATCH_MAX_RTF = 0.8f
        private const val DISK_MAX = 700L * 1024 * 1024
        private const val DISK_KEEP = 500L * 1024 * 1024

        private fun sha1(s: String): String =
            java.security.MessageDigest.getInstance("SHA-1").digest(s.toByteArray()).joinToString("") { "%02x".format(it) }

        /** Lưu âm thanh dạng 16 bit (một nửa dung lượng so với float). Ghi tệp tạm rồi đổi tên để không đọc phải tệp dở. */
        private fun writePcm(f: File, a: GeneratedAudio) {
            val bb = java.nio.ByteBuffer.allocate(4 + a.samples.size * 2)
            bb.putInt(a.sampleRate)
            bb.order(java.nio.ByteOrder.LITTLE_ENDIAN)
            for (x in a.samples) bb.putShort((x.coerceIn(-1f, 1f) * 32767f).toInt().toShort())
            val tmp = File(f.parentFile, f.name + ".tmp")
            tmp.writeBytes(bb.array())
            if (!tmp.renameTo(f)) tmp.delete()
        }

        private fun readPcm(f: File): GeneratedAudio? {
            if (!f.exists()) return null
            val bb = java.nio.ByteBuffer.wrap(f.readBytes())
            val sr = bb.int
            bb.order(java.nio.ByteOrder.LITTLE_ENDIAN)
            val out = FloatArray(bb.remaining() / 2)
            for (i in out.indices) out[i] = bb.short / 32767f
            f.setLastModified(System.currentTimeMillis())
            return GeneratedAudio(out, sr)
        }

        /** Giữ thư mục âm thanh đã tạo dưới DISK_MAX: xoá tệp cũ nhất trước. */
        private fun trimDisk() {
            val root = File(Player.app.cacheDir, CACHE_ROOT)
            val files = root.walkTopDown().filter { it.isFile }.toMutableList()
            var total = files.sumOf { it.length() }
            if (total <= DISK_MAX) return
            files.sortBy { it.lastModified() }
            for (f in files) { if (total <= DISK_KEEP) break; total -= f.length(); f.delete() }
        }

        /** Dung lượng âm thanh đã tạo trước (byte). */
        fun diskUsage(ctx: Context): Long =
            File(ctx.cacheDir, CACHE_ROOT).walkTopDown().filter { it.isFile }.sumOf { it.length() }

        fun clearDisk(ctx: Context) { File(ctx.cacheDir, CACHE_ROOT).deleteRecursively() }
    }
}

/* ------------------------------------------------------------------ */
/* Giọng AI chạy trên máy bằng sherpa-onnx (mô hình Piper/VITS)        */
/* ------------------------------------------------------------------ */

/** Mô hình đã nạp + ngôn ngữ espeak dùng để phiên âm (đọc từ siêu dữ liệu của mô hình, ví dụ "vi"). */
class LoadedVoice(val tts: OfflineTts, val lang: String)

class SherpaEngine(private val ctx: Context, paths: VoicePaths, private val speaker: Int) : PcmEngine() {
    // Lưu âm thanh đã tạo trên đĩa (mỗi giọng, mỗi người đọc một thư mục) để tạo trước được nhiều phút
    // khi bật tiết kiệm pin. Bình thường máy nhanh chỉ tạo trước vài câu nên gần như không tốn chỗ.
    override val diskName = "vits-" + File(paths.model).parentFile?.name.orEmpty().ifEmpty { File(paths.model).nameWithoutExtension } + "-" + speaker
    // Nạp mô hình mất khoảng 1 giây, làm ở luồng nền
    private val voice: Future<LoadedVoice> = synthExec.submit(Callable { load(ctx, paths) })

    override fun synthesize(text: String, rate: Float) = generate(ctx, voice.get(), text, speaker, rate)
    override fun releaseModel() { voice.get().tts.release() }

    companion object {
        private val EMPTY = GeneratedAudio(FloatArray(0), 0)

        /** Nạp mô hình. Lỗi được đổi thành câu tiếng Việt dễ hiểu, kèm chi tiết kỹ thuật. */
        fun load(ctx: Context, paths: VoicePaths): LoadedVoice {
            Phonemizer.init(ctx)
            val tts = try {
                OfflineTts(
                    config = OfflineTtsConfig(
                        model = OfflineTtsModelConfig(
                            vits = OfflineTtsVitsModelConfig(model = paths.model, tokens = paths.tokens),
                            numThreads = 2,
                            debug = false,
                            provider = "cpu"
                        )
                    )
                )
            } catch (t: Throwable) {
                val f = java.io.File(paths.model)
                throw IllegalStateException(
                    "Không nạp được mô hình giọng (${f.name}, ${f.length() / 1_048_576} MB): ${t.message ?: t.javaClass.simpleName}"
                )
            }
            val lang = (try { tts.lang() } catch (_: Throwable) { "" }).ifBlank { "vi" }
            return LoadedVoice(tts, lang)
        }

        /** Tạo âm thanh cho một câu: phiên âm → đưa âm vị vào mô hình. Câu không có gì để đọc trả về EMPTY. */
        // Ký hiệu trang trí: espeak sẽ đọc thành "dấu sao", "thăng"… nên bỏ đi
        private val DECOR = Regex("[*#~_=|<>^•·◆◇■□★☆※]+")

        fun generate(ctx: Context, v: LoadedVoice, text: String, sid: Int, speed: Float): GeneratedAudio {
            val clean = text.replace(DECOR, " ").trim()
            // Câu không có chữ hay số nào (ví dụ "* * *", "…"): không có gì để đọc
            if (clean.none { it.isLetterOrDigit() }) return EMPTY
            val cps = Phonemizer.phonemize(ctx, clean, v.lang)
            if (cps.isEmpty()) return EMPTY
            val cfg = GenerationConfig(sid = sid, speed = speed, phonemeCodepoints = cps)
            val a = v.tts.generateWithConfig("", cfg)
            if (a.sampleRate <= 0 || a.samples.isEmpty()) {
                val ph = cps.joinToString(" | ") { s -> String(s, 0, s.size) }.take(80)
                throw IllegalStateException(
                    "Mô hình không tạo ra âm thanh (ngôn ngữ ${v.lang}, người đọc $sid, âm vị: $ph)"
                )
            }
            return a
        }

        /** Nạp mô hình, đọc thử một câu. Ném lỗi (kèm nguyên nhân thật) nếu giọng không dùng được. */
        fun selfTest(ctx: Context, paths: VoicePaths) {
            val v = load(ctx, paths)
            try {
                val a = generate(ctx, v, "Xin chào", 0, 1f)
                if (a.samples.isEmpty()) throw IllegalStateException("Bộ phiên âm không trả về âm vị nào cho \"Xin chào\"")
            } finally {
                v.tts.release()
            }
        }
    }
}
