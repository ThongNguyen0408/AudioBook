// [Vùng: TÍNH NĂNG SÁCH] Thống kê thời gian nghe: số phút mỗi ngày, mục tiêu ngày, chuỗi ngày liên tiếp.
// Chỉ tính khi đang phát (R.playing). Cộng dồn theo dấu thời gian: mỗi giây (đồng hồ) và mỗi khi đổi câu
// (móc app.onSentence). Nếu JavaScript bị tạm dừng lâu (máy ngủ), mỗi lần cộng tối đa MAX_GAP
// để không tính nhầm khoảng đã dừng phát.
//
//   app.stats.today() → { minutes, goal, streak, seconds, met }
//   app.stats.week()  → 7 ngày gần nhất (cũ → mới): [{ date: 'YYYY-MM-DD', label: 'T2', minutes, goal, met, today }]
//   app.stats.setGoal(min)
//   app.onStatsChanged?.() được gọi khi số phút hôm nay đổi, hoặc đổi mục tiêu.

import { app, R } from './core.js';
import { LS } from './store.js';
import { $, toast } from './ui.js';

const MAX_GAP = 90 * 1000;
const data = Object.assign({ goal: 20, days: {} }, LS.get('stats', {}));
let last = 0;          // lần cộng gần nhất (ms), 0 = không phát
let saveT, lastMin = -1, dirty = false;

const notify = () => { renderChip(); app.onStatsChanged?.(); };
const pad = n => String(n).padStart(2, '0');
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const secOf = k => data.days[k] || 0;
const metOn = k => secOf(k) >= data.goal * 60;

/** Cộng thời gian từ lần trước tới bây giờ (nếu đang phát). */
function credit(now = Date.now()) {
  if (!R.playing) { last = 0; return; }
  if (last) {
    let ms = Math.min(now - last, MAX_GAP);
    if (ms > 0) {
      // Qua nửa đêm: chia phần cho hôm qua và hôm nay
      const mid = new Date(now); mid.setHours(0, 0, 0, 0);
      const before = Math.max(0, Math.min(ms, mid.getTime() - (now - ms)));
      if (before) data.days[dayKey(new Date(mid.getTime() - 1))] = secOf(dayKey(new Date(mid.getTime() - 1))) + before / 1000;
      data.days[dayKey(new Date(now))] = secOf(dayKey(new Date(now))) + (ms - before) / 1000;
      dirty = true; clearTimeout(saveT); saveT = setTimeout(save, 5000);
      const m = Math.floor(secOf(dayKey()) / 60);
      if (m !== lastMin) { lastMin = m; notify(); }
    }
  }
  last = now;
}

function save() {
  dirty = false;
  // Giữ tối đa ~400 ngày
  const keys = Object.keys(data.days).sort();
  for (const k of keys.slice(0, Math.max(0, keys.length - 400))) delete data.days[k];
  LS.set('stats', data);
}

function streak() {
  let d = new Date(), n = 0;
  if (!metOn(dayKey(d))) d = addDays(d, -1);  // hôm nay chưa đạt thì vẫn giữ chuỗi tới hôm qua
  while (metOn(dayKey(d)) && n < 5000) { n++; d = addDays(d, -1); }
  return n;
}

function today() {
  const s = secOf(dayKey());
  return { minutes: Math.floor(s / 60), goal: data.goal, streak: streak(), seconds: Math.round(s), met: s >= data.goal * 60 };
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

/* ---------- Giao diện tạm: nút thống kê ở tủ sách + hộp thoại mục tiêu ---------- */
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
  app.stats = { today, week, setGoal, openGoal };
  renderChip();
  setInterval(renderChip, 30000);
  if (!$('#statChip')?.classList.contains('pchip')) $('#statChip')?.addEventListener('click', openGoal);
  $('#goalIn')?.addEventListener('input', e => { $('#goalOut').textContent = e.target.value + ' phút'; });
  $('#goalForm')?.addEventListener('submit', e => {
    e.preventDefault(); setGoal($('#goalIn').value); renderGoal(); toast(`Mục tiêu mới: ${data.goal} phút mỗi ngày`);
  });
  setInterval(() => credit(), 1000);
  const flush = () => { credit(); if (dirty) save(); };
  document.addEventListener('visibilitychange', flush);
  addEventListener('pagehide', flush);
}
