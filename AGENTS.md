# Hướng dẫn cho các agent làm việc trên dự án AudioBook

Ba agent làm song song, mỗi agent một **nhánh git riêng** và một **vùng file riêng**.
Không sửa file thuộc vùng khác. Nếu cần thay đổi ở vùng khác, ghi vào mục "Yêu cầu cho vùng khác" trong báo cáo cuối.

## Phân vùng

| Vùng | Nhánh | File được sửa |
|---|---|---|
| GIAO DIỆN | `agent/ui` | `src/index.html`, `src/styles.css`, `src/ui.js`, `src/library-view.js`, `src/reader.js`, `assets/` |
| TÍNH NĂNG SÁCH | `agent/books` | `src/books.js`, `src/bookmarks.js`, `src/parsers.js`, `src/store.js`, `src/text.js`, `src/sample.js`, file mới `src/books-*.js`, `src/books.css` |
| GIỌNG ĐỌC & NHẠC NỀN | `agent/voice` | `plugins/sherpa-tts/**`, `src/player-native.js`, `src/player-web.js`, `src/playback.js`, `src/voice-ui.js`, file mới `src/voice-*.js`, `src/voice.css` |
| CHUNG (người điều phối) | `main` | `src/main.js`, `src/core.js`, `package.json`, `build.mjs`, `capacitor.config.json`, `scripts/`, `.github/` |

**Ngoại lệ được phép** (để vùng mình chạy được), mỗi thứ phải ghi rõ trong commit:
- Thêm **một dòng** `import` + `init()` cho module mới vào `src/main.js`.
- Thêm `<link rel="stylesheet" href="ten-vung.css">` vào `<head>` của `src/index.html`.
- Thêm phần tử HTML **mới** vào `src/index.html`, đặt trong một khối có chú thích `<!-- [VÙNG] bắt đầu -->` … `<!-- [VÙNG] kết thúc -->`. Không sửa phần tử có sẵn.
- Thêm dependency vào `package.json` (chỉ thêm, không đổi phiên bản cái có sẵn).

## Bảng tra `app` (src/core.js)

Các module gọi nhau qua `app.ten()` thay vì import trực tiếp. Hàm đang có:

- GIAO DIỆN (`reader.js`, `library-view.js`): `applyReaderStyle, openBook(id, autoplay), closeBook, renderChapter(ch, scrollTop), mark(idx, forceScroll), markWord, setPlayIcon, goTo(ch, idx), goChapter(ch), setSleep(mode, tellPlayer), openPanel(sel), closePanels, syncStatusBar, renderLibrary, coverHTML(meta)`
- TÍNH NĂNG SÁCH (`books.js`, `bookmarks.js`): `bookPct(meta), isDone(meta), shelfView(list), lib, importFiles(files), updateBmUI, renderBookmarks, showTab(bm)`
- GIỌNG ĐỌC (`playback.js`, `voice-ui.js`): `player` (đối tượng bộ phát), `renderVoiceNote, renderVoices, updateDownload, onVoicesChanged`
- Móc tuỳ chọn mà GIAO DIỆN gọi nếu có: `app.onSentence(ch, idx)` (mỗi khi đổi câu), `app.onChapterRendered(ch)`

Muốn thêm hàm mới cho vùng khác dùng: đăng ký `app.tenHam = ...` trong `init()` của module mình, ghi vào báo cáo.

Trạng thái chung: `R` (sách đang mở, chương, câu, `R.playing`) và `settings` trong `core.js`.

## Quy trình

1. Làm trong thư mục worktree được giao. Commit nhỏ, mô tả bằng tiếng Việt.
   Cuối mỗi commit thêm 2 dòng:
   ```
   Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
   Claude-Session: https://claude.ai/code/session_01ERQKUvigovgAttNYXK6sTz
   ```
2. Build thử giao diện ngay trên máy: xem mục "Kiểm tra cục bộ" bên dưới.
3. `git push origin <nhánh>`. GitHub tự build APK cho nhánh. Theo dõi:
   `gh run list -R ThongNguyen0408/AudioBook --branch <nhánh> --limit 1`
   và đọc lỗi: `gh run view <id> -R ThongNguyen0408/AudioBook --log-failed`.
   Nếu push bị lỗi 429, đợi 5–10 giây rồi thử lại một lần.
4. Chỉ báo xong khi build trên GitHub **thành công (✓)**.

## Số phiên bản

Mỗi bản cập nhật gộp vào `main` phải **tăng số `version` trong `package.json`** và thêm một mục ở đầu `CHANGELOG.md`
(sửa lỗi tăng số cuối, thêm tính năng tăng số giữa). Người điều phối làm việc này khi gộp nhánh.
Số này tự hiện trong app (nút ⓘ), trong tên tệp `AudioBook-v<số>.apk` và ở mục Releases.
Mã gói Android vẫn là `vn.dochoi.app` và cơ sở dữ liệu vẫn tên `doc-ho`: **không đổi**, nếu đổi người dùng sẽ mất sách đã thêm.

## Kiểm tra cục bộ (máy không có mạng npm)

Máy làm việc không cài được gói npm. Đã có sẵn: `esbuild`, `jszip`, `playwright` trong `/opt/npm-tools/node_modules` và `/opt/node-tools/node_modules`.
Thư mục `/tmp/claude-0/-home-claude/570bbf59-22f2-5a5c-aaa4-e0827e683710/scratchpad/fe` có sẵn `node_modules` giả lập cho `@capacitor/*` và các script kiểm tra mẫu `chk.cjs`, `chk2.cjs` (Playwright).
Chép thư mục đó sang một thư mục riêng của bạn, chép `src/` và `build.mjs` của nhánh vào, rồi chạy `node build.mjs` và Playwright.
Không kiểm tra được Kotlin ở máy này: hãy dựa vào build trên GitHub.
