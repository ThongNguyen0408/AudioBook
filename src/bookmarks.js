// [Vùng: TÍNH NĂNG SÁCH] Dấu trang. Lưu trong meta.bookmarks = [{ ch, idx, text, at }].

import { app, R } from './core.js';
import { $, toast } from './ui.js';
import { esc } from './text.js';
import { store } from './store.js';

const bms = () => (R.meta.bookmarks ||= []);
const bmAt = (ch, idx) => bms().findIndex(b => b.ch === ch && b.idx === idx);

/** Cập nhật nút dấu trang và gạch chân các câu đã đánh dấu (gọi mỗi khi đổi câu). */
function updateBmUI() {
  if (!R.meta) return;
  const on = bmAt(R.ch, R.idx) >= 0;
  const b = $('#bmBtn');
  b.setAttribute('aria-pressed', on);
  b.setAttribute('aria-label', on ? 'Bỏ đánh dấu câu này' : 'Đánh dấu câu này');
  b.innerHTML = `<svg class="ic"><use href="#i-bookmark${on ? '-on' : ''}"/></svg>`;
  for (const el of R.sents) el.classList.remove('bm');
  for (const m of bms()) if (m.ch === R.ch) R.sents[m.idx]?.classList.add('bm');
}

function toggleBookmark() {
  const i = bmAt(R.ch, R.idx);
  if (i >= 0) { app.dropVoiceNote?.(bms()[i]); bms().splice(i, 1); toast('Đã bỏ dấu trang'); }
  else {
    bms().push({ ch: R.ch, idx: R.idx, text: R.prep[R.ch].flat[R.idx] || '', at: Date.now() });
    bms().sort((a, b) => a.ch - b.ch || a.idx - b.idx);
    toast('Đã thêm dấu trang');
  }
  store.put('meta', R.meta); updateBmUI();
}

function renderBookmarks() {
  const list = bms();
  $('#bmCount').textContent = list.length ? `(${list.length})` : '';
  $('#bmList').innerHTML = list.length ? list.map((b, i) => `<li class="bm-item">
      <button class="go" type="button" data-bm="${i}"><small>${esc(R.prep[b.ch]?.title || 'Phần ' + (b.ch + 1))} · ${new Date(b.at).toLocaleDateString('vi-VN')}</small><q>${esc(b.text)}</q></button>
      <button class="iconbtn" type="button" data-bmdel="${i}" aria-label="Xoá dấu trang"><svg class="ic"><use href="#i-close"/></svg></button>${app.voiceNoteBtns?.(b, i) || ''}</li>`).join('')
    : '<li class="bm-empty">Chưa có dấu trang nào. Khi nghe tới câu muốn nhớ, bấm biểu tượng dấu trang ở góc trên. Mỗi dấu trang có thể kèm ghi chú bằng giọng nói.</li>';
}

/** Tab trong ngăn Mục lục: false = Mục lục, true = Dấu trang, 'find' = Tìm trong sách (books-search.js). */
function showTab(t) {
  const find = t === 'find', bm = t === true || find;
  $('#tabToc').setAttribute('aria-selected', !bm); $('#tabBm').setAttribute('aria-selected', t === true);
  $('#tocList').hidden = bm; $('#bmList').hidden = t !== true;
  if ($('#findPane')) { $('#findPane').hidden = !find; $('#tabFind').setAttribute('aria-selected', find); }
  const tools = $('#tocTools'); if (tools) tools.hidden = bm || R.prep.length <= 8;
}

export function init() {
  app.updateBmUI = updateBmUI;
  app.renderBookmarks = renderBookmarks;
  app.showTab = showTab;

  $('#bmBtn').addEventListener('click', toggleBookmark);
  $('#tabToc').addEventListener('click', () => showTab(false));
  $('#tabBm').addEventListener('click', () => showTab(true));
  $('#bmList').addEventListener('click', e => {
    const go = e.target.closest('[data-bm]'), del = e.target.closest('[data-bmdel]');
    if (go) {
      const b = bms()[+go.dataset.bm]; app.closePanels();
      app.goTo(b.ch, b.idx);
    } else if (del) { app.dropVoiceNote?.(bms()[+del.dataset.bmdel]); bms().splice(+del.dataset.bmdel, 1); store.put('meta', R.meta); renderBookmarks(); updateBmUI(); }
  });
}
