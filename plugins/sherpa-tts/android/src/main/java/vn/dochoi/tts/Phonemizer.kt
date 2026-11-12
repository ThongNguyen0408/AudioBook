package vn.dochoi.tts

import android.content.Context
import com.github.csukuangfj.piper.phonemize.piperPhonemizeInitialize
import com.github.csukuangfj.piper.phonemize.piperPhonemizeText
import java.io.File
import java.io.FileOutputStream

/**
 * Biến chữ thành âm vị (phiên âm IPA) bằng espeak-ng, để đưa vào giọng Piper.
 *
 * Vì sao cần: từ sherpa-onnx 2.0.0, thư viện đã bỏ espeak-ng ra ngoài. Giọng Piper không còn
 * tự đọc được chữ; tham số dataDir (espeak-ng-data) bị bỏ qua và generate("Xin chào") trả về
 * âm thanh rỗng (log gốc: "phoneme_codepoints is empty, no lexicon, and no frontend available").
 * Cách làm mới (theo ví dụ chính thức của sherpa-onnx 2.0.0): phiên âm bằng piper-phonemize
 * rồi truyền âm vị qua GenerationConfig.phonemeCodepoints.
 *
 * Dữ liệu espeak-ng-data dùng chung cho mọi giọng, đặt ở files/espeak-ng-data/.
 * Lấy từ gói giọng vừa tải (nếu có) hoặc giải nén từ assets của thư viện piper-phonemize.
 * Hai bản này giống hệt nhau (đã so md5 của phontab và phondata).
 */
object Phonemizer {
    private const val OK = ".ok"
    @Volatile private var ready = false
    @Volatile private var failure: String? = null

    fun dataDir(ctx: Context) = File(ctx.filesDir, "espeak-ng-data")

    private fun isValid(d: File) = File(d, OK).isFile && File(d, "phontab").isFile && File(d, "vi_dict").isFile

    /** Đảm bảo có files/espeak-ng-data đầy đủ. Ném lỗi nếu không chuẩn bị được. */
    @Synchronized
    fun ensureData(ctx: Context): File {
        val d = dataDir(ctx)
        if (isValid(d)) return d
        d.deleteRecursively()
        // 1) Lấy luôn bản có trong gói giọng đã tải (đổi chỗ, không phải chép)
        VoiceManager.root(ctx).listFiles()?.forEach { v ->
            val e = File(v, "espeak-ng-data")
            if (File(e, "phontab").isFile && File(e, "vi_dict").isFile && e.renameTo(d)) {
                File(d, OK).writeText("voice:${v.name}")
                return d
            }
        }
        // 2) Giải nén từ assets của thư viện piper-phonemize (luôn có trong APK)
        val staging = File(ctx.filesDir, ".espeak-staging")
        staging.deleteRecursively()
        copyAssetDir(ctx, "espeak-ng-data", staging)
        if (!File(staging, "phontab").isFile)
            throw IllegalStateException("Không tìm thấy dữ liệu phát âm espeak-ng-data trong ứng dụng")
        if (!staging.renameTo(d)) throw IllegalStateException("Không lưu được dữ liệu phát âm vào bộ nhớ")
        File(d, OK).writeText("assets")
        return d
    }

    private fun copyAssetDir(ctx: Context, path: String, out: File) {
        val am = ctx.assets
        val children = am.list(path) ?: emptyArray()
        if (children.isEmpty()) {
            out.parentFile?.mkdirs()
            am.open(path).use { i -> FileOutputStream(out).use { o -> i.copyTo(o) } }
            return
        }
        out.mkdirs()
        for (c in children) copyAssetDir(ctx, "$path/$c", File(out, c))
    }

    /**
     * Khởi động espeak-ng một lần cho cả app. Thư viện gốc chỉ cho khởi động MỘT lần mỗi tiến trình
     * (std::call_once), nên kết quả được nhớ lại, kể cả khi thất bại.
     */
    @Synchronized
    fun init(ctx: Context) {
        if (ready) return
        failure?.let { throw IllegalStateException(it) }
        val d = try { ensureData(ctx) } catch (t: Throwable) {
            throw IllegalStateException("Chuẩn bị dữ liệu phát âm thất bại: ${t.message ?: t.javaClass.simpleName}")
        }
        val r = try { piperPhonemizeInitialize(d.absolutePath) } catch (t: Throwable) {
            failure = "Không nạp được thư viện phiên âm (piper-phonemize): ${t.message ?: t.javaClass.simpleName}"
            throw IllegalStateException(failure)
        }
        if (r <= 0) {
            failure = "Không khởi động được bộ phiên âm espeak-ng (mã $r, dữ liệu ${d.absolutePath})"
            // Lần sau mở app sẽ chuẩn bị lại dữ liệu từ đầu
            File(d, OK).delete()
            throw IllegalStateException(failure)
        }
        ready = true
    }

    /**
     * Phiên âm một đoạn chữ. Trả về mỗi câu một mảng mã Unicode của âm vị.
     * Câu không có chữ nào đọc được (ví dụ "* * *") cho ra mảng rỗng.
     */
    fun phonemize(ctx: Context, text: String, lang: String): Array<IntArray> {
        init(ctx)
        val res = piperPhonemizeText(text, lang)
            ?: throw IllegalStateException("Bộ phiên âm không xử lý được câu này (ngôn ngữ \"$lang\")")
        try {
            return Array(res.numSentences) { res.getPhonemes(it) }.filter { it.isNotEmpty() }.toTypedArray()
        } finally {
            res.close()
        }
    }
}
