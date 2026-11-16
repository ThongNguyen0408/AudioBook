// Chỉnh dự án android/ do Capacitor sinh ra:
//  1) Ký APK bằng khoá cố định keystore/debug.keystore.
//     Nếu không, mỗi lần build trên GitHub dùng một khoá khác, Android sẽ không cho
//     cài đè bản mới (phải gỡ app, mất hết sách đã thêm).
//  2) Không nén file .so để mô hình giọng nạp nhanh hơn.
// Chạy nhiều lần cũng không sao: đã chỉnh rồi thì bỏ qua.
import fs from 'node:fs';

const file = 'android/app/build.gradle';
let g = fs.readFileSync(file, 'utf8');
const MARK = '// doc-ho-patch';

if (!g.includes(MARK)) {
  g = g.replace(/android\s*\{/, `android {
    ${MARK}
    signingConfigs {
        debug {
            storeFile file('../../keystore/debug.keystore')
            storePassword 'android'
            keyAlias 'androiddebugkey'
            keyPassword 'android'
        }
    }
    packagingOptions {
        jniLibs { useLegacyPackaging = false }
    }
    defaultConfig {
        // Chỉ đóng gói thư viện cho các kiến trúc đã tải (mặc định: điện thoại ARM)
        ndk { abiFilters ${(process.env.SHERPA_ABIS || 'arm64-v8a armeabi-v7a').trim().split(/\s+/).map(a => `'${a}'`).join(', ')} }
    }`);
  fs.writeFileSync(file, g);
  console.log('Đã chỉnh', file);
} else {
  console.log(file, 'đã được chỉnh trước đó.');
}

// 3) Số phiên bản: versionName lấy từ package.json, versionCode là số bản dựng của GitHub
//    (luôn tăng, nên bản mới cài đè được lên bản cũ). Build ở máy riêng thì tính từ số phiên bản.
{
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  const [ma, mi, pa] = pkg.version.split('.').map(n => parseInt(n, 10) || 0);
  // Cộng 1000 để luôn lớn hơn mọi bản đã phát hành trước khi có số phiên bản (versionCode 1)
  const code = 1000 + (+process.env.GITHUB_RUN_NUMBER || ma * 10000 + mi * 100 + pa);
  let s = fs.readFileSync(file, 'utf8');
  s = s.replace(/versionCode\s+\d+/, `versionCode ${code}`).replace(/versionName\s+"[^"]*"/, `versionName "${pkg.version}"`);
  fs.writeFileSync(file, s);
  console.log(`Phiên bản Android: ${pkg.version} (versionCode ${code})`);
}

// 4) Tên app hiện dưới biểu tượng: lấy theo capacitor.config.json (phòng khi android/ được tạo từ trước khi đổi tên)
{
  const name = JSON.parse(fs.readFileSync('capacitor.config.json', 'utf8')).appName;
  const sx = 'android/app/src/main/res/values/strings.xml';
  if (fs.existsSync(sx)) {
    const s = fs.readFileSync(sx, 'utf8')
      .replace(/(<string name="app_name">)[^<]*(<\/string>)/, `$1${name}$2`)
      .replace(/(<string name="title_activity_main">)[^<]*(<\/string>)/, `$1${name}$2`);
    fs.writeFileSync(sx, s);
  }
}

// 5) Nhận "Chia sẻ" từ app khác (Chrome, Zalo…): đường link hoặc đoạn chữ sẽ vào hàng "Nghe sau"
{
  const mf = 'android/app/src/main/AndroidManifest.xml';
  if (fs.existsSync(mf)) {
    let m = fs.readFileSync(mf, 'utf8');
    if (!m.includes('android.intent.action.SEND')) {
      const filter = `
            <intent-filter>
                <action android:name="android.intent.action.SEND" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="text/plain" />
            </intent-filter>`;
      // Đặt ngay sau intent-filter MAIN/LAUNCHER của MainActivity
      m = m.replace(/(<category android:name="android\.intent\.category\.LAUNCHER"\s*\/>\s*<\/intent-filter>)/, `$1${filter}`);
      if (!m.includes('android.intent.action.SEND')) { console.error('Không thêm được mục nhận Chia sẻ vào', mf); process.exit(1); }
      fs.writeFileSync(mf, m);
      console.log('Đã thêm mục nhận Chia sẻ vào', mf);
    }
  }
}

// Kiểm tra plugin đã được Capacitor nhận chưa
const pj = 'android/app/src/main/assets/capacitor.plugins.json';
if (fs.existsSync(pj)) {
  const list = JSON.parse(fs.readFileSync(pj, 'utf8'));
  if (!list.some(p => /SherpaTtsPlugin/.test(p.classpath))) {
    console.error('Capacitor chưa nhận plugin SherpaTts. Hãy chạy lại "npm install" rồi "npx cap sync android".');
    process.exit(1);
  }
  console.log('Plugin đã đăng ký:', list.map(p => p.pkg).join(', '));
}
