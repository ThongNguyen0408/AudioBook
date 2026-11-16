package vn.dochoi.tts

import android.content.Context
import java.io.File
import java.io.FileOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * Nhạc nền do app tạo bằng JavaScript (src/voice-music.js, src/voice-ambient.js) rồi gửi xuống đây
 * thành một đoạn lặp liền mạch: PCM 16 bit, mono, 22 050 Hz, đầu và cuối đã được trộn vào nhau.
 *
 * Tệp nằm trong filesDir/ambient-gen/<loại>@<phiên bản>.pcm. Ambient phát lặp đoạn này trên AudioTrack
 * của nó (không có khoảng lặng ở chỗ nối, vẫn chạy khi tắt màn hình). Giữ tối đa MAX_FILES tệp,
 * bản lâu không nghe bị xoá trước; xoá rồi thì lần sau chọn lại app sẽ tạo lại (mất vài giây).
 */
object AmbientGen {
    private const val MAX_FILES = 6
    private val NAME = Regex("^[a-z0-9_-]{1,32}$")
    private val lock = Any()

    private fun dir(ctx: Context) = File(ctx.filesDir, "ambient-gen").apply { mkdirs() }
    private fun ok(type: String, ver: Int) = NAME.matches(type) && ver in 0..9999

    /** Đã có đoạn nhạc [type] đúng phiên bản [ver] chưa. */
    fun has(ctx: Context, type: String, ver: Int): Boolean = ok(type, ver) && File(dir(ctx), "$type@$ver.pcm").exists()

    /** Tệp mới nhất của [type] (phiên bản nào cũng được), null nếu chưa có. */
    fun find(ctx: Context, type: String): File? {
        if (!NAME.matches(type)) return null
        return dir(ctx).listFiles()?.filter { it.name.startsWith("$type@") && it.name.endsWith(".pcm") }?.maxByOrNull { it.lastModified() }
    }

    /** Nhận từng phần dữ liệu. part = 0 bắt đầu tệp mới; last = true thì hoàn tất và dọn bớt tệp cũ. */
    fun write(ctx: Context, type: String, ver: Int, part: Int, bytes: ByteArray, last: Boolean) = synchronized(lock) {
        require(ok(type, ver)) { "Tên nhạc nền không hợp lệ" }
        val d = dir(ctx)
        val tmp = File(d, "$type@$ver.part")
        if (part == 0) tmp.delete() else require(tmp.exists()) { "Thiếu phần đầu của tệp nhạc" }
        FileOutputStream(tmp, true).use { it.write(bytes) }
        if (!last) return@synchronized
        val f = File(d, "$type@$ver.pcm")
        f.delete()
        if (!tmp.renameTo(f)) throw IllegalStateException("Không lưu được tệp nhạc")
        // Bỏ phiên bản cũ của cùng loại, rồi giữ tối đa MAX_FILES tệp
        d.listFiles()?.forEach { if (it.name.startsWith("$type@") && it != f) it.delete() }
        val all = d.listFiles()?.filter { it.name.endsWith(".pcm") }?.sortedByDescending { it.lastModified() } ?: return@synchronized
        all.drop(MAX_FILES).forEach { if (it != f) it.delete() }
    }

    /** Đọc cả đoạn lặp vào bộ nhớ (~5 MB cho 2 phút). null nếu tệp hỏng. */
    fun load(f: File): ShortArray? = try {
        val b = f.readBytes()
        if (b.size < 4410) null else {
            val out = ShortArray(b.size / 2)
            ByteBuffer.wrap(b).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer().get(out)
            f.setLastModified(System.currentTimeMillis()) // đánh dấu vừa nghe, để không bị dọn trước
            out
        }
    } catch (_: Throwable) { null }
}
