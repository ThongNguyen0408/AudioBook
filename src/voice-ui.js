// [Vùng: GIỌNG ĐỌC] Phần giọng đọc trong ngăn Cài đặt (#voiceBox) và ghi chú giọng ở tủ sách (#voiceNote).

import { app } from './core.js';
import { $, toast } from './ui.js';
import { esc } from './text.js';
import { isNative } from './player-native.js';
import * as ambient from './voice-ambient.js';
import * as dict from './voice-dict.js';
import * as compare from './voice-compare.js';
import * as exporter from './voice-export.js';

const dlState = {};
const lastErr = {};

async function renderVoiceNote() {
  const el = $('#voiceNote');
  if (isNative) {
    const r = await app.player.listVoices().catch(() => null);
    const cur = r?.voices.find(v => v.id === r.current);
    el.className = 'voice-note';
    el.innerHTML = cur && cur.id !== 'system'
      ? `<b>Đang dùng giọng AI “${esc(cur.name)}”.</b><span>Giọng nằm trong máy nên nghe không cần mạng.</span>`
      : r && r.voices.length > 1
        ? `<b>Đang dùng giọng đọc có sẵn của Android.</b><span>Bấm “Đổi giọng” hoặc nút hồ sơ ở Trang chủ để tải giọng AI tiếng Việt nghe tự nhiên hơn.</span>`
        : `<b>Đang dùng giọng đọc có sẵn của Android.</b><span>Giọng lấy từ bộ đọc văn bản của máy (Google, Samsung…), không cần tải thêm.</span>`;
    return;
  }
  el.className = 'voice-note';
  el.innerHTML = '<b>Bạn đang chạy thử trên trình duyệt.</b><span>Giọng đọc lấy từ trình duyệt. Bản Android dùng giọng AI sherpa-onnx và đọc được khi tắt màn hình.</span>';
}

async function renderVoices() {
  const player = app.player;
  const box = $('#voiceBox');
  let r;
  try { r = await player.listVoices(); } catch (e) { box.innerHTML = `<p class="hint">Không lấy được danh sách giọng: ${esc(e.message)}</p>`; return; }

  if (player.kind === 'web') {
    const groups = [['Tiếng Việt', v => /^vi/i.test(v.lang)], ['Tiếng Anh', v => /^en/i.test(v.lang)], ['Ngôn ngữ khác', v => !/^(vi|en)/i.test(v.lang)]];
    box.innerHTML = `<select id="voiceSel">${groups.map(([g, f]) => {
      const list = r.voices.filter(f); if (!list.length) return '';
      return `<optgroup label="${g}">${list.map(v => `<option value="${esc(v.id)}"${v.id === r.current ? ' selected' : ''}>${esc(v.name)} (${esc(v.lang)})</option>`).join('')}</optgroup>`;
    }).join('')}</select>
    <div class="vbtns"><button class="btn sm" type="button" data-preview>Nghe thử</button></div>`;
    $('#voiceSel').addEventListener('change', e => player.useVoice(e.target.value));
    return;
  }

  box.innerHTML = `<div class="vlist">${r.voices.map(v => {
    const sel = v.id === r.current;
    const d = dlState[v.id];
    let btns = '';
    if (v.id === 'system') btns = sel ? '' : `<button class="btn sm" type="button" data-use="system">Dùng giọng này</button>`;
    else if (d) btns = `<span class="hint">Đang tải… ${d.pct}%</span>`;
    else if (v.repairable) btns = `<button class="btn sm primary" type="button" data-dl="${v.id}">Sửa giọng</button><button class="btn sm ghost" type="button" data-rm="${v.id}">Xoá</button>`;
    else if (!v.installed) btns = `<button class="btn sm primary" type="button" data-dl="${v.id}">Tải về${v.downloadMb ? ` (${v.downloadMb} MB)` : ''}</button>`;
    else btns = (sel ? '' : `<button class="btn sm" type="button" data-use="${v.id}">Dùng giọng này</button>`) +
      `<button class="btn sm ghost" type="button" data-rm="${v.id}">Xoá (${v.sizeMb} MB)</button>`;
    const names = v.speakerNames || [];
    // Tốc độ đo trên chính máy này lúc đọc thử: dưới 1 là kịp đọc liền mạch
    const sp = v.installed && v.speed > 0 ? v.speed.toFixed(2).replace('.', ',') : '';
    const speed = !sp ? '' : v.kind === 'turbo'
      ? `<p class="hint">Trên máy này, tạo 1 giây giọng đọc mất ${sp} giây. ${
          v.speed <= 0.8 ? 'Máy đủ nhanh để đọc liền mạch.'
          : 'Máy tạo giọng chậm hơn tốc độ đọc, nên app tự tạo trước cả phần đang nghe (kể cả lúc tạm dừng) và chờ đủ rồi mới đọc để không bị ngắt. Lúc chờ, nút phát có vòng xoay "Đang tạo giọng". Muốn nghe ngay thì dùng bản Nhanh (Nano).'}</p>`
      : `<p class="hint">Trên máy này, ở mức chất lượng cao, tạo 1 giây giọng đọc mất ${sp} giây. ${
          v.speed <= 0.85 ? 'Máy đủ nhanh: app dùng mức chất lượng cao.'
          : v.speed <= 1.7 ? 'Chưa đủ nhanh để đọc liền mạch, nên app dùng mức nhanh (chất lượng giảm nhẹ).'
          : 'Máy này chậm với giọng này: dù dùng mức nhanh vẫn có thể bị ngắt giữa các câu.'}</p>`;
    // Mức diễn cảm (chỉ giọng Turbo): 0,5 đều · 0,8 vừa · 1,0 bay bổng
    const ex = r.expressive ?? 0.8;
    const expr = sel && v.kind === 'turbo'
      ? `<span class="lbl">Mức diễn cảm</span>
         <div class="seg three" id="exprSeg">${[[0.5, 'Đều'], [0.8, 'Vừa'], [1.0, 'Bay bổng']].map(([x, l]) =>
           `<button type="button" data-expr="${x}" aria-pressed="${Math.abs(ex - x) < 0.05}">${l}</button>`).join('')}</div>
         <p class="hint">Mức cao lên xuống giọng nhiều hơn. Thêm [cười], [thở dài], [hắng giọng] bằng "Sửa cách đọc" để giọng Turbo cười hay thở dài ở chỗ đó.</p>` : '';
    const speaker = sel && names.length > 1
      ? `<label class="lbl" for="spkSel">Người đọc</label>
         <select id="spkSel">${names.map((n, i) => `<option value="${i}"${i === r.speaker ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select>`
      : sel && v.speakers > 1
      ? `<label class="lbl" for="spkIn">Người đọc số <output id="spkOut">${r.speaker}</output></label>
         <input type="range" id="spkIn" min="0" max="${v.speakers - 1}" step="1" value="${r.speaker}">` : '';
    return `<div class="vitem${sel ? ' sel' : ''}" data-v="${v.id}">
      <div class="vhead"><b>${esc(v.name)}</b>${sel ? '<span class="tag">Đang dùng</span>' : ''}</div>
      <p>${esc(v.desc)}</p>
      ${d ? `<div class="dl"><i style="width:${d.pct}%"></i></div>` : ''}
      ${!d && lastErr[v.id] ? `<p class="verr" role="alert">${esc(lastErr[v.id])}</p>` : ''}
      ${!d && v.repairable && !lastErr[v.id] ? '<p class="hint">Giọng đã tải nhưng chưa dùng được. Bấm “Sửa giọng” để kiểm tra lại (không cần tải lại).</p>' : ''}
      ${speed}
      ${speaker}
      ${expr}
      <div class="vbtns">${btns}</div></div>`;
  }).join('')}</div>
  <div class="vbtns" style="margin-top:4px"><button class="btn sm" type="button" data-preview><svg class="ic"><use href="#i-play"/></svg>Nghe thử</button></div>
  ${r.cacheMb > 0 ? `<p class="hint">Giọng AI đã tạo trước: ${r.cacheMb} MB (tự xoá phần cũ khi quá 700 MB).
    <button class="btn sm ghost" type="button" id="prepClear">Xoá</button></p>` : ''}`;
  $('#prepClear')?.addEventListener('click', async () => { await player.clearPrepCache?.(); renderVoices(); });

  $('#spkSel')?.addEventListener('change', e => player.useVoice(r.current, +e.target.value));
  $('#exprSeg')?.addEventListener('click', async e => {
    const b = e.target.closest('[data-expr]'); if (!b) return;
    await player.setExpressive?.(+b.dataset.expr); renderVoices();
  });
  const spk = $('#spkIn');
  if (spk) {
    spk.addEventListener('input', e => { $('#spkOut').textContent = e.target.value; });
    spk.addEventListener('change', e => player.useVoice(r.current, +e.target.value));
  }
}

function updateDownload(e) {
  const pct = e.total < 0 ? 100 : e.total > 0 ? Math.floor(e.received / e.total * 100) : 0;
  dlState[e.id] = { pct };
  const bar = document.querySelector(`.vitem[data-v="${e.id}"] .dl i`);
  const txt = document.querySelector(`.vitem[data-v="${e.id}"] .vbtns .hint`);
  if (bar) bar.style.width = pct + '%'; else if (!$('#setDrawer').hidden) renderVoices();
  if (txt) txt.textContent = e.total < 0 ? 'Đang kiểm tra giọng…'
    : pct >= 100 ? 'Đang hoàn tất…' : `Đang tải… ${pct}% (${(e.received / 1048576).toFixed(0)} MB)`;
}

async function onVoiceClick(e) {
  const player = app.player;
  const dl = e.target.closest('[data-dl]'), use = e.target.closest('[data-use]'), rm = e.target.closest('[data-rm]');
  if (e.target.closest('[data-preview]')) { player.preview('Xin chào, đây là giọng đọc bạn vừa chọn. Chúc bạn nghe sách vui vẻ.'); return; }
  if (dl) {
    const id = dl.dataset.dl; dlState[id] = { pct: 0 }; renderVoices();
    try { await player.downloadVoice(id); delete dlState[id]; lastErr[id] = null; await player.useVoice(id, 0); toast('Giọng đã sẵn sàng và đang được dùng'); }
    catch (err) {
      delete dlState[id];
      // Giữ lỗi chi tiết ngay dưới giọng đó để đọc được (thông báo nổi tắt sau vài giây)
      lastErr[id] = err.message || 'Kiểm tra kết nối mạng rồi thử lại.';
      toast('Tải giọng thất bại', true);
    }
    renderVoices(); return;
  }
  if (use) { await player.useVoice(use.dataset.use, 0); renderVoices(); return; }
  if (rm) {
    if (!rm.classList.contains('armed')) {
      rm.classList.add('armed'); rm.textContent = 'Bấm lần nữa để xoá';
      setTimeout(() => { if (rm.isConnected) renderVoices(); }, 3000);
      return;
    }
    await player.deleteVoice(rm.dataset.rm); toast('Đã xoá giọng'); renderVoices();
  }
}

export function init() {
  app.renderVoiceNote = renderVoiceNote;
  app.renderVoices = renderVoices;            // gọi khi mở ngăn Cài đặt
  app.updateDownload = updateDownload;
  app.onVoicesChanged = () => { if (!$('#setDrawer').hidden) renderVoices(); if (!$('#pgStudio').hidden) app.renderCompare?.(); };
  $('#voiceBox').addEventListener('click', onVoiceClick);
  // Nhạc nền + Sửa cách đọc (khối [GIỌNG ĐỌC] trong ngăn Cài đặt)
  ambient.init();
  dict.init();
  compare.init();
  exporter.init();
}
