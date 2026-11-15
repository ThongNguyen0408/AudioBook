package vn.dochoi.tts

/**
 * Bộ chuyển chữ tiếng Việt thành âm vị "sea-g2p" (viết bằng Rust, giấy phép Apache-2.0,
 * https://github.com/pnnbao97/sea-g2p), dùng cho giọng VieNeu-TTS v3 Nano.
 * Tự đọc số, ngày tháng, đơn vị, chữ viết tắt và từ tiếng Anh lẫn trong câu.
 *
 * Thư viện libseag2p_jni.so do scripts/build-seag2p.sh build từ plugins/sherpa-tts/native/seag2p.
 * Từ điển sea_g2p.bin (~63 MB) được tải cùng gói giọng, không nằm trong APK.
 */
class SeaG2p(dictPath: String) {
    private var handle: Long

    init {
        System.loadLibrary("seag2p_jni")
        handle = nativeOpen(dictPath)
        if (handle == 0L) throw IllegalStateException("Không nạp được từ điển phát âm")
    }

    /** Câu chữ → chuỗi âm vị (đã chuẩn hoá số, ngày tháng… và chốt dấu câu cuối). */
    @Synchronized
    fun phonemize(text: String): String = if (handle == 0L) "" else nativePhonemize(handle, text) ?: ""

    @Synchronized
    fun close() { if (handle != 0L) { nativeClose(handle); handle = 0L } }

    private companion object {
        @JvmStatic external fun nativeOpen(dictPath: String): Long
        @JvmStatic external fun nativePhonemize(handle: Long, text: String): String?
        @JvmStatic external fun nativeClose(handle: Long)
    }
}
