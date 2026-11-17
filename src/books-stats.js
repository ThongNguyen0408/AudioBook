// [Vùng: TÍNH NĂNG SÁCH] Thống kê thời gian đọc và nghe.
//
// Ghi lại (mỗi giây một lần, và mỗi khi đổi câu):
//  - NGHE: khi đang phát (R.playing).
//  - ĐỌC: trình đọc đang mở, không phát, app đang hiện, và trong 2 phút gần nhất có lật trang /
//    cuộn / chạm / đổi câu. Ngồi im quá 2 phút thì ngừng tính.
// Nếu JavaScript bị tạm dừng lâu (máy ngủ), mỗi lần cộng tối đa MAX_GAP.
//
// Dữ liệu (LS 'stats'), tương thích bản cũ chỉ có { goal, days }:
//   days {ngày: giây}    tổng đọc + nghe (bản cũ: chỉ nghe)
//   rd   {ngày: giây}    phần ĐỌC trong tổng trên → nghe = days − rd
//   bd   {ngày: {id: giây}}  từng cuốn mỗi ngày
//   hrs  [24]            giây theo giờ trong ngày (từ khi có bản này)
//   wd   {ngày: chữ}     số chữ đã đọc (khi đọc, không tính lúc nghe) → tốc độ đọc
//   wds  {ngày: giây}    thời gian đọc ứng với số chữ trên
//   books {id: {t, s, r, n, c, f, l}}  tên, giây, giây đọc, số câu, số chương đã qua, ngày đầu, ngày cuối
//   done {id: ngày}      ngày đọc xong
//
//   app.stats.today() → { minutes, goal, streak, seconds, met }
//   app.stats.week()  → 7 ngày gần nhất
//   app.stats.setGoal(min), app.stats.openGoal(), app.stats.markDone(id, on)
//   app.stats.renderPage() vẽ trang #pgStats
//   app.onStatsChanged?.() được gọi khi số phút hôm nay đổi, hoặc đổi mục tiêu.

import { app, R } from './core.js';
import { LS, store } from './store.js';
import { $, toast } from './ui.js';

const MAX_GAP = 90 * 1000;
const IDLE = 2 * 60 * 1000;
const KEEP = 400;
const data = Object.assign({ goal: 20, days: {}, rd: {}, bd: {}, hrs: Array(24).fill(0), wd: {}, wds: {}, books: {}, done: {} }, LS.get('stats', {}));
if (!Array.isArray(data.hrs) || data.hrs.length !== 24) data.hrs = Array(24).fill(0);
let last = 0;           // lần cộng gần nhất (ms), 0 = không tính
let lastAct = 0;        // lần cuối người dùng tương tác trong trình đọc
let pos = null;         // vị trí lần trước { id, ch, idx }
let moved = false;      // đã tiến trong phiên mở sách này
let saveT, lastMin = -1, dirty = false;

const notify = () => { renderChip(); app.onStatsChanged?.(); if (!$('#pgStats')?.hidden) renderPage(); };
const pad = n => String(n).padStart(2, '0');
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const parseKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const secOf = k => data.days[k] || 0;
const rdOf = k => Math.min(data.rd[k] || 0, secOf(k));
const metOn = k => secOf(k) >= data.goal * 60;
const touch = () => { dirty = true; clearTimeout(saveT); saveT = setTimeout(save, 5000); };

/* ---------------- Ghi dữ liệu ---------------- */
function isReading(now) {
  return !R.playing && !!R.meta && document.body.classList.contains('reading') &&
    document.visibilityState === 'visible' && now - lastAct < IDLE;
}

/** Cộng ms (kết thúc lúc end) vào ngày/giờ/cuốn; tự chia khi qua nửa đêm hoặc qua giờ. */
function addSpan(end, ms, mode, id) {
  while (ms > 0) {
    const e = new Date(end), h0 = new Date(e); h0.setMinutes(0, 0, 0);
    if (h0.getTime() === end) h0.setTime(end - 3600e3);   // đúng mốc giờ: phần này thuộc giờ trước
    const part = Math.min(ms, end - h0.getTime());
    const at = new Date(end - part / 2), k = dayKey(at), s = part / 1000;
    data.days[k] = secOf(k) + s;
    if (mode === 'read') data.rd[k] = (data.rd[k] || 0) + s;
    data.hrs[at.getHours()] += s;
    if (id) {
      const b = (data.bd[k] ||= {}); b[id] = (b[id] || 0) + s;
      const bk = book(id); bk.s += s; if (mode === 'read') bk.r += s; bk.l = k; bk.f ||= k;
    }
    ms -= part; end -= part;
  }
}
function book(id) {
  const b = (data.books[id] ||= { t: '', s: 0, r: 0, n: 0, c: 0 });
  if (R.meta?.id === id && R.meta.title) b.t = R.meta.title;
  return b;
}

/** Theo dõi vị trí đọc: số câu / chương đã qua, số chữ (cho tốc độ đọc), đọc xong. */
function track(mode, now) {
  const m = R.meta; if (!m) { pos = null; return; }
  const p = { id: m.id, ch: R.ch, idx: R.idx };
  const o = pos; pos = p;
  if (!o || o.id !== p.id) { moved = false; return; }
  if (o.ch === p.ch && o.idx === p.idx) return;
  if (mode !== 'listen') lastAct = now;   // lật trang / cuộn đổi câu = đang đọc
  const bk = book(p.id);
  if (o.ch === p.ch && p.idx > o.idx && p.idx - o.idx <= 80) {
    bk.n += p.idx - o.idx; moved = true;
    if (mode !== 'listen') {
      let w = 0;
      for (let i = o.idx; i < p.idx; i++) w += (R.sents[i]?.textContent.match(/\S+/g) || []).length;
      const k = dayKey(); data.wd[k] = (data.wd[k] || 0) + w;
    }
    touch();
  } else if (p.ch === o.ch + 1) { bk.c++; moved = true; touch(); }
  if (moved && !data.done[p.id] && app.isDone?.(m)) markDone(p.id, true);
}

/** Cộng thời gian từ lần trước tới bây giờ. */
function credit(now = Date.now()) {
  const mode = R.playing ? 'listen' : isReading(now) ? 'read' : null;
  track(mode, now);
  if (!mode) { last = 0; return; }
  if (last) {
    const ms = Math.min(now - last, MAX_GAP);
    if (ms > 0) {
      addSpan(now, ms, mode, R.meta?.id);
      if (mode === 'read') { const k = dayKey(); data.wds[k] = (data.wds[k] || 0) + ms / 1000; }
      touch();
      const m = Math.floor(secOf(dayKey()) / 60);
      if (m !== lastMin) { lastMin = m; notify(); }
    }
  }
  last = now;
}

export function markDone(id, on = true) {
  if (on) { if (data.done[id]) return; data.done[id] = dayKey(); }
  else if (!data.done[id]) return; else delete data.done[id];
  touch(); notify();
}

function save() {
  dirty = false;
  // Giữ tối đa ~400 ngày cho các bảng theo ngày
  for (const t of ['days', 'rd', 'bd', 'wd', 'wds']) {
    const keys = Object.keys(data[t]).sort();
    for (const k of keys.slice(0, Math.max(0, keys.length - KEEP))) delete data[t][k];
  }
  LS.set('stats', data);
}

/* ---------------- Tính toán ---------------- */
function streak() {
  let d = new Date(), n = 0;
  if (!metOn(dayKey(d))) d = addDays(d, -1);  // hôm nay chưa đạt thì vẫn giữ chuỗi tới hôm qua
  while (metOn(dayKey(d)) && n < 5000) { n++; d = addDays(d, -1); }
  return n;
}
function bestStreak() {
  const ks = Object.keys(data.days).filter(metOn).sort();
  let best = 0, run = 0, prev = null;
  for (const k of ks) {
    run = prev && dayKey(addDays(parseKey(prev), 1)) === k ? run + 1 : 1;
    best = Math.max(best, run); prev = k;
  }
  return best;
}

function today() {
  const s = secOf(dayKey());
  return { minutes: Math.floor(s / 60), goal: data.goal, streak: streak(), seconds: Math.round(s), met: s >= data.goal * 60,
    readMin: Math.floor(rdOf(dayKey()) / 60) };
}

const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
function week() {
  const out = [];
  for (let i = 6; i >= 0; i--) {
    const d = addDays(new Date(), -i), k = dayKey(d);
    out.push({ date: k, label: WD[d.getDay()], minutes: Math.floor(secOf(k) / 60), goal: data.goal, met: metOn(k), today: i === 0 });
  }
  return out;
}

function setGoal(min) {
  min = Math.round(+min);
  if (!(min >= 1 && min <= 600)) return;
  data.goal = min; save(); notify();
}

/* ---------------- Trang Thống kê ---------------- */
const view = { p: 'week', sel: null };
const MO = ['Th1', 'Th2', 'Th3', 'Th4', 'Th5', 'Th6', 'Th7', 'Th8', 'Th9', 'Th10', 'Th11', 'Th12'];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDur = s => { const m = Math.round(s / 60); return m < 60 ? `${m} phút` : `${Math.floor(m / 60)} giờ${m % 60 ? ' ' + (m % 60) + ' phút' : ''}`; };
const fmtH = s => { const m = Math.round(s / 60); return m < 60 ? `${m}<small>ph</small>` : `${Math.floor(m / 60)}<small>g</small>${m % 60 ? ` ${m % 60}<small>ph</small>` : ''}`; };
const dmy = d => `${d.getDate()}/${d.getMonth() + 1}`;

/** Các cột cho kỳ đang chọn: [{ key, label, tip, read, listen (phút), days: [ngày…] }] */
function buckets(p) {
  const now = new Date(), out = [];
  if (p === 'year') {
    for (let i = 11; i >= 0; i--) {
      const m0 = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const days = [], end = i === 0 ? now : new Date(m0.getFullYear(), m0.getMonth() + 1, 0);
      for (let d = new Date(m0); d <= end; d = addDays(d, 1)) days.push(dayKey(d));
      const tot = days.reduce((a, k) => a + secOf(k), 0), rd = days.reduce((a, k) => a + rdOf(k), 0), n = days.length;
      out.push({ key: dayKey(m0).slice(0, 7), label: MO[m0.getMonth()], tip: `Tháng ${m0.getMonth() + 1}/${m0.getFullYear()} · trung bình mỗi ngày`,
        read: rd / 60 / n, listen: (tot - rd) / 60 / n, days, now: i === 0 });
    }
    return out;
  }
  const n = p === 'month' ? 30 : 7;
  for (let i = n - 1; i >= 0; i--) {
    const d = addDays(now, -i), k = dayKey(d);
    const lbl = p === 'week' ? WD[d.getDay()] : (i % 5 === 0 ? String(d.getDate()) : '');
    out.push({ key: k, label: lbl, tip: `${WD[d.getDay()]} ${dmy(d)}`, read: rdOf(k) / 60, listen: (secOf(k) - rdOf(k)) / 60, days: [k], now: i === 0 });
  }
  return out;
}

function niceMax(v) {
  if (v <= 10) return 10;
  const step = v <= 20 ? 10 : v <= 60 ? 20 : v <= 120 ? 40 : 60;
  return Math.ceil(v / step) * step;
}

function barChart(bs) {
  const max = niceMax(Math.max(data.goal, ...bs.map(b => b.read + b.listen)) * 1.08);
  const ticks = [0, max / 2, max];
  const sel = bs.find(b => b.key === view.sel) || bs[bs.length - 1];
  const tot = sel.read + sel.listen;
  return `<div class="sc-read" aria-live="polite"><b>${esc(sel.tip)}</b>
      <span>${Math.round(tot)} phút${tot ? ` · <i class="sc-sw rd"></i>đọc ${Math.round(sel.read)} · <i class="sc-sw ls"></i>nghe ${Math.round(sel.listen)}` : ''}</span></div>
    <div class="sc-chart ${view.p}" role="group" aria-label="Biểu đồ số phút">
      <div class="sc-axis">${ticks.slice().reverse().map(t => `<span>${Math.round(t)}</span>`).join('')}</div>
      <div class="sc-plot">
        <div class="sc-area">${ticks.map(t => `<i class="sc-grid" style="bottom:${t / max * 100}%"></i>`).join('')}
        <i class="sc-goal" style="bottom:${data.goal / max * 100}%"><span>${data.goal} ph</span></i></div>
        <div class="sc-bars">${bs.map(b => {
          const hr = b.read / max * 100, hl = b.listen / max * 100;
          return `<button type="button" class="sc-col${b.key === sel.key ? ' sel' : ''}${b.now ? ' now' : ''}" data-sk="${b.key}"
              aria-label="${esc(b.tip)}: đọc ${Math.round(b.read)} phút, nghe ${Math.round(b.listen)} phút">
            <span class="sc-stack">${hl > 0 ? `<i class="ls" style="height:${hl}%"></i>` : ''}${hr > 0 ? `<i class="rd" style="height:${hr}%"></i>` : ''}</span>
            <small>${esc(b.label)}</small></button>`;
        }).join('')}</div>
      </div>
    </div>
    <div class="sc-legend"><span><i class="sc-sw rd"></i>Đọc</span><span><i class="sc-sw ls"></i>Nghe</span><span><i class="sc-sw goal"></i>Mục tiêu ${data.goal} phút/ngày</span></div>`;
}

function heatmap() {
  const now = new Date(), end = addDays(now, 6 - ((now.getDay() + 6) % 7));   // hết Chủ nhật tuần này
  const start = addDays(end, -7 * 53 + 1);
  const g = data.goal * 60, cols = [];
  let lastMo = -1, months = '';
  for (let w = 0; w < 53; w++) {
    let cells = '';
    for (let d = 0; d < 7; d++) {
      const day = addDays(start, w * 7 + d), k = dayKey(day), s = secOf(k);
      if (d === 0 && day.getMonth() !== lastMo && day.getDate() <= 7) { lastMo = day.getMonth(); months += `<span style="grid-column:${w + 1}">${MO[lastMo]}</span>`; }
      const lv = day > now ? -1 : !s ? 0 : s >= g ? 4 : s >= g / 2 ? 3 : s >= g / 4 ? 2 : 1;
      cells += lv < 0 ? '<i class="hm-x"></i>' : `<i class="hm-${lv}" data-hk="${k}" title="${dmy(day)}: ${Math.round(s / 60)} phút"></i>`;
    }
    cols.push(`<span class="hm-col">${cells}</span>`);
  }
  return `<div class="hm-wrap"><div class="hm-mo">${months}</div><div class="hm-grid">${cols.join('')}</div></div>
    <div class="hm-key"><span>Ít</span><i class="hm-0"></i><i class="hm-1"></i><i class="hm-2"></i><i class="hm-3"></i><i class="hm-4"></i><span>Đạt mục tiêu</span></div>`;
}

function hourChart() {
  const h = data.hrs, tot = h.reduce((a, b) => a + b, 0);
  if (tot < 60) return `<p class="sc-empty">Đọc hoặc nghe thêm một lúc để biết bạn hay đọc vào giờ nào.</p>`;
  const max = Math.max(...h), top = h.indexOf(max);
  // Khoảng 3 giờ liền nhau nhiều nhất
  let bi = 0, bv = -1;
  for (let i = 0; i < 24; i++) { const v = h[i] + h[(i + 1) % 24] + h[(i + 2) % 24]; if (v > bv) { bv = v; bi = i; } }
  const part = x => x < 5 ? 'đêm khuya' : x < 11 ? 'buổi sáng' : x < 13 ? 'buổi trưa' : x < 18 ? 'buổi chiều' : x < 22 ? 'buổi tối' : 'đêm khuya';
  return `<p class="sc-note">Bạn hay đọc nhất vào <b>${part(bi + 1)}</b>, khoảng ${bi}–${(bi + 3) % 24} giờ (${Math.round(bv / tot * 100)}% thời gian).</p>
    <div class="hr-chart" role="img" aria-label="Thời gian theo giờ trong ngày, nhiều nhất lúc ${top} giờ">
      ${h.map((v, i) => `<i class="${i === top ? 'top' : ''}" style="height:${Math.max(v ? 4 : 0, v / max * 100)}%" title="${i}–${i + 1} giờ: ${Math.round(v / 60)} phút"></i>`).join('')}
    </div>
    <div class="hr-axis"><span>0h</span><span>6h</span><span>12h</span><span>18h</span><span>24h</span></div>`;
}

async function topBooks(bs) {
  const keys = new Set(bs.flatMap(b => b.days)), sum = {};
  for (const k of keys) for (const [id, s] of Object.entries(data.bd[k] || {})) sum[id] = (sum[id] || 0) + s;
  const list = Object.entries(sum).filter(([, s]) => s >= 30).sort((a, b) => b[1] - a[1]).slice(0, 5);
  if (!list.length) return `<p class="sc-empty">Chưa có cuốn nào trong khoảng này.</p>`;
  let metas = {};
  try { for (const m of await store.all()) metas[m.id] = m; } catch {}
  const max = list[0][1];
  return `<ol class="tb-list">${list.map(([id, s]) => {
    const m = metas[id], b = data.books[id] || {};
    const title = m?.title || b.t || 'Sách đã xoá';
    const cv = m && app.coverHTML ? app.coverHTML(m) : `<span class="cover"><span class="cv-label"><span class="cv-t">${esc(title)}</span></span></span>`;
    return `<li><span class="tb-cv">${cv}</span><span class="tb-b"><b>${esc(title)}</b>
      <span class="tb-bar"><i style="width:${s / max * 100}%"></i></span>
      <small>${fmtDur(s)}${data.done[id] ? ' · đã đọc xong' : ''}</small></span></li>`;
  }).join('')}</ol>`;
}

function periodNums(bs) {
  const days = bs.flatMap(b => b.days), set = new Set(days);
  const tot = days.reduce((a, k) => a + secOf(k), 0), rd = days.reduce((a, k) => a + rdOf(k), 0);
  const active = days.filter(k => secOf(k) >= 60).length;
  const done = Object.values(data.done).filter(k => set.has(k)).length;
  const w = days.reduce((a, k) => a + (data.wd[k] || 0), 0), ws = days.reduce((a, k) => a + (data.wds[k] || 0), 0);
  const speed = ws >= 300 && w > 0 ? Math.round(w / (ws / 60)) : 0;
  return { tot, rd, avg: tot / days.length, active, n: days.length, done, speed };
}

let paintId = 0;
async function renderPage() {
  const el = $('#statsBody'); if (!el) return;
  const id = ++paintId;
  const bs = buckets(view.p), n = periodNums(bs), t = today();
  for (const b of document.querySelectorAll('#statsSeg [data-sp]')) b.setAttribute('aria-pressed', b.dataset.sp === view.p);
  const lbl = { week: '7 ngày qua', month: '30 ngày qua', year: '12 tháng qua' }[view.p];
  const html = `
    <section class="card sc-card">
      <div class="sc-nums">
        <div><small>Tổng · ${lbl}</small><b>${fmtH(n.tot)}</b><span>đọc ${fmtDur(n.rd)} · nghe ${fmtDur(n.tot - n.rd)}</span></div>
        <div><small>Trung bình mỗi ngày</small><b>${Math.round(n.avg / 60)}<small>ph</small></b><span>${n.active}/${n.n} ngày có đọc</span></div>
      </div>
      ${barChart(bs)}
    </section>
    <div class="sc-tiles">
      <div class="card"><small>Chuỗi hiện tại</small><b>${t.streak}<small> ngày</small></b><span>Dài nhất: ${bestStreak()} ngày</span></div>
      <div class="card"><small>Đọc xong · ${lbl}</small><b>${n.done}<small> cuốn</small></b><span>Tất cả: ${Object.keys(data.done).length} cuốn</span></div>
      <div class="card"><small>Tốc độ đọc</small><b>${n.speed ? `${n.speed}<small> chữ/ph</small>` : '–'}</b><span>${n.speed ? 'khi tự đọc, không tính lúc nghe' : 'Cần đọc thêm ít nhất 5 phút'}</span></div>
      <button class="card sc-goalbtn" type="button" data-goal><small>Mục tiêu mỗi ngày</small><b>${data.goal}<small> phút</small></b><span>Bấm để đổi</span></button>
    </div>
    <section class="card sc-card"><h2>12 tháng qua</h2>${heatmap()}</section>
    <section class="card sc-card"><h2>Bạn hay đọc lúc nào</h2>${hourChart()}</section>
    <section class="card sc-card"><h2>Đọc nhiều nhất · ${lbl}</h2><div id="statsTop"><p class="sc-empty">…</p></div></section>`;
  el.innerHTML = html;
  const hm = el.querySelector('.hm-wrap'); if (hm) hm.scrollLeft = hm.scrollWidth;
  const tb = await topBooks(bs);
  if (id === paintId && $('#statsTop')) $('#statsTop').innerHTML = tb;
}

/* ---------------- Giao diện cũ: nút ở tủ sách + hộp thoại mục tiêu ---------------- */
function renderChip() {
  // Trang chủ mới (vùng GIAO DIỆN) tự vẽ nút này (.pchip) qua app.onStatsChanged → không ghi đè
  const c = $('#statChip'); if (!c || c.classList.contains('pchip')) return;
  const t = today();
  c.textContent = `🔥 ${t.streak}  ${t.minutes}/${t.goal} phút`;
  c.classList.toggle('met', t.met);
}
function renderGoal() {
  const w = week(), max = Math.max(data.goal, ...w.map(d => d.minutes), 1);
  $('#goalWeek').innerHTML = w.map(d => `<div class="gw-day${d.met ? ' met' : ''}${d.today ? ' today' : ''}" title="${d.date}: ${d.minutes} phút">
      <span class="gw-bar"><i style="height:${Math.round(d.minutes / max * 100)}%"></i><b style="bottom:${Math.round(data.goal / max * 100)}%"></b></span>
      <span class="gw-min">${d.minutes}</span><span class="gw-lbl">${d.label}</span></div>`).join('');
  $('#goalIn').value = data.goal; $('#goalOut').textContent = data.goal + ' phút';
}
function openGoal() { app.openPanel ? app.openPanel('#goalModal') : ($('#goalModal').hidden = false); renderGoal(); }

/** Gọi mỗi khi đổi câu (từ books.js, qua móc app.onSentence). */
export function onSentence() { credit(); }

export function init() {
  app.stats = { today, week, setGoal, openGoal, renderPage, markDone };
  renderChip();
  if (!$('#statChip')?.classList.contains('pchip')) $('#statChip')?.addEventListener('click', openGoal);
  $('#goalIn')?.addEventListener('input', e => { $('#goalOut').textContent = e.target.value + ' phút'; });
  $('#goalForm')?.addEventListener('submit', e => {
    e.preventDefault(); setGoal($('#goalIn').value); renderGoal(); toast(`Mục tiêu mới: ${data.goal} phút mỗi ngày`);
  });
  // Trang Thống kê
  $('#statsSeg')?.addEventListener('click', e => {
    const b = e.target.closest('[data-sp]'); if (!b) return;
    view.p = b.dataset.sp; view.sel = null; renderPage();
  });
  $('#statsBody')?.addEventListener('click', e => {
    const c = e.target.closest('[data-sk]');
    if (c) { view.sel = c.dataset.sk; renderPage(); return; }
    if (e.target.closest('[data-goal]')) openGoal();
  });
  // Hoạt động trong trình đọc → đang đọc
  const act = () => { if (document.body.classList.contains('reading')) lastAct = Date.now(); };
  for (const ev of ['pointerdown', 'wheel', 'keydown', 'touchmove']) addEventListener(ev, act, { passive: true, capture: true });
  addEventListener('scroll', act, { passive: true, capture: true });
  // Tiết kiệm pin: chỉ chạy bộ đếm khi app đang hiện. Khi tắt màn hình / chạy nền, thời gian nghe
  // vẫn được cộng ở mỗi lần đổi câu (onSentence), mỗi lần cách nhau vài giây, dưới MAX_GAP.
  let tick = 0, chipT = 0;
  const startTimers = () => {
    if (tick) return;
    tick = setInterval(() => credit(), 1000);
    chipT = setInterval(renderChip, 30000);
  };
  const stopTimers = () => { clearInterval(tick); clearInterval(chipT); tick = chipT = 0; };
  const flush = () => { credit(); if (dirty) save(); };
  document.addEventListener('visibilitychange', () => {
    flush();
    if (document.hidden) stopTimers(); else { renderChip(); startTimers(); }
  });
  addEventListener('pagehide', flush);
  if (!document.hidden) startTimers();
}
