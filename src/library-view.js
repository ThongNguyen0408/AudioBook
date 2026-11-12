// [Vùng: GIAO DIỆN] Vẽ tủ sách: lưới bìa sách, thẻ "Đang nghe", ô trống.
// Dữ liệu (lọc, tiến độ…) lấy từ books.js qua app.shelfView / app.bookPct / app.lib.

import { app } from './core.js';
import { $ } from './ui.js';
import { esc } from './text.js';
import { store } from './store.js';

export function coverHTML(m) {
  return `<button class="cover" type="button" data-open="${m.id}" style="--h:${m.hue}" aria-label="Mở ${esc(m.title)}">` +
    (m.cover
      ? `<img src="${m.cover}" alt="">`
      : `<span class="ct">${esc(m.title)}</span>${m.author ? `<span class="ca">${esc(m.author)}</span>` : ''}<span class="cf">${esc(m.format)}</span>`) +
    (app.isDone(m) ? '<span class="done-badge" title="Đã nghe xong"><svg class="ic"><use href="#i-check"/></svg></span>' : '') +
    '</button>';
}

async function renderLibrary() {
  const { lib, bookPct, isDone } = app;
  const all = await store.all();
  const books = app.shelfView(all);
  $('#shelfCount').textContent = all.length ? all.length + ' cuốn' : '';
  $('#searchIn').value = lib.q; $('#sortSel').value = lib.sort;
  for (const b of $('#filters').children) b.setAttribute('aria-pressed', b.dataset.f === lib.f);

  const g = $('#grid');
  if (all.length && !books.length) {
    g.style.display = 'block';
    g.innerHTML = `<p class="no-match">Không có sách nào khớp${lib.q ? ` với “${esc(lib.q)}”` : ''}.</p>`;
  } else if (!books.length) {
    g.style.display = 'block';
    g.innerHTML = '<div class="empty"><strong>Tủ sách trống</strong>Bấm “Thêm sách” để chọn tệp EPUB, PDF, DOCX hoặc TXT.</div>';
  } else {
    g.style.display = '';
    g.innerHTML = books.map((m, i) => {
      const pct = bookPct(m);
      return `<article class="book" style="animation-delay:${Math.min(i, 12) * 25}ms">${coverHTML(m)}
        <div><h3 class="b-title">${esc(m.title)}</h3><p class="b-sub">${esc(m.author || m.format)} · ${m.chLen.length} phần</p></div>
        <div class="bar"><i style="width:${pct}%"></i></div>
        <div class="b-row"><span>${m.lastOpened ? pct + '%' : 'Chưa nghe'}</span><button class="del" type="button" data-del="${m.id}">Xoá</button></div>
      </article>`;
    }).join('');
  }

  const last = [...all].sort((a, b) => (b.lastOpened || 0) - (a.lastOpened || 0)).find(b => b.lastOpened && !isDone(b));
  $('#continueSlot').innerHTML = last ? `<section class="continue">${coverHTML(last)}<div class="cont-body">
      <p class="eyebrow">Đang nghe</p><h2>${esc(last.title)}</h2>
      <p class="sub">${esc(last.chTitle || ('Phần ' + (last.pos.ch + 1)))} · đã nghe ${bookPct(last)}%</p>
      <div class="row"><button class="btn primary" type="button" data-open="${last.id}" data-autoplay="1"><svg class="ic"><use href="#i-play"/></svg>Nghe tiếp</button>
      <div class="bar"><i style="width:${bookPct(last)}%"></i></div></div></div></section>` : '';
  app.renderVoiceNote?.();
}

export function init() {
  app.renderLibrary = renderLibrary;
  app.coverHTML = coverHTML;
}
