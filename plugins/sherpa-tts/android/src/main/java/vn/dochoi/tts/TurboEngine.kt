package vn.dochoi.tts

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import android.content.Context
import com.k2fsa.sherpa.onnx.GeneratedAudio
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.nio.FloatBuffer
import java.nio.IntBuffer
import java.nio.LongBuffer
import java.text.Normalizer
import java.util.ArrayDeque
import java.util.Random
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import java.util.concurrent.Future
import kotlin.math.ceil
import kotlin.math.exp
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/* ------------------------------------------------------------------------------------------ */
/* Giọng VieNeu-TTS v3 Turbo (https://github.com/pnnbao97/VieNeu-TTS, Apache-2.0), bản int8.     */
/* Mô hình sinh lần lượt từng khung âm thanh (12,5 khung/giây, mỗi khung 16 mã), rồi bộ giải mã */
/* MOSS-Audio-Tokenizer-Nano đổi các mã thành sóng âm 48 kHz.                                  */
/* Chuyển từ src/vieneu/_v3_turbo_engine/onnx_runtime_lite.py (lớp OnnxV3LiteEngine).            */
/* ------------------------------------------------------------------------------------------ */

/** Một giọng có sẵn: véc-tơ người nói (192 số) + mã âm thanh tham chiếu [T, 16]. */
class TurboVoice(val name: String, val spk: FloatArray, val codes: Array<IntArray>)

/**
 * Bộ tách token của mô hình: BPE mức byte (kiểu GPT-2) đọc từ tokenizer.json.
 * Token đặc biệt dạng <|...|> (ví dụ <|emotion_1|>) được nhận nguyên khối trước khi tách.
 */
class ByteBpeTokenizer(file: File) {
    private val vocab = HashMap<String, Int>()
    private val ranks = HashMap<String, Int>()
    private val special = HashMap<String, Int>()
    private val unk: Int
    private val cache = HashMap<String, IntArray>()
    private val pre: Regex
    private val byteToChar = CharArray(256)

    init {
        val j = JSONObject(file.readText())
        val model = j.getJSONObject("model")
        val v = model.getJSONObject("vocab")
        for (k in v.keys()) vocab[k] = v.getInt(k)
        val merges = model.getJSONArray("merges")
        for (i in 0 until merges.length()) {
            val m = merges.get(i)
            val key = if (m is JSONArray) m.getString(0) + " " + m.getString(1) else m.toString()
            ranks[key] = i
        }
        j.optJSONArray("added_tokens")?.let { a -> for (i in 0 until a.length()) { val t = a.getJSONObject(i); special[t.getString("content")] = t.getInt("id") } }
        for ((k, id) in vocab) if (k.startsWith("<|") && k.endsWith("|>")) special.putIfAbsent(k, id)
        unk = vocab[model.optString("unk_token", "<|unk|>")] ?: 0
        // Biểu thức tách từ của tokenizer.json (giống GPT-2)
        var pat = "(?i:'s|'t|'re|'ve|'m|'ll|'d)|[^\\r\\n\\p{L}\\p{N}]?\\p{L}+|\\p{N}| ?[^\\s\\p{L}\\p{N}]+[\\r\\n]*|\\s*[\\r\\n]+|\\s+(?!\\S)|\\s+"
        try {
            val seq = j.getJSONObject("pre_tokenizer").getJSONArray("pretokenizers")
            for (i in 0 until seq.length()) {
                val p = seq.getJSONObject(i)
                if (p.optString("type") == "Split") p.optJSONObject("pattern")?.optString("Regex")?.takeIf { it.isNotEmpty() }?.let { pat = it }
            }
        } catch (_: Exception) {}
        pre = Regex(pat)
        // Bảng byte → ký tự của ByteLevel (GPT-2 bytes_to_unicode)
        val bs = ArrayList<Int>()
        for (b in '!'.code..'~'.code) bs.add(b)
        for (b in '¡'.code..'¬'.code) bs.add(b)
        for (b in '®'.code..'ÿ'.code) bs.add(b)
        var n = 0
        for (b in 0 until 256) {
            if (b in bs) byteToChar[b] = b.toChar() else { byteToChar[b] = (256 + n).toChar(); n++ }
        }
    }

    private val SPECIAL = Regex("<\\|[^|<>]+\\|>")

    fun encode(text: String): IntArray {
        val out = ArrayList<Int>()
        var last = 0
        for (m in SPECIAL.findAll(text)) {
            encodePlain(text.substring(last, m.range.first), out)
            val id = special[m.value]
            if (id != null) out.add(id) else encodePlain(m.value, out)
            last = m.range.last + 1
        }
        encodePlain(text.substring(last), out)
        return out.toIntArray()
    }

    private fun encodePlain(s: String, out: MutableList<Int>) {
        if (s.isEmpty()) return
        val t = Normalizer.normalize(s, Normalizer.Form.NFC)
        for (m in pre.findAll(t)) {
            val piece = m.value
            val ids = cache.getOrPut(piece) { bpe(piece) }
            for (i in ids) out.add(i)
        }
    }

    private fun bpe(piece: String): IntArray {
        val bytes = piece.toByteArray(Charsets.UTF_8)
        val word = ArrayList<String>(bytes.size)
        for (b in bytes) word.add(byteToChar[b.toInt() and 0xFF].toString())
        while (word.size > 1) {
            var best = -1; var bestRank = Int.MAX_VALUE
            for (i in 0 until word.size - 1) {
                val r = ranks[word[i] + " " + word[i + 1]] ?: continue
                if (r < bestRank) { bestRank = r; best = i }
            }
            if (best < 0) break
            val a = word[best]; val b = word[best + 1]
            // gộp mọi cặp (a, b) giống nhau trong từ, như thư viện tokenizers
            val merged = ArrayList<String>(word.size)
            var i = 0
            while (i < word.size) {
                if (i < word.size - 1 && word[i] == a && word[i + 1] == b) { merged.add(a + b); i += 2 } else { merged.add(word[i]); i++ }
            }
            word.clear(); word.addAll(merged)
        }
        return IntArray(word.size) { vocab[word[it]] ?: unk }
    }
}

/**
 * Cách chạy mô hình: số luồng cho mô hình chính (thr) và mô hình âm học nhỏ (thrAc),
 * cho luồng chờ quay vòng (spin), thử XNNPACK (xnn), số luồng cho phép nhân trong Kotlin (par).
 */
data class TurboOpt(val thr: Int, val thrAc: Int, val spin: Boolean, val xnn: Boolean, val par: Int) {
    companion object {
        fun auto(): TurboOpt {
            // Đo trên máy ảo: không quay vòng và nhân véc-tơ một luồng là nhanh nhất
            // (quay vòng chậm hơn 50%, chia luồng cho phép nhân tốn hơn phần lợi; bản ORT này không có XNNPACK).
            val c = (Runtime.getRuntime().availableProcessors() / 2).coerceIn(2, 4)
            return TurboOpt(c, c, false, false, 1)
        }
    }
}

/** Chạy một vòng lặp chia đều cho vài luồng (luồng gọi cũng làm một phần). */
private class Par(val n: Int) {
    private val pool = if (n > 1) Executors.newFixedThreadPool(n - 1) { r -> Thread(r, "turbo-par").apply { isDaemon = true } } else null
    /** body(phần, từ, tới) */
    fun run(total: Int, body: (Int, Int, Int) -> Unit) {
        if (pool == null || total < 512) { body(0, 0, total); return }
        val step = (total + n - 1) / n
        val futs = ArrayList<Future<*>>(n - 1)
        for (i in 1 until n) { val a = i * step; val b = min(total, a + step); if (a < b) futs.add(pool.submit(Runnable { body(i, a, b) })) }
        body(0, 0, min(total, step))
        for (f in futs) f.get()
    }
    fun close() { pool?.shutdownNow() }
}

/** Mô hình Turbo đã nạp. Không an toàn đa luồng: chỉ gọi từ một luồng. */
class TurboModel(ctx: Context, dir: File, dictFile: File, val opt: TurboOpt = TurboOpt.auto()) {
    private val env = OrtEnvironment.getEnvironment()
    private val sPre: OrtSession
    private val sDec: OrtSession
    private val sAc: OrtSession
    private val sCodec: OrtSession
    private val g2p: SeaG2p
    val tokenizer: ByteBpeTokenizer

    private val H: Int
    private val nVq: Int
    private val L: Int
    private val Lloc: Int
    private val nHloc: Int
    private val hdLoc: Int
    private val audioPad: Int
    private val tps: Int
    private val tpe: Int
    private val sgs: Int
    private val eosSpeech: Int
    private val refSlot: Int
    private val styleId: Int
    private val textVocab: Int
    private val textEmb: FloatArray     // [Vt, H]
    private val audioEmb: FloatArray    // [nVq, Va, H]
    private val audioVocab: Int
    private val xvecW: FloatArray       // [H, 192]
    private val xvecB: FloatArray
    private val lnW: FloatArray
    private val lnB: FloatArray
    private val lnEps: Float
    val voices: List<TurboVoice>
    private val decNames: List<String>
    private val preNames: List<String>
    private val acNames: List<String>
    private val par: Par
    var xnnOk = false; private set
    var xnnErr: String? = null; private set

    /** Thời gian (ns) từng phần, cộng dồn: xem PROF_NAMES. Phần tử cuối là số khung. */
    val prof = LongArray(PROF_NAMES.size + 1)
    private inline fun <T> tm(i: Int, f: () -> T): T { val t = System.nanoTime(); val r = f(); prof[i] += System.nanoTime() - t; return r }

    init {
        val c = JSONObject(File(dir, "config.json").readText())
        H = c.getInt("hidden_size"); nVq = c.getInt("n_vq"); L = c.getInt("num_hidden_layers")
        Lloc = c.optInt("local_num_hidden_layers", 1); nHloc = c.optInt("local_num_attention_heads", 8); hdLoc = H / nHloc
        audioPad = c.getInt("audio_pad_token_id"); tps = c.getInt("text_prompt_start_token_id"); tpe = c.getInt("text_prompt_end_token_id")
        sgs = c.getInt("speech_generation_start_token_id"); eosSpeech = c.getInt("speech_generation_end_token_id")
        refSlot = c.getInt("audio_ref_slot_token_id"); styleId = c.optInt("default_style_token_id", 16)

        val z = NanoModel.readNpz(File(dir, "vieneu_v3_heads.npz"))
        fun arr(k: String) = z[k] ?: throw IllegalStateException("vieneu_v3_heads.npz thiếu $k")
        val te = arr("text_emb"); textEmb = te.data; textVocab = te.shape[0]
        val ae = arr("audio_emb"); audioEmb = ae.data; audioVocab = ae.shape[1]
        xvecW = arr("xvec_w").data; xvecB = arr("xvec_b").data; lnW = arr("xvec_ln_w").data; lnB = arr("xvec_ln_b").data
        lnEps = arr("xvec_ln_eps").data[0]

        tokenizer = ByteBpeTokenizer(File(dir, "tokenizer.json"))
        voices = loadVoices(ctx)

        // Tiết kiệm RAM (app chiếm nhiều RAM thì Android hay tắt khi chạy nền):
        // - Trọng số mô hình cấp phát thẳng, không qua vùng nhớ đệm (vùng đệm hay xin dư gấp đôi).
        // - Mô hình chạy một lần mỗi đoạn (prefill, codec) thì không giữ vùng nhớ đệm: vùng đệm
        //   phình theo đoạn dài nhất rồi không bao giờ trả lại. Bước giải mã chạy liên tục nên vẫn giữ cho nhanh.
        fun so(threads: Int, arena: Boolean = true) = OrtSession.SessionOptions().apply {
            setOptimizationLevel(OrtSession.SessionOptions.OptLevel.ALL_OPT)
            setInterOpNumThreads(1)
            setIntraOpNumThreads(threads)
            addConfigEntry("session.use_device_allocator_for_initializers", "1")
            if (!arena) { setCPUArenaAllocator(false); setMemoryPatternOptimization(false) }
            addConfigEntry("session.intra_op.allow_spinning", if (opt.spin) "1" else "0")
            if (opt.xnn) try { addXnnpack(mapOf("intra_op_num_threads" to threads.toString())); xnnOk = true } catch (t: Throwable) { xnnErr = t.message ?: t.javaClass.simpleName }
        }
        fun open(name: String, threads: Int, arena: Boolean = true): OrtSession = try {
            env.createSession(File(dir, name).absolutePath, so(threads, arena))
        } catch (t: Throwable) {
            throw IllegalStateException("Không nạp được $name: ${t.message ?: t.javaClass.simpleName}")
        }
        sPre = open("vieneu_prefill.onnx", opt.thr, arena = false)
        sDec = open("vieneu_decode_step.onnx", opt.thr)
        sAc = open("vieneu_acoustic_cached.onnx", opt.thrAc)
        sCodec = open("moss_audio_tokenizer_decode_full.onnx", opt.thr, arena = false)
        decNames = sDec.outputNames.toList(); preNames = sPre.outputNames.toList(); acNames = sAc.outputNames.toList()
        par = Par(opt.par)
        g2p = SeaG2p(dictFile.absolutePath)
    }

    private fun loadVoices(ctx: Context): List<TurboVoice> {
        val root = JSONObject(ctx.assets.open("vieneu-turbo-voices.json").bufferedReader().use { it.readText() })
        val arr = root.getJSONArray("voices")
        return (0 until arr.length()).map { i ->
            val o = arr.getJSONObject(i)
            val e = o.getJSONArray("speaker_emb")
            val cs = o.getJSONArray("codes")
            TurboVoice(o.getString("name"), FloatArray(e.length()) { e.getDouble(it).toFloat() },
                Array(cs.length()) { r -> val row = cs.getJSONArray(r); IntArray(row.length()) { row.getInt(it) } })
        }
    }

    /* ---------- nhúng (embedding), neo người nói, lấy mẫu ---------- */

    /** Véc-tơ người nói 192 chiều → neo H chiều (Linear + LayerNorm, như xvec_proj). */
    private fun anchor(spk: FloatArray): FloatArray {
        val d = spk.size
        val v = FloatArray(H) { h -> var s = xvecB[h]; val o = h * d; for (k in 0 until d) s += xvecW[o + k] * spk[k]; s }
        var mean = 0.0; for (x in v) mean += x; mean /= H
        var vr = 0.0; for (x in v) { val t = x - mean; vr += t * t }; vr /= H
        val inv = 1.0 / sqrt(vr + lnEps)
        for (h in 0 until H) v[h] = ((v[h] - mean) * inv).toFloat() * lnW[h] + lnB[h]
        return v
    }

    /** Một hàng prompt: mã chữ + 16 mã âm thanh (audioPad = trống) → véc-tơ H chiều, cộng vào out[off]. */
    private fun embedRow(textId: Int, codes: IntArray?, anchor: FloatArray, out: FloatArray, off: Int) {
        val t = textId * H
        for (h in 0 until H) out[off + h] = textEmb[t + h] + anchor[h]
        if (codes != null) for (ch in 0 until nVq) {
            val code = codes[ch]
            if (code == audioPad || code < 0 || code >= audioVocab) continue
            val a = (ch * audioVocab + code) * H
            for (h in 0 until H) out[off + h] += audioEmb[a + h]
        }
    }

    /** logits = vec · bảng_nhúng[kênh]ᵀ */
    private fun audioLogits(ch: Int, vec: FloatArray, vo: Int, out: FloatArray) {
        val base = ch * audioVocab * H
        par.run(audioVocab) { _, a, b -> for (v in a until b) out[v] = dot(vec, vo, audioEmb, base + v * H, H) }
    }

    /** Có phải khung kết thúc: mã SPEECH_GENERATION_END có điểm cao nhất (lấy chỉ số nhỏ nhất khi bằng nhau). */
    private fun isEos(slot0: FloatArray): Boolean {
        val se = dot(slot0, 0, textEmb, eosSpeech * H, H)
        val stop = java.util.concurrent.atomic.AtomicBoolean(false)
        par.run(textVocab) { _, a, b ->
            for (v in a until b) {
                if (v == eosSpeech) continue
                if (stop.get()) return@run
                val s = dot(slot0, 0, textEmb, v * H, H)
                if (s > se || (s == se && v < eosSpeech)) { stop.set(true); return@run }
            }
        }
        return !stop.get()
    }

    private class Sampler(val temperature: Float, val topK: Int, val topP: Float, val repPen: Float, window: Int, nVq: Int, seed: Long) {
        val rng = Random(seed)
        val hist = Array(nVq) { RepWindow(window) }
        fun sample(ch: Int, logits: FloatArray): Int {
            val h = hist[ch]
            if (repPen != 1f) for (id in h.seen.keys) { val x = logits[id]; logits[id] = if (x < 0) x * repPen else x / repPen }
            val code = if (temperature <= 0f) argmax(logits) else {
                val k = min(topK.takeIf { it > 0 } ?: logits.size, logits.size)
                // k ứng viên lớn nhất, xếp giảm dần (bằng nhau thì chỉ số nhỏ trước, như sắp xếp ổn định)
                val idx = topK(logits, k)
                val mx = logits[idx[0]] / temperature
                val p = DoubleArray(k) { exp((logits[idx[it]] / temperature - mx).toDouble()) }
                var sum = p.sum(); for (i in 0 until k) p[i] /= sum
                if (topP < 1f) {
                    var cum = 0.0
                    for (i in 0 until k) { val keep = cum < topP; cum += p[i]; if (!keep) p[i] = 0.0 }
                    sum = p.sum(); for (i in 0 until k) p[i] /= sum
                }
                var r = rng.nextDouble(); var pick = k - 1
                for (i in 0 until k) { r -= p[i]; if (r <= 0) { pick = i; break } }
                idx[pick]
            }
            h.add(code)
            return code
        }
        fun argmax(a: FloatArray): Int { var b = 0; for (i in 1 until a.size) if (a[i] > a[b]) b = i; return b }
        private val tkI = IntArray(max(topK, 1)); private val tkV = FloatArray(max(topK, 1))
        private fun topK(a: FloatArray, k: Int): IntArray {
            val I = if (k <= tkI.size) tkI else IntArray(k); val V = if (k <= tkV.size) tkV else FloatArray(k)
            var n = 0
            for (i in a.indices) {
                val x = a[i]
                if (n == k && x <= V[k - 1]) continue
                var j = if (n < k) n++ else k - 1
                while (j > 0 && V[j - 1] < x) { V[j] = V[j - 1]; I[j] = I[j - 1]; j-- }
                V[j] = x; I[j] = i
            }
            return if (I.size == k) I else I.copyOf(k)
        }
    }

    /** Lịch sử mã gần đây của một kênh (cửa sổ trượt) để phạt lặp lại. */
    private class RepWindow(val window: Int) {
        val seen = HashMap<Int, Int>()
        val order = ArrayDeque<Int>()
        fun add(code: Int) {
            seen[code] = (seen[code] ?: 0) + 1
            if (window > 0) {
                order.addLast(code)
                if (order.size > window) { val old = order.removeFirst(); val n = seen[old] ?: 0; if (n <= 1) seen.remove(old) else seen[old] = n - 1 }
            }
        }
    }

    private fun ft(a: FloatArray, vararg shape: Long) = OnnxTensor.createTensor(env, FloatBuffer.wrap(a), shape)
    private fun lt(a: LongArray, vararg shape: Long) = OnnxTensor.createTensor(env, LongBuffer.wrap(a), shape)
    private fun floats(t: OnnxTensor): FloatArray { val b = t.floatBuffer; val a = FloatArray(b.remaining()); b.get(a); return a }

    /** Sinh một khung: 16 mã âm thanh + có phải khung kết thúc hay không. */
    private fun acousticFrame(h: FloatArray, sm: Sampler): Pair<IntArray, Boolean> {
        val tok = FloatArray(2 * H)
        System.arraycopy(h, 0, tok, 0, H)
        System.arraycopy(textEmb, sgs * H, tok, H, H)
        val empty = FloatArray(0)
        val codes = IntArray(nVq)
        val logits = FloatArray(audioVocab)
        var res: OrtSession.Result
        val inputs = HashMap<String, OnnxTensor>()
        val t0 = ft(tok, 1, 2, H.toLong()); val p0 = lt(longArrayOf(0, 1), 1, 2)
        val ek = ArrayList<OnnxTensor>()
        inputs["token_emb"] = t0; inputs["position_ids"] = p0
        for (i in 0 until Lloc) {
            val k = ft(empty, 1, nHloc.toLong(), 0, hdLoc.toLong()); val v = ft(empty, 1, nHloc.toLong(), 0, hdLoc.toLong())
            ek.add(k); ek.add(v); inputs["past_k_$i"] = k; inputs["past_v_$i"] = v
        }
        res = tm(P_AC) { sAc.run(inputs) }
        t0.close(); p0.close(); ek.forEach { it.close() }
        val hid = floats(res.get(0) as OnnxTensor)          // [1, 2, H]
        val slot0 = hid.copyOfRange(0, H)
        tm(P_LOGIT) { audioLogits(0, hid, H, logits) }
        codes[0] = tm(P_SAMP) { sm.sample(0, logits) }
        val outNames = acNames
        for (ch in 1 until nVq) {
            val emb = FloatArray(H); System.arraycopy(audioEmb, ((ch - 1) * audioVocab + codes[ch - 1]) * H, emb, 0, H)
            val te = ft(emb, 1, 1, H.toLong()); val pe = lt(longArrayOf((ch + 1).toLong()), 1, 1)
            val feed = HashMap<String, OnnxTensor>()
            feed["token_emb"] = te; feed["position_ids"] = pe
            for (i in 0 until Lloc) {
                feed["past_k_$i"] = res.get(outNames.indexOf("present_k_$i")) as OnnxTensor
                feed["past_v_$i"] = res.get(outNames.indexOf("present_v_$i")) as OnnxTensor
            }
            val next = tm(P_AC) { sAc.run(feed) }
            te.close(); pe.close(); res.close()
            res = next
            val hv = floats(res.get(0) as OnnxTensor)
            tm(P_LOGIT) { audioLogits(ch, hv, 0, logits) }
            codes[ch] = tm(P_SAMP) { sm.sample(ch, logits) }
        }
        res.close()
        // Khung kết thúc? (đầu ra chữ của vị trí đầu là mã SPEECH_GENERATION_END)
        return codes to tm(P_EOS) { isEos(slot0) }
    }

    /** Số khung tối đa hợp lý cho một đoạn âm vị (chống "nói thêm" ở đoạn ngắn), như max_expected_frames. */
    private fun maxFrames(phones: String): Int {
        val stripped = phones.replace(Regex("<\\|emotion_\\d+\\|>|</?en>"), "")
        var cap = 24 + ceil(2.0 * stripped.length).toInt()
        if (!phones.contains("<|emotion_")) {
            val syl = max(1, stripped.split(' ').count { w -> w.any { it.isLetter() } })
            if (syl <= 4 && stripped.length <= 24 * syl) cap = min(cap, 13 + 5 * (syl - 1))
        }
        return min(cap, 300)
    }

    /** Một đoạn chữ (dưới ~250 ký tự) → âm thanh 48 kHz. temperature: mức diễn cảm. */
    fun infer(text: String, voice: TurboVoice, temperature: Float): FloatArray {
        val phones = tm(P_G2P) { g2p.phonemizeWithCues(text) }
        val ids = tokenizer.encode(phones)
        if (ids.isEmpty()) return FloatArray(0)
        val anc = anchor(voice.spk)
        val textIds = intArrayOf(styleId, tps) + ids + intArrayOf(tpe)
        val T = textIds.size + voice.codes.size
        val prompt = FloatArray(T * H)
        for (i in textIds.indices) embedRow(textIds[i], null, anc, prompt, i * H)
        for (r in voice.codes.indices) embedRow(refSlot, voice.codes[r], anc, prompt, (textIds.size + r) * H)

        val cap = maxFrames(phones)
        val sm = Sampler(temperature, 25, 0.95f, 1.2f, 64, nVq, text.hashCode().toLong())
        val frames = ArrayList<IntArray>()
        val pIn = ft(prompt, 1, T.toLong(), H.toLong())
        var res = tm(P_PRE) { sPre.run(mapOf("inputs_embeds" to pIn)) }
        pIn.close()
        var names = preNames
        try {
            var hAll = floats(res.get(0) as OnnxTensor)
            var h = hAll.copyOfRange((T - 1) * H, T * H)
            for (t in 0 until cap) {
                val (codes, eos) = acousticFrame(h, sm)
                frames.add(codes); prof[PROF_NAMES.size]++
                if (eos) break
                val se = FloatArray(H)
                embedRow(sgs, codes, anc, se, 0)
                val te = ft(se, 1, 1, H.toLong()); val pe = lt(longArrayOf((T + t).toLong()), 1, 1)
                val feed = HashMap<String, OnnxTensor>()
                feed["inputs_embeds"] = te; feed["position_ids"] = pe
                for (i in 0 until L) {
                    feed["past_k_$i"] = res.get(names.indexOf("present_k_$i")) as OnnxTensor
                    feed["past_v_$i"] = res.get(names.indexOf("present_v_$i")) as OnnxTensor
                }
                val next = tm(P_DEC) { sDec.run(feed) }
                te.close(); pe.close(); res.close()
                res = next; names = decNames
                hAll = floats(res.get(0) as OnnxTensor)
                h = hAll.copyOfRange(0, H)
            }
        } finally { res.close() }
        if (frames.isEmpty()) return FloatArray(0)
        return tm(P_CODEC) { decode(frames) }
    }

    /** Mã [F, 16] → âm thanh (bộ giải mã MOSS, trung bình 2 kênh). */
    private fun decode(frames: List<IntArray>): FloatArray {
        val F = frames.size
        val buf = IntArray(F * nVq)
        for (f in 0 until F) System.arraycopy(frames[f], 0, buf, f * nVq, nVq)
        val c = OnnxTensor.createTensor(env, IntBuffer.wrap(buf), longArrayOf(1, F.toLong(), nVq.toLong()))
        val l = OnnxTensor.createTensor(env, IntBuffer.wrap(intArrayOf(F)), longArrayOf(1))
        sCodec.run(mapOf("audio_codes" to c, "audio_code_lengths" to l)).use { r ->
            val audio = r.get(0) as OnnxTensor
            val shape = audio.info.shape                       // [1, kênh, N]
            val chs = shape[1].toInt(); val n = shape[2].toInt()
            val len = min(n, (r.get(1) as OnnxTensor).intBuffer.get(0))
            val a = floats(audio)
            c.close(); l.close()
            return FloatArray(len) { i -> var s = 0f; for (k in 0 until chs) s += a[k * n + i]; (s / chs).coerceIn(-1f, 1f) }
        }
    }

    fun close() {
        try { sPre.close(); sDec.close(); sAc.close(); sCodec.close() } catch (_: Throwable) {}
        par.close()
        g2p.close()
    }

    companion object {
        const val SAMPLE_RATE = 48_000
        val PROF_NAMES = arrayOf("g2p", "prefill", "decode", "acoustic", "logits", "sample", "eos", "codec")
        private const val P_G2P = 0; private const val P_PRE = 1; private const val P_DEC = 2; private const val P_AC = 3
        private const val P_LOGIT = 4; private const val P_SAMP = 5; private const val P_EOS = 6; private const val P_CODEC = 7

        /** Tích vô hướng a[ao..ao+n) · b[bo..bo+n), 4 tổng song song cho nhanh. */
        @JvmStatic fun dot(a: FloatArray, ao: Int, b: FloatArray, bo: Int, n: Int): Float {
            var s0 = 0f; var s1 = 0f; var s2 = 0f; var s3 = 0f
            var i = 0
            while (i + 3 < n) {
                s0 += a[ao + i] * b[bo + i]; s1 += a[ao + i + 1] * b[bo + i + 1]
                s2 += a[ao + i + 2] * b[bo + i + 2]; s3 += a[ao + i + 3] * b[bo + i + 3]
                i += 4
            }
            while (i < n) { s0 += a[ao + i] * b[bo + i]; i++ }
            return (s0 + s1) + (s2 + s3)
        }
    }
}

class TurboEngine(private val ctx: Context, private val dir: File, private val speaker: Int) :
    PcmEngine(VoiceManager.packSpeed(ctx, VoiceManager.TURBO_ID)) {
    private val model: Future<TurboModel> = synthExec.submit(Callable { TurboModel(ctx, dir, VoiceManager.turboDict(ctx)) })

    // Âm thanh đã tạo lưu theo người đọc; mức diễn cảm nằm trong khoá của từng câu.
    // Mô hình không có tham số tốc độ: đổi tốc độ khi phát nên đổi tốc độ không phải tạo lại.
    override val diskName get() = "turbo-$speaker"
    override fun tag() = "t" + Player.turboTemp
    override val modelSpeed get() = false

    override fun synthesize(text: String, rate: Float): GeneratedAudio =
        generate(model.get(), text, speaker, Player.turboTemp)
    override fun releaseModel() { model.get().close() }

    companion object {
        private val EMPTY = GeneratedAudio(FloatArray(0), 0)
        private val DECOR = Regex("[*#~_=|<>^•·◆◇■□★☆※]+")

        fun generate(m: TurboModel, text: String, sid: Int, temperature: Float): GeneratedAudio {
            val clean = text.replace(DECOR, " ").replace(Regex("\\s+"), " ").trim()
            if (clean.none { it.isLetterOrDigit() }) return EMPTY
            val voice = m.voices[sid.coerceIn(0, m.voices.size - 1)]
            val wavs = NanoEngine.pieces(clean, 220).map { NanoModel.trimAndFade(m.infer(it, voice, temperature), TurboModel.SAMPLE_RATE) }
                .filter { it.isNotEmpty() }
            if (wavs.isEmpty()) return EMPTY
            if (wavs.size == 1) return GeneratedAudio(wavs[0], TurboModel.SAMPLE_RATE)
            val gap = TurboModel.SAMPLE_RATE * 18 / 100
            val out = FloatArray(wavs.sumOf { it.size } + gap * (wavs.size - 1))
            var off = 0
            for ((i, w) in wavs.withIndex()) { System.arraycopy(w, 0, out, off, w.size); off += w.size; if (i < wavs.size - 1) off += gap }
            return GeneratedAudio(out, TurboModel.SAMPLE_RATE)
        }

        // Kết quả của tokenizer gốc (thư viện tokenizers) cho câu thử: dùng để kiểm tra bộ tách token viết lại ở trên
        private const val TEST_PH = "sˈin tʃˈaː2w, ɗˈəɪ lˌaː2 zˈɔ6ŋ ɗˈɔ6k mˈəːɜj kˌuə4 bˈaː6n."
        private val TEST_IDS = intArrayOf(159, 325, 149, 154, 358, 319, 325, 141, 327, 94, 163, 88, 76, 307, 325, 308, 314, 351, 326, 141,
            327, 94, 364, 325, 306, 98, 303, 76, 307, 325, 306, 98, 151, 352, 325, 308, 327, 311, 150, 350, 326, 161, 308, 96, 342, 325,
            141, 327, 98, 154, 90)

        /**
         * TẠM THỜI (đo tốc độ): với mỗi cách chạy trong [optsJson] (mảng {thr, thrAc, spin, xnn, par}),
         * nạp mô hình, đọc vài câu, trả về tỉ lệ thời gian tạo / thời lượng và thời gian từng phần (ms cho mỗi giây âm thanh).
         */
        fun bench(ctx: Context, dir: File, optsJson: String): String {
            val arr = JSONArray(optsJson); val out = JSONArray()
            val auto = TurboOpt.auto()
            val texts = listOf("Hôm nay là ngày 12 tháng 11 năm 2026, trời mưa rất to.",
                "Cô ấy mỉm cười, khẽ đặt cuốn sách xuống bàn rồi nhìn ra ngoài cửa sổ, nơi những hạt mưa vẫn rơi đều.")
            for (i in 0 until arr.length()) {
                val o = arr.getJSONObject(i)
                val opt = TurboOpt(o.optInt("thr", auto.thr), o.optInt("thrAc", auto.thrAc), o.optBoolean("spin", auto.spin),
                    o.optBoolean("xnn", auto.xnn), o.optInt("par", auto.par))
                val r = JSONObject().put("opt", opt.toString())
                try {
                    val t0 = System.nanoTime()
                    val m = TurboModel(ctx, dir, VoiceManager.turboDict(ctx), opt)
                    r.put("loadMs", (System.nanoTime() - t0) / 1_000_000).put("xnnOk", m.xnnOk).put("xnnErr", m.xnnErr ?: "")
                    try {
                        generate(m, "Xin chào.", 0, 0.8f)
                        java.util.Arrays.fill(m.prof, 0L)
                        val t1 = System.nanoTime(); var n = 0L
                        for (t in texts) n += generate(m, t, 0, 0.8f).samples.size
                        val took = (System.nanoTime() - t1) / 1e9
                        val secs = n.toDouble() / TurboModel.SAMPLE_RATE
                        r.put("rtf", "%.3f".format(java.util.Locale.US, took / secs)).put("audioS", "%.1f".format(java.util.Locale.US, secs))
                        val br = JSONObject()
                        for ((k, name) in TurboModel.PROF_NAMES.withIndex()) br.put(name, Math.round(m.prof[k] / 1e6 / secs))
                        br.put("other", Math.round((took * 1e9 - m.prof.take(TurboModel.PROF_NAMES.size).sum()) / 1e6 / secs))
                        br.put("frames", m.prof[TurboModel.PROF_NAMES.size])
                        r.put("msPerAudioS", br)
                    } finally { m.close() }
                } catch (t: Throwable) { r.put("error", t.toString()) }
                android.util.Log.i("TurboBench", r.toString())
                out.put(r)
            }
            return out.toString()
        }

        /** Nạp mô hình, kiểm tra bộ tách token, đọc thử một câu; trả về tỉ lệ thời gian tạo / thời lượng âm thanh. */
        fun selfTest(ctx: Context, dir: File): Float {
            val m = TurboModel(ctx, dir, VoiceManager.turboDict(ctx))
            try {
                val ids = m.tokenizer.encode(TEST_PH)
                if (!ids.contentEquals(TEST_IDS))
                    throw IllegalStateException("Bộ tách token chưa khớp mô hình: ${ids.take(12)}… (cần ${TEST_IDS.take(12)}…)")
                generate(m, "Xin chào.", 0, 0.8f)   // chạy đà
                val t0 = System.nanoTime()
                val a = generate(m, "Xin chào, đây là giọng đọc chất lượng cao của bạn.", 0, 0.8f)
                if (a.samples.isEmpty()) throw IllegalStateException("Mô hình không tạo ra âm thanh cho câu thử")
                val took = (System.nanoTime() - t0) / 1e9f
                return took / (a.samples.size.toFloat() / TurboModel.SAMPLE_RATE)
            } finally {
                m.close()
            }
        }
    }
}
