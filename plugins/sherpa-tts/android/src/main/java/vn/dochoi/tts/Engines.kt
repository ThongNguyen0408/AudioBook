package vn.dochoi.tts

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import com.k2fsa.sherpa.onnx.GeneratedAudio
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
                if (tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, id) != TextToSpeech.SUCCESS) {
                    callbacks.remove(id); onError("Giọng hệ thống không đọc được câu này")
                }
            }
        }
        main.post { if (initDone) job() else pending.add(job) }
    }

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
/* Giọng AI chạy trên máy bằng sherpa-onnx (mô hình Piper/VITS)        */
/* ------------------------------------------------------------------ */
class SherpaEngine(paths: VoicePaths, private val speaker: Int) : Engine {
    // Một luồng tạo âm thanh (nặng), một luồng phát âm thanh, chạy song song:
    // trong lúc câu này đang phát, câu sau đã được tạo sẵn.
    private val synthExec = Executors.newSingleThreadExecutor()
    private val playExec = Executors.newSingleThreadExecutor()
    private val cache = ConcurrentHashMap<String, Future<GeneratedAudio>>()

    @Volatile private var activeGen = -1
    private var track: AudioTrack? = null
    private var trackRate = 0

    // Nạp mô hình mất khoảng 1 giây, làm ở luồng nền
    private val tts: Future<OfflineTts> = synthExec.submit(Callable { create(paths) })

    companion object {
        fun create(paths: VoicePaths) =
        OfflineTts(
            config = OfflineTtsConfig(
                model = OfflineTtsModelConfig(
                    vits = OfflineTtsVitsModelConfig(
                        model = paths.model,
                        tokens = paths.tokens,
                        dataDir = paths.dataDir
                    ),
                    numThreads = 2,
                    debug = false
                )
            )
        )

        /** Nạp mô hình, đọc thử một câu. Ném lỗi nếu giọng không dùng được. */
        fun selfTest(paths: VoicePaths) {
            val tts = create(paths)
            try {
                val a = tts.generate(text = "Xin chào", sid = 0, speed = 1f)
                if (a.sampleRate <= 0 || a.samples.isEmpty())
                    throw IllegalStateException("Giọng tải về không tạo được âm thanh. Hãy thử tải lại.")
            } finally {
                tts.release()
            }
        }
    }

    private fun key(text: String, rate: Float) = "$rate|$text"

    private fun synth(text: String, rate: Float): Future<GeneratedAudio> =
        synthExec.submit(Callable { tts.get().generate(text = text, sid = speaker, speed = rate) })

    override fun prefetch(text: String, rate: Float) {
        if (cache.size > 4) cache.clear()
        cache.getOrPut(key(text, rate)) { synth(text, rate) }
    }

    override fun speak(text: String, rate: Float, gen: Int, onDone: () -> Unit, onError: (String) -> Unit) {
        activeGen = gen
        val fut = cache.remove(key(text, rate)) ?: synth(text, rate)
        playExec.execute {
            try {
                val audio = fut.get()
                if (gen != activeGen) return@execute
                if (audio.sampleRate <= 0 || audio.samples.isEmpty()) {
                    onError("Giọng AI không tạo được âm thanh. Vào Cài đặt → Giọng đọc, xoá giọng này rồi tải lại.")
                    return@execute
                }
                val t = ensureTrack(audio.sampleRate)
                if (t.playState != AudioTrack.PLAYSTATE_PLAYING) t.play()
                write(t, audio.samples, gen)
                // Nghỉ ngắn giữa hai câu cho tự nhiên
                if (gen == activeGen) write(t, FloatArray(audio.sampleRate * 12 / 100), gen)
                if (gen == activeGen) onDone() else { t.pause(); t.flush() }
            } catch (e: Exception) {
                if (gen == activeGen) onError(e.message ?: "Lỗi khi tạo giọng đọc")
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
            .setBufferSizeInBytes(max(minBuf, rate)) // khoảng 0,25 giây
            .setTransferMode(AudioTrack.MODE_STREAM)
            .build()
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
        synthExec.execute { try { tts.get().release() } catch (_: Exception) {} }
        playExec.shutdown(); synthExec.shutdown()
    }
}
