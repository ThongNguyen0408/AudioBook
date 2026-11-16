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
  console.log(`== ${label} (${Date.now() - t} ms):`, JSON.stringify(m.result?.result?.value ?? m.result?.exceptionDetails ?? m, null, 1).slice(0, 4000));
}
const NANO = 'vieneu-v3-turbo';  // giọng thử: Turbo
await ev('setup', `
  const S = Capacitor.Plugins.SherpaTts; window.__ev = []; window.__dl = [];
  for (const n of ['error','state','progress']) S.addListener(n, e => window.__ev.push([n, e]));
  S.addListener('downloadProgress', e => { window.__dl.push([Date.now(), e.received, e.total]); });
  return Object.keys(Capacitor.Plugins);`);
await ev('listVoices (chỉ còn giọng hệ thống?)', `const r = await Capacitor.Plugins.SherpaTts.listVoices(); return r.voices.map(v => [v.id, v.installed]);`);
await ev('tải giọng Turbo', `try { await Capacitor.Plugins.SherpaTts.downloadVoice({ id: '${NANO}' }); return 'OK'; } catch (e) { return 'LỖI: ' + e.message; }`);
await ev('giọng sau khi tải', `const r = await Capacitor.Plugins.SherpaTts.listVoices(); return r.voices.map(v => [v.id, v.installed, v.speed, v.sizeMb]);`);
await ev('tiến độ tải', `const d = window.__dl; return { n: d.length, first: d.slice(0, 3), last: d.slice(-4) };`);
const V = [{}, {par:1}, {spin:true}, {thrAc:1}, {thrAc:1, spin:true}, {thr:4, thrAc:1, spin:true, par:4}, {thr:4, thrAc:4, spin:true, par:4}, {xnn:true}];
for (const v of V) await ev('đo tốc độ ' + JSON.stringify(v), `try { const r = await Capacitor.Plugins.SherpaTts.turboBench({ opts: '${JSON.stringify([v])}' }); return JSON.parse(r.result); } catch (e) { return 'LỖI: ' + e.message; }`);
await ev('đọc sách bằng giọng Turbo (Thục Đoan, diễn cảm 0,5 rồi 1,0)', `
  const S = Capacitor.Plugins.SherpaTts; const out = [];
  await S.loadBook({ bookId: 'e2e', bookTitle: 'Thử', author: '', chapters: [{ title: 'Chương 1', sentences: ['Xin chào các bạn.', '* * *', 'Hôm nay là ngày 12 tháng 11 năm 2026, trời mưa rất to.', 'Câu cuối cùng.'] }] });
  for (const [sp, ex] of [[0, 0.5], [0, 1.0]]) {
    window.__ev = [];
    await S.setOptions({ voice: '${NANO}', speaker: sp, rate: 1, expressive: ex });
    await S.play({ ch: 0, idx: 0 });
    const t0 = Date.now(); const seen = [];
    while (Date.now() - t0 < 240000) { const st = await S.getState(); seen.push(Math.round((Date.now() - t0) / 1000) + 's:' + st.idx + (st.playing ? 'P' : '-')); if (!st.playing && Date.now() - t0 > 5000) break; await new Promise(r => setTimeout(r, 2000)); }
    await S.pause();
    out.push({ sp, ex, took: Date.now() - t0, seen: seen.filter((x, i, a) => i === 0 || x.split(':')[1] !== a[i - 1].split(':')[1]), ev: window.__ev.filter(e => e[0] === 'error') });
  }
  return out;`);
ws.close();
