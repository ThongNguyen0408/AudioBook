package vn.dochoi.tts

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import android.content.Context
import com.k2fsa.sherpa.onnx.GeneratedAudio
import org.json.JSONObject
import java.io.DataInputStream
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import java.nio.LongBuffer
import java.util.Random
import java.util.concurrent.Callable
import java.util.concurrent.Future
import java.util.zip.ZipFile
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt

/* ------------------------------------------------------------------------------------ */
/* Giọng VieNeu-TTS v3 Nano (https://github.com/pnnbao97/VieNeu-TTS, giấy phép Apache-2.0) */
/* Mô hình flow-matching 48 triệu tham số, chạy bằng ONNX Runtime trên CPU, âm thanh 24 kHz. */
/* Phần này chuyển từ src/vieneu/v3nano.py (lớp OnnxV3NanoEngine) sang Kotlin.              */
/* ------------------------------------------------------------------------------------ */

/** Một giọng có sẵn: véc-tơ người nói (192 số) + mảng phong cách [50, 256]. */
class NanoVoice(val name: String, val spk: FloatArray, val style: FloatArray, val styleShape: LongArray)

/** Bốn đồ thị ONNX + vòng lặp lấy mẫu. Không an toàn đa luồng: chỉ gọi từ một luồng. */
class NanoModel(ctx: Context, dir: File) {
    private val env = OrtEnvironment.getEnvironment()
    private val sText: OrtSession
    private val sDur: OrtSession
    private val sVe: OrtSession
    private val sDec: OrtSession
    private val g2p: SeaG2p

    private val vocab = HashMap<String, Long>()
    private val emotion = ArrayList<Pair<String, String>>()
    private val bos: Long
    private val eos: Long
    private val pad: Long
    private val fps: Double
    private val nullSpk: FloatArray
    private val nullStyle: FloatArray
    private val nullStyleShape: LongArray
    private val nullCtx: FloatArray
    private val nullCtxShape: LongArray
    private class Ctx(val data: FloatArray, val shape: LongArray)
    val voices: List<NanoVoice>

    init {
        val cfg = JSONObject(File(dir, "config.json").readText())
        val v = cfg.getJSONObject("vocab")
        for (k in v.keys()) vocab[k] = v.getLong(k)
        bos = cfg.getLong("bos_id"); eos = cfg.getLong("eos_id"); pad = cfg.getLong("pad_id")
        fps = cfg.optDouble("flow_fps", 24000.0 / 256 / 6)
        cfg.optJSONObject("emotion_tags")?.let { e -> for (k in e.keys()) emotion.add(k to e.getString(k)) }

        val consts = readNpz(File(dir, "constants.npz"))
        val ns = consts["null_spk"] ?: throw IllegalStateException("constants.npz thiếu null_spk")
        val nst = consts["null_style"] ?: throw IllegalStateException("constants.npz thiếu null_style")
        nullSpk = ns.data
        nullStyle = nst.data
        nullStyleShape = longArrayOf(1) + nst.shape.takeLast(2).map { it.toLong() }.toLongArray()

        voices = loadVoices(ctx)

        val threads = (Runtime.getRuntime().availableProcessors() / 2).coerceIn(2, 4)
        val so = OrtSession.SessionOptions().apply {
            setOptimizationLevel(OrtSession.SessionOptions.OptLevel.ALL_OPT)
            setInterOpNumThreads(1)
            setIntraOpNumThreads(threads)
            addConfigEntry("session.intra_op.allow_spinning", "0")
        }
        fun open(name: String): OrtSession = try {
            env.createSession(File(dir, name).absolutePath, so)
        } catch (t: Throwable) {
            throw IllegalStateException("Không nạp được $name (${File(dir, name).length() / 1_048_576} MB): ${t.message ?: t.javaClass.simpleName}")
        }
        sText = open("text_encoder.onnx")
        sDur = open("duration_predictor.onnx")
        sVe = open("vector_estimator.onnx")
        sDec = open("codec_decoder.onnx")
        g2p = SeaG2p(File(dir, "sea_g2p.bin").absolutePath)

        // Ngữ cảnh "không điều kiện" không phụ thuộc giọng: tính một lần
        val ids = longArrayOf(bos, eos)
        val nc = OnnxTensor.createTensor(env, LongBuffer.wrap(ids), longArrayOf(1, 2)).use { tIds ->
            floatTensor(nullStyle, nullStyleShape).use { tStyle ->
                sText.run(mapOf("ids" to tIds, "style" to tStyle)).use { r ->
                    val t = r.get(0) as OnnxTensor
                    Ctx(toArray(t.floatBuffer), t.info.shape)
                }
            }
        }
        nullCtx = nc.data
        nullCtxShape = nc.shape
    }

    private fun floatTensor(a: FloatArray, shape: LongArray) = OnnxTensor.createTensor(env, FloatBuffer.wrap(a), shape)
    private fun toArray(b: FloatBuffer): FloatArray { val a = FloatArray(b.remaining()); b.get(a); return a }

    private fun loadVoices(ctx: Context): List<NanoVoice> {
        val root = JSONObject(ctx.assets.open("vieneu-nano-voices.json").bufferedReader().use { it.readText() })
        val arr = root.getJSONArray("voices")
        return (0 until arr.length()).map { i ->
            val o = arr.getJSONObject(i)
            val e = o.getJSONArray("speaker_emb")
            val spk = FloatArray(e.length()) { e.getDouble(it).toFloat() }
            val st = o.getJSONArray("style")
            val rows = st.length(); val cols = st.getJSONArray(0).length()
            val style = FloatArray(rows * cols)
            for (r in 0 until rows) { val row = st.getJSONArray(r); for (c in 0 until cols) style[r * cols + c] = row.getDouble(c).toFloat() }
            NanoVoice(o.getString("name"), spk, style, longArrayOf(1, rows.toLong(), cols.toLong()))
        }
    }

    /** Chuỗi âm vị → mã số. Ký tự ngoài bảng mã bị bỏ qua. */
    private fun encode(phones: String): LongArray {
        var s = phones
        for ((tag, ch) in emotion) s = s.replace(tag, ch)
        val ids = ArrayList<Long>(s.length + 2)
        ids.add(bos)
        var i = 0
        while (i < s.length) {
            val cp = s.codePointAt(i)
            vocab[String(Character.toChars(cp))]?.let { ids.add(it) }
            i += Character.charCount(cp)
        }
        ids.add(eos)
        return ids.toLongArray()
    }

    /**
     * Một đoạn chữ ngắn (dưới ~15 giây đọc) → âm thanh 24 kHz.
     * steps: số bước Euler (16 = đẹp nhất, 8 = nhanh gấp đôi); cfg: mức bám theo chữ; sway: lệch lịch lấy mẫu.
     */
    fun infer(text: String, voice: NanoVoice, speed: Float, steps: Int, cfg: Float = 3f): FloatArray {
        // Lịch lấy mẫu như tác giả khuyên: 16 bước chia đều, 8 bước thì lệch về đầu (sway = -1)
        val sway = if (steps >= 16) 0f else -1f
        val phones = g2p.phonemize(text)
        val ids = encode(phones)
        if (ids.size <= 2) return FloatArray(0)
        val len = ids.size
        val mask = arrayOf(BooleanArray(len) { ids[it] != pad })
        val nullMask = arrayOf(booleanArrayOf(true, true))

        val tIds = OnnxTensor.createTensor(env, LongBuffer.wrap(ids), longArrayOf(1, len.toLong()))
        val tStyle = floatTensor(voice.style, voice.styleShape)
        val tSpk = floatTensor(voice.spk, longArrayOf(1, voice.spk.size.toLong()))
        val tMask = OnnxTensor.createTensor(env, mask)
        val tNullCtx = floatTensor(nullCtx, nullCtxShape)
        val tNullMask = OnnxTensor.createTensor(env, nullMask)
        val tNullSpk = floatTensor(nullSpk, longArrayOf(1, nullSpk.size.toLong()))
        val tNullStyle = floatTensor(nullStyle, nullStyleShape)
        val textOut = sText.run(mapOf("ids" to tIds, "style" to tStyle))
        try {
            val tCtx = textOut.get(0) as OnnxTensor
            val logS = sDur.run(mapOf("ctx" to tCtx, "ctx_mask" to tMask, "spk" to tSpk)).use { r ->
                (r.get(0) as OnnxTensor).floatBuffer.get(0).toDouble()
            }
            val secs = min(exp(logS) / max(speed.toDouble(), 1e-3), MAX_CHUNK_SECONDS)
            val frames = max(2, (secs * fps).roundToInt())
            val shape = longArrayOf(1, LATENT, frames.toLong())
            val rng = Random(text.hashCode().toLong())
            val x = FloatArray(LATENT.toInt() * frames) { rng.nextGaussian().toFloat() }

            val n = max(1, steps)
            val tg = DoubleArray(n + 1) { i -> val u = i.toDouble() / n; u + sway * (cos(PI / 2 * u) - 1 + u) }
            for (i in 0 until n) {
                val dt = (tg[i + 1] - tg[i]).toFloat()
                floatTensor(x, shape).use { tX ->
                    floatTensor(floatArrayOf(tg[i].toFloat()), longArrayOf(1)).use { tT ->
                        val v = sVe.run(mapOf("x" to tX, "t" to tT, "ctx" to tCtx, "ctx_mask" to tMask, "spk" to tSpk, "style" to tStyle))
                            .use { r -> toArray((r.get(0) as OnnxTensor).floatBuffer) }
                        if (cfg > 0f) {
                            val vu = sVe.run(mapOf("x" to tX, "t" to tT, "ctx" to tNullCtx, "ctx_mask" to tNullMask, "spk" to tNullSpk, "style" to tNullStyle))
                                .use { r -> toArray((r.get(0) as OnnxTensor).floatBuffer) }
                            for (k in x.indices) x[k] += dt * (vu[k] + cfg * (v[k] - vu[k]))
                        } else {
                            for (k in x.indices) x[k] += dt * v[k]
                        }
                    }
                }
            }
            val wav = floatTensor(x, shape).use { tX ->
                sDec.run(mapOf("x" to tX)).use { r -> toArray((r.get(0) as OnnxTensor).floatBuffer) }
            }
            for (k in wav.indices) wav[k] = wav[k].coerceIn(-1f, 1f)
            return trimAndFade(wav, SAMPLE_RATE)
        } finally {
            textOut.close()
            tIds.close(); tStyle.close(); tSpk.close(); tMask.close()
            tNullCtx.close(); tNullMask.close(); tNullSpk.close(); tNullStyle.close()
        }
    }

    fun close() {
        try { sText.close(); sDur.close(); sVe.close(); sDec.close() } catch (_: Throwable) {}
        g2p.close()
    }

    companion object {
        const val SAMPLE_RATE = 24_000
        private const val LATENT = 144L
        private const val MAX_CHUNK_SECONDS = 15.0

        /** Cắt khoảng lặng mô hình tự sinh ở hai đầu (giữ 0,04 giây) rồi làm mượt hai mép 0,015 giây. */
        fun trimAndFade(wav: FloatArray, sr: Int = SAMPLE_RATE): FloatArray {
            if (wav.isEmpty()) return wav
            val win = sr / 100
            val nWin = wav.size / win
            var lead = wav.size; var tail = 0
            if (nWin > 0) {
                val thr = 10.0.pow(-45.0 / 20).toFloat()
                var first = -1; var last = -1
                for (w in 0 until nWin) {
                    var sum = 0f
                    for (k in w * win until (w + 1) * win) sum += abs(wav[k])
                    if (sum / win > thr) { if (first < 0) first = w; last = w }
                }
                if (first >= 0) { lead = first * win; tail = wav.size - (last + 1) * win }
            }
            val keep = (0.04 * sr).toInt()
            val a = max(0, lead - keep)
            val b = wav.size - max(0, tail - keep)
            if (b <= a) return FloatArray(0)
            val out = wav.copyOfRange(a, b)
            val n = min((0.015 * sr).toInt(), out.size / 2)
            for (i in 0 until n) {
                val ramp = (0.5 - 0.5 * cos(PI * i / max(1, n - 1))).toFloat()
                out[i] *= ramp
                out[out.size - 1 - i] *= ramp
            }
            return out
        }

        class Npy(val shape: IntArray, val data: FloatArray)

        /** Đọc tệp .npz của numpy (zip chứa các mảng .npy kiểu float32/float64). */
        fun readNpz(f: File): Map<String, Npy> {
            val out = HashMap<String, Npy>()
            ZipFile(f).use { zip ->
                for (e in zip.entries()) {
                    if (!e.name.endsWith(".npy")) continue
                    val bytes = zip.getInputStream(e).use { it.readBytes() }
                    parseNpy(bytes)?.let { out[e.name.removeSuffix(".npy")] = it }
                }
            }
            return out
        }

        private fun parseNpy(b: ByteArray): Npy? {
            if (b.size < 12 || b[0] != 0x93.toByte()) return null
            val major = b[6].toInt()
            val bb = ByteBuffer.wrap(b).order(ByteOrder.LITTLE_ENDIAN)
            val hlen: Int; val hstart: Int
            if (major == 1) { hlen = bb.getShort(8).toInt() and 0xFFFF; hstart = 10 } else { hlen = bb.getInt(8); hstart = 12 }
            val header = String(b, hstart, hlen, Charsets.ISO_8859_1)
            val descr = Regex("'descr':\\s*'([^']+)'").find(header)?.groupValues?.get(1) ?: return null
            val shape = Regex("'shape':\\s*\\(([^)]*)\\)").find(header)?.groupValues?.get(1)
                ?.split(',')?.mapNotNull { it.trim().toIntOrNull() }?.toIntArray() ?: return null
            val count = shape.fold(1) { a, c -> a * c }
            bb.position(hstart + hlen)
            val data = when (descr) {
                "<f4" -> FloatArray(count) { bb.getFloat() }
                "<f8" -> FloatArray(count) { bb.getDouble().toFloat() }
                else -> return null    // mảng kiểu khác (ví dụ số nguyên): không dùng tới
            }
            return Npy(shape, data)
        }
    }
}

class NanoEngine(private val ctx: Context, private val dir: File, private val speaker: Int) :
    PcmEngine(VoiceManager.nanoSpeed(ctx).let { if (VoiceManager.nanoSteps(ctx) == 16) it else it / 2 }) {
    // Nạp 4 đồ thị ONNX (~280 MB) mất vài giây, làm ở luồng nền
    private val model: Future<NanoModel> = synthExec.submit(Callable { NanoModel(ctx, dir) })

    private val steps = VoiceManager.nanoSteps(ctx)
    override val diskName get() = "nano-$speaker-$steps"

    override fun synthesize(text: String, rate: Float): GeneratedAudio = generate(model.get(), text, speaker, rate, steps)
    override fun releaseModel() { model.get().close() }

    companion object {
        private val EMPTY = GeneratedAudio(FloatArray(0), 0)
        private val DECOR = Regex("[*#~_=|<>^•·◆◇■□★☆※\\[\\]]+")
        private const val MAX_PIECE = 150

        /**
         * Chia câu dài thành các đoạn ngắn ở dấu phẩy/chấm phẩy: mô hình chỉ học các đoạn dưới 15 giây,
         * câu dài hơn sẽ bị đọc dồn hoặc sai.
         */
        fun pieces(text: String, maxPiece: Int = MAX_PIECE): List<String> {
            val lim = maxPiece
            if (text.length <= lim + 20) return listOf(text)
            val parts = text.split(Regex("(?<=[,;:.!?…–—])\\s+"))
            val out = ArrayList<String>()
            var cur = StringBuilder()
            fun flush() { if (cur.isNotBlank()) out.add(cur.toString().trim()); cur = StringBuilder() }
            for (p in parts) {
                var rest = p
                // Một vế vẫn quá dài (không có dấu câu): cắt ở khoảng trắng
                while (rest.length > lim + 40) {
                    val cut = rest.lastIndexOf(' ', lim).let { if (it < 40) lim else it }
                    flush(); out.add(rest.substring(0, cut).trim()); rest = rest.substring(cut).trim()
                }
                if (cur.isNotEmpty() && cur.length + rest.length + 1 > lim) flush()
                if (cur.isNotEmpty()) cur.append(' ')
                cur.append(rest)
            }
            flush()
            return out
        }

        fun generate(m: NanoModel, text: String, sid: Int, speed: Float, steps: Int): GeneratedAudio {
            val clean = text.replace(DECOR, " ").replace(Regex("\\s+"), " ").trim()
            if (clean.none { it.isLetterOrDigit() }) return EMPTY
            val voice = m.voices[sid.coerceIn(0, m.voices.size - 1)]
            val wavs = pieces(clean).map { m.infer(it, voice, speed, steps) }.filter { it.isNotEmpty() }
            if (wavs.isEmpty()) return EMPTY
            if (wavs.size == 1) return GeneratedAudio(wavs[0], NanoModel.SAMPLE_RATE)
            val gap = NanoModel.SAMPLE_RATE * 18 / 100
            val out = FloatArray(wavs.sumOf { it.size } + gap * (wavs.size - 1))
            var off = 0
            for ((i, w) in wavs.withIndex()) { System.arraycopy(w, 0, out, off, w.size); off += w.size; if (i < wavs.size - 1) off += gap }
            return GeneratedAudio(out, NanoModel.SAMPLE_RATE)
        }

        /** Nạp mô hình và đọc thử một câu ở mức 16 bước; trả về tỉ lệ thời gian tạo / thời lượng âm thanh. */
        fun selfTest(ctx: Context, dir: File): Float {
            val m = NanoModel(ctx, dir)
            try {
                generate(m, "Xin chào.", 0, 1f, 2)   // chạy đà: lần chạy đầu của ONNX Runtime luôn chậm hơn
                val t0 = System.nanoTime()
                val a = generate(m, "Xin chào, đây là giọng đọc mới của bạn. Chúc bạn nghe sách vui vẻ.", 0, 1f, 16)
                if (a.samples.isEmpty()) throw IllegalStateException("Mô hình không tạo ra âm thanh cho câu thử")
                val took = (System.nanoTime() - t0) / 1e9f
                return took / (a.samples.size.toFloat() / NanoModel.SAMPLE_RATE)
            } finally {
                m.close()
            }
        }
    }
}
