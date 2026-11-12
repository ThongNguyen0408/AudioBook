// [Vùng: TÍNH NĂNG SÁCH] Sổ tay: tô màu / ghi chú theo câu, và ngăn kéo liệt kê ghi chú + dấu trang của mọi cuốn.
// Lưu trong meta.notes = [{ ch, idx, text, note, color, at }] (text = câu được trích).
//
//   app.addNote(ch, idx, note = '', color = 'yellow')  thêm/sửa ghi chú cho câu của cuốn đang mở
//   app.removeNote(ch, idx)
//   app.getNote(ch, idx) → ghi chú hoặc null
//   app.editNote(ch, idx)  mở hộp thoại sửa ghi chú (để vùng GIAO DIỆN gọi khi nhấn giữ một câu)
//   app.openNotebook()     mở ngăn kéo "Sổ tay"
//   NOTE_COLORS: yellow, green, blue, pink

import { app, R } from './core.js';
import { $, toast } from './ui.js';
import { esc } from './text.js';
import { store } from './store.js';

export const NOTE_COLORS = ['yellow', 'green', 'blue', 'pink'];
const COLOR_NAMES = { yellow: 'Vàng', green: 'Xanh lá', blue: 'Xanh dương', pink: 'Hồng' };

const notes = () => (R.meta.notes ||= []);
const at = (ch, idx) => R.meta ? notes().findIndex(n => n.ch === ch && n.idx === idx) : -1;

function getNote(ch, idx) { const i = at(ch, idx); return i >= 0 ? notes()[i] : null; }

function addNote(ch, idx, note = '', color = 'yellow') {
  if (!R.meta) return null;
  if (!NOTE_COLORS.includes(color)) color = 'yellow';
  const i = at(ch, idx);
  const n = { ch, idx, text: R.prep[ch]?.flat?.[idx] || '', note: String(note || ''), color, at: Date.now() };
  if (i >= 0) notes()[i] = { ...notes()[i], ...n, created: notes()[i].created || notes()[i].at };
  else { n.created = n.at; notes().push(n); notes().sort((a, b) => a.ch - b.ch || a.idx - b.idx); }
  store.put('meta', R.meta); paint(R.ch);
  return n;
}

function removeNote(ch, idx) {
  const i = at(ch, idx); if (i < 0) return;
  notes().splice(i, 1); store.put('meta', R.meta); paint(R.ch);
}

/** Tô màu các câu có ghi chú trong chương đang hiện (gọi qua móc app.onChapterRendered). */
export function paint(ch) {
  if (!R.meta || ch !== R.ch) return;
  for (const el of R.sents) {
    el.classList.remove('note', ...NOTE_COLORS.map(c => 'note-' + c));
    el.removeAttribute('data-note');
  }
  for (const n of R.meta.notes || []) if (n.ch === ch) {
    const el = R.sents[n.idx]; if (!el) continue;
    el.classList.add('note', 'note-' + n.color);
    if (n.note) el.dataset.note = n.note;
  }
}

/* ---------- Hộp thoại sửa ghi chú ---------- */
let editing = null;
function editNote(ch = R.ch, idx = R.idx) {
  if (!R.meta) return;
  const n = getNote(ch, idx);
  editing = { ch, idx, color: n?.color || 'yellow' };
  $('#noteQuote').textContent = R.prep[ch]?.flat?.[idx] || '';
  $('#noteText').value = n?.note || '';
  $('#noteDel').hidden = !n;
  syncColors();
  app.openPanel ? app.openPanel('#noteModal') : ($('#noteModal').hidden = false);
  setTimeout(() => $('#noteText').focus(), 50);
}
function syncColors() {
  for (const b of $('#noteColors').children) b.setAttribute('aria-pressed', b.dataset.color === editing?.color);
}

/* ---------- Ngăn kéo Sổ tay ---------- */
let nbFilter = 'all';
async function renderNotebook() {
  const all = await store.all();
  const rows = [];
  for (const m of all) {
    if (nbFilter !== 'bm') for (const n of m.notes || []) rows.push({ kind: 'note', m, ...n });
    if (nbFilter !== 'note') for (const b of m.bookmarks || []) rows.push({ kind: 'bm', m, ...b });
  }
  rows.sort((a, b) => (b.at || 0) - (a.at || 0));
  for (const b of $('#nbTabs').children) b.setAttribute('aria-pressed', b.dataset.nb === nbFilter);
  $('#nbList').innerHTML = rows.length ? rows.map(r => `<li class="nb-item ${r.kind === 'note' ? 'note-' + r.color : 'is-bm'}">
      <button type="button" class="go" data-nbgo="${r.m.id}" data-nbch="${r.ch}" data-nbidx="${r.idx}">
        <small>${esc(r.m.title)} · ${r.kind === 'bm' ? 'Dấu trang' : 'Ghi chú'} · ${new Date(r.at).toLocaleDateString('vi-VN')}</small>
        <q>${esc(r.text)}</q>${r.note ? `<span class="nb-note">${esc(r.note)}</span>` : ''}
      </button></li>`).join('')
    : `<li class="nb-empty">${nbFilter === 'bm' ? 'Chưa có dấu trang nào.' : 'Chưa có ghi chú nào. Khi đang đọc, nhấn giữ một câu để tô màu hoặc ghi chú.'}</li>`;
}

function openNotebook() {
  app.openPanel ? app.openPanel('#nbDrawer') : ($('#nbDrawer').hidden = false);
  renderNotebook();
}

export function init() {
  Object.assign(app, { addNote, removeNote, getNote, editNote, openNotebook, renderNotebook, paintNotes: paint });

  $('#nbOpenBtn')?.addEventListener('click', openNotebook);
  $('#nbTabs')?.addEventListener('click', e => {
    const b = e.target.closest('[data-nb]'); if (!b) return;
    nbFilter = b.dataset.nb; renderNotebook();
  });
  $('#nbList')?.addEventListener('click', async e => {
    const b = e.target.closest('[data-nbgo]'); if (!b) return;
    e.stopPropagation();
    const id = b.dataset.nbgo, ch = +b.dataset.nbch, idx = +b.dataset.nbidx;
    app.closePanels?.();
    if (R.meta?.id !== id) await app.openBook(id);
    if (R.meta?.id === id) app.goTo(ch, idx);
  });
  $('#noteColors')?.addEventListener('click', e => {
    const b = e.target.closest('[data-color]'); if (!b || !editing) return;
    editing.color = b.dataset.color; syncColors();
  });
  $('#noteForm')?.addEventListener('submit', e => {
    e.preventDefault(); if (!editing) return;
    addNote(editing.ch, editing.idx, $('#noteText').value.trim(), editing.color);
    app.closePanels?.(); toast('Đã lưu vào sổ tay');
  });
  $('#noteDel')?.addEventListener('click', () => {
    if (!editing) return;
    removeNote(editing.ch, editing.idx); app.closePanels?.(); toast('Đã xoá ghi chú');
  });
}

export { COLOR_NAMES };
