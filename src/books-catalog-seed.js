// [Vùng: TÍNH NĂNG SÁCH] Danh mục sách đóng sẵn trong app (chụp từ thư mục Google Drive của kho sách).
// Nhờ danh mục này, sách trong kho hiện ngay khi mở app, kể cả lúc chưa có mạng; sách nào người dùng bấm
// "Tải về" thì mới tải tệp của sách đó. Khi có mạng, app vẫn tự dò lại thư mục để thấy sách mới thêm.
// Tệp này được tạo tự động từ danh sách tệp trên Drive (ngày 2026-11-20): đừng sửa tay từng dòng.

export const SEED_FOLDER = '1v6LOpYbq4H0oa9ucD-xaNKjYX2YhxMtY';
export const SEED_AT = 1795166545474;

// Thư mục kho sách cũ: máy nào còn trỏ vào đây sẽ được chuyển sang thư mục mới.
export const OLD_SEED_FOLDERS = ['1O6oj3is8HbZhldoeLbHL4SIHCFmceXNT'];

// Thư mục bỏ qua khi dò (không có).
export const SEED_SKIP_FOLDERS = {};

// Lối tắt (shortcut) trong thư mục gốc trỏ tới thư mục thể loại thật.
export const SEED_SHORTCUTS = {
  '1ywb87TqhtXfmlRH2CmFVfj2tqH-cUsMy': { target: '1XXf12cDOxu4TO5lM1ZyAENRCWYVaPElj', name: 'Trinh thám' },
  '1yfQIyu881rlxl1ijTrfPjNWxV0WAyG6s': { target: '1Eot5zEM9PnGl4RBEhPu2DO7z0gcgS-hU', name: 'Tiên hiệp' }
};

// [id tệp trên Drive, tên tệp, thể loại, mục con (thư mục con, vd tên tác giả), tên sách, tác giả, dịch giả, dung lượng (byte), ngày sửa]
const ROWS = [
  ["1HHnc0djSFu9bMG798GwE_kqizf--cDHi","Tham hiem cuc dia - Nam Phai Tam Thuc.epub","","","Tham hiem cuc dia","Nam Phai Tam Thuc","",473276,"2026-11-20"],
  ["1kyNpMNB8S-oH6gZfm-tCeW_wHH9gWrLg","Tham Tu Lung Danh Conan Dac Bie - Taira Takahisa.epub","","","Tham Tu Lung Danh Conan Dac Bie","Taira Takahisa","",11085342,"2026-11-20"],
  ["1EF_VJQsLGKshfo8dkkeF45CDwU4n45cT","Môn Lĩnh Quái Đàm - Thiên Hạ Bá Xướng.epub","","","Môn Lĩnh Quái Đàm","Thiên Hạ Bá Xướng","",1333103,"2026-11-20"],
  ["1ZOgdISBz39fXR8hw13YoeOJ1McZbKdRJ","Eragon - Cau Be Cuoi Rong - Christopher Paolini.epub","","","Eragon - Cau Be Cuoi Rong","Christopher Paolini","",2705800,"2026-11-20"],
  ["1Xq3-QzxGNYGPmFSGr8-Z5gta-YvzJPvN","Legendary Moonlight Sculptor - Con Duong De Vuong - Kim Tae-Hyung - Toi chuong 640.epub","","","Legendary Moonlight Sculptor - Con Duong De Vuong (tới chương 640)","Kim Tae-Hyung","",7923428,"2026-11-20"],
  ["1e4ZkrNzXte-O-JoHr2l1jEBMgcE7W0v0","Dao Mo But Ky Tron Bo - Nam Phai Tam Thuc.epub","","","Dao Mo But Ky Tron Bo","Nam Phai Tam Thuc","",3525931,"2026-11-20"],
  ["1fhkOLffOdDQumznWaCpkulELlA8cfrPu","Dân Gian Quỷ Văn Thực Lục_La Tiều Sâm_[GTĐ].epub","","","Dân Gian Quỷ Văn Thực Lục","La Tiều Sâm","",13892293,"2026-11-20"],
  ["1lhBgip_PwIVMN8ZokSa1_E3ieIPNkZ4I","Tập 5. Ky Phat Giet Nguoi - Pham Cao Cung.epub","Trinh thám","Phạm Cao Củng","Tập 5. Ky Phat Giet Nguoi","Phạm Cao Củng","",690336,"2026-11-12"],
  ["1u6NRjSPtMx7OuFVD-DZaWiV23spaLaFD","Tập 6. Vu An Mang Thu Sau - Pham Cao Cung.epub","Trinh thám","Phạm Cao Củng","Tập 6. Vu An Mang Thu Sau","Phạm Cao Củng","",401722,"2026-11-12"],
  ["1jaPGTvXgqIOVx6oh_GKiIllspkjoPJbt","Tập 3. Chiec Tat Nhuom Bun - Pham Cao Cung.epub","Trinh thám","Phạm Cao Củng","Tập 3. Chiec Tat Nhuom Bun","Phạm Cao Củng","",757225,"2026-11-12"],
  ["1gGUuxBmdV6E3xJblwwji-vtDp5f6SYnL","Tập 4. Vet Tay Tren Tran - Pham Cao Cung.epub","Trinh thám","Phạm Cao Củng","Tập 4. Vet Tay Tren Tran","Phạm Cao Củng","",671759,"2026-11-12"],
  ["1ZslNeoHRYOUMBsF8LUsCa-un-38FmQIY","Tập 2. Nha Su Thot - Pham Cao Cung.epub","Trinh thám","Phạm Cao Củng","Tập 2. Nha Su Thot","Phạm Cao Củng","",687045,"2026-11-12"],
  ["1a2YptwXF4uyVatnj1kXS5aeO1mlzd25A","Tập 1. Dam Cuoi Ky Phat - Pham Cao Cung.epub","Trinh thám","Phạm Cao Củng","Tập 1. Dam Cuoi Ky Phat","Phạm Cao Củng","",768245,"2026-11-12"],
  ["1kG0jLpV9EiBwu0O3mMJvgmJit-PGDdhW","Cai Chet Duoc Bao Truoc - Agatha Christie.epub","Trinh thám","Agatha Christie","Cai Chet Duoc Bao Truoc","Agatha Christie","",182603,"2026-10-21"],
  ["1g-s-f61Rf69lfEc09AR_75nD7KPowK5N","An Mang o Nha Muc Vu - Agatha Christie.epub","Trinh thám","Agatha Christie","An Mang o Nha Muc Vu","Agatha Christie","",1061610,"2026-10-21"],
  ["1YZy_D97oYDAFADYHCdW38snTxf3Glb7l","Bí Ẩn Ở Styles - Agatha Christie & Phan Thị Ngọc Thư (dịch).epub","Trinh thám","Agatha Christie","Bí Ẩn Ở Styles","Agatha Christie","Phan Thị Ngọc Thư",263829,"2026-10-21"],
  ["1WMfVQLNsySFgQu9ZQrrbE_OzUKN9pSG8","Cai chet cua ba Mac Ginty - Agatha Christie.epub","Trinh thám","Agatha Christie","Cai chet cua ba Mac Ginty","Agatha Christie","",245737,"2026-10-21"],
  ["1m7JvbImyBgBAt5-NPfuL5HFz12q_ssCh","Năm Chú Heo Con - Agatha Christie & Trương Trung Tín (dịch).epub","Trinh thám","Agatha Christie","Năm Chú Heo Con","Agatha Christie","",449702,"2026-11-10"],
  ["1rkOqB2wrScNbuz_u0b4NR-mzFf_HutHs","Ten Sat Nhan Mercedes Stephen King.epub","Trinh thám","Stephen King","Ten Sat Nhan Mercedes","Stephen King","",222235,"2026-10-28"],
  ["1oGh9yfnZO_Ag05JdtL5YNwQ7x7UyjTnn","Chiếc Máy Đánh Chữ Đẫm Máu Ở Vùng Núi Tuyết - Stephen King & Diệu Anh (dịch).epub","Trinh thám","Stephen King","Chiếc Máy Đánh Chữ Đẫm Máu Ở Vùng Núi Tuyết","Stephen King","Diệu Anh",3350647,"2026-11-10"],
  ["1yh2Vh6ce2Aib3aTe9qICiuxRZqAY88ny","Vụ Ám Sát Cuối Cùng - Stephen King & Huyền Thanh (dịch).epub","Trinh thám","Stephen King","Vụ Ám Sát Cuối Cùng","Stephen King","Huyền Thanh",1752302,"2026-11-10"],
  ["1BKB5vmHR8zcBiQOy_zBZi8U_hsyzE41N","Lai Xe Bu - Stephen King.epub","Trinh thám","Stephen King","Lai Xe Bu","Stephen King","",300176,"2026-11-10"],
  ["1cyUyS7XcyfxumFFN7ibRvIH0lMZMJap5","Học Viện - Stephen King & 1980 Novel (dịch).epub","Trinh thám","Stephen King","Học Viện","Stephen King","1980 Novel",1020857,"2026-11-10"],
  ["1REj3JKb-R0f1XJ8AiKNXUqMWA1OIP3Q5","Dien Thoai Di Dong - Stephen King.epub","Trinh thám","Stephen King","Dien Thoai Di Dong","Stephen King","",443138,"2026-11-10"],
  ["1l_ZZTRUsMn4J3tZ9fQnX1ErFt8Ll9Gum","Những Con Quái Vật Đội Lốt Người Trong Thị Trấn - Mitzi Szereto & An Trạch (dịch).epub","Trinh thám","","Những Con Quái Vật Đội Lốt Người Trong Thị Trấn","Mitzi Szereto","An Trạch",365504,"2026-10-28"],
  ["1tlIp8JOjaK-9GaVP-xt0Nt9frHbiMS8z","Cung Đàn Báo Oán - Yokomizo Seishi & Hoài Đan (dịch).epub","Trinh thám","","Cung Đàn Báo Oán","Yokomizo Seishi","Hoài Đan",461320,"2026-10-28"],
  ["1I1z1LDeA7M39CKauhsDAGN0CVObXHaft","Nhân Hình Quán - Yukito Ayatsuji.epub","Trinh thám","","Nhân Hình Quán","Yukito Ayatsuji","",713388,"2026-10-28"],
  ["1SkwSUkVIcSEwzZ7pvUOTYJLgxgRFJCXy","Cao Sơn Lưu Thủy - Úc Phức.epub","Trinh thám","","Cao Sơn Lưu Thủy","Úc Phức","",1455399,"2026-10-28"],
  ["12NyS8XxiHsnNYaBD9Zxx__xUP4OXhXl4","Ke Tam Xuong - Jeffery Deaver.epub","Trinh thám","","Ke Tam Xuong","Jeffery Deaver","",735829,"2026-10-28"],
  ["1tNG8K8egfmIYmO1bPYYQoNZlyTSVBUoP","Máu Đỏ Hoa Đào - Úc Phức.epub","Trinh thám","","Máu Đỏ Hoa Đào","Úc Phức","",1218790,"2026-10-28"],
  ["1WSMUl6N2f-DBd9ntG7bBGyANQtt7RVfQ","Thập Giác Quán - Yukito Ayatsuji.epub","Trinh thám","","Thập Giác Quán","Yukito Ayatsuji","",1417267,"2026-10-28"],
  ["1UNEgRhv4vdanCn1nt27JT2mmiKZq0Vqq","Thôn Tám Mộ - Yokomizo Seishi & Lê Hồng Minh (dịch).epub","Trinh thám","","Thôn Tám Mộ","Yokomizo Seishi","Lê Hồng Minh",1235159,"2026-10-28"],
  ["1wqkOFWB_YqUf2RtB7nXSgCQbv_NbDkQf","Kẻ Sát Nhân Ở Số Nhà 21 - Stanislas-André Steeman & Đinh Diệu Anh (dịch).epub","Trinh thám","","Kẻ Sát Nhân Ở Số Nhà 21","Stanislas-André Steeman","Đinh Diệu Anh",1583262,"2026-10-28"],
  ["121axf8YJWbEks_1n4Y_Fc267hRJKzgvQ","Mê Lộ Quán - Yukito Ayatsuji.epub","Trinh thám","","Mê Lộ Quán","Yukito Ayatsuji","",1350451,"2026-10-28"],
  ["13USP9ad3E1Ni2QxxDXT20VZFsB8J_nke","Thủy Xa Quán - Yukito Ayatsuji.epub","Trinh thám","","Thủy Xa Quán","Yukito Ayatsuji","",728648,"2026-10-28"],
  ["1NBuYFpqQCPEmWvvIwdFw3NDR4bFQdNS9","Vén Mây Thấy Trời - Úc Phức.epub","Trinh thám","","Vén Mây Thấy Trời","Úc Phức","",1409894,"2026-10-28"],
  ["1iMIXlxZ9Y1LrL5hsH1AGYxGeym_g9phO","Anh Sang Thanh Pho - Loi Me.epub","Trinh thám","","Anh Sang Thanh Pho","Loi Me","",640571,"2026-11-10"],
  ["1KHlLKq4uFrIpR-ofmtQ-XdX1HN-0tQ7v","An Mang Duong Nha Xac - Edgar Allan Poe.epub","Trinh thám","","An Mang Duong Nha Xac","Edgar Allan Poe","",404807,"2026-11-10"],
  ["1nwCZ77ekpo2XNGQ7zC90_1TA_slX5tnQ","Dạ Thoại - Ninh Hàng Nhất.epub","Trinh thám","","Dạ Thoại","Ninh Hàng Nhất","",610094,"2026-11-10"],
  ["1zGAD5kDLPPxhN575Y0NHc_Fe1e6nP7Ut","Đảo Ngục Môn - Yokomizo Seishi.epub","Trinh thám","","Đảo Ngục Môn","Yokomizo Seishi","",698271,"2026-11-10"],
  ["1EwHuRCrPDH1mmyuD3MkuD9ICL9SrBsGR","Hung Trạch - Tập 1 - Hồ Diên Vân & Tứ Huỳnh (dịch).epub","Trinh thám","","Hung Trạch - Tập 1","Hồ Diên Vân","Tứ Huỳnh",1506243,"2026-11-10"],
  ["1r9FdRiqpQk9Y4D_b-QasDIUbbcVa72m0","Những Kỳ Án Nổi Tiếng Chưa Có Lời Giải - Hà Mạt Bì & Losedow (dịch).epub","Trinh thám","","Những Kỳ Án Nổi Tiếng Chưa Có Lời Giải","Hà Mạt Bì","Losedow",348073,"2026-11-10"],
  ["1D71FNvC5R2D-Ofnk33plRhGvnMEhR9sS","Chú Hề Trong Ngôi Nhà Chữ Thập - Higashino Keigo - GTĐ.epub","Trinh thám","","Chú Hề Trong Ngôi Nhà Chữ Thập","Higashino Keigo","",884135,"2026-11-10"],
  ["1k6ocBiMrpa_9ckN9-otqJ1o0wTjRQNxc","Tu Chân Liêu Thiên Quần - Thánh Kỵ Sĩ Truyền Thuyết.epub","Tiên hiệp","","Tu Chân Liêu Thiên Quần","Thánh Kỵ Sĩ Truyền Thuyết","",15809582,"2026-11-09"],
  ["1v_3oSGgNvJsPGbfNObP4w_XLG4GK_tlf","Kiếm Lai - Phong Hỏa Hí Chư Hầu.epub","Tiên hiệp","","Kiếm Lai","Phong Hỏa Hí Chư Hầu","",23509106,"2026-11-12"],
  ["1F-KYPAFdtIdYVZ9hjeyN_h_pD64ETLUr","Ngã Dục Phong Thiên - Nhĩ Căn.epub","Tiên hiệp","","Ngã Dục Phong Thiên","Nhĩ Căn","",15656416,"2026-10-28"],
  ["1J91ytdsCZfeaSI7w6w0Z8Asvcfpxw3W6","Dai Kiep Chu Hac Son Lao Quy.epub","Tiên hiệp","","Dai Kiep Chu","Hac Son Lao Quy","",6082800,"2026-10-28"],
  ["1sKc5BA2mzYDQVqaVxHYjXtTvnN8Fiz6U","Đại Phụng Đả Canh Nhân - Mại Báo Tiểu Lang Quân.epub","Tiên hiệp","","Đại Phụng Đả Canh Nhân","Mại Báo Tiểu Lang Quân","",9004125,"2026-10-28"],
  ["1BJiF_NM_a4rHBAWk-BlOrcaPKJqvBkAs","Luoc Thien Ky - Hac Son Lao Quy.epub","Tiên hiệp","","Luoc Thien Ky","Hac Son Lao Quy","",8084478,"2026-10-28"],
  ["1nF23c66mgXRWl8vL2ZtG6Xonr2rt3h2D","Nhat Niem Vinh Hang - Nhi Can.epub","Tiên hiệp","","Nhat Niem Vinh Hang","Nhi Can","",7030529,"2026-10-28"],
  ["1ZbrIDZo2bZl2-bETK2AxyxG8RqK-7oXr","Tam Thon Nhan Gian - Nhi Can.epub","Tiên hiệp","","Tam Thon Nhan Gian","Nhi Can","",5646864,"2026-10-28"],
  ["1PeQ5Rgub_cgDcnDH7WGu7X0M__2wruOd","Thiên Đạo Đồ Thư Quán - Hoành Tảo Thiên Nhai.epub","Tiên hiệp","","Thiên Đạo Đồ Thư Quán","Hoành Tảo Thiên Nhai","",12046831,"2026-10-28"],
  ["1_3b-mLoqcP7cCaI4wdnDccKUCCgspjmV","Thánh Khư - Thần Đông.epub","Tiên hiệp","","Thánh Khư","Thần Đông","",12528195,"2026-10-28"],
  ["1qTzJAVaG7khoNYsKn2ToMHWUmxBrjQm1","The Gioi Hoan My - Than Dong.epub","Tiên hiệp","","The Gioi Hoan My","Than Dong","",13041952,"2026-10-28"],
  ["1-eUvrSTjjlq0txKfWXx04D1O_ThTWNTd","Tiên Nghịch - Nhĩ Căn.epub","Tiên hiệp","","Tiên Nghịch","Nhĩ Căn","",11876286,"2026-10-28"],
  ["13xpIiDOknxLEjl7BfCyxQrm97caqchaz","Ta Có Một Thế Giới Tu Tiên - Thuần Cửu Liên Bảo Đăng.epub","Tiên hiệp","","Ta Có Một Thế Giới Tu Tiên","Thuần Cửu Liên Bảo Đăng","",12577521,"2026-10-28"],
  ["1hH_0Ekvj2yrNd9ZRJ-VO5bebVIUpQ6Uy","Ngã Dục Phong Thiên - Nhĩ Căn.epub","Tiên hiệp","","Ngã Dục Phong Thiên","Nhĩ Căn","",15656416,"2026-11-10"],
  ["1Jc6_fhsO5vB5CLhyUsSdUoRi75QuGya-","Phàm Nhân Tu Tiên - Vong Ngữ.epub","Tiên hiệp","","Phàm Nhân Tu Tiên","Vong Ngữ","",13896775,"2026-11-10"],
  ["12jxF0xfgX2KpVdO1tv_2XqR2Fc7fXqIC","Ta Co Mot Than Bi Dong Ky (AI Dich) - Ngao Da Cat Tan Qua.epub","Tiên hiệp","","Ta Co Mot Than Bi Dong Ky (AI Dich)","Ngao Da Cat Tan Qua","",10001059,"2026-11-10"],
  ["1ZfokFK3O1KUoI53OEZPhl28bINlzsTop","Muc Than Ky - Thach Tru.epub","Tiên hiệp","","Muc Than Ky","Thach Tru","",9089094,"2026-11-10"],
  ["1qbonzlwQgd4D-tcsZLSX0B5EqWIAZiUz","Tam Thon Nhan Gian - Nhi Can.epub","Tiên hiệp","","Tam Thon Nhan Gian","Nhi Can","",3539075,"2026-11-10"],
  ["1OrRR73TU-V1Fla4DTP_cMkKp9Y6qdJes","Miêu Cương Cổ Sự - Nam Vô Ca Sa Lý Khoa Phật.epub","Tiên hiệp","","Miêu Cương Cổ Sự","Nam Vô Ca Sa Lý Khoa Phật","",17120490,"2026-11-10"],
  ["1jerqxKxObw-FU7zmQ3_ePb7DaIU0JtEC","Luc Tieu Phung - Co Long.epub","Tiên hiệp","","Luc Tieu Phung","Co Long","",1531365,"2026-11-10"],
  ["13sjZiIr8DxnUQsW9RL5vnD1DIeXHYx_J","Kiếm Lai - Phong Hỏa Hí Chư Hầu & fishscreen (dịch).epub","Tiên hiệp","","Kiếm Lai (bản dịch fishscreen)","Phong Hỏa Hí Chư Hầu","fishscreen",6827011,"2026-11-10"]
];

export const SEED_ITEMS = ROWS.map(([id, fileName, genre, sub, title, author, translator, size, modified]) => {
  const ext = (fileName.match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase() || 'epub';
  return { id, fileName, ext, format: ext.toUpperCase(), genre, sub, title, author, translator, size, modified };
});
