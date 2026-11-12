// Trạng thái dùng chung cho cả app. (Vùng chung: chỉ sửa khi thật cần, ghi rõ trong commit.)
//
// `app` là "bảng tra" để các module gọi hàm của nhau mà không phải import vòng tròn.
// Mỗi module tự đăng ký hàm của mình trong init(), ví dụ: app.renderLibrary = renderLibrary.
// Danh sách hàm đang có: xem AGENTS.md, mục "Bảng tra app".

import { LS } from './store.js';

export const app = {};

/** Trình đọc đang mở: sách, các câu đã chuẩn bị, vị trí, trạng thái phát. */
export const R = { meta: null, content: null, prep: [], ch: 0, idx: 0, sents: [], cum: [], playing: false };

/** Cài đặt người dùng (lưu trong localStorage). */
export const settings = Object.assign(
  { rate: 1, fs: 20, lh: 1.75, face: 'serif', rt: 'auto', wake: true },
  LS.get('settings', {})
);
export function saveSettings() { LS.set('settings', settings); app.applyReaderStyle?.(); }

export const fmtRate = r => (Math.round(r * 100) / 100).toString().replace('.', ',') + '×';
