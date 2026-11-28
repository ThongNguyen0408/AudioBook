// [Vùng: TÍNH NĂNG SÁCH] Phòng thu = trang "Nghe sau":
//  - Dán chữ hoặc đường link bài báo (tự lấy phần nội dung chính), "Chia sẻ" từ app khác vào AudioBook.
//  - Nút "Dọn chữ": bỏ số trang, dòng lặp lại ở đầu/cuối trang, nối dòng bị ngắt giữa câu.
//  - Xem trước các mục (chương) trước khi tạo.
//  - Hàng "Nghe sau": các bài xếp hàng, nghe lần lượt, nghe xong tự đánh dấu và chuyển bài tiếp theo.
// Mỗi bài là một cuốn trong tủ sách có meta.later = true (bỏ khỏi hàng thì đặt false, sách vẫn còn).

import { app, R } from './core.js';
import { store, LS } from './store.js';
import { $, toast, ago } from './ui.js';
import { esc, norm } from './text.js';
import { makeBook, parsePlain, HEAD } from './parsers.js';
import { fetchArticle, findUrl, isLinkOnly, hostOf } from './books-web.js';

const CPM = 900; // số ký tự nghe được mỗi phút ở tốc độ 1× (khoảng 160 chữ)

/* ================= Dọn chữ ================= */

const PAGE_NO = [
  /^\s*(trang|page|tr\.?)\s*\d{1,4}(\s*(\/|trên|of)\s*\d{1,4})?\s*$/i,
  /^\s*[-–—~·•]*\s*\d{1,4}\s*[-–—~·•]*\s*$/,
  /^\s*\d{1,4}\s*\/\s*\d{1,4}\s*$/,
  /^\s*\[\s*\d{1,4}\s*\]\s*$/
];
const ENDS = /[.!?…:;"”»’)\]]\s*$/;

/** Dọn chữ dán từ PDF / trang web. Trả về { text, pages, joined, repeats }. */
export function cleanText(src) {
  let t = String(src || '').replace(/\r\n?/g, '\n').replace(/[   ]/g, ' ').replace(/[​﻿]/g, '');
  let lines = t.split('\n').map(l => l.replace(/[ \t]+/g, ' ').trim());
  const stat = { pages: 0, joined: 0, repeats: 0 };

  // Số trang đứng một mình
  lines = lines.filter(l => { if (l && PAGE_NO.some(r => r.test(l))) { stat.pages++; return false; } return true; });

  // Dòng ngắn lặp lại nhiều lần (tên sách / tên chương in ở đầu mỗi trang)
  const cnt = new Map();
  for (const l of lines) if (l && l.length < 70) cnt.set(l, (cnt.get(l) || 0) + 1);
  const rep = new Set([...cnt].filter(([l, n]) => n >= 3 && !HEAD.test(l) && /\p{L}/u.test(l) && !/^[*#=~\-–—_. ]+$/.test(l)).map(([l]) => l));
  if (rep.size) lines = lines.filter(l => { if (rep.has(l)) { stat.repeats++; return false; } return true; });

  // Nối dòng bị ngắt giữa câu; dòng trống → ranh giới đoạn
  const out = [];
  let cur = '';
  const flush = () => { if (cur) out.push(cur); cur = ''; };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!l) { flush(); continue; }
    if (!cur) { cur = l; continue; }
    const head = HEAD.test(cur) && cur.length < 120;
    const lower = /^[\p{Ll}\d,;)\]”’»]/u.test(l);
    if (!head && !ENDS.test(cur) && (lower || cur.length >= 45)) {
      // "từ-\nnối" bị gạch nối cuối dòng
      if (/\p{L}-$/u.test(cur) && /^\p{Ll}/u.test(l)) cur = cur.slice(0, -1) + l;
      else cur += ' ' + l;
      stat.joined++;
    } else { flush(); cur = l; }
  }
  flush();
  stat.text = out.join('\n\n');
  return stat;
}

/* ================= Trạng thái biểu mẫu ================= */

const form = { src: null, site: '', busy: false, undo: null, undoT: 0, preview: false };

const words = s => (s.trim() ? s.trim().split(/\s+/).length : 0);
const fmtMin = chars => { const m = Math.max(1, Math.round(chars / CPM)); return m >= 60 ? `${Math.floor(m / 60)} giờ ${m % 60 ? (m % 60) + ' phút' : ''}`.trim() : m + ' phút'; };

function updateCount() {
  const t = $('#stText').value;
  const link = isLinkOnly(t) ? findUrl(t) : '';
  const w = link ? 0 : words(t);
  $('#stCount').textContent = link ? 'Đường link' : w ? `${w.toLocaleString('vi-VN')} chữ · ${fmtMin(t.trim().length)} nghe` : 'Chưa có chữ';
  const box = $('#stLink');
  box.hidden = !link;
  if (link) {
    box.querySelector('b').textContent = hostOf(link) || 'Trang web';
    if (!form.busy) box.querySelector('small').textContent = 'Bấm “Nghe ngay” hoặc “Nghe sau”, AudioBook sẽ lấy phần nội dung chính của bài.';
  }
  $('#stClean').disabled = !!link || w < 5;
  $('#stPrevBtn').disabled = !!link || w < 1;
  if (!link && form.src && !t.trim()) { form.src = null; form.site = ''; }
  if (form.preview) renderPreview();
}

function setBusy(on, msg = '') {
  form.busy = on;
  $('#studioForm').classList.toggle('busy', on);
  for (const b of $('#studioForm').querySelectorAll('button')) b.disabled = on;
  if (msg) $('#stLink small').textContent = msg;
  if (!on) updateCount();
}

/** Biến nội dung đang có trong biểu mẫu thành một "bài" (sách). Đường link thì tải bài về trước. */
async function buildFromForm() {
  const raw = $('#stText').value.trim();
  if (!raw) { toast('Hãy dán chữ hoặc đường link trước đã.', true); $('#stText').focus(); return null; }
  let title = $('#stTitle').value.trim();
  if (isLinkOnly(raw)) {
    const url = findUrl(raw);
    setBusy(true, 'Đang lấy bài viết…');
    try {
      const a = await fetchArticle(url);
      return bookFromArticle(a, title);
    } catch (e) { toast(e.message, true); $('#stLink small').textContent = e.message; return null; }
    finally { setBusy(false); }
  }
  const p = parsePlain(raw, title || norm(raw.slice(0, 48)) + '…');
  if (!p.chapters.length) { toast('Không có chữ để đọc.', true); return null; }
  if (form.src) return makeBook({ ...p, author: form.site, format: 'BÀI WEB' });
  return makeBook({ ...p, format: 'VĂN BẢN' });
}

function bookFromArticle(a, title = '') {
  const b = makeBook({ title: title || a.title, author: a.site, format: 'BÀI WEB', chapters: a.chapters });
  b.meta.src = a.url;
  return b;
}

async function saveBook(b) {
  b.meta.later = true;
  if (form.src && !b.meta.src) b.meta.src = form.src;
  await store.put('meta', b.meta); await store.put('content', b.content);
}

function resetForm() {
  $('#stText').value = ''; $('#stTitle').value = '';
  form.src = null; form.site = ''; form.preview = false; form.undo = null;
  $('#stPreview').hidden = true; $('#stPrevBtn').setAttribute('aria-pressed', 'false');
  resetCleanBtn(); updateCount();
}

async function onListenNow(e) {
  e.preventDefault();
  if (form.busy) return;
  const b = await buildFromForm(); if (!b) return;
  await saveBook(b); resetForm();
  app.renderLibrary(); app.openBook(b.meta.id, true);
}
async function onListenLater() {
  if (form.busy) return;
  const b = await buildFromForm(); if (!b) return;
  await saveBook(b); resetForm();
  toast(`Đã thêm vào Nghe sau: “${b.meta.title}”`);
  app.renderLibrary();
}

/* ---------- Dọn chữ (bấm lần nữa trong vài giây để hoàn tác) ---------- */
function resetCleanBtn() {
  clearTimeout(form.undoT); form.undo = null;
  const b = $('#stClean'); b.classList.remove('armed'); b.lastChild.textContent = 'Dọn chữ';
}
function onClean() {
  const ta = $('#stText');
  if (form.undo != null) { ta.value = form.undo; resetCleanBtn(); updateCount(); toast('Đã trả lại chữ như trước'); return; }
  const before = ta.value;
  const r = cleanText(before);
  if (r.text === before.trim()) { toast('Chữ đã gọn rồi, không có gì để dọn.'); return; }
  ta.value = r.text;
  const parts = [r.pages && `bỏ ${r.pages} số trang`, r.repeats && `bỏ ${r.repeats} dòng lặp lại`, r.joined && `nối ${r.joined} dòng bị ngắt`].filter(Boolean);
  toast(parts.length ? 'Đã dọn: ' + parts.join(', ') : 'Đã gộp khoảng trắng thừa');
  updateCount();
  form.undo = before;
  const b = $('#stClean'); b.classList.add('armed'); b.lastChild.textContent = 'Hoàn tác';
  form.undoT = setTimeout(resetCleanBtn, 8000);
}

/* ---------- Xem trước các mục ---------- */
let prevT;
function renderPreview() {
  clearTimeout(prevT);
  prevT = setTimeout(() => {
    const box = $('#stPreview');
    const raw = $('#stText').value.trim();
    if (!raw || isLinkOnly(raw)) { box.innerHTML = '<p class="hint">Chưa có chữ để xem trước.</p>'; return; }
    const { content } = makeBook(parsePlain(raw, 'x'));
    const ch = content.chapters;
    const total = ch.reduce((a, c) => a + c.paras.join(' ').length, 0);
    box.innerHTML = `<p class="stp-sum"><b>${ch.length} mục</b> · ${words(raw).toLocaleString('vi-VN')} chữ · ${fmtMin(total)} nghe</p>
      <ol class="stp-list">${ch.slice(0, 40).map(c => {
        const n = c.paras.join(' ').length;
        return `<li><b>${esc(c.title)}</b><span>${esc(c.paras[0].slice(0, 110))}${c.paras[0].length > 110 ? '…' : ''}</span><small>${c.paras.length} đoạn · ${fmtMin(n)}</small></li>`;
      }).join('')}</ol>
      ${ch.length > 40 ? `<p class="hint">…và ${ch.length - 40} mục nữa.</p>` : ''}
      ${ch.length === 1 && total > 20000 ? '<p class="hint">Chỉ có một mục vì không thấy dòng “Chương 1”, “Phần 2”… Bài dài vẫn tự chia thành nhiều phần khi đọc.</p>' : ''}`;
  }, 120);
}
function onPreview() {
  form.preview = !form.preview;
  $('#stPrevBtn').setAttribute('aria-pressed', String(form.preview));
  $('#stPreview').hidden = !form.preview;
  if (form.preview) renderPreview();
}

/* ================= Hàng "Nghe sau" ================= */

const inQueue = m => !m.sample && (m.later ?? (m.format === 'VĂN BẢN' || m.format === 'BÀI WEB'));
const autoNext = () => LS.get('laterAuto', true);

function queueOf(all) {
  const q = all.filter(inQueue);
  const todo = q.filter(m => !app.isDone(m)).sort((a, b) => a.added - b.added);
  const done = q.filter(m => app.isDone(m)).sort((a, b) => (b.statusAt || b.lastOpened || 0) - (a.statusAt || a.lastOpened || 0));
  return { todo, done };
}

let lastAll = [];
function renderQueue(all = lastAll) {
  lastAll = all;
  const { todo, done } = queueOf(all);
  $('#laterN').textContent = todo.length ? `${todo.length} bài · ${fmtMin(todo.reduce((a, m) => a + left(m), 0))}` : '';
  $('#laterPlay').hidden = !todo.length;
  $('#laterAuto').checked = autoNext();
  $('#laterEmpty').hidden = !!(todo.length || done.length);
  $('#laterList').hidden = !(todo.length || done.length);
  $('#laterList').innerHTML = [...todo, ...done.slice(0, 8)].map(row).join('');
  $('#laterClear').hidden = !done.length;
}
const left = m => (app.bookChars?.(m) || 0) * (1 - (app.bookPct?.(m) || 0) / 100);

function row(m) {
  const done = app.isDone(m);
  const pct = app.bookPct?.(m) || 0;
  const src = m.src ? hostOf(m.src) : m.format === 'VĂN BẢN' ? 'Văn bản dán' : m.author || m.format;
  const st = done ? 'Đã nghe xong' : m.lastOpened ? `${pct}% · còn ${fmtMin(left(m))}` : `${fmtMin(app.bookChars?.(m) || 0)} · ${ago(m.added)}`;
  const playing = R.meta?.id === m.id;
  return `<div class="lq-item${done ? ' done' : ''}${playing ? ' cur' : ''}">
    <button class="lq-check" type="button" data-lqdone="${m.id}" aria-pressed="${done}" aria-label="${done ? 'Bỏ đánh dấu đã nghe' : 'Đánh dấu đã nghe'}: ${esc(m.title)}"><svg class="ic"><use href="#i-check"/></svg></button>
    <button class="row-item" type="button" data-open="${m.id}"${done ? '' : ' data-autoplay="1"'}>
      <span class="row-b"><b>${esc(m.title)}</b><small>${esc(src)} · ${st}</small></span>
      ${!done && m.lastOpened ? `<span class="lq-bar" aria-hidden="true"><i style="width:${pct}%"></i></span>` : ''}
    </button>
    <button class="iconbtn lq-rm" type="button" data-lqrm="${m.id}" aria-label="Bỏ khỏi Nghe sau: ${esc(m.title)}"><svg class="ic"><use href="#i-close"/></svg></button>
  </div>`;
}

async function onQueueClick(e) {
  const d = e.target.closest('[data-lqdone]');
  if (d) {
    const m = await store.get('meta', d.dataset.lqdone); if (!m) return;
    await app.setBookStatus(m.id, !app.isDone(m) ? 'done' : (app.bookPct?.(m) || 0) >= 99 ? 'new' : null);
    return;
  }
  const rm = e.target.closest('[data-lqrm]');
  if (rm) {
    const m = await store.get('meta', rm.dataset.lqrm); if (!m) return;
    m.later = false; await store.put('meta', m);
    if (R.meta?.id === m.id) R.meta.later = false;
    toast('Đã bỏ khỏi Nghe sau (bài vẫn còn trong tủ sách)');
    app.renderLibrary();
  }
}

async function playQueue() {
  const { todo } = queueOf(lastAll);
  if (!todo.length) return;
  app.openBook(todo[0].id, true);
}

/** Bộ phát báo nghe hết một cuốn: bài trong hàng thì đánh dấu xong và phát bài tiếp theo. */
async function onBookEnded(id) {
  const m = id && (R.meta?.id === id ? R.meta : await store.get('meta', id));
  if (!m || !inQueue(m)) return false;
  await app.setBookStatus(m.id, 'done');
  if (R.meta?.id === m.id) { R.meta.status = 'done'; R.meta.statusAt = Date.now(); }
  if (!autoNext()) return false;
  const all = await store.all();
  const next = queueOf(all).todo.find(b => b.id !== m.id);
  if (!next) { toast('Đã nghe hết hàng Nghe sau.'); return true; }
  toast(`Tiếp theo: “${next.title}”`);
  setTimeout(() => app.openBook(next.id, true), 1200);
  return true;
}

/* ================= Nhận "Chia sẻ" từ app khác ================= */

async function receiveShared(s) {
  // Nút phát trên widget "Nghe tiếp" (NowWidget.kt) lúc app đã tắt: mở lại cuốn đó và phát
  if (s?.widgetBook) {
    if (R.meta?.id === s.widgetBook) { if (!R.playing) app.togglePlay?.(); }
    else if (await store.get('meta', s.widgetBook)) app.openBook(s.widgetBook, true);
    return;
  }
  const text = String(s?.text || '').trim();
  if (!text) return;
  const subject = norm(s.subject || '');
  app.goPage?.('studio');
  if (isLinkOnly(text)) {
    const url = findUrl(text);
    // Chrome gửi kèm tiêu đề trang ở phần chữ còn lại hoặc ở subject
    const hint = norm(text.replace(url, '')) || subject;
    toast('Đang lấy bài viết…');
    try {
      const a = await fetchArticle(url);
      const b = bookFromArticle(a, a.title && a.title !== a.site ? '' : hint);
      b.meta.later = true;
      await store.put('meta', b.meta); await store.put('content', b.content);
      toast(`Đã thêm vào Nghe sau: “${b.meta.title}”`);
      app.renderLibrary();
    } catch (e) {
      // Không lấy được: để sẵn đường link trong ô để người dùng thử lại / tự dán chữ
      $('#stText').value = url; $('#stTitle').value = hint; updateCount();
      toast(e.message, true);
    }
    return;
  }
  const p = parsePlain(text, subject || norm(text.slice(0, 48)) + '…');
  if (!p.chapters.length) return;
  const b = makeBook({ ...p, format: 'VĂN BẢN' });
  b.meta.later = true;
  await store.put('meta', b.meta); await store.put('content', b.content);
  toast(`Đã thêm vào Nghe sau: “${b.meta.title}”`);
  app.renderLibrary();
}

/* ================= Khởi động ================= */

export function init() {
  app.renderStudio = renderQueue;   // library-view gọi mỗi khi vẽ lại tủ sách
  app.onBookEnded = onBookEnded;    // playback gọi khi nghe hết một cuốn
  app.cleanText = cleanText;

  $('#stText').addEventListener('input', updateCount);
  $('#stPaste').addEventListener('click', async () => {
    try {
      const t = await navigator.clipboard.readText();
      if (!t) throw 0;
      const ta = $('#stText');
      ta.value = isLinkOnly(t) || !ta.value.trim() ? t : ta.value + '\n\n' + t;
      updateCount();
    } catch { toast('Không đọc được bộ nhớ tạm. Hãy nhấn giữ trong ô chữ rồi chọn Dán.'); $('#stText').focus(); }
  });
  $('#studioForm').addEventListener('submit', onListenNow);
  $('#stLater').addEventListener('click', onListenLater);
  $('#stClean').addEventListener('click', onClean);
  $('#stPrevBtn').addEventListener('click', onPreview);
  $('#laterList').addEventListener('click', onQueueClick);
  $('#laterPlay').addEventListener('click', playQueue);
  $('#laterAuto').addEventListener('change', e => LS.set('laterAuto', e.target.checked));
  $('#laterClear').addEventListener('click', async () => {
    const { done } = queueOf(await store.all());
    for (const m of done) { const x = await store.get('meta', m.id); if (x) { x.later = false; await store.put('meta', x); } }
    toast(`Đã dọn ${done.length} bài đã nghe khỏi hàng`);
    app.renderLibrary();
  });
  updateCount();

  // Chia sẻ: lúc mở app và khi app đang chạy
  const p = app.player;
  if (p?.takeShared) {
    p.onShared?.(s => receiveShared(s));
    // Đợi kho sách mở xong (main.js gọi store.init sau các init; không mở được thì dùng bộ nhớ tạm)
    const wait = async () => { for (let i = 0; i < 100 && !store.db; i++) await new Promise(r => setTimeout(r, 100)); };
    wait().then(async () => receiveShared(await p.takeShared()));
  }
  // Chạy thử trên trình duyệt: ?share=<chữ hoặc link>
  const q = new URLSearchParams(location.search).get('share');
  if (q) setTimeout(() => receiveShared({ text: q }), 800);
}
