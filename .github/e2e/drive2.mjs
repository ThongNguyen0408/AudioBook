// TẠM THỜI: sau khi khởi động lại app, giọng VIVOS mất tệp .ok (giống bản cài lỗi cũ) → phải "Sửa giọng" được mà không tải lại.
const list = await (await fetch('http://127.0.0.1:9222/json')).json();
const page = list.find(t => t.type === 'page') || list[0];
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r));
let id = 0; const wait = {};
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && wait[m.id]) { wait[m.id](m); delete wait[m.id]; } });
const send = (method, params) => new Promise(r => { const i = ++id; wait[i] = r; ws.send(JSON.stringify({ id: i, method, params })); });
async function ev(label, expr) {
  const t = Date.now();
  const m = await send('Runtime.evaluate', { expression: `(async()=>{${expr}})()`, awaitPromise: true, returnByValue: true });
  console.log(`== ${label} (${Date.now() - t} ms):`, JSON.stringify(m.result?.result?.value ?? m.result?.exceptionDetails ?? m));
}
await ev('listVoices (sau khi xoá .ok)', `const r = await Capacitor.Plugins.SherpaTts.listVoices(); return [r.current, r.voices.map(v => [v.id, v.installed, v.repairable])];`);
await ev('sửa giọng VIVOS', `const S = Capacitor.Plugins.SherpaTts; const ev = []; const h = await S.addListener('downloadProgress', e => ev.push(e.received)); try { await S.downloadVoice({ id: 'vits-piper-vi_VN-vivos-x_low' }); h.remove(); return ['OK', ev.length, ev.slice(0, 5)]; } catch (e) { return 'LỖI: ' + e.message; }`);
await ev('đọc bằng VAIS sau khởi động lại', `
  const S = Capacitor.Plugins.SherpaTts; const errs = []; await S.addListener('error', e => errs.push(e.message));
  await S.setOptions({ voice: 'vits-piper-vi_VN-vais1000-medium', speaker: 0, rate: 1 });
  await S.loadBook({ bookId: 'e2e2', bookTitle: 'Thử', author: '', chapters: [{ title: 'Một', sentences: ['Thành phố Hồ Chí Minh.', 'Hết.'] }] });
  await S.play({ ch: 0, idx: 0 });
  const t0 = Date.now(); while (Date.now() - t0 < 30000) { const st = await S.getState(); if (!st.playing && Date.now() - t0 > 2000) break; await new Promise(r => setTimeout(r, 500)); }
  return { took: Date.now() - t0, st: await S.getState(), errs };`);
ws.close();
