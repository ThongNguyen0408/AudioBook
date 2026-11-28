// [Vùng: GIAO DIỆN] Khung chính của app: Trang chủ, Thư viện, Phòng thu, Kho sách, thanh điều hướng dưới,
// nút nghe nhanh (mini player) và bìa sách tự vẽ.
// Dữ liệu (lọc, tiến độ…) lấy từ books.js qua app.shelfView / app.bookPct / app.lib.
// Kho sách trực tuyến lấy qua app.catalog (vùng TÍNH NĂNG SÁCH), thống kê qua app.stats, sổ tay qua app.openNotebook.

import { app, R, APP_NAME, versionLabel } from './core.js';
import { $, toast, hideToast, sheet, closeSheet, initSheet, fmtSize, ago } from './ui.js';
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
export function artSVG(seedText, hue) {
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
const PAGES = ['home', 'lib', 'studio', 'catalog', 'stats', 'files'];
const PAGE_EL = { home: '#pgHome', lib: '#pgLib', studio: '#pgStudio', catalog: '#pgCatalog', stats: '#pgStats', files: '#pgFiles' };
const scrollMem = {};
let page = 'home';
function goPage(name) {
  if (!PAGES.includes(name)) return;
  if ($('#libView').hidden) app.closeBook?.();
  if (name !== page) hideToast();
  scrollMem[page] = window.scrollY;
  page = name;
  for (const p of PAGES) $(PAGE_EL[p]).hidden = p !== name;
  const tab = name === 'catalog' || name === 'stats' ? 'home' : name;
  for (const b of document.querySelectorAll('.navpill [data-go]')) {
    if (b.dataset.go === tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  window.scrollTo(0, scrollMem[name] || 0);
  if (name === 'catalog') renderCatalogPage();
  if (name === 'stats') app.stats?.renderPage?.();
  if (name === 'studio') { app.renderCompare?.(); app.renderDict?.(); }
  if (name === 'files') app.renderFiles?.(); // trang Tệp nghe (vùng GIỌNG ĐỌC)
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
  app.shelves?.prune(raw.map(b => b.id)); // bỏ khỏi kệ những cuốn đã bị xoá
  renderHome(allBooks);
  renderShelf(allBooks);
  app.renderStudio?.(allBooks); // hàng "Nghe sau" (vùng TÍNH NĂNG SÁCH)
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
    $('#goalRing').style.setProperty('--p', st.goal ? Math.min(100, Math.round((st.minutes || 0) / st.goal * 100)) : 0);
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

const STATUS_LBL = { new: 'Chưa đọc', reading: 'Đang đọc', done: 'Đã xong' };
const statusOf = m => app.bookStatus?.(m) || (m.lastOpened ? 'reading' : 'new');
/** Nhãn ngắn dưới bìa: "Mới", "45%", "Đã xong". */
function progLabel(m) {
  const st = statusOf(m);
  return st === 'done' ? 'Đã xong' : st === 'new' ? 'Mới' : pctOf(m) + '%';
}
/** Thanh tiến độ mảnh nằm ở mép dưới bìa (chỉ khi đang đọc). */
const coverProg = m => statusOf(m) === 'reading' ? `<span class="cv-prog"><i style="width:${Math.max(3, pctOf(m))}%"></i></span>` : '';
const selMark = id => sel ? `<span class="sel-tick${sel.has(id) ? ' on' : ''}" aria-hidden="true"><svg class="ic"><use href="#i-check"/></svg></span>` : '';

function bookTile(m, i = 0) {
  const st = statusOf(m);
  return `<article class="book${sel?.has(m.id) ? ' picked' : ''}" data-id="${m.id}" style="animation-delay:${Math.min(i, 12) * 25}ms">${
    coverHTML(m).replace(/<\/button>$/, coverProg(m) + selMark(m.id) + '</button>')}
    <div class="b-row"><span class="${st === 'reading' ? 'on' : st === 'done' ? 'ok' : ''}">${progLabel(m)}</span>
      <button class="more" type="button" data-menu="book" data-id="${m.id}" aria-label="Tuỳ chọn cho ${esc(m.title)}"><svg class="ic"><use href="#i-more"/></svg></button></div>
    <h3 class="b-title">${esc(m.title)}</h3><p class="b-sub">${esc(subLine(m))}</p>
  </article>`;
}
/** Dòng sách ở chế độ xem danh sách: bìa nhỏ, tên, tác giả, thanh tiến độ, thông tin phụ. */
function bookRow(m, i = 0) {
  const st = statusOf(m), pct = pctOf(m);
  const bits = [st === 'reading' ? `${pct}%` : STATUS_LBL[st], m.lastOpened ? ago(m.lastOpened) : `thêm ${ago(m.added)}`,
    m.format, m.sizeBytes ? fmtSize(m.sizeBytes) : ''].filter(Boolean);
  return `<article class="lrow${sel?.has(m.id) ? ' picked' : ''}" data-id="${m.id}" style="animation-delay:${Math.min(i, 14) * 18}ms">
    <button class="lrow-main" type="button" data-open="${m.id}" aria-label="Mở ${esc(m.title)}">
      <span class="lrow-cv">${coverArt(m, 'sm')}${selMark(m.id)}</span>
      <span class="lrow-b"><b>${esc(m.title)}</b><small>${esc(subLine(m))}</small>
        ${st === 'reading' ? `<span class="bar"><i style="width:${Math.max(2, pct)}%"></i></span>` : ''}
        <small class="lrow-m${st === 'done' ? ' ok' : ''}">${esc(bits.join(' · '))}</small></span>
    </button>
    <button class="more" type="button" data-menu="book" data-id="${m.id}" aria-label="Tuỳ chọn cho ${esc(m.title)}"><svg class="ic"><use href="#i-more"/></svg></button>
  </article>`;
}

/** Lời chào theo giờ trong ngày + thứ, ngày. */
function greet() {
  const d = new Date(), h = d.getHours();
  const part = h < 11 ? 'Chào buổi sáng' : h < 14 ? 'Chào buổi trưa' : h < 18 ? 'Chào buổi chiều' : 'Chào buổi tối';
  const wd = ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'][d.getDay()];
  return `${part} · ${wd}, ${d.getDate()}/${d.getMonth() + 1}`;
}
/** Thời gian đọc còn lại của cả cuốn (ước chừng 1000 ký tự/phút). */
function leftLabel(m) {
  const chars = (app.bookChars?.(m) || 0) * (1 - pctOf(m) / 100);
  const min = Math.round(chars / 1000);
  if (min < 1) return 'sắp xong';
  return min < 60 ? `còn ${min} phút` : `còn ${Math.floor(min / 60)} giờ ${min % 60 ? (min % 60) + ' phút' : ''}`.trim();
}
/** Thẻ lớn "Tiếp tục đọc" (hoặc lời mời bắt đầu khi chưa đọc cuốn nào). */
function heroCard(m, kind) {
  const pct = pctOf(m), playing = R.playing && R.meta?.id === m.id;
  const eyebrowTxt = playing ? 'Đang nghe' : kind === 'new' ? 'Sách mới trong tủ' : 'Tiếp tục đọc';
  return `<article class="hero" style="--h:${m.hue ?? hashStr(m.title) % 360}">
    <button class="hero-cv" type="button" data-open="${m.id}" aria-label="Mở ${esc(m.title)}">${coverArt(m)}</button>
    <div class="hero-b">
      <p class="eyebrow">${eyebrowTxt}</p>
      <h2 class="hero-t">${esc(m.title)}</h2>
      <p class="hero-s">${esc(subLine(m))}</p>
      ${kind === 'new' ? `<p class="hero-ch">${(m.chLen || []).length} phần · đọc ${Math.max(1, Math.round((app.bookChars?.(m) || 0) / 1000))} phút</p>`
        : `${m.chTitle ? `<p class="hero-ch">${esc(m.chTitle)}</p>` : ''}
      <div class="hero-prog"><span class="bar"><i style="width:${Math.max(2, pct)}%"></i></span><span>${pct}% · ${leftLabel(m)}</span></div>`}
    </div>
    <div class="hero-btns">
      <button class="btn primary" type="button" data-open="${m.id}"><svg class="ic st"><use href="#i-book-open"/></svg>${kind === 'new' ? 'Đọc' : 'Đọc tiếp'}</button>
      <button class="btn" type="button" data-open="${m.id}" data-autoplay="1"><svg class="ic st"><use href="#i-headphones"/></svg>${playing ? 'Đang nghe' : 'Nghe'}</button>
    </div>
  </article>`;
}
/** Ô bìa nhỏ trong hàng cuộn ngang ở Trang chủ. */
function miniTile(m) {
  const st = statusOf(m);
  return `<article class="mtile">
    ${coverHTML(m).replace(/<\/button>$/, coverProg(m) + '</button>')}
    <b>${esc(m.title)}</b><small>${st === 'reading' ? pctOf(m) + '% · ' : st === 'new' ? 'Mới · ' : ''}${esc(subLine(m))}</small>
  </article>`;
}
/** Thẻ kệ: bìa xếp chồng + tên kệ + số cuốn. */
function shelfCard(sh, all) {
  const books = sh.ids.map(id => all.find(b => b.id === id)).filter(Boolean);
  const covers = books.slice(0, 3);
  return `<button class="shelf-card" type="button" data-go="lib" data-filter="shelf:${sh.id}">
    <span class="stack">${covers.length ? covers.map((b, i) => `<span class="st-cv" style="--i:${i}">${coverArt(b)}</span>`).join('')
      : '<span class="st-empty"><svg class="ic st"><use href="#i-books"/></svg></span>'}</span>
    <b>${esc(sh.name)}</b><small>${books.length} cuốn</small></button>`;
}

function renderHome(all) {
  renderChips();
  $('#helloLbl').textContent = greet();
  const st = m => statusOf(m);
  const reading = all.filter(b => st(b) === 'reading').sort((a, b) => b.lastOpened - a.lastOpened);
  if (R.meta && !reading.some(b => b.id === R.meta.id) && st(R.meta) !== 'done') reading.unshift(R.meta);

  // Thẻ lớn
  const hero = $('#heroBox');
  if (reading.length) hero.innerHTML = heroCard(reading[0], 'reading');
  else if (all.length) {
    const fresh = all.filter(b => st(b) === 'new' && !b.sample).sort((a, b) => b.added - a.added)[0] || [...all].sort((a, b) => b.added - a.added)[0];
    hero.innerHTML = heroCard(fresh, 'new');
  } else {
    hero.innerHTML = `<article class="hero hero-empty">
      <div class="hero-b"><p class="eyebrow">Bắt đầu</p><h2 class="hero-t">Tủ sách của bạn đang trống</h2>
        <p class="hero-s">Thêm tệp EPUB, PDF, DOCX, TXT từ máy, hoặc lấy sách miễn phí trong Kho sách. Đọc như sách giấy, nghe bằng giọng AI khi muốn.</p>
        <div class="hero-btns"><label class="btn primary" for="fileIn"><svg class="ic"><use href="#i-plus"/></svg>Thêm sách</label>
          <button class="btn" type="button" data-go="catalog"><svg class="ic st"><use href="#i-dl"/></svg>Kho sách</button></div></div></article>`;
  }

  // Các cuốn đang đọc khác
  const others = reading.slice(1, 10);
  $('#secReading').hidden = !others.length;
  $('#readingRow').innerHTML = others.map(miniTile).join('');

  // Kệ sách
  const shelves = app.shelves?.list() || [];
  $('#secShelves').hidden = !shelves.length;
  $('#shelvesRow').innerHTML = shelves.map(sh => shelfCard(sh, all)).join('');

  // Mới thêm (trừ cuốn đang ở thẻ lớn)
  const heroId = hero.querySelector('[data-open]')?.dataset.open;
  const recent = [...all].filter(b => b.id !== heroId && !b.sample).sort((a, b) => b.added - a.added).slice(0, 10);
  $('#secRecent').hidden = !recent.length;
  $('#recentGrid').innerHTML = recent.map(miniTile).join('');
}

/* ---------- Thư viện ---------- */
let sel = null; // Set mã sách đang chọn (chế độ chọn nhiều), null = không chọn

function renderShelf(all) {
  const lib = app.lib || { q: '', f: 'all', sort: 'recent', view: 'grid' };
  const books = app.shelfView ? app.shelfView(all) : all;
  const shelves = app.shelves?.list() || [];

  // Tóm tắt
  const cnt = { new: 0, reading: 0, done: 0 };
  for (const m of all) cnt[statusOf(m)]++;
  $('#libSum').textContent = all.length
    ? [`${all.length} cuốn`, cnt.reading && `${cnt.reading} đang đọc`, cnt.done && `${cnt.done} đã xong`, cnt.new && `${cnt.new} chưa đọc`].filter(Boolean).join(' · ')
    : '';

  // Bộ lọc: trạng thái, kệ tự tạo, thể loại (từ kho sách), nút tạo kệ
  const genres = new Map();
  for (const m of all) if (m.genre) genres.set(m.genre, (genres.get(m.genre) || 0) + 1);
  const chip = (f, label, n, cls = '') =>
    `<button type="button" role="tab" data-f="${esc(f)}" class="${cls}" aria-pressed="${lib.f === f}">${label}${n != null ? `<span class="n">${n}</span>` : ''}</button>`;
  $('#filters').innerHTML = [
    chip('all', 'Tất cả', all.length),
    chip('reading', 'Đang đọc', cnt.reading),
    chip('new', 'Chưa đọc', cnt.new),
    chip('done', 'Đã xong', cnt.done),
    ...shelves.map(sh => chip('shelf:' + sh.id, `<svg class="ic st"><use href="#i-books"/></svg>${esc(sh.name)}`, sh.ids.filter(id => all.some(b => b.id === id)).length, 'shelf')),
    ...[...genres].sort((a, b) => a[0].localeCompare(b[0], 'vi')).map(([g, n]) => chip('genre:' + g, esc(g), n, 'genre')),
    `<button type="button" class="add-shelf" data-newshelf><svg class="ic"><use href="#i-plus"/></svg>Kệ mới</button>`
  ].join('');
  $('#filters [aria-pressed="true"]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });

  // Kệ đang xem: đổi tên / xoá
  const cur = lib.f.startsWith('shelf:') ? shelves.find(x => x.id === lib.f.slice(6)) : null;
  $('#shelfInfo').innerHTML = cur
    ? `<button type="button" class="linkbtn" data-shelfren="${cur.id}"><svg class="ic"><use href="#i-edit"/></svg>Đổi tên</button><button type="button" class="linkbtn danger" data-shelfdel="${cur.id}">Xoá kệ</button>`
    : '';
  $('#shelfCount').textContent = books.length === all.length ? '' : `${books.length} cuốn`;
  $('#sortSel').querySelector('[value="shelf"]').hidden = !cur;
  $('#sortSel').value = lib.sort;
  $('#searchIn').value = lib.q;

  // Kiểu xem
  const list = lib.view === 'list';
  const vb = $('#viewBtn');
  vb.innerHTML = `<svg class="ic"><use href="#i-${list ? 'grid' : 'list'}"/></svg>`;
  vb.setAttribute('aria-label', list ? 'Xem dạng lưới bìa' : 'Xem dạng danh sách'); vb.title = vb.getAttribute('aria-label');
  $('#selBtn').textContent = sel ? 'Xong' : 'Chọn';
  $('#selBtn').hidden = !all.length;

  const g = $('#grid');
  g.className = list ? 'llist' : 'grid';
  g.classList.toggle('selecting', !!sel);
  if (all.length && !books.length) {
    g.classList.add('is-empty');
    g.innerHTML = cur && !lib.q
      ? `<div class="empty"><strong>Kệ “${esc(cur.name)}” chưa có sách</strong>Bấm ••• ở một cuốn rồi chọn “Xếp vào kệ”, hoặc bấm “Chọn” để xếp nhiều cuốn một lúc.</div>`
      : `<p class="no-match">Không có sách nào khớp${lib.q ? ` với “${esc(lib.q)}”` : ''}.</p>`;
  } else if (!books.length) {
    g.classList.add('is-empty');
    g.innerHTML = '<div class="empty"><strong>Tủ sách trống</strong>Bấm “Thêm sách” để chọn tệp EPUB, PDF, DOCX hoặc TXT, hoặc lấy sách từ Kho sách ở Trang chủ.</div>';
  } else {
    g.classList.remove('is-empty');
    g.innerHTML = books.map(list ? bookRow : bookTile).join('');
  }
  renderSelBar();
}

/* ---------- Chọn nhiều sách ---------- */
function setSelecting(on) {
  sel = on ? new Set() : null;
  document.body.classList.toggle('selecting', !!sel);
  renderShelf(allBooks);
}
function toggleSel(id) {
  if (!sel) return;
  if (sel.has(id)) sel.delete(id); else sel.add(id);
  for (const el of document.querySelectorAll(`#grid [data-id="${CSS.escape(id)}"]`)) {
    el.classList.toggle('picked', sel.has(id));
    el.querySelector('.sel-tick')?.classList.toggle('on', sel.has(id));
  }
  renderSelBar();
}
function renderSelBar() {
  const bar = $('#selBar');
  bar.hidden = !sel;
  if (!sel) return;
  $('#selCount').textContent = sel.size ? `Đã chọn ${sel.size}` : 'Chạm vào sách để chọn';
  for (const b of bar.querySelectorAll('[data-selact]:not([data-selact="cancel"])')) b.disabled = !sel.size;
  const del = bar.querySelector('[data-selact="del"]');
  if (!del.classList.contains('armed')) del.innerHTML = '<svg class="ic st"><use href="#i-trash"/></svg>Xoá';
}
async function selAction(act, btn) {
  if (act === 'cancel') { setSelecting(false); return; }
  const ids = [...(sel || [])]; if (!ids.length) return;
  if (act === 'shelf') { shelfPicker(ids); return; }
  if (act === 'done') {
    for (const id of ids) await app.setBookStatus?.(id, 'done');
    toast(`Đã đánh dấu ${ids.length} cuốn là đã đọc xong`); setSelecting(false); return;
  }
  if (act === 'del') {
    if (!btn.classList.contains('armed')) {
      btn.classList.add('armed'); btn.textContent = `Xoá ${ids.length} cuốn?`;
      setTimeout(() => { if (btn.isConnected) { btn.classList.remove('armed'); renderSelBar(); } }, 3000);
      return;
    }
    btn.classList.remove('armed');
    await app.removeBooks?.(ids);
    toast(`Đã xoá ${ids.length} cuốn khỏi tủ sách`); setSelecting(false);
  }
}

/* ---------- Kệ sách: chọn kệ, tạo, đổi tên, xoá ---------- */
function shelfPicker(ids) {
  const one = ids.length === 1 ? allBooks.find(b => b.id === ids[0]) : null;
  const paint = () => {
    const shelves = app.shelves.list();
    return `<div class="shelf-pick">
      ${shelves.length ? `<ul class="shelf-list">${shelves.map(sh => {
        const on = ids.every(id => sh.ids.includes(id));
        return `<li><button type="button" class="shelf-opt" data-pickshelf="${sh.id}" aria-pressed="${on}">
          <span class="chk">${on ? '<svg class="ic"><use href="#i-check"/></svg>' : ''}</span><span>${esc(sh.name)}</span><small>${sh.ids.length} cuốn</small></button></li>`;
      }).join('')}</ul>` : '<p class="hint">Chưa có kệ nào. Đặt tên cho kệ đầu tiên:</p>'}
      <form class="shelf-new" id="shelfNewForm" autocomplete="off">
        <label class="sr" for="shelfNewIn">Tên kệ mới</label>
        <input id="shelfNewIn" type="text" maxlength="40" placeholder="Kệ mới, vd: Muốn đọc">
        <button class="btn sm primary" type="submit"><svg class="ic"><use href="#i-plus"/></svg>Tạo</button>
      </form></div>`;
  };
  sheet({
    head: one ? sheetHead(one, 'Xếp vào kệ') : `<div class="sheet-ttl"><b>Xếp ${ids.length} cuốn vào kệ</b><small>Chạm vào kệ để thêm hoặc bỏ</small></div>`,
    body: `<div id="shelfPickBox">${paint()}</div>`
  });
  pickCtx = { ids, paint };
}
let pickCtx = null;
function shelfNameSheet(id) {
  const sh = id ? app.shelves.get(id) : null;
  sheet({
    head: `<div class="sheet-ttl"><b>${sh ? 'Đổi tên kệ' : 'Tạo kệ sách mới'}</b><small>${sh ? esc(sh.name) : 'Kệ giúp gom sách theo ý bạn: Muốn đọc, Đọc lại, Truyện hay…'}</small></div>`,
    body: `<form class="shelf-new" id="shelfNameForm" data-id="${sh ? sh.id : ''}" autocomplete="off">
      <label class="sr" for="shelfNameIn">Tên kệ</label>
      <input id="shelfNameIn" type="text" maxlength="40" value="${sh ? esc(sh.name) : ''}" placeholder="Tên kệ">
      <button class="btn sm primary" type="submit">${sh ? 'Lưu' : 'Tạo kệ'}</button></form>`
  });
  setTimeout(() => $('#shelfNameIn')?.focus(), 50);
}

/* ---------- Thông tin sách & sửa tên ---------- */
const mins = (chars, cpm) => { const m = Math.max(1, Math.round(chars / cpm)); return m < 60 ? `${m} phút` : `${Math.floor(m / 60)} giờ ${m % 60 ? (m % 60) + ' phút' : ''}`.trim(); };
function infoSheet(id) {
  const m = allBooks.find(b => b.id === id); if (!m) return;
  const chars = app.bookChars?.(m) || 0, pct = pctOf(m), st = statusOf(m);
  const shelves = app.shelves?.of(m.id) || [];
  const row = (k, v) => v ? `<div><dt>${k}</dt><dd>${v}</dd></div>` : '';
  sheet({
    head: sheetHead(m, subLine(m)),
    body: `<dl class="info-list">
      ${row('Tác giả', esc(m.author || ''))}
      ${row('Dịch giả', esc(m.translator || ''))}
      ${row('Thể loại', esc(m.genre || ''))}
      ${row('Trạng thái', st === 'reading' ? `Đang đọc · ${pct}%` : STATUS_LBL[st])}
      ${row('Đang ở', m.lastOpened && m.chTitle ? esc(m.chTitle) : '')}
      ${row('Độ dài', `${(m.chLen || []).length} phần · khoảng ${Math.round(chars / 4.6).toLocaleString('vi-VN')} chữ`)}
      ${row('Thời gian', `đọc ${mins(chars, 1000)} · nghe ${mins(chars, 840)}`)}
      ${row('Định dạng', esc([m.format, m.sizeBytes ? fmtSize(m.sizeBytes) : ''].filter(Boolean).join(' · ')))}
      ${row('Thêm vào', new Date(m.added).toLocaleDateString('vi-VN'))}
      ${row('Mở lần cuối', m.lastOpened ? ago(m.lastOpened) : '')}
      ${row('Kệ', esc(shelves.map(x => x.name).join(', ')))}
      ${row('Nguồn', m.source?.drive ? 'Kho sách (Google Drive)' : m.sample ? 'Sách mẫu' : '')}
    </dl>`,
    actions: [
      { label: 'Sửa tên & tác giả', icon: 'i-edit', run: () => editSheet(m.id) },
      { label: 'Xếp vào kệ', icon: 'i-books', run: () => shelfPicker([m.id]) }
    ]
  });
}
function editSheet(id) {
  const m = allBooks.find(b => b.id === id); if (!m) return;
  sheet({
    head: sheetHead(m, 'Sửa thông tin sách'),
    body: `<form class="edit-form" id="editMetaForm" data-id="${m.id}" autocomplete="off">
      <label for="emTitle">Tên sách</label><input id="emTitle" type="text" value="${esc(m.title)}" required>
      <label for="emAuthor">Tác giả</label><input id="emAuthor" type="text" value="${esc(m.author || '')}" placeholder="Chưa rõ">
      <button class="btn primary" type="submit">Lưu</button></form>`
  });
}

/* ---------- Nút nghe nhanh (mini player) ---------- */
let heroT;
function miniBook() {
  if (R.meta) return R.meta;
  return [...allBooks].filter(b => b.lastOpened && !app.isDone?.(b)).sort((a, b) => b.lastOpened - a.lastOpened)[0] || null;
}
let miniId = null;
function renderMini() {
  // Trang chủ đang hiện: cập nhật thẻ lớn (đang nghe / tiến độ) theo cuốn đang mở
  if (!$('#libView').hidden && page === 'home' && allBooks.length) {
    clearTimeout(heroT); heroT = setTimeout(() => renderHome(LIVE(allBooks)), 300);
  }
  const m = miniBook(), bar = $('#nowBar');
  bar.hidden = !m; document.body.classList.toggle('has-nowbar', !!m);
  if (!m) { miniId = null; return; }
  if (miniId !== m.id + (m.cover ? 'i' : '')) { $('#nbCover').innerHTML = coverArt(m, 'round'); miniId = m.id + (m.cover ? 'i' : ''); }
  const playing = !!(R.meta && R.meta.id === m.id && R.playing);
  const buf = playing && !!R.tts?.buffering && (!R.tts.bookId || R.tts.bookId === m.id);
  const pct = pctOf(m);
  $('#nbProg').style.width = pct + '%';
  bar.classList.toggle('playing', playing); bar.classList.toggle('buffering', buf);
  $('#nbTitle').textContent = m.title;
  const chap = R.meta?.id === m.id ? R.prep?.[R.ch]?.title : '';
  $('#nbSub').textContent = (playing ? (buf ? 'Đang chuẩn bị giọng…' : 'Đang nghe') : 'Nghe tiếp') + (chap ? ' · ' + chap : ` · ${Math.round(pct)}%`);
  $('#nbPlay').innerHTML = `<svg class="ic"><use href="#i-${playing ? 'pause' : 'play'}"/></svg>`;
  $('#nbPlay').setAttribute('aria-label', playing ? 'Tạm dừng' : 'Nghe tiếp');
  bar.dataset.id = m.id;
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
  return cat.items.filter(c => !c.inLibrary && !(c.vol > 1)).sort((a, b) => hashStr(a.id + day) - hashStr(b.id + day)).slice(0, 6);
}
function paintCatalogRows() {
  const p = picks();
  $('#secPicks').hidden = !p.length;
  $('#picksRow').className = 'hscroll' + (p.length === 1 ? ' one' : '');
  $('#picksRow').innerHTML = p.map(catCard).join('');
  const all = cat.items;
  // Giống trang Kho sách: hàng bìa nhỏ cuộn ngang, cuối hàng là ô "Xem tất cả"
  $('#storeRow').className = all.length ? 'crow' : 'hscroll one';
  $('#storeRow').innerHTML = all.length ? collapseSeries(all).slice(0, 10).map(tileOf).join('') +
    (all.length > 3 ? `<button class="ctile ctile-more" type="button" data-go="catalog"><span class="ctile-cv"><span class="more-cv"><svg class="ic st"><use href="#i-chev"/></svg></span></span><b>Xem tất cả</b><small>${all.length} cuốn</small></button>` : '')
    : catEmpty();
  $('#secStore .sec-link').disabled = !all.length;
}
async function renderCatalogRows() {
  paintCatalogRows();
  await loadCatalog();
  paintCatalogRows();
  if (page === 'catalog') renderCatalogPage();
}
/* Trang Kho sách: ô tìm + chip thể loại; "Tất cả" xếp mỗi thể loại một kệ cuộn ngang, lọc/tìm thì ra lưới bìa. */
const catView = { series: '', g: '', q: '', sort: LS.get('catSort', 'genre'), have: '' };
const LOOSE = 'Sách lẻ';
const genreOf = c => c.genre || LOOSE;
const fold = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase();
function catTile(c) {
  const have = c.inLibrary && c.bookId;
  return `<article class="ctile" data-cat="${esc(c.id)}" role="button" tabindex="0">
    <span class="ctile-cv">${coverArt({ title: c.title, author: c.author, coverUrl: c.coverUrl })}${have ? '<span class="done-badge" title="Đã có trong tủ sách"><svg class="ic"><use href="#i-check"/></svg></span>' : ''}</span>
    <b>${c.vol ? `<span class="vol">Tập ${c.vol}</span> ` : ''}${esc(c.title)}</b><small>${esc(c.author || genreOf(c))}</small>
    <div class="ctile-foot">${catFoot(c)}</div>
  </article>`;
}
/* Bộ nhiều tập: gộp thành một ô, bấm vào để xem các tập theo thứ tự */
const byVol = (a, b) => (a.vol || 0) - (b.vol || 0) || String(a.title).localeCompare(String(b.title), 'vi');
function collapseSeries(list) {
  const out = [], seen = new Map();
  for (const c of list) {
    if (!c.series) { out.push(c); continue; }
    let g = seen.get(c.series);
    if (!g) { g = { isSeries: true, id: 'series:' + c.series, series: c.series, title: c.series, author: c.author, genre: c.genre, items: [] }; seen.set(c.series, g); out.push(g); }
    g.items.push(c);
  }
  return out.map(c => c.isSeries && c.items.length < 2 ? { ...c.items[0], vol: 0 } : c).map(c => (c.isSeries && c.items.sort(byVol), c));
}
function seriesTile(g) {
  const have = g.items.filter(c => c.inLibrary).length, n = g.items.length;
  return `<article class="ctile series" data-series="${esc(g.series)}" role="button" tabindex="0">
    <span class="ctile-cv">${coverArt({ title: g.series, author: g.author })}<span class="vol-badge">${n} tập</span></span>
    <b>${esc(g.series)}</b><small>${esc(g.author || genreOf(g))}</small>
    <div class="ctile-foot"><button class="dl-btn${have === n ? ' have' : ''}" type="button" data-series="${esc(g.series)}">${have ? `Đã có ${have}/${n} tập` : `Xem ${n} tập`}</button></div>
  </article>`;
}
const tileOf = c => c.isSeries ? seriesTile(c) : catTile(c);
const tiles = l => collapseSeries(l).map(tileOf).join('');
function renderSeriesPage(list, items) {
  const l = items.filter(c => c.series === catView.series).sort(byVol);
  const miss = l.filter(c => !c.inLibrary).length;
  list.className = 'cat-list tiles';
  list.innerHTML = `<div class="series-head">
      <button type="button" class="btn sm" data-seriesback><svg class="ic st"><use href="#i-left"/></svg>Kho sách</button>
      <h2>${esc(catView.series)}</h2><small>${esc([l[0]?.author, l.length + ' tập'].filter(Boolean).join(' · '))}</small>
      ${miss ? `<button type="button" class="btn sm primary" data-seriesdl="${esc(catView.series)}"><svg class="ic st"><use href="#i-dl"/></svg>Tải ${miss === l.length ? 'cả bộ' : miss + ' tập còn thiếu'}</button>` : ''}
    </div>` + l.map(catTile).join('');
}
async function downloadSeries(name) {
  const l = cat.items.filter(c => c.series === name && !c.inLibrary).sort(byVol);
  for (const c of l) { await downloadCat(c.id); }
  if (catView.series === name) renderCatalogPage();
}
function renderCatalogPage() {
  const items = cat.items;
  if (catView.series && !items.some(c => c.series === catView.series)) catView.series = '';
  $('#catCount').textContent = items.length ? items.length + ' cuốn' : '';
  const groups = new Map();
  for (const c of items) { const g = genreOf(c); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(c); }
  // Thể loại có tên xếp theo vần, "Sách lẻ" để cuối
  const gs = [...groups.keys()].sort((a, b) => (a === LOOSE) - (b === LOOSE) || a.localeCompare(b, 'vi'));
  if (catView.g && !groups.has(catView.g)) catView.g = '';
  const show = items.length > 0;
  $('#pgCatalog .cat-tools').hidden = !show;
  $('#catChips').hidden = gs.length < 2;
  $('#catChips').innerHTML = [['', 'Tất cả', items.length], ...gs.map(g => [g, g, groups.get(g).length])].map(([k, l, n]) =>
    `<button type="button" role="tab" aria-pressed="${catView.g === k}" data-catg="${esc(k)}">${esc(l)}<span class="n">${n}</span></button>`).join('');
  const list = $('#catPage');
  if (!show) { list.className = 'cat-list'; list.innerHTML = catEmpty(); return; }
  const q = fold(catView.q.trim());
  $('#catSort').value = catView.sort; $('#catHave').value = catView.have;
  const haveOk = c => !catView.have || (catView.have === 'have') === !!c.inLibrary;
  if (catView.series) { renderSeriesPage(list, items); return; }
  if (!catView.g && !q && !catView.have && catView.sort === 'genre' && gs.length > 1) {
    list.className = 'cat-list';
    list.innerHTML = gs.map(g => {
      const l = groups.get(g);
      return `<section class="sec cat-sec"><div class="sec-h"><button type="button" class="sec-link" data-catg="${esc(g)}"><h2>${esc(g)}</h2><svg class="ic st"><use href="#i-chev"/></svg></button><span class="sec-n">${l.length} cuốn</span></div>
        <div class="crow">${tiles(l)}</div></section>`;
    }).join('');
    return;
  }
  const hit = items.filter(c => (!catView.g || genreOf(c) === catView.g) && haveOk(c) &&
    (!q || fold(c.title + ' ' + (c.author || '') + ' ' + (c.translator || '') + ' ' + (c.genre || '') + ' ' + (c.sub || '')).includes(q)));
  // Thể loại có thư mục con (vd Trinh thám chia theo tác giả): mỗi thư mục con một mục, sách nằm ngoài để cuối
  if (catView.g && !q && catView.sort === 'genre' && hit.some(c => c.sub)) {
    const OTHER = 'Truyện khác';
    const subs = new Map();
    for (const c of hit) { const k = c.sub || OTHER; if (!subs.has(k)) subs.set(k, []); subs.get(k).push(c); }
    const ks = [...subs.keys()].sort((a, b) => (a === OTHER) - (b === OTHER) || a.localeCompare(b, 'vi'));
    list.className = 'cat-list';
    list.innerHTML = ks.map(k => {
      const l = subs.get(k).sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'vi', { numeric: true }));
      return `<section class="sec cat-sec"><div class="sec-h"><h2>${esc(k)}</h2><span class="sec-n">${l.length} cuốn</span></div>
        <div class="crow">${tiles(l)}</div></section>`;
    }).join('');
    return;
  }
  const vi = (a, b) => String(a || '').localeCompare(String(b || ''), 'vi');
  const by = {
    title: (a, b) => vi(a.title, b.title),
    author: (a, b) => vi(a.author || '\uffff', b.author || '\uffff') || vi(a.title, b.title),
    new: (a, b) => String(b.modified || '').localeCompare(String(a.modified || '')) || vi(a.title, b.title),
    small: (a, b) => (a.sizeBytes || Infinity) - (b.sizeBytes || Infinity) || vi(a.title, b.title),
    genre: (a, b) => (genreOf(a) === LOOSE) - (genreOf(b) === LOOSE) || vi(genreOf(a), genreOf(b)) || vi(a.title, b.title)
  }[catView.sort];
  if (by) hit.sort(by);
  list.className = 'cat-list tiles';
  list.innerHTML = hit.length ? (q ? hit.map(catTile).join('') : tiles(hit))
    : `<div class="card empty-card"><b>Không thấy cuốn nào</b><span>Thử từ khoá khác hoặc chọn “Tất cả”.</span></div>`;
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
  const st = statusOf(m), pct = pctOf(m);
  const shelves = app.shelves?.of(m.id) || [];
  sheet({
    head: sheetHead(m, [subLine(m), st === 'reading' ? `đã đọc ${pct}%` : STATUS_LBL[st].toLowerCase(),
      shelves.length ? 'kệ: ' + shelves.map(x => x.name).join(', ') : ''].filter(Boolean).join(' · ')),
    actions: [
      { label: m.lastOpened ? 'Đọc tiếp' : 'Bắt đầu đọc', icon: 'i-book-open', attrs: `data-open="${m.id}"` },
      { label: m.lastOpened ? 'Nghe tiếp' : 'Nghe sách nói', icon: 'i-headphones', attrs: `data-open="${m.id}" data-autoplay="1"` },
      { label: 'Xếp vào kệ…', icon: 'i-books', run: () => shelfPicker([m.id]) },
      ...(app.exportDialog && app.player?.canExport ? [{ label: 'Xuất tệp nghe', icon: 'i-export', run: () => app.exportDialog(m.id) }] : []),
      { label: 'Thông tin sách', icon: 'i-info', run: () => infoSheet(m.id) },
      st === 'done'
        ? { label: 'Đánh dấu chưa đọc', icon: 'i-refresh', run: () => app.setBookStatus?.(m.id, 'new') }
        : { label: 'Đánh dấu đã đọc xong', icon: 'i-check', run: () => app.setBookStatus?.(m.id, 'done') },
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
      <p class="about-ver">${esc(versionLabel())}</p>
      <p class="about-exit" id="aboutExit" hidden></p></div>`,
    actions: [
      { label: 'Cài đặt đọc', icon: 'i-book-open', run: () => app.openPanel?.('#setDrawer', 'read') },
      { label: 'Cài đặt nghe (giọng đọc)', icon: 'i-wave-st', run: () => app.openPanel?.('#setDrawer', 'listen') }
    ]
  });
  showLastExit();
}

/** Lý do app bị tắt lần gần nhất (Android 11+ ghi lại): giúp biết app tự lỗi hay bị Android dọn. */
async function showLastExit() {
  const r = await app.player?.lastExit?.();
  const el = $('#aboutExit'); if (!r || !el) return;
  const when = t => new Date(t).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
  const lines = [];
  const x = (r.exits || [])[0];
  if (x) {
    const where = x.importance <= 100 ? 'đang mở trên màn hình' : x.importance <= 125 ? 'đang phát nền' : 'đang ở nền';
    const mb = Math.round((x.pssKb || x.rssKb || 0) / 1024);
    lines.push(`Lần tắt gần nhất (${when(x.at)}): <b>${esc(x.label)}</b>, lúc đó ${where}${mb ? `, app dùng ${mb} MB RAM` : ''}.`);
    // Hai lần trước đó (ngắn gọn)
    for (const y of (r.exits || []).slice(1, 3)) {
      const m = Math.round((y.pssKb || y.rssKb || 0) / 1024);
      lines.push(`${when(y.at)}: ${esc(y.label)}${m ? `, ${m} MB` : ''}.`);
    }
  }
  if (r.nowPssKb) lines.push(`Lúc này app đang dùng ${Math.round(r.nowPssKb / 1024)} MB RAM.`);
  if (r.rendererAt && (!x || r.rendererAt > x.at - 60000))
    lines.push(`Giao diện bị Android tắt lúc ${when(r.rendererAt)}${r.rendererCrash ? ' (lỗi)' : ' (thiếu bộ nhớ)'}, đã tự mở lại, giọng đọc vẫn chạy.`);
  if (!lines.length) return;
  el.innerHTML = lines.join('<br>'); el.hidden = false;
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
    if (app.stats?.renderPage) { goPage('stats'); return; } // trang Thống kê (vùng TÍNH NĂNG SÁCH)
    if (app.stats?.openGoal) { app.stats.openGoal(); return; }
    const st = await app.stats?.today?.();
    if (st) toast(`Hôm nay đã nghe ${Math.round(st.minutes || 0)} phút · mục tiêu ${st.goal || 0} phút · chuỗi ${st.streak || 0} ngày`);
  });
  app.onStatsChanged = () => { if (!$('#pgHome').hidden) renderChips(); };
  // Cài đặt kho sách (đường link thư mục Drive…): ngăn kéo của vùng TÍNH NĂNG SÁCH
  document.addEventListener('click', e => { if (e.target.closest('[data-catcfg]')) app.openCatalog?.(); });
  $('#nbOpen').addEventListener('click', () => { const id = $('#nowBar').dataset.id; if (id) app.openBook(id); });
  $('#nbPlay').addEventListener('click', () => {
    const id = $('#nowBar').dataset.id; if (!id) return;
    if (R.meta?.id === id && R.sents?.length) { app.togglePlay?.(); setTimeout(renderMini, 50); }
    else app.openBook(id, true);
  });

  // Phòng thu: biểu mẫu và hàng "Nghe sau" do books-studio.js xử lý. Nút trong Cài đặt mở từ điển cách đọc.
  $('#vdGo')?.addEventListener('click', () => {
    app.closePanels?.(); goPage('studio');
    requestAnimationFrame(() => $('#secDict')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  });

  // Bấm trong khung chính (chạy trước trình xử lý data-open chung trên document)
  $('#libView').addEventListener('click', e => {
    // Chế độ chọn nhiều: chạm vào sách để chọn/bỏ chọn thay vì mở
    if (sel) {
      const it = e.target.closest('#grid [data-id]');
      if (it) { e.stopPropagation(); e.preventDefault(); toggleSel(it.dataset.id); return; }
    }
    const menu = e.target.closest('[data-menu]');
    if (menu) { e.stopPropagation(); (menu.dataset.menu === 'cat' ? catMenu : bookMenu)(menu.dataset.id); return; }
    const dl = e.target.closest('[data-catdl]');
    if (dl) { e.stopPropagation(); if (dl.tagName === 'BUTTON') downloadCat(dl.dataset.catdl); return; }
    if (e.target.closest('[data-catrefresh]')) { refreshCatalog(); return; }
    const sdl = e.target.closest('[data-seriesdl]');
    if (sdl) { e.stopPropagation(); sdl.disabled = true; downloadSeries(sdl.dataset.seriesdl); return; }
    if (e.target.closest('[data-seriesback]')) { catView.series = ''; renderCatalogPage(); return; }
    const sr = e.target.closest('[data-series]');
    if (sr) { e.stopPropagation(); catView.series = sr.dataset.series; if (page !== 'catalog') goPage('catalog'); else renderCatalogPage(); $('#pgCatalog').scrollIntoView?.({ block: 'start' }); return; }
    const go = e.target.closest('[data-go]');
    if (go) {
      if (go.dataset.sort && app.lib) { app.lib.sort = go.dataset.sort; app.lib.f = 'all'; app.lib.q = ''; renderShelf(allBooks); }
      if (go.dataset.filter && app.lib) {
        app.lib.f = go.dataset.filter; app.lib.q = '';
        if (app.lib.f.startsWith('shelf:')) app.lib.sort = 'shelf';
        else if (app.lib.sort === 'shelf') app.lib.sort = 'recent';
        renderShelf(allBooks);
      }
      goPage(go.dataset.go); return;
    }
    if (e.target.closest('[data-open]')) return; // để reader.js mở sách
    const cc = e.target.closest('[data-cat]');
    if (cc) { const c = catById(cc.dataset.cat); if (c?.inLibrary && c.bookId) app.openBook(c.bookId); else catMenu(cc.dataset.cat); }
  });
  // Kho sách: tìm và lọc thể loại
  $('#catSearch').addEventListener('input', e => { catView.q = e.target.value; catView.series = ''; renderCatalogPage(); });
  $('#catSort').addEventListener('change', e => { catView.sort = e.target.value; LS.set('catSort', catView.sort); renderCatalogPage(); });
  $('#catHave').addEventListener('change', e => { catView.have = e.target.value; renderCatalogPage(); });
  $('#pgCatalog').addEventListener('click', e => {
    const g = e.target.closest('[data-catg]'); if (!g) return;
    e.stopPropagation(); catView.g = g.dataset.catg; catView.series = ''; renderCatalogPage();
    $('#catChips [aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  });
  // Thư viện: kiểu xem, chọn nhiều, kệ sách
  $('#viewBtn').addEventListener('click', () => {
    app.lib.view = app.lib.view === 'list' ? 'grid' : 'list'; LS.set('libView', app.lib.view); renderShelf(allBooks);
  });
  $('#selBtn').addEventListener('click', () => setSelecting(!sel));
  $('#selBar').addEventListener('click', e => { const b = e.target.closest('[data-selact]'); if (b) selAction(b.dataset.selact, b); });
  $('#pgLib').addEventListener('click', e => {
    if (e.target.closest('[data-newshelf]')) { shelfNameSheet(null); return; }
    const ren = e.target.closest('[data-shelfren]'); if (ren) { shelfNameSheet(ren.dataset.shelfren); return; }
    const del = e.target.closest('[data-shelfdel]');
    if (del) {
      if (!del.classList.contains('armed')) {
        del.classList.add('armed'); del.textContent = 'Bấm lần nữa để xoá kệ';
        setTimeout(() => { if (del.isConnected) { del.classList.remove('armed'); del.textContent = 'Xoá kệ'; } }, 3000);
        return;
      }
      const sh = app.shelves.get(del.dataset.shelfdel);
      app.shelves.remove(del.dataset.shelfdel); app.lib.f = 'all'; LS.set('filter', 'all');
      toast(`Đã xoá kệ “${sh?.name || ''}” (sách vẫn còn trong tủ)`); renderShelf(allBooks);
    }
  });
  // Bảng kệ sách / sửa tên trong #sheet
  $('#sheet').addEventListener('click', e => {
    const b = e.target.closest('[data-pickshelf]'); if (!b || !pickCtx) return;
    const sh = app.shelves.get(b.dataset.pickshelf);
    const on = !pickCtx.ids.every(id => sh.ids.includes(id));
    for (const id of pickCtx.ids) app.shelves.setBook(sh.id, id, on);
    $('#shelfPickBox').innerHTML = pickCtx.paint();
    toast(on ? `Đã xếp vào kệ “${sh.name}”` : `Đã bỏ khỏi kệ “${sh.name}”`);
    renderShelf(allBooks);
  });
  $('#sheet').addEventListener('submit', async e => {
    e.preventDefault();
    if (e.target.id === 'shelfNewForm' && pickCtx) {
      const sh = app.shelves.create($('#shelfNewIn').value); if (!sh) return;
      app.shelves.addBooks(sh.id, pickCtx.ids);
      $('#shelfPickBox').innerHTML = pickCtx.paint();
      toast(`Đã xếp vào kệ “${sh.name}”`); renderShelf(allBooks);
      if (sel) setSelecting(false);
    } else if (e.target.id === 'shelfNameForm') {
      const id = e.target.dataset.id, name = $('#shelfNameIn').value;
      if (id) app.shelves.rename(id, name);
      else { const sh = app.shelves.create(name); if (!sh) return; app.lib.f = 'shelf:' + sh.id; app.lib.sort = 'shelf'; LS.set('filter', app.lib.f); }
      closeSheet(); renderShelf(allBooks);
    } else if (e.target.id === 'editMetaForm') {
      await app.editBookMeta?.(e.target.dataset.id, { title: $('#emTitle').value, author: $('#emAuthor').value });
      closeSheet(); toast('Đã lưu thông tin sách');
    }
  });
  // Sửa tên / trạng thái của cuốn đang mở: cập nhật bản trong bộ nhớ của trình đọc để không bị ghi đè
  app.onBookMetaChanged = m => {
    if (!R.meta || R.meta.id !== m.id) return;
    Object.assign(R.meta, { title: m.title, author: m.author });
    if (m.status) Object.assign(R.meta, { status: m.status, statusAt: m.statusAt }); else { delete R.meta.status; delete R.meta.statusAt; }
    $('#rBook').textContent = m.title;
  };

  // Thẻ dạng role="button": Enter / Space để mở
  $('#libView').addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.card[role="button"]')) { e.preventDefault(); e.target.click(); }
  });
}
