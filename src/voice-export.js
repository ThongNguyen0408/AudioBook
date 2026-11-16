// [Vùng: GIỌNG ĐỌC] Xuất sách thành tệp nghe (m4a) và thẻ "Tệp nghe".
// Việc tạo giọng chạy nền trong Android (Exporter.kt) kể cả khi tắt màn hình; ở đây chỉ có:
//  - hộp chọn giọng + chọn phần để xuất (app.exportDialog(id), mở từ menu ••• của sách),
//  - trang Tệp nghe (#pgFiles): danh sách tệp đã xuất, tiến độ đang xuất, nghe / chia sẻ / lưu / xoá.
// Khi mở sách có tệp đã xuất đúng giọng đang chọn, bộ đọc tự phát tệp thay cho đọc trực tiếp (Player.kt).

import { app, R } from './core.js';
import { $, toast, sheet, closeSheet, fmtSize } from './ui.js';
import { esc, prepareChapter } from './text.js';
import { store } from './store.js';

const BYTES_PER_SEC = 6000;      // AAC 48 kbps
const CHARS_PER_SEC = 13;        // tốc độ đọc trung bình của giọng AI
const st = { list: null, run: null, timer: 0, dlg: null };

const fmtDur = ms => {
  const m = Math.round((ms || 0) / 60000);
  if (m < 1) return 'dưới 1 phút';
  if (m < 60) return m + ' phút';
  return Math.floor(m / 60) + ' giờ' + (m % 60 ? ' ' + (m % 60) + ' phút' : '');
};
const fmtEta = s => s == null || s < 0 ? '' : s < 90 ? 'còn khoảng 1 phút' : s < 3600 ? `còn khoảng ${Math.round(s / 60)} phút`
  : `còn khoảng ${Math.floor(s / 3600)} giờ ${Math.round((s % 3600) / 60)} phút`;
const canExport = () => !!app.player?.canExport;

/* ================= Danh sách giọng có thể xuất ================= */
async function voiceOptions() {
  const r = await app.player.listVoices().catch(() => null);
  if (!r) return { list: [], cur: null };
  const list = [];
  for (const v of r.voices) {
    if (v.id === 'system' || !v.installed || v.repairable) continue;
    const names = v.speakerNames || [];
    if (names.length > 1) names.forEach((n, i) => list.push({ id: v.id, spk: i, name: n, sub: v.name, kind: v.kind }));
    else list.push({ id: v.id, spk: 0, name: v.name, sub: '', kind: v.kind });
  }
  return { list, cur: { id: r.current, spk: r.speaker || 0 } };
}

/* ================= Hộp thoại xuất ================= */
async function bookData(id) {
  if (R.meta?.id === id && R.prep?.length) return { meta: R.meta, prep: R.prep };
  const [meta, content] = await Promise.all([store.get('meta', id), store.get('content', id)]);
  if (!meta || !content?.chapters?.length) return null;
  return { meta, prep: content.chapters.map(prepareChapter) };
}

async function exportDialog(id) {
  if (!canExport()) { toast('Xuất tệp nghe chỉ có trên bản Android.', true); return; }
  const [bd, vo, ls] = await Promise.all([bookData(id), voiceOptions(), listExports()]);
  if (!bd) { toast('Không đọc được nội dung sách', true); return; }
  const { meta, prep } = bd;
  if (!vo.list.length) {
    sheet({
      head: `<div class="sheet-ttl"><b>Xuất tệp nghe</b><small>${esc(meta.title)}</small></div>`,
      body: `<div class="xp-body"><p>Cần tải một giọng AI trước (giọng Android có sẵn không xuất ra tệp được). Giọng <b>Turbo</b> nhanh và nhẹ, hợp để xuất cả cuốn.</p></div>`,
      actions: [{ label: 'Mở Cài đặt nghe', icon: 'i-wave-st', run: () => app.openPanel?.('#setDrawer', 'listen') }]
    });
    return;
  }
  const have = ls.items.find(x => x.bookId === id);
  const k = v => v.id + ':' + v.spk;
  // Mặc định: giọng đã xuất cuốn này → giọng đang dùng → Turbo → giọng đầu tiên
  const pick = (have && vo.list.find(v => v.id === have.voiceId && v.spk === (have.speaker || 0)))
    || vo.list.find(v => vo.cur && k(v) === k(vo.cur))
    || vo.list.find(v => v.kind === 'turbo' || /turbo/i.test(v.id)) || vo.list[0];
  const chars = prep.map(p => p.flat.reduce((a, s) => a + s.length, 0));
  st.dlg = { id, meta, prep, chars, have, voice: k(pick), mode: 'all', sel: new Set() };
  const D = st.dlg;
  const doneSet = () => {
    const v = D.voice.split(':');
    return D.have && D.have.voiceId === v[0] && (D.have.speaker || 0) === +v[1] ? new Set(D.have.chapters.map(c => c.ch)) : new Set();
  };
  D.sel = new Set(prep.map((_, i) => i).filter(i => !doneSet().has(i)));

  const paint = () => {
    const done = doneSet();
    const todo = (D.mode === 'all' ? prep.map((_, i) => i) : [...D.sel]).filter(i => !done.has(i) || D.mode === 'pick');
    const n = todo.reduce((a, i) => a + chars[i], 0);
    const sec = n / CHARS_PER_SEC;
    const replace = D.have && !done.size && D.have.chapters.length;
    $('#xpEst').innerHTML = !todo.length ? 'Các phần này đã xuất xong với giọng đã chọn.'
      : `${todo.length} phần · khoảng <b>${fmtDur(sec * 1000)}</b> nghe · <b>${fmtSize(sec * BYTES_PER_SEC)}</b>` +
        (replace ? `<br><span class="xp-warn">Tệp đã xuất bằng giọng khác (${esc(D.have.voiceName || D.have.voiceId)}) sẽ bị thay.</span>` : '');
    $('#xpGo').disabled = !todo.length;
    $('#xpGo').dataset.todo = todo.join(',');
    for (const b of $('#xpMode').children) b.setAttribute('aria-pressed', b.dataset.m === D.mode);
    $('#xpChs').hidden = D.mode !== 'pick';
    for (const c of $('#xpChs').querySelectorAll('input')) {
      const i = +c.value; c.checked = D.sel.has(i);
      c.closest('label').classList.toggle('done', done.has(i));
    }
  };

  sheet({
    head: `<div class="sheet-ttl"><b>Xuất tệp nghe</b><small>${esc(meta.title)}</small></div>`,
    body: `<div class="xp-body" id="xpBody">
      <p class="hint">Máy tạo giọng đọc trước rồi lưu thành tệp âm thanh. Nghe tệp nhẹ máy hơn đọc trực tiếp, không bị ngắt khi máy yếu, và gửi được qua Zalo. Việc xuất chạy nền, tắt màn hình vẫn chạy.</p>
      <h4>Giọng đọc</h4>
      <div class="xp-voices" id="xpVoices">${vo.list.map(v => `<label class="xp-voice"><input type="radio" name="xpv" value="${esc(k(v))}"${k(v) === D.voice ? ' checked' : ''}>
        <span><b>${esc(v.name)}</b>${v.sub ? `<small>${esc(v.sub)}</small>` : ''}</span></label>`).join('')}</div>
      <h4>Phần cần xuất</h4>
      <div class="seg two" id="xpMode" role="group" aria-label="Phần cần xuất">
        <button type="button" data-m="all" aria-pressed="true">Cả cuốn</button><button type="button" data-m="pick" aria-pressed="false">Chọn phần</button>
      </div>
      <div class="xp-chs" id="xpChs" hidden>${prep.map((p, i) => `<label class="xp-ch"><input type="checkbox" value="${i}"><span>${esc(p.title)}</span><svg class="ic st"><use href="#i-check"/></svg></label>`).join('')}</div>
      <p class="xp-est" id="xpEst"></p>
      <button type="button" class="btn primary xp-go" id="xpGo"><svg class="ic st"><use href="#i-export"/></svg>Bắt đầu xuất</button>
    </div>`
  });
  const body = $('#xpBody');
  body.addEventListener('change', e => {
    if (e.target.name === 'xpv') { D.voice = e.target.value; const done = doneSet(); D.sel = new Set(prep.map((_, i) => i).filter(i => !done.has(i))); }
    else if (e.target.type === 'checkbox') { if (e.target.checked) D.sel.add(+e.target.value); else D.sel.delete(+e.target.value); }
    paint();
  });
  $('#xpMode').addEventListener('click', e => { const b = e.target.closest('[data-m]'); if (b) { D.mode = b.dataset.m; paint(); } });
  $('#xpGo').addEventListener('click', () => {
    const todo = $('#xpGo').dataset.todo.split(',').filter(Boolean).map(Number);
    startExport(D, todo);
  });
  paint();
}

/** Tối đa số ký tự mỗi lần xuất (≈ 30 giờ nghe). */
const EXPORT_MAX_CHARS = 1_500_000;

async function startExport(D, todo) {
  const [voice, spk] = D.voice.split(':');
  const r = await voiceOptions();
  const v = r.list.find(x => x.id === voice && x.spk === +spk);
  // Gửi quá nhiều chữ một lần làm máy hết bộ nhớ (sách vài nghìn chương): xuất từng phần
  let chars = 0;
  for (const i of todo) for (const x of D.prep[i].flat) chars += x.length;
  if (chars > EXPORT_MAX_CHARS) {
    let n = 0, c = 0;
    for (const i of todo) { for (const x of D.prep[i].flat) c += x.length; if (c > EXPORT_MAX_CHARS) break; n++; }
    toast(`Phần đã chọn quá dài cho một lần xuất. Hãy chọn khoảng ${Math.max(1, n)} chương mỗi lần.`, true);
    return;
  }
  try {
    await app.player.exportStart({
      bookId: D.id, title: D.meta.title || '', author: D.meta.author || '',
      voice, speaker: +spk, voiceName: v ? v.name + (v.sub ? ' · ' + v.sub : '') : voice,
      total: D.prep.length,
      chapters: todo.map(i => ({ ch: i, title: D.prep[i].title, sentences: D.prep[i].flat }))
    });
  } catch (e) { toast(e?.message || 'Không bắt đầu xuất được', true); return; }
  closeSheet();
  toast('Đang xuất ở chế độ nền · xem tiến độ ở thẻ Tệp nghe');
  st.list = null;
  if (isOpen()) renderFiles();
}

/* ================= Trang Tệp nghe ================= */
const isOpen = () => !!$('#pgFiles') && !$('#pgFiles').hidden;
async function listExports() {
  if (!canExport()) return { items: [], bytes: 0 };
  try { const r = await app.player.exportList(); return { items: r.items || [], bytes: r.bytes || 0, running: r.running, freeBytes: r.freeBytes }; }
  catch { return { items: [], bytes: 0 }; }
}

async function renderFiles() {
  const box = $('#filesBody'); if (!box) return;
  if (!canExport()) {
    $('#filesSize').textContent = '';
    box.innerHTML = `<div class="card empty-card"><b>Chỉ có trên bản Android</b>Cài app trên điện thoại Android để xuất sách thành tệp nghe.</div>`;
    return;
  }
  const r = await listExports();
  st.list = r;
  if (r.running && !st.run) st.run = r.running;
  $('#filesSize').textContent = r.bytes ? fmtSize(r.bytes) : '';
  const books = await store.all().catch(() => []);
  const byId = new Map(books.map(b => [b.id, b]));
  const items = [...r.items].sort((a, b) => (b.updated || 0) - (a.updated || 0));
  box.innerHTML = `<div id="xpRun"></div>` + (items.length ? items.map(x => fileCard(x, byId.get(x.bookId))).join('') :
    `<div class="card empty-card"><b>Chưa có tệp nghe nào</b>Mở menu <b>•••</b> của một cuốn sách và chọn <b>Xuất tệp nghe</b>. Giọng Turbo xuất nhanh nhất.</div>`) +
    (r.freeBytes ? `<p class="hint xp-free">Máy còn trống ${fmtSize(r.freeBytes)}. Mỗi giờ nghe chiếm khoảng ${fmtSize(3600 * BYTES_PER_SEC)}.</p>` : '');
  paintRun();
}

function fileCard(x, m) {
  const n = x.chapters.length, total = x.total || n;
  const cover = m ? app.coverHTML?.(m) || '' : `<span class="cover" style="--h:200"></span>`;
  const running = st.run?.bookId === x.bookId;
  const pend = x.pending?.length || 0;
  const status = x.error ? `<span class="xp-err">Lỗi: ${esc(x.error)}</span>`
    : running ? '<span class="tag">Đang xuất</span>' : pend ? `<span class="tag">Chờ xuất ${pend} phần</span>` : '';
  return `<article class="card xp-card" data-xb="${esc(x.bookId)}">
    <div class="xp-top">${cover}
      <div class="xp-info"><b class="xp-t">${esc(m?.title || x.title)}</b>
        <small>${esc(x.voiceName || x.voiceId)}</small>
        <small>${n === total ? 'Cả cuốn' : `${n}/${total} phần`} · ${fmtDur(x.durMs)} · ${fmtSize(x.bytes)}</small>
        ${status}</div>
      <button class="iconbtn" type="button" data-xact="more" aria-label="Thêm"><svg class="ic"><use href="#i-more"/></svg></button>
    </div>
    <div class="xp-acts">
      ${m && n ? `<button class="btn sm primary" type="button" data-open="${esc(x.bookId)}" data-autoplay="1"><svg class="ic st"><use href="#i-headphones"/></svg>Nghe</button>` : ''}
      ${n ? `<button class="btn sm" type="button" data-xact="share"><svg class="ic st"><use href="#i-share"/></svg>Gửi</button>
      <button class="btn sm" type="button" data-xact="save"><svg class="ic st"><use href="#i-dl"/></svg>Lưu vào máy</button>` : ''}
    </div></article>`;
}

function paintRun() {
  const el = $('#xpRun'); if (!el) return;
  const p = st.run;
  if (!p) { el.innerHTML = ''; return; }
  el.innerHTML = `<div class="card xp-run"><div class="xp-run-h"><b>Đang xuất: ${esc(p.title || '')}</b>
      <button class="btn sm ghost" type="button" data-xact="cancel" data-xb="${esc(p.bookId)}">Huỷ</button></div>
    <div class="xp-bar"><i style="width:${p.pct || 0}%"></i></div>
    <small>${p.pct || 0}% · phần ${(p.chDone || 0) + 1}/${p.chTotal || 1}${p.chTitle ? ': ' + esc(p.chTitle) : ''}${p.etaSec != null ? ' · ' + fmtEta(p.etaSec) : ''}</small></div>`;
}

/** Nhận một tệp (cả cuốn hoặc một phần) rồi làm việc fn với nó. */
async function withFile(fn, bookId, ch, msg) {
  toast(msg);
  try { const r = await fn(bookId, ch); return r; }
  catch (e) { toast(e?.message || 'Không thực hiện được', true); }
}
const share = (id, ch) => withFile((a, b) => app.player.exportShare(a, b), id, ch, 'Đang chuẩn bị tệp…');
async function save(id, ch) {
  const r = await withFile((a, b) => app.player.exportSave(a, b), id, ch, 'Đang lưu…');
  if (r?.path) toast('Đã lưu vào ' + r.path);
}

function moreSheet(id) {
  const x = st.list?.items.find(i => i.bookId === id); if (!x) return;
  const chs = x.chapters;
  sheet({
    head: `<div class="sheet-ttl"><b>${esc(x.title)}</b><small>${esc(x.voiceName || x.voiceId)} · ${fmtSize(x.bytes)}</small></div>`,
    body: chs.length ? `<div class="xp-list">${chs.map(c => `<div class="xp-row" data-xb="${esc(id)}" data-xch="${c.ch}">
        <span><b>${esc(c.title || 'Phần ' + (c.ch + 1))}</b><small>${fmtDur(c.durMs)} · ${fmtSize(c.bytes)}</small></span>
        <button class="iconbtn" type="button" data-xact="share" aria-label="Gửi phần này"><svg class="ic st"><use href="#i-share"/></svg></button>
        <button class="iconbtn" type="button" data-xact="delch" aria-label="Xoá phần này"><svg class="ic st"><use href="#i-trash"/></svg></button>
      </div>`).join('')}</div>` : '',
    actions: [
      { label: 'Xuất thêm phần / đổi giọng', icon: 'i-export', run: () => exportDialog(id) },
      { label: 'Xoá tất cả tệp của cuốn này', icon: 'i-trash', danger: true, keep: true, attrs: 'data-xdel="1"',
        run: () => {
          const b = $('#sheet [data-xdel]');
          if (!b.classList.contains('armed')) { b.classList.add('armed'); b.querySelector('span').textContent = 'Bấm lần nữa để xoá'; return; }
          closeSheet(); del(id);
        } }
    ]
  });
}
async function del(id, ch) {
  try { await app.player.exportDelete(id, ch); } catch (e) { toast(e?.message || 'Không xoá được', true); return; }
  toast(ch == null ? 'Đã xoá tệp nghe' : 'Đã xoá phần này');
  if (st.run?.bookId === id && ch == null) st.run = null;
  await renderFiles();
  if (ch != null && !$('#sheet').hidden) moreSheet(id);
}

async function onClick(e) {
  const b = e.target.closest('[data-xact]'); if (!b) return;
  const host = b.closest('[data-xb]');
  const id = host?.dataset.xb; if (!id) return;
  const ch = host.dataset.xch != null ? +host.dataset.xch : undefined;
  switch (b.dataset.xact) {
    case 'more': moreSheet(id); break;
    case 'share': share(id, ch); break;
    case 'save': save(id, ch); break;
    case 'delch': del(id, ch); break;
    case 'cancel':
      try { await app.player.exportCancel(id); } catch {}
      st.run = null; toast('Đã huỷ xuất'); renderFiles(); break;
  }
}

/* ================= Sự kiện từ bộ xuất ================= */
function onExport(e) {
  if (e.state === 'running') { st.run = e; if (isOpen()) paintRun(); return; }
  if (e.state === 'done') toast(`Đã xuất xong “${e.title || 'tệp nghe'}”`);
  if (e.state === 'error') toast('Xuất tệp nghe bị lỗi: ' + (e.message || ''), true);
  if (e.state === 'idle' || e.state === 'done' || e.state === 'error') st.run = null;
  st.list = null;
  clearTimeout(st.timer);
  st.timer = setTimeout(() => { if (isOpen()) renderFiles(); }, 300);
}

/** Bộ đọc báo đang phát từ tệp đã xuất (prep.file) → báo một lần mỗi cuốn. */
let fileNoted = '';
function onPrepInfo(e) {
  if (!e?.file || !R.meta || fileNoted === R.meta.id) return;
  fileNoted = R.meta.id;
  toast('Đang nghe từ tệp đã xuất');
}

export function init() {
  app.exportDialog = exportDialog;
  app.renderFiles = renderFiles;
  app.onPrepInfo = onPrepInfo;
  $('#pgFiles')?.addEventListener('click', onClick);
  $('#sheet').addEventListener('click', e => { if (e.target.closest('.xp-row [data-xact]')) onClick(e); });
  if (canExport()) app.player.onExport?.(onExport);
}
