# AudioBook

**Ứng dụng đọc và nghe sách tiếng Việt cho Android.** Biến EPUB, PDF, DOCX, TXT thành sách nói bằng giọng AI chạy ngay trên điện thoại, không cần mạng khi nghe.

![Android](https://img.shields.io/badge/Android-8.0%2B-3DDC84?logo=android&logoColor=white)
![Capacitor](https://img.shields.io/badge/Capacitor-7-119EFF?logo=capacitor&logoColor=white)
![Kotlin](https://img.shields.io/badge/Kotlin-native-7F52FF?logo=kotlin&logoColor=white)
![Offline TTS](https://img.shields.io/badge/TTS-offline-D63C2A)

> Dự án cá nhân, dùng cho mục đích học tập và sử dụng riêng. Phiên bản hiện tại và lịch sử thay đổi: xem [`CHANGELOG.md`](CHANGELOG.md).

---

## Tính năng

**Đọc**
- Nhập EPUB, PDF, DOCX, TXT; giữ nguyên chương như trong sách.
- Chế độ đọc kiểu máy đọc sách (lật trang hoặc cuộn dọc), tuỳ chỉnh phông chữ, cỡ chữ, giãn dòng, nền sáng/tối.
- Dấu trang, tô màu và ghi chú, tìm từ trong sách, mục lục có tìm chương.
- Ghi chú giọng nói (tối đa 2 phút) gắn vào dấu trang.

**Nghe**
- Giọng AI tiếng Việt chạy cục bộ ([sherpa-onnx](https://k2-fsa.github.io/sherpa/onnx/), VieNeu-TTS), hoặc giọng có sẵn của Android.
- Nghe khi tắt màn hình; điều khiển từ thông báo, màn hình khoá, tai nghe; widget "Nghe tiếp" ở màn hình chính.
- Nghe xen kẽ với đọc: bấm "Nghe từ trang này", trang tự lật theo giọng đọc, nhớ riêng chỗ nghe và chỗ đọc.
- Tốc độ từ chậm đến 2,5×, hẹn giờ ngủ (lắc máy để gia hạn), chế độ tiết kiệm pin.
- Nhạc nền theo thể loại truyện hoặc từ tệp âm thanh của bạn.
- Xuất tệp nghe (m4a) theo chương để mang đi nghe ở nơi khác.

**Thư viện**
- Tủ sách có bộ lọc, gom sách nhiều tập thành bộ, gợi ý và tải tập kế tiếp.
- Kho sách trực tuyến lấy từ thư mục Google Drive do bạn cấu hình.
- Phòng thu: dán link bài báo hoặc "Chia sẻ" nội dung từ app khác để nghe, hàng "Nghe sau".
- Thống kê thời gian nghe và đọc, mục tiêu mỗi ngày, chuỗi ngày liên tiếp.
- Đồng bộ vị trí đọc giữa các máy qua Google Drive (thư mục ẩn riêng của app).

## Kiến trúc

Ứng dụng lai: giao diện web (HTML/CSS/JavaScript, đóng gói bằng esbuild) chạy trong [Capacitor](https://capacitorjs.com), còn giọng đọc và phát nền là mã Kotlin native.

```
AudioBook/
├── src/                       Giao diện và logic (JavaScript)
│   ├── core.js                Trạng thái chung (R, settings) và đối tượng `app` để các module gọi nhau
│   ├── main.js                Điểm vào: khởi tạo các module
│   ├── index.html, styles.css Khung trang và giao diện
│   ├── reader*.js, library-view.js, ui.js   Trình đọc, tủ sách
│   ├── books*.js, bookmarks.js, parsers.js, store.js, text.js   Sách: nhập, lưu (IndexedDB), kho, dấu trang, thống kê, đồng bộ
│   ├── voice*.js, playback.js, player-native.js, player-web.js  Giọng đọc, nhạc nền, bộ phát
│   └── sample.js              Sách mẫu
├── plugins/
│   ├── sherpa-tts/            Plugin Capacitor: giọng AI, phát nền, widget (Kotlin/Java)
│   └── google-sync/           Plugin Capacitor: đăng nhập Google, đồng bộ Drive
├── scripts/                   Script chuẩn bị build Android
├── .github/workflows/         CI: build APK và phát hành
├── keystore/debug.keystore    Khoá ký APK (để cài đè bản mới mà không mất dữ liệu)
├── build.mjs                  Đóng gói src/ → www/
└── capacitor.config.json      Tên app, mã gói
```

Thư mục `android/` không nằm trong repo mà được sinh ra khi build; mã Kotlin của app nằm trong `plugins/sherpa-tts` nên tạo lại `android/` không mất gì.

Các thành phần Kotlin chính (`plugins/sherpa-tts/android/src/main/java/vn/dochoi/tts/`):

| Tệp | Vai trò |
|---|---|
| `SherpaTtsPlugin.java` | Cầu nối JavaScript ↔ Kotlin |
| `Player.kt` | Chạy tuần tự câu, chương; tạo sẵn âm thanh câu kế tiếp |
| `Engines.kt` | Hai bộ đọc: giọng AI (sherpa-onnx) và giọng hệ thống |
| `PlaybackService.kt` | Dịch vụ nền, thông báo, tai nghe, cuộc gọi đến |
| `VoiceManager.kt` | Danh sách, tải, giải nén, xoá giọng AI |
| `NowWidget.kt` | Widget "Nghe tiếp" |

### Luồng phát

```
Bấm phát (JS)
  → player-native.js gọi Sherpa.play({ch, idx})
    → SherpaTtsPlugin.java → Player.kt
      → Engines.kt tạo âm thanh câu hiện tại, đồng thời tạo sẵn câu sau
      → PlaybackService giữ app chạy nền và hiện thông báo
    ← Player gửi sự kiện "progress" {ch, idx}
  ← Giao diện tô sáng câu đang đọc, lật trang theo
```

## Bắt đầu nhanh

Cần [Node.js 22](https://nodejs.org) (LTS).

```bash
npm install
npm run dev
```

Mở http://localhost:8000 để chạy thử giao diện. Bản trên trình duyệt dùng giọng của trình duyệt; giọng AI và phát nền chỉ có trên Android.

## Build APK

### Bằng GitHub Actions (khuyến nghị, không cần cài Android SDK)

1. Đẩy code lên GitHub. Mỗi lần `git push`, workflow **Build APK** tự chạy (khoảng 3 phút), xem ở tab **Actions**.
2. Khi build thành công (✓), tải APK ở mục **Releases**:
   - Nhánh `main`: bản chính thức `AudioBook-v<số phiên bản>.apk`, kèm bản `latest`.
   - Nhánh khác: bản thử nghiệm `AudioBook-thu-nghiem.apk`.
3. Mở tệp vừa tải trên điện thoại và cho phép cài từ nguồn này. Cài đè bản cũ thì sách và giọng đã tải vẫn còn.

Nếu build lỗi, mở bước bị đỏ trong Actions để đọc thông báo lỗi.

### Trên máy của bạn

Cần JDK 21 và Android SDK (cách dễ nhất là cài [Android Studio](https://developer.android.com/studio)).

```bash
npm run android:apk      # ra android/app/build/outputs/apk/debug/app-debug.apk
npm run android:open     # mở dự án bằng Android Studio
```

Cài thẳng qua cáp USB (bật "Gỡ lỗi USB"):

```bash
cd android && ./gradlew :app:installDebug
```

Xem log khi chạy: `adb logcat | grep -i -E "sherpa|DocHo|chromium"`.

## Giọng đọc

Trong app: **Cài đặt → Giọng đọc → Tải về**. Giọng được lưu trong bộ nhớ riêng của app.

| Giọng | Đặc điểm |
|---|---|
| Giọng hệ thống Android | Không cần tải; chất lượng tuỳ máy (nên cài *Google Text-to-Speech* và gói tiếng Việt). |
| VieNeu-TTS v3 Nano | Nhanh, nhẹ. |
| VieNeu-TTS v3 Turbo | Chất lượng cao, nhiều giọng, chỉnh được mức biểu cảm. |

Các giọng Piper (VAIS 1000, 25 Hours, VIVOS) vẫn có trong mã nhưng đang ẩn; bật lại bằng cách thêm `id` vào `VISIBLE` trong `VoiceManager.kt`.

Mỗi giọng có giấy phép riêng theo bộ dữ liệu huấn luyện. Dùng cá nhân thường không vướng gì, nhưng hãy đọc trang của từng giọng trước khi chia sẻ app.

> **Lưu ý:** đừng đổi `SHERPA_VERSION` trong `scripts/fetch-sherpa.sh` khi chưa kiểm tra lại API Kotlin. Từ sherpa-onnx 2.0, thư viện không còn tự đọc chữ cho giọng Piper, nên app tự chuyển chữ thành âm vị bằng piper-phonemize (espeak-ng).

## Đồng bộ qua Google Drive

Bật ở **Cài đặt → Đồng bộ qua Google Drive**. App chỉ ghi vào thư mục ẩn riêng của nó (quyền `drive.appdata`), không đọc được tệp khác của bạn. Hai máy khớp sách theo tên sách và số chương; mở cùng cuốn trên máy khác, app hỏi có nhảy tới chỗ đang đọc không.

Cần đăng ký app với Google **một lần** (miễn phí):

1. Vào [Google Cloud Console](https://console.cloud.google.com), tạo project mới.
2. **APIs & Services → Library**: bật **Google Drive API**.
3. **Google Auth Platform → Branding / Audience**: chọn **External**, điền tên app và email. Ở **Data Access** thêm scope `.../auth/drive.appdata`. Ở **Audience** bấm **Publish app** (scope này không nhạy cảm, không cần Google duyệt).
4. **Clients → Create client → Android**:
   - Package name: `vn.dochoi.app`
   - SHA-1: `78:5D:95:A7:B6:4B:9E:5B:21:E6:4D:16:B4:FF:CE:65:73:E6:7F:24` (của `keystore/debug.keystore`, dùng ký mọi bản APK build trên GitHub)

Không cần dán mã client vào app. Nếu báo "chưa đăng ký với Google", kiểm tra lại bước 4.

## Đóng góp và quy ước

- Nhiều agent có thể làm song song theo vùng file riêng; quy tắc và bảng hàm `app.*` nằm ở [`AGENTS.md`](AGENTS.md).
- Mỗi bản phát hành tăng `version` trong `package.json` và thêm mục đầu [`CHANGELOG.md`](CHANGELOG.md): sửa lỗi tăng số cuối, thêm tính năng tăng số giữa.
- **Không đổi** mã gói `vn.dochoi.app` và tên cơ sở dữ liệu `doc-ho`, nếu không người dùng sẽ mất sách đã thêm.
- Muốn đổi giao diện: bắt đầu từ các biến màu ở đầu `src/styles.css` (`--accent`, `--bg`…).
