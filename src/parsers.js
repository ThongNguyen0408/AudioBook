// Đọc các định dạng sách và chuyển về cùng một dạng:
//   { title, author, format, chapters: [{ title, paras: [string] }], cover }
// Thư viện JSZip, pdf.js, mammoth được chép vào www/vendor lúc build (xem build.mjs),
// nên app đọc tệp được cả khi không có mạng.

import { norm, hash } from './text.js';

const LIBS = {
  jszip: 'vendor/jszip.min.js',
  pdf: 'vendor/pdf.min.js',
  pdfWorker: 'vendor/pdf.worker.min.js',
  mammoth: 'vendor/mammoth.browser.min.js'
};
const loading = {};
function loadScript(src) {
  if (!loading[src]) loading[src] = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.onload = res;
    s.onerror = () => { delete loading[src]; rej(new Error('Không tải được thư viện đọc tệp: ' + src)); };
    document.head.appendChild(s);
  });
  return loading[src];
}

let statusCb = () => {};
export function onParseStatus(fn) { statusCb = fn; }

/* ---------- Gom thành sách ---------- */
export function makeBook({ title, author = '', format, chapters, cover = null, sample = false }) {
  chapters = chapters
    .map(c => ({ title: norm(c.title), paras: c.paras.map(norm).filter(Boolean) }))
    .filter(c => c.paras.length);
  const out = [];
  for (const c of chapters) {
    if (c.paras.length <= 120) { out.push(c); continue; }
    for (let i = 0, k = 1; i < c.paras.length; i += 100, k++) out.push({ title: (c.title || 'Phần') + ' (' + k + ')', paras: c.paras.slice(i, i + 100) });
  }
  out.forEach((c, i) => { if (!c.title) c.title = 'Phần ' + (i + 1); });
  const chLen = out.map(c => c.paras.reduce((a, p) => a + p.length, 0));
  const id = 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  title = norm(title) || 'Không tên';
  return {
    meta: { id, title, author: norm(author), format, added: Date.now(), lastOpened: 0, pos: { ch: 0, s: 0, frac: 0 }, chLen, cover, hue: hash(title) % 360, sample },
    content: { id, chapters: out }
  };
}

/* ---------- TXT / MD ---------- */
export function decodeText(buf) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch {}
  try { return new TextDecoder('windows-1258').decode(buf); } catch {}
  return new TextDecoder('utf-8').decode(buf);
}

export const HEAD = /^(chương|chuong|chapter|hồi|quyển|phần|tập|part|book|mục)\s+([0-9]+|[ivxlcdm]+)\b/i;

export function parsePlain(text, title, markdown = false) {
  text = text.replace(/\r\n?/g, '\n');
  let blocks = text.split(/\n\s*\n/);
  if (blocks.length < 3) blocks = text.split('\n');
  const chapters = [];
  let cur = { title: '', paras: [] };
  for (const b of blocks) {
    const raw = b.trim(); if (!raw) continue;
    const isMdHead = markdown && /^#{1,2}\s/.test(raw);
    let t = markdown
      ? raw.replace(/^#{1,6}\s+/, '').replace(/[*_`>]+/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      : raw;
    t = norm(t.replace(/\n/g, ' '));
    if (!t) continue;
    if ((isMdHead || HEAD.test(t)) && t.length < 120) {
      if (cur.paras.length) chapters.push(cur);
      cur = { title: t, paras: [] };
    } else cur.paras.push(t);
  }
  if (cur.paras.length) chapters.push(cur);
  return { title, format: markdown ? 'MD' : 'TXT', chapters };
}

/* ---------- EPUB ---------- */
const BLOCKS = new Set('p div h1 h2 h3 h4 h5 h6 li ul ol blockquote pre section article table tbody tr td th dd dt dl figure figcaption header footer aside nav hr body main'.split(' '));
function hasBlock(n) {
  for (const c of n.getElementsByTagName('*')) if (BLOCKS.has((c.localName || '').toLowerCase())) return true;
  return false;
}
function collect(el, out) {
  let buf = '';
  const flush = () => { const t = norm(buf); if (t) out.push(t); buf = ''; };
  for (const n of el.childNodes) {
    if (n.nodeType === 3) { buf += n.nodeValue; continue; }
    if (n.nodeType !== 1) continue;
    const t = (n.localName || '').toLowerCase();
    if (['script', 'style', 'rt', 'rp', 'title'].includes(t)) continue;
    if (t === 'br') { flush(); continue; }
    if (BLOCKS.has(t) || hasBlock(n)) { flush(); collect(n, out); } else buf += n.textContent;
  }
  flush();
}
function parseDoc(s) {
  let d = new DOMParser().parseFromString(s, 'application/xhtml+xml');
  if (d.getElementsByTagName('parsererror').length) d = new DOMParser().parseFromString(s, 'text/html');
  return d;
}
const dirOf = p => p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '';
function resolvePath(base, href) {
  href = href.split('#')[0];
  try { href = decodeURIComponent(href); } catch {}
  if (href.startsWith('/')) return href.slice(1);
  const out = [];
  for (const p of (base + href).split('/')) {
    if (p === '..') out.pop();
    else if (p !== '.' && p !== '') out.push(p);
  }
  return out.join('/');
}
async function shrinkImage(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const w = 300, h = Math.round(img.naturalHeight * (w / img.naturalWidth)) || 450;
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    c.getContext('2d').drawImage(img, 0, 0, w, h);
    return c.toDataURL('image/jpeg', 0.82);
  } finally { URL.revokeObjectURL(url); }
}

export async function parseEpub(buf, fname) {
  await loadScript(LIBS.jszip);
  const zip = await window.JSZip.loadAsync(buf);
  const fileOf = p => zip.file(p) || (() => { try { return zip.file(decodeURIComponent(p)); } catch { return null; } })();
  const read = async p => { const f = fileOf(p); return f ? f.async('string') : null; };
  const xml = s => new DOMParser().parseFromString(s || '', 'application/xml');
  const tag = (d, n) => d.getElementsByTagNameNS('*', n);

  const cont = await read('META-INF/container.xml');
  if (!cont) throw new Error('Tệp EPUB bị hỏng hoặc không đúng định dạng.');
  const opfPath = tag(xml(cont), 'rootfile')[0].getAttribute('full-path');
  const base = dirOf(opfPath);
  const opf = xml(await read(opfPath));
  const title = tag(opf, 'title')[0]?.textContent || fname;
  const author = tag(opf, 'creator')[0]?.textContent || '';

  const manifest = {};
  for (const it of tag(opf, 'item')) {
    manifest[it.getAttribute('id')] = {
      href: resolvePath(base, it.getAttribute('href') || ''),
      type: it.getAttribute('media-type') || '',
      props: it.getAttribute('properties') || ''
    };
  }
  const spine = [...tag(opf, 'itemref')].map(r => manifest[r.getAttribute('idref')]).filter(Boolean);

  // Mục lục: EPUB3 dùng nav.xhtml, EPUB2 dùng toc.ncx
  const tocMap = {};
  try {
    const nav = Object.values(manifest).find(m => m.props.split(/\s+/).includes('nav'));
    const ncxId = tag(opf, 'spine')[0]?.getAttribute('toc');
    if (nav) {
      const d = parseDoc(await read(nav.href)); const nb = dirOf(nav.href);
      for (const a of d.getElementsByTagName('a')) {
        const h = a.getAttribute('href'); if (!h) continue;
        const p = resolvePath(nb, h); if (!tocMap[p]) tocMap[p] = norm(a.textContent);
      }
    }
    if (!Object.keys(tocMap).length && ncxId && manifest[ncxId]) {
      const d = xml(await read(manifest[ncxId].href)); const nb = dirOf(manifest[ncxId].href);
      for (const np of tag(d, 'navPoint')) {
        const src = tag(np, 'content')[0]?.getAttribute('src');
        const label = tag(np, 'text')[0]?.textContent;
        if (src) { const p = resolvePath(nb, src); if (!tocMap[p]) tocMap[p] = norm(label); }
      }
    }
  } catch {}
  const hasToc = Object.keys(tocMap).length > 0;

  const chapters = [];
  let n = 0;
  for (const it of spine) {
    n++; statusCb(`Đang đọc EPUB… ${n}/${spine.length}`);
    if (!/html|xml/.test(it.type)) continue;
    const s = await read(it.href); if (!s) continue;
    const d = parseDoc(s);
    const body = d.getElementsByTagName('body')[0] || d.documentElement;
    const paras = []; collect(body, paras);
    if (!paras.length) continue;
    const t = tocMap[it.href];
    // Tệp không có trong mục lục thường là phần tiếp của chương trước
    if (hasToc && !t && chapters.length) { chapters[chapters.length - 1].paras.push(...paras); continue; }
    const h = d.getElementsByTagName('h1')[0] || d.getElementsByTagName('h2')[0] || d.getElementsByTagName('h3')[0];
    chapters.push({ title: t || (h ? norm(h.textContent) : ''), paras });
  }

  let cover = null;
  try {
    let ci = Object.values(manifest).find(m => m.props.includes('cover-image'));
    if (!ci) {
      const mc = [...tag(opf, 'meta')].find(m => m.getAttribute('name') === 'cover');
      if (mc) ci = manifest[mc.getAttribute('content')];
    }
    if (ci && /image/.test(ci.type)) {
      const f = fileOf(ci.href);
      if (f) cover = await shrinkImage(new Blob([await f.async('blob')], { type: ci.type }));
    }
  } catch {}
  return { title, author, format: 'EPUB', chapters, cover };
}

/* ---------- PDF ---------- */
function pageParas(items) {
  const lines = []; let cur = '', lastY = null;
  for (const it of items) {
    if (!('str' in it)) continue;
    const y = it.transform[5];
    if (lastY !== null && Math.abs(y - lastY) > 2 && cur.trim()) { lines.push(cur); cur = ''; }
    cur += it.str;
    if (it.hasEOL) { if (cur.trim()) lines.push(cur); cur = ''; lastY = null; } else lastY = y;
  }
  if (cur.trim()) lines.push(cur);
  const L = lines.map(norm).filter(Boolean); if (!L.length) return [];
  const lens = L.map(l => l.length).sort((a, b) => a - b);
  const med = lens[Math.floor(lens.length * 0.7)] || 60;
  const paras = []; let p = '';
  for (const l of L) {
    if (p.endsWith('-') && /^[a-zà-ỹ]/.test(l)) p = p.slice(0, -1) + l;
    else p = p ? p + ' ' + l : l;
    // Dòng ngắn kết thúc bằng dấu câu = hết đoạn
    if (l.length < med * 0.75 && /[.!?…:"”»)]$/.test(l)) { paras.push(p); p = ''; }
  }
  if (p) paras.push(p);
  return paras.filter(x => !/^(trang\s*)?\d{1,4}$/i.test(x));
}

export async function parsePdf(buf, fname) {
  await loadScript(LIBS.pdf);
  const lib = window.pdfjsLib;
  lib.GlobalWorkerOptions.workerSrc = LIBS.pdfWorker;
  const pdf = await lib.getDocument({ data: new Uint8Array(buf) }).promise;
  const info = (await pdf.getMetadata().catch(() => null))?.info || {};
  const pages = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    statusCb(`Đang đọc PDF… trang ${i}/${pdf.numPages}`);
    const pg = await pdf.getPage(i);
    const tc = await pg.getTextContent();
    pages.push(pageParas(tc.items));
  }
  // Dùng mục lục (outline) của PDF nếu có, không thì gom 10 trang một phần
  const chapters = [];
  try {
    const ol = await pdf.getOutline();
    if (ol && ol.length > 1) {
      const marks = [];
      for (const o of ol) {
        let dest = o.dest;
        if (typeof dest === 'string') dest = await pdf.getDestination(dest);
        if (!dest || !dest[0]) continue;
        marks.push({ title: o.title, idx: await pdf.getPageIndex(dest[0]) });
      }
      marks.sort((a, b) => a.idx - b.idx);
      if (marks.length > 1) {
        if (marks[0].idx > 0) marks.unshift({ title: 'Mở đầu', idx: 0 });
        for (let k = 0; k < marks.length; k++) {
          const a = marks[k].idx, b = k + 1 < marks.length ? marks[k + 1].idx : pages.length;
          if (b > a) chapters.push({ title: marks[k].title, paras: pages.slice(a, b).flat() });
        }
      }
    }
  } catch {}
  if (!chapters.length) {
    for (let a = 0; a < pages.length; a += 10) {
      const b = Math.min(pages.length, a + 10);
      chapters.push({ title: `Trang ${a + 1}–${b}`, paras: pages.slice(a, b).flat() });
    }
  }
  const t = norm(info.Title);
  return { title: t && !/^untitled|^microsoft word/i.test(t) ? t : fname, author: info.Author || '', format: 'PDF', chapters };
}

/* ---------- DOCX ---------- */
export async function parseDocx(buf, fname) {
  await loadScript(LIBS.mammoth);
  const r = await window.mammoth.convertToHtml({ arrayBuffer: buf });
  const d = new DOMParser().parseFromString(r.value, 'text/html');
  const chapters = []; let cur = { title: '', paras: [] };
  for (const el of d.body.children) {
    const t = el.tagName.toLowerCase(); const txt = norm(el.textContent); if (!txt) continue;
    if (/^h[12]$/.test(t) || (t === 'p' && HEAD.test(txt) && txt.length < 120)) {
      if (cur.paras.length) chapters.push(cur);
      cur = { title: txt, paras: [] };
    } else if (t === 'ul' || t === 'ol') {
      for (const li of el.querySelectorAll('li')) cur.paras.push(norm(li.textContent));
    } else if (t === 'table') {
      for (const tr of el.querySelectorAll('tr')) cur.paras.push(norm([...tr.children].map(c => c.textContent).join(', ')));
    } else cur.paras.push(txt);
  }
  if (cur.paras.length) chapters.push(cur);
  return { title: fname, format: 'DOCX', chapters };
}

/* ---------- MOBI / PRC / AZW (Kindle) ----------
 * Cấu trúc: PalmDB (danh sách bản ghi) → bản ghi 0 chứa đầu PalmDOC + MOBI (+ EXTH: tác giả, ảnh bìa)
 * → các bản ghi chữ (HTML), thường nén kiểu PalmDOC (LZ77 đơn giản). Không đọc được sách có DRM
 * hoặc nén kiểu HUFF/CDIC (hiếm gặp). */
function palmdocDecompress(src) {
  const out = [];
  for (let i = 0; i < src.length;) {
    const c = src[i++];
    if (c >= 1 && c <= 8) { for (let k = 0; k < c && i < src.length; k++) out.push(src[i++]); }
    else if (c <= 0x7f) out.push(c);
    else if (c >= 0xc0) { out.push(0x20, c ^ 0x80); }
    else {
      const pair = ((c << 8) | src[i++]) & 0x3fff;
      const dist = pair >> 3, len = (pair & 7) + 3;
      for (let k = 0; k < len; k++) out.push(out[out.length - dist]);
    }
  }
  return Uint8Array.from(out);
}
/** Giải nén HUFF/CDIC (Kindle đời sau). Theo thuật toán của KindleUnpack (mobi_uncompress.py). */
function huffcdic(huff, cdics) {
  const hv = new DataView(huff.buffer, huff.byteOffset, huff.byteLength);
  const off1 = hv.getUint32(8), off2 = hv.getUint32(12);
  const P = n => 2 ** n;
  const dict1 = [];
  for (let i = 0; i < 256; i++) {
    const v = hv.getUint32(off1 + i * 4);
    const codelen = v & 0x1f, term = v & 0x80;
    dict1.push([codelen, term, ((Math.floor(v / 256) + 1) * P(32 - codelen)) - 1]);
  }
  const mincode = [0], maxcode = [0];
  for (let i = 0; i < 32; i++) {
    const mn = hv.getUint32(off2 + i * 8), mx = hv.getUint32(off2 + i * 8 + 4);
    mincode.push(mn * P(32 - (i + 1)));
    maxcode.push(((mx + 1) * P(32 - (i + 1))) - 1);
  }
  const dict = [];
  for (const c of cdics) {
    const cv = new DataView(c.buffer, c.byteOffset, c.byteLength);
    const phrases = cv.getUint32(8), bits = cv.getUint32(12);
    const n = Math.min(P(bits), phrases - dict.length);
    for (let k = 0; k < n; k++) {
      const off = cv.getUint16(16 + k * 2);
      const blen = cv.getUint16(16 + off);
      dict.push([c.subarray(18 + off, 18 + off + (blen & 0x7fff)), blen & 0x8000]);
    }
  }
  function unpack(data) {
    const d = new Uint8Array(data.length + 8); d.set(data);
    let bitsleft = data.length * 8, bitpos = 0;
    const chunks = [];
    for (;;) {
      const i = bitpos >> 3, sh = bitpos & 7;
      let code = ((d[i] << 24) | (d[i + 1] << 16) | (d[i + 2] << 8) | d[i + 3]) >>> 0;
      if (sh) code = (((code << sh) >>> 0) | (d[i + 4] >> (8 - sh))) >>> 0;
      let [codelen, term, mx] = dict1[code >>> 24];
      if (!term) { while (code < mincode[codelen]) codelen++; mx = maxcode[codelen]; }
      bitpos += codelen; bitsleft -= codelen;
      if (bitsleft < 0 || !codelen) break;
      const r = Math.floor((mx - code) / P(32 - codelen));
      let [slice, flag] = dict[r];
      if (!flag) { dict[r] = [new Uint8Array(0), 1]; slice = unpack(slice); dict[r] = [slice, 1]; }
      chunks.push(slice);
    }
    const out = new Uint8Array(chunks.reduce((a, c) => a + c.length, 0));
    let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; }
    return out;
  }
  return unpack;
}
/** Độ dài phần "đuôi" thêm vào cuối mỗi bản ghi chữ (theo cờ extra data flags). */
function trailingSize(rec, flags) {
  const entry = end => { let num = 0; for (let i = Math.max(0, end - 4); i < end; i++) { const v = rec[i]; if (v & 0x80) num = 0; num = (num << 7) | (v & 0x7f); } return num; };
  let num = 0;
  for (let f = flags >> 1; f; f >>= 1) if (f & 1) num += entry(rec.length - num);
  if (flags & 1) num += (rec[rec.length - num - 1] & 3) + 1;
  return num;
}
export async function parseMobi(buf, fname) {
  const u8 = new Uint8Array(buf), dv = new DataView(buf);
  const nRec = dv.getUint16(76);
  const recOff = i => dv.getUint32(78 + i * 8);
  const rec = i => u8.subarray(recOff(i), i + 1 < nRec ? recOff(i + 1) : u8.length);
  const r0 = recOff(0);
  const compression = dv.getUint16(r0), textRecs = dv.getUint16(r0 + 8), encryption = dv.getUint16(r0 + 12);
  if (encryption) throw new Error('Sách Kindle này có khoá bản quyền (DRM) nên không đọc được.');
  const isMobi = String.fromCharCode(...u8.subarray(r0 + 16, r0 + 20)) === 'MOBI';
  const mh = isMobi ? dv.getUint32(r0 + 20) : 0;
  const enc = isMobi && dv.getUint32(r0 + 28) === 65001 ? 'utf-8' : 'windows-1252';
  const dec = new TextDecoder(enc);
  const extraFlags = isMobi && mh >= 0xE4 ? dv.getUint16(r0 + 0xF2) : 0; // vị trí tính từ đầu bản ghi 0

  // Tên sách, tác giả, ảnh bìa
  let title = fname, author = '', cover = null;
  if (isMobi) {
    const nOff = dv.getUint32(r0 + 84), nLen = dv.getUint32(r0 + 88);
    if (nLen) title = dec.decode(u8.subarray(r0 + nOff, r0 + nOff + nLen)) || fname;
    const firstImg = dv.getUint32(r0 + 108);
    if (dv.getUint32(r0 + 128) & 0x40) {
      let p = r0 + 16 + mh;
      if (String.fromCharCode(...u8.subarray(p, p + 4)) === 'EXTH') {
        const count = dv.getUint32(p + 8); p += 12;
        let coverOff = -1;
        for (let k = 0; k < count; k++) {
          const type = dv.getUint32(p), len = dv.getUint32(p + 4), data = u8.subarray(p + 8, p + len);
          if (type === 100 && !author) author = dec.decode(data);
          if (type === 503) title = dec.decode(data) || title;
          if (type === 201 && data.length >= 4) coverOff = new DataView(data.buffer, data.byteOffset, 4).getUint32(0);
          p += len;
        }
        if (coverOff >= 0 && firstImg + coverOff < nRec) {
          try { cover = await shrinkImage(new Blob([rec(firstImg + coverOff)])); } catch {}
        }
      }
    }
  }

  // Ghép chữ từ các bản ghi
  let huff = null;
  if (compression === 17480) {
    const hOff = dv.getUint32(r0 + 112), hNum = dv.getUint32(r0 + 116);
    const cd = []; for (let k = 1; k < hNum; k++) cd.push(rec(hOff + k));
    huff = huffcdic(rec(hOff), cd);
  } else if (compression !== 1 && compression !== 2) throw new Error('Sách Kindle này dùng kiểu nén lạ, app chưa đọc được. Hãy chuyển sang EPUB (vd. bằng Calibre).');
  const parts = [];
  for (let i = 1; i <= textRecs && i < nRec; i++) {
    statusCb(`Đang đọc sách Kindle… ${i}/${textRecs}`);
    let r = rec(i);
    if (extraFlags) r = r.subarray(0, r.length - trailingSize(r, extraFlags));
    parts.push(huff ? huff(r) : compression === 2 ? palmdocDecompress(r) : r);
  }
  const all = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
  const html = dec.decode(all).replace(/<mbp:pagebreak\s*\/?>/gi, '<hr class="pb">');

  // Chia chương: theo thẻ tiêu đề, hoặc theo dòng "Chương 1…"
  const d = new DOMParser().parseFromString('<body>' + html + '</body>', 'text/html');
  const paras = []; collect(d.body, paras);
  const chapters = []; let cur = { title: '', paras: [] };
  for (const t of paras) {
    if (HEAD.test(t) && t.length < 120) { if (cur.paras.length) chapters.push(cur); cur = { title: t, paras: [] }; }
    else cur.paras.push(t);
  }
  if (cur.paras.length) chapters.push(cur);
  return { title: title.replace(/\s*[-–]\s*(full|hoàn)$/i, ''), author, format: 'MOBI', chapters, cover };
}

/* ---------- Điểm vào chung ---------- */
export async function parseFile(file) {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  const name = file.name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ');
  const buf = await file.arrayBuffer();
  if (ext === 'epub') return parseEpub(buf, name);
  if (ext === 'pdf') return parsePdf(buf, name);
  if (ext === 'docx') return parseDocx(buf, name);
  if (['mobi', 'prc', 'azw', 'azw3'].includes(ext)) return parseMobi(buf, name);
  if (['txt', 'text', 'md', 'markdown'].includes(ext)) return parsePlain(decodeText(buf), name, ext === 'md' || ext === 'markdown');
  throw new Error(`Chưa đọc được tệp .${ext}. Hãy dùng EPUB, PDF, DOCX, MOBI, TXT hoặc MD.`);
}
