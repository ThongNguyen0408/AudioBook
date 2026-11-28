// [Vùng: TÍNH NĂNG SÁCH] Bộ nhiều tập: nghe/đọc hết một tập thì gợi ý tập kế tiếp.
// Sách tải từ kho có meta.series và meta.vol (xem books-catalog-fix.js).
// Tập kế đã có trong tủ: mở luôn. Chưa có: tải từ kho rồi mở.
//
//   app.nextVolume(meta)          → Promise<{ vol, title, bookId?, catId? } | null>
//   app.onSeriesEnded(meta)       → Promise<boolean>  (playback gọi khi nghe hết sách; true = đã hiện gợi ý)
//   app.fillNextVolume(el, meta)  → Promise<boolean>  thay khung giữ chỗ cuối sách bằng nút "Tập tiếp"

import { app } from './core.js';
import { store } from './store.js';
import { sheet, toast } from './ui.js';
import { esc } from './text.js';

async function nextVolume(meta) {
  if (!meta?.series || !meta.vol) return null;
  const want = meta.vol + 1;
  const mine = (await store.all()).find(b => b.series === meta.series && b.vol === want);
  if (mine) return { vol: want, title: mine.title, bookId: mine.id };
  try {
    const c = (await app.catalog?.list?.() || []).find(c => c.series === meta.series && c.vol === want);
    if (c) return { vol: want, title: c.title, bookId: c.inLibrary ? c.bookId : null, catId: c.id };
  } catch {}
  return null;
}

let busy = false;
async function openNext(n, autoplay) {
  if (n.bookId) { app.openBook(n.bookId, autoplay); return; }
  if (busy || !n.catId) return;
  busy = true; toast(`Đang tải Tập ${n.vol}…`);
  try {
    const id = await app.catalog.download(n.catId);
    app.renderLibrary?.();
    app.openBook(id, autoplay);
  } catch (e) { toast(e.message || 'Không tải được tập tiếp theo.', true); }
  finally { busy = false; }
}

async function onSeriesEnded(meta) {
  const n = await nextVolume(meta);
  if (!n) return false;
  sheet({
    head: `<span><b>Đã nghe hết Tập ${meta.vol}</b><br><small>${esc(meta.series)}</small></span>`,
    body: `<p class="sync-q">Tập ${n.vol}: <b>${esc(n.title)}</b>${n.bookId ? '' : ' (chưa có trong tủ, sẽ tải từ kho sách)'}</p>`,
    actions: [{ label: n.bookId ? `Nghe Tập ${n.vol}` : `Tải và nghe Tập ${n.vol}`, icon: 'i-headphones', run: () => openNext(n, true) }]
  });
  return true;
}

async function fillNextVolume(el, meta) {
  if (!el) return false;
  const n = await nextVolume(meta);
  if (!n || !el.isConnected) return false;
  // Thay hẳn khung giữ chỗ bằng nút: nút là con trực tiếp của #text để chế độ lật trang đếm đúng số trang
  const t = document.createElement('template');
  t.innerHTML = `<button class="next-ch next-vol" type="button" data-nextvol><span><small>${n.bookId ? 'Đọc tiếp' : 'Tải về'} Tập ${n.vol}</small>${esc(n.title)}</span><svg class="ic"><use href="#i-next"/></svg></button>`;
  const btn = t.content.firstElementChild;
  btn.addEventListener('click', () => openNext(n, false));
  el.replaceWith(btn);
  return true;
}

export function init() {
  app.nextVolume = nextVolume;
  app.onSeriesEnded = onSeriesEnded;
  app.fillNextVolume = fillNextVolume;
}
