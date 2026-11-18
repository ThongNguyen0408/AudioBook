// AudioBook: điểm khởi động. (Vùng chung: chỉ thêm dòng init() cho module mới.)
//
// Mỗi module tự đăng ký hàm vào `app` (core.js) và gắn sự kiện của mình trong init().
// Phân vùng phụ trách: xem AGENTS.md.

import { app } from './core.js';
import { store, LS } from './store.js';
import { sampleBook } from './sample.js';

import * as playback from './playback.js';      // GIỌNG ĐỌC
import * as voiceUi from './voice-ui.js';       // GIỌNG ĐỌC
import * as voiceSaver from './voice-saver.js'; // GIỌNG ĐỌC
import * as books from './books.js';            // TÍNH NĂNG SÁCH
import * as bookmarks from './bookmarks.js';    // TÍNH NĂNG SÁCH
import * as booksSearch from './books-search.js'; // TÍNH NĂNG SÁCH
import * as booksSync from './books-sync.js';     // TÍNH NĂNG SÁCH
import * as libraryView from './library-view.js'; // GIAO DIỆN
import * as reader from './reader.js';          // GIAO DIỆN

(async function boot() {
  playback.init();       // tạo bộ phát trước, các module khác dùng app.player
  books.init();
  bookmarks.init();
  booksSearch.init();
  booksSync.init();
  voiceUi.init();
  voiceSaver.init();
  libraryView.init();
  reader.init();

  await store.init();
  const all = await store.all();
  if (!all.length && !LS.get('seeded', false)) {
    const b = sampleBook();
    await store.put('meta', b.meta); await store.put('content', b.content);
    LS.set('seeded', true);
  }
  app.renderLibrary();
  app.syncStatusBar();
  app.restoreNowPlaying?.(); // giọng đọc còn đang phát (giao diện vừa được dựng lại): mở lại sách
})();
