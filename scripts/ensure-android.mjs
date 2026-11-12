// Tạo thư mục android/ (dự án Android Studio) nếu chưa có.
// Thư mục này do Capacitor sinh ra; code Kotlin của mình nằm trong plugins/sherpa-tts nên không bị mất khi tạo lại.
import fs from 'node:fs';
import { execSync } from 'node:child_process';

if (!fs.existsSync('android')) {
  console.log('Chưa có thư mục android/, đang tạo bằng "npx cap add android"…');
  execSync('npx cap add android', { stdio: 'inherit' });
}
