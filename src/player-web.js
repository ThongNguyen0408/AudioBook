// Bộ phát dùng giọng đọc của trình duyệt (Web Speech API).
// Chỉ dùng khi chạy thử giao diện trên máy tính (npm run dev). Trên Android, app dùng player-native.js.
//
// Mọi bộ phát đều có cùng các hàm: load, play, pause, setRate, setSleep, listVoices, useVoice, preview
// (thêm: setAmbient, setVoiceVolume cho nhạc nền và âm lượng giọng)
// và báo sự kiện qua handlers: onProgress(ch, idx), onState(playing), onEnded(), onError(msg), onSleep(), onWord(idx, start, len)

import { applyDict } from './voice-dict.js';
import { WebAmbient } from './voice-ambient.js';

export class WebPlayer {
  constructor(h) {
    this.h = h;
    this.syn = window.speechSynthesis || null;
    this.book = []; this.ch = 0; this.idx = 0;
    this.playing = false; this.token = 0; this.rate = 1;
    this.voiceURI = ''; this.voices = [];
    this.sleepAt = 0; this.sleepChapter = false;
    this.wake = null;
    this.volume = 1;
    this.amb = new WebAmbient();
    if (this.syn) {
      const load = () => { this.voices = this.syn.getVoices(); this.h.onVoicesChanged?.(); };
      load(); this.syn.addEventListener?.('voiceschanged', load); setTimeout(load, 800);
    }
  }

  get kind() { return 'web'; }

  async load(bookId, meta, prepared) { this.book = prepared; this.bookId = bookId; }
  async position() { return null; }
  async lastExit() { return null; }
  async getState() { return { playing: this.playing, ch: this.ch, idx: this.idx, bookId: this.bookId }; }

  play(ch, idx) {
    if (!this.syn) { this.h.onError('Trình duyệt này không hỗ trợ đọc thành tiếng.'); return; }
    this.ch = ch; this.idx = idx; this.playing = true;
    this.h.onState(true); this.requestWake();
    this.amb.onNarration(true);
    this.speak();
  }
  pause() {
    this.playing = false; this.token++;
    this.syn?.cancel(); this.h.onState(false); this.releaseWake();
    this.amb.onNarration(false);
  }
  setAmbient(o) { this.amb.configure(o); }
  setVoiceVolume(v) { this.volume = v; }
  setPowerSaver() {}
  powerState() { return Promise.resolve(null); }
  setRate(r) { this.rate = r; if (this.playing) this.speak(); }
  setSleep(minutes, endOfChapter) {
    this.sleepAt = minutes ? Date.now() + minutes * 60000 : 0;
    this.sleepChapter = !!endOfChapter;
  }

  currentVoice() {
    return this.voices.find(v => v.voiceURI === this.voiceURI)
      || this.voices.find(v => /^vi/i.test(v.lang) && /natural|online/i.test(v.name))
      || this.voices.find(v => /^vi/i.test(v.lang)) || null;
  }
  async listVoices() {
    const cur = this.currentVoice();
    return {
      current: cur?.voiceURI || '',
      voices: this.voices.map(v => ({ id: v.voiceURI, name: v.name, lang: v.lang, local: v.localService }))
    };
  }
  async useVoice(id) { this.voiceURI = id; if (this.playing) this.speak(); }
  async preview(text) {
    if (!this.syn) return;
    if (this.playing) this.pause();
    this.syn.cancel();
    const u = new SpeechSynthesisUtterance(applyDict(text));
    const v = this.currentVoice(); if (v) { u.voice = v; u.lang = v.lang; }
    u.rate = this.rate; u.volume = this.volume; this.syn.speak(u);
    return u;
  }
  /** Đọc thử và chờ đọc xong (tối đa maxMs). */
  async previewWait(text, maxMs = 60000) {
    const u = await this.preview(text);
    if (!u) return;
    await new Promise(res => { const t = setTimeout(res, maxMs); u.onend = u.onerror = () => { clearTimeout(t); res(); }; });
  }

  speak() {
    let sents = this.book[this.ch]?.flat || [];
    if (this.sleepAt && Date.now() >= this.sleepAt) { this.sleepAt = 0; this.pause(); this.h.onSleep(); return; }
    if (this.idx >= sents.length) {
      if (this.ch >= this.book.length - 1) { this.pause(); this.idx = Math.max(0, sents.length - 1); this.h.onEnded(); return; }
      this.ch++; this.idx = 0;
      if (this.sleepChapter) { this.sleepChapter = false; this.h.onProgress(this.ch, 0); this.pause(); this.h.onSleep(); return; }
      sents = this.book[this.ch].flat;
      if (!sents.length) { this.speak(); return; }
    }
    const ch = this.ch, i = this.idx;
    this.h.onProgress(ch, i);
    const tok = ++this.token;
    const said = applyDict(sents[i]);
    const u = new SpeechSynthesisUtterance(said);
    const v = this.currentVoice(); if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'vi-VN';
    u.rate = this.rate; u.volume = this.volume;
    // Câu đã bị "Sửa cách đọc" thì vị trí chữ không khớp chữ hiển thị: bỏ tô từng từ
    if (said === sents[i]) u.onboundary = e => { if (tok === this.token && (e.name === 'word' || !e.name)) this.h.onWord?.(i, e.charIndex, e.charLength); };
    u.onend = () => { if (tok !== this.token || !this.playing) return; this.idx = i + 1; this.speak(); };
    u.onerror = e => {
      if (tok !== this.token || e.error === 'interrupted' || e.error === 'canceled') return;
      if (e.error === 'not-allowed') { this.pause(); this.h.onError('Bấm nút phát để bắt đầu nghe.'); return; }
      setTimeout(() => { if (tok === this.token && this.playing) { this.idx = i + 1; this.speak(); } }, 300);
    };
    if (this.syn.speaking || this.syn.pending) {
      this.syn.cancel();
      setTimeout(() => { if (tok === this.token && this.playing) this.syn.speak(u); }, 60);
    } else this.syn.speak(u);
  }

  async requestWake() {
    if (this.wake || !navigator.wakeLock) return;
    try { this.wake = await navigator.wakeLock.request('screen'); this.wake.addEventListener('release', () => this.wake = null); } catch {}
  }
  releaseWake() { try { this.wake?.release(); } catch {} this.wake = null; }

  /* ---- Xuất tệp nghe: chỉ có trên Android ---- */
  get canExport() { return false; }
  async exportList() { return { items: [], bytes: 0 }; }
  exportStart() { return Promise.reject(new Error('Xuất tệp nghe chỉ có trên bản Android.')); }
  async exportCancel() {}
  async exportDelete() {}
  exportShare() { return this.exportStart(); }
  exportSave() { return this.exportStart(); }
  onExport() {}
}
