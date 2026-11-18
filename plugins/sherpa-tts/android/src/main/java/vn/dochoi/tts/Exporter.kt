package vn.dochoi.tts

import android.content.BroadcastReceiver
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import android.os.SystemClock
import androidx.core.content.ContextCompat
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMuxer
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import androidx.core.content.FileProvider
import com.getcapacitor.JSObject
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.min

/**
 * Xuất sách thành tệp âm thanh (.m4a, AAC), mỗi chương một tệp, trong filesDir/exports/<sách>/.
 *
 * - Tạo giọng bằng một bộ đọc AI riêng (không dùng chung với bộ đang phát), chạy nền ưu tiên thấp
 *   trong ExportService (dịch vụ chạy nền có thông báo tiến độ).
 * - book.json ghi giọng đã dùng, các chương đã xong và thời điểm bắt đầu của từng câu (ms),
 *   nhờ đó Player phát lại tệp mà vẫn tô sáng đúng câu đang đọc.
 * - job.json giữ chữ của các chương còn phải làm: bị tắt giữa chừng thì lần mở app sau làm tiếp.
 * - Một câu đã tạo sẵn lúc nghe (thư mục cache tts-ahead) được dùng lại, không phải tạo lại.
 */
object Exporter {
    private const val BITRATE = 48_000
    private const val GAP_SEC = 0.12f

    /** Âm thanh đã xuất của một chương, Player dùng để phát. */
    class ChapterAudio(val file: File, val starts: IntArray, val durMs: Int)

    private val lock = Any()
    private val queue = ArrayDeque<String>()
    private var worker: Thread? = null
    @Volatile private var cancelId: String? = null
    @Volatile private var stopAll = false
    /** Tiến độ đang chạy, gửi cho giao diện khi hỏi danh sách. */
    @Volatile private var progress: JSObject? = null
    /** book.json đã đọc (khoá = bookId); xoá khi ghi lại. */
    private val cache = HashMap<String, JSONObject?>()

    private fun root(ctx: Context) = File(ctx.filesDir, "exports")
    private fun dirOf(ctx: Context, bookId: String) =
        File(root(ctx), bookId.replace(Regex("[^A-Za-z0-9_-]"), "_").take(80).ifEmpty { "book" })

    private fun sha1(s: String): String =
        java.security.MessageDigest.getInstance("SHA-1").digest(s.toByteArray()).joinToString("") { "%02x".format(it) }
    private fun hashOf(sents: List<String>) = sha1(sents.joinToString("\n"))

    private fun writeJson(f: File, o: JSONObject) {
        f.parentFile?.mkdirs()
        val tmp = File(f.parentFile, f.name + ".tmp")
        tmp.writeText(o.toString())
        if (!tmp.renameTo(f)) { f.delete(); tmp.renameTo(f) }
    }
    private fun readJson(f: File): JSONObject? = try { if (f.exists()) JSONObject(f.readText()) else null } catch (_: Exception) { null }

    private fun index(ctx: Context, bookId: String): JSONObject? = synchronized(lock) {
        cache.getOrPut(bookId) { readJson(File(dirOf(ctx, bookId), "book.json")) }
    }
    private fun saveIndex(ctx: Context, bookId: String, o: JSONObject) = synchronized(lock) {
        o.put("updated", System.currentTimeMillis())
        writeJson(File(dirOf(ctx, bookId), "book.json"), o)
        cache[bookId] = o
    }

    private fun emit(name: String, o: JSObject) { try { Player.emitter?.invoke(name, o) } catch (_: Exception) {} }

    /* ---------------- Dùng khi phát ---------------- */

    /**
     * Tệp đã xuất của chương [ch] nếu có, đúng giọng [voice]/[speaker] và chữ vẫn y như lúc xuất
     * (sửa từ điển cách đọc làm chữ khác đi thì quay về đọc trực tiếp).
     */
    fun audioFor(ctx: Context, bookId: String, ch: Int, voice: String, speaker: Int, sents: List<String>): ChapterAudio? {
        if (bookId.isEmpty()) return null
        val (f, st, h, dur) = synchronized(lock) {
            val ix = index(ctx, bookId) ?: return null
            if (ix.optString("voiceId") != voice || ix.optInt("speaker") != speaker) return null
            val c = ix.optJSONObject("chapters")?.optJSONObject(ch.toString()) ?: return null
            val a = c.optJSONArray("starts") ?: return null
            Quad(File(dirOf(ctx, bookId), c.optString("file")), IntArray(a.length()) { a.getInt(it) }, c.optString("hash"), c.optInt("durMs"))
        }
        if (!f.exists() || st.size != sents.size) return null
        val key = "$bookId|$ch"
        val ok = hashOk[key]?.takeIf { it.first == h && it.second == sents } != null ||
            (hashOf(sents) == h).also { if (it) hashOk[key] = h to sents }
        if (!ok) return null
        return ChapterAudio(f, st, dur)
    }
    private data class Quad(val f: File, val st: IntArray, val h: String, val dur: Int)
    private val hashOk = java.util.concurrent.ConcurrentHashMap<String, Pair<String, List<String>>>()

    /* ---------------- Lệnh từ JavaScript ---------------- */

    /**
     * Bắt đầu xuất. data: { bookId, title, author, voice, speaker, voiceName, total,
     * chapters: [{ ch, title, sentences }] } (chỉ các chương cần xuất, chữ đã qua từ điển cách đọc).
     * Đổi sang giọng khác giọng đã xuất trước đó thì các chương cũ bị xoá để cả cuốn cùng một giọng.
     */
    fun start(ctx: Context, data: JSONObject) {
        val bookId = data.optString("bookId")
        require(bookId.isNotEmpty()) { "Thiếu mã sách" }
        val voice = data.optString("voice")
        require(voice.isNotEmpty() && voice != "system") { "Hãy chọn một giọng AI để xuất tệp" }
        val speaker = data.optInt("speaker")
        val arr = data.optJSONArray("chapters") ?: JSONArray()
        require(arr.length() > 0) { "Chưa chọn chương nào" }
        val dir = dirOf(ctx, bookId)
        synchronized(lock) {
            if (worker != null && queue.firstOrNull() == bookId) throw IllegalStateException("Cuốn này đang được xuất")
            var ix = index(ctx, bookId)
            if (ix != null && (ix.optString("voiceId") != voice || ix.optInt("speaker") != speaker)) {
                dir.deleteRecursively(); cache.remove(bookId); ix = null
                Player.onExportChanged(bookId)
            }
            val o = ix ?: JSONObject().put("chapters", JSONObject()).put("created", System.currentTimeMillis())
            o.put("bookId", bookId).put("title", data.optString("title")).put("author", data.optString("author"))
                .put("voiceId", voice).put("speaker", speaker).put("voiceName", data.optString("voiceName"))
                .put("total", data.optInt("total", arr.length()))
            // Gộp với việc đang chờ (nếu có) của cuốn này
            val jobF = File(dir, "job.json")
            val old = readJson(jobF)?.optJSONArray("chapters")
            val byCh = LinkedHashMap<Int, JSONObject>()
            if (old != null) for (i in 0 until old.length()) old.getJSONObject(i).let { byCh[it.getInt("ch")] = it }
            for (i in 0 until arr.length()) arr.getJSONObject(i).let { byCh[it.getInt("ch")] = it }
            val list = JSONArray(); byCh.keys.sorted().forEach { list.put(byCh[it]) }
            writeJson(jobF, JSONObject().put("chapters", list))
            o.put("error", "")
            saveIndex(ctx, bookId, o)
            if (bookId !in queue) queue.addLast(bookId)
            if (cancelId == bookId) cancelId = null
        }
        Player.dropIdleEngine()
        ensureWorker(ctx)
    }

    /** Lần mở app sau khi bị tắt giữa chừng: làm tiếp các việc còn dở. */
    fun resumePending(ctx: Context) {
        val dirs = root(ctx).listFiles() ?: return
        var any = false
        synchronized(lock) {
            for (d in dirs) {
                if (!File(d, "job.json").exists()) continue
                val id = readJson(File(d, "book.json"))?.optString("bookId") ?: continue
                if (id.isNotEmpty() && id !in queue) { queue.addLast(id); any = true }
            }
        }
        if (any) ensureWorker(ctx)
    }

    fun cancel(ctx: Context, bookId: String?) {
        synchronized(lock) {
            if (bookId == null) { stopAll = true; queue.toList().forEach { File(dirOf(ctx, it), "job.json").delete() } }
            else {
                File(dirOf(ctx, bookId), "job.json").delete()
                if (queue.firstOrNull() == bookId && worker != null) cancelId = bookId else queue.remove(bookId)
            }
        }
        wakeWaiter()
    }

    /** Dịch vụ nền bị Android dừng (hết thời gian cho phép): dừng tạm, lần sau mở app làm tiếp. */
    fun pauseAll() { synchronized(lock) { stopAll = true }; wakeWaiter() }

    /** Xoá cả cuốn (ch = null) hoặc một chương. */
    fun delete(ctx: Context, bookId: String, ch: Int?) {
        if (ch == null) cancel(ctx, bookId)
        Player.onExportChanged(bookId, ch)
        synchronized(lock) {
            val dir = dirOf(ctx, bookId)
            if (ch == null) { dir.deleteRecursively(); cache.remove(bookId); hashOk.keys.removeAll { it.startsWith("$bookId|") }; return }
            val ix = index(ctx, bookId) ?: return
            val c = ix.optJSONObject("chapters")?.optJSONObject(ch.toString())
            if (c != null) { File(dir, c.optString("file")).delete(); ix.getJSONObject("chapters").remove(ch.toString()) }
            if (ix.getJSONObject("chapters").length() == 0 && !File(dir, "job.json").exists()) { dir.deleteRecursively(); cache.remove(bookId) }
            else saveIndex(ctx, bookId, ix)
        }
    }

    /* ---------------- Giới hạn dung lượng ---------------- */

    /** Luôn chừa lại chừng này chỗ trống cho máy. */
    private const val MIN_FREE = 500L * 1024 * 1024
    private const val BYTES_PER_CHAR = 6000.0 / 13 // AAC 48 kbps, khoảng 13 ký tự mỗi giây
    private fun prefs(ctx: Context) = ctx.getSharedPreferences("doc_ho", Context.MODE_PRIVATE)

    /** Giới hạn tổng dung lượng tệp nghe (MB); 0 = không giới hạn. Mặc định 4 GB. */
    fun limitMb(ctx: Context): Long = prefs(ctx).getLong("exportLimitMb", 4096L)
    fun setLimitMb(ctx: Context, mb: Long) {
        prefs(ctx).edit().putLong("exportLimitMb", mb.coerceAtLeast(0L)).apply()
        makeRoom(ctx, 0L)
    }

    private fun usedBytes(ctx: Context): Long {
        var n = 0L
        for (d in root(ctx).listFiles() ?: emptyArray()) {
            if (!d.isDirectory || d.name.startsWith("_")) continue
            for (f in d.listFiles() ?: emptyArray()) if (f.name.endsWith(".m4a")) n += f.length()
        }
        return n
    }

    /**
     * Giữ tổng dung lượng (cộng thêm [extra] sắp ghi) trong giới hạn: xoá các chương đã nghe xong
     * (nằm trước vị trí đang nghe của cuốn đó), tệp cũ nhất trước. Chương chưa nghe không bị xoá.
     * Trả về false nếu vẫn vượt giới hạn.
     */
    private fun makeRoom(ctx: Context, extra: Long): Boolean {
        val limit = limitMb(ctx) * 1024 * 1024
        if (limit <= 0) return true
        var used = usedBytes(ctx)
        if (used + extra <= limit) return true
        val olds = ArrayList<Triple<String, Int, File>>()
        for (d in root(ctx).listFiles() ?: emptyArray()) {
            if (!d.isDirectory || d.name.startsWith("_")) continue
            val ix = readJson(File(d, "book.json")) ?: continue
            val id = ix.optString("bookId")
            if (id.isEmpty()) continue
            val pos = (try { Player.savedPosition(id)?.first } catch (_: Exception) { null }) ?: continue
            val chs = ix.optJSONObject("chapters") ?: continue
            for (k in chs.keys()) {
                val c = k.toIntOrNull() ?: continue
                if (c < pos) olds += Triple(id, c, File(d, chs.getJSONObject(k).optString("file")))
            }
        }
        olds.sortBy { it.third.lastModified() }
        for ((id, c, f) in olds) {
            if (used + extra <= limit) break
            val len = f.length()
            delete(ctx, id, c)
            used -= len
        }
        return used + extra <= limit
    }

    private fun gb(mb: Long) = if (mb % 1024 == 0L) "${mb / 1024} GB" else "$mb MB"

    /** Danh sách sách đã xuất (kể cả đang xuất) cho thẻ "Tệp nghe". */
    fun list(ctx: Context): JSObject {
        val items = JSONArray()
        var bytes = 0L
        val dirs = root(ctx).listFiles()?.sortedByDescending { it.lastModified() } ?: emptyList()
        for (d in dirs) {
            val ix = readJson(File(d, "book.json")) ?: continue
            val chs = ix.optJSONObject("chapters") ?: JSONObject()
            val out = JSONArray()
            var b = 0L; var dur = 0L
            val keys = chs.keys().asSequence().mapNotNull { it.toIntOrNull() }.sorted().toList()
            for (k in keys) {
                val c = chs.getJSONObject(k.toString())
                val f = File(d, c.optString("file"))
                if (!f.exists()) continue
                b += f.length(); dur += c.optLong("durMs")
                out.put(JSONObject().put("ch", k).put("title", c.optString("title")).put("durMs", c.optLong("durMs")).put("bytes", f.length()))
            }
            val pend = JSONArray()
            readJson(File(d, "job.json"))?.optJSONArray("chapters")?.let { a -> for (i in 0 until a.length()) pend.put(a.getJSONObject(i).getInt("ch")) }
            if (out.length() == 0 && pend.length() == 0) continue
            bytes += b
            items.put(JSONObject().put("bookId", ix.optString("bookId")).put("title", ix.optString("title"))
                .put("author", ix.optString("author")).put("voiceId", ix.optString("voiceId"))
                .put("speaker", ix.optInt("speaker")).put("voiceName", ix.optString("voiceName"))
                .put("total", ix.optInt("total")).put("chapters", out).put("pending", pend)
                .put("bytes", b).put("durMs", dur).put("updated", ix.optLong("updated")).put("error", ix.optString("error")))
        }
        val r = JSObject()
        r.put("items", items); r.put("bytes", bytes)
        progress?.let { r.put("running", it) }
        r.put("freeBytes", ctx.filesDir.usableSpace)
        r.put("limitMb", limitMb(ctx))
        return r
    }

    /* ---------------- Gộp, chia sẻ, lưu ra máy ---------------- */

    private fun safeName(s: String) = s.replace(Regex("[\\\\/:*?\"<>|\\n\\r\\t]+"), " ").trim().take(80).ifEmpty { "Sach" }

    /**
     * Tệp gửi đi: một chương, hoặc cả cuốn gộp thành một tệp (ghép các tệp chương, không mã hoá lại).
     * Tệp nằm trong exports/_out/ và mang tên sách để app nhận (Zalo…) hiện tên dễ hiểu.
     */
    fun outFile(ctx: Context, bookId: String, ch: Int?): File {
        val ix = index(ctx, bookId) ?: throw IllegalStateException("Cuốn này chưa được xuất")
        val dir = dirOf(ctx, bookId)
        val chs = ix.optJSONObject("chapters") ?: JSONObject()
        val keys = chs.keys().asSequence().mapNotNull { it.toIntOrNull() }.sorted()
            .filter { ch == null || it == ch }.filter { File(dir, chs.getJSONObject(it.toString()).optString("file")).exists() }.toList()
        if (keys.isEmpty()) throw IllegalStateException("Chưa có chương nào xuất xong")
        val out = File(root(ctx), "_out").apply { deleteRecursively(); mkdirs() }
        val title = safeName(ix.optString("title"))
        if (keys.size == 1) {
            val c = chs.getJSONObject(keys[0].toString())
            val name = if (ch == null && ix.optInt("total") <= 1) title else "$title - ${safeName(c.optString("title")).ifEmpty { "Phần ${keys[0] + 1}" }}"
            return File(dir, c.optString("file")).copyTo(File(out, "$name.m4a"), true)
        }
        val full = File(out, "$title.m4a")
        concat(keys.map { File(dir, chs.getJSONObject(it.toString()).optString("file")) }, full)
        return full
    }

    /** Ghép nhiều tệp m4a cùng cấu hình mã hoá thành một tệp (chép từng gói dữ liệu, cộng dồn thời gian). */
    private fun concat(parts: List<File>, dst: File) {
        val tmp = File(dst.parentFile, dst.name + ".tmp")
        val mux = MediaMuxer(tmp.path, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
        var track = -1
        var base = 0L
        val buf = ByteBuffer.allocate(256 * 1024)
        val info = MediaCodec.BufferInfo()
        try {
            for (p in parts) {
                val ex = MediaExtractor()
                ex.setDataSource(p.path)
                ex.selectTrack(0)
                if (track < 0) { track = mux.addTrack(ex.getTrackFormat(0)); mux.start() }
                var last = 0L
                while (true) {
                    buf.clear()
                    val n = ex.readSampleData(buf, 0)
                    if (n < 0) break
                    buf.position(0); buf.limit(n)
                    info.set(0, n, base + ex.sampleTime, MediaCodec.BUFFER_FLAG_KEY_FRAME)
                    last = ex.sampleTime
                    mux.writeSampleData(track, buf, info)
                    ex.advance()
                }
                ex.release()
                base += last + 23_000 // + khoảng một khung AAC
            }
            mux.stop()
        } finally { try { mux.release() } catch (_: Exception) {} }
        if (!tmp.renameTo(dst)) { dst.delete(); tmp.renameTo(dst) }
    }

    fun shareIntent(ctx: Context, bookId: String, ch: Int?): Intent {
        val f = outFile(ctx, bookId, ch)
        val uri = FileProvider.getUriForFile(ctx, ctx.packageName + ".exports", f)
        val send = Intent(Intent.ACTION_SEND).setType("audio/mp4").putExtra(Intent.EXTRA_STREAM, uri)
            .putExtra(Intent.EXTRA_TITLE, f.nameWithoutExtension)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        return Intent.createChooser(send, "Gửi tệp nghe").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }

    /** Lưu vào thư mục Nhạc của máy (Music/AudioBook) để app nghe nhạc khác cũng mở được. */
    fun saveToMusic(ctx: Context, bookId: String, ch: Int?): String {
        if (Build.VERSION.SDK_INT < 29) throw IllegalStateException("Android quá cũ để lưu thẳng vào thư mục Nhạc. Hãy dùng nút Chia sẻ.")
        val f = outFile(ctx, bookId, ch)
        val cr = ctx.contentResolver
        val v = ContentValues().apply {
            put(MediaStore.Audio.Media.DISPLAY_NAME, f.name)
            put(MediaStore.Audio.Media.MIME_TYPE, "audio/mp4")
            put(MediaStore.Audio.Media.RELATIVE_PATH, Environment.DIRECTORY_MUSIC + "/AudioBook")
            put(MediaStore.Audio.Media.TITLE, f.nameWithoutExtension)
            put(MediaStore.Audio.Media.ALBUM, index(ctx, bookId)?.optString("title") ?: "")
            put(MediaStore.Audio.Media.ARTIST, index(ctx, bookId)?.optString("author") ?: "")
            put(MediaStore.Audio.Media.IS_PENDING, 1)
        }
        val uri: Uri = cr.insert(MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), v)
            ?: throw IllegalStateException("Không ghi được vào thư mục Nhạc")
        try {
            cr.openOutputStream(uri)!!.use { o -> f.inputStream().use { it.copyTo(o) } }
            cr.update(uri, ContentValues().apply { put(MediaStore.Audio.Media.IS_PENDING, 0) }, null, null)
        } catch (e: Exception) { cr.delete(uri, null, null); throw e }
        f.delete()
        return Environment.DIRECTORY_MUSIC + "/AudioBook/" + f.name
    }

    /* ---------------- Giữ pin ---------------- */
    // Tạo giọng AI dùng hết sức CPU hàng giờ liền: xuất 10 chương lúc không cắm sạc có thể làm cạn pin qua đêm.
    // Nên mặc định chỉ xuất khi máy đang cắm sạc; rút sạc thì tạm dừng (thả wakelock để máy ngủ),
    // cắm lại thì làm tiếp. Tắt tuỳ chọn này thì vẫn luôn dừng khi pin còn dưới LOW_BATTERY %.

    private const val LOW_BATTERY = 30
    private val waitLock = Object()
    /** Đang chờ cắm sạc (ExportService không giữ wakelock lúc này). */
    @Volatile var waiting = false; private set
    private var powerRx: BroadcastReceiver? = null
    @Volatile private var powerAt = 0L
    @Volatile private var powerCache = Pair(true, 100)

    fun chargeOnly(ctx: Context): Boolean = prefs(ctx).getBoolean("exportChargeOnly", true)
    fun setChargeOnly(ctx: Context, v: Boolean) {
        prefs(ctx).edit().putBoolean("exportChargeOnly", v).apply()
        powerAt = 0L; wakeWaiter()
    }

    private fun wakeWaiter() { synchronized(waitLock) { waitLock.notifyAll() } }

    /**
     * (đang cắm sạc, % pin), hỏi hệ thống tối đa mỗi 15 giây. Dùng "đang cắm" chứ không phải "đang sạc":
     * máy Samsung bật "Bảo vệ pin" ngừng sạc ở 85% nhưng vẫn đang cắm, vẫn được xuất.
     */
    private fun power(ctx: Context): Pair<Boolean, Int> {
        val now = SystemClock.elapsedRealtime()
        if (powerAt != 0L && now - powerAt < 15_000) return powerCache
        powerAt = now
        powerCache = try {
            val i = ctx.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
            val plugged = (i?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0) != 0
            val lv = i?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
            val sc = i?.getIntExtra(BatteryManager.EXTRA_SCALE, -1) ?: -1
            Pair(plugged, if (lv >= 0 && sc > 0) lv * 100 / sc else 100)
        } catch (_: Exception) { Pair(true, 100) }
        return powerCache
    }

    /** Lý do phải tạm dừng: "charge" (chờ cắm sạc), "low" (pin yếu), "" = được xuất. */
    private fun waitReason(ctx: Context): String {
        val (plugged, pct) = power(ctx)
        return when {
            plugged -> ""
            chargeOnly(ctx) -> "charge"
            pct <= LOW_BATTERY -> "low"
            else -> ""
        }
    }

    /** Trạng thái pin cho giao diện. */
    fun powerInfo(ctx: Context): JSObject {
        val (plugged, pct) = power(ctx)
        val o = JSObject()
        o.put("exportCharge", chargeOnly(ctx)); o.put("plugged", plugged); o.put("battery", pct)
        return o
    }

    private fun listenPower(ctx: Context, on: Boolean) {
        val app = ctx.applicationContext
        if (on && powerRx == null) {
            powerRx = object : BroadcastReceiver() {
                override fun onReceive(c: Context, i: Intent) {
                    powerAt = 0L
                    // Giữ CPU thức ngay để luồng xuất kịp chạy tiếp
                    if (i.action == Intent.ACTION_POWER_CONNECTED) ExportService.hold(true)
                    wakeWaiter()
                }
            }
            val f = IntentFilter().apply { addAction(Intent.ACTION_POWER_CONNECTED); addAction(Intent.ACTION_POWER_DISCONNECTED) }
            try { ContextCompat.registerReceiver(app, powerRx, f, ContextCompat.RECEIVER_NOT_EXPORTED) } catch (_: Exception) { powerRx = null }
        } else if (!on && powerRx != null) {
            try { app.unregisterReceiver(powerRx) } catch (_: Exception) {}
            powerRx = null
        }
    }

    /**
     * Gọi trước mỗi câu. Không được xuất (rút sạc / pin yếu) thì thả wakelock và chờ tới khi cắm sạc.
     * Trả false nếu bị huỷ hoặc dừng trong lúc chờ.
     */
    private fun awaitPower(ctx: Context, bookId: String): Boolean {
        var why = waitReason(ctx)
        if (why.isEmpty()) return true
        listenPower(ctx, true)
        waiting = true
        try {
            while (why.isNotEmpty()) {
                if (stopAll || cancelId == bookId) return false
                ExportService.hold(false)
                val o = try { JSObject(progress?.toString() ?: "{}") } catch (_: Exception) { JSObject() }
                o.put("state", "running"); o.put("bookId", bookId); o.put("wait", why); o.remove("etaSec")
                progress = o
                emit("export", o); ExportService.update(ctx, o, true)
                synchronized(waitLock) { waitLock.wait(10 * 60_000L) }
                powerAt = 0L
                why = waitReason(ctx)
            }
        } finally {
            waiting = false
            listenPower(ctx, false)
            ExportService.hold(true)
        }
        return !(stopAll || cancelId == bookId)
    }

    /* ---------------- Luồng xuất ---------------- */

    private fun ensureWorker(ctx: Context) {
        synchronized(lock) {
            if (worker != null) return
            stopAll = false
            worker = Thread({ runQueue(ctx.applicationContext) }, "doc-ho-export").apply {
                priority = Thread.MIN_PRIORITY; start()
            }
        }
        ExportService.start(ctx)
    }

    private fun runQueue(ctx: Context) {
        var lastTitle = ""; var lastErr = ""; var count = 0
        try {
            while (true) {
                val id = synchronized(lock) { if (stopAll) null else queue.firstOrNull() } ?: break
                try { if (runBook(ctx, id)) { count++; lastTitle = index(ctx, id)?.optString("title") ?: "" } }
                catch (e: Throwable) {
                    lastErr = e.message ?: e.javaClass.simpleName
                    index(ctx, id)?.let { saveIndex(ctx, id, it.put("error", lastErr)) }
                    val o = JSObject(); o.put("bookId", id); o.put("state", "error"); o.put("message", lastErr)
                    emit("export", o)
                }
                synchronized(lock) { queue.remove(id); if (cancelId == id) cancelId = null }
            }
        } finally {
            progress = null
            synchronized(lock) { worker = null }
            val o = JSObject(); o.put("state", "idle"); emit("export", o)
            ExportService.finish(ctx, count, lastTitle, lastErr)
        }
    }

    /** Xuất các chương còn chờ của một cuốn. Trả về true nếu xong hết (không bị huỷ / dừng). */
    private fun runBook(ctx: Context, bookId: String): Boolean {
        val dir = dirOf(ctx, bookId)
        val job = readJson(File(dir, "job.json")) ?: return false
        val arr = job.optJSONArray("chapters") ?: return false
        val ix = index(ctx, bookId) ?: return false
        val todo = (0 until arr.length()).map { arr.getJSONObject(it) }
        val totalSents = todo.sumOf { it.optJSONArray("sentences")?.length() ?: 0 }.coerceAtLeast(1)
        var doneSents = 0
        var t0 = System.currentTimeMillis()
        val engine = Player.newEngine(ctx, ix.optString("voiceId"), ix.optInt("speaker")) as? PcmEngine
            ?: throw IllegalStateException("Giọng này chưa cài hoặc không xuất tệp được")
        try {
            for ((n, c) in todo.withIndex()) {
                val ch = c.getInt("ch")
                val sa = c.optJSONArray("sentences") ?: JSONArray()
                val sents = (0 until sa.length()).map { sa.getString(it) }
                // Chỗ trống và giới hạn dung lượng: kiểm tra trước mỗi chương
                val need = (sents.sumOf { it.length } * BYTES_PER_CHAR).toLong()
                if (ctx.filesDir.usableSpace - need < MIN_FREE)
                    throw IllegalStateException("Máy sắp hết chỗ trống. Hãy xoá bớt tệp rồi xuất tiếp.")
                if (!makeRoom(ctx, need))
                    throw IllegalStateException("Tệp nghe đã đạt giới hạn ${gb(limitMb(ctx))}. Hãy xoá bớt tệp hoặc tăng giới hạn ở thẻ Tệp nghe.")
                val res = renderChapter(engine, File(dir, "$ch.m4a"), sents) { i ->
                    if (stopAll || cancelId == bookId) return@renderChapter false
                    val w0 = System.currentTimeMillis()
                    if (!awaitPower(ctx, bookId)) return@renderChapter false
                    t0 += System.currentTimeMillis() - w0 // thời gian chờ sạc không tính vào ước lượng
                    val done = doneSents + i
                    val el = (System.currentTimeMillis() - t0) / 1000.0
                    val o = JSObject()
                    o.put("state", "running"); o.put("bookId", bookId); o.put("title", ix.optString("title"))
                    o.put("ch", ch); o.put("chTitle", c.optString("title")); o.put("sent", i); o.put("sents", sents.size)
                    o.put("chDone", n); o.put("chTotal", todo.size)
                    o.put("pct", (done * 100 / totalSents).coerceIn(0, 100))
                    if (done > 3 && el > 5) o.put("etaSec", ((totalSents - done) * el / done).toLong())
                    progress = o
                    if (i % 3 == 0 || i == sents.size) { emit("export", o); ExportService.update(ctx, o) }
                    true
                } ?: return false
                doneSents += sents.size
                synchronized(lock) {
                    if (cancelId == bookId) return false // xoá cả cuốn trong lúc đang làm
                    val chs = ix.getJSONObject("chapters")
                    val st = JSONArray(); res.starts.forEach { st.put(it) }
                    chs.put(ch.toString(), JSONObject().put("file", "$ch.m4a").put("title", c.optString("title"))
                        .put("durMs", res.durMs).put("hash", hashOf(sents)).put("starts", st))
                    hashOk.remove("$bookId|$ch")
                    saveIndex(ctx, bookId, ix)
                    // Ghi lại phần còn chờ để lỡ bị tắt thì không làm lại chương đã xong
                    val rest = JSONArray(); todo.drop(n + 1).forEach { rest.put(it) }
                    val jf = File(dir, "job.json")
                    if (jf.exists()) writeJson(jf, JSONObject().put("chapters", rest))
                }
                val o = JSObject(); o.put("state", "chapter"); o.put("bookId", bookId); o.put("ch", ch)
                emit("export", o)
            }
            File(dir, "job.json").delete()
            val o = JSObject(); o.put("state", "done"); o.put("bookId", bookId); o.put("title", ix.optString("title"))
            emit("export", o)
            return true
        } finally {
            engine.release()
        }
    }

    /**
     * Tạo và mã hoá một chương. onSentence(i) gọi trước mỗi câu (i = số câu đã xong); trả false để dừng.
     * Trả về null nếu bị dừng giữa chừng.
     */
    private fun renderChapter(engine: PcmEngine, dst: File, sents: List<String>, onSentence: (Int) -> Boolean): ChapterAudio? {
        val tmp = File(dst.parentFile, dst.name + ".part")
        tmp.parentFile?.mkdirs(); tmp.delete()
        var w: AacWriter? = null
        var sr = 0
        var written = 0L
        val starts = IntArray(sents.size)
        var errors = 0
        var ok = false
        try {
            for ((i, text) in sents.withIndex()) {
                if (!onSentence(i)) return null
                starts[i] = if (sr > 0) (written * 1000 / sr).toInt() else 0
                val a = try { engine.render(text, 1f) } catch (e: Throwable) {
                    val cause = if (e is java.util.concurrent.ExecutionException) e.cause ?: e else e
                    if (++errors > 5) throw IllegalStateException("Giọng AI lỗi: " + (cause.message ?: cause.javaClass.simpleName))
                    null
                } ?: continue
                if (a.samples.isEmpty() || a.sampleRate <= 0) continue
                if (w == null) { sr = a.sampleRate; w = AacWriter(tmp, sr, BITRATE); starts[i] = 0 }
                if (a.sampleRate != sr) continue // không xảy ra với cùng một giọng
                w.write(a.samples)
                w.silence((sr * GAP_SEC).toInt())
                written += a.samples.size + (sr * GAP_SEC).toInt()
            }
            onSentence(sents.size)
            if (w == null) { // chương không có chữ đọc được: tệp im lặng ngắn
                sr = 24000; w = AacWriter(tmp, sr, BITRATE); w.silence(sr / 2); written = (sr / 2).toLong()
            }
            w.finish(); w = null
            dst.delete()
            if (!tmp.renameTo(dst)) throw IllegalStateException("Không ghi được tệp")
            ok = true
            return ChapterAudio(dst, starts, (written * 1000 / sr).toInt())
        } finally {
            w?.abort()
            if (!ok) tmp.delete()
        }
    }
}

/** Mã hoá PCM mono thành AAC-LC trong vỏ MP4 (.m4a) bằng bộ mã hoá có sẵn của Android. */
class AacWriter(file: File, private val sampleRate: Int, bitrate: Int) {
    private val codec = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC)
    private val muxer = MediaMuxer(file.path, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
    private val info = MediaCodec.BufferInfo()
    private var track = -1
    private var started = false
    private var fed = 0L
    private val chunk = ShortArray(4096)

    init {
        val f = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, sampleRate, 1)
        f.setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC)
        f.setInteger(MediaFormat.KEY_BIT_RATE, bitrate)
        f.setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 16384)
        codec.configure(f, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
        codec.start()
    }

    fun write(s: FloatArray) {
        var off = 0
        while (off < s.size) {
            val n = min(chunk.size, s.size - off)
            for (k in 0 until n) chunk[k] = (s[off + k].coerceIn(-1f, 1f) * 32767f).toInt().toShort()
            feed(chunk, n); off += n
        }
    }

    fun silence(samples: Int) {
        java.util.Arrays.fill(chunk, 0)
        var left = samples
        while (left > 0) { val n = min(chunk.size, left); feed(chunk, n); left -= n }
    }

    private fun feed(pcm: ShortArray, n: Int) {
        var off = 0
        while (off < n) {
            val i = codec.dequeueInputBuffer(10_000)
            if (i >= 0) {
                val buf = codec.getInputBuffer(i)!!
                buf.clear()
                val cnt = min(n - off, buf.remaining() / 2)
                buf.order(ByteOrder.LITTLE_ENDIAN).asShortBuffer().put(pcm, off, cnt)
                codec.queueInputBuffer(i, 0, cnt * 2, fed * 1_000_000L / sampleRate, 0)
                fed += cnt; off += cnt
            }
            drain(false)
        }
    }

    fun finish() {
        var tries = 0
        while (tries++ < 500) {
            val i = codec.dequeueInputBuffer(10_000)
            if (i >= 0) { codec.queueInputBuffer(i, 0, 0, fed * 1_000_000L / sampleRate, MediaCodec.BUFFER_FLAG_END_OF_STREAM); break }
            drain(false)
        }
        drain(true)
        codec.stop(); codec.release()
        if (started) muxer.stop()
        muxer.release()
    }

    fun abort() {
        try { codec.release() } catch (_: Exception) {}
        try { muxer.release() } catch (_: Exception) {}
    }

    private fun drain(end: Boolean) {
        var idle = 0
        while (true) {
            val o = codec.dequeueOutputBuffer(info, if (end) 10_000 else 0)
            when {
                o == MediaCodec.INFO_TRY_AGAIN_LATER -> { if (!end || ++idle > 300) return }
                o == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
                    track = muxer.addTrack(codec.outputFormat); muxer.start(); started = true
                }
                o >= 0 -> {
                    val b = codec.getOutputBuffer(o)!!
                    if (info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG != 0) info.size = 0
                    if (info.size > 0 && started) {
                        b.position(info.offset); b.limit(info.offset + info.size)
                        muxer.writeSampleData(track, b, info)
                    }
                    codec.releaseOutputBuffer(o, false)
                    if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) return
                }
            }
        }
    }
}
