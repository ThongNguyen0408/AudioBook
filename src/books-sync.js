// TÍNH NĂNG SÁCH: đồng bộ vị trí đọc/nghe giữa các máy qua Google Drive (giống Kindle "Whispersync").
//
// - Đăng nhập Google bằng plugin Android GoogleSync (plugins/google-sync), chỉ xin quyền "drive.appdata":
//   thư mục ẩn riêng của app trên Drive, không thấy tệp khác của người dùng.
// - Một tệp duy nhất audiobook-sync.json: { v: 1, books: { <khoá sách>: { ch, s, at, dev, name, title, chTitle } } }
//   Khoá sách = tên sách (bỏ dấu) + số chương, để cùng một cuốn trên hai máy khớp nhau dù mã id khác.
// - Ghi: khi vị trí đổi (tối đa 2 phút một lần) và khi app chạy nền.
// - Đọc: khi mở sách và khi quay lại app; nếu máy khác ở chỗ khác và mới hơn thì hỏi có nhảy tới không.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { app, R } from './core.js';
import { $, toast, sheet } from './ui.js';
import { esc } from './text.js';
import { LS } from './store.js';

const isNative = Capacitor.isNativePlatform();
const G = registerPlugin('GoogleSync');
const FILE = 'audiobook-sync.json', API = 'https://www.googleapis.com/drive/v3', UP = 'https://www.googleapis.com/upload/drive/v3';
const EVERY = 120000;

let st = LS.get('sync', { on: false });              // { on, email, last, err }
const dev = LS.get('syncDev', '') || (() => { const d = Math.random().toString(36).slice(2, 10); LS.set('syncDev', d); return d; })();
const localAt = LS.get('syncLocal', {});              // khoá sách -> lúc vị trí đổi trên máy này
const seen = LS.get('syncSeen', {});                  // khoá sách -> mốc của máy khác đã hỏi rồi
let tok = null, tokAt = 0, pending = {}, timer = 0, chain = Promise.resolve(), curId = null, lastPos = '';

function devName() {
  const m = navigator.userAgent.match(/Android [\d.]+; (?:[a-z]{2}[-_][a-z]{2}; )?([^;)]+?)(?: Build|\))/i);
  return (m && m[1].trim()) || 'Máy khác';
}
const fold = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, ' ').trim();
export const bookKey = m => fold(m.title) + '|' + (m.chLen?.length || 0);
const saveSt = () => { LS.set('sync', st); renderUI(); };

/* ---------------- Google + Drive ---------------- */
async function token(interactive = false) {
  if (tok && Date.now() - tokAt < 50 * 60000) return tok;
  const r = await G.authorize({ interactive });
  tok = r.token; tokAt = Date.now(); return tok;
}
async function api(url, opt = {}, retry = true) {
  const t = await token();
  const r = await fetch(url, { ...opt, headers: { ...(opt.headers || {}), Authorization: 'Bearer ' + t } });
  if (r.status === 401 && retry) { await G.clearToken({ token: t }).catch(() => {}); tok = null; return api(url, opt, false); }
  if (!r.ok && r.status !== 404) throw new Error('Google Drive trả lỗi ' + r.status);
  return r;
}
async function fileId() {
  const k = LS.get('syncFile', '');
  if (k) return k;
  const q = encodeURIComponent(`name='${FILE}' and trashed=false`);
  const r = await (await api(`${API}/files?spaces=appDataFolder&q=${q}&fields=files(id)&pageSize=1`)).json();
  const id = r.files?.[0]?.id || '';
  if (id) LS.set('syncFile', id);
  return id;
}
async function readRemote() {
  const id = await fileId();
  if (!id) return { v: 1, books: {} };
  const r = await api(`${API}/files/${id}?alt=media`);
  if (r.status === 404) { LS.set('syncFile', ''); return readRemote(); }
  try { const d = await r.json(); return d && d.books ? d : { v: 1, books: {} }; } catch { return { v: 1, books: {} }; }
}
async function writeRemote(data) {
  const body = JSON.stringify(data), id = await fileId();
  if (id) { await api(`${UP}/files/${id}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body }); return; }
  const b = 'ab' + Math.random().toString(36).slice(2);
  const multi = `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: FILE, parents: ['appDataFolder'] })}\r\n`
    + `--${b}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${b}--`;
  const r = await (await api(`${UP}/files?uploadType=multipart&fields=id`, { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body: multi })).json();
  if (r.id) LS.set('syncFile', r.id);
}
/** Chạy lần lượt, không để hai lần đọc-ghi chồng nhau. */
const queue = fn => (chain = chain.then(fn, fn));

/* ---------------- Ghi vị trí của máy này ---------------- */
function push() {
  clearTimeout(timer); timer = 0;
  if (!st.on || !Object.keys(pending).length) return chain;
  return queue(async () => {
    const mine = pending; pending = {};
    try {
      const data = await readRemote();
      for (const [k, p] of Object.entries(mine)) if (!data.books[k] || (data.books[k].at || 0) <= p.at) data.books[k] = p;
      await writeRemote(data);
      st.last = Date.now(); st.err = ''; saveSt();
    } catch (e) {
      for (const [k, p] of Object.entries(mine)) if (!pending[k]) pending[k] = p; // giữ lại, lần sau gửi tiếp
      st.err = e.message; saveSt();
    }
  });
}

function onSentence(ch, idx) {
  const m = R.meta; if (!st.on || !m) return;
  if (m.id !== curId) { curId = m.id; lastPos = ch + ':' + idx; check(); return; } // vừa mở sách: chỉ khôi phục, chưa phải đổi vị trí
  if (lastPos === ch + ':' + idx) return;
  lastPos = ch + ':' + idx;
  const k = bookKey(m), at = Date.now();
  localAt[k] = at; LS.set('syncLocal', localAt);
  pending[k] = { ch, s: idx, at, dev, name: devName(), title: m.title, chTitle: R.prep[ch]?.title || '' };
  if (!timer) timer = setTimeout(push, EVERY);
}

/* ---------------- Đọc vị trí của máy khác ---------------- */
function ago(t) {
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? 'vừa xong' : m < 60 ? m + ' phút trước' : m < 1440 ? Math.round(m / 60) + ' giờ trước' : new Date(t).toLocaleDateString('vi-VN');
}
function check() {
  const m = R.meta; if (!st.on || !m || R.playing) return;
  const k = bookKey(m), id = m.id;
  queue(async () => {
    let data; try { data = await readRemote(); } catch (e) { st.err = e.message; saveSt(); return; }
    const r = data.books[k];
    if (!r || r.dev === dev || R.meta?.id !== id || R.playing || $('#readView').hidden) return;
    if (r.at <= (localAt[k] || 0) || r.at <= (seen[k] || 0)) return;
    if (r.ch === R.ch && Math.abs(r.s - R.idx) <= 2) return;
    if (r.ch >= R.prep.length) return;
    const remember = () => { seen[k] = r.at; LS.set('syncSeen', seen); };
    const quote = R.prep[r.ch]?.flat?.[r.s] || '';
    sheet({
      head: `<b>Tiếp tục từ ${esc(r.name || 'máy khác')}?</b>`,
      body: `<p class="sync-q">${ago(r.at).replace(/^./, c => c.toUpperCase())} bạn đang ở <b>${esc(R.prep[r.ch].title || 'Phần ' + (r.ch + 1))}</b>`
        + (quote ? `:</p><blockquote class="sync-quote">${esc(quote.slice(0, 160))}${quote.length > 160 ? '…' : ''}</blockquote>` : '.</p>'),
      actions: [
        { label: 'Nhảy tới chỗ đó', icon: 'i-next', run: () => { remember(); app.goTo(r.ch, r.s); } },
        { label: 'Ở lại chỗ hiện tại', run: remember }
      ]
    });
  });
}

/* ---------------- Bật / tắt ---------------- */
async function turnOn() {
  try {
    await token(true);
    const r = await (await api(`${API}/about?fields=user(emailAddress)`)).json().catch(() => ({}));
    st = { on: true, email: r.user?.emailAddress || '', last: 0, err: '' }; saveSt();
    toast('Đã bật đồng bộ qua Google Drive.');
    if (R.meta) { curId = null; onSentence(R.ch, R.idx); }
  } catch (e) {
    st.on = false; st.err = e.message || ''; saveSt();
    toast(e.message || 'Không đăng nhập được Google.', true);
  }
}
async function turnOff() {
  await push();
  st = { on: false }; saveSt();
  if (tok) G.clearToken({ token: tok }).catch(() => {});
  tok = null; LS.set('syncFile', '');
  toast('Đã tắt đồng bộ.');
}

function renderUI() {
  const f = $('#syncField'); if (!f) return;
  f.hidden = !isNative;
  $('#syncIn').checked = !!st.on;
  $('#syncNow').hidden = !st.on;
  $('#syncHint').textContent = !st.on
    ? 'Lưu vị trí đọc và nghe của từng sách vào Google Drive của bạn (thư mục riêng của app, không đụng tệp khác). Mở cùng cuốn sách trên máy khác, app hỏi có nhảy tới chỗ đang đọc không.'
      + (st.err ? ' Lỗi lần trước: ' + st.err : '')
    : `Đang đồng bộ${st.email ? ' với ' + st.email : ''}.` + (st.err ? ` Lỗi gần nhất: ${st.err}` : st.last ? ` Lần cuối: ${new Date(st.last).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}.` : '');
}

export function init() {
  app.syncOnSentence = onSentence;
  app.syncNow = () => { push(); check(); };
  renderUI();
  if (!isNative) return;
  $('#syncIn').addEventListener('change', e => { e.target.checked ? turnOn() : turnOff(); });
  $('#syncNow').addEventListener('click', async () => {
    seen[R.meta ? bookKey(R.meta) : ''] = 0;
    await push(); check();
    if (!st.err) toast('Đã đồng bộ.');
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) push();
    else if (st.on && R.meta) check();
  });
}
