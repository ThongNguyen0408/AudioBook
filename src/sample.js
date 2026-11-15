import { makeBook } from './parsers.js';

// Cuốn sách mẫu được thêm vào lần đầu mở app.
export function sampleBook() {
  return makeBook({
    title: 'Hướng dẫn nhanh & truyện ngắn mẫu', author: 'AudioBook', format: 'MẪU', sample: true,
    chapters: [
      { title: 'Cách dùng AudioBook', paras: [
        'Chào bạn. Đây là cuốn sách mẫu để bạn thử nghe trước khi thêm sách của mình.',
        'Bấm nút tròn ở dưới cùng để bắt đầu nghe. Câu đang đọc sẽ được tô vàng, và trang tự cuộn theo.',
        'Muốn nghe từ đoạn nào, bạn chỉ cần chạm vào câu đó. Ứng dụng sẽ đọc tiếp từ chỗ bạn chạm.',
        'Nút “1×” dùng để đổi tốc độ. Mỗi lần bấm sẽ nhanh thêm một nấc, tới 2× thì quay về 0,75×.',
        'Nút hẹn giờ có hình mặt trăng. Bạn có thể cho ứng dụng tự dừng sau mười lăm, ba mươi, bốn mươi lăm, sáu mươi phút, hoặc khi hết phần đang nghe.',
        'Vào phần cài đặt ở góc trên bên phải để tải giọng đọc AI tiếng Việt. Giọng được lưu trong máy, nên sau khi tải xong thì nghe không cần mạng.',
        'Bạn có thể tắt màn hình hoặc chuyển sang app khác, ứng dụng vẫn đọc tiếp. Nút điều khiển nằm trên thanh thông báo và màn hình khoá.',
        'Để thêm sách, quay lại tủ sách và bấm “Thêm sách”. Ứng dụng đọc được EPUB, PDF có chữ, Word dạng DOCX, và tệp văn bản TXT.'
      ] },
      { title: 'Người gác đèn và con mèo xám', paras: [
        'Ở mũi đất cuối cùng của làng chài có một ngọn hải đăng cũ, sơn trắng đã ngả màu muối.',
        'Ông Tư gác đèn ở đó đã hơn ba mươi năm. Mỗi chiều, ông leo một trăm mười hai bậc thang xoắn, lau kính, châm dầu, rồi ngồi đợi trời tối.',
        'Một đêm mưa gió, có con mèo xám ướt sũng nằm co ro trước cửa. Ông bế nó vào, lau khô bằng chiếc khăn cũ, cho nó ăn nửa con cá nướng.',
        'Từ hôm đó, con mèo không đi nữa. Nó theo ông lên từng bậc thang, ngồi bên cửa kính, đôi mắt vàng nhìn ra biển như cũng đang canh chừng.',
        'Ông đặt tên nó là Khói, vì bộ lông xám của nó giống làn khói bốc lên từ bếp những buổi sáng sương mù.',
        'Có những đêm sóng lớn, ông Tư mệt, thiếp đi bên bàn. Khói sẽ cào nhẹ vào tay ông mỗi khi ngọn đèn bắt đầu lụi, như thể nó hiểu ánh sáng ấy quan trọng thế nào với những con thuyền ngoài kia.',
        'Người trong làng bảo nhau rằng ngọn hải đăng giờ có hai người gác. Một người già, và một người rất nhỏ.',
        'Và suốt những năm sau đó, chưa có đêm nào ngọn đèn ở mũi đất tắt trước bình minh.'
      ] }
    ]
  });
}
