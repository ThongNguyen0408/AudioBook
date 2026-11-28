// Tiện ích giao diện nhỏ: chọn phần tử, thông báo nổi, thanh trạng thái, bảng hành động, định dạng.

export const $ = s => document.querySelector(s);

let toastT;
export function toast(msg, err = false) {
  const t = $('#toast');
  t.textContent = msg; t.className = 'toast' + (err ? ' err' : ''); t.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => { t.hidden = true; }, err ? 6000 : 3200);
}
export function hideToast() { clearTimeout(toastT); const t = $('#toast'); if (t) t.hidden = true; }
export function showStatus(msg) { $('#statusTxt').textContent = msg; $('#status').hidden = false; }
export function hideStatus() { $('#status').hidden = true; }

/* ---------- Bảng hành động trượt từ dưới lên ----------
 * sheet({ head: html, body: html, actions: [{ label, icon, attrs, danger, keep, run }] })
 * - attrs: thuộc tính thêm vào nút (vd. 'data-open="id"') để các trình xử lý chung bắt được.
 * - keep: không tự đóng bảng sau khi bấm (vd. nút xoá cần bấm 2 lần).
 * - run: hàm gọi khi bấm. */
let sheetActs = [];
export function sheet({ head = '', body = '', actions = [] }) {
  const el = $('#sheet');
  sheetActs = actions;
  el.innerHTML = `<div class="sheet-grip"></div>${head ? `<div class="sheet-head">${head}</div>` : ''}${body}
    ${actions.length ? `<div class="sheet-acts">${actions.map((a, i) =>
      `<button type="button" class="sheet-act${a.danger ? ' danger' : ''}" data-act="${i}" ${a.attrs || ''}>${
        a.icon ? `<svg class="ic st"><use href="#${a.icon}"/></svg>` : ''}<span>${a.label}</span></button>`).join('')}</div>` : ''}
    <button type="button" class="sheet-cancel" data-close>Đóng</button>`;
  for (const p of document.querySelectorAll('.drawer, .modal')) p.hidden = true;
  $('#scrim').hidden = false; el.hidden = false;
}
export function closeSheet() { $('#sheet').hidden = true; if (!document.querySelector('.drawer:not([hidden]), .modal:not([hidden])')) $('#scrim').hidden = true; }
export function initSheet() {
  // Chạy trước các trình xử lý gắn trên document (data-open, data-del…) vì sự kiện nổi từ trong ra ngoài
  $('#sheet').addEventListener('click', e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const a = sheetActs[+b.dataset.act]; if (!a) return;
    // Nút xoá: lần bấm đầu chỉ "lên cò" (books.js), lần thứ hai mới xoá → lúc đó mới đóng bảng
    const keep = a.keep && !(b.hasAttribute('data-del') && b.classList.contains('armed'));
    if (!keep) closeSheet();
    a.run?.();
  });
}

/* ---------- Định dạng ---------- */
/** "2,4 MB" */
export function fmtSize(n) {
  if (!n && n !== 0) return '';
  if (n < 1048576) return Math.max(1, Math.round(n / 1024)) + ' KB';
  return (n / 1048576).toFixed(n < 10485760 ? 1 : 0).replace('.', ',') + ' MB';
}
/** "vừa xong", "5 phút trước", "hôm qua"… */
export function ago(ts) {
  if (!ts) return '';
  const s = (Date.now() - ts) / 1000;
  if (s < 90) return 'vừa xong';
  if (s < 3600) return Math.round(s / 60) + ' phút trước';
  if (s < 86400) return Math.round(s / 3600) + ' giờ trước';
  if (s < 172800) return 'hôm qua';
  if (s < 604800) return Math.floor(s / 86400) + ' ngày trước';
  return new Date(ts).toLocaleDateString('vi-VN');
}
