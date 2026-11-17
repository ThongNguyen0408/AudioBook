# AudioBook: app nghe sách cho Android

App cá nhân biến sách (EPUB, PDF, DOCX, TXT) thành sách nói. Giọng đọc AI tiếng Việt chạy ngay trên điện thoại bằng [sherpa-onnx](https://k2-fsa.github.io/sherpa/onnx/) và các giọng Piper, nên nghe không cần mạng. App đọc tiếp khi tắt màn hình, có nút điều khiển trên thanh thông báo và tai nghe.

Dự án dùng cho mục đích học tập và sử dụng cá nhân.

---

## 1. Cấu trúc thư mục

```
AudioBook/
├── src/                      ← GIAO DIỆN (HTML/CSS/JavaScript), sửa nhiều nhất ở đây
│   ├── index.html            khung trang
│   ├── styles.css            màu sắc, bố cục
│   ├── main.js               logic chính: tủ sách, trình đọc, cài đặt
│   ├── parsers.js            đọc EPUB / PDF / DOCX / TXT
│   ├── text.js               tách câu, chuẩn hoá chữ
│   ├── store.js              lưu sách (IndexedDB)
│   ├── player-native.js      bộ phát trên Android → gọi sang Kotlin
│   ├── player-web.js         bộ phát khi chạy thử trên trình duyệt
│   ├── sample.js             cuốn sách mẫu
│   └── ui.js                 tiện ích nhỏ
│
├── plugins/sherpa-tts/       ← PHẦN KOTLIN (chạy native trên Android)
│   └── android/src/main/java/vn/dochoi/tts/
│       ├── SherpaTtsPlugin.java cầu nối JS ↔ Kotlin (viết bằng Java để Capacitor nhận ra)
│       ├── Player.kt            đọc câu này sang câu khác, chương này sang chương khác
│       ├── Engines.kt           2 bộ đọc: giọng AI (sherpa-onnx) và giọng hệ thống
│       ├── PlaybackService.kt   chạy nền, thông báo, tai nghe, cuộc gọi
│       └── VoiceManager.kt      tải / giải nén / xoá giọng AI
│
├── scripts/                  script hỗ trợ build
├── .github/workflows/        build APK tự động trên GitHub
├── keystore/debug.keystore   khoá ký APK (để cài đè bản mới không mất dữ liệu)
├── build.mjs                 đóng gói src/ → www/
├── capacitor.config.json     tên app, mã app
└── package.json              thư viện và lệnh npm
```

Thư mục `android/` không có sẵn mà được sinh ra khi build (xem mục 4). Code Kotlin của app nằm trong `plugins/sherpa-tts`, nên xoá và tạo lại `android/` không mất gì.

### Luồng hoạt động

```
Bấm phát (main.js)
  → player-native.js gọi Sherpa.play({ch, idx})
    → SherpaTtsPlugin.java → Player.kt
      → Engines.kt tạo âm thanh câu hiện tại, đồng thời tạo sẵn câu sau
      → PlaybackService giữ app chạy nền + hiện thông báo
    ← Player báo sự kiện "progress" {ch, idx}
  ← main.js tô vàng câu đang đọc
```

---

## 2. Mở bằng VS Code

1. Cài [Node.js 22](https://nodejs.org) (bản LTS).
2. Mở thư mục `AudioBook` bằng VS Code (File → Open Folder).
3. VS Code sẽ gợi ý cài các extension trong `.vscode/extensions.json` (Kotlin, Gradle). Bấm **Install**.
4. Mở Terminal trong VS Code (Ctrl + \`) và chạy:

```bash
npm install
npm run dev
```

5. Mở http://localhost:8000 để chạy thử giao diện trên trình duyệt. Sửa file trong `src/`, tải lại trang là thấy thay đổi. Bản chạy thử này dùng giọng của trình duyệt; giọng AI chỉ có trên Android.

---

## 3. Build APK bằng GitHub (không cần cài Android Studio)

1. Tạo một repo **riêng tư (Private)** trên GitHub.
2. Đẩy code lên:

```bash
git init
git add .
git commit -m "AudioBook: bản đầu tiên"
git branch -M main
git remote add origin https://github.com/<tên-bạn>/AudioBook.git
git push -u origin main
```

3. Vào tab **Actions** của repo để xem tiến trình. Mỗi lần build mất khoảng 3 phút.
4. Khi có dấu ✓ xanh, trên điện thoại mở trang repo → mục **Releases** → **AudioBook (bản mới nhất, kèm số phiên bản)** → tải `AudioBook.apk`. Repo riêng tư nên cần đăng nhập GitHub trên trình duyệt điện thoại.
5. Mở file vừa tải để cài. Android sẽ hỏi cho phép cài app từ nguồn này, bấm **Cho phép**.

Mỗi lần bạn `git push`, GitHub tự build bản mới. Cài đè lên bản cũ thì sách và giọng đã tải vẫn còn.

**Nếu build lỗi (dấu ✗ đỏ):** bấm vào bước bị đỏ, chép đoạn lỗi gửi cho Claude để sửa.

---

## 4. Build trên máy Mac của bạn (tuỳ chọn)

Cần: JDK 21 và Android SDK. Cách dễ nhất là cài [Android Studio](https://developer.android.com/studio), vì nó có sẵn cả hai, kèm máy ảo Android.

```bash
npm install
npm run android:apk        # build ra android/app/build/outputs/apk/debug/app-debug.apk
npm run android:open       # mở dự án bằng Android Studio để chạy trên máy ảo / dò lỗi
```

Cài thẳng lên điện thoại qua cáp USB (bật "Gỡ lỗi USB" trong Tuỳ chọn nhà phát triển):

```bash
cd android && ./gradlew :app:installDebug
```

Xem log khi app chạy: `adb logcat | grep -i -E "sherpa|DocHo|chromium"`.

---

## 5. Giọng đọc

Trong app: mở sách → biểu tượng cài đặt → **Giọng đọc** → **Tải về**.

| Giọng | Đặc điểm |
|---|---|
| Giọng có sẵn của Android | Không cần tải. Chất lượng tuỳ máy (nên cài *Google Text-to-Speech* và gói tiếng Việt). |
| VAIS 1000 | Tự nhiên nhất, cần máy khá hơn. |
| 25 Hours | Nhẹ, nhanh. |
| VIVOS | Rất nhẹ, có 65 người đọc để chọn. |

Từ sherpa-onnx 2.0, thư viện không còn tự đọc chữ cho giọng Piper. App chuyển chữ thành âm vị bằng thư viện piper-phonemize (espeak-ng) trước khi đưa cho mô hình. Vì vậy **đừng đổi `SHERPA_VERSION` trong `scripts/fetch-sherpa.sh`** khi chưa kiểm tra lại API Kotlin.

Giọng được tải từ [kho mô hình của sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx/releases/tag/tts-models) và lưu trong bộ nhớ riêng của app.

**Thêm giọng khác:** sửa danh sách `CATALOG` trong `VoiceManager.kt`. `id` là tên gói `.tar.bz2` trên trang trên, bỏ đuôi.

Mỗi giọng có giấy phép riêng theo bộ dữ liệu huấn luyện. Dùng cá nhân thường không vướng gì, nhưng bạn nên đọc trang của từng giọng trước khi chia sẻ app.

## 5b. Đồng bộ vị trí đọc giữa các máy (Google Drive)

Bật ở **Cài đặt → Đồng bộ qua Google Drive**. App lưu vị trí của từng sách vào thư mục ẩn riêng của app trên Drive (quyền `drive.appdata`), không đọc được tệp khác của bạn. Khi mở cùng cuốn sách trên máy khác, app hỏi có nhảy tới chỗ đang đọc không. Hai máy khớp sách theo tên sách và số chương.

Cần đăng ký app với Google **một lần** (miễn phí):

1. Vào [console.cloud.google.com](https://console.cloud.google.com), tạo một project mới.
2. **APIs & Services → Library**: bật **Google Drive API**.
3. **Google Auth Platform → Branding / Audience**: chọn **External**, điền tên app và email. Ở **Data Access** thêm scope `.../auth/drive.appdata`. Ở **Audience** bấm **Publish app** để ai cũng đăng nhập được (scope này không nhạy cảm, không cần Google duyệt).
4. **Clients → Create client → Android**:
   - Package name: `vn.dochoi.app`
   - SHA-1: `78:5D:95:A7:B6:4B:9E:5B:21:E6:4D:16:B4:FF:CE:65:73:E6:7F:24`
     (của `keystore/debug.keystore`, dùng để ký mọi bản APK build trên GitHub)

Không cần dán mã client vào app: Google nhận ra app qua tên gói và SHA-1. Nếu app báo lỗi "chưa đăng ký với Google", kiểm tra lại bước 4.

---

## 6. Làm việc nhiều agent

Xem `AGENTS.md`: mỗi vùng (giao diện, tính năng sách, giọng đọc) có file và nhánh riêng. Các module gọi nhau qua `app` trong `src/core.js`.

## 7. Gợi ý để học tiếp

- **Đổi giao diện:** sửa `src/styles.css`, bắt đầu từ các biến màu ở đầu file (`--accent`, `--bg`…).
- **Hiểu cách phát nền:** đọc `PlaybackService.kt` từ trên xuống. Mỗi khối đều có chú thích.
- **Thử giọng tạo từ giọng mẫu (voice cloning):** các mô hình như VieNeu-TTS hay F5-TTS-Vietnamese nặng hơn nhiều. Nên chạy trên máy tính để xuất MP3 trước khi thử đưa vào điện thoại.
- **Xuất MP3 cả cuốn:** thêm hàm vào `Engines.kt` ghi `GeneratedAudio.samples` ra tệp WAV, rồi chuyển sang MP3.
