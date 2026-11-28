// [Vùng: TÍNH NĂNG SÁCH] Ghi chú giọng nói gắn vào dấu trang.
// Mỗi dấu trang (meta.bookmarks[i]) có thể có b.voice = { id, dur } (dur: giây).
// Âm thanh lưu trong kho "content" của IndexedDB với mã "voice:<sách>:<giờ tạo>" (không nằm trong meta để tủ sách vẫn nhẹ).
// Trên Android, WebView xin quyền micro qua Capacitor (RECORD_AUDIO khai báo trong manifest của plugin).
//
//   app.voiceNoteBtns(b, i)  → HTML các nút ghi/nghe cho dấu trang thứ i (bookmarks.js chèn vào danh sách)
//   app.dropVoiceNote(b)     → xoá âm thanh khi xoá dấu trang

import { app, R } from './core.js';
import { $, toast } from './ui.js';
import { store } from './store.js';

const MAX_SEC = 120;
let rec = null;       // { mr, chunks, b, t0, timer }
let audio = null, playingId = null;

const MIC = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
const STOP = '<svg class="ic" viewBox="0 0 24 24"><rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor"/></svg>';
const fmt = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const bms = () => R.meta?.bookmarks || [];

function voiceNoteBtns(b, i) {
  const recording = rec && rec.b === b;
  const playing = b.voice && playingId === b.voice.id;
  return `<span class="vn">${b.voice && !recording
    ? `<button class="vn-play${playing ? ' on' : ''}" type="button" data-vnplay="${i}" aria-label="Nghe ghi chú giọng nói"><svg class="ic"><use href="#i-${playing ? 'pause' : 'play'}"/></svg><span>${fmt(b.voice.dur)}</span></button>` : ''}
    <button class="iconbtn vn-rec${recording ? ' on' : ''}" type="button" data-vnrec="${i}" aria-label="${recording ? 'Dừng ghi' : b.voice ? 'Ghi lại ghi chú giọng nói' : 'Ghi chú bằng giọng nói'}">${recording ? STOP : MIC}</button>${
    recording ? `<span class="vn-t" id="vnTime">${fmt((Date.now() - rec.t0) / 1000)}</span>` : ''}</span>`;
}

const refresh = () => app.renderBookmarks?.();

async function putBlob(id, blob) { await store.put('content', { id, blob }); }
async function getBlob(id) { return (await store.get('content', id))?.blob || null; }
async function delBlob(id) {
  store.mem.content.delete(id);
  if (store.db) try { await store.tx('content', 'readwrite', s => s.delete(id)); } catch {}
}

async function startRec(b) {
  if (rec) return stopRec();
  stopPlay();
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { toast('Máy này không ghi âm được.', true); return; }
  if (R.playing) app.player.pause();
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
  catch { toast('Chưa có quyền dùng micro. Hãy cho phép trong Cài đặt của máy.', true); return; }
  const type = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'].find(t => MediaRecorder.isTypeSupported?.(t)) || '';
  const mr = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 32000 } : undefined);
  const r = rec = { mr, chunks: [], b, t0: Date.now(), book: R.meta };
  mr.ondataavailable = e => e.data.size && r.chunks.push(e.data);
  mr.onstop = async () => {
    stream.getTracks().forEach(t => t.stop());
    clearInterval(r.timer); rec = null;
    const dur = (Date.now() - r.t0) / 1000;
    if (dur < 0.8 || !r.chunks.length) { toast('Ghi âm quá ngắn.'); refresh(); return; }
    const old = b.voice?.id;
    const id = `voice:${r.book.id}:${Date.now()}`;
    await putBlob(id, new Blob(r.chunks, { type: mr.mimeType || type || 'audio/webm' }));
    b.voice = { id, dur: Math.round(dur) };
    await store.put('meta', r.book);
    if (old) delBlob(old);
    toast('Đã lưu ghi chú giọng nói');
    refresh();
  };
  mr.start(1000);
  r.timer = setInterval(() => {
    const s = (Date.now() - r.t0) / 1000;
    const el = $('#vnTime'); if (el) el.textContent = fmt(s);
    if (s >= MAX_SEC) stopRec();
  }, 500);
  refresh();
}
function stopRec() { if (rec && rec.mr.state !== 'inactive') rec.mr.stop(); }

function stopPlay() {
  if (audio) { audio.pause(); URL.revokeObjectURL(audio.src); audio = null; }
  if (playingId) { playingId = null; refresh(); }
}
async function play(b) {
  if (playingId === b.voice.id) return stopPlay();
  stopPlay();
  const blob = await getBlob(b.voice.id);
  if (!blob) { toast('Không tìm thấy bản ghi.', true); return; }
  if (R.playing) app.player.pause();
  audio = new Audio(URL.createObjectURL(blob));
  playingId = b.voice.id;
  audio.onended = stopPlay;
  audio.play().catch(() => { toast('Không phát được bản ghi.', true); stopPlay(); });
  refresh();
}

function dropVoiceNote(b) { if (b?.voice) { if (playingId === b.voice.id) stopPlay(); delBlob(b.voice.id); } }

export function init() {
  app.voiceNoteBtns = voiceNoteBtns;
  app.dropVoiceNote = dropVoiceNote;
  // Chạy trước trình xử lý của bookmarks.js (gắn sau trên cùng phần tử) nhờ capture
  $('#bmList').addEventListener('click', e => {
    const r = e.target.closest('[data-vnrec]'), p = e.target.closest('[data-vnplay]');
    if (!r && !p) return;
    e.stopPropagation();
    const b = bms()[+(r || p).dataset[r ? 'vnrec' : 'vnplay']]; if (!b) return;
    if (r) (rec ? stopRec() : startRec(b)); else play(b);
  }, true);
  // Rời trình đọc / ẩn app: dừng ghi và phát
  document.addEventListener('visibilitychange', () => { if (document.hidden) { stopRec(); stopPlay(); } });
  new MutationObserver(() => { if ($('#readView').hidden) { stopRec(); stopPlay(); } })
    .observe($('#readView'), { attributes: true, attributeFilter: ['hidden'] });
}
