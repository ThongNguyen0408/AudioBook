// [Vùng: GIỌNG ĐỌC] "So sánh giọng" ở Phòng thu: chọn 2–3 giọng (hoặc người đọc) rồi nghe cùng một câu
// lần lượt, sau đó bấm "Dùng" ở giọng ưng ý. Xong thì trả lại giọng đang dùng như trước.

import { app, R } from './core.js';
import { $, toast } from './ui.js';
import { esc } from './text.js';

const MAX = 3;
const SAMPLE = 'Đêm ấy trời mưa rất to. Ông lão ngồi bên bếp lửa, chậm rãi kể lại câu chuyện năm xưa.';
const st = { opts: [], pick: [], cur: null, running: false, stop: false, now: '' };

const key = o => o.id + '#' + o.spk;

async function options() {
  const r = await app.player.listVoices().catch(() => null);
  if (!r) return { list: [], cur: null };
  const list = [];
  if (app.player.kind === 'web') {
    const vi = r.voices.filter(v => /^vi/i.test(v.lang));
    for (const v of (vi.length ? vi : r.voices.slice(0, 6))) list.push({ id: v.id, spk: 0, name: v.name, sub: v.lang });
    return { list, cur: { id: r.current, spk: 0 } };
  }
  for (const v of r.voices) {
    if (v.id !== 'system' && (!v.installed || v.repairable)) continue;
    const names = v.speakerNames || [];
    if (names.length > 1) names.forEach((n, i) => list.push({ id: v.id, spk: i, name: n, sub: v.name }));
    else list.push({ id: v.id, spk: 0, name: v.id === 'system' ? 'Giọng Android' : v.name, sub: v.id === 'system' ? 'Có sẵn trong máy' : '' });
  }
  return { list, cur: { id: r.current, spk: r.speaker || 0 } };
}

async function render() {
  const box = $('#vcVoices'); if (!box) return;
  const { list, cur } = await options();
  st.opts = list; st.cur = cur;
  const keys = new Set(list.map(key));
  st.pick = st.pick.filter(k => keys.has(k));
  if (!st.pick.length) {
    // Mặc định: giọng đang dùng + vài giọng khác
    const ck = cur && key(cur);
    st.pick = [ck, ...list.map(key).filter(k => k !== ck)].filter(k => keys.has(k)).slice(0, MAX);
  }
  $('#secCompare').hidden = list.length < 2;
  paint();
  $('#vcCur').hidden = !R.sents?.length;
}

function paint() {
  const ck = st.cur && key(st.cur);
  $('#vcVoices').innerHTML = st.opts.map(o => {
    const k = key(o), on = st.pick.includes(k), n = st.pick.indexOf(k) + 1;
    return `<div class="vc-opt${on ? ' on' : ''}${st.now === k ? ' now' : ''}">
      <button type="button" class="vc-pick" data-vck="${esc(k)}" aria-pressed="${on}">
        <span class="vc-n" aria-hidden="true">${on ? n : ''}</span>
        <span class="vc-t"><b>${esc(o.name)}</b>${o.sub ? `<small>${esc(o.sub)}</small>` : ''}</span>
        ${k === ck ? '<span class="tag">Đang dùng</span>' : ''}
      </button>
      ${k !== ck && !st.running ? `<button type="button" class="btn sm" data-vcuse="${esc(k)}">Dùng</button>` : ''}
    </div>`;
  }).join('');
  const b = $('#vcPlay');
  b.lastChild.textContent = st.running ? 'Dừng' : `Nghe lần lượt${st.pick.length ? ` ${st.pick.length} giọng` : ''}`;
  b.disabled = !st.running && st.pick.length < 1;
}

function onPick(e) {
  const use = e.target.closest('[data-vcuse]');
  if (use) { useKey(use.dataset.vcuse); return; }
  const b = e.target.closest('[data-vck]'); if (!b || st.running) return;
  const k = b.dataset.vck;
  if (st.pick.includes(k)) st.pick = st.pick.filter(x => x !== k);
  else { st.pick.push(k); if (st.pick.length > MAX) st.pick.shift(); }
  paint();
}

async function useKey(k) {
  const o = st.opts.find(x => key(x) === k); if (!o) return;
  await app.player.useVoice(o.id, o.spk);
  st.cur = { id: o.id, spk: o.spk };
  toast(`Đang dùng giọng “${o.name}”`);
  paint(); app.renderVoiceNote?.(); app.onVoicesChanged?.();
}

async function run() {
  if (st.running) { st.stop = true; return; }
  const text = $('#vcText').value.trim() || SAMPLE;
  const p = app.player;
  if (R.playing) p.pause();
  st.running = true; st.stop = false;
  const back = st.cur;
  try {
    for (const k of [...st.pick]) {
      if (st.stop) break;
      const o = st.opts.find(x => key(x) === k); if (!o) continue;
      st.now = k; paint();
      await p.useVoice(o.id, o.spk);
      // Giọng AI cần nạp mô hình lần đầu (vài giây), nên chờ tới khi đọc xong thay vì đoán thời gian
      await p.previewWait(text, 90000);
      if (!st.stop) await new Promise(r => setTimeout(r, 500));
    }
  } finally {
    if (back) await p.useVoice(back.id, back.spk).catch(() => {});
    st.running = false; st.now = ''; paint();
  }
}

export function init() {
  app.renderCompare = render;
  $('#vcVoices')?.addEventListener('click', onPick);
  $('#vcPlay')?.addEventListener('click', run);
  $('#vcCur')?.addEventListener('click', () => {
    const t = R.sents?.[R.idx]?.textContent?.trim();
    if (t) $('#vcText').value = t;
  });
  $('#vcText').placeholder = SAMPLE;
}
