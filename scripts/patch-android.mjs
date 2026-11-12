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
        // Chỉ đóng gói thư viện cho điện thoại ARM (sherpa-onnx chỉ có bản ARM trong dự án này)
        ndk { abiFilters 'arm64-v8a', 'armeabi-v7a' }
    }`);
  fs.writeFileSync(file, g);
  console.log('Đã chỉnh', file);
} else {
  console.log(file, 'đã được chỉnh trước đó.');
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
