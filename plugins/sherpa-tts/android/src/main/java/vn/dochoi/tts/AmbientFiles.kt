package vn.dochoi.tts

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * Nhạc nền người dùng tự thêm. Tệp được chép vào filesDir/ambient (xoá tệp gốc vẫn dùng được),
 * danh sách lưu trong ambient/index.json: [{ id, name, file, bytes }].
 * Ambient phát bản đang chọn (type = "user:<id>") lặp lại bằng MediaPlayer.
 */
object AmbientFiles {
    private const val MAX_BYTES = 200L * 1024 * 1024
    private val lock = Any()

    private fun dir(ctx: Context) = File(ctx.filesDir, "ambient").apply { mkdirs() }
    private fun indexFile(ctx: Context) = File(dir(ctx), "index.json")

    private fun read(ctx: Context): JSONArray =
        try { JSONArray(indexFile(ctx).readText()) } catch (_: Exception) { JSONArray() }

    private fun write(ctx: Context, a: JSONArray) {
        val f = indexFile(ctx); val tmp = File(f.parentFile, f.name + ".tmp")
        tmp.writeText(a.toString())
        if (!tmp.renameTo(f)) { f.delete(); tmp.renameTo(f) }
    }

    fun list(ctx: Context): JSONArray = synchronized(lock) {
        val out = JSONArray(); val a = read(ctx)
        for (i in 0 until a.length()) {
            val o = a.getJSONObject(i)
            if (File(dir(ctx), o.optString("file")).exists()) out.put(o)
        }
        out
    }

    /** Tệp của bản nhạc [id], null nếu không còn. */
    fun fileOf(ctx: Context, id: String): File? = synchronized(lock) {
        val a = read(ctx)
        for (i in 0 until a.length()) {
            val o = a.getJSONObject(i)
            if (o.optString("id") == id) return@synchronized File(dir(ctx), o.optString("file")).takeIf { it.exists() }
        }
        null
    }

    /** Chép tệp người dùng vừa chọn vào app. Trả về mục mới { id, name, bytes }. */
    fun add(ctx: Context, uri: Uri): JSONObject {
        var name = ""
        try {
            ctx.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                if (c.moveToFirst()) name = c.getString(0) ?: ""
            }
        } catch (_: Exception) {}
        if (name.isEmpty()) name = uri.lastPathSegment?.substringAfterLast('/') ?: "Nhạc nền"
        val ext = name.substringAfterLast('.', "").lowercase().takeIf { it.length in 2..5 && it.all { ch -> ch.isLetterOrDigit() } } ?: "mp3"
        val id = java.lang.Long.toString(System.currentTimeMillis(), 36)
        val dst = File(dir(ctx), "$id.$ext")
        var total = 0L
        try {
            val input = ctx.contentResolver.openInputStream(uri) ?: throw IllegalStateException("Không mở được tệp")
            input.use { i -> dst.outputStream().use { o ->
                val buf = ByteArray(64 * 1024)
                while (true) {
                    val n = i.read(buf); if (n < 0) break
                    total += n
                    if (total > MAX_BYTES) throw IllegalStateException("Tệp quá lớn (tối đa 200 MB)")
                    o.write(buf, 0, n)
                }
            } }
            // Thử mở bằng bộ phát: không phải tệp âm thanh thì báo ngay
            val mp = android.media.MediaPlayer()
            try { mp.setDataSource(dst.path); mp.prepare() }
            catch (_: Exception) { throw IllegalStateException("Máy không phát được tệp này. Hãy chọn tệp mp3, m4a, ogg hoặc wav.") }
            finally { try { mp.release() } catch (_: Exception) {} }
        } catch (e: Exception) { dst.delete(); throw e }
        val o = JSONObject().put("id", id).put("name", name.substringBeforeLast('.').take(60).ifEmpty { "Nhạc nền" })
            .put("file", dst.name).put("bytes", total)
        synchronized(lock) { val a = read(ctx); a.put(o); write(ctx, a) }
        return o
    }

    fun rename(ctx: Context, id: String, name: String) = synchronized(lock) {
        val a = read(ctx)
        for (i in 0 until a.length()) a.getJSONObject(i).let { if (it.optString("id") == id) it.put("name", name.trim().take(60).ifEmpty { "Nhạc nền" }) }
        write(ctx, a)
    }

    fun delete(ctx: Context, id: String) {
        synchronized(lock) {
            val a = read(ctx); val out = JSONArray()
            for (i in 0 until a.length()) {
                val o = a.getJSONObject(i)
                if (o.optString("id") == id) File(dir(ctx), o.optString("file")).delete() else out.put(o)
            }
            write(ctx, out)
        }
        Ambient.onUserDeleted(id)
    }
}
