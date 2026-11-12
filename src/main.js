// Đọc Hộ: phần giao diện (tủ sách + trình đọc).
// Luồng chính:
//   openBook() → chuẩn bị câu cho mọi chương → gửi cho bộ phát (player.load)
//   bấm phát → player.play(ch, idx) → bộ phát báo onProgress(ch, idx) → tô sáng câu đó

import { App } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import { $, toast, showStatus, hideStatus } from './ui.js';
import { esc, clamp, norm, prepareChapter } from './text.js';
import { store, LS } from './store.js';
import { makeBook, parsePlain, parseFile, onParseStatus } from './parsers.js';
import { sampleBook } from './sample.js';
import { WebPlayer } from './player-web.js';
import { NativePlayer, isNative } from './player-native.js';

/* ================= Cài đặt ================= */
const settings = Object.assign({ rate: 1, fs: 20, lh: 1.75, face: 'serif', rt: 'auto', wake: true }, LS.get('settings', {}));
function saveSettings() { LS.set('settings', settings); applyReaderStyle(); }
const fmtRate = r => (Math.round(r * 100) / 100).toString().replace('.', ',') + '×';
function applyReaderStyle() {
  $('#readView').dataset.rt = settings.rt;
  const tx = $('#text');
  tx.style.setProperty('--fs', settings.fs + 'px');
  tx.style.setProperty('--lh', settings.lh);
  tx.style.setProperty('--rface', settings.face === 'sans' ? 'var(--f-ui)' : 'var(--f-book)');
  $('#rateChip').textContent = fmtRate(settings.rate);
}

/* ================= Trạng thái trình đọc ================= */
const R = { meta: null, content: null, prep: [], ch: 0, idx: 0, sents: [], cum: [], playing: false };
const HL = (window.CSS && CSS.highlights && window.Highlight) ? new Highlight() : null;
if (HL) CSS.highlights.set('dh-word', HL);

const player = (isNative ? new NativePlayer(handlersFor()) : new WebPlayer(handlersFor()));
player.setRate(settings.rate);

function handlersFor() {
  return {
    onProgress(ch, idx, bookId) {
      if (!R.meta || (bookId && bookId !== R.meta.id)) return;
      if (ch !== R.ch) renderChapter(ch, false);
      R.idx = idx; mark(idx);
    },
    onState(playing) { R.playing = playing; setPlayIcon(); },
    onEnded() { toast('Bạn đã nghe hết cuốn sách.'); },
    onSleep() { setSleep(null, false); toast('Hẹn giờ: đã tạm dừng'); },
    onError(msg) { toast(msg || 'Có lỗi khi đọc', true); },
    onWord(idx, ci, cl) { markWord(idx, ci, cl); },
    onDownload(e) { updateDownload(e); },
    onVoicesChanged() { if (!$('#setDrawer').hidden) renderVoices(); }
  };
}

/* ================= Tủ sách ================= */
function coverHTML(m) {
  return `<button class="cover" type="button" data-open="${m.id}" style="--h:${m.hue}" aria-label="Mở ${esc(m.title)}">` +
    (m.cover
      ? `<img src="${m.cover}" alt="">`
      : `<span class="ct">${esc(m.title)}</span>${m.author ? `<span class="ca">${esc(m.author)}</span>` : ''}<span class="cf">${esc(m.format)}</span>`) +
    (m.lastOpened && bookPct(m) >= 99 ? '<span class="done-badge" title="Đã nghe xong"><svg class="ic"><use href="#i-check"/></svg></span>' : '') +
    '</button>';
}
function bookPct(m) {
  const tot = m.chLen.reduce((a, b) => a + b, 0) || 1;
  const done = m.chLen.slice(0, m.pos.ch).reduce((a, b) => a + b, 0) + (m.pos.frac || 0) * (m.chLen[m.pos.ch] || 0);
  return Math.round(done / tot * 100);
}
const lib = { q: '', f: LS.get('filter', 'all'), sort: LS.get('sort', 'recent') };
const fold = s => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
const isDone = m => bookPct(m) >= 99;
function shelfView(all) {
  const q = fold(lib.q.trim());
  let list = all.filter(m =>
    (!q || fold(m.title).includes(q) || fold(m.author).includes(q)) &&
    (lib.f === 'all' || (lib.f === 'new' && !m.lastOpened) || (lib.f === 'done' && isDone(m)) ||
     (lib.f === 'reading' && m.lastOpened && !isDone(m))));
  const by = {
    recent: (a, b) => (b.lastOpened || b.added) - (a.lastOpened || a.added),
    added: (a, b) => b.added - a.added,
    title: (a, b) => a.title.localeCompare(b.title, 'vi')
  }[lib.sort];
  return list.sort(by);
}

async function renderLibrary() {
  const all = await store.all();
  const books = shelfView(all);
  $('#shelfCount').textContent = all.length ? all.length + ' cuốn' : '';
  $('#searchIn').value = lib.q; $('#sortSel').value = lib.sort;
  for (const b of $('#filters').children) b.setAttribute('aria-pressed', b.dataset.f === lib.f);
  const g = $('#grid');
  if (all.length && !books.length) {
    g.style.display = 'block';
    g.innerHTML = `<p class="no-match">Không có sách nào khớp${lib.q ? ` với “${esc(lib.q)}”` : ''}.</p>`;
  } else if (!books.length) {
    g.style.display = 'block';
    g.innerHTML = '<div class="empty"><strong>Tủ sách trống</strong>Bấm “Thêm sách” để chọn tệp EPUB, PDF, DOCX hoặc TXT.</div>';
  } else {
    g.style.display = '';
    g.innerHTML = books.map((m, i) => {
      const pct = bookPct(m);
      return `<article class="book" style="animation-delay:${Math.min(i, 12) * 25}ms">${coverHTML(m)}
        <div><h3 class="b-title">${esc(m.title)}</h3><p class="b-sub">${esc(m.author || m.format)} · ${m.chLen.length} phần</p></div>
        <div class="bar"><i style="width:${pct}%"></i></div>
        <div class="b-row"><span>${m.lastOpened ? pct + '%' : 'Chưa nghe'}</span><button class="del" type="button" data-del="${m.id}">Xoá</button></div>
      </article>`;
    }).join('');
  }
  const last = [...all].sort((a, b) => (b.lastOpened || 0) - (a.lastOpened || 0)).find(b => b.lastOpened && !isDone(b));
  $('#continueSlot').innerHTML = last ? `<section class="continue">${coverHTML(last)}<div class="cont-body">
      <p class="eyebrow">Đang nghe</p><h2>${esc(last.title)}</h2>
      <p class="sub">${esc(last.chTitle || ('Phần ' + (last.pos.ch + 1)))} · đã nghe ${bookPct(last)}%</p>
      <div class="row"><button class="btn primary" type="button" data-open="${last.id}" data-autoplay="1"><svg class="ic"><use href="#i-play"/></svg>Nghe tiếp</button>
      <div class="bar"><i style="width:${bookPct(last)}%"></i></div></div></div></section>` : '';
  renderVoiceNote();
}

async function renderVoiceNote() {
  const el = $('#voiceNote');
  if (isNative) {
    const r = await player.listVoices().catch(() => null);
    const cur = r?.voices.find(v => v.id === r.current);
    el.className = 'voice-note';
    el.innerHTML = cur && cur.id !== 'system'
      ? `<b>Đang dùng giọng AI “${esc(cur.name)}”.</b><span>Giọng nằm trong máy nên nghe không cần mạng. Đổi giọng trong phần cài đặt khi mở sách.</span>`
      : `<b>Đang dùng giọng đọc có sẵn của Android.</b><span>Mở một cuốn sách, vào cài đặt (biểu tượng thanh trượt) để tải giọng AI tiếng Việt nghe tự nhiên hơn.</span>`;
    return;
  }
  el.className = 'voice-note';
  el.innerHTML = '<b>Bạn đang chạy thử trên trình duyệt.</b><span>Giọng đọc lấy từ trình duyệt. Bản Android dùng giọng AI sherpa-onnx và đọc được khi tắt màn hình.</span>';
}

async function importFiles(files) {
  for (const f of files) {
    showStatus(`Đang thêm “${f.name}”…`);
    try {
      const b = makeBook(await parseFile(f));
      if (!b.content.chapters.length) throw new Error(`“${f.name}” không có chữ để đọc. Nếu là PDF scan (ảnh chụp), cần nhận dạng chữ (OCR) trước.`);
      await store.put('meta', b.meta); await store.put('content', b.content);
      toast(`Đã thêm “${b.meta.title}”`);
    } catch (e) { console.error(e); toast(e.message || 'Không thêm được tệp này.', true); }
  }
  hideStatus(); renderLibrary();
}
onParseStatus(showStatus);

/* ================= Trình đọc ================= */
async function openBook(id, autoplay = false) {
  const meta = await store.get('meta', id), content = await store.get('content', id);
  if (!meta || !content) { toast('Không mở được cuốn này.', true); return; }
  R.meta = meta; R.content = content;
  R.prep = content.chapters.map(prepareChapter);
  meta.lastOpened = Date.now(); store.put('meta', meta);
  $('#libView').hidden = true; $('#readView').hidden = false; document.body.classList.add('reading');
  $('#rBook').textContent = meta.title;
  syncStatusBar();

  showStatus('Đang chuẩn bị sách…');
  try { await player.load(meta.id, meta, R.prep); } catch (e) { toast('Không gửi được sách sang bộ đọc: ' + e.message, true); }
  hideStatus();

  // Bộ phát Android có thể đang phát chính cuốn này ở chế độ nền
  const st = await player.getState();
  let ch = meta.pos.ch || 0, s = meta.pos.s || 0;
  const saved = await player.position(meta.id);
  if (saved) { ch = saved.ch; s = saved.idx; }
  if (st && st.bookId === meta.id && st.playing) { ch = st.ch; s = st.idx; R.playing = true; }
  else R.playing = false;
  setPlayIcon();
  renderChapter(ch, true);
  R.idx = clamp(s, 0, Math.max(0, R.sents.length - 1));
  mark(R.idx, true);

  if (autoplay && !R.playing) play();
  else if (!LS.get('tipShown', false)) { toast('Chạm vào câu bất kỳ để nghe từ chỗ đó'); LS.set('tipShown', true); }
}

function closeBook() {
  if (R.playing) player.pause();
  R.meta = null; R.content = null; R.prep = [];
  $('#readView').hidden = true; $('#libView').hidden = false; document.body.classList.remove('reading');
  renderLibrary(); syncStatusBar();
}

function renderChapter(ch, scrollTop = true) {
  const n = R.prep.length;
  ch = clamp(ch, 0, n - 1); R.ch = ch;
  const p = R.prep[ch];
  let k = 0;
  let html = `<header class="ch-head"><p class="ch-num">Phần ${ch + 1} / ${n}</p><h2 class="ch-title">${
    p.speakTitle ? `<span class="s" data-i="${k++}">${esc(p.title)}</span>` : esc(p.title)}</h2></header>`;
  for (const para of p.paras) html += '<p>' + para.map(s => `<span class="s" data-i="${k++}">${esc(s)}</span>`).join(' ') + '</p>';
  html += ch < n - 1
    ? `<button class="next-ch" type="button" id="nextChBtn"><span><small>Phần tiếp theo</small>${esc(R.prep[ch + 1].title)}</span><svg class="ic"><use href="#i-next"/></svg></button>`
    : `<p class="ch-num" style="text-align:center;margin-top:3em">Hết sách</p>`;
  $('#text').innerHTML = html;
  R.sents = [...$('#text').querySelectorAll('.s')];
  R.cum = []; let acc = 0;
  for (const s of R.sents) { R.cum.push(acc); acc += s.textContent.length; }
  R.cum.push(acc);
  $('#rChap').textContent = p.title;
  $('#seek').max = Math.max(0, R.sents.length - 1);
  $('#chPrev').disabled = ch === 0; $('#chNext').disabled = ch >= n - 1;
  if (scrollTop) $('#scroller').scrollTop = 0;
}

let userScrollAt = 0, saveT;
function mark(i, forceScroll = false) {
  $('#text .s.on')?.classList.remove('on');
  if (HL) HL.clear();
  const el = R.sents[i]; if (!el) return;
  el.classList.add('on');
  if (forceScroll || Date.now() - userScrollAt > 6000) ensureVisible(el, forceScroll);
  $('#seek').value = i;
  $('#posLbl').textContent = `${i + 1}/${R.sents.length}`;
  const m = R.meta;
  m.pos = { ch: R.ch, s: i, frac: R.cum[i] / (R.cum[R.cum.length - 1] || 1) };
  m.chTitle = R.prep[R.ch].title;
  $('#pctLbl').textContent = bookPct(m) + '%';
  const remain = R.cum[R.cum.length - 1] - R.cum[i];
  updateBmUI();
  $('#remainLbl').textContent = `còn ~${Math.max(1, Math.round(remain / (14 * settings.rate) / 60))} phút phần này`;
  clearTimeout(saveT); saveT = setTimeout(() => store.put('meta', m), 500);
}
function ensureVisible(el, instant) {
  const sc = $('#scroller'); const r = el.getBoundingClientRect(), s = sc.getBoundingClientRect();
  if (r.top < s.top + s.height * 0.15 || r.bottom > s.top + s.height * 0.7) {
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    sc.scrollTo({ top: sc.scrollTop + (r.top - s.top) - s.height * 0.3, behavior: instant || reduce ? 'auto' : 'smooth' });
  }
  $('#followBtn').hidden = true;
}
function markWord(i, ci, cl) {
  if (!HL || i !== R.idx) return;
  const tn = R.sents[i]?.firstChild; if (!tn || tn.nodeType !== 3) return;
  const t = tn.nodeValue; if (ci == null || ci >= t.length) return;
  const end = cl ? ci + cl : (() => { const k = t.slice(ci).search(/[\s,.;:!?…”"]/); return k <= 0 ? t.length : ci + k; })();
  try { const r = new Range(); r.setStart(tn, ci); r.setEnd(tn, Math.min(end, t.length)); HL.clear(); HL.add(r); } catch {}
}

function play() { if (R.sents.length) player.play(R.ch, R.idx); }
function pause() { player.pause(); }
function toggle() { R.playing ? pause() : play(); }
function goSentence(i) {
  i = clamp(i, 0, R.sents.length - 1);
  if (R.playing) player.play(R.ch, i); else { R.idx = i; mark(i, true); }
}
function goChapter(ch) {
  if (ch < 0 || ch >= R.prep.length) return;
  renderChapter(ch, true); R.idx = 0; mark(0, true);
  if (R.playing) player.play(ch, 0);
}
function setPlayIcon() {
  const b = $('#playBtn');
  b.innerHTML = `<svg class="ic"><use href="#i-${R.playing ? 'pause' : 'play'}"/></svg>`;
  b.setAttribute('aria-label', R.playing ? 'Tạm dừng' : 'Phát');
}

/* ---- Dấu trang: lưu trong meta.bookmarks = [{ch, idx, text, at}] ---- */
const bms = () => (R.meta.bookmarks ||= []);
const bmAt = (ch, idx) => bms().findIndex(b => b.ch === ch && b.idx === idx);
function updateBmUI() {
  if (!R.meta) return;
  const on = bmAt(R.ch, R.idx) >= 0;
  const b = $('#bmBtn');
  b.setAttribute('aria-pressed', on);
  b.setAttribute('aria-label', on ? 'Bỏ đánh dấu câu này' : 'Đánh dấu câu này');
  b.innerHTML = `<svg class="ic"><use href="#i-bookmark${on ? '-on' : ''}"/></svg>`;
  for (const el of R.sents) el.classList.remove('bm');
  for (const m of bms()) if (m.ch === R.ch) R.sents[m.idx]?.classList.add('bm');
}
function toggleBookmark() {
  const i = bmAt(R.ch, R.idx);
  if (i >= 0) { bms().splice(i, 1); toast('Đã bỏ dấu trang'); }
  else {
    bms().push({ ch: R.ch, idx: R.idx, text: R.prep[R.ch].flat[R.idx] || '', at: Date.now() });
    bms().sort((a, b) => a.ch - b.ch || a.idx - b.idx);
    toast('Đã thêm dấu trang');
  }
  store.put('meta', R.meta); updateBmUI();
}
function renderBookmarks() {
  const list = bms();
  $('#bmCount').textContent = list.length ? `(${list.length})` : '';
  $('#bmList').innerHTML = list.length ? list.map((b, i) => `<li class="bm-item">
      <button class="go" type="button" data-bm="${i}"><small>${esc(R.prep[b.ch]?.title || 'Phần ' + (b.ch + 1))} · ${new Date(b.at).toLocaleDateString('vi-VN')}</small><q>${esc(b.text)}</q></button>
      <button class="iconbtn" type="button" data-bmdel="${i}" aria-label="Xoá dấu trang"><svg class="ic"><use href="#i-close"/></svg></button></li>`).join('')
    : '<li class="bm-empty">Chưa có dấu trang nào. Khi nghe tới câu muốn nhớ, bấm biểu tượng dấu trang ở góc trên.</li>';
}
function showTab(bm) {
  $('#tabToc').setAttribute('aria-selected', !bm); $('#tabBm').setAttribute('aria-selected', bm);
  $('#tocList').hidden = bm; $('#bmList').hidden = !bm;
}

/* ---- Màu thanh trạng thái Android theo nền đang hiển thị ---- */
function syncStatusBar() {
  if (!isNative) return;
  const el = $('#readView').hidden ? document.body : $('#readView');
  const bg = getComputedStyle(el).backgroundColor;
  const [r, g, b] = (bg.match(/\d+/g) || [255, 255, 255]).map(Number);
  const dark = (r * 299 + g * 587 + b * 114) / 1000 < 140;
  StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light }).catch(() => {});
  const hex = '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
  StatusBar.setBackgroundColor({ color: hex }).catch(() => {});
}
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => syncStatusBar());

/* ---- Hẹn giờ: bộ phát tự dừng, giao diện chỉ hiển thị đếm ngược ---- */
const SLEEP_STEPS = [null, 15, 30, 45, 60, 'chapter'];
const sleep = { mode: null, end: 0, t: null };
function setSleep(mode, tellPlayer = true) {
  sleep.mode = mode; clearInterval(sleep.t);
  if (typeof mode === 'number') { sleep.end = Date.now() + mode * 60000; sleep.t = setInterval(tickSleep, 1000); }
  if (tellPlayer) player.setSleep(typeof mode === 'number' ? mode : 0, mode === 'chapter');
  tickSleep();
}
function tickSleep() {
  const chip = $('#sleepChip'), lbl = chip.querySelector('span');
  chip.classList.toggle('active', !!sleep.mode);
  if (!sleep.mode) { lbl.textContent = 'Hẹn giờ'; return; }
  if (sleep.mode === 'chapter') { lbl.textContent = 'Hết phần'; return; }
  const left = sleep.end - Date.now();
  if (left <= 0) { lbl.textContent = '0:00'; return; }
  lbl.textContent = `${Math.floor(left / 60000)}:${String(Math.floor(left / 1000) % 60).padStart(2, '0')}`;
}

/* ================= Giọng đọc ================= */
const dlState = {};
async function renderVoices() {
  const box = $('#voiceBox');
  let r;
  try { r = await player.listVoices(); } catch (e) { box.innerHTML = `<p class="hint">Không lấy được danh sách giọng: ${esc(e.message)}</p>`; return; }

  if (player.kind === 'web') {
    const groups = [['Tiếng Việt', v => /^vi/i.test(v.lang)], ['Tiếng Anh', v => /^en/i.test(v.lang)], ['Ngôn ngữ khác', v => !/^(vi|en)/i.test(v.lang)]];
    box.innerHTML = `<select id="voiceSel">${groups.map(([g, f]) => {
      const list = r.voices.filter(f); if (!list.length) return '';
      return `<optgroup label="${g}">${list.map(v => `<option value="${esc(v.id)}"${v.id === r.current ? ' selected' : ''}>${esc(v.name)} (${esc(v.lang)})</option>`).join('')}</optgroup>`;
    }).join('')}</select>
    <div class="vbtns"><button class="btn sm" type="button" data-preview>Nghe thử</button></div>`;
    $('#voiceSel').addEventListener('change', e => player.useVoice(e.target.value));
    return;
  }

  box.innerHTML = `<div class="vlist">${r.voices.map(v => {
    const sel = v.id === r.current;
    const d = dlState[v.id];
    let btns = '';
    if (v.id === 'system') btns = sel ? '' : `<button class="btn sm" type="button" data-use="system">Dùng giọng này</button>`;
    else if (d) btns = `<span class="hint">Đang tải… ${d.pct}%</span>`;
    else if (!v.installed) btns = `<button class="btn sm primary" type="button" data-dl="${v.id}">Tải về</button>`;
    else btns = (sel ? '' : `<button class="btn sm" type="button" data-use="${v.id}">Dùng giọng này</button>`) +
      `<button class="btn sm ghost" type="button" data-rm="${v.id}">Xoá (${v.sizeMb} MB)</button>`;
    const speaker = sel && v.speakers > 1
      ? `<label class="lbl" for="spkIn">Người đọc số <output id="spkOut">${r.speaker}</output></label>
         <input type="range" id="spkIn" min="0" max="${v.speakers - 1}" step="1" value="${r.speaker}">` : '';
    return `<div class="vitem${sel ? ' sel' : ''}" data-v="${v.id}">
      <div class="vhead"><b>${esc(v.name)}</b>${sel ? '<span class="tag">Đang dùng</span>' : ''}</div>
      <p>${esc(v.desc)}</p>
      ${d ? `<div class="dl"><i style="width:${d.pct}%"></i></div>` : ''}
      ${speaker}
      <div class="vbtns">${btns}</div></div>`;
  }).join('')}</div>
  <div class="vbtns" style="margin-top:4px"><button class="btn sm" type="button" data-preview><svg class="ic"><use href="#i-play"/></svg>Nghe thử</button></div>`;

  const spk = $('#spkIn');
  if (spk) {
    spk.addEventListener('input', e => { $('#spkOut').textContent = e.target.value; });
    spk.addEventListener('change', e => player.useVoice(r.current, +e.target.value));
  }
}
function updateDownload(e) {
  const pct = e.total < 0 ? 100 : e.total > 0 ? Math.floor(e.received / e.total * 100) : 0;
  dlState[e.id] = { pct };
  const bar = document.querySelector(`.vitem[data-v="${e.id}"] .dl i`);
  const txt = document.querySelector(`.vitem[data-v="${e.id}"] .vbtns .hint`);
  if (bar) bar.style.width = pct + '%'; else if (!$('#setDrawer').hidden) renderVoices();
  if (txt) txt.textContent = e.total < 0 ? 'Đang kiểm tra giọng…'
    : pct >= 100 ? 'Đang giải nén…' : `Đang tải… ${pct}% (${(e.received / 1048576).toFixed(0)} MB)`;
}
async function onVoiceClick(e) {
  const dl = e.target.closest('[data-dl]'), use = e.target.closest('[data-use]'), rm = e.target.closest('[data-rm]');
  if (e.target.closest('[data-preview]')) { player.preview('Xin chào, đây là giọng đọc bạn vừa chọn. Chúc bạn nghe sách vui vẻ.'); return; }
  if (dl) {
    const id = dl.dataset.dl; dlState[id] = { pct: 0 }; renderVoices();
    try { await player.downloadVoice(id); delete dlState[id]; await player.useVoice(id, 0); toast('Đã tải xong và chuyển sang giọng mới'); }
    catch (err) { delete dlState[id]; toast('Tải giọng thất bại: ' + (err.message || 'kiểm tra kết nối mạng'), true); }
    renderVoices(); return;
  }
  if (use) { await player.useVoice(use.dataset.use, 0); renderVoices(); return; }
  if (rm) {
    if (!rm.classList.contains('armed')) {
      rm.classList.add('armed'); rm.textContent = 'Bấm lần nữa để xoá';
      setTimeout(() => { if (rm.isConnected) renderVoices(); }, 3000);
      return;
    }
    await player.deleteVoice(rm.dataset.rm); toast('Đã xoá giọng'); renderVoices();
  }
}

/* ================= Ngăn kéo / hộp thoại ================= */
function openPanel(id) {
  closePanels(); $('#scrim').hidden = false; $(id).hidden = false;
  if (id === '#tocDrawer') {
    $('#tocList').innerHTML = R.prep.map((c, i) =>
      `<li><button type="button" data-ch="${i}" class="${i === R.ch ? 'cur' : i < R.ch ? 'done' : ''}"><span>${i < R.ch ? '✓' : i + 1}</span><span>${esc(c.title)}</span></button></li>`).join('');
    renderBookmarks(); showTab(false);
    $('#tocList .cur')?.scrollIntoView({ block: 'center' });
  }
  if (id === '#setDrawer') { syncSettingsUI(); renderVoices(); }
}
function closePanels() {
  for (const s of ['#tocDrawer', '#setDrawer', '#pasteModal']) $(s).hidden = true;
  $('#scrim').hidden = true;
}
const anyPanelOpen = () => !$('#scrim').hidden;
function syncSettingsUI() {
  $('#rateIn').value = settings.rate; $('#rateOut').textContent = fmtRate(settings.rate);
  $('#fsIn').value = settings.fs; $('#fsOut').textContent = settings.fs;
  $('#lhIn').value = settings.lh; $('#lhOut').textContent = settings.lh;
  $('#wakeIn').checked = settings.wake;
  $('#wakeField').hidden = isNative; // trên Android, bộ phát nền đã giữ cho máy đọc tiếp khi tắt màn hình
  for (const b of $('#rtSeg').children) b.setAttribute('aria-pressed', b.dataset.v === settings.rt);
  for (const b of $('#faceSeg').children) b.setAttribute('aria-pressed', b.dataset.v === settings.face);
}

/* ================= Gắn sự kiện ================= */
function wire() {
  $('#fileIn').addEventListener('change', e => { const f = [...e.target.files]; e.target.value = ''; if (f.length) importFiles(f); });
  $('#pasteBtn').addEventListener('click', () => { $('#scrim').hidden = false; $('#pasteModal').hidden = false; $('#pasteText').focus(); });
  $('#pasteForm').addEventListener('submit', async e => {
    e.preventDefault();
    const text = $('#pasteText').value.trim();
    if (!text) { toast('Hãy dán nội dung trước đã.', true); return; }
    const title = $('#pasteTitle').value.trim() || norm(text.slice(0, 40)) + '…';
    const b = makeBook({ ...parsePlain(text, title), format: 'VĂN BẢN' });
    await store.put('meta', b.meta); await store.put('content', b.content);
    $('#pasteText').value = ''; $('#pasteTitle').value = '';
    closePanels(); renderLibrary(); openBook(b.meta.id);
  });

  document.addEventListener('click', async e => {
    const open = e.target.closest('[data-open]');
    if (open) { openBook(open.dataset.open, !!open.dataset.autoplay); return; }
    const del = e.target.closest('[data-del]');
    if (del) {
      if (!del.classList.contains('armed')) {
        del.classList.add('armed'); del.textContent = 'Bấm lần nữa để xoá';
        setTimeout(() => { if (del.isConnected) { del.classList.remove('armed'); del.textContent = 'Xoá'; } }, 3000);
      } else { await store.del(del.dataset.del); renderLibrary(); toast('Đã xoá khỏi tủ sách'); }
      return;
    }
    if (e.target.closest('[data-close]') || e.target.id === 'scrim') { closePanels(); return; }
    const chb = e.target.closest('[data-ch]');
    if (chb) { closePanels(); goChapter(+chb.dataset.ch); }
  });

  $('#backBtn').addEventListener('click', closeBook);
  $('#bmBtn').addEventListener('click', toggleBookmark);
  $('#tabToc').addEventListener('click', () => showTab(false));
  $('#tabBm').addEventListener('click', () => showTab(true));
  $('#bmList').addEventListener('click', e => {
    const go = e.target.closest('[data-bm]'), del = e.target.closest('[data-bmdel]');
    if (go) {
      const b = bms()[+go.dataset.bm]; closePanels();
      if (b.ch !== R.ch) renderChapter(b.ch, false);
      if (R.playing) player.play(b.ch, b.idx); else { R.idx = b.idx; mark(b.idx, true); }
    } else if (del) { bms().splice(+del.dataset.bmdel, 1); store.put('meta', R.meta); renderBookmarks(); updateBmUI(); }
  });

  // Tủ sách: tìm, lọc, sắp xếp
  let searchT;
  $('#searchIn').addEventListener('input', e => { clearTimeout(searchT); searchT = setTimeout(() => { lib.q = e.target.value; renderLibrary(); }, 150); });
  $('#filters').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; lib.f = b.dataset.f; LS.set('filter', lib.f); renderLibrary(); });
  $('#sortSel').addEventListener('change', e => { lib.sort = e.target.value; LS.set('sort', lib.sort); renderLibrary(); });
  $('#tocBtn').addEventListener('click', () => openPanel('#tocDrawer'));
  $('#setBtn').addEventListener('click', () => openPanel('#setDrawer'));
  $('#playBtn').addEventListener('click', toggle);
  $('#sPrev').addEventListener('click', () => goSentence(R.idx - 1));
  $('#sNext').addEventListener('click', () => goSentence(R.idx + 1));
  $('#chPrev').addEventListener('click', () => goChapter(R.ch - 1));
  $('#chNext').addEventListener('click', () => goChapter(R.ch + 1));
  $('#text').addEventListener('click', e => {
    if (e.target.closest('#nextChBtn')) { goChapter(R.ch + 1); return; }
    const s = e.target.closest('.s'); if (!s) return;
    if (String(getSelection()).length > 1) return;
    userScrollAt = 0; R.idx = +s.dataset.i;
    player.play(R.ch, R.idx);
  });
  $('#seek').addEventListener('input', e => { R.idx = +e.target.value; mark(R.idx, true); });
  $('#seek').addEventListener('change', () => { if (R.playing) player.play(R.ch, R.idx); });
  $('#rateChip').addEventListener('click', () => {
    const steps = [0.75, 1, 1.25, 1.5, 1.75, 2];
    settings.rate = steps.find(s => s > settings.rate + 0.01) || steps[0];
    saveSettings(); player.setRate(settings.rate); mark(R.idx);
  });
  $('#sleepChip').addEventListener('click', () => {
    const next = SLEEP_STEPS[(SLEEP_STEPS.indexOf(sleep.mode) + 1) % SLEEP_STEPS.length];
    setSleep(next);
    toast(next === null ? 'Đã tắt hẹn giờ' : next === 'chapter' ? 'Sẽ dừng khi hết phần này' : `Sẽ dừng sau ${next} phút`);
  });

  const sc = $('#scroller');
  const userScroll = () => { userScrollAt = Date.now(); };
  sc.addEventListener('wheel', userScroll, { passive: true });
  sc.addEventListener('touchmove', userScroll, { passive: true });
  sc.addEventListener('scroll', () => {
    if (!R.playing || Date.now() - userScrollAt > 6000) return;
    const el = R.sents[R.idx]; if (!el) return;
    const r = el.getBoundingClientRect(), s = sc.getBoundingClientRect();
    $('#followBtn').hidden = r.bottom > s.top && r.top < s.bottom;
  }, { passive: true });
  $('#followBtn').addEventListener('click', () => { userScrollAt = 0; ensureVisible(R.sents[R.idx]); });

  // Cài đặt
  $('#voiceBox').addEventListener('click', onVoiceClick);
  $('#rateIn').addEventListener('input', e => { settings.rate = +e.target.value; $('#rateOut').textContent = fmtRate(settings.rate); saveSettings(); });
  $('#rateIn').addEventListener('change', () => player.setRate(settings.rate));
  $('#fsIn').addEventListener('input', e => { settings.fs = +e.target.value; $('#fsOut').textContent = settings.fs; saveSettings(); });
  $('#lhIn').addEventListener('input', e => { settings.lh = +e.target.value; $('#lhOut').textContent = settings.lh; saveSettings(); });
  $('#wakeIn').addEventListener('change', e => { settings.wake = e.target.checked; saveSettings(); });
  $('#rtSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; settings.rt = b.dataset.v; saveSettings(); syncSettingsUI(); syncStatusBar(); });
  $('#faceSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; settings.face = b.dataset.v; saveSettings(); syncSettingsUI(); });

  // Bàn phím (khi chạy thử trên máy tính)
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { closePanels(); return; }
    if ($('#readView').hidden || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '') || anyPanelOpen()) return;
    if (e.key === ' ' && !/BUTTON/.test(document.activeElement?.tagName || '')) { e.preventDefault(); toggle(); }
    else if (e.key === 'ArrowRight') goSentence(R.idx + 1);
    else if (e.key === 'ArrowLeft') goSentence(R.idx - 1);
  });

  // Nút Back của Android: đóng ngăn kéo → về tủ sách → thu nhỏ app (vẫn phát nền)
  if (isNative) {
    App.addListener('backButton', () => {
      if (anyPanelOpen()) closePanels();
      else if (!$('#readView').hidden) closeBook();
      else App.minimizeApp();
    });
    // Quay lại app sau khi nghe nền: đồng bộ vị trí từ bộ phát
    App.addListener('resume', async () => {
      if (!R.meta) return;
      const st = await player.getState();
      if (!st || st.bookId !== R.meta.id) return;
      if (st.ch !== R.ch) renderChapter(st.ch, false);
      R.idx = st.idx; R.playing = st.playing; setPlayIcon(); mark(R.idx, true);
    });
  }
}

/* ================= Khởi động ================= */
(async function boot() {
  wire(); applyReaderStyle(); setPlayIcon();
  await store.init();
  const all = await store.all();
  if (!all.length && !LS.get('seeded', false)) {
    const b = sampleBook();
    await store.put('meta', b.meta); await store.put('content', b.content);
    LS.set('seeded', true);
  }
  renderLibrary(); syncStatusBar();
})();
