// [Vùng: TÍNH NĂNG SÁCH] Kho sách giả lập để thử giao diện trên trình duyệt (mở trang với ?mock-catalog).
// Trả về HTML giống trang embeddedfolderview của Google Drive và tệp TXT nhỏ khi bấm tải.

const entry = (id, title, folder = false, mime = 'application/epub+zip') =>
  `<div class="flip-entry" id="entry-${id}" tabindex="0" role="link"><div class="flip-entry-info">` +
  `<a href="https://drive.google.com/${folder ? 'drive/folders/' + id : 'file/d/' + id + '/view?usp=drive_web'}" target="_blank">` +
  `<div class="flip-entry-list-icon"><img src="https://drive-thirdparty.googleusercontent.com/16/type/${folder ? 'application/vnd.google-apps.folder' : mime}"></div>` +
  `<div class="flip-entry-title">${title}</div><div class="flip-entry-last-modified"><div>12 thg 3</div></div></a></div></div>`;
const page = (title, entries) => `<!DOCTYPE html><html><head><title>${title} - Google Drive</title></head><body><div class="flip-view-list"><div class="flip-entries">${entries.join('')}</div></div></body></html>`;

const FOLDERS = {
  root: page('Kho sách (giả lập)', [
    entry('mockFolderTienHiep01', 'Tiên hiệp', true),
    entry('mockFolderTrinhTham1', 'Trinh thám', true),
    entry('mockFileMatBiec00001', 'Nguyễn Nhật Ánh - Mắt Biếc.txt', false, 'text/plain'),
    entry('mockFileNhaGiaKim001', 'Nhà Giả Kim - Paulo Coelho (Dịch: Lê Chu Cầu).txt', false, 'text/plain'),
    entry('mockFileAnhBia000001', 'anh-bia.jpg', false, 'image/jpeg')
  ]),
  mockFolderTienHiep01: page('Tiên hiệp', [
    entry('mockFilePhamNhan0001', 'Phàm Nhân Tu Tiên - Vong Ngữ.txt', false, 'text/plain'),
    entry('mockFileKiemLai00001', 'Kiếm Lai - Phong Hỏa Hí Chư Hầu.txt', false, 'text/plain')
  ]),
  mockFolderTrinhTham1: page('Trinh thám', [
    entry('mockFileSherlock0001', 'Arthur Conan Doyle - Sherlock Holmes toàn tập.txt', false, 'text/plain')
  ])
};
const SIZES = { mockFileMatBiec00001: 2516582, mockFileNhaGiaKim001: 812000, mockFilePhamNhan0001: 14200000, mockFileKiemLai00001: 9800000, mockFileSherlock0001: 3100000 };

const wait = ms => new Promise(r => setTimeout(r, ms));
const b64 = s => btoa(String.fromCharCode(...new TextEncoder().encode(s)));

export const mockHttp = {
  async get(url, responseType) {
    await wait(300);
    const q = new URL(url).searchParams;
    const id = q.get('id');
    if (url.includes('embeddedfolderview')) {
      const key = FOLDERS[id] ? id : 'root';
      return { status: 200, url, headers: { 'content-type': 'text/html' }, data: FOLDERS[key] };
    }
    if (responseType === 'arraybuffer') {
      await wait(900);
      const text = `Chương 1\n\nĐây là sách giả lập (${id}) để thử chức năng tải từ kho sách online.\n\nCâu thứ hai. Câu thứ ba.\n\nChương 2\n\nHết.`;
      return { status: 200, url, headers: { 'content-type': 'application/octet-stream' }, data: b64(text) };
    }
    return { status: 404, url, headers: {}, data: '' };
  },
  async head(url) {
    await wait(100);
    const id = new URL(url).searchParams.get('id');
    return { status: 200, url, headers: { 'Content-Length': String(SIZES[id] || 0) }, data: '' };
  }
};
