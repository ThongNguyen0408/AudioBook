# Nhật ký phiên bản AudioBook

Mỗi bản cập nhật tăng số `version` trong `package.json` và thêm một mục ở đầu tệp này.
Số phiên bản hiện trong app (nút ⓘ ở Trang chủ), trong tên tệp APK và ở mục Releases trên GitHub.

Cách đánh số `A.B.C`: sửa lỗi nhỏ tăng `C`, thêm tính năng tăng `B`, thay đổi lớn tăng `A`.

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
