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
    val speakers: Int = 1
)

/**
 * Quản lý giọng AI: danh sách, tải về, giải nén, xoá.
 * Giọng được lưu trong bộ nhớ riêng của app: /data/data/vn.dochoi.app/files/voices/<id>/
 * Muốn thêm giọng mới: thêm một dòng vào CATALOG với id là tên gói trong
 * https://github.com/k2-fsa/sherpa-onnx/releases/tag/tts-models
 */
object VoiceManager {
    val CATALOG = listOf(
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
        )
    )

    private fun url(id: String) = "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/$id.tar.bz2"

    fun root(ctx: Context) = File(ctx.filesDir, "voices").apply { mkdirs() }

    fun find(id: String) = CATALOG.firstOrNull { it.id == id }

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
        File(File(root(ctx), id), OK_MARK).isFile && paths(ctx, id) != null

    /** Đã có đủ tệp nhưng chưa qua bước đọc thử (ví dụ cài bằng bản app cũ bị lỗi): sửa được mà không cần tải lại. */
    fun isRepairable(ctx: Context, id: String) = !isInstalled(ctx, id) && paths(ctx, id) != null

    fun sizeMb(ctx: Context, id: String): Int {
        val bytes = File(root(ctx), id).walkTopDown().filter { it.isFile }.sumOf { it.length() }
        return (bytes / 1_048_576).toInt()
    }

    fun delete(ctx: Context, id: String) { File(root(ctx), id).deleteRecursively() }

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
        find(id) ?: throw IOException("Không có giọng $id")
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
