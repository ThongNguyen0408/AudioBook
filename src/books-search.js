// TÍNH NĂNG SÁCH: tìm từ trong sách (giống Kindle). Tab "Tìm" trong ngăn Mục lục.
// Gõ không dấu thì khớp cả chữ có dấu ("nguoi" tìm ra "người"); gõ có dấu thì khớp đúng dấu.
// Bấm một kết quả: đóng ngăn, nhảy tới câu đó và tô đậm từ tìm được (CSS Highlight API nếu có).
import { app, R } from './core.js';
import { $ } from './ui.js';
import { esc } from './text.js';

const MAX = 500, CTX = 40, WORD = /[\p{L}\p{N}]/u;
let folded = null, foldedFor = null, timer = 0, lastQ = '', lastHits = [];

/** Bỏ dấu từng ký tự, giữ nguyên độ dài để vị trí khớp trùng với chuỗi gốc. */
function fold(s) {
  let o = '';
  for (const c of s.toLowerCase()) {
    if (c === 'đ') { o += 'd'; continue; }
    const b = c.normalize('NFD').replace(/[̀-ͯ]/g, '');
    o += b.length === c.length ? b : c;
  }
  return o;
}
const hasMarks = q => /[̀-ͯđ]/.test(q.toLowerCase().normalize('NFD'));

/** Bản gấp (lowercase/bỏ dấu) của mọi câu, tạo một lần cho mỗi sách đang mở. */
function index() {
  if (foldedFor !== R.prep) { foldedFor = R.prep; folded = { plain: null, low: null }; }
  return folded;
}
function texts(exact) {
  const f = index(), k = exact ? 'low' : 'plain';
  if (!f[k]) f[k] = R.prep.map(p => p.flat.map(s => exact ? s.toLowerCase() : fold(s)));
  return f[k];
}

function search(q) {
  const exact = hasMarks(q), needle = exact ? q.toLowerCase() : fold(q), all = texts(exact), hits = [];
  let total = 0;
  for (let ch = 0; ch < all.length; ch++) {
    const list = all[ch];
    for (let idx = 0; idx < list.length; idx++) {
      let from = 0, at;
      while ((at = list[idx].indexOf(needle, from)) >= 0) {
        from = at + 1;
        if (at > 0 && WORD.test(list[idx][at - 1])) continue; // như Kindle: chỉ khớp từ đầu chữ
        total++;
        if (hits.length < MAX) hits.push({ ch, idx, at, len: needle.length });
      }
    }
  }
  return { hits, total };
}

function snippet(h) {
  const s = R.prep[h.ch].flat[h.idx] || '';
  const a = Math.max(0, h.at - CTX), b = Math.min(s.length, h.at + h.len + CTX);
  return (a > 0 ? '…' : '') + esc(s.slice(a, h.at)) + '<mark>' + esc(s.slice(h.at, h.at + h.len)) + '</mark>'
    + esc(s.slice(h.at + h.len, b)) + (b < s.length ? '…' : '');
}

function render() {
  const q = $('#findIn').value.trim();
  lastQ = q;
  if (q.length < 2) {
    lastHits = [];
    $('#findSum').textContent = 'Gõ từ hoặc cụm từ cần tìm (ít nhất 2 ký tự). Gõ không dấu sẽ tìm cả chữ có dấu.';
    $('#findList').innerHTML = ''; return;
  }
  const { hits, total } = search(q);
  lastHits = hits;
  $('#findSum').textContent = !total ? `Không tìm thấy “${q}” trong sách.`
    : `${total.toLocaleString('vi-VN')} kết quả` + (total > hits.length ? ` · hiện ${hits.length} kết quả đầu` : '');
  let html = '', cur = -1;
  hits.forEach((h, i) => {
    if (h.ch !== cur) { cur = h.ch; html += `<li class="find-ch">${esc(R.prep[h.ch].title || 'Phần ' + (h.ch + 1))}</li>`; }
    html += `<li><button type="button" class="find-hit${h.ch === R.ch ? ' here' : ''}" data-i="${i}">${snippet(h)}</button></li>`;
  });
  $('#findList').innerHTML = html;
}

/** Tô từ tìm được trong câu đang hiện (không đổi DOM của câu). */
function highlight(h) {
  if (!window.CSS?.highlights || typeof Highlight === 'undefined') return;
  CSS.highlights.delete('find');
  const span = $(`#text .s[data-i="${h.idx}"]`);
  if (!span) return;
  // Duyệt các nút chữ trong câu, tìm đoạn [at, at+len).
  const w = document.createTreeWalker(span, NodeFilter.SHOW_TEXT);
  let pos = 0, n, r = document.createRange(), started = false;
  while ((n = w.nextNode())) {
    const L = n.data.length;
    if (!started && h.at < pos + L) { r.setStart(n, h.at - pos); started = true; }
    if (started && h.at + h.len <= pos + L) { r.setEnd(n, h.at + h.len - pos); CSS.highlights.set('find', new Highlight(r)); return; }
    pos += L;
  }
}

function go(i) {
  const h = lastHits[i]; if (!h) return;
  app.closePanels();
  app.goTo(h.ch, h.idx);
  requestAnimationFrame(() => highlight(h));
  setTimeout(() => window.CSS?.highlights?.delete('find'), 8000);
}

function open() {
  app.showTab('find');
  if (foldedFor !== R.prep && lastQ) render(); // sách khác: tìm lại cùng từ
  setTimeout(() => $('#findIn').focus(), 50);
}

export function init() {
  app.openFind = () => { app.openPanel('#tocDrawer'); open(); };
  $('#tabFind').addEventListener('click', open);
  $('#findBtn')?.addEventListener('click', app.openFind);
  $('#findIn').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(render, 250); });
  $('#findIn').addEventListener('keydown', e => { if (e.key === 'Enter') { clearTimeout(timer); render(); e.target.blur(); } });
  $('#findList').addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) go(+b.dataset.i); });
}
