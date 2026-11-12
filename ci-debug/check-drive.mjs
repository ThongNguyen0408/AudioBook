// Kiểm tra trên máy chủ GitHub: đọc danh sách thư mục Drive thật + đọc thử file Kindle thật.
import { JSDOM } from 'jsdom';
const dom = new JSDOM('');
globalThis.DOMParser = dom.window.DOMParser;
const D = await import('../src/books-drive.js');
const ROOT = '1O6oj3is8HbZhldoeLbHL4SIHCFmceXNT';

async function folder(id) {
  const r = await fetch(D.folderViewUrl(id), { redirect: 'follow' });
  const html = await r.text();
  return { kind: D.pageKind(html, r.url), status: r.status, url: r.url, ...D.parseFolderHtml(html), html };
}
const root = await folder(ROOT);
console.log('ROOT', root.kind, root.status, 'files', root.files.length, 'folders', root.folders.map(f => f.name));
if (!root.folders.length && !root.files.length) console.log(root.html.slice(0, 3000));
let total = 0;
for (const f of []) {
  const s = await folder(f.id);
  console.log(`\n## ${f.name}: kind=${s.kind} files=${s.files.length} sub=${s.folders.map(x => x.name).join(', ')}`);
  for (const x of s.files.slice(0, 50)) {
    const n = D.parseBookName(x.name, 'title-author');
    console.log(`  [${D.fileExt(x.name, x.mime)}] ${x.name}  =>  ${n.title} | ${n.author} | ${n.translator}  (${x.id})`);
  }
  total += s.files.length;
  for (const g of s.folders) { const t = await folder(g.id); console.log(`  -- ${g.name}: files=${t.files.length}`, t.files.slice(0, 3).map(x => x.name)); }
}
console.log('\nTOTAL top-level files', total);

// Tải thử: HEAD lấy dung lượng, GET 1 file nhỏ
const small = '1l_ZZTRUsMn4J3tZ9fQnX1ErFt8Ll9Gum';
const h = await fetch(D.downloadUrl(small), { method: 'HEAD', redirect: 'follow' });
console.log('\nHEAD', h.status, h.headers.get('content-length'), h.headers.get('content-type'));
const g = await fetch(D.downloadUrl(small), { redirect: 'follow' });
const b = new Uint8Array(await g.arrayBuffer());
console.log('GET', g.status, b.length, 'magic', String.fromCharCode(b[0], b[1]));

// File Kindle thật
const P = await import('../src/parsers.js');
const ALL = [['1PctLp7z1BPYiHm1ZWCWJk4ULS_e9_J8b', 'Yêu Thần Ký.mobi'], ['12pVkhceV1RHZpbQPzTg43NvJNSIPs-ws', 'Tu Chan.prc'], ['1aTdJVWHb1n9M6mF_yznsZ1ZJhg2IYqfw', 'Lang Thien.prc'], ['14FJA8Ff-xFYvBQVUvExLw5Nqxw8L2_do', 'Than Khong.prc']];
const only = process.env.ONLY ? ALL.filter(x => x[1].startsWith(process.env.ONLY)) : ALL;
for (const [id, name] of only) {
  try {
    const r = await fetch(D.downloadUrl(id), { redirect: 'follow' });
    let buf = await r.arrayBuffer();
    const head = new TextDecoder().decode(new Uint8Array(buf).subarray(0, 200));
    if (/<html/i.test(head)) { console.log(name, 'got HTML (confirm page?)', head.slice(0, 200)); const u = D.confirmUrlFromHtml(new TextDecoder().decode(buf)); console.log('confirm url', u); if (u) buf = await (await fetch(u)).arrayBuffer(); }
    const t0 = Date.now();
    const book = await P.parseMobi(buf, name);
    const paras = book.chapters.reduce((a, c) => a + c.paras.length, 0);
    const txt = book.chapters.flatMap(c => c.paras).join(' '); console.log('  FFFD count', (txt.match(/\uFFFD/g) || []).length, 'chars', txt.length, 'heads', book.chapters.slice(0, 40).map(c => c.title.slice(0, 14)).join(' / '));
    console.log(`\nMOBI ${name}: ${buf.byteLength} bytes, ${Date.now() - t0} ms, title="${book.title}" author="${book.author}" chapters=${book.chapters.length} paras=${paras}`);
    console.log('  chapters:', book.chapters.slice(0, 6).map(c => c.title).join(' / '));
    console.log('  sample:', book.chapters[0]?.paras.slice(0, 3).join(' ⏎ ').slice(0, 400));
    const mid = book.chapters[Math.floor(book.chapters.length / 2)];
    console.log('  middle:', mid?.title, '::', mid?.paras.slice(0, 2).join(' ⏎ ').slice(0, 300));
  } catch (e) { console.log('MOBI FAIL', name, e.stack); }
}
