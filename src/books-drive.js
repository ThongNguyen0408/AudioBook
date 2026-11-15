// [Vùng: TÍNH NĂNG SÁCH] Đọc trang thư mục Google Drive công khai (không cần khoá API).
// Chỉ gồm hàm thuần (không đụng DOM, không gọi mạng) để chạy thử được bằng node.
//
// Trang dùng: https://drive.google.com/embeddedfolderview?id=<ID>#list
// Cấu trúc (Google có thể đổi bất cứ lúc nào, nên đọc "dễ tính"):
//   <div class="flip-entry" id="entry-<ID>">
//     <a href="https://drive.google.com/file/d/<ID>/view?usp=drive_web">   (thư mục con: /drive/folders/<ID>)
//       <img src="https://drive-thirdparty.googleusercontent.com/16/type/application/epub+zip">
//       <div class="flip-entry-title">Tên tệp.epub</div>
//       <div class="flip-entry-last-modified"><div>12 thg 3</div></div>

/** Lấy mã thư mục từ đường link Drive (hoặc chính mã thư mục). Trả về '' nếu không nhận ra. */
export function folderIdFromLink(s) {
  s = String(s || '').trim();
  const m = s.match(/\/folders\/([\w-]{10,})/) || s.match(/[?&]id=([\w-]{10,})/);
  if (m) return m[1];
  return /^[\w-]{10,}$/.test(s) ? s : '';
}

export const folderViewUrl = id => `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(id)}#list`;
export const downloadUrl = id => `https://drive.usercontent.google.com/download?id=${encodeURIComponent(id)}&export=download&confirm=t`;

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export function decodeEntities(s) {
  return String(s || '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return String.fromCodePoint(n); } catch { return all; }
    }
    return ENT[e.toLowerCase()] ?? all;
  });
}
const stripTags = s => decodeEntities(String(s || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

/**
 * Nhận dạng loại trang Drive trả về.
 *  'folder'  : trang thư mục công khai (có thể rỗng)
 *  'private' : bị chuyển sang trang đăng nhập Google (thư mục chưa chia sẻ công khai)
 *  'notfound': Drive báo không có thư mục
 *  'unknown' : không nhận ra
 */
export function pageKind(html, finalUrl = '') {
  const h = String(html || '');
  if (/flip-entries|flip-entry|class="?flip-view/i.test(h)) return 'folder';
  if (/accounts\.google\.com/.test(finalUrl) || /ServiceLogin|identifierId|accounts\.google\.com\/v3\/signin|<title>[^<]*(Sign in|Đăng nhập)/i.test(h)) return 'private';
  if (/<title>[^<]*(Not Found|Không tìm thấy|Error 404)/i.test(h) || /\b404\b[^<]{0,40}(Not Found|That’s an error)/i.test(h)) return 'notfound';
  return 'unknown';
}

/**
 * Đọc HTML của embeddedfolderview → { title, files: [{id,name,mime,modified}], folders: [{id,name,modified}] }.
 * Không ném lỗi: HTML lạ thì trả danh sách rỗng.
 */
export function parseFolderHtml(html) {
  html = String(html || '');
  const out = { title: '', files: [], folders: [] };
  const t = html.match(/<title>([\s\S]*?)<\/title>/i);
  if (t) out.title = stripTags(t[1]).replace(/\s*[-–]\s*Google\s*(Drive|Docs).*$/i, '');
  const seen = new Set();

  const add = (kind, id, name, mime = '', modified = '') => {
    if (!id || seen.has(id)) return;
    seen.add(id);
    if (kind === 'folder') out.folders.push({ id, name: name || 'Thư mục', modified });
    else out.files.push({ id, name: name || id, mime, modified });
  };

  // Cách 1: từng khối id="entry-<ID>"
  const starts = [];
  const re = /id\s*=\s*["']entry-([\w-]+)["']/g;
  let m;
  while ((m = re.exec(html))) starts.push({ id: m[1], at: m.index });
  starts.forEach((s, i) => {
    const block = html.slice(s.at, i + 1 < starts.length ? starts[i + 1].at : html.length);
    const title = block.match(/class\s*=\s*["'][^"']*flip-entry-title[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
    const mod = block.match(/class\s*=\s*["'][^"']*flip-entry-last-modified[^"']*["'][^>]*>([\s\S]*?)<\/div>\s*(<\/div>)?/i);
    const mime = (block.match(/\/type\/([\w.+-]+\/[\w.+-]+)/) || [])[1] || '';
    const fileHref = block.match(/\/file\/d\/([\w-]+)/);
    const folderHref = block.match(/\/(?:drive\/(?:u\/\d+\/)?folders|folderview\?id=|embeddedfolderview\?id=)\/?([\w-]+)/);
    const isFolder = !fileHref && (folderHref || /vnd\.google-apps\.folder/.test(mime));
    add(isFolder ? 'folder' : 'file', (isFolder ? folderHref?.[1] : fileHref?.[1]) || s.id,
      title ? stripTags(title[1]) : '', mime, mod ? stripTags(mod[1]) : '');
  });

  // Cách 2 (dự phòng khi Google đổi giao diện): quét mọi thẻ <a> trỏ tới tệp/thư mục
  if (!starts.length) {
    const aRe = /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    while ((m = aRe.exec(html))) {
      const href = decodeEntities(m[1]);
      const f = href.match(/\/file\/d\/([\w-]+)/) || href.match(/[?&]id=([\w-]{20,})/);
      const d = href.match(/\/drive\/(?:u\/\d+\/)?folders\/([\w-]+)/);
      const inner = m[2];
      const tt = inner.match(/flip-entry-title[^>]*>([\s\S]*?)<\/div>/i);
      const name = stripTags(tt ? tt[1] : inner);
      if (d) add('folder', d[1], name);
      else if (f && /\/file\/d\//.test(href)) add('file', f[1], name, (inner.match(/\/type\/([\w.+-]+\/[\w.+-]+)/) || [])[1] || '');
    }
  }
  return out;
}

/* ---------- Tên tệp → tên sách / tác giả / dịch giả ---------- */

export const SUPPORTED = ['epub', 'pdf', 'docx', 'txt', 'md', 'markdown'];
const MIME_EXT = {
  'application/epub+zip': 'epub', 'application/pdf': 'pdf', 'text/plain': 'txt', 'text/markdown': 'md',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx'
};

/** Đuôi tệp (epub, pdf…) từ tên hoặc kiểu MIME; '' nếu không biết. */
export function fileExt(name, mime = '') {
  const m = String(name || '').match(/\.([a-z0-9]{2,8})$/i);
  if (m) return m[1].toLowerCase();
  return MIME_EXT[mime] || '';
}

// Họ phổ biến của người Việt: giúp đoán phần nào là tên tác giả.
const VN_SURNAMES = /^(nguyễn|trần|lê|phạm|hoàng|huỳnh|phan|vũ|võ|đặng|bùi|đỗ|hồ|ngô|dương|lý|đinh|đoàn|trương|lâm|mai|tô|trịnh|lương|hà|cao|tạ|kim|văn)\s/i;
// Từ hay gặp trong tên sách, ít khi có trong tên người.
// (Dùng \p{L} thay cho \b vì \b của JavaScript không hiểu chữ có dấu.)
const TITLE_WORDS = /(?<!\p{L})(chương|tập|quyển|truyện|ký|kí|nhật ký|tuyển|toàn tập|tiên|kiếm|ma|thần|đạo|hồi|của|và|những|cuốn|sách|the|of|and|a|an|in|to|how|why)(?!\p{L})/iu;
const VN_MARKS = /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]/i;
const looksLikeName = s => {
  const w = s.split(/\s+/).filter(Boolean);
  if (w.length < 1 || w.length > 5 || /\d/.test(s)) return 0;
  let score = 0;
  if (VN_SURNAMES.test(s + ' ')) score += 2;
  if (w.every(x => /^[A-ZÀ-ỸĐ]/.test(x))) score += 1;
  if (/^[A-Z]\.|\b[A-Z]\.\s/.test(s)) score += 2;            // "J. K. Rowling"
  if (TITLE_WORDS.test(s)) score -= 2;
  if (w.length <= 3) score += 1;
  return score;
};

/**
 * Đoán tên sách, tác giả, dịch giả từ tên tệp.
 * Hỗ trợ: "Tác giả - Tên sách.epub", "Tên sách - Tác giả.epub", "Tên sách (Tác giả).epub",
 *         thêm "(Dịch: X)" / "[dịch giả X]" / "- X dịch". Thứ tự mặc định khi không đoán được: `order`.
 * @param {'author-title'|'title-author'} order
 */
export function parseBookName(fileName, order = 'author-title') {
  let s = String(fileName || '').replace(/\.[a-z0-9]{2,8}$/i, '');
  // "Tên sách_Tác giả_[nhóm].epub": gạch dưới đóng vai dấu ngăn khi tên có khoảng trắng và không có " - "
  if (!/\s[-–—]\s/.test(s) && /\s/.test(s) && /[^_\s]_[^_\s]/.test(s)) s = s.replace(/_+/g, ' - ');
  s = s.replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  let translator = '';
  // "Tác giả & Người dịch (dịch)"
  const amp = s.match(/\s*&\s*([^&()]+?)\s*\(dịch\)/i);
  if (amp) { translator = amp[1].trim(); s = s.replace(amp[0], '').trim(); }
  // Dịch giả
  const tr = s.match(/[([]\s*(?:người dịch|dịch giả|dịch|translated by|trans\.?)\s*[:\-]?\s*([^)\]]+)[)\]]/i)
    || s.match(/\s[-–]\s*([^-–]+?)\s+dịch\s*$/i)
    || s.match(/\s[-–]\s*(?:dịch giả|người dịch|dịch)\s*[:\-]?\s*([^-–]+)$/i);
  if (tr && !translator) { translator = tr[1].trim(); s = s.replace(tr[0], '').trim(); }
  // Bỏ chú thích thừa: [Full], (Full), (bản đẹp), (1)…
  s = s.replace(/\s*[([](full|hoàn|hoàn thành|bản đẹp|ebook|epub|pdf|prc|azw3|gtđ|\d{1,3})[)\]]\s*/gi, ' ').trim();
  s = s.replace(/\s+[-–—]\s+(gtđ|full)\s*$/i, '').replace(/\s+[-–—]\s*$/, '').trim();

  let title = s, author = '';
  const paren = s.match(/^(.+?)\s*\(([^()]+)\)\s*$/);
  const parts = s.split(/\s+[-–—]\s+/).map(x => x.trim()).filter(Boolean);
  if (parts.length >= 2) {
    const a = parts[0], b = parts.slice(1).join(' - ');
    let sa = looksLikeName(a), sb = looksLikeName(b);
    // Tên nước ngoài (không dấu) đứng cạnh tên sách tiếng Việt (có dấu): phần không dấu là tác giả
    if (VN_MARKS.test(a) !== VN_MARKS.test(b)) { if (VN_MARKS.test(a)) sb += 1; else sa += 1; }
    if (sa > sb) { author = a; title = b; }
    else if (sb > sa) { author = b; title = a; }
    else if (order === 'title-author') { title = a; author = b; }
    else { author = a; title = b; }
  } else if (paren && looksLikeName(paren[2]) >= 1) {
    title = paren[1].trim(); author = paren[2].trim();
  }
  return { title: title || s || 'Không tên', author, translator };
}

/** 2412345 → "2,3 MB" (kiểu viết Việt Nam). */
export function fmtSize(bytes) {
  if (!bytes && bytes !== 0) return '';
  const n = +bytes;
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return Math.max(1, Math.round(n / 1024)) + ' KB';
  return (n / 1048576).toFixed(1).replace('.', ',') + ' MB';
}

/** Trang cảnh báo "không quét được virus" của Drive: lấy lại link tải thật từ form. '' nếu không phải. */
export function confirmUrlFromHtml(html) {
  const f = String(html || '').match(/<form[^>]*id=["']download-form["'][^>]*action=["']([^"']+)["'][^>]*>([\s\S]*?)<\/form>/i)
    || String(html || '').match(/<form[^>]*action=["']([^"']*\/download[^"']*)["'][^>]*>([\s\S]*?)<\/form>/i);
  if (!f) {
    const a = String(html || '').match(/href=["']([^"']*\/uc\?export=download[^"']*confirm=[^"']+)["']/i);
    return a ? decodeEntities(a[1]).replace(/^\//, 'https://drive.google.com/') : '';
  }
  const params = [];
  const inRe = /<input[^>]*name=["']([^"']+)["'][^>]*value=["']([^"']*)["'][^>]*>/gi;
  let m;
  while ((m = inRe.exec(f[2]))) params.push(encodeURIComponent(m[1]) + '=' + encodeURIComponent(decodeEntities(m[2])));
  return decodeEntities(f[1]) + (params.length ? '?' + params.join('&') : '');
}

/** Lấy tổng dung lượng từ header "Content-Range: bytes 0-0/12345" hoặc Content-Length. */
export function sizeFromHeaders(headers = {}) {
  const get = k => { for (const [hk, v] of Object.entries(headers || {})) if (hk.toLowerCase() === k) return Array.isArray(v) ? v[0] : v; };
  const cr = get('content-range');
  const m = cr && String(cr).match(/\/(\d+)\s*$/);
  if (m) return +m[1];
  const cl = +get('content-length');
  return cl > 1 ? cl : 0;
}
