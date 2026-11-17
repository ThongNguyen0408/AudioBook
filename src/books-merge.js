// [Vùng: TÍNH NĂNG SÁCH] Gộp lại các chương bị cắt nhỏ ở bản cũ.
// Bản trước tự cắt chương dài hơn 120 đoạn thành "Chương 7 (1)", "Chương 7 (2)"…
// Ở đây gộp các phần đó về một chương, và chuyển theo vị trí đang đọc, dấu trang, ghi chú.
// Chạy một lần cho mỗi cuốn (đánh dấu meta.merged = 1).

import { app, R } from './core.js';
import { store, LS } from './store.js';
import { prepareChapter, splitSentences } from './text.js';

export const PART = /^(.*\S) \((\d+)\)$/;

/** Gộp chương của một cuốn. Trả về { chapters, map } hoặc null nếu không có gì để gộp. */
export function mergeParts(chapters) {
  const out = [], map = []; // map[chương cũ] = { ch: chương mới, off, oT, mTitle, strip }
  let changed = false;
  for (let i = 0; i < chapters.length;) {
    const m = PART.exec(chapters[i].title || '');
    let j = i + 1;
    if (m && m[2] === '1') {
      while (j < chapters.length) {
        const n = PART.exec(chapters[j].title || '');
        if (!n || n[1] !== m[1] || +n[2] !== j - i + 1) break;
        j++;
      }
    }
    // Không gộp các khối "Phần (1)", "Phần (2)"… của tệp không có tiêu đề chương, và không gộp thành chương quá dài
    if (j - i >= 2 && (m[1] === 'Phần' || chapters.slice(i, j).reduce((a, c) => a + c.paras.length, 0) > 1500)) j = i + 1;
    if (j - i < 2) { map[i] = { ch: out.length }; out.push(chapters[i]); i++; continue; }
    // Gộp chương i..j-1. Vị trí câu: câu nội dung thứ g của cả chương gộp nằm ở flat[mTitle + g - strip]
    const ch = out.length;
    const merged = { title: m[1], paras: [] };
    for (let k = i; k < j; k++) merged.paras.push(...chapters[k].paras);
    const mp = prepareChapter(merged);
    const mTitle = mp.speakTitle ? 1 : 0;
    // Đoạn đầu trùng tên chương thì prepareChapter bỏ đi (không đọc hai lần): các câu của nó không còn
    const strip = mp.paras.length < merged.paras.length ? splitSentences(merged.paras[0]).length : 0;
    let off = 0;
    for (let k = i; k < j; k++) {
      const p = prepareChapter(chapters[k]);
      const oT = p.speakTitle ? 1 : 0;
      map[k] = { ch, off, oT, mTitle, strip };
      off += p.flat.length - oT;
    }
    out.push(merged); changed = true; i = j;
  }
  return changed ? { chapters: out, map } : null;
}

export function remap(map, ch, idx) {
  const r = map[ch]; if (!r) return { ch, idx };
  if (r.oT === undefined) return { ch: r.ch, idx };
  const g = r.off + Math.max(0, idx - r.oT); // đang ở dòng tiêu đề của phần cũ: về câu đầu của phần đó
  return { ch: r.ch, idx: g < r.strip ? 0 : r.mTitle + g - r.strip };
}

async function migrateBook(meta) {
  const content = await store.get('content', meta.id);
  const res = content && mergeParts(content.chapters);
  meta.merged = 1;
  if (!res) { await store.put('meta', meta); return false; }
  const { chapters, map } = res;
  const p = remap(map, meta.pos?.ch || 0, meta.pos?.s || 0);
  const newLen = chapters.map(c => c.paras.reduce((a, x) => a + x.length, 0));
  // Phần trăm trong chương mới: tính theo số ký tự của các phần cũ đứng trước
  const oldCh = meta.pos?.ch || 0;
  let before = 0;
  for (let k = 0; k < oldCh; k++) if (map[k]?.ch === p.ch) before += meta.chLen?.[k] || 0;
  const frac = newLen[p.ch] ? Math.min(1, (before + (meta.pos?.frac || 0) * (meta.chLen?.[oldCh] || 0)) / newLen[p.ch]) : 0;
  meta.pos = { ...meta.pos, ch: p.ch, s: p.idx, frac };
  for (const list of [meta.bookmarks, meta.notes]) if (list) {
    for (const b of list) { const q = remap(map, b.ch, b.idx); b.ch = q.ch; b.idx = q.idx; }
    list.sort((a, b) => a.ch - b.ch || a.idx - b.idx);
  }
  if (meta.chTitle) meta.chTitle = meta.chTitle.replace(PART, '$1');
  meta.chLen = newLen;
  await store.put('content', { ...content, chapters });
  await store.put('meta', meta);
  return true;
}

/** Chạy nền sau khi kho sách sẵn sàng. Bỏ qua cuốn đang mở hoặc đang phát (lần sau làm). */
async function run() {
  for (let t = 0; t < 50 && !store.db; t++) await new Promise(r => setTimeout(r, 200));
  if (!store.db) return;
  let busy = '';
  try { const st = await app.player?.getState?.(); if (st?.playing) busy = st.bookId || ''; } catch {}
  let n = 0;
  for (const meta of await store.all()) {
    if (meta.merged || meta.id === R.meta?.id || meta.id === busy) continue;
    try { if (await migrateBook(meta)) n++; } catch (e) { console.warn('Gộp chương lỗi', meta.title, e); }
  }
  if (n && !R.meta) app.renderLibrary?.();
}

export function init() {
  if (LS.get('noMerge', false)) return;
  setTimeout(run, 1500);
}
