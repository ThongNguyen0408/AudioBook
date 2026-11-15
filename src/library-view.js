// [Vùng: GIAO DIỆN] Khung chính của app: Trang chủ, Thư viện, Phòng thu, Kho sách, thanh điều hướng dưới,
// nút nghe nhanh (mini player) và bìa sách tự vẽ.
// Dữ liệu (lọc, tiến độ…) lấy từ books.js qua app.shelfView / app.bookPct / app.lib.
// Kho sách trực tuyến lấy qua app.catalog (vùng TÍNH NĂNG SÁCH), thống kê qua app.stats, sổ tay qua app.openNotebook.

import { app, R, APP_NAME, versionLabel } from './core.js';
import { $, toast, sheet, initSheet, fmtSize, ago } from './ui.js';
import { esc } from './text.js';
import { store, LS } from './store.js';

/* ================= Bìa sách tự vẽ =================
 * Sách không có ảnh bìa được vẽ như một cuốn sách thật: tranh thuỷ mặc (trời, núi, sương, chim)
 * theo màu riêng của cuốn, phía dưới là nền giấy ngà có tên tác giả và ô nhãn tên sách kèm con dấu đỏ. */
function hashStr(s) { let h = 2166136261; for (const c of String(s || '')) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
function rng(seed) {
  return () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const f1 = n => n.toFixed(1);
function hills(r, base, amp, n) {
  const p = []; for (let i = 0; i <= n; i++) p.push([i * 100 / n, base - r() * amp]);
  let d = `M0 130L0 ${f1(p[0][1])}`;
  for (let i = 1; i <= n; i++) { const [x0, y0] = p[i - 1], [x1, y1] = p[i], m = (x0 + x1) / 2; d += `C${f1(m)} ${f1(y0)} ${f1(m)} ${f1(y1)} ${f1(x1)} ${f1(y1)}`; }
  return d + 'L100 130Z';
}
function peaks(r, base, amp, n) {
  const w = 100 / n; let d = `M0 130L0 ${f1(base - r() * amp * .25)}`;
  for (let i = 0; i < n; i++) {
    const px = i * w + w * (.3 + r() * .4), py = base - amp * (.5 + r() * .5), ex = (i + 1) * w, ey = base - r() * amp * .25;
    d += `Q${f1(px - w * .12)} ${f1(py + amp * .25)} ${f1(px)} ${f1(py)}Q${f1(px + w * .15)} ${f1(py + amp * .3)} ${f1(ex)} ${f1(ey)}`;
  }
  return d + 'L100 130Z';
}
const SUNS = ['#D9533B', '#E8743B', '#F0B64A', '#F6EBD3', '#C8372A'];
function artSVG(seedText, hue) {
  const seed = hashStr(seedText), r = rng(seed);
  const h = Number.isFinite(+hue) ? +hue : seed % 360, h2 = (h + 20 + r() * 40) % 360;
  const id = 'cv' + seed.toString(36) + h;
  const motif = Math.floor(r() * 3); // 0: núi nhọn, 1: đồi, 2: núi + sông
  const sx = 18 + r() * 64, sy = 20 + r() * 20, sr = 8 + r() * 7;
  let layers = '';
  for (let k = 0; k < 3; k++) {
    const base = 66 + k * 15, amp = motif === 1 ? 18 - k * 3 : 34 - k * 7;
    const path = (motif === 1 || k === 2) ? hills(r, base, amp, 3 + k) : peaks(r, base, amp, 3 + k * 2);
    layers += `<path d="${path}" fill="hsl(${(h + k * 6) % 360} ${28 + k * 8}% ${68 - k * 21}%)"/>`;
    if (k < 2) layers += `<rect x="0" y="${base - 6}" width="100" height="22" fill="url(#${id}m)"/>`;
  }
  if (motif === 2) layers += `<path d="M0 104C25 100 40 108 62 103S90 100 100 104V130H0Z" fill="hsl(${h2} 35% 70%)" opacity=".75"/>`;
  let birds = '';
  for (let i = 0, n = 2 + Math.floor(r() * 3); i < n; i++) {
    const bx = 10 + r() * 75, by = 14 + r() * 26, s = 1.4 + r() * 1.6;
    birds += `<path d="M${f1(bx)} ${f1(by)}q${f1(s)} ${f1(-s)} ${f1(s * 2)} 0q${f1(s)} ${f1(-s)} ${f1(s * 2)} 0"/>`;
  }
  return `<svg class="cv-art" viewBox="0 0 100 115" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs><linearGradient id="${id}s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="hsl(${h2} 40% 88%)"/><stop offset="1" stop-color="hsl(${h} 35% 78%)"/></linearGradient>
    <linearGradient id="${id}m" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".45"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
    <rect width="100" height="115" fill="url(#${id}s)"/>
    <circle cx="${f1(sx)}" cy="${f1(sy)}" r="${f1(sr)}" fill="${SUNS[Math.floor(r() * SUNS.length)]}" opacity=".9"/>
    <g fill="none" stroke="hsl(${h} 30% 22%)" stroke-width=".7" stroke-linecap="round">${birds}</g>${layers}</svg>`;
}
/** Chữ in hoa đầu của 2 từ đầu, dùng cho con dấu. */
const initials = s => (String(s || '').trim().split(/\s+/).slice(0, 2).map(w => w[0] || '').join('') || 'ĐH').toUpperCase();

/** Phần ruột của bìa: ảnh thật nếu có, không thì bìa tự vẽ. b = { title, author, cover|coverUrl, hue } */
function coverInner(b) {
  const img = b.cover || b.coverUrl;
  if (img) return `<img src="${esc(img)}" alt="" loading="lazy">`;
  const t = String(b.title || '');
  const sz = t.length <= 10 ? 'l' : t.length <= 22 ? 'm' : t.length <= 40 ? 's' : 'xs';
  return artSVG(t, b.hue) +
    `<span class="cv-panel">${b.author ? `<span class="cv-by">Tác giả</span><span class="cv-au">${esc(b.author)}</span>` : ''}</span>
     <span class="cv-label cv-${sz}"><span class="cv-seal">${esc(initials(t))}</span><span class="cv-t">${esc(t)}</span></span>`;
}
/** Bìa không bấm được (dùng trong thẻ đã bấm được). */
const coverArt = (b, cls = '') => `<span class="cover ${cls}" style="--h:${b.hue ?? hashStr(b.title) % 360}">${coverInner(b)}</span>`;

/** Bìa dạng nút mở sách (giữ API cũ app.coverHTML(meta) cho vùng khác dùng). */
export function coverHTML(m) {
  return `<button class="cover" type="button" data-open="${m.id}" style="--h:${m.hue}" aria-label="Mở ${esc(m.title)}">` +
    coverInner(m) +
    (app.isDone?.(m) ? '<span class="done-badge" title="Đã đọc xong"><svg class="ic"><use href="#i-check"/></svg></span>' : '') +
    '</button>';
}

/* ================= Trợ giúp ================= */
const pctOf = m => { try { return app.bookPct?.(m) ?? 0; } catch { return 0; } };
const eyebrow = m => m.genre || (m.format === 'VĂN BẢN' ? 'Văn bản' : 'Sách');
const subLine = m => m.author || (m.format === 'VĂN BẢN' ? 'Tạo ở phòng thu' : m.format || '');
const LIVE = all => all.map(b => (R.meta && b.id === R.meta.id ? R.meta : b)); // sách đang mở: dùng bản trong bộ nhớ (mới nhất)

/* ================= Điều hướng giữa các trang ================= */
const PAGES = ['home', 'lib', 'studio', 'catalog'];
const PAGE_EL = { home: '#pgHome', lib: '#pgLib', studio: '#pgStudio', catalog: '#pgCatalog' };
const scrollMem = {};
let page = 'home';
function goPage(name) {
  if (!PAGES.includes(name)) return;
  if ($('#libView').hidden) app.closeBook?.();
  scrollMem[page] = window.scrollY;
  page = name;
  for (const p of PAGES) $(PAGE_EL[p]).hidden = p !== name;
  const tab = name === 'catalog' ? 'home' : name;
  for (const b of document.querySelectorAll('.navpill [data-go]')) {
    if (b.dataset.go === tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  window.scrollTo(0, scrollMem[name] || 0);
  if (name === 'catalog') renderCatalogPage();
}
/** Nút Back Android: về Trang chủ nếu đang ở trang khác. Trả về true nếu đã xử lý. */
function pageBack() { if (page === 'home') return false; goPage('home'); return true; }

/* ================= Giao diện sáng / tối ================= */
function applyTheme() {
  const t = LS.get('uiTheme', 'auto');
  if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  for (const b of $('#themePill').children) b.setAttribute('aria-pressed', (b.dataset.t === 'dark') === dark);
  app.syncStatusBar?.();
}

/* ================= Vẽ tất cả ================= */
let allBooks = [];
async function renderLibrary() {
  const raw = await store.all();
  // Sách đang nạp trong trình đọc đã bị xoá → dừng và bỏ nạp
  if (R.meta && !raw.some(b => b.id === R.meta.id)) { if (R.playing) app.player?.pause(); R.meta = null; R.content = null; R.prep = []; }
  allBooks = LIVE(raw);
  renderHome(allBooks);
  renderShelf(allBooks);
  renderStudioList(allBooks);
  renderMini();
  renderCatalogRows();
  if (page === 'catalog') renderCatalogPage();
  app.renderVoiceNote?.();
}

/* ---------- Trang chủ ---------- */
async function renderChips() {
  let st = null;
  try { st = await app.stats?.today?.(); } catch {}
  const chip = $('#statChip');
  chip.hidden = !st;
  if (st) {
    $('#statStreak').textContent = st.streak ?? 0;
    $('#statMin').textContent = `${Math.round(st.minutes || 0)}/${st.goal || 0} phút`;
    chip.classList.toggle('hit', !!st.goal && st.minutes >= st.goal);
    chip.setAttribute('aria-label', `Chuỗi ${st.streak ?? 0} ngày, hôm nay ${Math.round(st.minutes || 0)} trên ${st.goal || 0} phút`);
  }
  $('#noteChip').hidden = typeof app.openNotebook !== 'function';
}

function readCard(m) {
  const pct = pctOf(m);
  return `<article class="card read-card" data-open="${m.id}" role="button" tabindex="0" aria-label="Mở ${esc(m.title)}">
    ${coverArt(m)}
    <div class="card-body">
      <p class="eyebrow">${esc(eyebrow(m))}</p>
      <h3 class="card-t">${esc(m.title)}</h3>
      <p class="card-s">${esc(subLine(m))}</p>
      <div class="card-foot col">
        <div class="bar"><i style="width:${Math.max(pct, 2)}%"></i></div>
        <p class="card-m">${pct}% · ${m.lastOpened ? ago(m.lastOpened) : 'chưa mở'}</p>
      </div>
    </div>
  </article>`;
}

function bookTile(m, i = 0) {
  const pct = pctOf(m);
  return `<article class="book" style="animation-delay:${Math.min(i, 12) * 25}ms">${coverHTML(m)}
    <div class="b-row"><span class="${m.lastOpened && pct > 0 && pct < 99 ? 'on' : ''}">${m.lastOpened ? pct + '%' : 'Mới'}</span>
      <button class="more" type="button" data-menu="book" data-id="${m.id}" aria-label="Tuỳ chọn cho ${esc(m.title)}"><svg class="ic"><use href="#i-more"/></svg></button></div>
    <h3 class="b-title">${esc(m.title)}</h3><p class="b-sub">${esc(subLine(m))}</p>
  </article>`;
}

function renderHome(all) {
  renderChips();
  const isDone = m => app.isDone?.(m);
  const reading = all.filter(b => b.lastOpened && !isDone(b)).sort((a, b) => b.lastOpened - a.lastOpened);
  if (R.meta && !reading.some(b => b.id === R.meta.id)) reading.unshift(R.meta);
  const row = $('#readingRow');
  if (reading.length) {
    row.className = 'hscroll' + (reading.length === 1 ? ' one' : '');
    row.innerHTML = reading.slice(0, 6).map(readCard).join('');
  } else if (all.length) {
    const first = [...all].sort((a, b) => b.added - a.added)[0];
    row.className = 'hscroll one';
    row.innerHTML = readCard(first);
  } else {
    row.className = 'hscroll one';
    row.innerHTML = `<div class="card empty-card"><b>Tủ sách đang trống</b><span>Thêm tệp EPUB, PDF, DOCX, TXT hoặc dán chữ để đọc và nghe.</span>
      <div class="empty-btns"><label class="btn primary sm" for="fileIn"><svg class="ic"><use href="#i-plus"/></svg>Thêm sách</label>
      <button class="btn sm" type="button" data-go="studio">Mở phòng thu</button></div></div>`;
  }
  $('#readingRow').parentElement.querySelector('h2').textContent = reading.length ? 'Đang đọc' : 'Bắt đầu đọc';

  const recent = [...all].sort((a, b) => b.added - a.added).slice(0, 4);
  $('#secRecent').hidden = !recent.length;
  $('#recentGrid').innerHTML = recent.map(bookTile).join('');
}

/* ---------- Thư viện ---------- */
function renderShelf(all) {
  const lib = app.lib || { q: '', f: 'all', sort: 'recent' };
  const books = app.shelfView ? app.shelfView(all) : all;
  $('#shelfCount').textContent = all.length ? all.length + ' cuốn' : '';
  $('#searchIn').value = lib.q; $('#sortSel').value = lib.sort;
  for (const b of $('#filters').children) b.setAttribute('aria-pressed', b.dataset.f === lib.f);
  const g = $('#grid');
  if (all.length && !books.length) {
    g.classList.add('is-empty');
    g.innerHTML = `<p class="no-match">Không có sách nào khớp${lib.q ? ` với “${esc(lib.q)}”` : ''}.</p>`;
  } else if (!books.length) {
    g.classList.add('is-empty');
    g.innerHTML = '<div class="empty"><strong>Tủ sách trống</strong>Bấm “Thêm sách” để chọn tệp EPUB, PDF, DOCX hoặc TXT.</div>';
  } else {
    g.classList.remove('is-empty');
    g.innerHTML = books.map(bookTile).join('');
  }
}

/* ---------- Phòng thu ---------- */
function renderStudioList(all) {
  const list = all.filter(b => b.format === 'VĂN BẢN' && !b.sample).sort((a, b) => b.added - a.added).slice(0, 8);
  $('#secStudioList').hidden = !list.length;
  $('#studioList').innerHTML = list.map(m => `<button class="row-item" type="button" data-open="${m.id}">
      ${coverArt(m, 'sm')}<span class="row-b"><b>${esc(m.title)}</b><small>${ago(m.added)} · ${m.lastOpened ? pctOf(m) + '%' : 'chưa mở'}</small></span>
      <svg class="ic st"><use href="#i-chev"/></svg></button>`).join('');
}
function studioCount() {
  const t = $('#stText').value.trim();
  const w = t ? t.split(/\s+/).length : 0;
  $('#stCount').textContent = w ? `${w.toLocaleString('vi-VN')} chữ · ~${Math.max(1, Math.round(w / 160))} phút nghe` : 'Chưa có chữ';
}

/* ---------- Nút nghe nhanh (mini player) ---------- */
function miniBook() {
  if (R.meta) return R.meta;
  return [...allBooks].filter(b => b.lastOpened && !app.isDone?.(b)).sort((a, b) => b.lastOpened - a.lastOpened)[0] || null;
}
let miniId = null;
function renderMini() {
  const m = miniBook(), btn = $('#miniBtn');
  btn.hidden = !m; if (!m) { miniId = null; return; }
  if (miniId !== m.id + (m.cover ? 'i' : '')) { $('#miniCover').innerHTML = coverArt(m, 'round'); miniId = m.id + (m.cover ? 'i' : ''); }
  btn.style.setProperty('--p', pctOf(m));
  const playing = !!(R.meta && R.meta.id === m.id && R.playing);
  btn.classList.toggle('playing', playing);
  $('#miniState').innerHTML = `<svg class="ic"><use href="#i-${playing ? 'pause' : 'play'}"/></svg>`;
  btn.dataset.id = m.id;
  btn.setAttribute('aria-label', `${playing ? 'Đang nghe' : 'Nghe tiếp'}: ${m.title}`);
}

/* ================= Kho sách trực tuyến ================= */
const cat = { items: [], err: null, loaded: false, dl: new Map() };
let catTok = 0;
async function loadCatalog() {
  if (!app.catalog?.list) { cat.items = []; cat.loaded = true; return; }
  const tok = ++catTok;
  try { const l = await app.catalog.list(); if (tok !== catTok) return; cat.items = Array.isArray(l) ? l : []; cat.err = null; }
  catch (e) { if (tok !== catTok) return; cat.err = e?.message || 'Không tải được'; }
  cat.loaded = true;
}
function catFoot(c) {
  if (c.inLibrary && c.bookId) return `<button class="dl-btn have" type="button" data-open="${esc(c.bookId)}"><svg class="ic st"><use href="#i-book-open"/></svg>Đã có · Nghe</button>`;
  const d = cat.dl.get(c.id);
  if (d != null) return `<span class="dl-btn busy" data-catdl="${esc(c.id)}" style="--p:${d}%">Đang tải ${d}%</span>`;
  return `<button class="dl-btn" type="button" data-catdl="${esc(c.id)}">Tải về${c.sizeBytes ? ' · ' + fmtSize(c.sizeBytes) : ''}</button>`;
}
function catCard(c) {
  return `<article class="card cat-card" data-cat="${esc(c.id)}" role="button" tabindex="0">
    ${coverArt({ title: c.title, author: c.author, coverUrl: c.coverUrl })}
    <div class="card-body">
      <p class="eyebrow">${esc(c.genre || 'Sách')}</p>
      <h3 class="card-t">${esc(c.title)}</h3>
      <p class="card-s">${esc(c.author || '')}</p>
      ${c.translator ? `<p class="card-x">${esc(c.translator)} dịch</p>` : ''}
      <div class="card-foot">${catFoot(c)}
        <button class="more" type="button" data-menu="cat" data-id="${esc(c.id)}" aria-label="Tuỳ chọn"><svg class="ic"><use href="#i-more"/></svg></button></div>
    </div>
  </article>`;
}
function catEmpty() {
  if (!app.catalog) return `<div class="card empty-card"><b>Chưa kết nối kho sách</b><span>Khi kho sách trên Google Drive được bật, sách để tải về sẽ hiện ở đây.</span></div>`;
  if (cat.err) return `<div class="card empty-card"><b>Không tải được kho sách</b><span>${esc(cat.err)}. Kiểm tra kết nối mạng rồi thử lại.</span>
    <div class="empty-btns"><button class="btn sm" type="button" data-catrefresh><svg class="ic st"><use href="#i-refresh"/></svg>Thử lại</button></div></div>`;
  if (!cat.loaded) return `<div class="card empty-card loading"><span class="spin"></span><span>Đang mở kho sách…</span></div>`;
  const st = app.catalog.status?.() || {};
  const cfg = `<div class="empty-btns"><button class="btn sm" type="button" data-catrefresh><svg class="ic st"><use href="#i-refresh"/></svg>Làm mới</button>
    <button class="btn sm" type="button" data-catcfg>Cài đặt kho sách</button></div>`;
  if (st.state && st.state !== 'ok' && st.state !== 'loading' && st.message)
    return `<div class="card empty-card"><b>Chưa mở được kho sách</b><span>${esc(st.message)}</span>${cfg}</div>`;
  return `<div class="card empty-card"><b>Kho sách chưa có cuốn nào</b><span>Thêm sách vào thư mục kho trên Google Drive rồi làm mới.</span>${cfg}</div>`;
}
/** Đề cử: vài cuốn chưa có trong tủ, xáo theo ngày để mỗi ngày một khác. */
function picks() {
  const day = new Date().toDateString();
  return cat.items.filter(c => !c.inLibrary).sort((a, b) => hashStr(a.id + day) - hashStr(b.id + day)).slice(0, 6);
}
function paintCatalogRows() {
  const p = picks();
  $('#secPicks').hidden = !p.length;
  $('#picksRow').className = 'hscroll' + (p.length === 1 ? ' one' : '');
  $('#picksRow').innerHTML = p.map(catCard).join('');
  const all = cat.items;
  $('#storeRow').className = 'hscroll' + (all.length <= 1 ? ' one' : '');
  $('#storeRow').innerHTML = all.length ? all.slice(0, 10).map(catCard).join('') : catEmpty();
  $('#secStore .sec-link').disabled = !all.length;
}
async function renderCatalogRows() {
  paintCatalogRows();
  await loadCatalog();
  paintCatalogRows();
  if (page === 'catalog') renderCatalogPage();
}
function renderCatalogPage() {
  $('#catCount').textContent = cat.items.length ? cat.items.length + ' cuốn' : '';
  if (!cat.items.length) { $('#catList').innerHTML = catEmpty(); return; }
  // Xếp theo thể loại (tên thư mục trên Drive), mỗi thể loại một tiêu đề
  const groups = new Map();
  for (const c of cat.items) { const g = c.genre || 'Sách lẻ'; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(c); }
  $('#catList').innerHTML = [...groups].map(([g, list]) =>
    `<h2 class="cat-h">${esc(g)}<small>${list.length} cuốn</small></h2>` + list.map(catCard).join('')).join('');
}
const catById = id => cat.items.find(c => String(c.id) === String(id));

async function downloadCat(id) {
  const c = catById(id);
  if (!c || cat.dl.has(c.id) || !app.catalog?.download) return;
  const paint = pct => {
    cat.dl.set(c.id, pct);
    const els = document.querySelectorAll(`[data-catdl="${CSS.escape(String(c.id))}"]`);
    if (els.length && els[0].classList.contains('busy')) for (const el of els) { el.textContent = `Đang tải ${pct}%`; el.style.setProperty('--p', pct + '%'); }
    else for (const el of els) el.outerHTML = catFoot(c);
  };
  paint(0);
  try {
    const bookId = await app.catalog.download(c.id, (rec, tot) => paint(tot > 0 ? Math.min(99, Math.floor(rec / tot * 100)) : 0));
    cat.dl.delete(c.id);
    if (bookId) { c.inLibrary = true; c.bookId = bookId; }
    toast(`Đã thêm “${c.title}” vào tủ sách`);
  } catch (e) {
    cat.dl.delete(c.id);
    toast('Tải sách thất bại: ' + (e?.message || 'kiểm tra kết nối mạng'), true);
  }
  renderLibrary();
}

/* ================= Menu ••• ================= */
function sheetHead(b, sub) {
  return `${coverArt(b, 'sm')}<div class="sheet-ttl"><b>${esc(b.title)}</b><small>${esc(sub)}</small></div>`;
}
function bookMenu(id) {
  const m = allBooks.find(b => b.id === id); if (!m) return;
  const pct = pctOf(m);
  sheet({
    head: sheetHead(m, [subLine(m), m.lastOpened ? `đã đọc ${pct}%` : 'chưa mở'].filter(Boolean).join(' · ')),
    actions: [
      { label: m.lastOpened ? 'Đọc tiếp' : 'Bắt đầu đọc', icon: 'i-book-open', attrs: `data-open="${m.id}"` },
      { label: m.lastOpened ? 'Nghe tiếp' : 'Nghe sách nói', icon: 'i-headphones', attrs: `data-open="${m.id}" data-autoplay="1"` },
      { label: 'Xoá khỏi tủ sách', icon: 'i-trash', attrs: `data-del="${m.id}"`, danger: true, keep: true }
    ]
  });
}
function catMenu(id) {
  const c = catById(id); if (!c) return;
  const acts = [];
  if (c.inLibrary && c.bookId) acts.push({ label: 'Mở sách', icon: 'i-book-open', attrs: `data-open="${esc(c.bookId)}"` });
  else if (!cat.dl.has(c.id)) acts.push({ label: `Tải về${c.sizeBytes ? ' (' + fmtSize(c.sizeBytes) + ')' : ''}`, icon: 'i-dl', run: () => downloadCat(c.id) });
  if (app.catalog?.refresh) acts.push({ label: 'Làm mới kho sách', icon: 'i-refresh', run: refreshCatalog });
  sheet({
    head: sheetHead({ title: c.title, author: c.author, coverUrl: c.coverUrl }, [c.genre, c.author, c.translator && c.translator + ' dịch'].filter(Boolean).join(' · ')),
    actions: acts
  });
}
async function refreshCatalog() {
  try { await app.catalog?.refresh?.(); } catch (e) { toast('Không làm mới được kho sách', true); }
  renderCatalogRows();
}
function aboutSheet() {
  sheet({
    head: `<span class="about-mark"><svg class="ic"><use href="#i-wave"/></svg></span><div class="sheet-ttl"><b>${APP_NAME}</b><small>Đọc sách và nghe sách nói</small></div>`,
    body: `<div class="about">
      <p>Đọc sách EPUB, PDF, DOCX, TXT như trên máy đọc sách: lật trang, chỉnh cỡ chữ, lề và nền trang. Muốn nghe thì bấm nút tai nghe: giọng AI tiếng Việt chạy ngay trên điện thoại, nghe được khi tắt màn hình và không cần mạng.</p>
      <p class="hint">Ứng dụng dùng cho học tập và cá nhân.</p>
      <p class="about-ver">${esc(versionLabel())}</p></div>`,
    actions: [
      { label: 'Cài đặt đọc', icon: 'i-book-open', run: () => app.openPanel?.('#setDrawer', 'read') },
      { label: 'Cài đặt nghe (giọng đọc)', icon: 'i-wave-st', run: () => app.openPanel?.('#setDrawer', 'listen') }
    ]
  });
}

/* ================= Gắn sự kiện ================= */
export function init() {
  app.renderLibrary = renderLibrary;
  app.coverHTML = coverHTML;
  app.goPage = goPage;
  app.pageBack = pageBack;
  app.renderMini = renderMini;
  app.onCatalogChanged = () => renderCatalogRows();
  initSheet();
  applyTheme();
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);

  $('#themePill').addEventListener('click', e => {
    const b = e.target.closest('[data-t]'); if (!b) return;
    LS.set('uiTheme', b.dataset.t); applyTheme();
  });
  $('#aboutBtn').addEventListener('click', aboutSheet);
  $('#profileBtn').addEventListener('click', () => app.openPanel?.('#setDrawer'));
  $('#stVoice').addEventListener('click', () => app.openPanel?.('#setDrawer', 'listen'));
  $('#noteChip').addEventListener('click', () => app.openNotebook?.());
  $('#statChip').addEventListener('click', async () => {
    if (app.stats?.openGoal) { app.stats.openGoal(); return; } // biểu đồ 7 ngày + đặt mục tiêu (vùng TÍNH NĂNG SÁCH)
    const st = await app.stats?.today?.();
    if (st) toast(`Hôm nay đã nghe ${Math.round(st.minutes || 0)} phút · mục tiêu ${st.goal || 0} phút · chuỗi ${st.streak || 0} ngày`);
  });
  app.onStatsChanged = () => { if (!$('#pgHome').hidden) renderChips(); };
  // Cài đặt kho sách (đường link thư mục Drive…): ngăn kéo của vùng TÍNH NĂNG SÁCH
  document.addEventListener('click', e => { if (e.target.closest('[data-catcfg]')) app.openCatalog?.(); });
  $('#miniBtn').addEventListener('click', () => { const id = $('#miniBtn').dataset.id; if (id) app.openBook(id); });

  // Phòng thu: chuyển nội dung sang biểu mẫu dán chữ (#pasteForm, do books.js xử lý) để tạo sách và mở ngay
  $('#stText').addEventListener('input', studioCount);
  $('#stPaste').addEventListener('click', async () => {
    try {
      const t = await navigator.clipboard.readText();
      if (!t) throw 0;
      const ta = $('#stText'); ta.value = (ta.value ? ta.value + '\n\n' : '') + t; studioCount();
    } catch { toast('Không đọc được bộ nhớ tạm. Hãy nhấn giữ trong ô chữ rồi chọn Dán.'); $('#stText').focus(); }
  });
  $('#studioForm').addEventListener('submit', e => {
    e.preventDefault();
    const text = $('#stText').value.trim();
    if (!text) { toast('Hãy dán hoặc gõ nội dung trước đã.', true); $('#stText').focus(); return; }
    $('#pasteText').value = text; $('#pasteTitle').value = $('#stTitle').value.trim();
    $('#pasteForm').requestSubmit();
    $('#stText').value = ''; $('#stTitle').value = ''; studioCount();
  });

  // Bấm trong khung chính (chạy trước trình xử lý data-open chung trên document)
  $('#libView').addEventListener('click', e => {
    const menu = e.target.closest('[data-menu]');
    if (menu) { e.stopPropagation(); (menu.dataset.menu === 'cat' ? catMenu : bookMenu)(menu.dataset.id); return; }
    const dl = e.target.closest('[data-catdl]');
    if (dl) { e.stopPropagation(); if (dl.tagName === 'BUTTON') downloadCat(dl.dataset.catdl); return; }
    if (e.target.closest('[data-catrefresh]')) { refreshCatalog(); return; }
    const go = e.target.closest('[data-go]');
    if (go) {
      if (go.dataset.sort && app.lib) { app.lib.sort = go.dataset.sort; app.lib.f = 'all'; app.lib.q = ''; renderShelf(allBooks); }
      goPage(go.dataset.go); return;
    }
    if (e.target.closest('[data-open]')) return; // để reader.js mở sách
    const cc = e.target.closest('[data-cat]');
    if (cc) { const c = catById(cc.dataset.cat); if (c?.inLibrary && c.bookId) app.openBook(c.bookId); else catMenu(cc.dataset.cat); }
  });
  // Thẻ dạng role="button": Enter / Space để mở
  $('#libView').addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.card[role="button"]')) { e.preventDefault(); e.target.click(); }
  });
}
