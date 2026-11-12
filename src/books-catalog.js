// [Vùng: TÍNH NĂNG SÁCH] Kho sách online: lấy danh sách sách trong thư mục Google Drive của bạn
// và tải về tủ sách. Không cần khoá API, nhưng thư mục phải để "Bất kỳ ai có đường liên kết – Người xem".
//
// Trên Android, app gọi mạng bằng CapacitorHttp (yêu cầu chạy ở phần native nên không bị chặn CORS).
// Trên trình duyệt (npm run dev) Drive chặn CORS, nên kho sách chỉ chạy trong app Android.
// Muốn thử giao diện trên máy tính: mở http://localhost:8000/?mock-catalog (dùng kho giả lập).
//
// Hợp đồng cho vùng GIAO DIỆN:
//   app.catalog.list()            → Promise<[{ id, title, author, translator, genre, sizeBytes, coverUrl, inLibrary, bookId, format, modified }]>
//   app.catalog.download(id, onProgress?) → Promise<bookId>
//   app.catalog.refresh()         → Promise<void>
//   app.catalog.status()          → { state: 'ok'|'loading'|'private'|'offline'|'error', message }
//   app.onCatalogChanged?.()      được gọi mỗi khi danh sách / trạng thái "đã có trong tủ" thay đổi.

import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { app } from './core.js';
import { $, toast } from './ui.js';
import { esc } from './text.js';
import { store, LS } from './store.js';
import { makeBook, parseFile } from './parsers.js';
import {
  folderIdFromLink, folderViewUrl, downloadUrl, pageKind, parseFolderHtml,
  parseBookName, fileExt, SUPPORTED, fmtSize, confirmUrlFromHtml, sizeFromHeaders
} from './books-drive.js';
import { mockHttp } from './books-catalog-mock.js';

export const DEFAULT_FOLDER = '1O6oj3is8HbZhldoeLbHL4SIHCFmceXNT';
const MAX_DEPTH = 2;          // thư mục gốc → thể loại → thư mục con của thể loại
const isNative = Capacitor.isNativePlatform();
const mock = (() => { try { return /[?&]mock-catalog\b/.test(location.search) || LS.get('catalogMock', false); } catch { return false; } })();

/* ---------- Cấu hình ---------- */
export const cfg = Object.assign(
  { folder: DEFAULT_FOLDER, order: 'title-author', skip: 'kindaichi|manga|truyện tranh|comic' },
  LS.get('catalogCfg', {})
);
// Kho của bạn đặt tên "Tên sách - Tác giả": chuyển cấu hình cũ (mặc định trước đây là ngược lại) một lần
if (!cfg.v2) { cfg.order = 'title-author'; cfg.v2 = true; LS.set('catalogCfg', cfg); }
const saveCfg = () => LS.set('catalogCfg', cfg);

/* ---------- Trạng thái ---------- */
let cache = LS.get('catalog', null);           // { v, folder, at, items: [...] }
if (cache && cache.v !== 2) cache = null;      // danh sách lưu từ bản cũ (đọc tên kiểu khác, chưa có MOBI) → đọc lại
const sizes = LS.get('catalogSizes', {});      // { fileId: bytes }
let st = { state: cache?.items?.length ? 'ok' : 'loading', message: '' };
let refreshing = null;
const downloading = new Map();                 // id → Promise<bookId>

function setState(state, message = '') {
  st = { state, message };
  changed();
}
let changedT;
function changed() {
  clearTimeout(changedT);
  changedT = setTimeout(() => { app.onCatalogChanged?.(); if (!$('#catDrawer')?.hidden) renderCatalog(); }, 30);
}

/* ---------- Mạng ---------- */
const http = mock ? mockHttp : {
  get: (url, responseType = 'text', headers = {}) => CapacitorHttp.get({ url, responseType, headers, connectTimeout: 20000, readTimeout: 120000 }),
  head: url => CapacitorHttp.request({ method: 'HEAD', url, connectTimeout: 10000, readTimeout: 10000 })
};
const canUseNetwork = () => isNative || mock;
const NOT_NATIVE_MSG = 'Kho sách online chỉ hoạt động trong app Android (trình duyệt bị Google Drive chặn). Mở trang với ?mock-catalog để thử giao diện bằng kho giả lập.';
const PRIVATE_MSG = 'Kho sách chưa được chia sẻ công khai. Mở thư mục trên Google Drive → Chia sẻ → “Bất kỳ ai có đường liên kết” (Người xem), rồi bấm Làm mới.';
const offlineLike = e => /network|internet|offline|timeout|timed out|resolve host|unreachable|failed to connect|ENOTFOUND/i.test(String(e?.message || e));

async function fetchFolder(id) {
  const r = await http.get(folderViewUrl(id), 'text');
  const html = typeof r.data === 'string' ? r.data : '';
  let kind = r.status === 404 ? 'notfound' : pageKind(html, r.url || '');
  if (kind === 'unknown' && (r.status === 401 || r.status === 403)) kind = 'private';
  return { kind, status: r.status, ...parseFolderHtml(html) };
}

/** Duyệt thư mục gốc và thư mục con (tên thư mục con = thể loại). */
async function crawl(rootId) {
  const root = await fetchFolder(rootId);
  if (root.kind !== 'folder') return { kind: root.kind, status: root.status, items: [] };
  const items = [];
  const dup = new Set();
  const fold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/\s+/g, ' ').trim();
  let skipRe = null;
  try { skipRe = cfg.skip ? new RegExp(cfg.skip, 'i') : null; } catch {}
  // Thư mục truyện tranh (có .cbz/.cbr, hoặc tên khớp danh sách bỏ qua) không có chữ để đọc → bỏ qua
  const isComics = (name, files) => (skipRe && skipRe.test(name)) || files.some(f => /\.(cbz|cbr|cb7|cbt)$/i.test(f.name));
  const addFiles = (files, genre, folderAuthor = '') => {
    for (const f of files) {
      const ext = fileExt(f.name, f.mime);
      if (!SUPPORTED.includes(ext)) continue;
      const n = parseBookName(f.name, cfg.order);
      if (!n.author && folderAuthor) n.author = folderAuthor;   // vd. Trinh thám / Agatha Christie / Tên sách.epub
      const key = fold(n.title) + '|' + fold(n.author);
      if (dup.has(key)) continue;                               // cùng một cuốn tải lên 2 lần
      dup.add(key);
      items.push({ id: f.id, fileName: f.name, ext, format: ext.toUpperCase(), genre, modified: f.modified, ...n });
    }
  };
  addFiles(root.files, '');
  const queue = root.folders.map(f => ({ ...f, genre: f.name, depth: 1 }));
  const seen = new Set([rootId]);
  while (queue.length) {
    const f = queue.shift();
    if (seen.has(f.id) || seen.size > 60) continue;
    seen.add(f.id);
    try {
      const sub = await fetchFolder(f.id);
      if (sub.kind !== 'folder' || isComics(f.name, sub.files)) continue;
      addFiles(sub.files, f.genre, f.depth > 1 ? f.name : '');
      if (f.depth < MAX_DEPTH) for (const s of sub.folders) queue.push({ ...s, genre: f.genre, depth: f.depth + 1 });
    } catch (e) { console.warn('Không đọc được thư mục con', f.name, e); }
  }
  return { kind: 'folder', title: root.title, items };
}

/* ---------- Dữ liệu cho giao diện ---------- */
async function libraryIndex() {
  const idx = new Map();
  for (const m of await store.all()) if (m.source?.drive) idx.set(m.source.drive, m);
  return idx;
}

async function list() {
  if (!cache && canUseNetwork()) await refresh();
  const lib = await libraryIndex();
  return (cache?.items || []).map(it => {
    const m = lib.get(it.id);
    return {
      id: it.id, title: it.title, author: it.author || '', translator: it.translator || '', genre: it.genre || '',
      sizeBytes: sizes[it.id] || m?.sizeBytes || null, coverUrl: m?.cover || null,
      inLibrary: !!m, bookId: m?.id || null, format: it.format, modified: it.modified || '', fileName: it.fileName,
      downloading: downloading.has(it.id)
    };
  });
}

function status() {
  if (!canUseNetwork()) return { state: 'error', message: NOT_NATIVE_MSG };
  return { ...st };
}

function refresh() {
  if (!canUseNetwork()) { setState('error', NOT_NATIVE_MSG); return Promise.resolve(); }
  if (refreshing) return refreshing;
  refreshing = (async () => {
    const folder = folderIdFromLink(cfg.folder);
    if (!folder) { setState('error', 'Đường link thư mục Google Drive không hợp lệ.'); return; }
    setState('loading', 'Đang tải danh sách sách…');
    try {
      const r = await crawl(folder);
      if (r.kind === 'private') { setState('private', PRIVATE_MSG); return; }
      if (r.kind === 'notfound') { setState('error', 'Không tìm thấy thư mục này trên Google Drive. Kiểm tra lại đường link.'); return; }
      if (r.kind !== 'folder') { setState('error', `Không đọc được trang Google Drive (mã ${r.status || '?'}). Có thể Google đã đổi giao diện.`); return; }
      cache = { v: 2, folder, title: r.title, at: Date.now(), items: r.items };
      LS.set('catalog', cache);
      setState('ok', r.items.length ? '' : 'Thư mục chưa có sách nào (EPUB, PDF, DOCX, TXT).');
      fillSizes();
    } catch (e) {
      console.warn(e);
      const off = (typeof navigator !== 'undefined' && navigator.onLine === false) || offlineLike(e);
      setState(off ? 'offline' : 'error',
        off ? (cache ? 'Không có mạng. Đang hiện danh sách đã lưu lần trước.' : 'Không có mạng. Hãy kết nối mạng rồi thử lại.')
          : 'Lỗi khi tải danh sách: ' + (e.message || e));
    } finally { refreshing = null; }
  })();
  return refreshing;
}

/** Hỏi dung lượng từng tệp bằng yêu cầu HEAD (nhẹ, không tải nội dung). Chạy nền, 3 yêu cầu một lúc. */
async function fillSizes() {
  const todo = (cache?.items || []).filter(it => !sizes[it.id]).slice(0, 80);
  if (!todo.length) return;
  let got = 0;
  const worker = async () => {
    for (let it; (it = todo.shift());) {
      try {
        const r = await http.head(downloadUrl(it.id));
        const ct = Object.entries(r.headers || {}).find(([k]) => k.toLowerCase() === 'content-type')?.[1] || '';
        const n = /text\/html/i.test(ct) ? 0 : sizeFromHeaders(r.headers);
        if (n) { sizes[it.id] = n; got++; }
      } catch { /* không sao: chỉ không hiện dung lượng */ }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  if (got) { LS.set('catalogSizes', sizes); changed(); }
}

/* ---------- Tải sách ---------- */
function b64ToBytes(b64) {
  const bin = atob(b64.replace(/\s+/g, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
const looksHtml = s => /^\s*(<!doctype html|<html|<head|<body|<form|<div)/i.test(s);

async function fetchBytes(url, hops = 0) {
  const r = await http.get(url, 'arraybuffer');
  if (r.status >= 400) throw new Error(r.status === 404 ? 'Không tìm thấy tệp trên Google Drive.' : `Google Drive báo lỗi ${r.status}.`);
  let d = r.data;
  if (d instanceof ArrayBuffer) d = new Uint8Array(d);
  if (d && typeof d === 'object' && !(d instanceof Uint8Array)) throw new Error('Google Drive trả về dữ liệu lạ.');
  if (typeof d === 'string') {
    // Trang HTML: cảnh báo quét virus (tệp lớn) hoặc trang đăng nhập (tệp riêng tư)
    const html = looksHtml(d) ? d : (() => { try { const s = atob(d.slice(0, 400)); return looksHtml(s) ? new TextDecoder().decode(b64ToBytes(d)) : ''; } catch { return ''; } })();
    if (html) {
      if (/accounts\.google\.com|ServiceLogin/.test(html + (r.url || ''))) throw new Error('Tệp chưa được chia sẻ công khai trên Google Drive.');
      const next = confirmUrlFromHtml(html);
      if (next && hops < 2) return fetchBytes(next, hops + 1);
      if (/quota|Quá nhiều người|too many users/i.test(html)) throw new Error('Google Drive tạm khoá tải tệp này vì có quá nhiều lượt tải. Thử lại sau.');
      throw new Error('Google Drive không cho tải tệp này.');
    }
    d = b64ToBytes(d);
  }
  if (!d || !d.length) throw new Error('Tệp tải về bị rỗng.');
  return d;
}

function download(id, onProgress) {
  if (downloading.has(id)) return downloading.get(id);
  const p = (async () => {
    if (!canUseNetwork()) throw new Error(NOT_NATIVE_MSG);
    const exist = (await libraryIndex()).get(id);
    if (exist) return exist.id;
    const it = (cache?.items || []).find(x => x.id === id) || { id, fileName: id + '.epub', ext: 'epub', title: '', author: '', translator: '', genre: '' };
    const total = sizes[id] || 0;
    onProgress?.(0, total);
    changed();
    const bytes = await fetchBytes(downloadUrl(id));
    onProgress?.(bytes.length, bytes.length);
    const fname = /\.[a-z0-9]{2,8}$/i.test(it.fileName || '') ? it.fileName : `${it.title || id}.${it.ext || 'epub'}`;
    const file = new File([bytes], fname, { type: 'application/octet-stream' });
    const parsed = await parseFile(file);
    const fromName = n => !n || n === fname.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ');
    const b = makeBook({
      ...parsed,
      title: fromName(parsed.title) ? (it.title || parsed.title) : parsed.title,
      author: parsed.author || it.author || ''
    });
    if (!b.content.chapters.length) throw new Error(`“${b.meta.title}” không có chữ để đọc (có thể là PDF scan).`);
    Object.assign(b.meta, {
      source: { drive: id, folder: cache?.folder || folderIdFromLink(cfg.folder), file: fname },
      genre: it.genre || '', translator: it.translator || '', sizeBytes: bytes.length
    });
    sizes[id] = bytes.length; LS.set('catalogSizes', sizes);
    await store.put('meta', b.meta); await store.put('content', b.content);
    app.renderLibrary?.();
    return b.meta.id;
  })();
  downloading.set(id, p);
  p.finally(() => { downloading.delete(id); changed(); }).catch(() => {});
  return p;
}

/* ---------- Ngăn kéo "Kho sách online" (giao diện tối thiểu của vùng này) ---------- */
let filterGenre = '';
async function renderCatalog() {
  const box = $('#catList'); if (!box) return;
  const s = status();
  $('#catStatus').textContent = s.message || (cache?.at ? `Cập nhật lúc ${new Date(cache.at).toLocaleString('vi-VN')}` : '');
  $('#catStatus').dataset.state = s.state;
  $('#catFolderIn').value = cfg.folder;
  $('#catOrderSel').value = cfg.order;
  const items = await list().catch(() => []);
  const genres = [...new Set(items.map(i => i.genre).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi'));
  $('#catGenres').innerHTML = genres.length ? ['', ...genres].map(g =>
    `<button type="button" data-genre="${esc(g)}" aria-pressed="${g === filterGenre}">${esc(g || 'Tất cả')}</button>`).join('') : '';
  const shown = items.filter(i => !filterGenre || i.genre === filterGenre);
  box.innerHTML = shown.length ? shown.map(i => `<li class="cat-item">
      <div class="cat-info"><b>${esc(i.title)}</b><small>${esc([i.author, i.translator && 'dịch: ' + i.translator, i.genre, i.format].filter(Boolean).join(' · '))}</small></div>
      ${i.inLibrary
        ? `<button class="btn" type="button" data-open="${i.bookId}">Mở</button>`
        : `<button class="btn primary" type="button" data-catdl="${i.id}" ${i.downloading ? 'disabled aria-busy="true"' : ''}>${
            i.downloading ? 'Đang tải…' : 'Tải về' + (i.sizeBytes ? ' · ' + fmtSize(i.sizeBytes) : '')}</button>`}
    </li>`).join('')
    : `<li class="cat-empty">${s.state === 'loading' ? 'Đang tải…' : 'Chưa có sách nào để hiện.'}</li>`;
}

function openCatalog() {
  app.openPanel ? app.openPanel('#catDrawer') : ($('#catDrawer').hidden = false);
  renderCatalog();
  if (!cache || Date.now() - (cache.at || 0) > 10 * 60 * 1000) refresh();
}

export function init() {
  app.catalog = { list, download, refresh, status, config: cfg, fmtSize };
  app.fmtSize = fmtSize;
  app.openCatalog = openCatalog;
  if (!canUseNetwork()) st = { state: 'error', message: NOT_NATIVE_MSG };

  $('#catOpenBtn')?.addEventListener('click', openCatalog);
  $('#catRefreshBtn')?.addEventListener('click', () => refresh());
  $('#catGenres')?.addEventListener('click', e => {
    const b = e.target.closest('[data-genre]'); if (!b) return;
    filterGenre = b.dataset.genre; renderCatalog();
  });
  $('#catForm')?.addEventListener('submit', e => {
    e.preventDefault();
    const v = $('#catFolderIn').value.trim() || DEFAULT_FOLDER;
    if (!folderIdFromLink(v)) { toast('Đường link thư mục Google Drive không hợp lệ.', true); return; }
    const reparse = cfg.order !== $('#catOrderSel').value;
    cfg.order = $('#catOrderSel').value;
    if (folderIdFromLink(v) !== folderIdFromLink(cfg.folder)) { cache = null; LS.set('catalog', null); }
    cfg.folder = v; saveCfg();
    if (reparse && cache) {
      cache.items = cache.items.map(it => ({ ...it, ...parseBookName(it.fileName, cfg.order) }));
      LS.set('catalog', cache);
    }
    refresh();
  });
  document.addEventListener('click', async e => {
    if (e.target.closest('#catDrawer [data-open]')) { app.closePanels?.(); return; } // trình đọc tự mở sách
    const b = e.target.closest('[data-catdl]'); if (!b) return;
    b.disabled = true; b.textContent = 'Đang tải…';
    try { await download(b.dataset.catdl); toast('Đã thêm vào tủ sách'); }
    catch (err) { console.error(err); toast(err.message || 'Không tải được sách.', true); }
    renderCatalog();
  });

  // Làm mới khi mở app (chạy nền, không chặn khởi động)
  if (canUseNetwork()) setTimeout(() => refresh(), 1200);
}
