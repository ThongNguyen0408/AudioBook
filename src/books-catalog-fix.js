// [Vùng: TÍNH NĂNG SÁCH] Sửa thông tin sách trong kho cho dễ đọc.
// Tên tệp trên Drive nhiều cuốn bị mất dấu hoặc bị cắt, sách gốc chưa có thể loại, sách nhiều tập nằm rời nhau.
// Bảng dưới đây sửa theo mã tệp Drive (không đổi khi đổi tên tệp), nên sửa tên trên Drive rồi thì bảng vẫn đúng.
// Sách mới thêm không có trong bảng: app tự đoán bộ/tập từ tên ("Tập 2. …", "… - Tập 2"), thể loại để "Khác".

export const OTHER_GENRE = 'Khác';

// mã tệp → { title, author, genre, series, vol }
const FIX = {
  // Sách để ở thư mục gốc (chưa có thể loại)
  '1HHnc0djSFu9bMG798GwE_kqizf--cDHi': { title: 'Thám Hiểm Cực Địa', author: 'Nam Phái Tam Thúc', genre: 'Kinh dị – Huyền bí' },
  '1kyNpMNB8S-oH6gZfm-tCeW_wHH9gWrLg': { title: 'Thám Tử Lừng Danh Conan Đặc Biệt', genre: 'Trinh thám' },
  '1EF_VJQsLGKshfo8dkkeF45CDwU4n45cT': { genre: 'Kinh dị – Huyền bí' },
  '1ZOgdISBz39fXR8hw13YoeOJ1McZbKdRJ': { title: 'Eragon – Cậu Bé Cưỡi Rồng', genre: 'Kỳ ảo' },
  '1Xq3-QzxGNYGPmFSGr8-Z5gta-YvzJPvN': { title: 'Legendary Moonlight Sculptor – Con Đường Đế Vương (tới chương 640)', genre: 'Kỳ ảo' },
  '1e4ZkrNzXte-O-JoHr2l1jEBMgcE7W0v0': { title: 'Đạo Mộ Bút Ký (trọn bộ)', author: 'Nam Phái Tam Thúc', genre: 'Kinh dị – Huyền bí' },
  '1fhkOLffOdDQumznWaCpkulELlA8cfrPu': { genre: 'Kinh dị – Huyền bí' },
  // Thám tử Kỳ Phát – Phạm Cao Củng
  '1a2YptwXF4uyVatnj1kXS5aeO1mlzd25A': { title: 'Đám Cưới Kỳ Phát', series: 'Thám Tử Kỳ Phát', vol: 1 },
  '1ZslNeoHRYOUMBsF8LUsCa-un-38FmQIY': { title: 'Nhà Sư Thọt', series: 'Thám Tử Kỳ Phát', vol: 2 },
  '1jaPGTvXgqIOVx6oh_GKiIllspkjoPJbt': { title: 'Chiếc Tất Nhuộm Bùn', series: 'Thám Tử Kỳ Phát', vol: 3 },
  '1gGUuxBmdV6E3xJblwwji-vtDp5f6SYnL': { title: 'Vết Tay Trên Trần', series: 'Thám Tử Kỳ Phát', vol: 4 },
  '1lhBgip_PwIVMN8ZokSa1_E3ieIPNkZ4I': { title: 'Kỳ Phát Giết Người', series: 'Thám Tử Kỳ Phát', vol: 5 },
  '1u6NRjSPtMx7OuFVD-DZaWiV23spaLaFD': { title: 'Vụ Án Mạng Thứ Sáu', series: 'Thám Tử Kỳ Phát', vol: 6 },
  // Trinh thám
  '1kG0jLpV9EiBwu0O3mMJvgmJit-PGDdhW': { title: 'Cái Chết Được Báo Trước' },
  '1g-s-f61Rf69lfEc09AR_75nD7KPowK5N': { title: 'Án Mạng Ở Nhà Mục Vụ' },
  '1WMfVQLNsySFgQu9ZQrrbE_OzUKN9pSG8': { title: 'Cái Chết Của Bà McGinty' },
  '1rkOqB2wrScNbuz_u0b4NR-mzFf_HutHs': { title: 'Tên Sát Nhân Mercedes' },
  '1REj3JKb-R0f1XJ8AiKNXUqMWA1OIP3Q5': { title: 'Điện Thoại Di Động' },
  '12NyS8XxiHsnNYaBD9Zxx__xUP4OXhXl4': { title: 'Kẻ Tầm Xương' },
  '1iMIXlxZ9Y1LrL5hsH1AGYxGeym_g9phO': { title: 'Ánh Sáng Thành Phố', author: 'Lôi Mễ' },
  '1KHlLKq4uFrIpR-ofmtQ-XdX1HN-0tQ7v': { title: 'Án Mạng Đường Nhà Xác' },
  // Tiên hiệp
  '1J91ytdsCZfeaSI7w6w0Z8Asvcfpxw3W6': { title: 'Đại Kiếp Chủ', author: 'Hắc Sơn Lão Quỷ' },
  '1BJiF_NM_a4rHBAWk-BlOrcaPKJqvBkAs': { title: 'Lược Thiên Ký', author: 'Hắc Sơn Lão Quỷ' },
  '1nF23c66mgXRWl8vL2ZtG6Xonr2rt3h2D': { title: 'Nhất Niệm Vĩnh Hằng', author: 'Nhĩ Căn' },
  '1ZbrIDZo2bZl2-bETK2AxyxG8RqK-7oXr': { title: 'Tam Thốn Nhân Gian', author: 'Nhĩ Căn' },
  '1qbonzlwQgd4D-tcsZLSX0B5EqWIAZiUz': { title: 'Tam Thốn Nhân Gian (bản ngắn)', author: 'Nhĩ Căn' },
  '1qTzJAVaG7khoNYsKn2ToMHWUmxBrjQm1': { title: 'Thế Giới Hoàn Mỹ', author: 'Thần Đông' },
  '12jxF0xfgX2KpVdO1tv_2XqR2Fc7fXqIC': { title: 'Ta Có Một Thân Bị Động Kỹ (AI dịch)' },
  '1ZfokFK3O1KUoI53OEZPhl28bINlzsTop': { title: 'Mục Thần Ký', author: 'Trạch Trư' },
  '1jerqxKxObw-FU7zmQ3_ePb7DaIU0JtEC': { title: 'Lục Tiểu Phụng', author: 'Cổ Long' },
  // Bản trùng hoàn toàn với 1F-KYPAFdtIdYVZ9hjeyN_h_pD64ETLUr: ẩn đi
  '1hH_0Ekvj2yrNd9ZRJ-VO5bebVIUpQ6Uy': { hide: true }
};

// "Tập 2. Tên", "Tên - Tập 2", "Tên (Tập 2)" → { series, vol, title }
export function guessSeries(title) {
  const t = String(title || '').trim();
  let m = t.match(/^(?:Tập|Quyển|Tap|Quyen)\s*(\d+)\s*[.:\-–]\s*(.+)$/i);
  if (m) return { vol: +m[1], title: m[2].trim() };
  m = t.match(/^(.+?)\s*[-–(]\s*(?:Tập|Quyển|Tap|Quyen)\s*(\d+)\)?$/i);
  if (m) return { series: m[1].trim(), vol: +m[2], title: m[1].trim() };
  return null;
}

/** Trả về bản đã sửa của một mục kho sách (không đổi đối tượng gốc). null = ẩn. */
export function fixItem(it) {
  if (!it) return it;
  const f = FIX[it.id] || {};
  if (f.hide) return null;
  const out = { ...it };
  for (const k of ['title', 'author', 'genre', 'series', 'vol']) if (f[k] != null) out[k] = f[k];
  if (!out.series) {
    const g = guessSeries(out.title);
    if (g?.vol) { out.vol = g.vol; out.series = g.series || out.sub || out.author || ''; out.title = g.title; }
    if (!out.series) { delete out.series; delete out.vol; }
  }
  if (!out.genre) out.genre = OTHER_GENRE;
  return out;
}
