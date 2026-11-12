// Tiện ích giao diện nhỏ: chọn phần tử, thông báo nổi, thanh trạng thái.

export const $ = s => document.querySelector(s);

let toastT;
export function toast(msg, err = false) {
  const t = $('#toast');
  t.textContent = msg; t.className = 'toast' + (err ? ' err' : ''); t.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => { t.hidden = true; }, err ? 6000 : 3200);
}
export function showStatus(msg) { $('#statusTxt').textContent = msg; $('#status').hidden = false; }
export function hideStatus() { $('#status').hidden = true; }
