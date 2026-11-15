// [Vùng: GIAO DIỆN] Chế độ đọc kiểu máy đọc sách: chia chương thành từng trang vừa màn hình và lật trang.
//
// Cách làm: khung chữ (#text) có chiều cao cố định bằng khung nhìn và dùng CSS nhiều cột (column-width).
// Mỗi cột là một trang; muốn sang trang k thì dịch khung chữ sang trái k × bề rộng trang.
// Trang của một câu = vị trí ngang của câu đó trong khung chữ chia cho bề rộng trang.

import { R, settings } from './core.js';
import { $ } from './ui.js';

/** Trạng thái phân trang của chương đang hiện. */
export const pg = { on: false, page: 0, pages: 1, W: 0 };

/** Lề trái/phải của trang (px) theo cài đặt Hẹp / Vừa / Rộng. */
export const MARGINS = { s: 16, m: 28, l: 44 };

/** Đang đọc theo kiểu lật trang? (chỉ ở chế độ Đọc, cài đặt "Lật trang") */
export function isPaged() {
  return $('#readView').dataset.mode === 'read' && settings.flow === 'page';
}

/**
 * Tính lại khổ trang theo kích thước màn hình và cài đặt chữ hiện tại.
 * Gọi sau khi vẽ chương, khi đổi cỡ chữ/lề/xoay màn hình. Không tự giữ vị trí: dùng relayout() nếu cần.
 */
export function layout() {
  const tx = $('#text'), sc = $('#scroller');
  pg.on = isPaged();
  if (!pg.on) {
    for (const v of ['--cw', '--cg', '--pm', '--ph', '--tx']) tx.style.removeProperty(v);
    pg.page = 0; pg.pages = 1;
    return;
  }
  const W = sc.clientWidth;
  if (!W) return; // trình đọc đang ẩn
  const cs = getComputedStyle(sc);
  const H = sc.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  const m = MARGINS[settings.margin] ?? MARGINS.m;
  pg.W = W;
  tx.style.setProperty('--cw', (W - 2 * m) + 'px');
  tx.style.setProperty('--cg', (2 * m) + 'px');
  tx.style.setProperty('--pm', m + 'px');
  tx.style.setProperty('--ph', Math.max(120, Math.floor(H)) + 'px');
  countPages();
  setTx(Math.min(pg.page, pg.pages - 1), false);
}

/** Vị trí ngang (px) của một hình chữ nhật so với mép trái khung chữ (không tính phần đã dịch). */
function xOf(rect) { return rect.left - $('#text').getBoundingClientRect().left; }

function countPages() {
  const tx = $('#text');
  let right = 0;
  // Phần tử cuối cùng có nội dung quyết định số trang (bỏ qua phần tử rỗng)
  for (let el = tx.lastElementChild; el; el = el.previousElementSibling) {
    const rs = el.getClientRects();
    if (rs.length) { right = Math.max(...[...rs].map(r => r.right - tx.getBoundingClientRect().left)); break; }
  }
  pg.pages = Math.max(1, Math.floor(Math.max(0, right - 1) / pg.W) + 1);
}

function setTx(k, animate) {
  const tx = $('#text');
  pg.page = Math.max(0, Math.min(k, pg.pages - 1));
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  tx.classList.toggle('turning', !!animate && !reduce);
  tx.style.setProperty('--tx', (-pg.page * pg.W) + 'px');
}

/** Sang trang k của chương hiện tại. */
export function goPage(k, animate = true) {
  if (!pg.on) return;
  setTx(k, animate);
}

/** Trang (0, 1, 2…) chứa đầu câu `el`, hoặc chứa cuối câu nếu end = true. */
export function pageOf(el, end = false) {
  if (!el || !pg.on) return 0;
  const rs = el.getClientRects();
  if (!rs.length) return 0;
  const r = end ? rs[rs.length - 1] : rs[0];
  return Math.max(0, Math.floor((xOf(r) + 1) / pg.W));
}

/** Câu đầu tiên còn hiện trên trang k (kể cả câu bắt đầu từ trang trước và tràn sang). */
export function firstSentenceOnPage(k) {
  const s = R.sents;
  let lo = 0, hi = s.length - 1, ans = s.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (pageOf(s[mid], true) >= k) { ans = mid; hi = mid - 1; } else lo = mid + 1;
  }
  return Math.max(0, ans);
}

/** Câu đầu tiên đang thấy trong chế độ cuộn dọc. */
export function firstVisibleSentence() {
  const sc = $('#scroller'), s = R.sents;
  const top = sc.getBoundingClientRect().top + parseFloat(getComputedStyle(sc).paddingTop) + 4;
  let lo = 0, hi = s.length - 1, ans = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (s[mid].getBoundingClientRect().bottom > top) { ans = mid; hi = mid - 1; } else lo = mid + 1;
  }
  return ans;
}

/** Số chữ còn lại tới hết chương, tính từ câu i. */
export function charsLeft(i) {
  const total = R.cum[R.cum.length - 1] || 0;
  return Math.max(0, total - (R.cum[i] || 0));
}
