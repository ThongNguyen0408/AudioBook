/**
 * Ảnh bìa vuông cho thông báo phát, màn hình khoá và thẻ phát nhạc của Samsung (Now Bar).
 * Android chỉ hiện ảnh nền khi MediaSession có ảnh bitmap, nên ở đây vẽ ảnh 512×512 bằng canvas:
 * - sách có ảnh bìa thật: nền là bìa làm mờ, bìa đặt giữa;
 * - sách không có ảnh: dùng bìa tự vẽ giống ở Tủ sách (núi đồi + nhãn tên sách).
 * Trả về JPEG base64 (không có tiền tố data:).
 */
import { artSVG } from './library-view.js';

const S = 512;

function loadImg(src, cors) {
  return new Promise((ok, fail) => {
    const im = new Image();
    if (cors) im.crossOrigin = 'anonymous';
    im.onload = () => ok(im); im.onerror = fail;
    im.src = src;
  });
}

function hashStr(s) { let h = 2166136261; for (const c of String(s || '')) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

/** Ngắt chữ thành tối đa `max` dòng vừa bề rộng `w`; dòng cuối thêm "…" nếu còn thừa. */
function wrap(ctx, text, w, max) {
  const words = String(text || '').split(/\s+/).filter(Boolean), lines = [];
  let cur = '';
  for (const wd of words) {
    const t = cur ? cur + ' ' + wd : wd;
    if (ctx.measureText(t).width <= w || !cur) cur = t;
    else { lines.push(cur); cur = wd; }
  }
  if (cur) lines.push(cur);
  if (lines.length > max) {
    let last = lines[max - 1];
    while (last && ctx.measureText(last + '…').width > w) last = last.slice(0, -1);
    lines.length = max; lines[max - 1] = last.trimEnd() + '…';
  }
  return lines.map(l => { while (l.length > 1 && ctx.measureText(l).width > w) l = l.slice(0, -2) + '…'; return l; });
}

function bookFont() {
  try { return getComputedStyle(document.documentElement).getPropertyValue('--f-book').trim() || 'serif'; } catch { return 'serif'; }
}

async function drawPhoto(ctx, img) {
  // Nền: chính ảnh bìa phóng to, làm mờ và tối đi
  const k = Math.max(S / img.width, S / img.height) * 1.15;
  ctx.save();
  ctx.filter = 'blur(22px) brightness(.62) saturate(1.2)';
  ctx.drawImage(img, (S - img.width * k) / 2, (S - img.height * k) / 2, img.width * k, img.height * k);
  ctx.restore();
  // Bìa đặt giữa, đổ bóng
  const h = S * 0.86, w = Math.min(S * 0.86, h * img.width / img.height);
  const hh = w * img.height / img.width;
  const x = (S - w) / 2, y = (S - hh) / 2;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = 28; ctx.shadowOffsetY = 10;
  ctx.drawImage(img, x, y, w, hh);
  ctx.restore();
}

async function drawPainted(ctx, meta) {
  const title = String(meta.title || 'AudioBook');
  const svg = artSVG(title, meta.hue ?? hashStr(title) % 360)
    .replace('<svg ', `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" `);
  const img = await loadImg('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
  ctx.drawImage(img, 0, 0, S, S);
  // Nhãn giấy ở giữa: con dấu đỏ, tên sách, tác giả
  const font = bookFont(), pad = 34, bw = S * 0.74, bx = (S - bw) / 2;
  ctx.font = `600 40px ${font}`;
  let size = 40, lines = wrap(ctx, title.toUpperCase(), bw - pad * 2, 3);
  if (lines.some(l => l.endsWith('…')) || lines.length > 2) { size = 32; ctx.font = `600 ${size}px ${font}`; lines = wrap(ctx, title.toUpperCase(), bw - pad * 2, 4); }
  const lh = size * 1.25, au = String(meta.author || '').trim();
  const bh = pad + 30 + 18 + lines.length * lh + (au ? 46 : 0) + pad;
  const by = (S - bh) / 2;
  ctx.save();
  ctx.shadowColor = 'rgba(40,25,10,.35)'; ctx.shadowBlur = 24; ctx.shadowOffsetY = 8;
  ctx.fillStyle = '#F7F1E3'; ctx.fillRect(bx, by, bw, bh);
  ctx.restore();
  ctx.strokeStyle = 'rgba(60,40,20,.25)'; ctx.lineWidth = 2; ctx.strokeRect(bx + 8, by + 8, bw - 16, bh - 16);
  const initials = (title.trim().split(/\s+/).slice(0, 2).map(w => w[0] || '').join('') || 'AB').toUpperCase();
  ctx.font = `700 18px ${font}`;
  const sw = Math.max(34, ctx.measureText(initials).width + 14);
  ctx.fillStyle = '#C8372A'; ctx.fillRect(bx + pad, by + pad, sw, 30);
  ctx.fillStyle = '#FBEDE0'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(initials, bx + pad + sw / 2, by + pad + 16);
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#22190F'; ctx.font = `600 ${size}px ${font}`;
  let ty = by + pad + 30 + 18 + size;
  for (const l of lines) { ctx.fillText(l, bx + pad, ty); ty += lh; }
  if (au) {
    ctx.fillStyle = '#9A3B2B'; ctx.font = `500 22px ${font}`;
    const [a] = wrap(ctx, au.toUpperCase(), bw - pad * 2, 1);
    ctx.fillText(a, bx + pad, ty + 14);
  }
}

/** Vẽ ảnh bìa cho cuốn sách; luôn trả về ảnh (lỗi ảnh thật thì dùng bìa tự vẽ). */
export async function makeArtwork(meta) {
  try { await document.fonts?.ready; } catch {}
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d');
  let done = false;
  for (const src of [meta.cover, meta.coverUrl].filter(Boolean)) {
    try {
      const img = await loadImg(src, !src.startsWith('data:'));
      await drawPhoto(ctx, img);
      cv.toDataURL('image/jpeg'); // thử: ảnh khác nguồn làm canvas "bẩn" thì báo lỗi ở đây
      done = true; break;
    } catch { ctx.clearRect(0, 0, S, S); }
  }
  if (!done) await drawPainted(ctx, meta);
  return cv.toDataURL('image/jpeg', 0.86).split(',')[1];
}
