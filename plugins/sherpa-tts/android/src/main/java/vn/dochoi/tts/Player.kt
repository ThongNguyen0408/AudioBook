package vn.dochoi.tts

import android.content.Context
import android.os.Handler
import android.os.Looper
import com.getcapacitor.JSObject

data class Chapter(val title: String, val sentences: List<String>)

/**
 * Bộ não phát sách. Giữ cuốn sách đang nghe, vị trí (chương, câu), tốc độ, giọng,
 * và tự đọc hết câu này sang câu khác, chương này sang chương khác.
 *
 * Mọi thay đổi trạng thái chạy trên luồng chính (main) nên không lo tranh chấp dữ liệu.
 * Phần JavaScript chỉ ra lệnh (play/pause…) và nhận sự kiện (progress/state…).
 */
object Player {
    private val main = Handler(Looper.getMainLooper())
    lateinit var app: Context
        private set

    var bookId = ""; private set
    var bookTitle = ""; private set
    var author = ""; private set
    var chapters: List<Chapter> = emptyList(); private set
    var ch = 0; private set
    var idx = 0; private set
    var playing = false; private set

    var rate = 1f; private set
    var voiceId = "system"; private set
    var speaker = 0; private set
    /** Mức diễn cảm của giọng Turbo (temperature): 0,5 đều · 0,8 vừa · 1,0 bay bổng. */
    @Volatile var turboTemp = 0.8f; private set
    /** Âm lượng giọng đọc 0..1 (nhạc nền có âm lượng riêng, xem Ambient). */
    var voiceVolume = 1f; private set

    private var gen = 0
    private var engine: Engine? = null
    private var engineKey = ""
    private var errorsInRow = 0

    private const val SLOW_RTF = 0.8f

    private var sleepAt = 0L
    private var sleepEndOfChapter = false

    /** Plugin gắn vào đây để chuyển sự kiện sang JavaScript. */
    var emitter: ((String, JSObject) -> Unit)? = null
    /** PlaybackService gắn vào đây để cập nhật thông báo. */
    var onChange: (() -> Unit)? = null

    private val prefs by lazy { app.getSharedPreferences("doc_ho", Context.MODE_PRIVATE) }

    fun init(ctx: Context) {
        if (::app.isInitialized) return
        app = ctx.applicationContext
        rate = prefs.getFloat("rate", 1f)
        voiceId = prefs.getString("voice", "system") ?: "system"
        speaker = prefs.getInt("speaker", 0)
        turboTemp = prefs.getFloat("turboTemp", 0.8f)
        voiceVolume = prefs.getFloat("voiceVolume", 1f)
        Ambient.configure(
            prefs.getString("ambType", "off"), prefs.getFloat("ambVolume", 0.35f),
            prefs.getBoolean("ambAlone", false), preview = false
        )
        if (voiceId != "system" && !(VoiceManager.isVisible(voiceId) && VoiceManager.isInstalled(app, voiceId))) voiceId = "system"
        // Giọng đang bị ẩn không còn nút xoá trong giao diện: dọn tệp của chúng cho nhẹ máy
        Thread { try { VoiceManager.purgeHidden(app) } catch (_: Exception) {} }.start()
    }

    val currentChapterTitle get() = chapters.getOrNull(ch)?.title ?: ""

    /* ---------------- Lệnh từ JavaScript / thông báo ---------------- */

    fun load(id: String, title: String, by: String, chs: List<Chapter>) { main.post {
        if (id == bookId && playing) { chapters = chs; return@post } // đang nghe nền chính cuốn này
        if (playing) pauseNow()
        bookId = id; bookTitle = title; author = by; chapters = chs
        val (c, i) = savedPosition(id) ?: (0 to 0)
        ch = c.coerceIn(0, (chs.size - 1).coerceAtLeast(0)); idx = i
        onChange?.invoke()
    } }

    fun play(c: Int = ch, i: Int = idx) { main.post {
        if (chapters.isEmpty()) return@post
        ch = c.coerceIn(0, chapters.size - 1)
        idx = i.coerceAtLeast(0)
        playing = true; gen++; errorsInRow = 0
        engine?.stop()
        PlaybackService.ensureRunning(app)
        speakCurrent()
        emitState()
    } }

    fun pause() { main.post { pauseNow() } }
    fun toggle() { main.post { if (playing) pauseNow() else play() } }
    fun nextSentence() { main.post { jumpTo(ch, idx + 1) } }
    fun prevSentence() { main.post { jumpTo(ch, (idx - 1).coerceAtLeast(0)) } }

    fun setOptions(newRate: Float?, newVoice: String?, newSpeaker: Int?, newVolume: Float? = null, newExpr: Float? = null) { main.post {
        newExpr?.let { turboTemp = it.coerceIn(0.3f, 1.2f); prefs.edit().putFloat("turboTemp", turboTemp).apply() }
        val restart = newRate != null || newVoice != null || newSpeaker != null || newExpr != null
        newRate?.let { rate = it.coerceIn(0.5f, 3f) }
        newVoice?.let { voiceId = it }
        newSpeaker?.let { speaker = it }
        newVolume?.let { voiceVolume = it.coerceIn(0f, 1f); engine?.setVolume(voiceVolume) }
        prefs.edit().putFloat("rate", rate).putString("voice", voiceId).putInt("speaker", speaker)
            .putFloat("voiceVolume", voiceVolume).apply()
        // Đổi âm lượng thì không cần đọc lại câu
        if (playing && restart) { gen++; engine?.stop(); speakCurrent() } // đọc lại câu hiện tại với thiết lập mới
    } }

    /** Chỉnh nhạc nền. preview = phát thử vài giây khi đang dừng đọc để nghe được ngay. */
    fun setAmbient(type: String?, volume: Float?, alone: Boolean?, preview: Boolean) { main.post {
        Ambient.configure(type, volume, alone, preview = preview && !playing)
        prefs.edit().putString("ambType", Ambient.type).putFloat("ambVolume", Ambient.volume)
            .putBoolean("ambAlone", Ambient.alone).apply()
        onChange?.invoke()
    } }

    fun ambientObject(): JSObject {
        val o = JSObject()
        o.put("type", Ambient.type); o.put("volume", Ambient.volume.toDouble()); o.put("alone", Ambient.alone)
        o.put("voiceVolume", voiceVolume.toDouble())
        return o
    }

    /** Đóng hẳn từ thông báo: dừng đọc và tắt nhạc nền. */
    fun closeAll() { main.post { pauseNow(); Ambient.stopAll(); onChange?.invoke() } }

    fun setSleep(minutes: Int, endOfChapter: Boolean) { main.post {
        sleepAt = if (minutes > 0) System.currentTimeMillis() + minutes * 60_000L else 0L
        sleepEndOfChapter = endOfChapter
    } }

    fun preview(text: String) { main.post {
        if (playing) pauseNow()
        gen++
        // Báo cho giao diện khi đọc thử xong (dùng để so sánh nhiều giọng lần lượt)
        engine().speak(text, rate, gen, { main.post { emit("previewDone", JSObject()) } },
            { msg -> main.post { emitError(msg); emit("previewDone", JSObject()) } })
    } }

    fun savedPosition(id: String): Pair<Int, Int>? {
        val s = prefs.getString("pos_$id", null) ?: return null
        val p = s.split(":"); if (p.size != 2) return null
        return (p[0].toIntOrNull() ?: 0) to (p[1].toIntOrNull() ?: 0)
    }

    fun onVoiceDeleted(id: String) { main.post {
        if (voiceId == id) {
            voiceId = "system"; prefs.edit().putString("voice", voiceId).apply()
            if (playing) { gen++; engine?.stop(); speakCurrent() }
        }
    } }

    /* ---------------- Vòng đọc ---------------- */

    private fun jumpTo(c: Int, i: Int) {
        if (playing) play(c, i) else { ch = c; idx = i; emitProgress(); planPaused() }
    }

    private fun pauseNow() {
        if (!playing) return
        playing = false; gen++
        engine?.stop()
        emitState()
        planPaused()
    }

    /**
     * Máy tạo giọng chậm hơn tốc độ đọc: tạo trước cả phần (chương) đang nghe, kể cả lúc tạm dừng,
     * để lúc nghe không bị ngắt. Máy đủ nhanh chỉ cần tạo trước vài câu khi đang phát.
     */
    private fun isSlow(e: Engine) = e.rtf > SLOW_RTF

    private fun planTexts(e: Engine): List<String> {
        val s = chapters.getOrNull(ch)?.sentences ?: return emptyList()
        val slow = isSlow(e)
        val limit = if (slow) 800 else 6
        val out = ArrayList<String>()
        for (i in idx.coerceAtLeast(0) until s.size) { if (out.size >= limit) break; out += s[i] }
        val next = chapters.getOrNull(ch + 1)?.sentences.orEmpty()
        // Thêm vài câu đầu phần sau để sang phần mới không bị khựng
        out += next.take((if (slow) 6 else limit - out.size).coerceAtLeast(0))
        return out
    }

    private fun planPaused() {
        val e = engine ?: return
        e.plan(if (isSlow(e)) planTexts(e) else emptyList(), rate)
    }

    private fun engine(): Engine {
        val key = "$voiceId#$speaker"
        if (engine == null || key != engineKey) {
            engine?.release()
            val nano = if (voiceId == VoiceManager.NANO_ID) VoiceManager.nanoDir(app) else null
            val turbo = if (voiceId == VoiceManager.TURBO_ID) VoiceManager.turboDir(app) else null
            val paths = if (voiceId == "system" || nano != null || turbo != null || voiceId == VoiceManager.NANO_ID || voiceId == VoiceManager.TURBO_ID) null
                else VoiceManager.paths(app, voiceId)
            engine = when {
                turbo != null -> TurboEngine(app, turbo, speaker)
                nano != null -> NanoEngine(app, nano, speaker)
                paths != null -> SherpaEngine(app, paths, speaker)
                else -> SystemEngine(app)
            }
            engine!!.setVolume(voiceVolume)
            engine!!.setPrepListener { p -> main.post { emitPrep(p) } }
            engineKey = key
        }
        return engine!!
    }

    private fun speakCurrent() {
        if (!playing) return
        if (sleepAt in 1..System.currentTimeMillis()) {
            sleepAt = 0; pauseNow(); emit("sleep", JSObject()); return
        }
        var sents = chapters[ch].sentences
        while (idx >= sents.size) {
            if (ch >= chapters.size - 1) {
                idx = (sents.size - 1).coerceAtLeast(0)
                pauseNow(); emit("ended", JSObject()); return
            }
            ch++; idx = 0
            sents = chapters[ch].sentences
            if (sleepEndOfChapter) {
                sleepEndOfChapter = false
                emitProgress(); pauseNow(); emit("sleep", JSObject()); return
            }
        }
        emitProgress()
        val myGen = gen
        val text = sents[idx]
        val eng = engine()
        eng.speak(text, rate, myGen,
            onDone = {
                main.post {
                    if (myGen == gen && playing) { errorsInRow = 0; idx++; speakCurrent() }
                }
            },
            onError = { msg ->
                main.post {
                    if (myGen != gen || !playing) return@post
                    if (++errorsInRow >= 3) { pauseNow(); emitError(msg) }
                    else { idx++; speakCurrent() }
                }
            })
        // Tạo sẵn các câu kế tiếp để không bị khựng
        eng.plan(planTexts(eng), rate)
    }

    /* ---------------- Sự kiện ---------------- */

    private fun emit(name: String, data: JSObject) { emitter?.invoke(name, data) }

    private fun emitProgress() {
        prefs.edit().putString("pos_$bookId", "$ch:$idx").apply()
        val o = JSObject(); o.put("ch", ch); o.put("idx", idx); o.put("bookId", bookId)
        emit("progress", o)
        onChange?.invoke()
    }

    private fun emitState() {
        Ambient.onNarration(playing)
        val o = JSObject(); o.put("playing", playing)
        emit("state", o)
        onChange?.invoke()
    }

    /** Tình trạng tạo giọng: đang chờ tạo (hiện vòng xoay), đã tạo trước bao nhiêu câu. */
    var prep: Prep? = null; private set
    private fun emitPrep(p: Prep) {
        prep = p
        val o = JSObject()
        o.put("buffering", p.buffering && playing); o.put("pct", p.waitPct)
        o.put("ready", p.ready); o.put("total", p.total); o.put("working", p.working)
        o.put("bookId", bookId); o.put("ch", ch)
        emit("prep", o)
        onChange?.invoke()
    }

    private fun emitError(msg: String) {
        val o = JSObject(); o.put("message", msg)
        emit("error", o)
    }

    fun stateObject(): JSObject {
        val o = JSObject()
        o.put("playing", playing); o.put("ch", ch); o.put("idx", idx); o.put("bookId", bookId)
        return o
    }
}
