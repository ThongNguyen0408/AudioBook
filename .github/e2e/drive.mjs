// TẠM THỜI: gọi plugin SherpaTts trong app qua Chrome DevTools Protocol (WebSocket có sẵn trong Node 22).
const list = await (await fetch('http://127.0.0.1:9222/json')).json();
const page = list.find(t => t.type === 'page') || list[0];
console.log('target', page.url);
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r));
let id = 0; const wait = {};
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && wait[m.id]) { wait[m.id](m); delete wait[m.id]; } });
const send = (method, params) => new Promise(r => { const i = ++id; wait[i] = r; ws.send(JSON.stringify({ id: i, method, params })); });
async function ev(label, expr) {
  const t = Date.now();
  const m = await send('Runtime.evaluate', { expression: `(async()=>{${expr}})()`, awaitPromise: true, returnByValue: true });
  console.log(`== ${label} (${Date.now() - t} ms):`, JSON.stringify(m.result?.result?.value ?? m.result?.exceptionDetails ?? m, null, 1).slice(0, 3000));
}
await ev('setup', `
  const S = Capacitor.Plugins.SherpaTts; window.__ev = [];
  for (const n of ['error','state','progress','downloadProgress']) S.addListener(n, e => { if (n !== 'downloadProgress' || e.total < 0) window.__ev.push([n, e]); });
  return Object.keys(Capacitor.Plugins);`);
await ev('listVoices', `return await Capacitor.Plugins.SherpaTts.listVoices();`);
for (const id of ['vits-piper-vi_VN-vivos-x_low', 'vits-piper-vi_VN-vais1000-medium']) {
  await ev('download ' + id, `try { await Capacitor.Plugins.SherpaTts.downloadVoice({ id: '${id}' }); return 'OK'; } catch (e) { return 'LỖI: ' + e.message; }`);
}
await ev('listVoices sau tải', `const r = await Capacitor.Plugins.SherpaTts.listVoices(); return r.voices.map(v => [v.id, v.installed, v.repairable, v.sizeMb]);`);
await ev('đọc thử + sách', `
  const S = Capacitor.Plugins.SherpaTts;
  await S.setOptions({ voice: 'vits-piper-vi_VN-vais1000-medium', speaker: 0, rate: 1 });
  await S.loadBook({ bookId: 'e2e', bookTitle: 'Thử', author: '', chapters: [{ title: 'Chương 1', sentences: ['Xin chào các bạn.', '* * *', 'Hôm nay là ngày 12 tháng 11 năm 2026.', 'Chương 2: Tru Tiên.', 'Câu cuối cùng.'] }] });
  await S.setAmbient({ type: 'rain', volume: 0.4, alone: false, preview: false });
  await S.play({ ch: 0, idx: 0 });
  const t0 = Date.now(); const seen = [];
  while (Date.now() - t0 < 40000) { const st = await S.getState(); seen.push((Date.now() - t0) + 'ms:' + st.idx + (st.playing ? 'P' : '-')); if (!st.playing && Date.now() - t0 > 3000) break; await new Promise(r => setTimeout(r, 1000)); }
  const st = await S.getState(); await S.pause(); window.__seen = seen;
  return { st, seen, amb: await S.getAmbient(), ev: window.__ev.filter(e => e[0] !== 'downloadProgress') };`);
await ev('giọng VIVOS người đọc 10, tốc độ 1.5', `
  const S = Capacitor.Plugins.SherpaTts; window.__ev = [];
  await S.setOptions({ voice: 'vits-piper-vi_VN-vivos-x_low', speaker: 10, rate: 1.5 });
  await S.play({ ch: 0, idx: 0 });
  const t0 = Date.now(); while (Date.now() - t0 < 30000) { const st = await S.getState(); if (!st.playing && Date.now() - t0 > 3000) break; await new Promise(r => setTimeout(r, 1000)); }
  return { took: Date.now() - t0, st: await S.getState(), ev: window.__ev };`);
await ev('đổi nhạc nền', `
  const S = Capacitor.Plugins.SherpaTts; const out = [];
  for (const t of ['ocean','wind','fire','night','white','pink','brown','off']) { await S.setAmbient({ type: t, volume: 0.5, preview: true }); await new Promise(r => setTimeout(r, 1500)); out.push(t); }
  return { out, ev: window.__ev.slice(-5) };`);
ws.close();
