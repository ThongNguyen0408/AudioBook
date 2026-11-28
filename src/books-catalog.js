// [Vùng: TÍNH NĂNG SÁCH] Kho sách online: lấy danh sách sách trong thư mục Google Drive của bạn
// và tải về tủ sách. Không cần khoá API, nhưng thư mục phải để "Bất kỳ ai có đường liên kết – Người xem".
//
// Trên Android, app gọi mạng bằng CapacitorHttp (yêu cầu chạy ở phần native nên không bị chặn CORS).
// Trên trình duyệt (npm run dev) Drive chặn CORS, nên kho sách chỉ chạy trong app Android.
// Muốn thử giao diện trên máy tính: mở http://localhost:8000/?mock-catalog (dùng kho giả lập).
//
// Hợp đồng cho vùng GIAO DIỆN:
//   app.catalog.list()            → Promise<[{ id, title, author, translator, genre, sub, sizeBytes, coverUrl, inLibrary, bookId, format, modified }]>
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
import { fixItem } from './books-catalog-fix.js';
import { SEED_FOLDER, SEED_AT, SEED_ITEMS, SEED_SKIP_FOLDERS, SEED_SHORTCUTS, OLD_SEED_FOLDERS } from './books-catalog-seed.js';

export const DEFAULT_FOLDER = SEED_FOLDER;
const MAX_DEPTH = 2;          // thư mục gốc → thể loại → mục con của thể loại (vd thư mục theo tác giả)
const isNative = Capacitor.isNativePlatform();
const mock = (() => { try { return /[?&]mock-catalog\b/.test(location.search) || LS.get('catalogMock', false); } catch { return false; } })();

/* ---------- Cấu hình ---------- */
export const cfg = Object.assign({ folder: DEFAULT_FOLDER, order: 'title-author' }, LS.get('catalogCfg', {}));
const saveCfg = () => LS.set('catalogCfg', cfg);
// Máy còn trỏ vào thư mục kho sách cũ: chuyển sang thư mục mới (sách đã tải về tủ vẫn giữ nguyên).
if (OLD_SEED_FOLDERS.includes(folderIdFromLink(cfg.folder))) { cfg.folder = DEFAULT_FOLDER; saveCfg(); }

/* ---------- Trạng thái ---------- */
let cache = LS.get('catalog', null);           // { folder, at, items: [...] }
const sizes = LS.get('catalogSizes', {});      // { fileId: bytes }

// Danh mục đóng sẵn trong app: dùng khi chưa dò được thư mục Drive (mới cài, không có mạng, chạy trên trình duyệt).
// Chỉ là danh sách tên sách; tệp sách chỉ được tải khi người dùng bấm "Tải về".
const seedById = new Map(SEED_ITEMS.map(it => [it.id, it]));
const usingSeedFolder = () => !mock && folderIdFromLink(cfg.folder) === SEED_FOLDER;
const seedCache = () => ({ folder: SEED_FOLDER, at: SEED_AT, seed: true, items: SEED_ITEMS.map(it => ({ ...it })) });
if (usingSeedFolder() && (!cache?.items?.length || cache.folder !== SEED_FOLDER || (cache.seed && cache.at !== SEED_AT))) cache = seedCache();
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
  const seeded = rootId === SEED_FOLDER;
  const ids = new Set();
  let failed = 0;
  const clean = n => String(n || '').replace(/^(Copy of|Bản sao của)\s+/i, '');
  const addFiles = (files, genre, sub) => {
    for (const f of files) {
      const name = clean(f.name);
      const ext = fileExt(name, f.mime);
      if (!SUPPORTED.includes(ext) || ids.has(f.id)) continue;
      ids.add(f.id);
      const known = seeded && seedById.get(f.id);
      if (known) { items.push({ ...known, modified: f.modified || known.modified }); continue; }
      const n = parseBookName(name, cfg.order);
      items.push({ id: f.id, fileName: name, ext, format: ext.toUpperCase(), genre, sub, modified: f.modified, ...n });
    }
  };
  // Lối tắt (shortcut) tới thư mục: Drive có thể hiện nó như một tệp; coi là thư mục thể loại.
  const isShortcut = f => SEED_SHORTCUTS[f.id] || /shortcut/i.test(f.mime || '');
  const asFolder = f => {
    const sc = SEED_SHORTCUTS[f.id];
    return { id: sc?.target || f.id, name: clean(sc?.name || f.name), quiet: !sc && !!f.mime };
  };
  addFiles(root.files.filter(f => !isShortcut(f)), '', '');
  const top = [...root.folders, ...root.files.filter(isShortcut)].map(asFolder);
  const queue = top.filter(f => !(seeded && SEED_SKIP_FOLDERS[f.id])).map(f => ({ ...f, genre: f.name, sub: '', depth: 1 }));
  const seen = new Set([rootId]);
  while (queue.length) {
    const f = queue.shift();
    if (seen.has(f.id) || seen.size > 60) continue;
    seen.add(f.id);
    try {
      const sub = await fetchFolder(f.id);
      if (sub.kind !== 'folder') { if (!f.quiet) failed++; continue; }
      addFiles(sub.files.filter(x => !isShortcut(x)), f.genre, f.sub);
      if (f.depth < MAX_DEPTH) for (const s of [...sub.folders, ...sub.files.filter(isShortcut)].map(asFolder))
        queue.push({ ...s, genre: f.genre, sub: f.sub || s.name, depth: f.depth + 1 });
    } catch (e) { if (!f.quiet) failed++; console.warn('Không đọc được thư mục con', f.name, e); }
  }
  return { kind: 'folder', title: root.title, items, failed };
}

/* ---------- Sửa tên sách đã tải trước đây (tên không dấu, thiếu bộ/tập) ---------- */
async function fixLibrary() {
  if (LS.get('catalogFixV', 0) >= 1) return;
  let n = 0;
  try {
    for (const m of await store.all()) {
      const id = m.source?.drive; if (!id) continue;
      const f = fixItem({ id, title: m.title, author: m.author, genre: m.genre, sub: '' });
      if (!f) continue;
      let ch = false;
      const plain = s => !/[^\x00-\x7F]/.test(String(s || ''));
      if (f.title && f.title !== m.title && (plain(m.title) || /^T[aậ]p\s*\d/i.test(m.title))) { m.title = f.title; ch = true; }
      if (f.author && f.author !== m.author && plain(m.author)) { m.author = f.author; ch = true; }
      if (f.series && !m.series) { m.series = f.series; m.vol = f.vol || 0; ch = true; }
      if (!m.genre && f.genre) { m.genre = f.genre; ch = true; }
      if (ch) { await store.put('meta', m); n++; }
    }
    LS.set('catalogFixV', 1);
    if (n) { app.renderLibrary?.(); changed(); }
  } catch (e) { console.warn('Không sửa được tên sách cũ', e); }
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
  return (cache?.items || []).map(fixItem).filter(Boolean).map(it => {
    const m = lib.get(it.id);
    return {
      id: it.id, title: it.title, author: it.author || '', translator: it.translator || '', genre: it.genre || '', sub: it.sub || '',
      series: it.series || '', vol: it.vol || 0,
      sizeBytes: sizes[it.id] || it.size || m?.sizeBytes || null, coverUrl: m?.cover || null,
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
      if (r.failed && cache?.folder === folder) {
        // Có thư mục con không đọc được: giữ lại sách đã biết từ lần trước để danh sách không bị hụt
        const got = new Set(r.items.map(it => it.id));
        for (const it of cache.items) if (!got.has(it.id)) r.items.push(it);
      }
      cache = { folder, title: r.title, at: Date.now(), items: r.items };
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
  const todo = (cache?.items || []).filter(it => !sizes[it.id] && !it.size).slice(0, 80);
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
    const raw = (cache?.items || []).find(x => x.id === id) || { id, fileName: id + '.epub', ext: 'epub', title: '', author: '', translator: '', genre: '' };
    const it = fixItem(raw) || raw;
    const fixedTitle = it.title && it.title !== raw.title;   // tên đã được sửa dấu: ưu tiên hơn tên trong tệp
    const total = sizes[id] || it.size || 0;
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
      title: fixedTitle || fromName(parsed.title) ? (it.title || parsed.title) : parsed.title,
      author: (it.author !== raw.author && it.author) || parsed.author || it.author || ''
    });
    if (!b.content.chapters.length) throw new Error(`“${b.meta.title}” không có chữ để đọc (có thể là PDF scan).`);
    Object.assign(b.meta, {
      source: { drive: id, folder: cache?.folder || folderIdFromLink(cfg.folder), file: fname },
      genre: it.genre || '', translator: it.translator || '', sizeBytes: bytes.length
    });
    if (it.series) Object.assign(b.meta, { series: it.series, vol: it.vol || 0 });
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
    if (!cache && usingSeedFolder()) cache = seedCache();
    if (reparse && cache) {
      cache.items = cache.items.map(it => seedById.has(it.id) && usingSeedFolder() ? it : ({ ...it, ...parseBookName(it.fileName, cfg.order) }));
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

  setTimeout(fixLibrary, 1500);
  // Làm mới khi mở app (chạy nền, không chặn khởi động)
  if (canUseNetwork()) setTimeout(() => refresh(), 1200);
}
