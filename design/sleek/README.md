# Thiết kế AudioBook bằng Sleek

Dự án Sleek: https://sleek.design/project/QqxBiyG0Zay

Ảnh chụp (do Sleek dựng):
- `all-screens.png`: cả 4 màn hình cạnh nhau
- `trang-chu.png`, `thu-vien.png`, `doc.png`, `nghe.png`: từng màn hình (khung điện thoại)
- `review-*.png`: từng màn hình, chụp hết chiều dài

Màn hình Cài đặt (thẻ Đọc/Nghe) có trong bản mô tả nhưng Sleek chưa dựng.

## Bản mô tả đã gửi cho Sleek

Design a mobile app called "AudioBook" — a Vietnamese reading app that works like a Kindle e-reader AND lets you listen to any book with an on-device Vietnamese AI voice when you want. All UI copy must be in Vietnamese. Books are user-imported EPUB/PDF/DOCX/TXT files plus a free online catalog ("Kho sách") from a Google Drive folder with genres like Trinh thám, Tiên hiệp, Konosuba. Books usually have no real cover art, so the app draws generated covers: an ink-wash landscape (sky, sun, layered mountains, mist, birds) in a per-book hue above an ivory paper band holding the author name and a small framed title label with a red seal stamp.

Screens to design:
1. Trang chủ (Home): time-of-day greeting with date; a large "Tiếp tục đọc" hero card for the current book (big cover, title, author, current chapter, progress bar, % and time left, two buttons "Đọc tiếp" and "Nghe"); a "Hôm nay" daily-goal card with a ring (minutes listened vs goal, streak days); 4 quick actions (Thêm sách, Kho sách, Phòng thu, Sổ tay); horizontal rows "Đọc dở", "Kệ của bạn" (user shelves with stacked covers), "Đề cử hôm nay" (catalog books with "Tải về · 1,4 MB"), "Mới thêm". Floating bottom nav pill: Trang chủ, Thư viện, Phòng thu, plus a round mini-player button with the playing book's cover and a progress ring.
2. Thư viện (Library): title with grid/list toggle and "Chọn" button; summary line "12 cuốn · 3 đang đọc · 2 đã xong"; "Thêm sách" and "Dán văn bản" buttons; search; filter chips with counts (Tất cả, Đang đọc, Chưa đọc, Đã xong, user shelves like "Muốn đọc", genres, "+ Kệ mới"); sort dropdown; grid of covers with a thin progress bar on each cover and "45%" / "Mới" / "Đã xong" labels.
3. Trình đọc – chế độ Đọc (Reader, reading mode): a paginated book page like an e-reader, serif body text, chapter header "PHẦN 1 / 12" and chapter title on the first page, thin footer "Trang 4/27 · Chương 2" left and "70% sách · còn ~9 phút" right. Show the overlay menu state: top bar (back, book title + chapter, headphones button to switch to listening, bookmark, table of contents, settings) and a floating bottom panel (page slider, previous/next chapter, a primary "Nghe từ trang này" button).
4. Trình đọc – chế độ Nghe (Listen mode / player): the same book text scrolled with the current sentence highlighted in warm yellow, and a large rounded player panel: position slider, speed chip "1×", sleep timer chip "Hẹn giờ", previous chapter / back sentence / big play-pause / next sentence / next chapter, "còn ~12 phút phần này".
5. Cài đặt (Settings bottom sheet / side drawer) with two tabs "Đọc" and "Nghe": Đọc tab = page background (Theo máy / Sáng / Giấy / Đêm), Lật trang vs Cuộn dọc, margins Hẹp/Vừa/Rộng, alignment, serif vs sans, font size, line spacing. Nghe tab = voice list (giọng có sẵn của Android, "Thục Đoan" – nữ miền Nam, kể chuyện, 345 MB download), speed, ambient sound grid (Mưa, Sóng biển, Gió, Lửa trại, Đêm rừng…), voice volume.

Style direction: calm, literary and warm — it should feel like a quiet Vietnamese bookshop at dusk, not a tech product. Colour strategy: a warm off-white paper base (#F2F0EB-ish) with near-black ink text, a single vermilion/cinnabar red accent (like a traditional seal stamp) used sparingly for primary actions, progress and active states, and the per-book cover hues providing the only other colour; the hero card is tinted with a soft wash of the current book's hue. Provide a true dark variant mindset: deep charcoal/black with the same red accent. Typography: a characterful humanist serif with full Vietnamese diacritic support for book titles and reading text, paired with a clean geometric sans for UI labels; generous sizes, bold display titles (32px+). Layout: generous margins, cards with large radii (24–28px), soft diffuse shadows instead of hard borders, horizontal snap-scrolling rows of covers, a floating pill-shaped bottom navigation that hovers above content. Covers are the visual heroes: real book proportions (2:3), slight spine shading and drop shadow. Distinctive details: the red square seal stamp motif reused for small badges, and thin hairline progress bars sitting on the bottom edge of covers.
