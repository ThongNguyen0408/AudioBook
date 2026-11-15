// [Vùng: TÍNH NĂNG SÁCH] Kệ sách: người dùng tự tạo kệ (ví dụ "Muốn đọc", "Trinh thám hay") và xếp sách vào.
// Lưu trong localStorage: [{ id, name, ids: [mã sách…], at }].
//
// Hợp đồng cho vùng GIAO DIỆN (app.shelves):
//   list()                     → [{ id, name, ids }]   (theo thứ tự tạo)
//   create(name)               → kệ mới (hoặc kệ cùng tên đã có)
//   rename(id, name), remove(id)
//   setBook(shelfId, bookId, on)   thêm/bỏ một cuốn
//   addBooks(shelfId, bookIds)     thêm nhiều cuốn
//   of(bookId)                 → các kệ có cuốn này
//   prune(existingIds)         bỏ mã sách đã bị xoá khỏi tủ

import { LS } from './store.js';

let shelves = LS.get('shelves', []);
const save = () => LS.set('shelves', shelves);
const clean = s => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 40);

export const list = () => shelves.map(s => ({ ...s, ids: [...s.ids] }));
export const get = id => shelves.find(s => s.id === id) || null;

export function create(name) {
  name = clean(name);
  if (!name) return null;
  const same = shelves.find(s => s.name.toLocaleLowerCase('vi') === name.toLocaleLowerCase('vi'));
  if (same) return same;
  const s = { id: 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name, ids: [], at: Date.now() };
  shelves.push(s); save();
  return s;
}
export function rename(id, name) {
  const s = get(id); name = clean(name);
  if (s && name) { s.name = name; save(); }
}
export function remove(id) { shelves = shelves.filter(s => s.id !== id); save(); }

export function setBook(shelfId, bookId, on) {
  const s = get(shelfId); if (!s) return;
  const has = s.ids.includes(bookId);
  if (on && !has) s.ids.unshift(bookId);
  if (!on && has) s.ids = s.ids.filter(x => x !== bookId);
  save();
}
export function addBooks(shelfId, bookIds) {
  const s = get(shelfId); if (!s) return;
  for (const id of bookIds) if (!s.ids.includes(id)) s.ids.unshift(id);
  save();
}
export const of = bookId => shelves.filter(s => s.ids.includes(bookId));

export function prune(existingIds) {
  const keep = new Set(existingIds); let changed = false;
  for (const s of shelves) {
    const n = s.ids.filter(id => keep.has(id));
    if (n.length !== s.ids.length) { s.ids = n; changed = true; }
  }
  if (changed) save();
}
