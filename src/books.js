// [Vùng: TÍNH NĂNG SÁCH] Dữ liệu tủ sách: thêm, dán, xoá sách; tiến độ; tìm, lọc, sắp xếp.
// Phần vẽ tủ sách (HTML) nằm ở library-view.js (vùng GIAO DIỆN) và gọi các hàm ở đây.

import { app } from './core.js';
import { $, toast, showStatus, hideStatus } from './ui.js';
import { norm } from './text.js';
import { store, LS } from './store.js';
import { makeBook, parsePlain, parseFile, onParseStatus } from './parsers.js';
import * as catalog from './books-catalog.js';
import * as stats from './books-stats.js';
import * as notes from './books-notes.js';

/** Phần trăm đã nghe của một cuốn (0–100). */
export function bookPct(m) {
  const tot = m.chLen.reduce((a, b) => a + b, 0) || 1;
  const done = m.chLen.slice(0, m.pos.ch).reduce((a, b) => a + b, 0) + (m.pos.frac || 0) * (m.chLen[m.pos.ch] || 0);
  return Math.round(done / tot * 100);
}
export const isDone = m => !!m.lastOpened && bookPct(m) >= 99;

/** Trạng thái tìm/lọc/sắp xếp của tủ sách. */
export const lib = { q: '', f: LS.get('filter', 'all'), sort: LS.get('sort', 'recent') };

/** Bỏ dấu tiếng Việt để tìm "huong dan" vẫn ra "Hướng dẫn". */
const fold = s => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

/** Lọc + sắp xếp danh sách sách theo `lib`. */
export function shelfView(all) {
  const q = fold(lib.q.trim());
  const list = all.filter(m =>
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
  hideStatus(); app.renderLibrary();
}

export function init() {
  app.bookPct = bookPct;
  app.isDone = isDone;
  app.shelfView = shelfView;
  app.lib = lib;
  app.importFiles = importFiles;
  onParseStatus(showStatus);

  // Các phần mới của vùng TÍNH NĂNG SÁCH (khởi động từ đây để main.js không phải sửa)
  catalog.init();
  stats.init();
  notes.init();
  // Móc mà trình đọc (vùng GIAO DIỆN) gọi: chuyển tiếp cho thống kê và sổ tay
  app.onSentence = (ch, idx) => { stats.onSentence(ch, idx); };
  app.onChapterRendered = ch => { notes.paint(ch); };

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
    app.closePanels(); app.renderLibrary(); app.openBook(b.meta.id);
  });

  // Xoá sách: bấm 2 lần để chắc chắn
  document.addEventListener('click', async e => {
    const del = e.target.closest('[data-del]');
    if (!del) return;
    if (!del.classList.contains('armed')) {
      del.classList.add('armed'); del.textContent = 'Bấm lần nữa để xoá';
      setTimeout(() => { if (del.isConnected) { del.classList.remove('armed'); del.textContent = 'Xoá'; } }, 3000);
    } else { await store.del(del.dataset.del); app.renderLibrary(); app.onCatalogChanged?.(); toast('Đã xoá khỏi tủ sách'); }
  });

  // Tìm, lọc, sắp xếp
  let searchT;
  $('#searchIn').addEventListener('input', e => { clearTimeout(searchT); searchT = setTimeout(() => { lib.q = e.target.value; app.renderLibrary(); }, 150); });
  $('#filters').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; lib.f = b.dataset.f; LS.set('filter', lib.f); app.renderLibrary(); });
  $('#sortSel').addEventListener('change', e => { lib.sort = e.target.value; LS.set('sort', lib.sort); app.renderLibrary(); });
}
