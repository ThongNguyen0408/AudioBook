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
abstract class PcmEngine : Engine {
    // Một luồng tạo âm thanh (nặng), một luồng phát âm thanh, chạy song song:
    // trong lúc câu này đang phát, câu sau đã được tạo sẵn.
    protected val synthExec = Executors.newSingleThreadExecutor()
    private val playExec = Executors.newSingleThreadExecutor()
    private val cache = ConcurrentHashMap<String, Future<GeneratedAudio>>()

    @Volatile private var activeGen = -1
    @Volatile private var volume = 1f
    private var track: AudioTrack? = null
    private var trackRate = 0

    /** Tạo âm thanh cho một câu (chạy trên synthExec). Câu không có gì để đọc trả về mảng rỗng. */
    protected abstract fun synthesize(text: String, rate: Float): GeneratedAudio
    /** Giải phóng mô hình (chạy trên synthExec). */
    protected abstract fun releaseModel()

    private fun key(text: String, rate: Float) = "$rate|$text"

    private fun synth(text: String, rate: Float): Future<GeneratedAudio> =
        synthExec.submit(Callable { synthesize(text, rate) })

    override fun prefetch(text: String, rate: Float) {
        if (cache.size > 4) cache.clear()
        cache.getOrPut(key(text, rate)) { synth(text, rate) }
    }

    override fun setVolume(v: Float) {
        volume = v.coerceIn(0f, 1f)
        try { track?.setVolume(volume) } catch (_: Exception) {}
    }

    override fun speak(text: String, rate: Float, gen: Int, onDone: () -> Unit, onError: (String) -> Unit) {
        activeGen = gen
        val fut = cache.remove(key(text, rate)) ?: synth(text, rate)
        playExec.execute {
            try {
                val audio = fut.get()
                if (gen != activeGen) return@execute
                // Câu không có chữ đọc được (ví dụ "* * *"): bỏ qua, không coi là lỗi
                if (audio.samples.isEmpty()) { onDone(); return@execute }
                val t = ensureTrack(audio.sampleRate)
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
        track = t; trackRate = rate
        return t
    }

    override fun stop() {
        activeGen = -1
        cache.clear()
        // flush() giải phóng bộ đệm để luồng phát đang chờ ghi thoát ra ngay
        try { track?.pause(); track?.flush() } catch (_: Exception) {}
    }

    override fun release() {
        stop()
        playExec.execute { try { track?.release() } catch (_: Exception) {}; track = null }
        synthExec.execute { try { releaseModel() } catch (_: Throwable) {} }
        playExec.shutdown(); synthExec.shutdown()
    }
}

/* ------------------------------------------------------------------ */
/* Giọng AI chạy trên máy bằng sherpa-onnx (mô hình Piper/VITS)        */
/* ------------------------------------------------------------------ */

/** Mô hình đã nạp + ngôn ngữ espeak dùng để phiên âm (đọc từ siêu dữ liệu của mô hình, ví dụ "vi"). */
class LoadedVoice(val tts: OfflineTts, val lang: String)

class SherpaEngine(private val ctx: Context, paths: VoicePaths, private val speaker: Int) : PcmEngine() {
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
