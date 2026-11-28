// [Vùng: GIAO DIỆN] Trình đọc: mở/đóng sách, hiển thị chương, tô sáng câu, nút điều khiển,
// hẹn giờ, ngăn kéo (mục lục, cài đặt), thanh trạng thái, phím tắt, nút Back Android.
//
// Hai chế độ (#readView data-mode):
//  - "read":   đọc như máy đọc sách. Lật trang (hoặc cuộn dọc), chạm cạnh trái/phải để sang trang,
//              chạm giữa để hiện/ẩn thanh điều khiển. Vẫn bấm "Nghe" được: trang tự lật theo giọng đọc.
//  - "listen": nghe sách nói. Thanh phát lớn, chạm vào câu để nghe từ câu đó.
// Phân trang nằm trong reader-pages.js.

import { App } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import { app, R, settings, saveSettings, fmtRate } from './core.js';
import { $, toast, hideToast, showStatus, hideStatus } from './ui.js';
import { esc, clamp, prepareChapter } from './text.js';
import { store, LS } from './store.js';
import { isNative } from './player-native.js';
import { pg, MARGINS, isPaged, layout, goPage, pageOf, firstSentenceOnPage, firstVisibleSentence, charsLeft } from './reader-pages.js';

/** Tốc độ đọc bằng mắt ước chừng (ký tự mỗi phút), để báo thời gian đọc còn lại. */
const READ_CPM = 1000;

const HL = (window.CSS && CSS.highlights && window.Highlight) ? new Highlight() : null;
if (HL) CSS.highlights.set('dh-word', HL);

/* ================= Kiểu chữ / nền trang ================= */
function applyReaderStyle() {
  $('#readView').dataset.rt = settings.rt;
  const tx = $('#text');
  tx.style.setProperty('--fs', settings.fs + 'px');
  tx.style.setProperty('--lh', settings.lh);
  tx.style.setProperty('--rface', settings.face === 'sans' ? 'var(--f-ui)' : 'var(--f-book)');
  tx.style.setProperty('--rmargin', (MARGINS[settings.margin] ?? MARGINS.m) + 'px');
  tx.dataset.align = settings.align;
  $('#readView').dataset.flow = settings.flow;
  $('#rateChip').textContent = fmtRate(settings.rate);
  relayout();
}

/* ================= Chế độ Đọc / Nghe ================= */
const mode = () => $('#readView').dataset.mode || 'read';
function setMode(m, remember = true) {
  const v = $('#readView');
  v.dataset.mode = m;
  if (remember) { settings.mode = m; LS.set('settings', settings); }
  const b = $('#modeBtn');
  b.innerHTML = `<svg class="ic st"><use href="#i-${m === 'read' ? 'headphones' : 'book-open'}"/></svg><span>${m === 'read' ? 'Nghe' : 'Đọc'}</span>`;
  b.setAttribute('aria-label', m === 'read' ? 'Chuyển sang chế độ nghe' : 'Chuyển sang chế độ đọc');
  b.title = b.getAttribute('aria-label');
  setChrome(m === 'listen');
  $('#followBtn').textContent = m === 'read' ? 'Về chỗ đang nghe' : 'Về chỗ đang đọc';
  $('#followBtn').hidden = true;
  relayout();
}
/** Hiện/ẩn thanh trên và thanh điều khiển ở chế độ Đọc. */
let chromeT;
function setChrome(on) {
  clearTimeout(chromeT);
  $('#readView').dataset.chrome = on ? 'on' : 'off';
}
const chromeOn = () => $('#readView').dataset.chrome === 'on';

/** Dàn trang lại (đổi cỡ chữ, lề, xoay màn hình…) mà vẫn giữ đúng câu đang đọc. */
function relayout() {
  if ($('#readView').hidden || !R.sents.length) return;
  const anchor = R.sents[R.idx];
  layout();
  if (isPaged()) goPage(pageOf(anchor), false);
  else if (mode() === 'read' && anchor) ensureVisible(anchor, true, true);
  updateReadInfo();
}

/** Lật sang trang kế (dir = 1) hoặc trang trước (dir = -1); hết chương thì sang chương bên cạnh. */
function turn(dir) {
  if (!R.prep.length) return;
  if (!isPaged()) {
    const sc = $('#scroller');
    userScrollAt = Date.now();
    sc.scrollBy({ top: dir * sc.clientHeight * 0.9, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    return;
  }
  const next = pg.page + dir;
  if (next >= 0 && next < pg.pages) goPage(next);
  else if (dir > 0 && R.ch < R.prep.length - 1) { renderChapter(R.ch + 1, true); layout(); goPage(0, false); }
  else if (dir < 0 && R.ch > 0) { renderChapter(R.ch - 1, true); layout(); goPage(pg.pages - 1, false); }
  else { toast(dir > 0 ? 'Đã tới trang cuối sách' : 'Đây là trang đầu tiên'); return; }
  afterPageMove();
}
/** Sau khi lật trang: ghi lại chỗ đang đọc (nếu không đang nghe) và cập nhật dòng trạng thái. */
function afterPageMove() {
  if (R.playing) {
    // Đang nghe mà tự lật đi chỗ khác: tạm thôi lật theo giọng đọc, hiện nút quay về
    userScrollAt = Date.now();
    // Chế độ Đọc: nhớ chỗ đang đọc bằng mắt, thôi tự lật về theo giọng cho tới khi bấm "Về chỗ đang nghe"
    if (mode() === 'read') R.away = { ch: R.ch, idx: firstSentenceOnPage(pg.page) };
    const el = R.sents[R.idx];
    $('#followBtn').hidden = !R.away && (!el || pageOf(el) === pg.page);
    // Lật đúng tới trang giọng đang đọc: lại theo giọng như thường
    if (R.away && R.listen && R.listen.ch === R.ch && R.sents[R.listen.idx] && pageOf(R.sents[R.listen.idx]) === pg.page) { R.away = null; $('#followBtn').hidden = true; }
  } else {
    R.idx = firstSentenceOnPage(pg.page);
    mark(R.idx, false, false);
  }
  updateReadInfo();
}

/** Dòng trạng thái cuối trang và thanh trang. */
function updateReadInfo() {
  if (mode() !== 'read' || !R.meta) return;
  const paged = isPaged();
  const left = charsLeft(paged ? firstSentenceOnPage(pg.page) : R.idx);
  const mins = Math.round(left / READ_CPM);
  $('#footPage').textContent = paged ? `Trang ${pg.page + 1}/${pg.pages} · ${R.prep[R.ch]?.title || ''}` : (R.prep[R.ch]?.title || '');
  $('#footInfo').textContent = `${app.bookPct(R.meta)}% sách · ${mins < 1 ? (left ? 'còn chưa tới 1 phút' : 'hết phần') : `còn ${mins} phút phần này`}`;
  $('#pageSeek').max = Math.max(0, (paged ? pg.pages : R.sents.length) - 1);
  $('#pageSeek').value = paged ? pg.page : R.idx;
  $('#pageLbl').textContent = paged ? `${pg.page + 1}/${pg.pages}` : `${R.idx + 1}/${R.sents.length}`;
  $('#bookPctLbl').textContent = app.bookPct(R.meta) + '%';
  $('#rChPrev').disabled = R.ch === 0; $('#rChNext').disabled = R.ch >= R.prep.length - 1;
  const lb = $('#listenBtn'), ts = ttsStatus();
  lb.innerHTML = R.playing && ts.buf
    ? `<span class="spin" aria-hidden="true"></span><span>${ts.short}</span>`
    : R.playing
    ? '<svg class="ic"><use href="#i-pause"/></svg><span>Tạm dừng nghe</span>'
    : `<svg class="ic st"><use href="#i-headphones"/></svg><span>${paged ? 'Nghe từ trang này' : 'Nghe từ đây'}</span>`;
}

/* ================= Mở / đóng sách ================= */
async function openBook(id, autoplay = false) {
  const player = app.player;
  // Cuốn đang nạp sẵn (đang phát nền hoặc vừa thu nhỏ): chỉ cần hiện lại trình đọc
  if (R.meta && R.meta.id === id && R.prep.length) {
    setMode(autoplay || R.playing ? 'listen' : settings.mode, false);
    showReader();
    relayout();
    if (mode() === 'listen' && R.sents[R.idx]) ensureVisible(R.sents[R.idx], true);
    if (autoplay && !R.playing) play();
    return;
  }
  if (R.playing) player.pause(); // đổi sang cuốn khác: dừng cuốn đang phát
  const meta = await store.get('meta', id), content = await store.get('content', id);
  if (!meta || !content) { toast('Không mở được cuốn này.', true); return; }
  R.meta = meta; R.content = content;
  R.prep = content.chapters.map(prepareChapter);
  meta.lastOpened = Date.now(); store.put('meta', meta);
  $('#rBook').textContent = meta.title;
  setMode(autoplay ? 'listen' : settings.mode, false);
  showReader();

  showStatus('Đang chuẩn bị sách…');
  try { await player.load(meta.id, meta, R.prep); } catch (e) { toast('Không gửi được sách sang bộ đọc: ' + e.message, true); }
  hideStatus();

  // Bộ phát Android có thể đang phát chính cuốn này ở chế độ nền
  const st = await player.getState();
  let ch = meta.pos.ch || 0, s = meta.pos.s || 0;
  // Vị trí Kotlin chỉ được ghi khi đang nghe; lúc đọc chữ (lật trang) chỉ meta.pos thay đổi.
  // Chỉ lấy vị trí Kotlin khi nó mới hơn, nếu không đọc chữ xong mở lại sẽ nhảy về chỗ nghe cũ.
  const saved = await player.position(meta.id);
  if (saved && (saved.at || 0) >= (meta.pos.at || 0)) { ch = saved.ch; s = saved.idx; }
  R.away = null; R.listen = null; hideBack();
  if (st && st.bookId === meta.id && st.playing) { ch = st.ch; s = st.idx; R.playing = true; }
  else R.playing = false;
  if (R.playing) setMode('listen', false);
  setPlayIcon();
  renderChapter(ch, true);
  R.idx = clamp(s, 0, Math.max(0, R.sents.length - 1));
  relayout();
  mark(R.idx, true);

  if (autoplay && !R.playing) play();
  else if (mode() === 'read' && !LS.get('readTipShown', false)) {
    showTapGuide();
    LS.set('readTipShown', true);
  } else if (mode() === 'listen' && !LS.get('tipShown', false)) { toast('Chạm vào câu bất kỳ để nghe từ chỗ đó'); LS.set('tipShown', true); }
}

/**
 * Lúc app khởi động: nếu giọng đọc (Kotlin) vẫn đang phát, mở lại đúng cuốn đó.
 * Gặp khi Android tắt riêng phần giao diện (WebView) lúc máy thiếu bộ nhớ rồi dựng lại,
 * hoặc khi mở lại app từ thông báo. Sách lớn cần giao diện gửi chữ dần, nên phải nạp lại sách.
 */
async function restoreNowPlaying() {
  if (!isNative || R.meta) return;
  const st = await app.player.getState?.();
  if (!st || !st.playing || !st.bookId) return;
  if (!(await store.get('meta', st.bookId))) return;
  await openBook(st.bookId);
}

function showReader() {
  closePanels();
  $('#libView').hidden = true; $('#readView').hidden = false; document.body.classList.add('reading');
  syncStatusBar();
}

/** Lần đầu đọc: phủ một lớp chỉ rõ ba vùng chạm, chạm một lần là tắt. */
function showTapGuide() {
  const g = $('#tapGuide'); g.hidden = false;
  const off = () => { g.hidden = true; };
  g.addEventListener('click', off, { once: true });
}

/** Thu nhỏ trình đọc về trang chính. Sách vẫn nạp sẵn và tiếp tục phát (nút nghe nhanh ở thanh dưới mở lại). */
function closeBook() {
  closePanels(); hideToast(); $('#tapGuide').hidden = true;
  $('#readView').hidden = true; $('#libView').hidden = false; document.body.classList.remove('reading');
  app.renderLibrary(); syncStatusBar();
}

/* ================= Hiển thị chương & câu ================= */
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
    : `<p class="ch-num" style="text-align:center;margin-top:3em">Hết sách</p><div id="nextVolBox"></div>`;
  $('#text').innerHTML = html;
  R.sents = [...$('#text').querySelectorAll('.s')];
  R.cum = []; let acc = 0;
  for (const s of R.sents) { R.cum.push(acc); acc += s.textContent.length; }
  R.cum.push(acc);
  $('#rChap').textContent = p.title;
  $('#seek').max = Math.max(0, R.sents.length - 1);
  $('#chPrev').disabled = ch === 0; $('#chNext').disabled = ch >= n - 1;
  if (scrollTop) $('#scroller').scrollTop = 0;
  // Sách nhiều tập: nút "Tập tiếp" ở cuối (books-series.js), điền sau nên phải dàn trang lại
  if (ch >= n - 1) app.fillNextVolume?.($('#nextVolBox'), R.meta)?.then(ok => {
    if (ok && isPaged() && R.ch === ch) { const p0 = pg.page; layout(); goPage(Math.min(p0, pg.pages - 1), false); }
  });
  app.onChapterRendered?.(ch); // để vùng TÍNH NĂNG SÁCH tô lại ghi chú/đánh dấu nếu cần
  if (isPaged()) { pg.page = 0; layout(); }
}

let userScrollAt = 0, saveT, uiStale = false;
/** Đặt câu đang đọc/nghe. follow = false: chỉ ghi vị trí, không cuộn/lật tới câu đó. */
function mark(i, forceScroll = false, follow = true) {
  // Tiết kiệm pin: màn hình tắt / app chạy nền thì chỉ ghi vị trí, không vẽ lại giao diện.
  // Khi app hiện lại, vẽ một lần ở câu đang đọc (xem visibilitychange trong init).
  if (document.hidden && R.sents[i]) { uiStale = true; savePos(i); return; }
  uiStale = false;
  $('#text .s.on')?.classList.remove('on');
  if (HL) HL.clear();
  const el = R.sents[i]; if (!el) return;
  el.classList.add('on');
  // Giọng đọc đã tới đúng chỗ đang xem: lại lật/cuộn theo giọng như thường
  if (R.away && R.playing && onScreen(el)) R.away = null;
  if (follow && (forceScroll || (!R.away && Date.now() - userScrollAt > 6000))) ensureVisible(el, forceScroll);
  else if (isPaged()) $('#followBtn').hidden = !R.playing || pageOf(el) === pg.page;
  $('#seek').value = i;
  $('#posLbl').textContent = `${i + 1}/${R.sents.length}`;
  const m = R.meta;
  setPos(i);
  $('#pctLbl').textContent = app.bookPct(m) + '%';
  const remain = R.cum[R.cum.length - 1] - R.cum[i];
  $('#remainLbl').textContent = `còn ${Math.max(1, Math.round(remain / (14 * settings.rate) / 60))} phút phần này`;
  updateReadInfo();
  app.updateBmUI?.();
  app.onSentence?.(R.ch, i); // móc cho thống kê, ghi chú… (vùng TÍNH NĂNG SÁCH)
  clearTimeout(saveT); saveT = setTimeout(() => { store.put('meta', m); app.renderMini?.(); }, 500);
}
function onScreen(el) {
  if (isPaged()) return pageOf(el) === pg.page;
  const r = el.getBoundingClientRect(), s = $('#scroller').getBoundingClientRect();
  return r.bottom > s.top && r.top < s.bottom;
}
/**
 * Dừng nghe khi đang đọc bằng mắt ở chỗ khác (R.away): lấy chỗ đang đọc làm vị trí lưu,
 * hiện nút "Về chỗ vừa nghe" vài giây để quay lại chỗ giọng đọc dừng.
 */
let backT;
function onPaused() {
  const a = R.away; R.away = null;
  if (!a || !R.meta || a.ch !== R.ch || !R.sents[a.idx]) return;
  const back = R.listen || { ch: R.meta.pos.ch, idx: R.meta.pos.s };
  R.idx = a.idx; mark(a.idx, false, false);
  if (back.ch === a.ch && back.idx === a.idx) return;
  R.back = back;
  const b = $('#followBtn');
  b.textContent = '↩ Về chỗ vừa nghe'; b.hidden = false;
  clearTimeout(backT); backT = setTimeout(hideBack, 10000);
}
function hideBack() {
  clearTimeout(backT);
  if (!R.back) return;
  R.back = null;
  const b = $('#followBtn');
  b.textContent = mode() === 'read' ? 'Về chỗ đang nghe' : 'Về chỗ đang đọc'; b.hidden = true;
}
function setPos(i) {
  const m = R.meta;
  m.pos = { ch: R.ch, s: i, frac: R.cum[i] / (R.cum[R.cum.length - 1] || 1), at: Date.now() };
  m.chTitle = R.prep[R.ch].title;
}
/** Bản rút gọn của mark() khi màn hình tắt: lưu vị trí + báo thống kê, không đụng tới giao diện. */
function savePos(i) {
  setPos(i);
  app.onSentence?.(R.ch, i);
  const m = R.meta;
  clearTimeout(saveT); saveT = setTimeout(() => store.put('meta', m), 500);
}
function ensureVisible(el, instant, alignTop = false) {
  userScrollAt = 0; // app tự cuộn/lật tới câu: không coi là người dùng cuộn
  if (isPaged()) {
    const k = pageOf(el);
    if (k !== pg.page) goPage(k, !instant);
    $('#followBtn').hidden = true;
    updateReadInfo();
    return;
  }
  const sc = $('#scroller');
  if (alignTop) {
    sc.scrollTop += el.getBoundingClientRect().top - sc.getBoundingClientRect().top - parseFloat(getComputedStyle(sc).paddingTop);
    return;
  } const r = el.getBoundingClientRect(), s = sc.getBoundingClientRect();
  if (r.top < s.top + s.height * 0.15 || r.bottom > s.top + s.height * 0.7) {
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    sc.scrollTo({ top: sc.scrollTop + (r.top - s.top) - s.height * 0.3, behavior: instant || reduce ? 'auto' : 'smooth' });
  }
  $('#followBtn').hidden = true;
}
function markWord(i, ci, cl) {
  if (!HL || i !== R.idx || document.hidden) return;
  const tn = R.sents[i]?.firstChild; if (!tn || tn.nodeType !== 3) return;
  const t = tn.nodeValue; if (ci == null || ci >= t.length) return;
  const end = cl ? ci + cl : (() => { const k = t.slice(ci).search(/[\s,.;:!?…”"]/); return k <= 0 ? t.length : ci + k; })();
  try { const r = new Range(); r.setStart(tn, ci); r.setEnd(tn, Math.min(end, t.length)); HL.clear(); HL.add(r); } catch {}
}

/* ================= Điều khiển phát ================= */
function play() { R.away = null; hideBack(); if (R.sents.length) app.player.play(R.ch, R.idx); }
function toggle() { R.playing ? app.player.pause() : play(); }
function goSentence(i) {
  i = clamp(i, 0, R.sents.length - 1); R.away = null;
  if (R.playing) app.player.play(R.ch, i); else { R.idx = i; mark(i, true); }
}
function goChapter(ch) {
  if (ch < 0 || ch >= R.prep.length) return;
  R.away = null;
  renderChapter(ch, true); R.idx = 0; mark(0, true);
  if (isPaged()) goPage(0, false);
  if (R.playing) app.player.play(ch, 0);
}
/** Nhảy tới một câu bất kỳ (dùng cho dấu trang, ghi chú, tìm kiếm…). */
function goTo(ch, idx) {
  R.away = null;
  if (ch !== R.ch) renderChapter(ch, false);
  if (R.playing) app.player.play(ch, idx); else { R.idx = idx; mark(idx, true); }
}
/**
 * Tình trạng giọng AI (chỉ giọng chạy trên máy): đang chờ tạo giọng, hoặc đang tạo trước cả phần cho máy chậm.
 * buf = đang chờ, không có tiếng; text = dòng mô tả; short = bản ngắn cho nút.
 */
export function ttsStatus() {
  const t = R.tts;
  const mine = t && (!t.bookId || !R.meta || t.bookId === R.meta.id);
  const buf = !!(mine && R.playing && t.buffering);
  if (buf) return { buf, short: t.pct > 0 ? `Đang tạo giọng ${t.pct}%` : 'Đang tạo giọng…',
    text: t.pct > 0 ? `Máy đang tạo trước giọng đọc để nghe liền mạch… ${t.pct}%` : 'Đang tạo giọng đọc…' };
  if (mine && t.working && t.total > 6 && t.ready < t.total)
    return { buf, short: '', text: `Đang tạo trước phần này: ${t.ready}/${t.total} câu` };
  return { buf, short: '', text: '' };
}

function setPlayIcon() {
  const b = $('#playBtn'), ts = ttsStatus();
  b.innerHTML = `<svg class="ic"><use href="#i-${R.playing ? 'pause' : 'play'}"/></svg>`;
  b.setAttribute('aria-label', ts.buf ? 'Đang tạo giọng, bấm để tạm dừng' : R.playing ? 'Tạm dừng' : 'Phát');
  b.classList.toggle('buffering', ts.buf);
  const pl = $('#ttsPrep');
  pl.hidden = !ts.text;
  if (ts.text) pl.innerHTML = `<span class="spin${ts.buf ? '' : ' soft'}" aria-hidden="true"></span>${ts.text}`;
  $('#readView').classList.toggle('playing', R.playing);
  updateReadInfo();
  app.renderMini?.();
}

/* ================= Thanh trạng thái Android ================= */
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

/* ================= Hẹn giờ: bộ phát tự dừng, ở đây chỉ hiển thị ================= */
const SLEEP_STEPS = [null, 15, 30, 45, 60, 'chapter'];
const sleep = { mode: null, end: 0, t: null };
function setSleep(mode, tellPlayer = true) {
  sleep.mode = mode; clearInterval(sleep.t);
  if (typeof mode === 'number') { sleep.end = Date.now() + mode * 60000; sleep.t = setInterval(tickSleep, 1000); }
  if (tellPlayer) app.player.setSleep(typeof mode === 'number' ? mode : 0, mode === 'chapter');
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

/* ================= Ngăn kéo / hộp thoại ================= */
/** Thẻ cài đặt đang chọn ("read" | "listen"); mở lại cài đặt từ tủ sách sẽ về thẻ dùng gần nhất. */
let setTab = 'read';
function showSetTab(tab) {
  setTab = tab === 'listen' ? 'listen' : 'read';
  $('#setDrawer').dataset.tab = setTab;
  $('#setTabRead').setAttribute('aria-selected', setTab === 'read');
  $('#setTabListen').setAttribute('aria-selected', setTab === 'listen');
  $('#setDrawer .body').scrollTop = 0;
}
/* Mục lục: tìm chương theo tên/số, đảo thứ tự (nhớ lựa chọn). */
let tocDesc = LS.get('tocDesc', false);
const foldVi = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
function renderToc() {
  const q = foldVi($('#tocSearch').value.trim());
  const many = R.prep.length > 8;
  $('#tocTools').hidden = !many || $('#tocList').hidden;
  $('#tocOrder').textContent = tocDesc ? '↑ Cuối → đầu' : '↓ Đầu → cuối';
  $('#tocOrder').setAttribute('aria-pressed', tocDesc);
  let idx = R.prep.map((_, i) => i);
  if (q) idx = idx.filter(i => String(i + 1) === q || foldVi(R.prep[i].title).includes(q));
  if (tocDesc) idx.reverse();
  $('#tocList').innerHTML = idx.length ? idx.map(i => { const c = R.prep[i];
    return `<li><button type="button" data-ch="${i}" class="${i === R.ch ? 'cur' : i < R.ch ? 'done' : ''}"><span>${i < R.ch ? '✓' : i + 1}</span><span>${esc(c.title)}</span></button></li>`; }).join('')
    : '<li class="toc-empty">Không thấy chương nào khớp.</li>';
}

/** Mở ngăn kéo. Với cài đặt: tab = "read" | "listen" (bỏ trống: trong trình đọc theo chế độ đang dùng). */
function openPanel(id, tab) {
  closePanels(); $('#scrim').hidden = false; $(id).hidden = false;
  if (id === '#tocDrawer') {
    $('#tocSearch').value = '';
    renderToc();
    app.renderBookmarks?.(); app.showTab?.(false);
    $('#tocList .cur')?.scrollIntoView({ block: 'center' });
  }
  if (id === '#setDrawer') {
    showSetTab(tab || ($('#readView').hidden ? setTab : mode()));
    syncSettingsUI(); app.renderVoices?.();
  }
}
function closePanels() {
  for (const el of document.querySelectorAll('.drawer, .modal, .sheet')) el.hidden = true;
  $('#scrim').hidden = true;
}
const anyPanelOpen = () => !$('#scrim').hidden;
function syncSettingsUI() {
  $('#rateIn').value = settings.rate; $('#rateOut').textContent = fmtRate(settings.rate);
  $('#fsIn').value = settings.fs; $('#fsOut').textContent = settings.fs;
  $('#lhIn').value = settings.lh; $('#lhOut').textContent = String(settings.lh).replace('.', ',');
  $('#wakeIn').checked = settings.wake;
  $('#wakeField').hidden = isNative; // trên Android, bộ phát nền đã giữ cho máy đọc tiếp khi tắt màn hình
  for (const b of $('#rtSeg').children) b.setAttribute('aria-pressed', b.dataset.v === settings.rt);
  for (const b of $('#faceSeg').children) b.setAttribute('aria-pressed', b.dataset.v === settings.face);
  for (const [id, key] of [['#flowSeg', 'flow'], ['#marginSeg', 'margin'], ['#alignSeg', 'align']])
    for (const b of $(id).children) b.setAttribute('aria-pressed', b.dataset.v === settings[key]);
  for (const b of $('#rateChips').children) b.setAttribute('aria-pressed', Math.abs(+b.dataset.rate - settings.rate) < 0.01);
  for (const b of $('#sleepChips').children) b.setAttribute('aria-pressed', String(sleep.mode ?? 'off') === b.dataset.sleep);
  updatePreview();
}
/** Ô xem trước trong thẻ Đọc: nền, kiểu chữ, cỡ chữ, giãn dòng, căn chữ, lề như trang sách thật. */
function updatePreview() {
  const p = $('#setPreview'); if (!p) return;
  p.dataset.rt = settings.rt;
  const t = p.querySelector('.pv-text');
  t.style.fontFamily = settings.face === 'sans' ? 'var(--f-ui)' : 'var(--f-book)';
  t.style.fontSize = Math.round(settings.fs * 0.85) + 'px';
  t.style.lineHeight = settings.lh;
  t.style.textAlign = settings.align === 'justify' ? 'justify' : 'left';
  t.style.paddingInline = ({ s: 6, m: 14, l: 26 })[settings.margin] + 'px';
}

/* ================= Gắn sự kiện ================= */
export function init() {
  app.restoreNowPlaying = restoreNowPlaying;
  app.togglePlay = toggle;
  Object.assign(app, {
    applyReaderStyle, openBook, closeBook, renderChapter, mark, markWord, setPlayIcon,
    goTo, goChapter, setSleep, openPanel, closePanels, syncStatusBar, setReaderMode: setMode, onPaused
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => syncStatusBar());
  // Mở lại màn hình: vẽ câu đang đọc một lần (lúc tắt màn hình mark() chỉ ghi vị trí)
  document.addEventListener('visibilitychange', () => {
    // Rời app: ghi vị trí ngay, không đợi hẹn giờ 500ms (app có thể bị tắt trước đó)
    if (document.hidden && saveT && R.meta) { clearTimeout(saveT); saveT = null; store.put('meta', R.meta); }
    if (!document.hidden && uiStale && R.meta && R.sents[R.idx]) mark(R.idx);
  });

  document.addEventListener('click', e => {
    const open = e.target.closest('[data-open]');
    if (open) { openBook(open.dataset.open, !!open.dataset.autoplay); return; }
    if (e.target.closest('[data-close]') || e.target.id === 'scrim') { closePanels(); return; }
    const chb = e.target.closest('[data-ch]');
    if (chb) { closePanels(); goChapter(+chb.dataset.ch); }
  });

  $('#backBtn').addEventListener('click', closeBook);
  $('#tocBtn').addEventListener('click', () => openPanel('#tocDrawer'));
  $('#tocSearch').addEventListener('input', renderToc);
  $('#tocOrder').addEventListener('click', () => {
    tocDesc = !tocDesc; LS.set('tocDesc', tocDesc); renderToc();
    $('#tocList .cur')?.scrollIntoView({ block: 'center' });
  });
  $('#setBtn').addEventListener('click', () => openPanel('#setDrawer', mode()));
  $('#setDrawer .tabs').addEventListener('click', e => { const b = e.target.closest('[data-settab]'); if (b) showSetTab(b.dataset.settab); });
  $('#playBtn').addEventListener('click', toggle);
  $('#sPrev').addEventListener('click', () => goSentence(R.idx - 1));
  $('#sNext').addEventListener('click', () => goSentence(R.idx + 1));
  $('#chPrev').addEventListener('click', () => goChapter(R.ch - 1));
  $('#chNext').addEventListener('click', () => goChapter(R.ch + 1));
  $('#text').addEventListener('click', e => {
    if (e.target.closest('#nextChBtn')) { goChapter(R.ch + 1); return; }
    if (mode() === 'read') return; // chế độ Đọc: chạm để lật trang (xem trình xử lý trên #scroller)
    const s = e.target.closest('.s'); if (!s) return;
    if (String(getSelection()).length > 1) return;
    userScrollAt = 0; R.idx = +s.dataset.i;
    app.player.play(R.ch, R.idx);
  });
  // Nhấn giữ một câu: ghi chú / tô màu (sổ tay của vùng TÍNH NĂNG SÁCH)
  $('#text').addEventListener('contextmenu', e => {
    const s = e.target.closest('.s'); if (!s || !app.editNote) return;
    e.preventDefault(); app.editNote(R.ch, +s.dataset.i);
  });
  $('#seek').addEventListener('input', e => { R.idx = +e.target.value; mark(R.idx, true); });
  $('#seek').addEventListener('change', () => { if (R.playing) app.player.play(R.ch, R.idx); });
  $('#rateChip').addEventListener('click', () => {
    const steps = [0.75, 1, 1.25, 1.5, 1.75, 2];
    settings.rate = steps.find(s => s > settings.rate + 0.01) || steps[0];
    saveSettings(); app.player.setRate(settings.rate); mark(R.idx);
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
    const vis = onScreen(el);
    $('#followBtn').hidden = vis;
    // Chế độ Đọc dạng cuộn: nhớ chỗ đang đọc bằng mắt (xem afterPageMove)
    if (mode() === 'read' && !isPaged()) R.away = vis ? null : { ch: R.ch, idx: firstVisibleSentence() };
  }, { passive: true });
  $('#followBtn').addEventListener('click', () => {
    if (R.back) { const b = R.back; hideBack(); goTo(b.ch, b.idx); return; }
    userScrollAt = 0;
    if (R.away) {
      R.away = null;
      // Đã lật sang phần khác: vẽ lại phần giọng đang đọc
      const l = R.listen;
      if (l && l.ch !== R.ch) { renderChapter(l.ch, false); R.idx = l.idx; mark(R.idx, true); return; }
    }
    ensureVisible(R.sents[R.idx]);
  });

  // Cài đặt hiển thị
  $('#rateIn').addEventListener('input', e => { settings.rate = +e.target.value; $('#rateOut').textContent = fmtRate(settings.rate); saveSettings();
    for (const b of $('#rateChips').children) b.setAttribute('aria-pressed', Math.abs(+b.dataset.rate - settings.rate) < 0.01); });
  $('#rateIn').addEventListener('change', () => app.player.setRate(settings.rate));
  $('#fsIn').addEventListener('input', e => { settings.fs = +e.target.value; $('#fsOut').textContent = settings.fs; saveSettings(); updatePreview(); });
  $('#lhIn').addEventListener('input', e => { settings.lh = +e.target.value; $('#lhOut').textContent = String(settings.lh).replace('.', ','); saveSettings(); updatePreview(); });
  $('#rateChips').addEventListener('click', e => {
    const b = e.target.closest('[data-rate]'); if (!b) return;
    settings.rate = +b.dataset.rate; saveSettings(); app.player.setRate(settings.rate);
    $('#rateIn').value = settings.rate; $('#rateOut').textContent = fmtRate(settings.rate); syncSettingsUI();
  });
  $('#sleepChips').addEventListener('click', e => {
    const b = e.target.closest('[data-sleep]'); if (!b) return;
    const v = b.dataset.sleep;
    setSleep(v === 'off' ? null : v === 'chapter' ? 'chapter' : +v);
    toast(v === 'off' ? 'Đã tắt hẹn giờ' : v === 'chapter' ? 'Sẽ dừng khi hết chương này' : `Sẽ dừng sau ${v} phút`);
    syncSettingsUI();
  });
  $('#wakeIn').addEventListener('change', e => { settings.wake = e.target.checked; saveSettings(); });
  $('#rtSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; settings.rt = b.dataset.v; saveSettings(); syncSettingsUI(); syncStatusBar(); });
  $('#faceSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; settings.face = b.dataset.v; saveSettings(); syncSettingsUI(); });
  for (const [id, key] of [['#flowSeg', 'flow'], ['#marginSeg', 'margin'], ['#alignSeg', 'align']])
    $(id).addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; settings[key] = b.dataset.v; saveSettings(); syncSettingsUI(); });
  readModeEvents();

  // Bàn phím (khi chạy thử trên máy tính)
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { closePanels(); return; }
    if ($('#readView').hidden || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '') || anyPanelOpen()) return;
    if (e.key === ' ' && !/BUTTON/.test(document.activeElement?.tagName || '')) { e.preventDefault(); toggle(); }
    else if (mode() === 'read' && /^(ArrowRight|PageDown|ArrowDown)$/.test(e.key)) { e.preventDefault(); turn(1); }
    else if (mode() === 'read' && /^(ArrowLeft|PageUp|ArrowUp)$/.test(e.key)) { e.preventDefault(); turn(-1); }
    else if (e.key === 'ArrowRight') goSentence(R.idx + 1);
    else if (e.key === 'ArrowLeft') goSentence(R.idx - 1);
  });

  // Nút Back của Android: đóng ngăn kéo → về tủ sách → thu nhỏ app (vẫn phát nền)
  if (isNative) {
    App.addListener('backButton', () => {
      if (anyPanelOpen()) closePanels();
      else if (!$('#readView').hidden) closeBook();
      else if (app.pageBack?.()) return;
      else App.minimizeApp();
    });
    // Quay lại app sau khi nghe nền: đồng bộ vị trí từ bộ phát
    App.addListener('resume', async () => {
      if (!R.meta) return;
      const st = await app.player.getState();
      // Đang dừng thì giữ chỗ đang đọc trên màn hình, không kéo về chỗ bộ phát dừng lần trước
      if (!st || st.bookId !== R.meta.id || (!st.playing && !R.playing)) return;
      if (st.ch !== R.ch) renderChapter(st.ch, false);
      R.idx = st.idx; R.playing = st.playing; setPlayIcon(); relayout(); mark(R.idx, true);
    });
  }

  applyReaderStyle(); setPlayIcon();
}

/* ================= Sự kiện của chế độ Đọc ================= */
function readModeEvents() {
  const sc = $('#scroller');
  $('#modeBtn').addEventListener('click', () => {
    const m = mode() === 'read' ? 'listen' : 'read';
    setMode(m);
    if (m === 'listen' && R.sents[R.idx]) { userScrollAt = 0; mark(R.idx, true); }
  });

  // Chạm: cạnh trái lùi trang, cạnh phải sang trang, giữa trang hiện/ẩn menu (giống máy đọc sách)
  let swipedAt = 0;
  sc.addEventListener('click', e => {
    if (mode() !== 'read' || Date.now() - swipedAt < 400) return;
    if (e.target.closest('button, a, input, .note-mark')) return;
    if (String(getSelection()).length > 1) return;
    const r = sc.getBoundingClientRect(), x = (e.clientX - r.left) / r.width;
    if (chromeOn()) { setChrome(false); return; }
    if (isPaged() && x < 0.28) turn(-1);
    else if (isPaged() && x > 0.72) turn(1);
    else setChrome(true);
  });
  // Vuốt ngang để lật trang
  let t0 = null;
  sc.addEventListener('touchstart', e => { if (e.touches.length === 1) t0 = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() }; }, { passive: true });
  sc.addEventListener('touchend', e => {
    if (!t0 || mode() !== 'read' || !isPaged()) { t0 = null; return; }
    const dx = e.changedTouches[0].clientX - t0.x, dy = e.changedTouches[0].clientY - t0.y;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.3 && Date.now() - t0.t < 800 && String(getSelection()).length < 2) {
      swipedAt = Date.now(); setChrome(false); turn(dx < 0 ? 1 : -1);
    }
    t0 = null;
  }, { passive: true });

  // Cuộn dọc ở chế độ Đọc: ghi lại câu đầu tiên đang thấy làm chỗ đang đọc
  let scrollT;
  sc.addEventListener('scroll', () => {
    // Chỉ khi người dùng tự cuộn/lật, không phải app cuộn tới một câu (dấu trang, mở sách…)
    if (isPaged() || R.playing || !R.sents.length || Date.now() - userScrollAt > 3000) return;
    clearTimeout(scrollT);
    scrollT = setTimeout(() => { if (R.playing) return; R.idx = firstVisibleSentence(); mark(R.idx, false, false); }, 250);
  }, { passive: true });

  // Thanh điều khiển của chế độ Đọc
  $('#listenBtn').addEventListener('click', () => {
    if (R.playing) { app.player.pause(); return; }
    userScrollAt = 0;
    if (isPaged()) R.idx = firstSentenceOnPage(pg.page);
    play();
    setChrome(false);
  });
  $('#pageSeek').addEventListener('input', e => {
    const v = +e.target.value;
    if (isPaged()) { goPage(v, false); afterPageMove(); }
    else { R.idx = v; mark(v, true); }
  });
  $('#rChPrev').addEventListener('click', () => goChapter(R.ch - 1));
  $('#rChNext').addEventListener('click', () => goChapter(R.ch + 1));

  // Xoay màn hình / đổi cỡ cửa sổ / phông chữ tải xong: dàn trang lại
  let rT;
  addEventListener('resize', () => { clearTimeout(rT); rT = setTimeout(relayout, 150); });
  document.fonts?.ready?.then(() => relayout());
}

