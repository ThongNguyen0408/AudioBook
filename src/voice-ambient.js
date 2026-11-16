// [Vùng: GIỌNG ĐỌC] Nhạc nền (mưa, sóng biển, gió, lửa, đêm rừng, tiếng ồn trắng/hồng/nâu) và âm lượng giọng đọc.
//
// Trên Android, âm thanh được tạo trong Kotlin (plugins/sherpa-tts/.../Ambient.kt) nên phát được khi tắt màn hình.
// Trên trình duyệt (chạy thử), lớp WebAmbient bên dưới tạo một đoạn 12 giây bằng cùng công thức rồi phát lặp lại.
// Thiết lập lưu trong localStorage (khoá dh:voice.ambient).

import { app } from './core.js';
import { LS } from './store.js';
import { $, toast, fmtSize } from './ui.js';
import { esc } from './text.js';
import { MUSIC, MUSIC_TYPES } from './voice-music.js';

export const AMBIENTS = [
  ['off', 'Tắt'], ['rain', 'Mưa'], ['ocean', 'Sóng biển'], ['wind', 'Gió'], ['fire', 'Lửa trại'],
  ['night', 'Đêm rừng'], ['white', 'Ồn trắng'], ['pink', 'Ồn hồng'], ['brown', 'Ồn nâu']
];

const KEY = 'voice.ambient';
export const ambientSettings = Object.assign(
  { type: 'off', volume: 0.35, alone: false, voiceVolume: 1 },
  LS.get(KEY, {})
);
const saveSettings = () => LS.set(KEY, ambientSettings);

/* ------------------------------------------------------------------ */
/* Bộ tạo âm (bản JavaScript của Ambient.kt, dùng khi chạy thử)        */
/* ------------------------------------------------------------------ */

const RATE = 22050;

function rng() {
  let x = (Math.random() * 0x7fffffff) | 1;
  return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x | 0) / 2147483648; };
}
const lowPass = hz => { let a = 0, y = 0; const set = h => { a = 1 - Math.exp(-2 * Math.PI * h / RATE); }; set(hz); return { set, f: x => (y += a * (x - y)) }; };
const bandPass = (hz, q) => {
  let f = 0, low = 0, band = 0;
  const set = h => { f = 2 * Math.sin(Math.PI * Math.min(h, RATE / 6) / RATE); }; set(hz);
  return { set, f: x => { low += f * band; const high = x - low - band / q; band += f * high; return band; } };
};
const drift = (r, sec) => {
  const period = RATE * sec; let v = r() * .5 + .5, target = r() * .5 + .5, t = 0;
  return () => { if (++t >= period) { t = 0; target = r() * .5 + .5; } v += (target - v) / (period * .5); return v; };
};
const white = () => { const r = rng(); return () => r() * .35; };
const pink = () => {
  const r = rng(); let b0 = 0, b1 = 0, b2 = 0;
  return () => { const w = r(); b0 = .99765 * b0 + w * .099046; b1 = .963 * b1 + w * .2965164; b2 = .57 * b2 + w * 1.0526913; return (b0 + b1 + b2 + w * .1848) * .12; };
};
const brown = () => { const r = rng(); let y = 0; return () => (y = (y + .02 * r()) / 1.02) * 2.6; };

const GENS = {
  white, pink, brown,
  rain() {
    const r = rng(), p = pink(), hp = lowPass(500), lp = lowPass(5200), rum = brown(), inten = drift(r, 6), bp = bandPass(2500, 2.5);
    let env = 0, decay = .99;
    return () => {
      const k = .65 + .35 * inten(), n = p();
      const hiss = lp.f(n - hp.f(n)) * 2.2 * k;
      if (r() * .5 + .5 < 40 / RATE * k) { env = .25 + .75 * (r() * .5 + .5); decay = .985 + .012 * (r() * .5 + .5); bp.set(1200 + 4000 * (r() * .5 + .5)); }
      env *= decay;
      return hiss + bp.f(r() * env) * .54 + rum() * .25;
    };
  },
  ocean() {
    const r = rng(), p = pink(), b = brown(), lp = lowPass(400);
    let ph = 0, period = 9, t = 0;
    return () => {
      ph += 1 / (RATE * period); if (ph >= 1) { ph -= 1; period = 7 + 5 * (r() * .5 + .5); }
      const sw = ph < .6 ? ph / .6 : 1 - (ph - .6) / .4, env = .12 + .88 * sw * sw;
      if (++t >= 64) { t = 0; lp.set(250 + 2200 * env); }
      return lp.f(p() * .8 + b() * .6) * (.4 + 1.4 * env);
    };
  },
  wind() {
    const r = rng(), p = pink(), gust = drift(r, 4), tone = drift(r, 7), bp = bandPass(500, 3), body = lowPass(300);
    let t = 0;
    return () => {
      const g = gust(), f = tone();
      if (++t >= 32) { t = 0; bp.set(220 + 700 * f + 300 * g); }
      const n = p();
      return bp.f(n) * (.6 + 1.6 * g) + body.f(n) * .5 * (.3 + g);
    };
  },
  fire() {
    const r = rng(), b = brown(), roar = lowPass(180), flick = drift(r, .7), hp = lowPass(1500);
    let env = 0, decay = .9, tone = 0, burst = 0;
    const spark = big => { env = big ? .9 + .1 * (r() * .5 + .5) : .15 + .45 * (r() * .5 + .5); decay = big ? .9965 : .97 + .025 * (r() * .5 + .5); tone = big ? r() * .3 : 0; };
    return () => {
      const base = roar.f(b() * 2) * (.5 + .5 * flick());
      const u = r() * .5 + .5;
      if (burst > 0 && u < .0015) { burst--; spark(false); }
      else if (u < 6 / RATE) { burst = ((r() * .5 + .5) * 4) | 0; spark((r() * .5 + .5) < .08); }
      env *= decay;
      const n = r();
      return base * 1.1 + (n - hp.f(n)) * env + tone * env;
    };
  },
  night() {
    const w = GENS.wind(), c1 = cricket(4300, .85, .18), c2 = cricket(4700, 1.3, .1);
    return () => w() * .35 + c1() + c2();
  }
};
Object.assign(GENS, MUSIC); // nhạc theo thể loại truyện (voice-music.js)
const isMusic = t => t in MUSIC;
function cricket(hz, gap, amp) {
  const r = rng(), lvl = drift(r, 10), pLen = RATE * .018 | 0, pGap = RATE * .03 | 0;
  let ph = 0, t = 0, next = RATE * gap | 0, pulses = 0, pt = 0, level = 1;
  return () => {
    if (!pulses) {
      if (++t >= next) { t = 0; pulses = 3 + ((r() * .5 + .5) * 2 | 0); pt = 0; next = RATE * gap * (.8 + .4 * (r() * .5 + .5)) | 0; level = .3 + .7 * lvl(); }
      return 0;
    }
    if (++pt >= pLen + pGap) { pt = 0; pulses--; }
    if (pt >= pLen) return 0;
    ph += hz / RATE; if (ph >= 1) ph -= 1;
    const e = Math.sin(Math.PI * pt / pLen);
    return Math.sin(2 * Math.PI * ph) * e * e * amp * level;
  };
}

/** Tạo một đoạn lặp liền mạch (đầu và cuối được trộn vào nhau). */
function renderLoop(ctx, type, seconds = 12) {
  const n = RATE * seconds, fade = RATE * 1.5 | 0;
  const g = GENS[type](), raw = new Float32Array(n + fade);
  for (let i = 0; i < RATE * 2; i++) g();          // bỏ 2 giây đầu cho các bộ lọc ổn định
  for (let i = 0; i < raw.length; i++) raw[i] = g();
  const buf = ctx.createBuffer(1, n, RATE), out = buf.getChannelData(0);
  for (let i = 0; i < n; i++) {
    let v = raw[i];
    if (i < fade) { const x = i / fade; v = v * x + raw[n + i] * (1 - x); }
    out[i] = Math.max(-1, Math.min(1, v));
  }
  return buf;
}

/** Nhạc nền cho bản chạy thử trên trình duyệt (WebAudio). */
export class WebAmbient {
  constructor() { this.ctx = null; this.src = null; this.gain = null; this.type = 'off'; this.volume = .35; this.alone = false; this.narrating = false; this.previewT = 0; this.cache = {}; }

  configure({ type, volume, alone, preview } = {}) {
    if (type != null) this.type = type;
    if (volume != null) this.volume = volume;
    if (alone != null) this.alone = alone;
    clearTimeout(this.previewT);
    if (preview && !this.narrating && this.type !== 'off') {
      this.previewing = true;
      this.previewT = setTimeout(() => { this.previewing = false; this.update(); }, 8000);
    }
    this.update();
  }
  onNarration(playing) { this.narrating = playing; if (playing) this.armed = true; this.update(); }

  update() {
    const want = this.type !== 'off' && (this.narrating || this.previewing || (this.alone && this.armed));
    if (!want) { this.fadeOut(); return; }
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
        this.ctx = new AC();
      }
      this.ctx.resume?.();
      if (!this.src || this.srcType !== this.type) {
        this.fadeOut();
        if (!GENS[this.type]) return; // nhạc tự thêm (user:…) chỉ có trên Android
        const buf = this.cache[this.type] || (this.cache[this.type] = renderLoop(this.ctx, this.type, isMusic(this.type) ? 60 : 12));
        const src = this.ctx.createBufferSource(), gain = this.ctx.createGain();
        src.buffer = buf; src.loop = true; gain.gain.value = 0;
        src.connect(gain).connect(this.ctx.destination); src.start();
        this.src = src; this.gain = gain; this.srcType = this.type;
      }
      this.gain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, .4);
    } catch { /* trình duyệt không hỗ trợ WebAudio: bỏ qua */ }
  }
  fadeOut() {
    if (!this.src) return;
    const { src, gain } = this, t = this.ctx.currentTime;
    gain.gain.setTargetAtTime(0, t, .3);
    try { src.stop(t + 1.5); } catch {}
    this.src = null; this.gain = null; this.srcType = null;
  }
}

/* ------------------------------------------------------------------ */
/* Giao diện trong ngăn Cài đặt                                        */
/* ------------------------------------------------------------------ */

const pct = v => Math.round(v * 100) + '%';

/** Nhạc người dùng tự thêm: [{ id, name, bytes }]. */
let userTracks = [];
const canUser = () => !!app.player?.ambientPick;

function sync() {
  const s = ambientSettings;
  for (const b of document.querySelectorAll('#ambField [data-amb]')) b.setAttribute('aria-pressed', String(b.dataset.amb === s.type));
  $('#ambVol').value = Math.round(s.volume * 100); $('#ambVolOut').textContent = pct(s.volume);
  $('#voiceVol').value = Math.round(s.voiceVolume * 100); $('#voiceVolOut').textContent = pct(s.voiceVolume);
  $('#ambAlone').checked = !!s.alone;
  $('#ambMore').hidden = s.type === 'off';
}

function renderUser() {
  const box = $('#ambUser'); if (!box) return;
  if (!canUser()) { box.innerHTML = '<p class="hint">Thêm nhạc riêng chỉ có trên bản Android.</p>'; return; }
  box.innerHTML = userTracks.map(t => `<div class="amb-track" data-uid="${esc(t.id)}">
      <button type="button" class="amb-pick" data-amb="user:${esc(t.id)}" aria-pressed="false"><svg class="ic st" aria-hidden="true"><use href="#a-user"/></svg>
        <span><b>${esc(t.name)}</b><small>${fmtSize(t.bytes)}</small></span></button>
      <button type="button" class="iconbtn" data-uact="rename" aria-label="Đổi tên"><svg class="ic st"><use href="#a-edit"/></svg></button>
      <button type="button" class="iconbtn" data-uact="del" aria-label="Xoá"><svg class="ic st"><use href="#i-trash"/></svg></button>
    </div>`).join('') +
    `<button type="button" class="amb-add" id="ambAdd"><svg class="ic" aria-hidden="true"><use href="#i-plus"/></svg>Thêm nhạc từ máy</button>`;
  sync();
}

async function loadUser() {
  if (!canUser()) { renderUser(); return; }
  userTracks = await app.player.ambientList();
  // Bản đang chọn đã bị xoá: tắt nhạc nền
  const t = ambientSettings.type;
  if (t.startsWith('user:') && !userTracks.some(x => 'user:' + x.id === t)) { ambientSettings.type = 'off'; apply(false); }
  renderUser();
}

async function onUserClick(e) {
  if (e.target.closest('#ambAdd')) {
    let r;
    try { r = await app.player.ambientPick(); } catch (err) { toast(err?.message || 'Không thêm được tệp này', true); return; }
    if (!r || r.cancelled) return;
    await loadUser();
    ambientSettings.type = 'user:' + r.id; apply(true);
    toast(`Đã thêm “${r.name}”`);
    return;
  }
  const act = e.target.closest('[data-uact]'); if (!act) return;
  const id = act.closest('[data-uid]').dataset.uid, t = userTracks.find(x => x.id === id); if (!t) return;
  if (act.dataset.uact === 'rename') {
    const name = (window.prompt('Tên bản nhạc', t.name) || '').trim();
    if (!name || name === t.name) return;
    try { await app.player.ambientRename(id, name); } catch (err) { toast(err?.message || 'Không đổi tên được', true); }
    await loadUser();
    return;
  }
  // Xoá: bấm lần đầu để "lên cò", bấm lần nữa mới xoá
  if (!act.classList.contains('armed')) {
    act.classList.add('armed'); toast('Bấm lần nữa để xoá bản nhạc này');
    setTimeout(() => act.classList.remove('armed'), 3000);
    return;
  }
  try { await app.player.ambientDelete(id); } catch (err) { toast(err?.message || 'Không xoá được', true); }
  if (ambientSettings.type === 'user:' + id) { ambientSettings.type = 'off'; apply(false); }
  await loadUser();
}

function apply(preview) {
  saveSettings(); sync();
  const s = ambientSettings;
  app.player?.setAmbient?.({ type: s.type, volume: s.volume, alone: s.alone, preview });
}

export function init() {
  const grid = $('#ambGrid');
  if (!grid) return;
  const btn = ([id, name]) =>
    `<button type="button" data-amb="${id}" aria-pressed="false"><svg class="ic st" aria-hidden="true"><use href="#a-${id}"/></svg><span>${name}</span></button>`;
  grid.innerHTML = AMBIENTS.map(btn).join('');
  $('#ambMusic').innerHTML = MUSIC_TYPES.map(btn).join('');
  $('#ambField').addEventListener('click', e => {
    const b = e.target.closest('[data-amb]');
    if (b) { ambientSettings.type = b.dataset.amb; apply(true); return; }
    onUserClick(e);
  });
  loadUser();
  $('#ambVol').addEventListener('input', e => { ambientSettings.volume = +e.target.value / 100; $('#ambVolOut').textContent = pct(ambientSettings.volume); });
  $('#ambVol').addEventListener('change', () => apply(true));
  $('#voiceVol').addEventListener('input', e => {
    ambientSettings.voiceVolume = +e.target.value / 100; $('#voiceVolOut').textContent = pct(ambientSettings.voiceVolume);
  });
  $('#voiceVol').addEventListener('change', () => { saveSettings(); app.player?.setVoiceVolume?.(ambientSettings.voiceVolume); });
  $('#ambAlone').addEventListener('change', e => { ambientSettings.alone = e.target.checked; apply(false); });
  sync();
  // Gửi thiết lập đã lưu cho bộ phát lúc mở app (không phát thử)
  app.player?.setAmbient?.({ ...ambientSettings, preview: false });
  app.player?.setVoiceVolume?.(ambientSettings.voiceVolume);
  app.setAmbient = o => { Object.assign(ambientSettings, o); apply(!!o.preview); };
}
