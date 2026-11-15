# Nhật ký phiên bản AudioBook

Mỗi bản cập nhật tăng số `version` trong `package.json` và thêm một mục ở đầu tệp này.
Số phiên bản hiện trong app (nút ⓘ ở Trang chủ), trong tên tệp APK và ở mục Releases trên GitHub.

Cách đánh số `A.B.C`: sửa lỗi nhỏ tăng `C`, thêm tính năng tăng `B`, thay đổi lớn tăng `A`.

## 1.3.0 (15/11/2026)

- **Chế độ Đọc** kiểu máy đọc sách, là chế độ mặc định khi mở sách:
  - Lật trang: chạm cạnh phải/trái hoặc vuốt ngang để sang trang, chạm giữa trang để hiện/ẩn menu.
  - Có thể chọn đọc kiểu cuộn dọc thay vì lật trang.
  - Dòng trạng thái cuối trang: số trang trong phần, phần trăm cuốn sách, thời gian đọc còn lại.
  - Chỉnh lề trang (hẹp/vừa/rộng) và căn chữ (thẳng trái/đều hai bên), cùng nền trang, kiểu chữ, cỡ chữ, giãn dòng.
  - Đổi cỡ chữ, lề hay xoay màn hình vẫn giữ đúng chỗ đang đọc.
- **Nghe khi muốn**: bấm "Nghe từ trang này" để giọng đọc đọc tiếp từ trang đang xem, trang tự lật theo giọng đọc.
  Nút tai nghe ở thanh trên chuyển sang chế độ Nghe (thanh phát lớn như trước).
- Cài đặt tách hai thẻ: **Đọc** (nền trang, cách đọc, lề, căn chữ, kiểu chữ, cỡ chữ, giãn dòng) và
  **Nghe** (giọng đọc, tốc độ, nhạc nền, sửa cách đọc). Mở cài đặt khi đang đọc thì vào thẻ Đọc, khi đang nghe thì vào thẻ Nghe.
- Tủ sách: "Đọc tiếp" là lựa chọn đầu tiên, "Nghe tiếp" ngay bên dưới.

## 1.2.0 (15/11/2026)

- Giọng mới **Thục Đoan** (nữ, miền Nam, phong cách kể chuyện) của VieNeu-TTS, chạy ngay trên điện thoại,
  không cần mạng khi đọc. Tải một lần khoảng 345 MB. Tự đọc số, ngày tháng và từ tiếng Anh trong câu.
- Lúc cài, app đo tốc độ máy: máy đủ nhanh thì dùng mức chất lượng cao, máy chậm thì tự chuyển mức nhanh
  để không bị ngắt giữa các câu. Kết quả đo hiện ngay dưới tên giọng.
- Tạm ẩn ba giọng cũ (VAIS 1000, 25 Hours, VIVOS); tệp của chúng được xoá khỏi máy cho nhẹ.
  Danh sách giọng còn: giọng có sẵn của Android và Thục Đoan.

## 1.1.0 (15/11/2026)

- Đổi tên app từ “Đọc Hộ” thành **AudioBook** (cài đè lên bản cũ được, sách và giọng đã tải vẫn còn).
- Kho sách có sẵn 93 cuốn từ thư viện Google Drive (Trinh thám, Tiên hiệp, Konosuba, sách lẻ):
  danh sách hiện ngay khi mở app, sách nào bấm “Tải về” thì mới tải sách đó.
- Trang Kho sách xếp theo thể loại; hiện sẵn dung lượng từng cuốn.
- Bỏ qua các thư mục truyện tranh (ảnh scan, không có chữ để đọc thành tiếng).
- Đọc tên tệp tốt hơn: “Tên sách - Tác giả & Người dịch (dịch)”, “Tên sách_Tác giả”.
- Có số phiên bản: xem trong app, tên tệp APK và mục Releases.

## 1.0.0

- Các bản “Đọc Hộ” trước khi có số phiên bản: đọc EPUB/PDF/DOCX/TXT bằng giọng AI tiếng Việt,
  nhạc nền, sửa cách đọc, kho sách Google Drive, thống kê nghe, sổ tay.
