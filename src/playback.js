// [Vùng: GIỌNG ĐỌC] Tạo bộ phát phù hợp (Android hay trình duyệt) và chuyển sự kiện của nó sang giao diện.

import { app, R, settings } from './core.js';
import { toast } from './ui.js';
import { WebPlayer } from './player-web.js';
import { NativePlayer, isNative } from './player-native.js';

let lastCh = -1, lastBook = '';

export function init() {
  const handlers = {
    onProgress(ch, idx, bookId) {
      if (!R.meta || (bookId && bookId !== R.meta.id)) return;
      R.listen = { ch, idx }; // chỗ giọng đang đọc (reader.js dùng khi người dùng đọc bằng mắt ở chỗ khác)
      // voice-export.js: tự xuất sẵn các chương sắp nghe (chỉ cần báo khi sang chương mới)
      if (R.playing && (ch !== lastCh || R.meta.id !== lastBook)) { lastCh = ch; lastBook = R.meta.id; app.onListenPos?.(R.meta.id, ch); }
      if (ch !== R.ch) {
        // Người dùng đang đọc bằng mắt ở phần khác (reader.js, R.away): không kéo màn hình về
        if (R.away) return;
        app.renderChapter(ch, false);
      }
      R.idx = idx; app.mark(idx);
    },
    onState(playing) { const was = R.playing; R.playing = playing; app.setPlayIcon(); if (was && !playing) app.onPaused?.(); },
    onPrep(e) { R.tts = e; app.setPlayIcon(); app.onPrepInfo?.(e); },
    async onEnded() {
      // Bài trong hàng "Nghe sau" (books-studio.js): tự đánh dấu xong và phát bài tiếp theo
      if (await app.onBookEnded?.(R.meta?.id)) return;
      // Sách nhiều tập (books-series.js): gợi ý tập kế tiếp
      if (await app.onSeriesEnded?.(R.meta)) return;
      toast('Bạn đã nghe hết cuốn sách.');
    },
    onSleep() { app.setSleep(null, false); toast(isNative ? 'Hẹn giờ: đã tạm dừng. Lắc máy để nghe thêm 15 phút' : 'Hẹn giờ: đã tạm dừng'); },
    onSleepExtend(left) { app.setSleep(left / 60000, false); toast('Đã thêm 15 phút hẹn giờ'); },
    onError(msg) { toast(msg || 'Có lỗi khi đọc', true); },
    onWord(idx, ci, cl) { app.markWord(idx, ci, cl); },
    onDownload(e) { app.updateDownload?.(e); },
    onVoicesChanged() { app.onVoicesChanged?.(); }
  };
  app.player = isNative ? new NativePlayer(handlers) : new WebPlayer(handlers);
  app.player.setRate(settings.rate);
}
