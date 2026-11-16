// [Vùng: GIỌNG ĐỌC] "Sửa cách đọc": thay một từ / chữ viết tắt bằng cách đọc đúng trước khi đưa cho giọng đọc.
// Chỉ áp dụng cho chữ gửi đi đọc, chữ hiển thị trên màn hình giữ nguyên.
// Không phân biệt hoa thường, chỉ thay nguyên từ (không thay khi nằm giữa một từ khác).
// Lưu trong localStorage (khoá dh:voice.dict). Lần đầu dùng sẽ có sẵn một số chữ viết tắt phổ biến.

import { app, R } from './core.js';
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

/* ---------------- Giao diện (khối "Sửa cách đọc" ở Phòng thu) ---------------- */

const view = { q: '', all: false };
const SHOW = 8;
const foldVi = x => lower(x).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');

function render() {
  if (!entries) load();
  const list = $('#vdList');
  if (!list) return;
  $('#vdCount').textContent = entries.length ? `${entries.length} mục` : '';
  const q = foldVi(view.q.trim());
  const hit = entries.map((e, i) => [e, i]).filter(([e]) => !q || foldVi(e.from + ' ' + e.to).includes(q));
  const shown = q || view.all ? hit : hit.slice(0, SHOW);
  $('#vdSearch').closest('label').hidden = entries.length <= SHOW;
  list.innerHTML = shown.length
    ? shown.map(([e, i]) => `<li><button type="button" class="vd-pair" data-vdedit="${i}" aria-label="Sửa ${esc(e.from)}"><span class="vd-from">${esc(e.from)}</span><span class="vd-arrow" aria-hidden="true">→</span><span class="vd-to">${esc(e.to)}</span></button>
        <button type="button" class="iconbtn" data-vdplay="${i}" aria-label="Nghe thử ${esc(e.from)}"><svg class="ic"><use href="#i-play"/></svg></button>
        <button type="button" class="iconbtn vd-rm" data-i="${i}" aria-label="Xoá ${esc(e.from)}"><svg class="ic"><use href="#i-close"/></svg></button></li>`).join('')
    : `<li class="vd-empty">${q ? 'Không thấy mục nào.' : 'Chưa có mục nào.'}</li>`;
  const more = $('#vdMore');
  more.hidden = !!q || hit.length <= SHOW;
  more.textContent = view.all ? 'Thu gọn' : `Xem tất cả ${hit.length} mục`;
  renderSuggest();
}

/**
 * Gợi ý: chữ viết tắt viết hoa (2–6 chữ cái) lặp lại nhiều lần trong cuốn đang mở mà chưa có trong từ điển.
 * Giọng đọc hay đánh vần hoặc đọc sai những chữ này.
 */
function renderSuggest() {
  const box = $('#vdSuggest'); if (!box) return;
  const ch = R.content?.chapters;
  if (!ch?.length) { box.hidden = true; return; }
  const cnt = new Map();
  const re = /(?<![\p{L}\p{N}])[A-ZĐ]{2,6}(?![\p{L}\p{N}])/gu;
  let budget = 400000;
  for (const c of ch) for (const p of c.paras) {
    if ((budget -= p.length) < 0) break;
    for (const m of p.matchAll(re)) cnt.set(m[0], (cnt.get(m[0]) || 0) + 1);
  }
  const skip = /^(I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII|XX|OK|TV|PC)$/;
  const list = [...cnt].filter(([w, n]) => n >= 2 && !skip.test(w) && !map.has(lower(w)))
    .sort((a, b) => b[1] - a[1]).slice(0, 8);
  box.hidden = !list.length;
  if (!list.length) return;
  box.innerHTML = `<span class="lbl">Gợi ý từ “${esc(R.meta?.title || 'sách đang mở')}”</span>
    <div class="vd-chips">${list.map(([w, n]) => `<button type="button" class="chip" data-vdsug="${esc(w)}">${esc(w)}<small>${n}</small></button>`).join('')}</div>`;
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
  const rm = ev.target.closest('.vd-rm');
  if (rm) { const e = entries.splice(+rm.dataset.i, 1)[0]; save(); render(); toast(`Đã xoá “${e.from}”`); return; }
  const play = ev.target.closest('[data-vdplay]');
  if (play) { const e = entries[+play.dataset.vdplay]; if (e) app.player?.preview?.(e.from); return; }
  const ed = ev.target.closest('[data-vdedit]');
  if (ed) {
    const e = entries[+ed.dataset.vdedit]; if (!e) return;
    $('#vdFrom').value = e.from; $('#vdTo').value = e.to; $('#vdTo').focus(); $('#vdTo').select();
  }
}

function onReset() {
  // Giữ mục người dùng tự thêm, thêm lại các mục mặc định còn thiếu
  const have = new Set(entries.map(e => lower(e.from)));
  const add = DEFAULTS.filter(e => !have.has(lower(e.from))).map(e => ({ ...e }));
  entries.push(...add); save(); render();
  toast(add.length ? `Đã thêm lại ${add.length} mục mặc định` : 'Đã có đủ các mục mặc định');
}

/** Nghe thử: đọc chữ trong ô "Đọc là" nếu có (để nghe trước khi thêm), không thì đọc chữ gốc qua từ điển. */
function onTest() {
  const to = $('#vdTo').value.trim(), from = $('#vdFrom').value.trim();
  app.player?.preview?.(to || from || 'Ch. 3: Về TP.HCM, v.v.');
}

export function init() {
  if (!entries) load();
  app.applyDict = applyDict;
  app.renderDict = render;
  $('#vdForm')?.addEventListener('submit', onAdd);
  $('#vdList')?.addEventListener('click', onListClick);
  $('#vdReset')?.addEventListener('click', onReset);
  $('#vdTest')?.addEventListener('click', onTest);
  $('#vdMore')?.addEventListener('click', () => { view.all = !view.all; render(); });
  $('#vdSearch')?.addEventListener('input', e => { view.q = e.target.value; render(); });
  $('#vdSuggest')?.addEventListener('click', e => {
    const b = e.target.closest('[data-vdsug]'); if (!b) return;
    $('#vdFrom').value = b.dataset.vdsug; $('#vdTo').value = ''; $('#vdTo').focus();
  });
  render();
}
