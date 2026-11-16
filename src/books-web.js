// [Vùng: TÍNH NĂNG SÁCH] Lấy bài viết từ một đường link: tải trang, bỏ quảng cáo/menu/bình luận,
// giữ phần nội dung chính để đọc. Không dùng thư viện ngoài: chấm điểm từng khối theo lượng chữ trong <p>
// (giống cách các chế độ "đọc" của trình duyệt làm), rồi lấy khối nhiều chữ nhất.
//
// Trên Android, trang được tải bằng CapacitorHttp (phần native) nên không bị chặn CORS.
// Trên trình duyệt (chạy thử) dùng fetch: chỉ tải được trang cùng nguồn hoặc trang cho phép CORS.

import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { norm } from './text.js';

const isNative = Capacitor.isNativePlatform();

/** Lấy đường link đầu tiên trong một đoạn chữ (chữ chia sẻ từ app khác hay kèm tiêu đề phía trước). */
export function findUrl(text) {
  const m = String(text || '').match(/https?:\/\/[^\s<>"'`]+/i);
  return m ? m[0].replace(/[),.;!?»”’]+$/, '') : '';
}
/** Đoạn chữ chỉ là một đường link (có thể kèm vài chữ tiêu đề do app chia sẻ thêm vào). */
export function isLinkOnly(text) {
  const t = String(text || '').trim();
  const u = findUrl(t);
  return !!u && t.replace(u, '').trim().length < 160 && !/\n\s*\n/.test(t);
}
export const hostOf = url => { try { return new URL(url).hostname.replace(/^www\.|^m\./, ''); } catch { return ''; } };

async function fetchHtml(url) {
  if (isNative) {
    const r = await CapacitorHttp.get({
      url, responseType: 'text', connectTimeout: 20000, readTimeout: 60000,
      headers: {
        // Một số trang trả về bản rút gọn / chặn nếu không giống trình duyệt
        'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Mobile Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8',
        'Accept-Language': 'vi,en;q=0.8'
      }
    });
    if (r.status >= 400) throw new Error(`Trang trả về lỗi ${r.status}.`);
    const ct = Object.entries(r.headers || {}).find(([k]) => k.toLowerCase() === 'content-type')?.[1] || '';
    return { html: typeof r.data === 'string' ? r.data : String(r.data ?? ''), type: ct, url: r.url || url };
  }
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Trang trả về lỗi ${r.status}.`);
  return { html: await r.text(), type: r.headers.get('content-type') || '', url: r.url || url };
}

/* ---------------- Tìm nội dung chính ---------------- */

const DROP = 'script,style,noscript,template,iframe,object,embed,form,button,input,select,textarea,svg,canvas,video,audio,nav,footer,aside,menu,dialog,[hidden],[aria-hidden="true"],[role="navigation"],[role="banner"],[role="contentinfo"],[role="complementary"]';
// Khối có class/id thế này thường không phải nội dung chính
const JUNK = /(^|[-_\s])(comment|comments|binh-?luan|share|sharing|social|related|lien-?quan|tin-?khac|sidebar|widget|footer|header|menu|nav|navbar|breadcrumbs?|banner|ads?|advert\w*|quang-?cao|promo|sponsor\w*|subscribe|newsletter|popup|modal|cookie|consent|tags?|author-box|recommend\w*|most-?read|trending|toolbar|pagination|paging)($|[-_\s])/i;
const KEEP = /(article|content|noi-?dung|body|main|post|entry|story|detail|chi-?tiet|chapter|chuong|reading|text)/i;
const BLOCK = new Set('p div section article main li ul ol blockquote pre h1 h2 h3 h4 h5 h6 table tr td th dd dt dl figure figcaption header br hr center'.split(' '));
const LINE_JUNK = /^(xem thêm|đọc thêm|tin liên quan|bài liên quan|có thể bạn quan tâm|chia sẻ|bình luận|quảng cáo|theo dõi|đăng ký|đăng nhập|tải ứng dụng|ảnh\s*:|video\s*:|nguồn\s*:|>>|tags?\s*:|từ khoá\s*:|bấm để|click|advertisement)/i;

const textLen = el => norm(el.textContent).length;
function linkLen(el) { let n = 0; for (const a of el.querySelectorAll('a')) n += norm(a.textContent).length; return n; }

function clean(doc) {
  for (const el of [...doc.querySelectorAll(DROP)]) el.remove();
  const all = textLen(doc.body) || 1;
  for (const el of [...doc.body.querySelectorAll('*')]) {
    if (!el.isConnected) continue;
    const sig = (el.id || '') + ' ' + (typeof el.className === 'string' ? el.className : '');
    // Không xoá khối bọc gần hết trang (vd. "container has-sidebar")
    if (sig.trim() && JUNK.test(sig) && !KEEP.test(sig) && textLen(el) < all * 0.4) el.remove();
  }
}

/** Chấm điểm: mỗi đoạn văn cộng điểm cho khối cha (đủ điểm) và khối ông (nửa điểm). */
function bestBlock(doc) {
  const score = new Map();
  const add = (el, v) => { if (el && el !== doc.documentElement) score.set(el, (score.get(el) || 0) + v); };
  const paras = doc.body.querySelectorAll('p, pre, blockquote, li');
  for (const p of paras) {
    const n = textLen(p); if (n < 25) continue;
    const v = 1 + (norm(p.textContent).match(/[,，]/g) || []).length + Math.min(3, Math.floor(n / 100));
    add(p.parentElement, v); add(p.parentElement?.parentElement, v / 2);
  }
  // Trang truyện hay để chữ trong <div> ngắt bằng <br> thay vì <p>
  for (const d of doc.body.querySelectorAll('div, td, section, article')) {
    let own = 0, br = 0;
    for (const c of d.childNodes) {
      if (c.nodeType === 3) own += c.nodeValue.trim().length;
      else if (c.localName === 'br') br++;
      else if (/^(b|i|em|strong|span|font|u)$/.test(c.localName || '')) own += c.textContent.trim().length;
    }
    if (own > 200 && br >= 2) add(d, own / 100 + br);
  }
  let best = null, top = 0;
  for (const [el, s0] of score) {
    const len = textLen(el) || 1;
    const s = s0 * (1 - Math.min(0.9, linkLen(el) / len)); // nhiều chữ là link → menu / danh sách bài
    if (s > top) { top = s; best = el; }
  }
  // Khối được chọn chỉ là một phần nhỏ của <article>: lấy cả <article>
  const art = best?.closest('article, [itemprop="articleBody"], main');
  if (art && textLen(art) < textLen(best) * 1.6 && linkLen(art) / (textLen(art) || 1) < 0.3) best = art;
  return best || doc.querySelector('article, main, [itemprop="articleBody"]') || doc.body;
}

/** Gom chữ trong khối thành các đoạn; tiêu đề h2/h3 đánh dấu bằng { head }. */
function collect(el, out) {
  let buf = '';
  const flush = () => { const t = norm(buf); if (t) out.push({ t }); buf = ''; };
  for (const n of el.childNodes) {
    if (n.nodeType === 3) { buf += n.nodeValue; continue; }
    if (n.nodeType !== 1) continue;
    const tag = (n.localName || '').toLowerCase();
    if (tag === 'br') { flush(); continue; }
    if (/^h[1-4]$/.test(tag)) { flush(); const t = norm(n.textContent); if (t) out.push({ t, head: true }); continue; }
    if (BLOCK.has(tag) || n.querySelector?.('p,div,br,li,h2,h3')) { flush(); collect(n, out); if (tag === 'li') flush(); }
    else buf += n.textContent;
  }
  flush();
}

function pickTitle(doc) {
  const meta = sel => doc.querySelector(sel)?.getAttribute('content')?.trim();
  const og = meta('meta[property="og:title"]') || meta('meta[name="twitter:title"]');
  const h1 = norm(doc.querySelector('article h1, h1')?.textContent || '');
  let t = og || h1 || norm(doc.title || '');
  // Bỏ tên trang ở cuối: "Tiêu đề - VnExpress", "Tiêu đề | Báo Tuổi Trẻ"
  if (!og || og === norm(doc.title || '')) t = t.replace(/\s+[-|–—·]\s+[^-|–—·]{2,40}$/, '');
  return { title: norm(t), h1 };
}

/**
 * Tách bài viết từ HTML. Trả về { title, site, chapters:[{title, paras}] }.
 * Bài dài có nhiều tiêu đề phụ thì mỗi tiêu đề thành một mục để dễ nhảy tới.
 */
export function extractArticle(html, url = '') {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const { title, h1 } = pickTitle(doc);
  const site = norm(doc.querySelector('meta[property="og:site_name"]')?.getAttribute('content') || '') || hostOf(url);
  const desc = norm(doc.querySelector('meta[property="og:description"], meta[name="description"]')?.getAttribute('content') || '');
  clean(doc);
  const block = bestBlock(doc);
  const items = [];
  collect(block, items);
  // Bỏ dòng rác và tiêu đề lặp lại tên bài
  const lines = items.filter(x => x.t.length > 1 && !(x.t.length < 90 && LINE_JUNK.test(x.t)) &&
    !(x.head && (x.t === title || x.t === h1)));
  const total = lines.reduce((a, x) => a + x.t.length, 0);
  const heads = lines.filter(x => x.head).length;
  const chapters = [];
  let cur = { title: title || 'Bài viết', paras: [] };
  for (const x of lines) {
    if (x.head && total > 4000 && heads >= 2 && x.t.length < 120) {
      if (cur.paras.length) chapters.push(cur);
      cur = { title: x.t, paras: [] };
    } else cur.paras.push(x.t);
  }
  if (cur.paras.length) chapters.push(cur);
  // Không tìm được gì: dùng phần mô tả của trang
  if (!chapters.length && desc) chapters.push({ title: title || 'Bài viết', paras: [desc] });
  return { title: title || site || 'Bài viết', site, chapters };
}

/** Tải một đường link và lấy bài viết. Ném lỗi bằng tiếng Việt dễ hiểu. */
export async function fetchArticle(url) {
  let r;
  try { r = await fetchHtml(url); }
  catch (e) {
    if (/^Trang trả về lỗi/.test(e?.message)) throw new Error(e.message + ' Kiểm tra lại đường link.');
    throw new Error(isNative ? 'Không tải được trang. Kiểm tra mạng hoặc đường link rồi thử lại.'
      : 'Trình duyệt không cho tải trang này (chặn CORS). Bản Android tải được.');
  }
  const final = r.url || url;
  if (/text\/plain/i.test(r.type)) {
    const paras = r.html.split(/\n\s*\n/).map(norm).filter(Boolean);
    return { title: hostOf(final), site: hostOf(final), url: final, chapters: [{ title: hostOf(final), paras }] };
  }
  if (r.type && !/html|xml/i.test(r.type)) throw new Error('Đường link này không phải trang web (có thể là tệp PDF, ảnh…). Hãy tải tệp về rồi thêm vào tủ sách.');
  const a = extractArticle(r.html, final);
  const words = a.chapters.reduce((n, c) => n + c.paras.join(' ').split(/\s+/).length, 0);
  if (words < 40) throw new Error('Không tìm thấy nội dung bài viết ở trang này. Thử mở trang, chép phần chữ rồi dán vào.');
  return { ...a, url: final };
}
