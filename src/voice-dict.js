// [Vùng: GIỌNG ĐỌC] "Sửa cách đọc": thay một từ / chữ viết tắt bằng cách đọc đúng trước khi đưa cho giọng đọc.
// Chỉ áp dụng cho chữ gửi đi đọc, chữ hiển thị trên màn hình giữ nguyên.
// Không phân biệt hoa thường, chỉ thay nguyên từ (không thay khi nằm giữa một từ khác).
// Lưu trong localStorage (khoá dh:voice.dict). Lần đầu dùng sẽ có sẵn một số chữ viết tắt phổ biến.

import { app } from './core.js';
import { LS } from './store.js';
import { $, toast } from './ui.js';
import { esc } from './text.js';

const KEY = 'voice.dict';

/** Chữ viết tắt hay gặp trong sách, báo tiếng Việt. Người dùng sửa / xoá được. */
export const DEFAULTS = [
  ['TP.HCM', 'thành phố Hồ Chí Minh'],
  ['TP. HCM', 'thành phố Hồ Chí Minh'],
  ['TPHCM', 'thành phố Hồ Chí Minh'],
  ['HCM', 'Hồ Chí Minh'],
  ['TP.', 'thành phố'],
  ['Tp.', 'thành phố'],
  ['HN', 'Hà Nội'],
  ['VN', 'Việt Nam'],
  ['Ch.', 'Chương'],
  ['v.v.', 'vân vân'],
  ['v.v', 'vân vân'],
  ['UBND', 'Ủy ban nhân dân'],
  ['HĐND', 'Hội đồng nhân dân'],
  ['THPT', 'trung học phổ thông'],
  ['THCS', 'trung học cơ sở'],
  ['ĐH', 'đại học'],
  ['GS.', 'giáo sư'],
  ['PGS.', 'phó giáo sư'],
  ['TS.', 'tiến sĩ'],
  ['ThS.', 'thạc sĩ'],
  ['BS.', 'bác sĩ'],
  ['NXB', 'nhà xuất bản'],
  ['CLB', 'câu lạc bộ'],
  ['LHQ', 'Liên Hợp Quốc'],
  ['SĐT', 'số điện thoại'],
  ['VNĐ', 'việt nam đồng'],
  ['USD', 'đô la Mỹ'],
  ['km', 'ki lô mét'],
  ['kg', 'ki lô gam'],
  ['&', 'và']
].map(([from, to]) => ({ from, to }));

let entries = null;
let re = null;
let map = new Map();

const lower = s => s.toLocaleLowerCase('vi');

function compile() {
  map = new Map();
  for (const e of entries) {
    const k = lower(e.from.trim());
    if (k && !map.has(k)) map.set(k, e.to);
  }
  if (!map.size) { re = null; return; }
  // Từ dài trước để "TP.HCM" thắng "TP."
  const keys = [...map.keys()].sort((a, b) => b.length - a.length)
    .map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  // "Nguyên từ": trước và sau không phải chữ cái / chữ số (hỗ trợ đủ dấu tiếng Việt)
  re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${keys.join('|')})(?![\\p{L}\\p{N}])`, 'giu');
}

function load() {
  const saved = LS.get(KEY, null);
  entries = Array.isArray(saved) ? saved.filter(e => e && typeof e.from === 'string') : DEFAULTS.map(e => ({ ...e }));
  compile();
}

function save() {
  LS.set(KEY, entries);
  compile();
  app.player?.reloadText?.(); // gửi lại chữ đã sửa cho bộ phát (Android)
}

/** Áp dụng từ điển cho một câu sắp đọc. */
export function applyDict(text) {
  if (!entries) load();
  if (!re || !text) return text;
  return text.replace(re, m => map.get(lower(m)) ?? m);
}

/* ---------------- Giao diện trong ngăn Cài đặt ---------------- */

function render() {
  if (!entries) load();
  const list = $('#vdList');
  if (!list) return;
  $('#vdCount').textContent = entries.length ? `${entries.length} mục` : '';
  list.innerHTML = entries.length
    ? entries.map((e, i) => `<li><span class="vd-from">${esc(e.from)}</span><span class="vd-arrow" aria-hidden="true">→</span><span class="vd-to">${esc(e.to)}</span>
        <button type="button" class="iconbtn vd-rm" data-i="${i}" aria-label="Xoá ${esc(e.from)}"><svg class="ic"><use href="#i-close"/></svg></button></li>`).join('')
    : '<li class="vd-empty">Chưa có mục nào.</li>';
}

function onAdd(ev) {
  ev.preventDefault();
  const from = $('#vdFrom').value.trim(), to = $('#vdTo').value.trim();
  if (!from || !to) { toast('Nhập cả chữ gốc và cách đọc', true); return; }
  const k = lower(from);
  const i = entries.findIndex(e => lower(e.from) === k);
  if (i >= 0) entries[i].to = to; else entries.unshift({ from, to });
  save(); render();
  $('#vdFrom').value = ''; $('#vdTo').value = ''; $('#vdFrom').focus();
  toast(i >= 0 ? `Đã sửa cách đọc “${from}”` : `Sẽ đọc “${from}” thành “${to}”`);
}

function onListClick(ev) {
  const b = ev.target.closest('.vd-rm'); if (!b) return;
  entries.splice(+b.dataset.i, 1); save(); render();
}

function onReset() {
  // Giữ mục người dùng tự thêm, thêm lại các mục mặc định còn thiếu
  const have = new Set(entries.map(e => lower(e.from)));
  const add = DEFAULTS.filter(e => !have.has(lower(e.from))).map(e => ({ ...e }));
  entries.push(...add); save(); render();
  toast(add.length ? `Đã thêm lại ${add.length} mục mặc định` : 'Đã có đủ các mục mặc định');
}

function onTest() {
  const t = $('#vdFrom').value.trim() || 'Ch. 3: Về TP.HCM, v.v.';
  app.player?.preview?.(applyDict(t));
}

export function init() {
  if (!entries) load();
  app.applyDict = applyDict;
  $('#vdForm')?.addEventListener('submit', onAdd);
  $('#vdList')?.addEventListener('click', onListClick);
  $('#vdReset')?.addEventListener('click', onReset);
  $('#vdTest')?.addEventListener('click', onTest);
  render();
}
