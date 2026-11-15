// Đóng gói phần giao diện vào thư mục www/ (Capacitor sẽ chép www/ vào app Android).
//   node build.mjs          → build một lần
//   node build.mjs --serve  → build + chạy thử ở http://localhost:8000 (tự build lại khi sửa code)

import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const out = 'www';
const serve = process.argv.includes('--serve');

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'vendor'), { recursive: true });

// Trang và mọi file CSS trong src/ chép nguyên (mỗi vùng có thể có file CSS riêng)
const staticFiles = () => fs.readdirSync('src').filter(f => f === 'index.html' || f.endsWith('.css'));
for (const f of staticFiles()) fs.copyFileSync(path.join('src', f), path.join(out, f));

// Thư viện đọc tệp: chép bản dựng sẵn để app chạy được khi không có mạng
const vendor = {
  'jszip.min.js': 'node_modules/jszip/dist/jszip.min.js',
  'pdf.min.js': 'node_modules/pdfjs-dist/build/pdf.min.js',
  'pdf.worker.min.js': 'node_modules/pdfjs-dist/build/pdf.worker.min.js',
  'mammoth.browser.min.js': 'node_modules/mammoth/mammoth.browser.min.js'
};
for (const [name, from] of Object.entries(vendor)) {
  if (!fs.existsSync(from)) { console.error(`Thiếu ${from}. Hãy chạy "npm install" trước.`); process.exit(1); }
  fs.copyFileSync(from, path.join(out, 'vendor', name));
}

// Số phiên bản lấy từ package.json; số bản dựng do GitHub Actions cấp (tăng dần mỗi lần build).
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const buildNo = process.env.GITHUB_RUN_NUMBER || '';

const options = {
  entryPoints: ['src/main.js'],
  define: { __APP_VERSION__: JSON.stringify(pkg.version), __APP_BUILD__: JSON.stringify(buildNo) },
  bundle: true,
  format: 'iife',
  target: 'es2020',
  outfile: path.join(out, 'app.js'),
  sourcemap: true,
  logLevel: 'info'
};

if (serve) {
  // Khi chạy thử, sửa file trong src/ rồi tải lại trang là thấy thay đổi
  const ctx = await esbuild.context(options);
  await ctx.watch();
  const copyStatic = () => { for (const f of staticFiles()) fs.copyFileSync(path.join('src', f), path.join(out, f)); };
  fs.watch('src', (_, f) => { if (f === 'index.html' || f?.endsWith('.css')) copyStatic(); });
  const { port } = await ctx.serve({ servedir: out, port: 8000 });
  console.log(`\nMở http://localhost:${port} để chạy thử. Bấm Ctrl+C để dừng.`);
} else {
  await esbuild.build(options);
}
