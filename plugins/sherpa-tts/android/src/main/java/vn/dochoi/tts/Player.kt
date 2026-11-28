package vn.dochoi.tts

import android.content.Context
import android.graphics.Bitmap
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.os.Build
import android.os.SystemClock
import android.os.Handler
import android.os.Looper
import com.getcapacitor.JSObject

/**
 * Một chương. sentences = null nghĩa là chữ chưa được gửi sang (sách rất lớn: JavaScript chỉ gửi
 * các chương quanh chỗ đang nghe, xem ensureText/fillText) để không hết bộ nhớ.
 */
class Chapter(val title: String, @Volatile var sentences: List<String>?)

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

    /* Sách lớn: chữ được gửi dần theo từng đoạn chương */
    private var lazyText = false
    private var askedCh = -1
    private var askedAt = 0L
    private var waitText = false
    /** Giữ tối đa khoảng này ký tự trong bộ nhớ (≈ 5 MB). */
    private const val KEEP_CHARS = 2_500_000

    private var sleepAt = 0L
    private var sleepEndOfChapter = false
    /** Lúc hẹn giờ vừa dừng đọc (để lắc máy ngay sau đó thì đọc tiếp). */
    private var sleptAt = 0L
    private const val SHAKE_ADD = 15 * 60_000L
    /** Lắc máy có tác dụng khi hẹn giờ còn dưới chừng này… */
    private const val SHAKE_WINDOW = 5 * 60_000L
    /** …hoặc trong chừng này sau khi hẹn giờ đã dừng đọc. */
    private const val SHAKE_GRACE = 90_000L

    /** Plugin gắn vào đây để chuyển sự kiện sang JavaScript. */
    var emitter: ((String, JSObject) -> Unit)? = null
    /** PlaybackService gắn vào đây để cập nhật thông báo. */
    var onChange: (() -> Unit)? = null

    /*
     * Tiết kiệm pin khi tắt màn hình / app chạy nền: mỗi sự kiện gửi sang JavaScript đánh thức WebView
     * (một tiến trình riêng, khá nặng). Lúc giao diện không hiện, vị trí câu chỉ gửi khi đổi chương
     * hoặc mỗi BG_EMIT_MS (đủ cho thống kê giờ nghe và đồng bộ), tình trạng tạo giọng chỉ gửi khi đổi
     * trạng thái chờ. App hiện lại thì gửi bù một lần (setBackground(false)).
     */
    private const val BG_EMIT_MS = 30_000L
    @Volatile private var background = false
    private var jsStale = false
    private var lastJsAt = 0L
    private var lastJsCh = -1
    private var lastJsBuffering: Boolean? = null
    private var lastPosSave = 0L
    private var lastPosCh = -1

    /** Gọi từ plugin khi Activity bị ẩn / hiện lại. */
    fun setBackground(bg: Boolean) { main.post {
        background = bg
        if (!bg && bookId.isNotEmpty()) {
            if (jsStale) emitProgressJs()
            prep?.let { emitPrepJs(it) }
        }
    } }

    private val prefs by lazy { app.getSharedPreferences("doc_ho", Context.MODE_PRIVATE) }

    fun init(ctx: Context) {
        if (::app.isInitialized) return
        app = ctx.applicationContext
        rate = prefs.getFloat("rate", 1f)
        voiceId = prefs.getString("voice", "system") ?: "system"
        speaker = prefs.getInt("speaker", 0)
        turboTemp = prefs.getFloat("turboTemp", 0.8f)
        voiceVolume = prefs.getFloat("voiceVolume", 1f)
        PowerSaver.load()
        Ambient.configure(
            prefs.getString("ambType", "off"), prefs.getFloat("ambVolume", 0.35f),
            prefs.getBoolean("ambAlone", false), preview = false
        )
        if (voiceId != "system" && !(VoiceManager.isVisible(voiceId) && VoiceManager.isInstalled(app, voiceId))) voiceId = "system"
        cps = prefs.getFloat("cps_$voiceId", 15f)
        // Giọng đang bị ẩn không còn nút xoá trong giao diện: dọn tệp của chúng cho nhẹ máy
        Thread { try { VoiceManager.purgeHidden(app) } catch (_: Exception) {} }.start()
    }

    val currentChapterTitle get() = chapters.getOrNull(ch)?.title ?: ""

    /* ---------------- Ảnh bìa và thanh tiến độ cho thông báo, màn hình khoá (Samsung Now Bar…) ---------------- */

    /** Ảnh bìa vuông do JavaScript vẽ rồi gửi xuống (src/voice-artwork.js). */
    @Volatile private var artwork: Bitmap? = null
    private var artworkBook = ""
    fun setArtwork(id: String, bmp: Bitmap?) { main.post { artworkBook = id; artwork = bmp; onChange?.invoke() } }
    /** Ảnh bìa của cuốn đang mở, null nếu chưa có. */
    val currentArtwork: Bitmap? get() = if (artworkBook == bookId) artwork else null

    /** Số ký tự đọc được mỗi giây ở tốc độ 1×, tự học dần theo thời gian đọc thật của giọng đang dùng. */
    private var cps = 15f
    private var sentStart = 0L
    private var sentLen = 0
    private var prefixCh = -1
    private var prefixOf: List<String>? = null
    private var prefix = IntArray(1)

    /** prefix[i] = số ký tự đứng trước câu i của chương c. */
    private fun prefixFor(c: Int): IntArray? {
        val s = chapters.getOrNull(c)?.sentences ?: return null
        if (c != prefixCh || s !== prefixOf) {
            val p = IntArray(s.size + 1)
            for (k in s.indices) p[k + 1] = p[k] + s[k].length + 1
            prefix = p; prefixCh = c; prefixOf = s
        }
        return prefix
    }

    /**
     * Vị trí và độ dài của chương đang nghe (mili giây, tính ở tốc độ 1×), null nếu chưa biết.
     * Phát từ tệp thì lấy số thật; đọc trực tiếp thì ước theo số ký tự.
     */
    fun timeline(): Pair<Long, Long>? {
        val p = mp
        if (p != null && fileAudio != null) return try { p.currentPosition.toLong() to p.duration.toLong() } catch (_: Exception) { null }
        val pre = prefixFor(ch) ?: return null
        val i = idx.coerceIn(0, pre.size - 1)
        return (pre[i] * 1000L / cps).toLong() to (pre.last() * 1000L / cps).toLong()
    }

    /** Kéo thanh tiến độ trên thông báo: nhảy tới câu gần vị trí đó nhất trong chương. */
    fun seekMs(ms: Long) { main.post {
        val fa = fileAudio
        var k = 0
        if (mp != null && fa != null) {
            while (k + 1 < fa.starts.size && fa.starts[k + 1] <= ms) k++
        } else {
            val pre = prefixFor(ch) ?: return@post
            val target = ms / 1000f * cps
            while (k + 1 < pre.size - 1 && pre[k + 1] <= target) k++
        }
        jumpTo(ch, k)
    } }

    /** Một câu vừa đọc xong: cập nhật tốc độ ký tự/giây (bỏ qua các câu phải chờ tạo giọng quá lâu). */
    private fun learnSpeed() {
        val dt = android.os.SystemClock.elapsedRealtime() - sentStart
        if (sentLen < 8 || dt < 300 || dt > 30_000) return
        val c1 = sentLen * rate * 1000f / dt
        if (c1 in 4f..60f) cps += (c1 - cps) * 0.15f
    }

    /* ---------------- Lệnh từ JavaScript / thông báo ---------------- */

    fun load(id: String, title: String, by: String, chs: List<Chapter>) { main.post {
        lazyText = chs.any { it.sentences == null }; askedCh = -1
        if (id == bookId && playing) { chapters = chs; ensureText(); return@post } // đang nghe nền chính cuốn này
        if (playing) pauseNow()
        if (id != bookId) stopFile()
        bookId = id; bookTitle = title; author = by; chapters = chs
        val (c, i) = savedPosition(id) ?: (0 to 0)
        ch = c.coerceIn(0, (chs.size - 1).coerceAtLeast(0)); idx = i
        ensureText()
        onChange?.invoke()
        NowWidget.update(app)
    } }

    /** JavaScript gửi chữ của một đoạn chương (sách lớn). */
    fun fillText(id: String, part: Map<Int, List<String>>) { main.post {
        if (id != bookId) return@post
        for ((c, s) in part) chapters.getOrNull(c)?.sentences = s
        askedCh = -1
        trimText()
        if (waitText && playing) { waitText = false; speakCurrent() }
        else if (!playing) planPaused()
        ensureText()
    } }

    /** Hỏi JavaScript chữ của chương đang nghe và vài chương kế tiếp nếu chưa có. */
    private fun ensureText() {
        if (!lazyText || chapters.isEmpty()) return
        val need = (ch..ch + 2).firstOrNull { it in chapters.indices && chapters[it].sentences == null }
            ?: (ch - 1).takeIf { it >= 0 && chapters[it].sentences == null } ?: return
        val now = android.os.SystemClock.elapsedRealtime()
        if (need == askedCh && now - askedAt < 3000) return
        askedCh = need; askedAt = now
        val o = JSObject(); o.put("bookId", bookId); o.put("ch", need)
        emit("needText", o)
    }

    /** Bỏ chữ của các chương xa chỗ đang nghe khi giữ quá nhiều. */
    private fun trimText() {
        if (!lazyText) return
        var total = 0L
        for (c in chapters) c.sentences?.let { s -> for (x in s) total += x.length }
        if (total <= KEEP_CHARS) return
        val order = chapters.indices.filter { chapters[it].sentences != null && (it < ch - 1 || it > ch + 3) }
            .sortedByDescending { if (it < ch) (ch - it) * 4 else it - ch } // chương đã qua bỏ trước
        for (c in order) {
            if (total <= KEEP_CHARS) break
            chapters[c].sentences?.let { s -> for (x in s) total -= x.length }
            chapters[c].sentences = null
        }
    }

    /** Chương cần đọc chưa có chữ: chờ JavaScript gửi (hỏi lại mỗi 3 giây). */
    private fun waitForText() {
        waitText = true
        emitProgress()
        askedCh = -1; ensureText()
        val myGen = gen
        main.postDelayed({ if (myGen == gen && playing && waitText) { waitText = false; speakCurrent() } }, 3000)
    }

    fun play(c: Int = ch, i: Int = idx) { main.post {
        if (chapters.isEmpty()) return@post
        ch = c.coerceIn(0, chapters.size - 1)
        idx = i.coerceAtLeast(0)
        playing = true; gen++; errorsInRow = 0
        engine?.stop()
        PlaybackService.ensureRunning(app)
        speakCurrent()
        emitState()
        updateShake()
    } }

    fun pause() { main.post { pauseNow() } }
    fun toggle() { main.post { if (playing) pauseNow() else play() } }
    fun nextSentence() { main.post { jumpTo(ch, idx + 1) } }
    fun prevSentence() { main.post { jumpTo(ch, (idx - 1).coerceAtLeast(0)) } }

    fun setOptions(newRate: Float?, newVoice: String?, newSpeaker: Int?, newVolume: Float? = null, newExpr: Float? = null) { main.post {
        newExpr?.let { turboTemp = it.coerceIn(0.3f, 1.2f); prefs.edit().putFloat("turboTemp", turboTemp).apply() }
        val restart = newRate != null || newVoice != null || newSpeaker != null || newExpr != null
        newRate?.let { rate = it.coerceIn(0.5f, 3f) }
        newVoice?.let { if (it != voiceId) { prefs.edit().putFloat("cps_$voiceId", cps).apply(); cps = prefs.getFloat("cps_$it", 15f) }; voiceId = it }
        newSpeaker?.let { speaker = it }
        newVolume?.let { voiceVolume = it.coerceIn(0f, 1f); engine?.setVolume(voiceVolume); mp?.setVolume(voiceVolume, voiceVolume) }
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
    fun closeAll() { main.post { pauseNow(); stopFile(); Ambient.stopAll(); onChange?.invoke() } }

    fun setSleep(minutes: Int, endOfChapter: Boolean) { main.post {
        sleepAt = if (minutes > 0) System.currentTimeMillis() + minutes * 60_000L else 0L
        sleepEndOfChapter = endOfChapter
        sleptAt = 0
        updateShake()
    } }

    /* ---------------- Lắc máy để thêm 15 phút hẹn giờ ---------------- */
    private val shakeCheck = Runnable { updateShake() }

    /** Bật cảm biến lắc chỉ trong vài phút cuối của hẹn giờ, hoặc ngay sau khi hẹn giờ vừa dừng. */
    private fun updateShake() {
        main.removeCallbacks(shakeCheck)
        if (!::app.isInitialized) return
        val now = System.currentTimeMillis()
        val nearEnd = playing && sleepAt > 0 && sleepAt - now <= SHAKE_WINDOW
        val justSlept = !playing && sleptAt > 0 && now - sleptAt < SHAKE_GRACE
        ShakeExtend.update(app, nearEnd || justSlept)
        when {
            justSlept -> main.postDelayed(shakeCheck, SHAKE_GRACE - (now - sleptAt) + 200)
            playing && sleepAt > 0 && !nearEnd -> main.postDelayed(shakeCheck, sleepAt - now - SHAKE_WINDOW + 200)
        }
    }

    /** Hẹn giờ hết: dừng đọc, báo giao diện, mở cửa sổ ngắn cho phép lắc để nghe tiếp. */
    private fun sleepFired() {
        sleepAt = 0; sleepEndOfChapter = false; sleptAt = System.currentTimeMillis()
        pauseNow(); emit("sleep", JSObject())
        updateShake()
    }

    fun onShake() { main.post {
        val now = System.currentTimeMillis()
        if (playing && sleepAt > 0 && sleepAt - now <= SHAKE_WINDOW) sleepAt += SHAKE_ADD
        else if (!playing && sleptAt > 0 && now - sleptAt < SHAKE_GRACE) { sleptAt = 0; sleepAt = now + SHAKE_ADD; play() }
        else return@post
        ShakeExtend.buzz(app)
        emit("sleepExtend", JSObject().put("left", sleepAt - now))
        updateShake()
    } }

    fun preview(text: String) { main.post {
        if (playing) pauseNow()
        mp?.pause()
        gen++
        // Báo cho giao diện khi đọc thử xong (dùng để so sánh nhiều giọng lần lượt)
        engine().speak(text, rate, gen, { main.post { emit("previewDone", JSObject()) } },
            { msg -> main.post { emitError(msg); emit("previewDone", JSObject()) } })
    } }

    fun savedPosition(id: String): Pair<Int, Int>? {
        val s = prefs.getString("pos_$id", null) ?: return null
        val p = s.split(":"); if (p.size < 2) return null
        return (p[0].toIntOrNull() ?: 0) to (p[1].toIntOrNull() ?: 0)
    }

    /** Thời điểm (ms) ghi vị trí đã lưu, 0 nếu bản cũ chưa ghi. JS dùng để so với vị trí lúc đọc chữ. */
    fun savedAt(id: String): Long =
        prefs.getString("pos_$id", null)?.split(":")?.getOrNull(2)?.toLongOrNull() ?: 0L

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
        prefs.edit().putFloat("cps_$voiceId", cps).apply()
        playing = false; gen++; waitText = false
        engine?.stop()
        try { mp?.pause() } catch (_: Exception) {}
        main.removeCallbacks(ticker)
        emitState()
        planPaused()
        updateShake()
    }

    /**
     * Máy tạo giọng chậm hơn tốc độ đọc: tạo trước cả phần (chương) đang nghe, kể cả lúc tạm dừng,
     * để lúc nghe không bị ngắt. Máy đủ nhanh chỉ cần tạo trước vài câu khi đang phát.
     */
    private fun isSlow(e: Engine) = e.rtf > SLOW_RTF

    private fun planTexts(e: Engine): List<String> {
        val s = chapters.getOrNull(ch)?.sentences ?: return emptyList()
        val slow = isSlow(e)
        // Tiết kiệm pin (máy nhanh): đưa kế hoạch dài để bộ đọc tự tạo theo đợt vài phút một lần
        val batch = !slow && PowerSaver.active()
        val limit = if (slow || batch) 800 else 6
        val out = ArrayList<String>()
        for (i in idx.coerceAtLeast(0) until s.size) { if (out.size >= limit) break; out += s[i] }
        val next = chapters.getOrNull(ch + 1)?.sentences.orEmpty()
        // Thêm vài câu đầu phần sau để sang phần mới không bị khựng (đợt tạo có thể vắt sang phần sau)
        out += next.take((if (batch) 80 else if (slow) 6 else limit - out.size).coerceAtLeast(0))
        return out
    }

    private fun planPaused() {
        val e = engine ?: return
        // Tiết kiệm pin: lúc tạm dừng không tạo trước (trừ khi đang cắm sạc)
        e.plan(if (isSlow(e) && !PowerSaver.active()) planTexts(e) else emptyList(), rate)
    }

    /** Bật/tắt tiết kiệm pin; áp dụng ngay cho kế hoạch tạo giọng hiện tại. */
    fun setPowerSaver(on: Boolean) { main.post {
        PowerSaver.set(on)
        val e = engine ?: return@post
        if (playing) e.plan(planTexts(e), rate) else planPaused()
    } }

    private fun engine(): Engine {
        val key = "$voiceId#$speaker"
        if (engine == null || key != engineKey) {
            engine?.release()
            engine = newEngine(app, voiceId, speaker)
            engine!!.setVolume(voiceVolume)
            engine!!.setPrepListener { p -> main.post { emitPrep(p) } }
            engineKey = key
        }
        return engine!!
    }

    /** Tạo bộ đọc cho một giọng. Exporter cũng dùng hàm này để có bộ đọc riêng khi xuất tệp. */
    fun newEngine(ctx: Context, voice: String, spk: Int): Engine {
        val nano = if (voice == VoiceManager.NANO_ID) VoiceManager.nanoDir(ctx) else null
        val turbo = if (voice == VoiceManager.TURBO_ID) VoiceManager.turboDir(ctx) else null
        val paths = if (voice == "system" || voice == VoiceManager.NANO_ID || voice == VoiceManager.TURBO_ID) null
            else VoiceManager.paths(ctx, voice)
        return when {
            turbo != null -> TurboEngine(ctx, turbo, spk)
            nano != null -> NanoEngine(ctx, nano, spk)
            paths != null -> SherpaEngine(ctx, paths, spk)
            else -> SystemEngine(ctx)
        }
    }

    /** Lúc bắt đầu xuất tệp: nếu đang không nghe thì trả bộ nhớ của mô hình giọng đang nạp. */
    fun dropIdleEngine() { main.post {
        if (!playing) { engine?.release(); engine = null; engineKey = "" }
    } }

    private fun speakCurrent() {
        if (!playing) return
        if (sleepAt in 1..System.currentTimeMillis()) {
            sleepFired(); return
        }
        var sents = chapters[ch].sentences ?: return waitForText()
        while (idx >= sents.size) {
            if (ch >= chapters.size - 1) {
                idx = (sents.size - 1).coerceAtLeast(0)
                pauseNow(); emit("ended", JSObject()); return
            }
            ch++; idx = 0
            if (sleepEndOfChapter) {
                emitProgress(); sleepFired(); return
            }
            sents = chapters[ch].sentences ?: return waitForText()
        }
        emitProgress()
        ensureText()
        // Chương này đã được xuất thành tệp (đúng giọng đang chọn): phát tệp, máy không phải tạo giọng
        fileFor(ch)?.let { if (playFile(it)) return }
        stopFile()
        val myGen = gen
        val text = sents[idx]
        val eng = engine()
        sentStart = android.os.SystemClock.elapsedRealtime(); sentLen = text.length + 1
        eng.speak(text, rate, myGen,
            onDone = {
                main.post {
                    if (myGen == gen && playing) { learnSpeed(); errorsInRow = 0; idx++; speakCurrent() }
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

    /* ---------------- Phát từ tệp đã xuất ---------------- */

    private var mp: MediaPlayer? = null
    private var mpPath = ""
    private var fileAudio: Exporter.ChapterAudio? = null
    /** Chương mà tệp bị lỗi khi phát: quay về đọc trực tiếp, không thử lại nữa. */
    private val badFiles = HashSet<String>()
    /** Đang phát từ tệp (giao diện hiện ghi chú nhỏ). */
    var fromFile = false; private set

    private fun fileFor(c: Int): Exporter.ChapterAudio? {
        if (bookId.isEmpty() || voiceId == "system") return null
        val sents = chapters.getOrNull(c)?.sentences ?: return null
        return try {
            Exporter.audioFor(app, bookId, c, voiceId, speaker, sents)?.takeIf { it.file.path !in badFiles }
        } catch (_: Exception) { null }
    }

    private fun playFile(fa: Exporter.ChapterAudio): Boolean {
        val myGen = gen
        try {
            var p = mp
            if (p == null || mpPath != fa.file.path) {
                p?.release()
                p = MediaPlayer()
                mp = p; mpPath = fa.file.path
                p.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                p.setDataSource(fa.file.path)
                p.prepare()
            }
            fileAudio = fa
            p.setVolume(voiceVolume, voiceVolume)
            p.setOnCompletionListener {
                main.post {
                    if (myGen != gen || !playing) return@post
                    idx = chapters.getOrNull(ch)?.sentences?.size ?: idx
                    speakCurrent()
                }
            }
            p.setOnErrorListener { _, _, _ ->
                main.post {
                    badFiles += fa.file.path; stopFile()
                    if (myGen == gen && playing) speakCurrent()
                }
                true
            }
            val at = fa.starts.getOrElse(idx) { 0 }
            if (Build.VERSION.SDK_INT >= 26) p.seekTo(at.toLong(), MediaPlayer.SEEK_CLOSEST) else p.seekTo(at)
            p.start()
            try { p.playbackParams = p.playbackParams.setSpeed(rate) } catch (_: Exception) {}
            if (!fromFile) { fromFile = true; emitFilePrep() }
            main.removeCallbacks(ticker)
            main.postDelayed(ticker, 200)
            return true
        } catch (_: Exception) {
            badFiles += fa.file.path; stopFile()
            return false
        }
    }

    /** Theo vị trí phát để tô sáng đúng câu (chỉ tiến lên). */
    private val ticker = object : Runnable {
        override fun run() {
            val p = mp ?: return
            val fa = fileAudio ?: return
            if (!playing) return
            if (sleepAt in 1..System.currentTimeMillis()) {
                sleepFired(); return
            }
            val pos = try { p.currentPosition } catch (_: Exception) { return }
            var i = idx
            while (i + 1 < fa.starts.size && fa.starts[i + 1] <= pos + 60) i++
            if (i != idx) { idx = i; emitProgress() }
            // Ngủ tới đầu câu sau (thay vì thức dậy 5 lần mỗi giây), tối đa 2 giây để hẹn giờ vẫn chính xác
            val next = fa.starts.getOrNull(i + 1)
            val wait = if (next == null) 2000L else ((next - pos - 60) / rate.coerceAtLeast(0.25f)).toLong()
            main.postDelayed(this, wait.coerceIn(50L, 2000L))
        }
    }

    private fun stopFile() {
        main.removeCallbacks(ticker)
        mp?.let { try { it.release() } catch (_: Exception) {} }
        mp = null; mpPath = ""; fileAudio = null
        if (fromFile) { fromFile = false; prep?.let { emitPrep(it) } }
    }

    private fun emitFilePrep() {
        val o = JSObject()
        o.put("buffering", false); o.put("pct", 100); o.put("ready", 0); o.put("total", 0); o.put("working", false)
        o.put("bookId", bookId); o.put("ch", ch); o.put("file", true)
        emit("prep", o)
        onChange?.invoke()
    }

    /** Xoá tệp đã xuất của cuốn đang mở: thả tệp đang phát để không phát tiếp tệp đã xoá. */
    fun onExportChanged(id: String, c: Int? = null) { main.post {
        if (id != bookId) return@post
        if (c != null && c != ch) return@post // xoá chương khác chương đang phát: không đụng tới
        badFiles.clear()
        if (mp != null) { val was = playing; stopFile(); if (was) { gen++; speakCurrent() } }
    } }

    /* ---------------- Sự kiện ---------------- */

    private fun emit(name: String, data: JSObject) { emitter?.invoke(name, data) }

    private fun emitProgress() {
        // Ghi vị trí: khi đổi chương hoặc mỗi 10 giây (và luôn ghi khi dừng, xem emitState), không ghi đĩa mỗi câu
        val now = SystemClock.elapsedRealtime()
        if (ch != lastPosCh || now - lastPosSave >= 10_000) savePos()
        if (!background || ch != lastJsCh || now - lastJsAt >= BG_EMIT_MS) emitProgressJs() else jsStale = true
        onChange?.invoke()
    }

    private fun savePos() {
        if (bookId.isEmpty()) return
        lastPosSave = SystemClock.elapsedRealtime(); lastPosCh = ch
        prefs.edit().putString("pos_$bookId", "$ch:$idx:${System.currentTimeMillis()}").apply()
    }

    private fun emitProgressJs() {
        jsStale = false; lastJsAt = SystemClock.elapsedRealtime(); lastJsCh = ch
        val o = JSObject(); o.put("ch", ch); o.put("idx", idx); o.put("bookId", bookId)
        emit("progress", o)
    }

    private fun emitState() {
        if (!playing) savePos()
        if (jsStale) emitProgressJs() // dừng / hết giờ hẹn khi đang chạy nền: báo đúng câu cuối
        Ambient.onNarration(playing)
        val o = JSObject(); o.put("playing", playing)
        emit("state", o)
        onChange?.invoke()
    }

    /** Tình trạng tạo giọng: đang chờ tạo (hiện vòng xoay), đã tạo trước bao nhiêu câu. */
    var prep: Prep? = null; private set
    private fun emitPrep(p: Prep) {
        prep = p
        val buf = p.buffering && playing
        if (!background || buf != lastJsBuffering) emitPrepJs(p)
        onChange?.invoke()
    }

    private fun emitPrepJs(p: Prep) {
        lastJsBuffering = p.buffering && playing
        val o = JSObject()
        o.put("buffering", p.buffering && playing); o.put("pct", p.waitPct)
        o.put("ready", p.ready); o.put("total", p.total); o.put("working", p.working)
        o.put("bookId", bookId); o.put("ch", ch); o.put("file", fromFile)
        emit("prep", o)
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
