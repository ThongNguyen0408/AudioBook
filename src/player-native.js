// Bộ phát chạy trên Android: chuyển mọi việc sang plugin Kotlin "SherpaTts"
// (thư mục plugins/sherpa-tts). Phần Kotlin tự đọc hết chương này sang chương khác,
// nên vẫn đọc tiếp khi tắt màn hình, kể cả khi phần giao diện (JavaScript) bị tạm dừng.

import { Capacitor, registerPlugin } from '@capacitor/core';
import { applyDict } from './voice-dict.js';
import { makeArtwork } from './voice-artwork.js';

export const isNative = Capacitor.isNativePlatform();
const Sherpa = registerPlugin('SherpaTts');
/** Sách quá số ký tự này thì gửi chữ dần (≈ 3 MB). */
const LAZY_CHARS = 1_500_000;
/** Mỗi lần gửi khoảng chừng này ký tự (≈ 8 giờ nghe). */
const AHEAD_CHARS = 400_000;

export class NativePlayer {
  constructor(h) {
    this.h = h;
    Sherpa.addListener('progress', e => h.onProgress(e.ch, e.idx, e.bookId));
    Sherpa.addListener('state', e => h.onState(e.playing));
    Sherpa.addListener('ended', () => h.onEnded());
    Sherpa.addListener('sleep', () => h.onSleep());
    // Lắc máy lúc hẹn giờ sắp hết (hoặc vừa dừng): Kotlin cộng thêm 15 phút
    Sherpa.addListener('sleepExtend', e => h.onSleepExtend?.(e.left));
    Sherpa.addListener('error', e => h.onError(e.message));
    Sherpa.addListener('downloadProgress', e => h.onDownload?.(e));
    // Giọng AI đang tạo: buffering = đang chờ (không có tiếng); ready/total = số câu đã tạo trước
    Sherpa.addListener('prep', e => h.onPrep?.(e));
    // Sách lớn: Kotlin hỏi chữ của chương sắp đọc
    Sherpa.addListener('needText', e => this.sendText(e.bookId, e.ch));
    this.askedPermission = false;
  }

  get kind() { return 'native'; }

  /**
   * Gửi câu của cuốn sách sang Kotlin (mỗi khi mở sách).
   * Câu gửi đi đã qua từ điển "Sửa cách đọc" (voice-dict.js); chữ hiển thị không đổi,
   * số câu giữ nguyên nên vị trí (chương, câu) vẫn khớp.
   * Sách rất lớn (vài nghìn chương) gửi cả một lần sẽ làm máy hết bộ nhớ và app bị tắt:
   * khi đó chỉ gửi tên chương, chữ được gửi dần theo đoạn khi Kotlin hỏi (sự kiện needText).
   */
  async load(bookId, meta, prepared) {
    this.last = { bookId, meta, prepared };
    let total = 0;
    for (const p of prepared) for (const x of p.flat) total += x.length;
    const lazy = total > LAZY_CHARS;
    await Sherpa.loadBook({
      bookId, bookTitle: meta.title, author: meta.author || '',
      chapters: prepared.map(p => lazy ? { title: p.title } : { title: p.title, sentences: p.flat.map(applyDict) })
    });
    // Ảnh bìa cho thông báo / màn hình khoá (Samsung Now Bar chỉ hiện nền khi có ảnh)
    const artKey = bookId + '|' + (meta.cover || meta.coverUrl || '').length + '|' + meta.title + '|' + (meta.author || '');
    if (this.artKey !== artKey) {
      this.artKey = artKey;
      makeArtwork(meta).then(data => Sherpa.setArtwork({ bookId, data })).catch(() => { this.artKey = ''; });
    }
  }
  /** Gửi chữ từ chương trước `ch` tới khi đủ khoảng AHEAD_CHARS ký tự (vài giờ nghe). */
  sendText(bookId, ch) {
    const l = this.last; if (!l || l.bookId !== bookId) return;
    const out = [];
    let sum = 0;
    for (let i = Math.max(0, ch - 1); i < l.prepared.length && (sum < AHEAD_CHARS || out.length < 3); i++) {
      const sentences = l.prepared[i].flat.map(applyDict);
      for (const x of sentences) sum += x.length;
      out.push({ ch: i, sentences });
    }
    if (out.length) Sherpa.fillText({ bookId, chapters: out }).catch(() => {});
  }
  /** Từ điển đổi: gửi lại chữ của cuốn đang mở (Kotlin giữ nguyên vị trí đang đọc). */
  reloadText() {
    const l = this.last; if (!l) return;
    this.load(l.bookId, l.meta, l.prepared).catch(() => {});
  }
  /** Vị trí Kotlin đã lưu (chính xác hơn khi app bị tắt lúc đang nghe nền). */
  async position(bookId) {
    try { const r = await Sherpa.getPosition({ bookId }); return r.found ? r : null; } catch { return null; }
  }
  async getState() { try { return await Sherpa.getState(); } catch { return null; } }
  /** Lý do app bị tắt các lần gần đây (Android 11+), hoặc null nếu bản app cũ chưa có. */
  lastExit() { return Sherpa.lastExit().catch(() => null); }

  async play(ch, idx) {
    if (!this.askedPermission) {
      this.askedPermission = true;
      // Android 13+ cần quyền thông báo để hiện nút điều khiển trên thanh thông báo
      try { await Sherpa.requestPermissions({ permissions: ['notifications'] }); } catch {}
    }
    await Sherpa.play({ ch, idx });
  }
  pause() { Sherpa.pause(); }
  setRate(rate) { Sherpa.setOptions({ rate }); }
  setSleep(minutes, endOfChapter) { Sherpa.setSleep({ minutes: minutes || 0, endOfChapter: !!endOfChapter }); }

  listVoices() { return Sherpa.listVoices(); }
  useVoice(id, speaker = 0) { return Sherpa.setOptions({ voice: id, speaker }); }
  /** Mức diễn cảm của giọng Turbo: 0,5 đều · 0,8 vừa · 1,0 bay bổng. */
  setExpressive(v) { return Sherpa.setOptions({ expressive: v }); }
  downloadVoice(id) { return Sherpa.downloadVoice({ id }); }
  deleteVoice(id) { return Sherpa.deleteVoice({ id }); }
  /** Xoá âm thanh giọng AI đã tạo trước. */
  clearPrepCache() { return Sherpa.clearPrepCache(); }
  preview(text) { return Sherpa.preview({ text: applyDict(text) }); }
  /** Đọc thử và chờ đọc xong (tối đa maxMs): dùng để so sánh nhiều giọng lần lượt. */
  previewWait(text, maxMs = 60000) {
    return new Promise(res => {
      let h, t;
      const done = () => { clearTimeout(t); h?.then?.(x => x.remove()); res(); };
      h = Sherpa.addListener('previewDone', done);
      t = setTimeout(done, maxMs);
      Sherpa.preview({ text: applyDict(text) }).catch(done);
    });
  }
  /** Nội dung được "Chia sẻ" vào app lúc mở (chữ hoặc đường link), và báo khi có chia sẻ mới. */
  takeShared() { return Sherpa.takeShared().catch(() => ({})); }
  onShared(fn) { Sherpa.addListener('shared', fn); }

  /** Nhạc nền: { type, volume (0..1), alone, preview }. */
  setAmbient(o) { return Sherpa.setAmbient(o).catch(() => {}); }
  /* ---- Nhạc nền người dùng tự thêm (AmbientFiles.kt); phát bằng setAmbient({ type: 'user:<id>' }) ---- */
  ambientList() { return Sherpa.ambientList().then(r => r.items || []).catch(() => []); }
  /** Mở bảng chọn tệp âm thanh của máy. Trả về { id, name, bytes } hoặc { cancelled: true }. */
  ambientPick() { return Sherpa.ambientPick(); }
  ambientRename(id, name) { return Sherpa.ambientRename({ id, name }); }
  ambientDelete(id) { return Sherpa.ambientDelete({ id }); }
  /** Âm lượng giọng đọc 0..1, độc lập với nhạc nền. */
  setVoiceVolume(v) { return Sherpa.setOptions({ volume: v }).catch(() => {}); }
  /** Tiết kiệm pin khi nghe: tạo giọng theo đợt (PowerSaver.kt). */
  setPowerSaver(on) { return Sherpa.setPowerSaver({ on: !!on }).catch(() => {}); }
  /** { on, charging, active } hoặc null nếu bản app cũ chưa có. */
  powerState() { return Sherpa.powerState().catch(() => null); }

  /* ---- Xuất tệp nghe (Exporter.kt) ---- */
  get canExport() { return true; }
  /** data: { bookId, title, author, voice, speaker, voiceName, total, chapters:[{ch, title, sentences}] } */
  exportStart(data) {
    return Sherpa.exportStart({ ...data, chapters: data.chapters.map(c => ({ ...c, sentences: c.sentences.map(applyDict) })) });
  }
  /** { exportCharge, plugged, battery } hoặc null nếu bản app cũ chưa có. */
  exportPower() { return Sherpa.exportPower().catch(() => null); }
  /** Chỉ xuất khi đang cắm sạc (mặc định bật). */
  setExportCharge(on) { return Sherpa.setExportCharge({ on: !!on }).catch(() => {}); }
  exportCancel(bookId) { return Sherpa.exportCancel(bookId ? { bookId } : {}); }
  exportList() { return Sherpa.exportList(); }
  exportDelete(bookId, ch) { return Sherpa.exportDelete(ch == null ? { bookId } : { bookId, ch }); }
  exportShare(bookId, ch) { return Sherpa.exportShare(ch == null ? { bookId } : { bookId, ch }); }
  exportSave(bookId, ch) { return Sherpa.exportSave(ch == null ? { bookId } : { bookId, ch }); }
  /** Giới hạn tổng dung lượng tệp nghe (MB, 0 = không giới hạn); vượt thì tự xoá chương đã nghe xong. */
  exportSetLimit(mb) { return Sherpa.exportSetLimit({ mb }); }
  onExport(fn) { Sherpa.addListener('export', fn); }
}
