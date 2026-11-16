// [Vùng: GIỌNG ĐỌC] Nhạc nền (âm thanh thiên nhiên, nhạc do máy tạo, nhạc người dùng tự thêm) và âm lượng giọng đọc.
//
// Trên Android: vài âm thanh cơ bản (NATIVE) được Kotlin tạo trực tiếp (Ambient.kt). Các âm thanh và bản nhạc còn lại
// được tạo ở đây thành một đoạn lặp liền mạch, gửi xuống plugin lưu lại (AmbientGen.kt) rồi phát lặp,
// nên vẫn phát khi tắt màn hình. Chỉ tạo một lần cho mỗi bản (mất vài giây), lần sau phát ngay.
// Trên trình duyệt (chạy thử), lớp WebAmbient bên dưới tạo đoạn lặp bằng cùng công thức rồi phát.
// Thiết lập lưu trong localStorage (khoá dh:voice.ambient).

import { app } from './core.js';
import { LS } from './store.js';
import { $, toast, fmtSize } from './ui.js';
import { esc } from './text.js';
import { MUSIC, MUSIC_GROUPS } from './voice-music.js';

/** Âm thanh thiên nhiên hiện trong bảng chọn. */
export const SOUNDS = [
  ['rain', 'Mưa rơi'], ['storm', 'Giông bão'], ['wind', 'Gió núi'], ['city', 'Phố xá'], ['ocean', 'Sóng biển'], ['fire', 'Lửa trại'],
  ['cave', 'Hang động'], ['night', 'Đêm hè'], ['birds', 'Rừng chim'], ['stream', 'Suối chảy'], ['eaves', 'Mưa mái hiên'], ['brown', 'Ồn nâu']
];
/** Loại do Kotlin tạo trực tiếp (Ambient.kt); loại khác phải tạo sẵn đoạn lặp rồi gửi xuống. */
const NATIVE = new Set(['off', 'rain', 'ocean', 'wind', 'fire', 'night', 'white', 'pink', 'brown']);
/** Tăng số này khi sửa công thức nhạc/âm thanh để máy tạo lại đoạn lặp đã lưu. */
const GEN_VER = 1;
const NAMES = Object.fromEntries([...SOUNDS, ...MUSIC_GROUPS.flatMap(g => g[1])]);

const KEY = 'voice.ambient';
export const ambientSettings = Object.assign(
  { type: 'off', volume: 0.35, alone: false, voiceVolume: 1 },
  LS.get(KEY, {})
);
// Ồn trắng / ồn hồng không còn trong bảng chọn: chuyển sang ồn nâu (êm hơn)
if (ambientSettings.type === 'white' || ambientSettings.type === 'pink') ambientSettings.type = 'brown';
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
  },
  /** Giông bão: mưa nặng hạt, gió, sấm ì ầm xa (không có tiếng nổ chát chúa). */
  storm() {
    const r = rng(), rain = GENS.rain(), w = GENS.wind(), b = brown(), lp = lowPass(120), lp2 = lowPass(60);
    let env = 0, decay = .9999, next = RATE * 6, swell = 0, sw = 0;
    return () => {
      if (--next <= 0) { next = RATE * (14 + 22 * (r() * .5 + .5)) | 0; swell = .5 + .5 * (r() * .5 + .5); sw = 0; decay = 1 - 1 / (RATE * (2 + 2 * (r() * .5 + .5))); }
      if (swell) { sw += 1 / (RATE * .6); env += (swell - env) * .0005; if (sw >= 1) swell = 0; }
      env *= decay;
      const n = b();
      const thunder = lp.f(n * 3) * env * (.7 + .3 * Math.sin(sw * 40)) + lp2.f(n * 4) * env;
      return (rain() * 1.1 + w() * .3 + thunder * .8) * .6;
    };
  },
  /** Phố xá về đêm: dòng xe xa ù ù, thỉnh thoảng một chiếc chạy ngang, tiếng người rất nhỏ. */
  city() {
    const r = rng(), b = brown(), p = pink(), hum = lowPass(260), road = drift(r, 8), bp = bandPass(600, 1.5), talk = bandPass(450, 4), tlk = drift(r, 3);
    const cars = [0, 1].map(() => ({ t: 0, len: 1, on: false, bp: bandPass(300, 2) }));
    return () => {
      let s = hum.f(b() * 2) * (.6 + .4 * road()) * 1.4;
      for (const c of cars) {
        if (!c.on) { if (r() * .5 + .5 < .25 / RATE) { c.on = true; c.t = 0; c.len = RATE * (4 + 5 * (r() * .5 + .5)); } continue; }
        const x = c.t++ / c.len; if (x >= 1) { c.on = false; continue; }
        const e = Math.sin(Math.PI * x) ** 2;
        if ((c.t & 63) === 0) c.bp.set(250 + 500 * e);
        s += c.bp.f(p()) * e * 1.6;
      }
      const tl = tlk();
      return (s + bp.f(p()) * .15 + talk.f(r()) * .05 * tl * tl) * .5;
    };
  },
  /** Hang động: giọt nước rơi vọng dài, gió trầm luồn qua khe đá. */
  cave() {
    const r = rng(), p = pink(), drone = bandPass(140, 6), lvl = drift(r, 9);
    const dl = new Float32Array(RATE * .23 | 0), dl2 = new Float32Array(RATE * .37 | 0); let i1 = 0, i2 = 0, lp = 0;
    let ph = 0, f = 0, env = 0, next = RATE;
    return () => {
      if (--next <= 0) { next = RATE * (.4 + 2.2 * (r() * .5 + .5)) | 0; f = 900 + 1600 * (r() * .5 + .5); env = .3 + .7 * (r() * .5 + .5); ph = 0; }
      let drop = 0;
      if (env > .001) { f *= .99993; ph += f / RATE; if (ph >= 1) ph -= 1; env *= .9985; drop = Math.sin(2 * Math.PI * ph) * env * .35; }
      const y1 = dl[i1], y2 = dl2[i2];
      lp += .3 * ((y1 + y2) * .5 - lp);
      dl[i1] = drop + lp * .55; dl2[i2] = drop + lp * .5;
      if (++i1 >= dl.length) i1 = 0; if (++i2 >= dl2.length) i2 = 0;
      return drop + (y1 + y2) * .45 + drone.f(p()) * (.4 + .6 * lvl()) * 1.2;
    };
  },
  /** Rừng chim: vài loài chim hót lúc gần lúc xa trên nền lá xào xạc. */
  birds() {
    const r = rng(), leaves = GENS.wind();
    const birds = [
      { f: 3200, sweep: 1600, len: .09, gap: .07, notes: [3, 6], amp: .16, every: 4 },
      { f: 2400, sweep: -900, len: .22, gap: .15, notes: [2, 3], amp: .13, every: 6 },
      { f: 4300, sweep: 600, len: .04, gap: .05, notes: [6, 12], amp: .07, every: 5 }
    ].map(b => ({ ...b, n: 0, t: 0, ph: 0, wait: RATE * b.every * (r() * .5 + .5) | 0, far: 1, base: b.f }));
    return () => {
      let s = leaves() * .25;
      for (const b of birds) {
        if (!b.n) { if (--b.wait <= 0) { b.n = b.notes[0] + ((r() * .5 + .5) * (b.notes[1] - b.notes[0] + 1) | 0); b.t = 0; b.far = .3 + .7 * (r() * .5 + .5); b.base = b.f * (.92 + .16 * (r() * .5 + .5)); } continue; }
        const L = b.len * RATE, G = b.gap * RATE, x = b.t / L;
        if (x < 1) {
          const fq = b.base + b.sweep * x + 120 * Math.sin(x * 40);
          b.ph += fq / RATE; if (b.ph >= 1) b.ph -= 1;
          s += Math.sin(2 * Math.PI * b.ph) * Math.sin(Math.PI * x) ** 2 * b.amp * b.far;
        }
        if (++b.t >= L + G) { b.t = 0; if (--b.n === 0) b.wait = RATE * b.every * (.5 + (r() * .5 + .5)) | 0; }
      }
      return s * 2;
    };
  },
  /** Suối chảy: nhiều dải nước róc rách, sủi bọt nhỏ, đều mà không đơn điệu. */
  stream() {
    const r = rng(), p = pink(), body = lowPass(900), hp = lowPass(250);
    const bands = [500, 900, 1500, 2400].map(h => ({ bp: bandPass(h, 5), h, g: 0, gT: 0 }));
    let t = 0, bph = 0, bf = 0, benv = 0;
    return () => {
      const n = p();
      if (++t >= 128) {
        t = 0;
        for (const b of bands) { if (r() * .5 + .5 < .08) b.gT = (r() * .5 + .5) ** 2; b.bp.set(b.h * (.8 + .4 * (r() * .5 + .5))); }
      }
      let s = body.f(n) - hp.f(n);
      for (const b of bands) { b.g += (b.gT - b.g) * .002; s += b.bp.f(r()) * b.g * .5; }
      if (r() * .5 + .5 < 9 / RATE) { bf = 600 + 1400 * (r() * .5 + .5); benv = .2; }
      if (benv > .001) { bf *= 1.0004; bph += bf / RATE; if (bph >= 1) bph -= 1; benv *= .996; s += Math.sin(2 * Math.PI * bph) * benv; }
      return s * .65;
    };
  },
  /** Mưa mái hiên: mưa nhẹ, nước nhỏ giọt tí tách xuống chậu, xuống thềm. */
  eaves() {
    const r = rng(), rain = GENS.rain(), drops = [0, 1, 2].map(() => ({ ph: 0, f: 0, env: 0 }));
    return () => {
      let s = rain() * .45;
      if (r() * .5 + .5 < 2.2 / RATE) { const d = drops[(r() * .5 + .5) * 3 | 0]; d.f = 500 + 900 * (r() * .5 + .5); d.env = .25 + .35 * (r() * .5 + .5); }
      for (const d of drops) {
        if (d.env < .001) continue;
        d.f *= 1.00005; d.ph += d.f / RATE; if (d.ph >= 1) d.ph -= 1; d.env *= .9975;
        s += Math.sin(2 * Math.PI * d.ph) * d.env * .5;
      }
      return s * 1.6;
    };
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

/** Độ dài đoạn lặp: nhạc dài hơn để ít thấy lặp lại. */
const loopSeconds = t => t in MUSIC ? 120 : 60;
const tick = () => new Promise(r => setTimeout(r, 0));

/**
 * Như renderLoop nhưng cho ra PCM 16 bit, và chia nhỏ việc tính (nhường máy mỗi ~1 giây âm thanh)
 * để giao diện không bị đơ trong lúc tạo. Đỉnh âm được nén mềm (tanh) thay vì cắt.
 */
async function renderPcm(type, seconds) {
  const n = RATE * seconds, fade = RATE * 1.5 | 0, step = RATE;
  const g = GENS[type](), raw = new Float32Array(n + fade);
  for (let i = 0; i < RATE * 2; i++) g();
  for (let i = 0; i < raw.length; i += step) {
    const end = Math.min(raw.length, i + step);
    for (let j = i; j < end; j++) raw[j] = g();
    await tick();
  }
  const out = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    let v = raw[i];
    if (i < fade) { const x = i / fade; v = v * x + raw[n + i] * (1 - x); }
    out[i] = Math.tanh(v) * 32000;
  }
  return new Uint8Array(out.buffer);
}
function b64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Bản đang được tạo: loại → Promise<boolean>. */
const building = {};
/** Có cần tạo sẵn đoạn lặp cho loại này (chỉ trên Android) không. */
const needsGen = t => !!app.player?.ambientCache && !NATIVE.has(t) && !t.startsWith('user:') && !!GENS[t];

/** Bảo đảm plugin đã có đoạn lặp của loại `type` (tạo và gửi xuống nếu chưa). Trả về false nếu lỗi. */
function ensureNative(type, quiet) {
  if (!needsGen(type)) return Promise.resolve(true);
  if (building[type]) return building[type];
  const p = app.player;
  building[type] = (async () => {
    if (await p.ambientHas(type, GEN_VER)) return true;
    sync();
    if (!quiet) toast(`Đang tạo “${NAMES[type] || type}”… (chỉ lần đầu, vài giây)`);
    const bytes = await renderPcm(type, loopSeconds(type)), CH = 192 * 1024;
    for (let i = 0, part = 0; i < bytes.length; i += CH, part++) {
      await p.ambientCache(type, GEN_VER, part, b64(bytes.subarray(i, i + CH)), i + CH >= bytes.length);
    }
    return true;
  })().catch(err => { if (!quiet) toast(err?.message || 'Không tạo được nhạc nền', true); return false; })
    .finally(() => { delete building[type]; sync(); });
  return building[type];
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
  if (!$('#ambField')) return;
  for (const b of document.querySelectorAll('#ambField [data-amb]')) {
    b.setAttribute('aria-pressed', String(b.dataset.amb === s.type));
    b.classList.toggle('busy', b.dataset.amb in building);
  }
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

let applyTok = 0;
/** Lưu thiết lập và gửi cho bộ phát (trên Android, tạo sẵn đoạn lặp trước nếu cần). */
async function apply(preview, quiet) {
  saveSettings(); sync();
  const s = ambientSettings, tok = ++applyTok;
  if (needsGen(s.type)) {
    const ok = await ensureNative(s.type, quiet);
    if (tok !== applyTok) return; // người dùng đã chọn bản khác trong lúc chờ
    if (!ok) return;
  }
  app.player?.setAmbient?.({ type: s.type, volume: s.volume, alone: s.alone, preview });
}

export function init() {
  const box = $('#ambGroups');
  if (!box) return;
  const btn = ([id, name]) =>
    `<button type="button" data-amb="${id}" aria-pressed="false"><svg class="ic st" aria-hidden="true"><use href="#a-${id}"/></svg><span>${name}</span></button>`;
  const group = (title, list) =>
    `<span class="lbl amb-sub">${title}</span><div class="amb-grid" role="group" aria-label="${title}">${list.map(btn).join('')}</div>`;
  box.innerHTML = MUSIC_GROUPS.map(([t, l]) => group(t, l)).join('') + group('Âm thanh', SOUNDS);
  $('#ambField').addEventListener('click', e => {
    const b = e.target.closest('[data-amb]');
    if (b) {
      // Bấm lại bản đang phát thì tắt
      const t = b.dataset.amb;
      ambientSettings.type = t === ambientSettings.type && t !== 'off' ? 'off' : t;
      apply(true);
      return;
    }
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
  // Gửi thiết lập đã lưu cho bộ phát lúc mở app (không phát thử; tạo lại đoạn lặp nếu đã bị dọn)
  apply(false, true);
  app.player?.setVoiceVolume?.(ambientSettings.voiceVolume);
  app.setAmbient = o => { Object.assign(ambientSettings, o); apply(!!o.preview); };
}
