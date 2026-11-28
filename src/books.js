// [Vùng: TÍNH NĂNG SÁCH] Dữ liệu tủ sách: thêm, dán, xoá sách; tiến độ; tìm, lọc, sắp xếp.
// Phần vẽ tủ sách (HTML) nằm ở library-view.js (vùng GIAO DIỆN) và gọi các hàm ở đây.

import { app } from './core.js';
import { $, toast, showStatus, hideStatus } from './ui.js';
import { norm } from './text.js';
import { store, LS } from './store.js';
import { makeBook, parsePlain, parseFile, onParseStatus } from './parsers.js';
import * as catalog from './books-catalog.js';
import * as stats from './books-stats.js';
import * as studio from './books-studio.js';
import * as notes from './books-notes.js';
import * as shelves from './books-shelves.js';
import * as merge from './books-merge.js';
import * as series from './books-series.js';
import * as voiceNote from './books-voicenote.js';
import { parseBookName } from './books-drive.js';

/** Phần trăm đã nghe của một cuốn (0–100). */
export function bookPct(m) {
  const tot = m.chLen.reduce((a, b) => a + b, 0) || 1;
  const done = m.chLen.slice(0, m.pos.ch).reduce((a, b) => a + b, 0) + (m.pos.frac || 0) * (m.chLen[m.pos.ch] || 0);
  return Math.round(done / tot * 100);
}
/**
 * Trạng thái đọc của một cuốn: 'new' (chưa đọc) | 'reading' (đang đọc) | 'done' (đã xong).
 * Người dùng có thể tự đánh dấu (m.status + m.statusAt). Đánh dấu "chưa đọc" mất hiệu lực khi mở lại sách.
 */
export function bookStatus(m) {
  if (m.status === 'done') return 'done';
  if (m.status === 'new' && (m.lastOpened || 0) <= (m.statusAt || 0)) return 'new';
  if (!m.lastOpened) return 'new';
  return bookPct(m) >= 99 ? 'done' : 'reading';
}
export const isDone = m => bookStatus(m) === 'done';

/** Đánh dấu một cuốn là đã xong / chưa đọc; status = null để bỏ đánh dấu. */
export async function setStatus(id, status) {
  const m = await store.get('meta', id); if (!m) return;
  if (status) { m.status = status; m.statusAt = Date.now(); } else { delete m.status; delete m.statusAt; }
  await store.put('meta', m);
  stats.markDone?.(id, status === 'done');
  app.onBookMetaChanged?.(m);
  app.renderLibrary();
}

/** Sửa tên sách / tác giả. */
export async function editMeta(id, { title, author }) {
  const m = await store.get('meta', id); if (!m) return;
  if (title != null && norm(title)) m.title = norm(title);
  if (author != null) m.author = norm(author);
  await store.put('meta', m);
  app.onBookMetaChanged?.(m);
  app.renderLibrary();
}

/** Xoá nhiều cuốn một lúc. */
async function removeBooks(ids) {
  for (const id of ids) await store.del(id);
  app.renderLibrary(); app.onCatalogChanged?.();
}

/** Số chữ (ký tự) của cả cuốn, để ước thời gian đọc/nghe. */
export const bookChars = m => (m.chLen || []).reduce((a, b) => a + b, 0);

/**
 * Trạng thái tìm/lọc/sắp xếp của tủ sách.
 * f: 'all' | 'reading' | 'new' | 'done' | 'shelf:<mã kệ>' | 'genre:<thể loại>'
 */
export const lib = { q: '', f: LS.get('filter', 'all'), sort: LS.get('sort', 'recent'), view: LS.get('libView', 'grid') };

/** Bỏ dấu tiếng Việt để tìm "huong dan" vẫn ra "Hướng dẫn". */
const fold = s => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

/** Lọc + sắp xếp danh sách sách theo `lib`. */
export function shelfView(all) {
  const q = fold(lib.q.trim());
  const f = lib.f;
  const shelf = f.startsWith('shelf:') ? shelves.get(f.slice(6)) : null;
  if (f.startsWith('shelf:') && !shelf) lib.f = 'all'; // kệ đã bị xoá
  const inFilter = m => {
    if (lib.f === 'all') return true;
    if (shelf) return shelf.ids.includes(m.id);
    if (lib.f.startsWith('genre:')) return (m.genre || '') === lib.f.slice(6);
    return bookStatus(m) === lib.f;
  };
  const list = all.filter(m =>
    (!q || fold(m.title).includes(q) || fold(m.author).includes(q) || fold(m.genre).includes(q)) && inFilter(m));
  const byTitle = (a, b) => a.title.localeCompare(b.title, 'vi', { numeric: true });
  const by = {
    recent: (a, b) => (b.lastOpened || b.added) - (a.lastOpened || a.added),
    added: (a, b) => b.added - a.added,
    title: byTitle,
    author: (a, b) => (a.author || '\uffff').localeCompare(b.author || '\uffff', 'vi') || byTitle(a, b),
    progress: (a, b) => bookPct(b) - bookPct(a) || byTitle(a, b),
    // Trong một kệ: sách mới xếp vào kệ lên đầu
    shelf: shelf ? (a, b) => shelf.ids.indexOf(a.id) - shelf.ids.indexOf(b.id) : null
  }[lib.sort] || ((a, b) => (b.lastOpened || b.added) - (a.lastOpened || a.added));
  return list.sort(by);
}

async function importFiles(files) {
  for (const f of files) {
    showStatus(`Đang thêm “${f.name}”…`);
    try {
      const parsed = await parseFile(f);
      // Tệp không ghi tác giả: đoán từ tên tệp ("Tên sách - Tác giả.epub", "Tác giả - Tên sách.txt"…)
      const base = f.name.replace(/\.[a-z0-9]{2,8}$/i, '');
      if (!parsed.author && (!parsed.title || norm(parsed.title) === norm(base.replace(/[_]+/g, ' ')) || norm(parsed.title) === norm(base))) {
        const n = parseBookName(f.name, 'title-author');
        if (n.author) { parsed.title = n.title; parsed.author = n.author; }
      }
      const b = makeBook(parsed);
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
  app.bookStatus = bookStatus;
  app.setBookStatus = setStatus;
  app.editBookMeta = editMeta;
  app.removeBooks = removeBooks;
  app.bookChars = bookChars;
  app.shelves = shelves;
  onParseStatus(showStatus);

  // Các phần mới của vùng TÍNH NĂNG SÁCH (khởi động từ đây để main.js không phải sửa)
  catalog.init();
  stats.init();
  notes.init();
  studio.init();
  merge.init();
  series.init();
  voiceNote.init();
  // Móc mà trình đọc (vùng GIAO DIỆN) gọi: chuyển tiếp cho thống kê và sổ tay
  app.onSentence = (ch, idx) => { stats.onSentence(ch, idx); app.syncOnSentence?.(ch, idx); };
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
  $('#filters').addEventListener('click', e => {
    const b = e.target.closest('[data-f]'); if (!b) return;
    const was = lib.f.startsWith('shelf:');
    lib.f = b.dataset.f; LS.set('filter', lib.f);
    // Vào một kệ: mặc định xếp theo thứ tự trong kệ; ra khỏi kệ thì bỏ kiểu xếp đó
    if (lib.f.startsWith('shelf:') && !was) lib.sort = 'shelf';
    if (!lib.f.startsWith('shelf:') && lib.sort === 'shelf') lib.sort = LS.get('sort', 'recent') === 'shelf' ? 'recent' : LS.get('sort', 'recent');
    app.renderLibrary();
  });
  $('#sortSel').addEventListener('change', e => { lib.sort = e.target.value; if (lib.sort !== 'shelf') LS.set('sort', lib.sort); app.renderLibrary(); });
}
