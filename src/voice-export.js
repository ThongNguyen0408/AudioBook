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
  const [bd, vo, ls, pw] = await Promise.all([bookData(id), voiceOptions(), listExports(), app.player.exportPower?.() || null]);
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
  const N = prep.length;
  const cur = Math.min(N - 1, Math.max(0, R.meta?.id === id ? R.ch : (meta.pos?.ch || 0)));
  const doneSet = () => {
    const v = D.voice.split(':');
    return D.have && D.have.voiceId === v[0] && (D.have.speaker || 0) === +v[1] ? new Set(D.have.chapters.map(c => c.ch)) : new Set();
  };
  const A = autoGet(id);
  // Cách chọn: next = từ chỗ đang nghe (chọn nhanh) · range = từ chương… đến chương… · pick = chọn từng chương
  st.dlg = { id, meta, prep, chars, have, voice: k(pick), mode: 'next', quick: '', from: cur + 1, to: Math.min(N, cur + 50),
    sel: new Set(), q: '', open: new Set([Math.floor(cur / GROUP)]), anchor: -1 };
  const D = st.dlg;
  const sum = list => list.reduce((a, i) => a + chars[i], 0);
  const fits = list => sum(list) <= EXPORT_MAX_CHARS;
  /** Lấy các chương chưa xuất từ `start`, dừng khi đủ số chương / số giờ hoặc chạm giới hạn một lần xuất. */
  const take = (start, maxCh, maxSec) => {
    const done = doneSet(), out = [];
    let c = 0, capped = false;
    for (let i = start; i < N; i++) {
      if (done.has(i)) continue;
      if (out.length >= maxCh || c / CHARS_PER_SEC >= maxSec) break;
      if (out.length && c + chars[i] > EXPORT_MAX_CHARS) { capped = true; break; }
      out.push(i); c += chars[i];
    }
    return { list: out, capped };
  };
  const QUICK = [['c10', '10 chương', 10, 1e9], ['c50', '50 chương', 50, 1e9], ['c100', '100 chương', 100, 1e9],
    ['h5', '5 giờ', 1e9, 5 * 3600], ['h10', '10 giờ', 1e9, 10 * 3600], ['h24', '24 giờ', 1e9, 24 * 3600]];
  const allLeft = () => { const d = doneSet(); return prep.map((_, i) => i).filter(i => !d.has(i)); };
  const wholeOk = () => { const l = allLeft(); return l.length > 0 && fits(l); };
  const defQuick = () => wholeOk() ? 'all' : 'c50';
  D.quick = defQuick();

  /** Danh sách chương sẽ xuất theo cách chọn hiện tại. */
  const current = () => {
    const done = doneSet();
    if (D.mode === 'next') {
      if (D.quick === 'all') return { list: allLeft() };
      const q = QUICK.find(x => x[0] === D.quick) || QUICK[1];
      return take(cur, q[2], q[3]);
    }
    if (D.mode === 'range') {
      const f = Math.max(1, Math.min(N, D.from | 0)), t = Math.max(1, Math.min(N, D.to | 0));
      if (!D.from || !D.to || f > t) return { list: [], bad: true };
      const list = []; for (let i = f - 1; i < t; i++) if (!done.has(i)) list.push(i);
      return { list, f, t };
    }
    return { list: [...D.sel].sort((a, b) => a - b) };
  };
  const title = i => esc(prep[i]?.title || 'Chương ' + (i + 1));
  const chRow = (i, done) => `<label class="xp-ch${done.has(i) ? ' done' : ''}${i === cur ? ' cur' : ''}" data-i="${i}"><input type="checkbox" value="${i}"${D.sel.has(i) ? ' checked' : ''}><em>${i + 1}</em><span>${title(i)}</span><svg class="ic st"><use href="#i-check"/></svg></label>`;
  const grouped = () => N > GROUP * 1.5;
  /** Vẽ danh sách chọn từng chương: sách dài gộp theo nhóm 100 chương, có ô tìm. */
  const paintList = () => {
    const box = $('#xpChs'), done = doneSet();
    const q = D.q.trim().toLowerCase();
    if (q) {
      const num = /^\d+$/.test(q) ? +q : 0;
      const hit = [];
      if (num >= 1 && num <= N) hit.push(num - 1);
      for (let i = 0; i < N && hit.length < 200; i++) if (i !== num - 1 && (prep[i].title || '').toLowerCase().includes(q)) hit.push(i);
      box.innerHTML = hit.length ? hit.map(i => chRow(i, done)).join('') + (hit.length >= 200 ? '<p class="xp-more">Còn nữa, hãy gõ rõ hơn.</p>' : '')
        : '<p class="xp-more">Không thấy chương nào.</p>';
      return;
    }
    if (!grouped()) { box.innerHTML = prep.map((_, i) => chRow(i, done)).join(''); return; }
    let h = '';
    for (let g = 0; g * GROUP < N; g++) {
      const a = g * GROUP, b = Math.min(N, a + GROUP);
      let n = 0, d = 0; for (let i = a; i < b; i++) { if (D.sel.has(i)) n++; if (done.has(i)) d++; }
      const open = D.open.has(g);
      h += `<div class="xp-grp${open ? ' open' : ''}" data-g="${g}"><div class="xp-grp-h">
        <input type="checkbox" data-grp="${g}" aria-label="Chọn cả nhóm"${n === b - a ? ' checked' : ''}>
        <button type="button" data-tog="${g}"><b>Chương ${a + 1}–${b}</b><small>${n ? `đã chọn ${n}` : ''}${n && d ? ' · ' : ''}${d ? `đã xuất ${d}` : ''}${a <= cur && cur < b ? `${n || d ? ' · ' : ''}đang nghe` : ''}</small><svg class="ic st"><use href="#i-chev"/></svg></button></div>
        ${open ? `<div class="xp-grp-b">${Array.from({ length: b - a }, (_, x) => chRow(a + x, done)).join('')}</div>` : ''}</div>`;
    }
    box.innerHTML = h;
    for (const c of box.querySelectorAll('[data-grp]')) {
      const g = +c.dataset.grp, a = g * GROUP, b = Math.min(N, a + GROUP);
      let n = 0; for (let i = a; i < b; i++) if (D.sel.has(i)) n++;
      c.indeterminate = n > 0 && n < b - a;
    }
  };
  const paint = (list = false) => {
    const done = doneSet();
    const r = current(), todo = r.list;
    const n = sum(todo), sec = n / CHARS_PER_SEC;
    const over = n > EXPORT_MAX_CHARS;
    // Chỗ trống của máy (chừa 500 MB) và giới hạn dung lượng tệp nghe
    const bytes = sec * BYTES_PER_SEC;
    const noRoom = ls.freeBytes != null && todo.length && bytes + MIN_FREE > ls.freeBytes;
    const overLimit = ls.limitMb > 0 && bytes > ls.limitMb * 1048576;
    const replace = D.have && !done.size && D.have.chapters.length;
    for (const b of $('#xpMode').children) b.setAttribute('aria-pressed', b.dataset.m === D.mode);
    for (const m of ['next', 'range', 'pick']) $('#xpM_' + m).hidden = D.mode !== m;
    for (const b of $('#xpQuick').children) {
      b.classList.toggle('active', b.dataset.q === D.quick);
      if (b.dataset.q === 'all') b.hidden = !wholeOk();
    }
    $('#xpFromT').textContent = D.from >= 1 && D.from <= N ? prep[D.from - 1].title || '' : '';
    $('#xpToT').textContent = D.to >= 1 && D.to <= N ? prep[D.to - 1].title || '' : '';
    if (list) paintList();
    let fix = '';
    if (over && D.mode === 'range') {
      // Gợi ý chương cuối còn vừa một lần xuất
      let c = 0, last = r.f;
      for (const i of todo) { if (c + chars[i] > EXPORT_MAX_CHARS) break; c += chars[i]; last = i + 1; }
      fix = ` <button type="button" class="xp-fix" data-to="${last}">Dùng đến chương ${last}</button>`;
    }
    const span = todo.length ? (todo[0] === todo[todo.length - 1] ? `Chương ${todo[0] + 1}` : `Chương ${todo[0] + 1} → ${todo[todo.length - 1] + 1}`) : '';
    $('#xpEst').innerHTML = r.bad ? '<span class="xp-warn">Hãy nhập số chương đầu nhỏ hơn hoặc bằng chương cuối.</span>'
      : !todo.length ? (D.mode === 'pick' ? 'Chưa chọn chương nào.' : 'Các chương này đã xuất xong với giọng đã chọn.')
      : `${D.mode === 'pick' ? `${todo.length} chương` : `${span} · ${todo.length} chương`} · khoảng <b>${fmtDur(sec * 1000)}</b> nghe · <b>${fmtSize(sec * BYTES_PER_SEC)}</b>`
        + (over ? `<br><span class="xp-warn">Quá dài cho một lần xuất (tối đa khoảng 32 giờ nghe).${D.mode === 'pick' ? ' Hãy bỏ bớt chương.' : ''}</span>${fix}` : '')
        + (noRoom ? `<br><span class="xp-warn">Máy không đủ chỗ trống (còn ${fmtSize(ls.freeBytes)}). Hãy chọn ít chương hơn hoặc xoá bớt tệp.</span>` : '')
        + (!noRoom && overLimit ? `<br><span class="xp-warn">Lớn hơn giới hạn tệp nghe (${fmtLimit(ls.limitMb)}). Hãy chọn ít chương hơn hoặc tăng giới hạn ở thẻ Tệp nghe.</span>` : '')
        + (r.capped ? '<br><span class="xp-note">Đã dừng ở mức tối đa của một lần xuất (khoảng 32 giờ nghe).</span>' : '')
        + (replace ? `<br><span class="xp-warn">Tệp đã xuất bằng giọng khác (${esc(D.have.voiceName || D.have.voiceId)}) sẽ bị thay.</span>` : '');
    $('#xpGo').disabled = !todo.length || over || noRoom || overLimit;
    D.todo = todo;
  };

  sheet({
    head: `<div class="sheet-ttl"><b>Xuất tệp nghe</b><small>${esc(meta.title)}</small></div>`,
    body: `<div class="xp-body" id="xpBody">
      <p class="hint">Máy tạo giọng đọc trước rồi lưu thành tệp âm thanh. Nghe tệp nhẹ máy hơn đọc trực tiếp, không bị ngắt khi máy yếu, và gửi được qua Zalo. Việc xuất chạy nền, tắt màn hình vẫn chạy.</p>
      <h4>Giọng đọc</h4>
      <div class="xp-voices" id="xpVoices">${vo.list.map(v => `<label class="xp-voice"><input type="radio" name="xpv" value="${esc(k(v))}"${k(v) === D.voice ? ' checked' : ''}>
        <span><b>${esc(v.name)}</b>${v.sub ? `<small>${esc(v.sub)}</small>` : ''}</span></label>`).join('')}</div>
      <h4>Phần cần xuất</h4>
      <div class="seg three" id="xpMode" role="group" aria-label="Phần cần xuất">
        <button type="button" data-m="next">Chọn nhanh</button><button type="button" data-m="range">Khoảng chương</button><button type="button" data-m="pick">Từng chương</button>
      </div>
      <div id="xpM_next">
        <p class="xp-sub one">Từ chỗ đang nghe: <b>chương ${cur + 1}</b>${prep[cur].title ? ' · ' + title(cur) : ''}</p>
        <div class="xp-quick" id="xpQuick">${QUICK.map(q => `<button type="button" class="chip" data-q="${q[0]}">${q[1]}</button>`).join('')}<button type="button" class="chip" data-q="all">Cả cuốn</button></div>
      </div>
      <div id="xpM_range" hidden>
        <div class="xp-range">
          <label><span>Từ chương</span><input type="number" inputmode="numeric" id="xpFrom" min="1" max="${N}" value="${D.from}"><small id="xpFromT"></small></label>
          <label><span>Đến chương</span><input type="number" inputmode="numeric" id="xpTo" min="1" max="${N}" value="${D.to}"><small id="xpToT"></small></label>
        </div>
        <p class="xp-sub">Sách có ${N} chương. Đang nghe chương ${cur + 1}.</p>
      </div>
      <div id="xpM_pick" hidden>
        <div class="xp-tools">
          <input type="search" id="xpQ" placeholder="Tìm số chương hoặc tên chương" autocomplete="off">
          <button type="button" class="chip" id="xpAll">Chọn tất cả</button><button type="button" class="chip" id="xpNone">Bỏ chọn</button>
        </div>
        <div class="xp-chs" id="xpChs"></div>
        <p class="xp-sub">Mẹo: chạm chương đầu, rồi nhấn giữ chương cuối để chọn cả khoảng.</p>
      </div>
      <p class="xp-est" id="xpEst"></p>
      <button type="button" class="btn primary xp-go" id="xpGo"><svg class="ic st"><use href="#i-export"/></svg>Bắt đầu xuất</button>
      ${pw ? `<label class="xp-voice xp-auto"><input type="checkbox" id="xpCharge"${pw.exportCharge ? ' checked' : ''}>
        <span><b>Chỉ xuất khi đang cắm sạc</b><small>Tạo giọng AI rất tốn pin. Rút sạc thì tạm dừng, cắm lại thì làm tiếp${pw.plugged ? '' : ' · máy đang không cắm sạc'}. Tắt mục này thì vẫn tự dừng khi pin dưới 30%.</small></span></label>` : ''}
      <h4>Tự xuất khi nghe</h4>
      <label class="xp-voice xp-auto"><input type="checkbox" id="xpAuto"${A ? ' checked' : ''}>
        <span><b>Luôn xuất sẵn các chương sắp nghe</b><small>Nghe tới đâu, máy tự xuất tiếp tới đó. Không cần chọn chương.</small></span></label>
      <div id="xpAutoOpt"${A ? '' : ' hidden'}>
        <div class="xp-quick" id="xpAutoN">${[5, 10, 20].map(n => `<button type="button" class="chip${(A?.n || 10) === n ? ' active' : ''}" data-an="${n}">${n} chương trước</button>`).join('')}</div>
        <label class="xp-ch xp-clean"><input type="checkbox" id="xpAutoClean"${A?.clean ? ' checked' : ''}><span>Tự xoá tệp của chương đã nghe xong</span></label>
      </div>
    </div>`
  });
  const body = $('#xpBody');
  /** Lưu lựa chọn "Tự xuất khi nghe" của cuốn này; đang bật thì xuất ngay phần còn thiếu. */
  const saveAuto = () => {
    if (!$('#xpAuto').checked) { autoSet(id, null); return; }
    const [voice, spk] = D.voice.split(':');
    const v = vo.list.find(x => k(x) === D.voice);
    autoSet(id, { n: +($('#xpAutoN .active')?.dataset.an || 10), clean: $('#xpAutoClean').checked,
      voice, spk: +spk, voiceName: v ? v.name + (v.sub ? ' · ' + v.sub : '') : voice });
    autoAhead(id, cur, true);
  };
  /** Các chương đang hiện trong danh sách (kết quả tìm, hoặc cả cuốn). */
  const shown = () => D.q.trim() ? [...$('#xpChs').querySelectorAll('.xp-ch')].map(l => +l.dataset.i) : prep.map((_, i) => i);
  body.addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'xpCharge') { app.player.setExportCharge?.(t.checked); if (pw) pw.exportCharge = t.checked; return; }
    if (t.id === 'xpAuto' || t.id === 'xpAutoClean') {
      $('#xpAutoOpt').hidden = !$('#xpAuto').checked;
      saveAuto();
      if (t.id === 'xpAuto') toast(t.checked ? 'Đã bật tự xuất khi nghe cuốn này' : 'Đã tắt tự xuất');
      return;
    }
    if (t.name === 'xpv') { if ($('#xpAuto').checked) { D.voice = t.value; saveAuto(); } D.voice = t.value; if (D.quick === 'all' && !wholeOk()) D.quick = defQuick(); paint(true); return; }
    if (t.dataset.grp != null) {
      const g = +t.dataset.grp;
      for (let i = g * GROUP; i < Math.min(N, (g + 1) * GROUP); i++) { if (t.checked) D.sel.add(i); else D.sel.delete(i); }
      paint(true); return;
    }
    if (t.type === 'checkbox') {
      const i = +t.value;
      if (t.checked) D.sel.add(i); else D.sel.delete(i);
      D.anchor = i;
      paint(grouped() && !D.q.trim()); // cập nhật số "đã chọn" của nhóm
    }
  });
  body.addEventListener('input', e => {
    const t = e.target;
    if (t.id === 'xpFrom') D.from = +t.value || 0;
    else if (t.id === 'xpTo') D.to = +t.value || 0;
    else if (t.id === 'xpQ') { D.q = t.value; paint(true); return; }
    else return;
    paint();
  });
  // Nhấn giữ một chương: chọn cả khoảng từ chương vừa chạm trước đó tới chương này
  $('#xpChs').addEventListener('contextmenu', e => {
    const l = e.target.closest('.xp-ch'); if (!l) return;
    e.preventDefault();
    const i = +l.dataset.i, a = D.anchor < 0 ? i : D.anchor;
    for (let x = Math.min(a, i); x <= Math.max(a, i); x++) D.sel.add(x);
    D.anchor = i;
    paint(true);
  });
  body.addEventListener('click', e => {
    const m = e.target.closest('#xpMode [data-m]');
    if (m) {
      D.mode = m.dataset.m; paint(D.mode === 'pick');
      if (D.mode === 'pick') $('#xpChs').querySelector('.xp-ch.cur')?.scrollIntoView({ block: 'center' });
      return;
    }
    const an = e.target.closest('[data-an]');
    if (an) { for (const b of $('#xpAutoN').children) b.classList.toggle('active', b === an); saveAuto(); return; }
    const q = e.target.closest('[data-q]'); if (q) { D.quick = q.dataset.q; paint(); return; }
    const fx = e.target.closest('.xp-fix'); if (fx) { D.to = +fx.dataset.to; $('#xpTo').value = D.to; paint(); return; }
    const tg = e.target.closest('[data-tog]');
    if (tg) { const g = +tg.dataset.tog; if (D.open.has(g)) D.open.delete(g); else D.open.add(g); paintList(); return; }
    if (e.target.closest('#xpAll')) { for (const i of shown()) D.sel.add(i); paint(true); return; }
    if (e.target.closest('#xpNone')) { for (const i of shown()) D.sel.delete(i); paint(true); return; }
    if (e.target.closest('#xpGo')) startExport(D, D.todo || []);
  });
  paint();
}

/** Danh sách chọn từng chương: sách dài gộp theo nhóm chừng này chương. */
const GROUP = 100;
const MIN_FREE = 500 * 1048576;
const LIMITS = [1024, 2048, 4096, 8192, 16384, 0];
const fmtLimit = mb => !mb ? 'Không giới hạn' : mb % 1024 ? mb + ' MB' : mb / 1024 + ' GB';
/** Bảng chọn giới hạn tổng dung lượng tệp nghe. */
function limitSheet() {
  const cur = st.list?.limitMb ?? 4096;
  sheet({
    head: `<div class="sheet-ttl"><b>Giới hạn dung lượng tệp nghe</b><small>Khi vượt mức, app tự xoá các chương đã nghe xong, tệp cũ nhất trước. Chương chưa nghe không bị xoá.</small></div>`,
    actions: LIMITS.map(mb => ({ label: fmtLimit(mb) + (mb === cur ? ' · đang dùng' : ''), run: async () => {
      try { await app.player.exportSetLimit(mb); toast('Giới hạn tệp nghe: ' + fmtLimit(mb)); } catch (e) { toast(e?.message || 'Không đổi được', true); }
      renderFiles();
    } }))
  });
}

/** Tối đa số ký tự mỗi lần xuất (≈ 32 giờ nghe). */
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
  const pw = await app.player.exportPower?.();
  toast(pw?.exportCharge && !pw.plugged ? 'Sẽ xuất khi cắm sạc · xem ở thẻ Tệp nghe' : 'Đang xuất ở chế độ nền · xem tiến độ ở thẻ Tệp nghe');
  st.list = null;
  if (isOpen()) renderFiles();
}

/* ================= Tự xuất khi nghe ================= */
// Lựa chọn theo từng cuốn: { [bookId]: { n, clean, voice, spk, voiceName } }.
// Mỗi khi sang chương mới (app.onListenPos, gọi từ playback.js) hoặc một lượt xuất vừa xong,
// xuất tiếp cho đủ n chương phía trước chỗ đang nghe.
const AUTO_KEY = 'xpAuto';
const autoAll = () => { try { return JSON.parse(localStorage.getItem(AUTO_KEY)) || {}; } catch { return {}; } };
const autoGet = id => autoAll()[id] || null;
function autoSet(id, cfg) {
  const a = autoAll();
  if (cfg) a[id] = cfg; else delete a[id];
  try { localStorage.setItem(AUTO_KEY, JSON.stringify(a)); } catch {}
}
const auto = { busy: false, last: '', ch: {}, data: null };
async function autoPrep(id) {
  if (R.meta?.id === id && R.prep?.length) return { meta: R.meta, prep: R.prep };
  if (auto.data?.id !== id) { const bd = await bookData(id); auto.data = bd && { id, ...bd }; }
  return auto.data;
}
async function autoAhead(bookId, ch, force) {
  const cfg = autoGet(bookId); if (!cfg || !canExport()) return;
  // Tiết kiệm pin (không cắm sạc): không tự xuất trước chương
  if (await app.powerSaverActive?.()) return;
  auto.ch[bookId] = ch;
  const key = bookId + ':' + ch;
  if ((!force && key === auto.last) || auto.busy) return;
  auto.busy = true; auto.last = key;
  try {
    const bd = await autoPrep(bookId); if (!bd) return;
    const r = await listExports();
    const x = r.items.find(i => i.bookId === bookId);
    // Cuốn đã có tệp xuất bằng giọng khác: giữ giọng đó để cả cuốn cùng một giọng (không xoá tệp cũ)
    const v = x ? { voice: x.voiceId, spk: x.speaker || 0, voiceName: x.voiceName } : cfg;
    if (cfg.clean && x) {
      for (const c of x.chapters) if (c.ch < ch - 1) await app.player.exportDelete(bookId, c.ch).catch(() => {});
    }
    if (r.running?.bookId === bookId) return; // đang xuất cuốn này: xong sẽ được gọi lại
    const have = new Set(x ? [...x.chapters.map(c => c.ch), ...(x.pending || [])] : []);
    const todo = []; let chars = 0;
    for (let i = ch + 1; i < bd.prep.length && i <= ch + cfg.n; i++) {
      if (have.has(i)) continue;
      const len = bd.prep[i].flat.reduce((a, s) => a + s.length, 0);
      if (todo.length && chars + len > EXPORT_MAX_CHARS) break;
      todo.push(i); chars += len;
    }
    if (!todo.length) return;
    await app.player.exportStart({
      bookId, title: bd.meta.title || '', author: bd.meta.author || '',
      voice: v.voice, speaker: v.spk, voiceName: v.voiceName || v.voice, total: bd.prep.length,
      chapters: todo.map(i => ({ ch: i, title: bd.prep[i].title, sentences: bd.prep[i].flat }))
    });
    st.list = null;
    if (isOpen()) renderFiles();
  } catch {} finally { auto.busy = false; }
}

/* ================= Trang Tệp nghe ================= */
const isOpen = () => !!$('#pgFiles') && !$('#pgFiles').hidden;
async function listExports() {
  if (!canExport()) return { items: [], bytes: 0 };
  try { const r = await app.player.exportList(); return { items: r.items || [], bytes: r.bytes || 0, running: r.running, freeBytes: r.freeBytes, limitMb: r.limitMb }; }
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
    (r.limitMb != null ? `<button type="button" class="xp-limit" id="xpLimit"><span><b>Giới hạn dung lượng</b><small>${r.limitMb ? `Đã dùng ${fmtSize(r.bytes || 0)} / ${fmtLimit(r.limitMb)} · vượt mức thì tự xoá chương đã nghe xong` : 'Không giới hạn · không tự xoá'}</small></span><svg class="ic st"><use href="#i-chev"/></svg></button>` : '') +
    (r.freeBytes ? `<p class="hint xp-free">Máy còn trống ${fmtSize(r.freeBytes)}. Mỗi giờ nghe chiếm khoảng ${fmtSize(3600 * BYTES_PER_SEC)}.</p>` : '');
  paintRun();
}

function fileCard(x, m) {
  const n = x.chapters.length, total = x.total || n;
  const cover = m ? app.coverHTML?.(m) || '' : `<span class="cover" style="--h:200"></span>`;
  const running = st.run?.bookId === x.bookId;
  const pend = x.pending?.length || 0;
  const status = x.error ? `<span class="xp-err">Lỗi: ${esc(x.error)}</span>`
    : running ? '<span class="tag">Đang xuất</span>' : pend ? `<span class="tag">Chờ xuất ${pend} phần</span>`
    : autoGet(x.bookId) ? `<span class="tag">Tự xuất ${autoGet(x.bookId).n} chương trước</span>` : '';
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
  const wait = p.wait === 'charge' ? ' · <b>chờ cắm sạc để làm tiếp</b>' : p.wait === 'low' ? ' · <b>pin yếu, cắm sạc để làm tiếp</b>' : '';
  el.innerHTML = `<div class="card xp-run"><div class="xp-run-h"><b>${p.wait ? 'Tạm dừng' : 'Đang xuất'}: ${esc(p.title || '')}</b>
      <button class="btn sm ghost" type="button" data-xact="cancel" data-xb="${esc(p.bookId)}">Huỷ</button></div>
    <div class="xp-bar"><i style="width:${p.pct || 0}%"></i></div>
    <small>${p.pct || 0}% · phần ${(p.chDone || 0) + 1}/${p.chTotal || 1}${p.chTitle ? ': ' + esc(p.chTitle) : ''}${p.etaSec != null && !p.wait ? ' · ' + fmtEta(p.etaSec) : ''}${wait}</small></div>`;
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
  if (e.target.closest('#xpLimit')) { limitSheet(); return; }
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
  const isAuto = e.bookId && autoGet(e.bookId);
  if (e.state === 'done' && !isAuto) toast(`Đã xuất xong “${e.title || 'tệp nghe'}”`);
  // Tự xuất: trong lúc xuất người nghe có thể đã sang chương khác → xuất bù cho đủ
  if (e.state === 'done' && isAuto && auto.ch[e.bookId] != null) setTimeout(() => autoAhead(e.bookId, auto.ch[e.bookId], true), 500);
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
  app.onListenPos = (bookId, ch) => { autoAhead(bookId, ch); };
  $('#pgFiles')?.addEventListener('click', onClick);
  $('#sheet').addEventListener('click', e => { if (e.target.closest('.xp-row [data-xact]')) onClick(e); });
  if (canExport()) app.player.onExport?.(onExport);
}
