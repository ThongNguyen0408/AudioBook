// [Vùng: GIAO DIỆN] Trình đọc: mở/đóng sách, hiển thị chương, tô sáng câu, nút điều khiển,
// hẹn giờ, ngăn kéo (mục lục, cài đặt), thanh trạng thái, phím tắt, nút Back Android.

import { App } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import { app, R, settings, saveSettings, fmtRate } from './core.js';
import { $, toast, showStatus, hideStatus } from './ui.js';
import { esc, clamp, prepareChapter } from './text.js';
import { store, LS } from './store.js';
import { isNative } from './player-native.js';

const HL = (window.CSS && CSS.highlights && window.Highlight) ? new Highlight() : null;
if (HL) CSS.highlights.set('dh-word', HL);

/* ================= Kiểu chữ / nền trang ================= */
function applyReaderStyle() {
  $('#readView').dataset.rt = settings.rt;
  const tx = $('#text');
  tx.style.setProperty('--fs', settings.fs + 'px');
  tx.style.setProperty('--lh', settings.lh);
  tx.style.setProperty('--rface', settings.face === 'sans' ? 'var(--f-ui)' : 'var(--f-book)');
  $('#rateChip').textContent = fmtRate(settings.rate);
}

/* ================= Mở / đóng sách ================= */
async function openBook(id, autoplay = false) {
  const player = app.player;
  // Cuốn đang nạp sẵn (đang phát nền hoặc vừa thu nhỏ): chỉ cần hiện lại trình đọc
  if (R.meta && R.meta.id === id && R.prep.length) {
    showReader();
    if (R.sents[R.idx]) ensureVisible(R.sents[R.idx], true);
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
  showReader();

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

function showReader() {
  closePanels();
  $('#libView').hidden = true; $('#readView').hidden = false; document.body.classList.add('reading');
  syncStatusBar();
}

/** Thu nhỏ trình đọc về trang chính. Sách vẫn nạp sẵn và tiếp tục phát (nút nghe nhanh ở thanh dưới mở lại). */
function closeBook() {
  closePanels();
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
  app.onChapterRendered?.(ch); // để vùng TÍNH NĂNG SÁCH tô lại ghi chú/đánh dấu nếu cần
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
  $('#pctLbl').textContent = app.bookPct(m) + '%';
  const remain = R.cum[R.cum.length - 1] - R.cum[i];
  $('#remainLbl').textContent = `còn ~${Math.max(1, Math.round(remain / (14 * settings.rate) / 60))} phút phần này`;
  app.updateBmUI?.();
  app.onSentence?.(R.ch, i); // móc cho thống kê, ghi chú… (vùng TÍNH NĂNG SÁCH)
  clearTimeout(saveT); saveT = setTimeout(() => { store.put('meta', m); app.renderMini?.(); }, 500);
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

/* ================= Điều khiển phát ================= */
function play() { if (R.sents.length) app.player.play(R.ch, R.idx); }
function toggle() { R.playing ? app.player.pause() : play(); }
function goSentence(i) {
  i = clamp(i, 0, R.sents.length - 1);
  if (R.playing) app.player.play(R.ch, i); else { R.idx = i; mark(i, true); }
}
function goChapter(ch) {
  if (ch < 0 || ch >= R.prep.length) return;
  renderChapter(ch, true); R.idx = 0; mark(0, true);
  if (R.playing) app.player.play(ch, 0);
}
/** Nhảy tới một câu bất kỳ (dùng cho dấu trang, ghi chú, tìm kiếm…). */
function goTo(ch, idx) {
  if (ch !== R.ch) renderChapter(ch, false);
  if (R.playing) app.player.play(ch, idx); else { R.idx = idx; mark(idx, true); }
}
function setPlayIcon() {
  const b = $('#playBtn');
  b.innerHTML = `<svg class="ic"><use href="#i-${R.playing ? 'pause' : 'play'}"/></svg>`;
  b.setAttribute('aria-label', R.playing ? 'Tạm dừng' : 'Phát');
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
function openPanel(id) {
  closePanels(); $('#scrim').hidden = false; $(id).hidden = false;
  if (id === '#tocDrawer') {
    $('#tocList').innerHTML = R.prep.map((c, i) =>
      `<li><button type="button" data-ch="${i}" class="${i === R.ch ? 'cur' : i < R.ch ? 'done' : ''}"><span>${i < R.ch ? '✓' : i + 1}</span><span>${esc(c.title)}</span></button></li>`).join('');
    app.renderBookmarks?.(); app.showTab?.(false);
    $('#tocList .cur')?.scrollIntoView({ block: 'center' });
  }
  if (id === '#setDrawer') { syncSettingsUI(); app.renderVoices?.(); }
}
function closePanels() {
  for (const el of document.querySelectorAll('.drawer, .modal, .sheet')) el.hidden = true;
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
export function init() {
  Object.assign(app, {
    applyReaderStyle, openBook, closeBook, renderChapter, mark, markWord, setPlayIcon,
    goTo, goChapter, setSleep, openPanel, closePanels, syncStatusBar
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => syncStatusBar());

  document.addEventListener('click', e => {
    const open = e.target.closest('[data-open]');
    if (open) { openBook(open.dataset.open, !!open.dataset.autoplay); return; }
    if (e.target.closest('[data-close]') || e.target.id === 'scrim') { closePanels(); return; }
    const chb = e.target.closest('[data-ch]');
    if (chb) { closePanels(); goChapter(+chb.dataset.ch); }
  });

  $('#backBtn').addEventListener('click', closeBook);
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
    const r = el.getBoundingClientRect(), s = sc.getBoundingClientRect();
    $('#followBtn').hidden = r.bottom > s.top && r.top < s.bottom;
  }, { passive: true });
  $('#followBtn').addEventListener('click', () => { userScrollAt = 0; ensureVisible(R.sents[R.idx]); });

  // Cài đặt hiển thị
  $('#rateIn').addEventListener('input', e => { settings.rate = +e.target.value; $('#rateOut').textContent = fmtRate(settings.rate); saveSettings(); });
  $('#rateIn').addEventListener('change', () => app.player.setRate(settings.rate));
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
      else if (app.pageBack?.()) return;
      else App.minimizeApp();
    });
    // Quay lại app sau khi nghe nền: đồng bộ vị trí từ bộ phát
    App.addListener('resume', async () => {
      if (!R.meta) return;
      const st = await app.player.getState();
      if (!st || st.bookId !== R.meta.id) return;
      if (st.ch !== R.ch) renderChapter(st.ch, false);
      R.idx = st.idx; R.playing = st.playing; setPlayIcon(); mark(R.idx, true);
    });
  }

  applyReaderStyle(); setPlayIcon();
}
