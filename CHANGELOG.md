# Nhật ký phiên bản AudioBook

Mỗi bản cập nhật tăng số `version` trong `package.json` và thêm một mục ở đầu tệp này.
Số phiên bản hiện trong app (nút ⓘ ở Trang chủ), trong tên tệp APK và ở mục Releases trên GitHub.

Cách đánh số `A.B.C`: sửa lỗi nhỏ tăng `C`, thêm tính năng tăng `B`, thay đổi lớn tăng `A`.

## 1.9.1 (29/11/2026)

- Bỏ thanh "Đang nghe" nằm trên thanh điều hướng cho gọn giao diện; thẻ "Đọc tiếp / Nghe tiếp" ở đầu Trang chủ vẫn còn.
- Làm lại widget "nghe tiếp": nền tối bo góc, biểu tượng tai nghe, nhãn trạng thái "ĐANG NGHE / NGHE TIẾP", nút phát/tạm dừng tròn màu đỏ.

## 1.9.0 (28/11/2026)

- **Kho sách gọn và dễ đọc hơn:**
  - Tên sách và tác giả có dấu đầy đủ.
  - Sách nhiều tập gộp thành một bộ, chạm vào để xem từng tập hoặc tải cả bộ.
  - Sách chưa có thể loại xếp vào mục "Khác".
- **Bộ nhiều tập:** nghe hết một tập thì app gợi ý nghe tiếp tập sau (chưa có trong tủ thì tải từ kho). Cuối sách trong trình đọc có nút "Đọc tiếp Tập …".
- **Màn đọc:**
  - Lần đầu mở sách có hướng dẫn các vùng chạm (lật trang trước/sau, hiện thanh điều khiển).
  - Nút đổi chế độ có chữ "Nghe"/"Đọc" cho rõ.
  - Bỏ nút tìm trên thanh trên cùng; tìm trong sách vẫn có ở tab "Tìm" của Mục lục.
  - Thông báo không còn đọng lại khi rời màn đọc.
- **Thanh "Đang nghe"** phía trên thanh tab: bìa, tên sách, chương, tiến độ và nút phát/tạm dừng ngay tại tủ sách.
- **Tốc độ 2,5×** trong lựa chọn nhanh.
- **Lắc máy để thêm 15 phút hẹn giờ:** trong 5 phút cuối của hẹn giờ, hoặc ngay sau khi hẹn giờ vừa dừng đọc (máy rung nhẹ để báo).
- **Ghi chú giọng nói trên dấu trang:** trong tab Dấu trang, bấm biểu tượng micro để ghi (tối đa 2 phút), bấm nút phát để nghe lại.
- **Widget "Nghe tiếp" trên màn hình chính:** hiện sách đang nghe, bấm để phát/tạm dừng hoặc mở lại app nghe tiếp.

## 1.8.1 (21/11/2026)

- **Giữ đúng chỗ đọc bằng mắt khi nghe và đọc xen kẽ:**
  - Dừng nghe rồi tự cuộn hoặc lật trang: app ghi lại chỗ đang xem, vào lại app không còn bị kéo về chỗ nghe trước đó.
  - Đang nghe mà lật trang đọc trước (kể cả sang chương khác): màn hình không tự kéo về; bấm "Về chỗ đang nghe" để quay lại.
  - Dừng nghe lúc đang đọc ở chỗ khác: chỗ đang đọc được lưu làm vị trí, nút "↩ Về chỗ vừa nghe" hiện trong 10 giây.
- **Chế độ cuộn dọc:** mở dấu trang hay mở sách không còn làm vị trí lùi về câu đầu màn hình.

## 1.8.0 (20/11/2026)

- **Kho sách mới:** đổi sang thư mục Drive mới, bỏ các sách cũ; mục Trinh thám chia theo tác giả, tên sách không còn chữ "Copy of".
- **Sửa lỗi mở lại sách nhảy về chương cũ:** đọc chữ (lật trang) xong thoát ra rồi vào lại, app giữ đúng chỗ vừa đọc thay vì quay về chỗ nghe trước đó. Vị trí được ghi ngay khi rời app.

## 1.7.1 (20/11/2026)

- **Sửa app bị tắt khi chuyển sang app khác lúc đang nghe:**
  - Giọng Turbo dùng ít RAM hơn khi chạy nền, giảm nguy cơ Android dọn app.
  - Khi trình hiển thị web bị dừng, app tự dựng lại giao diện thay vì tắt hẳn.
  - Khi có cuộc gọi hoặc app khác chiếm âm thanh, app giữ tiến trình thêm 5 phút; nếu nhạc được phát lại trong 15 phút thì tự nghe tiếp.
  - Mở lại app sẽ hiện lại sách đang nghe nếu trước đó đang phát.
- **Hộp ⓘ:** hiện lý do lần app bị hệ thống dừng gần nhất, số MB RAM app đã dùng lúc đó và số MB đang dùng.

## 1.7.0 (18/11/2026)

- **Tiết kiệm pin toàn app:**
  - Khi app chạy nền, không còn đánh thức giao diện sau mỗi câu; chỉ cập nhật khi đổi chương hoặc 30 giây một lần.
  - Lưu vị trí đang nghe khi đổi chương, 10 giây một lần hoặc khi dừng, thay vì sau mỗi câu.
  - Phát tệp nghe đã xuất nghỉ đến câu kế tiếp thay vì kiểm tra 5 lần mỗi giây.
  - Bỏ hiệu ứng nhấp nháy và đĩa xoay chạy liên tục ở nút nghe nhanh.
  - Chế độ tiết kiệm pin bật sẵn.
- **Giao diện màn hình hẹp:** thanh điều hướng dưới và nút nghe nhanh không còn bị lệch ra mép; tên chương luôn căn trái; thanh đầu trang đọc hiện được nhiều chữ hơn.
- **Số phút còn lại:** bỏ dấu "~" dễ bị nhầm thành dấu trừ.

## 1.6.0 (17/11/2026)

- **Tìm từ trong sách** (giống Kindle): nút kính lúp trên thanh đọc, hoặc tab "Tìm" trong Mục lục.
  - Gõ không dấu tìm được cả chữ có dấu ("nguoi" ra "người"); khớp từ đầu chữ.
  - Kết quả theo từng chương, có đoạn trích tô màu; bấm vào là nhảy tới đúng câu và tô từ trong trang.
- **Kho sách**: sắp xếp theo thể loại, tên A–Z, tác giả, mới cập nhật, dung lượng nhỏ;
  lọc "Chưa tải về" / "Đã có trong tủ"; ô tìm khớp cả người dịch và thể loại.
- **Mục lục** (sách trên 8 chương): tìm chương theo số hoặc tên, nút đảo thứ tự chương.

## 1.5.0 (17/11/2026)

- **Tiết kiệm pin khi nghe** (công tắc mới trong tab Nghe, chỉ trên app):
  - Giọng AI tạo âm thanh theo đợt vài phút một lần rồi để máy nghỉ, thay vì chạy liên tục.
  - Lúc tạm dừng không tạo giọng trước, và không tự xuất trước chương.
  - Khi đang cắm sạc, app chạy bình thường. Máy chậm vẫn tạo liên tục để giọng đọc không bị khựng.
- **Đỡ tốn pin khi tắt màn hình**: app không vẽ lại giao diện và dừng bộ đếm thống kê lúc chạy nền;
  mở lại màn hình thì nhảy đúng tới câu đang đọc.

## 1.4.0 (17/11/2026)

- **Thẻ phát nhạc trên màn hình khoá / Samsung Now Bar** có ảnh bìa sách (bìa thật hoặc bìa tự vẽ như Tủ sách)
  và thanh tiến độ chạy theo giọng đọc; kéo thanh tiến độ để nhảy tới câu tương ứng trong chương.
- **Giữ nguyên chương như trong sách**: không còn cắt chương dài thành "(1)", "(2)"…
  - EPUB tự chia một chương thành nhiều phần trong mục lục cũng được gộp lại khi thêm sách.
  - Sách đã thêm ở bản cũ được tự gộp một lần khi mở app; vị trí đang đọc, dấu trang, ghi chú vẫn giữ đúng chỗ.
  - Tệp không có tiêu đề chương nào vẫn được chia thành các "Phần" như trước.

## 1.3.0 (15/11/2026)

- **Chế độ Đọc** kiểu máy đọc sách, là chế độ mặc định khi mở sách:
  - Lật trang: chạm cạnh phải/trái hoặc vuốt ngang để sang trang, chạm giữa trang để hiện/ẩn menu.
  - Có thể chọn đọc kiểu cuộn dọc thay vì lật trang.
  - Dòng trạng thái cuối trang: số trang trong phần, phần trăm cuốn sách, thời gian đọc còn lại.
  - Chỉnh lề trang (hẹp/vừa/rộng) và căn chữ (thẳng trái/đều hai bên), cùng nền trang, kiểu chữ, cỡ chữ, giãn dòng.
  - Đổi cỡ chữ, lề hay xoay màn hình vẫn giữ đúng chỗ đang đọc.
- **Nghe khi muốn**: bấm "Nghe từ trang này" để giọng đọc đọc tiếp từ trang đang xem, trang tự lật theo giọng đọc.
  Nút tai nghe ở thanh trên chuyển sang chế độ Nghe (thanh phát lớn như trước).
- **Cài đặt mới** dạng bảng trượt từ dưới lên, mỗi mục một thẻ bo tròn: ô xem trước trang sách theo cài đặt
  hiện tại, chọn nền trang bằng ô màu, chọn kiểu chữ bằng mẫu "Aa", thanh trượt có nhãn hai đầu;
  thẻ Nghe có chip tốc độ nhanh (0,75× đến 2×), chip hẹn giờ tắt (15–60 phút, hết chương), nhạc nền có biểu tượng.
- Cài đặt tách hai thẻ: **Đọc** (nền trang, cách đọc, lề, căn chữ, kiểu chữ, cỡ chữ, giãn dòng) và
  **Nghe** (giọng đọc, tốc độ, nhạc nền, sửa cách đọc). Mở cài đặt khi đang đọc thì vào thẻ Đọc, khi đang nghe thì vào thẻ Nghe.
- Tủ sách: "Đọc tiếp" là lựa chọn đầu tiên, "Nghe tiếp" ngay bên dưới.
- **Trang chủ mới**:
  - Lời chào theo giờ trong ngày; thẻ lớn "Tiếp tục đọc" nhuộm màu theo bìa sách, có chương đang đọc,
    tiến độ, thời gian đọc còn lại và hai nút Đọc tiếp / Nghe.
  - Thẻ mục tiêu hôm nay dạng vòng tròn, chuỗi ngày liên tiếp.
  - Lối tắt: Thêm sách, Kho sách, Phòng thu, Sổ tay.
  - Hàng "Đọc dở", "Kệ của bạn" (bìa xếp chồng), "Đề cử hôm nay", "Kho sách", "Mới thêm".
- **Thư viện nâng cấp**:
  - Kệ sách tự tạo (vd. "Muốn đọc"), xếp sách vào kệ, đổi tên/xoá kệ; sách tải từ kho tự có kệ theo thể loại.
  - Xem dạng lưới bìa hoặc dạng danh sách (bìa nhỏ, tác giả, thanh tiến độ, lần mở cuối, định dạng, dung lượng).
  - Bộ lọc có số đếm: Tất cả, Đang đọc, Chưa đọc, Đã xong; dòng tóm tắt số sách ở đầu trang.
  - Sắp xếp thêm theo Tác giả, Tiến độ, Thứ tự trong kệ; tìm được cả theo thể loại.
  - Chọn nhiều cuốn một lúc để xếp vào kệ, đánh dấu đã xong hoặc xoá.
  - Menu ••• của mỗi cuốn: Thông tin sách (độ dài, thời gian đọc/nghe ước tính, ngày thêm…), Sửa tên & tác giả,
    Đánh dấu đã đọc xong / chưa đọc.
  - Thêm sách từ tệp không ghi tác giả: tự tách tác giả từ tên tệp ("Mắt Biếc - Nguyễn Nhật Ánh.txt").
  - Trang Kho sách thiết kế lại; "Đọc dở" đổi thành "Đang đọc".
- **Giọng VieNeu-TTS v3 Turbo**: 25 giọng chất lượng cao chạy trên máy (mặc định Thục Đoan), chỉnh được mức
  diễn cảm. Máy chậm thì app tạo giọng trước vài câu, có vòng xoay "Đang tạo giọng" khi phải chờ.
- **Thống kê**: thời gian nghe và tự đọc, theo từng cuốn, theo giờ trong ngày, sách đã đọc xong.
- **Phòng thu**: dán link bài báo để nghe, nhận nội dung "Chia sẻ" từ app khác, hàng "Nghe sau",
  dọn chữ thừa, sửa cách đọc từng từ, so sánh nhiều giọng.
- **Xuất tệp nghe** (m4a) và thẻ Tệp nghe: chọn nhanh, chọn khoảng chương hoặc từng chương theo nhóm;
  tự xuất sẵn các chương sắp nghe; giới hạn dung lượng (mặc định 4 GB), vượt thì tự xoá chương đã nghe xong.
- **Nhạc nền theo thể loại truyện** và nhạc nền tự thêm từ tệp âm thanh trong máy.
- Sửa lỗi app bị tắt khi mở sách rất lớn (vài nghìn chương); sửa tên chương lẫn mã XML;
  sửa bảng Cài đặt nghe bị tràn ngang khi tên bản nhạc dài.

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
