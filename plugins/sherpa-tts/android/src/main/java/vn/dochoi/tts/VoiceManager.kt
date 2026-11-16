package vn.dochoi.tts

import android.content.Context
import org.apache.commons.compress.archivers.tar.TarArchiveInputStream
import org.apache.commons.compress.compressors.bzip2.BZip2CompressorInputStream
import java.io.BufferedInputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import kotlin.math.min

/**
 * Đường dẫn tới 2 thành phần của một giọng Piper.
 * (Thư mục espeak-ng-data trong gói giọng không còn được sherpa-onnx 2.x dùng tới;
 * dữ liệu phát âm dùng chung nằm ở files/espeak-ng-data, xem Phonemizer.kt.)
 */
data class VoicePaths(val model: String, val tokens: String)

data class VoiceInfo(
    val id: String,          // trùng tên gói trên GitHub của sherpa-onnx
    val name: String,
    val desc: String,
    val speakers: Int = 1,
    val kind: String = "piper",                     // "piper" (sherpa-onnx) hoặc "nano" (VieNeu-TTS v3 Nano)
    val speakerNames: List<String> = emptyList(),   // tên từng người đọc, nếu có
    val downloadMb: Int = 0                         // dung lượng phải tải (để báo trước cho người dùng)
)

/**
 * Một tệp của gói giọng nhiều tệp: tên lưu trong máy, đường tải, dung lượng ước chừng (byte).
 * Tệp được coi là đã tải đủ khi lớn hơn một nửa con số này, nên với tệp nhỏ phải ghi số thấp hơn thực tế
 * (config.json thật chỉ vài KB: ghi quá cao thì tải xong vẫn bị báo "thiếu tệp").
 */
class VoiceFile(val name: String, val url: String, val approx: Long)

/**
 * Quản lý giọng AI: danh sách, tải về, giải nén, xoá.
 * Giọng được lưu trong bộ nhớ riêng của app: /data/data/vn.dochoi.app/files/voices/<id>/
 * Muốn thêm giọng mới: thêm một dòng vào CATALOG với id là tên gói trong
 * https://github.com/k2-fsa/sherpa-onnx/releases/tag/tts-models
 */
object VoiceManager {
    const val NANO_ID = "vieneu-v3-nano"
    const val TURBO_ID = "vieneu-v3-turbo"
    private const val TURBO_HF = "https://huggingface.co/pnnbao-ump/VieNeu-TTS-v3-Turbo/resolve/main/onnx_int8/"
    private const val MOSS_HF = "https://huggingface.co/OpenMOSS-Team/MOSS-Audio-Tokenizer-Nano-ONNX/resolve/main/"
    private const val DICT = "sea_g2p.bin"
    private const val NANO_HF = "https://huggingface.co/pnnbao-ump/VieNeu-TTS-v3-Nano/resolve/main/"
    // Từ điển phát âm của sea-g2p: lấy đúng commit mà libseag2p_jni.so được build (xem native/seag2p/Cargo.toml)
    private const val SEA_G2P_DICT =
        "https://raw.githubusercontent.com/pnnbao97/sea-g2p/e825173f235d08ea19315b2b279fb11153b44cea/python/sea_g2p/sea_g2p.bin"

    /**
     * Giọng đang được bật cho người dùng: giọng có sẵn của Android, Thục Đoan bản Nano (nhanh) và
     * bộ giọng Turbo (chất lượng cao). Các giọng Piper tạm ẩn; muốn bật lại, thêm id của chúng vào đây.
     */
    private val VISIBLE: Set<String> = setOf(NANO_ID, TURBO_ID)

    /** Danh sách giọng hiện cho người dùng. */
    val CATALOG: List<VoiceInfo> get() = ALL.filter { it.id in VISIBLE }

    fun isVisible(id: String) = id in VISIBLE

    /** Xoá tệp của các giọng đang bị ẩn (người dùng không còn nút nào để xoá chúng). Chạy ở luồng nền. */
    fun purgeHidden(ctx: Context) {
        root(ctx).listFiles()?.forEach { d -> if (d.isDirectory && d.name !in VISIBLE) d.deleteRecursively() }
    }

    private val ALL = listOf(
        VoiceInfo(
            "vits-piper-vi_VN-vais1000-medium", "VAIS 1000",
            "Chất lượng vừa, tự nhiên nhất trong ba giọng. Cần máy khá một chút."
        ),
        VoiceInfo(
            "vits-piper-vi_VN-25hours_single-low", "25 Hours",
            "Nhẹ, tạo giọng nhanh, hợp với máy cấu hình thấp."
        ),
        VoiceInfo(
            "vits-piper-vi_VN-vivos-x_low", "VIVOS",
            "Rất nhẹ, có 65 người đọc khác nhau để chọn.", speakers = 65
        ),
        VoiceInfo(
            NANO_ID, "Thục Đoan · bản Nhanh (Nano)",
            "Giọng nữ miền Nam, kể chuyện (VieNeu-TTS Nano). Đọc ngay từng câu, hợp với mọi máy khá. " +
                "Tự đọc số, ngày tháng và từ tiếng Anh. Tải khoảng 345 MB.",
            // Tệp giọng đóng sẵn còn có Adam (1) và Ái Hân (2); hiện chỉ bật Thục Đoan (0)
            speakers = 1, kind = "nano", downloadMb = 345
        ),
        VoiceInfo(
            TURBO_ID, "Giọng chất lượng cao (Turbo)",
            "25 giọng VieNeu-TTS Turbo, âm thanh 48 kHz, tự nhiên và trong hơn bản Nhanh; chỉnh được mức diễn cảm, " +
                "hiểu tiếng cười / thở dài. Cần máy mạnh. Tải khoảng 210 MB (thêm 63 MB nếu chưa có bản Nhanh).",
            speakers = 25, kind = "turbo", downloadMb = 210,
            // Thứ tự khớp assets/vieneu-turbo-voices.json (Thục Đoan đầu tiên, rồi giọng miền Nam, Trung, Bắc)
            speakerNames = listOf(
            "Thục Đoan (nữ miền Nam, kể chuyện)",
            "Thùy Dung (nữ miền Nam, tin tức)",
            "Thái Sơn (nam miền Nam, kể chuyện)",
            "Minh Triết (nam miền Nam, tin tức)",
            "Mỹ Duyên (nữ miền Nam, đọc truyện)",
            "Đức Trí (nam miền Nam, đọc truyện)",
            "Kim Thanh (nữ miền Nam, đọc truyện)",
            "Adam (nam miền Nam, tự nhiên)",
            "Quang Sơn (nam miền Trung, tự nhiên)",
            "Ngọc Trân (nữ miền Trung, tự nhiên)",
            "Adam bựa (nam miền Bắc, tự nhiên)",
            "Trúc Ly (nữ miền Bắc, tự nhiên)",
            "Thiện Minh (nam miền Bắc, kể chuyện)",
            "Mai Anh (nữ miền Bắc, tin tức)",
            "Hải Đăng (nam miền Bắc, tự nhiên)",
            "Thiền Tâm Đức (nam miền Bắc, kể chuyện)",
            "Ngọc Huyền (nữ miền Bắc, tự nhiên)",
            "Minh Đức (nam miền Bắc, tin tức)",
            "Phạm Tuyên (nam miền Bắc, tự nhiên)",
            "Xuân Vĩnh (nam miền Bắc, tự nhiên)",
            "Thanh Bình (nam miền Bắc, kể chuyện)",
            "Ngọc Linh (nữ miền Bắc, kể chuyện)",
            "Đoan Trang (nữ miền Bắc, tự nhiên)",
            "Quỳnh Anh (nữ miền Bắc, đọc truyện)",
            "Quốc Tuấn (nam miền Bắc, tự nhiên)"
            )
        )
    )

    private val TURBO_FILES = listOf(
        VoiceFile("config.json", TURBO_HF + "config.json", 1_000),
        VoiceFile("tokenizer.json", TURBO_HF + "tokenizer.json", 10_000),
        VoiceFile("vieneu_prefill.onnx", TURBO_HF + "vieneu_prefill.onnx", 1_090_823),
        VoiceFile("vieneu_decode_step.onnx", TURBO_HF + "vieneu_decode_step.onnx", 1_062_040),
        VoiceFile("vieneu_acoustic_cached.onnx", TURBO_HF + "vieneu_acoustic_cached.onnx", 7_207_223),
        VoiceFile("moss_audio_tokenizer_decode_full.onnx", MOSS_HF + "moss_audio_tokenizer_decode_full.onnx", 681_902),
        VoiceFile("moss_audio_tokenizer_decode_shared.data", MOSS_HF + "moss_audio_tokenizer_decode_shared.data", 44_198_912),
        VoiceFile("vieneu_v3_heads.npz", TURBO_HF + "vieneu_v3_heads.npz", 52_219_622),
        VoiceFile("vieneu_backbone_shared.data", TURBO_HF + "vieneu_backbone_shared.data", 103_891_968)
    )
    private val DICT_FILE = VoiceFile(DICT, SEA_G2P_DICT, 62_830_000)

    /** Từ điển phát âm dùng chung cho Nano và Turbo: tìm trong thư mục Turbo trước, rồi Nano. */
    private fun dictOk(f: File) = f.length() > DICT_FILE.approx / 2
    fun turboDict(ctx: Context): File =
        listOf(File(File(root(ctx), TURBO_ID), DICT), File(File(root(ctx), NANO_ID), DICT)).firstOrNull { dictOk(it) }
            ?: File(File(root(ctx), TURBO_ID), DICT)

    /** Thư mục giọng Turbo nếu đã tải đủ tệp (kể cả từ điển dùng chung), ngược lại null. */
    fun turboDir(ctx: Context): File? {
        val d = File(root(ctx), TURBO_ID)
        return if (TURBO_FILES.all { File(d, it.name).length() > it.approx / 2 } && dictOk(turboDict(ctx))) d else null
    }

    private val NANO_FILES = listOf(
        VoiceFile("config.json", NANO_HF + "config.json", 1_000),
        VoiceFile("constants.npz", NANO_HF + "constants.npz", 50_000),
        VoiceFile("duration_predictor.onnx", NANO_HF + "duration_predictor.onnx", 700_000),
        VoiceFile("text_encoder.onnx", NANO_HF + "text_encoder.onnx", 26_500_000),
        VoiceFile("sea_g2p.bin", SEA_G2P_DICT, 62_830_000),
        VoiceFile("codec_decoder.onnx", NANO_HF + "codec_decoder.onnx", 99_300_000),
        VoiceFile("vector_estimator.onnx", NANO_HF + "vector_estimator.onnx", 155_100_000)
    )

    /** Thư mục giọng Nano nếu đã tải đủ tệp, ngược lại null. */
    fun nanoDir(ctx: Context): File? {
        val d = File(root(ctx), NANO_ID)
        return if (NANO_FILES.all { File(d, it.name).length() > it.approx / 2 }) d else null
    }

    /** Đã có đủ tệp của giọng (chưa chắc đã đọc thử được). */
    private fun hasFiles(ctx: Context, id: String) =
        when (find(id)?.kind) { "nano" -> nanoDir(ctx) != null; "turbo" -> turboDir(ctx) != null; else -> paths(ctx, id) != null }

    private fun url(id: String) = "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/$id.tar.bz2"

    fun root(ctx: Context) = File(ctx.filesDir, "voices").apply { mkdirs() }

    fun find(id: String) = ALL.firstOrNull { it.id == id }

    fun paths(ctx: Context, id: String): VoicePaths? {
        val d = File(root(ctx), id)
        if (!d.isDirectory) return null
        val files = d.walkTopDown().toList()
        val onnx = files.firstOrNull { it.isFile && it.name.endsWith(".onnx") } ?: return null
        val tokens = files.firstOrNull { it.isFile && it.name == "tokens.txt" } ?: return null
        // Tệp mô hình quá nhỏ nghĩa là giải nén chưa xong
        if (onnx.length() < 1_000_000) return null
        return VoicePaths(onnx.absolutePath, tokens.absolutePath)
    }

    private const val OK_MARK = ".ok"

    /** Giọng chỉ được coi là đã cài khi đủ tệp VÀ đã nạp thử thành công (có tệp đánh dấu .ok). */
    fun isInstalled(ctx: Context, id: String) =
        File(File(root(ctx), id), OK_MARK).isFile && hasFiles(ctx, id)

    /** Đã có đủ tệp nhưng chưa qua bước đọc thử (ví dụ cài bằng bản app cũ bị lỗi): sửa được mà không cần tải lại. */
    fun isRepairable(ctx: Context, id: String) = !isInstalled(ctx, id) && hasFiles(ctx, id)

    fun sizeMb(ctx: Context, id: String): Int {
        val bytes = File(root(ctx), id).walkTopDown().filter { it.isFile }.sumOf { it.length() }
        return (bytes / 1_048_576).toInt()
    }

    fun delete(ctx: Context, id: String) {
        // Xoá bản Nano khi Turbo còn dùng chung từ điển phát âm: chuyển từ điển sang thư mục Turbo trước
        if (id == NANO_ID && File(root(ctx), TURBO_ID).isDirectory) {
            val src = File(File(root(ctx), NANO_ID), DICT); val dst = File(File(root(ctx), TURBO_ID), DICT)
            if (dictOk(src) && !dictOk(dst)) src.renameTo(dst)
        }
        File(root(ctx), id).deleteRecursively()
    }

    /** Nạp thử giọng; được thì đánh dấu .ok và dọn bản espeak-ng-data thừa trong thư mục giọng. */
    private fun verify(ctx: Context, id: String, p: VoicePaths) {
        SherpaEngine.selfTest(ctx, p)
        val dir = File(root(ctx), id)
        File(dir, "espeak-ng-data").deleteRecursively() // đã có bản dùng chung, bỏ bản này cho nhẹ máy (~19 MB)
        File(dir, OK_MARK).writeText(System.currentTimeMillis().toString())
    }

    /**
     * Tải và giải nén một giọng. Chạy ở luồng nền. progress(đã tải, tổng) tính bằng byte;
     * progress(-1, -1) nghĩa là đang đọc thử giọng.
     * Lỗi nào cũng được đổi thành IOException có câu giải thích (kể cả lỗi nạp thư viện native).
     */
    fun download(ctx: Context, id: String, progress: (Long, Long) -> Unit) {
        val info = find(id) ?: throw IOException("Không có giọng $id")
        if (info.kind == "nano" || info.kind == "turbo") {
            try { if (info.kind == "nano") downloadNano(ctx, progress) else downloadTurbo(ctx, progress) }
            catch (e: IOException) { throw e }
            catch (t: Throwable) { throw IOException(t.message ?: t.javaClass.simpleName, t) }
            return
        }
        // Giọng đã có đủ tệp nhưng chưa đọc thử được (bản app cũ): thử sửa trước, khỏi tải lại
        paths(ctx, id)?.let { p ->
            if (!isInstalled(ctx, id)) {
                progress(-1, -1)
                try { verify(ctx, id, p); return } catch (_: Throwable) { /* tải lại từ đầu */ }
            }
        }
        try {
            downloadFresh(ctx, id, progress)
        } catch (e: IOException) {
            throw e
        } catch (t: Throwable) {
            throw IOException(t.message ?: t.javaClass.simpleName, t)
        }
    }

    /** Mở kết nối tải, tự đi theo chuyển hướng (kể cả đường dẫn tương đối và đổi máy chủ). */
    private fun open(url: String): HttpURLConnection {
        var cur = URL(url)
        var hops = 0
        while (true) {
            val conn = cur.openConnection() as HttpURLConnection
            conn.connectTimeout = 20_000; conn.readTimeout = 30_000
            conn.instanceFollowRedirects = false
            val code = conn.responseCode
            if (code in 301..308 && hops++ < 6) {
                val next = conn.getHeaderField("Location"); conn.disconnect()
                cur = URL(cur, next ?: throw IOException("Máy chủ chuyển hướng thiếu địa chỉ"))
                continue
            }
            if (code != 200) { conn.disconnect(); throw IOException("Máy chủ trả về mã $code khi tải ${cur.path.substringAfterLast('/')}") }
            return conn
        }
    }

    /**
     * Tải gói giọng VieNeu Nano (7 tệp, ~345 MB). Tệp nào tải xong được giữ lại,
     * nên mất mạng giữa chừng thì lần sau chỉ tải tiếp các tệp còn thiếu.
     */
    private fun downloadNano(ctx: Context, progress: (Long, Long) -> Unit) {
        val dir = File(root(ctx), NANO_ID).apply { mkdirs() }
        // Đã có từ điển ở thư mục Turbo thì chuyển sang, khỏi tải lại
        File(File(root(ctx), TURBO_ID), DICT).let { if (dictOk(it) && !dictOk(File(dir, DICT))) it.renameTo(File(dir, DICT)) }
        downloadFiles(dir, NANO_FILES, progress)
        val d = nanoDir(ctx) ?: throw IOException("Gói giọng tải về thiếu tệp cần thiết")
        progress(-1, -1) // đang đọc thử giọng
        try {
            val rtf = NanoEngine.selfTest(ctx, d)   // đo ở mức chất lượng cao (16 bước)
            File(dir, OK_MARK).writeText("%.2f".format(java.util.Locale.US, rtf))
        } catch (t: Throwable) {
            throw IOException("Giọng tải về chưa đọc thử được. ${t.message ?: t.javaClass.simpleName}", t)
        }
    }

    /** Tải bộ giọng Turbo (~210 MB, thêm từ điển 63 MB nếu chưa có bản Nano). */
    private fun downloadTurbo(ctx: Context, progress: (Long, Long) -> Unit) {
        val dir = File(root(ctx), TURBO_ID).apply { mkdirs() }
        val files = if (dictOk(turboDict(ctx))) TURBO_FILES else TURBO_FILES + DICT_FILE
        downloadFiles(dir, files, progress)
        val d = turboDir(ctx) ?: throw IOException("Gói giọng tải về thiếu tệp cần thiết")
        progress(-1, -1)
        try {
            val rtf = TurboEngine.selfTest(ctx, d)
            File(dir, OK_MARK).writeText("%.2f".format(java.util.Locale.US, rtf))
        } catch (t: Throwable) {
            throw IOException("Giọng tải về chưa đọc thử được. ${t.message ?: t.javaClass.simpleName}", t)
        }
    }

    /** Tải lần lượt các tệp; tệp đã đủ thì bỏ qua (mất mạng giữa chừng thì lần sau tải tiếp phần còn thiếu). */
    private fun downloadFiles(dir: File, files: List<VoiceFile>, progress: (Long, Long) -> Unit) {
        File(dir, OK_MARK).delete()
        val free = dir.usableSpace
        val NANO_FILES = files
        val total = NANO_FILES.sumOf { it.approx }
        val have = NANO_FILES.filter { File(dir, it.name).isFile }.sumOf { it.approx }
        if (free < (total - have) + 60_000_000L)
            throw IOException("Máy không đủ chỗ trống: cần khoảng ${(total - have) / 1_000_000 + 60} MB, còn ${free / 1_000_000} MB")
        var done = 0L; var lastEmit = 0L
        for (f in NANO_FILES) {
            val dest = File(dir, f.name)
            if (dest.isFile && dest.length() > f.approx / 2) { done += f.approx; progress(done, total); continue }
            val part = File(dir, f.name + ".part")
            val conn = open(f.url)
            try {
                val len = conn.getHeaderField("Content-Length")?.toLongOrNull() ?: -1L
                var got = 0L
                conn.inputStream.use { input ->
                    FileOutputStream(part).use { out ->
                        val buf = ByteArray(128 * 1024)
                        while (true) {
                            val n = input.read(buf); if (n < 0) break
                            out.write(buf, 0, n); got += n
                            val now = System.currentTimeMillis()
                            if (now - lastEmit > 300) { lastEmit = now; progress(min(done + got, total - 1), total) }
                        }
                    }
                }
                if (len > 0 && got != len) throw IOException("Tải ${f.name} bị đứt giữa chừng. Bấm Tải về lần nữa để tải tiếp.")
                dest.delete()
                if (!part.renameTo(dest)) throw IOException("Không lưu được ${f.name} vào bộ nhớ")
            } finally {
                conn.disconnect(); part.delete()
            }
            done += f.approx
            progress(min(done, total - 1), total)
        }
        progress(total, total)
    }

    /**
     * Tốc độ đo được lúc đọc thử giọng Nano ở mức 16 bước: thời gian tạo / thời lượng âm thanh
     * (dưới 1 là kịp đọc liền mạch). 0 nếu chưa đo.
     */
    fun nanoSpeed(ctx: Context): Float = packSpeed(ctx, NANO_ID)

    /** Tốc độ đo lúc đọc thử của một gói giọng (Nano hoặc Turbo); 0 nếu chưa đo. */
    fun packSpeed(ctx: Context, id: String): Float =
        try { File(File(root(ctx), id), OK_MARK).readText().trim().toFloat().takeIf { it < 100f } ?: 0f } catch (_: Exception) { 0f }

    /**
     * Số bước lấy mẫu dùng trên máy này: 16 bước (chất lượng cao) nếu máy đủ nhanh để đọc liền mạch,
     * ngược lại 8 bước (nhanh gấp đôi, chất lượng giảm nhẹ).
     */
    fun nanoSteps(ctx: Context): Int { val s = nanoSpeed(ctx); return if (s > 0f && s <= NANO_FAST_ENOUGH) 16 else 8 }
    const val NANO_FAST_ENOUGH = 0.85f

    private fun downloadFresh(ctx: Context, id: String, progress: (Long, Long) -> Unit) {
        val root = root(ctx)
        val tmp = File(ctx.cacheDir, "$id.tar.bz2")
        val staging = File(root, ".staging-$id")
        try {
            // 1) Tải về (GitHub chuyển hướng sang máy chủ tải, HttpURLConnection tự đi theo)
            var conn = URL(url(id)).openConnection() as HttpURLConnection
            conn.connectTimeout = 20_000; conn.readTimeout = 30_000
            conn.instanceFollowRedirects = true
            var hops = 0
            while (conn.responseCode in 301..308 && hops++ < 5) {
                val next = conn.getHeaderField("Location"); conn.disconnect()
                conn = URL(next).openConnection() as HttpURLConnection
                conn.connectTimeout = 20_000; conn.readTimeout = 30_000
            }
            if (conn.responseCode != 200) throw IOException("Máy chủ trả về mã ${conn.responseCode}")
            val total = conn.getHeaderField("Content-Length")?.toLongOrNull() ?: -1L // contentLengthLong cần Android 7+
            var received = 0L; var lastEmit = 0L
            conn.inputStream.use { input ->
                FileOutputStream(tmp).use { out ->
                    val buf = ByteArray(64 * 1024)
                    while (true) {
                        val n = input.read(buf); if (n < 0) break
                        out.write(buf, 0, n); received += n
                        val now = System.currentTimeMillis()
                        if (now - lastEmit > 300) { lastEmit = now; progress(received, total) }
                    }
                }
            }
            progress(received, if (total > 0) total else received)

            // 2) Giải nén .tar.bz2 vào thư mục tạm
            staging.deleteRecursively(); staging.mkdirs()
            val stagingPath = staging.canonicalPath + File.separator
            // Đã có dữ liệu phát âm dùng chung thì khỏi giải nén espeak-ng-data (~400 tệp) của gói này
            val skipEspeak = File(Phonemizer.dataDir(ctx), "phontab").isFile
            // true = đọc hết các khối bzip2 nối tiếp nhau. Gói của sherpa-onnx được nén nhiều khối;
            // nếu chỉ đọc khối đầu, mô hình sẽ thiếu tệp và tạo ra âm thanh rỗng.
            TarArchiveInputStream(BZip2CompressorInputStream(BufferedInputStream(FileInputStream(tmp)), true)).use { tar ->
                while (true) {
                    val e = tar.nextEntry ?: break
                    if (skipEspeak && e.name.contains("espeak-ng-data")) continue
                    val out = File(staging, e.name)
                    // Chặn tệp nén độc hại ghi ra ngoài thư mục
                    if (!out.canonicalPath.startsWith(stagingPath)) continue
                    if (e.isDirectory) { out.mkdirs(); continue }
                    out.parentFile?.mkdirs()
                    FileOutputStream(out).use { tar.copyTo(it) }
                }
            }

            // 3) Đưa vào chỗ chính thức: voices/<id>/
            val inner = File(staging, id)
            val src = if (inner.isDirectory) inner else staging
            val dest = File(root, id)
            dest.deleteRecursively()
            if (!src.renameTo(dest)) throw IOException("Không lưu được giọng vào bộ nhớ")
            val p = paths(ctx, id) ?: throw IOException("Gói giọng tải về thiếu tệp cần thiết")

            // 4) Nạp thử mô hình và đọc thử một câu ngắn
            progress(-1, -1) // báo cho giao diện: đang kiểm tra giọng
            try {
                verify(ctx, id, p)
            } catch (t: Throwable) {
                throw IOException("Giọng tải về chưa đọc thử được. ${t.message ?: t.javaClass.simpleName}", t)
            }
        } finally {
            tmp.delete()
            staging.deleteRecursively()
        }
    }
}
