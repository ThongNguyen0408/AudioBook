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

    /** Câu chữ → chuỗi âm vị (đã chuẩn hoá số, ngày tháng…; puncNorm = chốt dấu câu cuối). */
    @Synchronized
    fun phonemize(text: String, puncNorm: Boolean = true): String =
        if (handle == 0L) "" else nativePhonemize(handle, text, puncNorm) ?: ""

    /**
     * Phiên âm câu có dấu cảm xúc [cười] / [thở dài] / [hắng giọng] (chỉ giọng Turbo hiểu):
     * từng mảnh chữ được phiên âm riêng, dấu cảm xúc thành <|emotion_k|>, rồi chốt dấu câu cho cả câu.
     * Làm đúng như phonemize_text_with_emotions của VieNeu-TTS.
     */
    fun phonemizeWithCues(text: String): String {
        if ('[' !in text) return phonemize(text)
        val sb = StringBuilder()
        var last = 0
        for (m in CUE.findAll(text)) {
            val k = CUE_K[m.groupValues[1].trim().lowercase()]
            val before = text.substring(last, m.range.first)
            append(sb, if (before.isBlank()) "" else phonemize(before, false))
            if (k != null) { if (sb.isNotEmpty()) sb.append(' '); sb.append("<|emotion_$k|>") }
            else append(sb, phonemize(m.value.trim('[', ']'), false))
            last = m.range.last + 1
        }
        val tail = text.substring(last)
        append(sb, if (tail.isBlank()) "" else phonemize(tail, false))
        return nativePuncNorm(sb.toString()) ?: sb.toString()
    }
    private fun append(sb: StringBuilder, ph: String) {
        if (ph.isEmpty()) return
        if (sb.isNotEmpty() && ph[0] !in ATTACH) sb.append(' ')
        sb.append(ph)
    }

    @Synchronized
    fun close() { if (handle != 0L) { nativeClose(handle); handle = 0L } }

    private companion object {
        @JvmStatic external fun nativeOpen(dictPath: String): Long
        @JvmStatic external fun nativePhonemize(handle: Long, text: String, puncNorm: Boolean): String?
        @JvmStatic external fun nativePuncNorm(text: String): String?
        private val CUE = Regex("\\[([^\\]]+)\\]")
        private val CUE_K = mapOf(
            "chuckle" to 1, "cười" to 1, "cuoi" to 1, "sigh" to 2, "thở dài" to 2, "tho dai" to 2,
            "clear throat" to 3, "hắng giọng" to 3, "hang giong" to 3
        )
        private const val ATTACH = ".,!?;:…)]}\"'’”"
        @JvmStatic external fun nativeClose(handle: Long)
    }
}
