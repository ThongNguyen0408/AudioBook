package vn.dochoi.tts

import androidx.core.content.FileProvider

/** Lớp riêng để không đụng FileProvider sẵn có của Capacitor (mỗi provider một tên lớp). */
class ExportFileProvider : FileProvider()
