// Các hàm xử lý chữ dùng chung: chuẩn hoá, tách câu, chuẩn bị một chương để hiển thị/đọc.

export const norm = s => (s || '')
  .normalize('NFC')
  .replace(/[­​‌‍﻿]/g, '')
  .replace(/\s+/g, ' ')
  .trim();

export const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const hash = s => { let h = 0; for (const c of s) h = (h * 31 + c.codePointAt(0)) | 0; return Math.abs(h); };

/**
 * Tách một đoạn văn thành các câu ngắn để đọc.
 * Câu quá dài được cắt tiếp ở dấu phẩy, rồi ở khoảng trắng,
 * vì bộ đọc sẽ bắt đầu chậm hơn với câu dài.
 */
export function splitSentences(p) {
  const parts = p.match(/[^.!?…]+(?:[.!?…]+["”’»)\]]*\s*|$)/g) || [p];
  const merged = [];
  for (const x of parts) {
    const t = x.trim();
    if (!t) continue;
    if (merged.length && t.length < 4) merged[merged.length - 1] += ' ' + t;
    else merged.push(t);
  }
  const out = [];
  const pushByWords = s => {
    if (s.length <= 260) { out.push(s); return; }
    let cur = '';
    for (const w of s.split(' ')) {
      if (cur && (cur + ' ' + w).length > 200) { out.push(cur); cur = w; }
      else cur = cur ? cur + ' ' + w : w;
    }
    if (cur) out.push(cur);
  };
  for (const s of merged) {
    if (s.length <= 200) { out.push(s); continue; }
    let cur = '';
    for (const b of s.split(/(?<=[,;:])\s+/)) {
      if (cur && (cur + ' ' + b).length > 170) { pushByWords(cur); cur = b; }
      else cur = cur ? cur + ' ' + b : b;
    }
    if (cur) pushByWords(cur);
  }
  return out;
}

/** Tiêu đề tự đặt như "Phần 3" hay "Trang 1–10" thì không đọc thành tiếng. */
export const isGeneric = t => /^(Phần|Trang) [\d–-]+( \(\d+\))?$/.test(t);

/**
 * Chuẩn bị một chương:
 *  - paras: mảng đoạn, mỗi đoạn là mảng câu (để hiển thị)
 *  - flat:  toàn bộ câu theo thứ tự đọc (gửi sang bộ đọc)
 * Chỉ số câu trong `flat` khớp với data-i của thẻ <span> khi hiển thị.
 */
/**
 * Một số EPUB để lẫn mã XML trong tên chương (vd "…</text> </docTitle> <navMap> … <text>Mục lục"):
 * lấy phần chữ sau thẻ cuối cùng, không có thì bỏ hết thẻ.
 */
export function cleanTitle(t) {
  t = t || '';
  if (!/<\/?[a-z][^<>]*>/i.test(t)) return t;
  const tail = norm(t.slice(t.lastIndexOf('>') + 1));
  return tail || norm(t.replace(/<[^<>]*>/g, ' '));
}

export function prepareChapter(c) {
  c = { ...c, title: cleanTitle(c.title) };
  let paras = c.paras;
  if (paras[0] && norm(paras[0]).toLowerCase() === c.title.toLowerCase()) paras = paras.slice(1);
  const speakTitle = !isGeneric(c.title);
  const flat = speakTitle ? [c.title] : [];
  const ps = paras.map(p => { const ss = splitSentences(p); flat.push(...ss); return ss; });
  return { title: c.title, speakTitle, paras: ps, flat };
}
