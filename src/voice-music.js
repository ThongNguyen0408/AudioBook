// [Vùng: GIỌNG ĐỌC] Nhạc nền do máy tự tạo bằng công thức (không dùng tệp nhạc), êm dịu để làm nền nghe truyện.
//
// Trình duyệt phát trực tiếp; trên Android, voice-ambient.js tạo sẵn một đoạn lặp khoảng 2 phút từ công thức này
// rồi gửi xuống plugin (AmbientGen.kt) để phát cả khi tắt màn hình.
// Mỗi hàm trong MUSIC trả về một hàm next() cho ra từng mẫu âm thanh (22 050 Hz, mono, khoảng -1..1).

/** Các nhóm nhạc hiện trong bảng chọn: [mã, tên]. Mã cũ (tienhiep, kiemhiep...) giữ nguyên để không mất lựa chọn đã lưu. */
export const MUSIC_GROUPS = [
  ['Nhạc · châu Á, cổ trang', [['kiemhiep', 'Hào hùng'], ['satruong', 'Sa trường'], ['tienhiep', 'Núi tiên'], ['quenha', 'Quê nhà'], ['chuongsom', 'Chuông sớm'], ['trathat', 'Trà thất']]],
  ['Nhạc · phương Tây, hiện đại', [['phepthuat', 'Phép thuật'], ['vientuong', 'Viễn tưởng'], ['kinhdi', 'U ám'], ['trinhtham', 'Đêm sương'], ['jazz', 'Jazz đêm'], ['lofi', 'Lo-fi']]],
  ['Nhạc · cảm xúc', [['ngontinh', 'Lãng mạn'], ['manmac', 'Man mác'], ['thuvien', 'Thư viện'], ['emdem', 'Êm đềm'], ['phieuluu', 'Phiêu lưu'], ['codien', 'Cổ điển']]]
];
export const MUSIC_TYPES = MUSIC_GROUPS.flatMap(g => g[1]);
const RATE = 22050, TAU = 2 * Math.PI;
const hz = m => 440 * Math.pow(2, (m - 69) / 12);

function rng() {
  let x = (Math.random() * 0x7fffffff) | 1;
  const next = () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x | 0) / 2147483648; };
  return { next, unit: () => next() * .5 + .5, pick: a => a[Math.min(a.length - 1, (next() * .5 + .5) * a.length | 0)] };
}

/** Dây gảy (Karplus–Strong): tiếng đàn tranh, tỳ bà. */
function pluck(r) {
  const buf = new Float32Array(RATE / 40 + 2 | 0);
  let n = 2, p = 0, damp = .996, amp = 0, life = 0;
  return {
    hit(f, a, d = .996) {
      n = Math.max(2, Math.min(buf.length, RATE / f | 0));
      let prev = 0;
      for (let i = 0; i < n; i++) { prev = (prev + r.next()) * .5; buf[i] = prev; } // lọc bớt tiếng chói lúc gảy
      p = 0; damp = d; amp = a; life = RATE * 6;
    },
    next() {
      if (life <= 0) return 0;
      life--;
      const q = p + 1 >= n ? 0 : p + 1;
      const v = (buf[p] + buf[q]) * .5 * damp;
      buf[p] = v; p = q;
      return v * amp;
    }
  };
}

/** Nốt ngân rồi tắt dần (piano mềm, chuông, kèn): sóng sin + 2 bồi âm. */
function tone() {
  let ph = 0, inc = 0, env = 0, decay = 0, att = 1, attStep = 1, amp = 0, h2 = 0, h3 = 0, live = false;
  return {
    hit(f, a, sec, b2 = 0, b3 = 0, attack = .005) {
      inc = f / RATE; amp = a; env = 1; decay = Math.exp(-6.9 / (sec * RATE)); h2 = b2; h3 = b3;
      att = 0; attStep = 1 / Math.max(1, attack * RATE); live = true;
    },
    next() {
      if (!live) return 0;
      ph += inc; if (ph >= 1) ph -= 1;
      if (att < 1) att = Math.min(1, att + attStep);
      env *= decay; if (env < .0005) live = false;
      const x = TAU * ph;
      return (Math.sin(x) + h2 * Math.sin(2 * x) + h3 * Math.sin(3 * x)) * env * att * amp;
    }
  };
}

/** Nốt ngân dài (sáo, đệm dây): âm lượng lên xuống từ từ, có thể rung nhẹ. */
function osc(h2 = 0, vibHz = 0, vibDepth = 0) {
  let ph = 0, inc = 0, g = 0, target = 0, vp = 0, slew = 1 / (RATE * .5);
  return {
    set(f) { inc = f / RATE; },
    to(v, sec = .5) { target = v; slew = 1 / (RATE * sec); },
    next() {
      g += (target - g) * slew * 3;
      if (g < .00005 && target === 0) return 0;
      let k = inc;
      if (vibHz) { vp += vibHz / RATE; if (vp >= 1) vp -= 1; k *= 1 + vibDepth * Math.sin(TAU * vp); }
      ph += k; if (ph >= 1) ph -= 1;
      const x = TAU * ph;
      return (Math.sin(x) + h2 * Math.sin(2 * x)) * g;
    }
  };
}

/** Tiếng trống trầm: sóng sin trượt từ f0 xuống f1. */
function thump() {
  let ph = 0, f = 0, f1 = 0, k = 1, env = 0, decay = 0, amp = 0;
  return {
    hit(f0, fEnd, a, sec) { f = f0; f1 = fEnd; k = Math.exp(-6.9 / (sec * .4 * RATE)); env = 1; decay = Math.exp(-6.9 / (sec * RATE)); amp = a; ph = 0; },
    next() {
      if (env < .0005) return 0;
      f = f1 + (f - f1) * k;
      ph += f / RATE; if (ph >= 1) ph -= 1;
      env *= decay;
      return Math.sin(TAU * ph) * env * amp;
    }
  };
}

/** Tiếng vọng (một đường trễ có hồi tiếp, lọc bớt âm cao): tạo cảm giác không gian. */
function echo(sec, fb, mix) {
  const buf = new Float32Array(RATE * sec | 0);
  let p = 0, lp = 0;
  return x => {
    const y = buf[p];
    lp += .35 * (y - lp);
    buf[p] = x + lp * fb;
    if (++p >= buf.length) p = 0;
    return x + y * mix;
  };
}

/** Gọi fn mỗi `sec` giây (theo số mẫu). */
function clock(sec, fn) {
  const len = RATE * sec | 0; let t = 0;
  return () => { if (--t <= 0) { t = len; fn(); } };
}
const clampI = (i, n) => i < 0 ? 0 : i >= n ? n - 1 : i;


/** Phòng vang nhỏ (4 đường hồi tiếp + 2 bộ lọc toàn thông): làm tiếng nhạc mềm và có không gian. */
function room(size = 1, fb = .82, damp = .4) {
  const combs = [778, 808, 745, 711].map(n => ({ b: new Float32Array(Math.max(16, n * size | 0)), p: 0, lp: 0 }));
  const aps = [112, 278].map(n => ({ b: new Float32Array(n), p: 0 }));
  return x => {
    let s = 0;
    for (const c of combs) {
      const y = c.b[c.p]; c.lp += (1 - damp) * (y - c.lp);
      c.b[c.p] = x + c.lp * fb; if (++c.p >= c.b.length) c.p = 0; s += y;
    }
    s *= .2;
    for (const a of aps) { const y = a.b[a.p]; a.b[a.p] = s + y * .5; if (++a.p >= a.b.length) a.p = 0; s = y - s; }
    return s;
  };
}

/**
 * Giọng ngân liên tục (sáo, nhị, đàn bầu, kèn, dây...): lên tiếng mềm, rung nhẹ sau khi vào nốt,
 * có thể vuốt từ nốt trước sang nốt sau.
 */
function voice({ h2 = 0, h3 = 0, vib = 5, depth = 0, vibDelay = .3, breath = 0 } = {}, r) {
  let ph = 0, f = 0, fT = 0, gk = 1, g = 0, gT = 0, slew = 0, vp = r ? r.unit() : 0, va = 0, bl = 0;
  return {
    note(freq, amp, att = .06, glide = 0) {
      fT = freq; if (!glide || !f) f = freq;
      gk = glide ? 1 - Math.exp(-1 / (glide * RATE)) : 1;
      gT = amp; slew = Math.min(1, 3 / (att * RATE)); if (!glide) va = 0;
    },
    off(rel = .3) { gT = 0; slew = Math.min(1, 3 / (rel * RATE)); },
    next() {
      g += (gT - g) * slew;
      if (gT === 0 && g < 1e-5) { g = 0; return 0; }
      f += (fT - f) * gk;
      let k = f / RATE;
      if (depth) {
        if (va < 1) va = Math.min(1, va + 1 / (vibDelay * RATE));
        vp += vib / RATE; if (vp >= 1) vp -= 1;
        k *= 1 + depth * va * Math.sin(TAU * vp);
      }
      ph += k; if (ph >= 1) ph -= 1;
      const x = TAU * ph;
      let s = Math.sin(x) + h2 * Math.sin(2 * x) + h3 * Math.sin(3 * x);
      if (breath) { bl += .2 * (r.next() - bl); s += breath * bl; }
      return s * g;
    }
  };
}

/** Chuông (chùa, chuông gió): các bồi âm không điều hoà tắt ở tốc độ khác nhau. */
function bell(ratios = [1, 2.01, 2.76, 4.07, 5.4], amps = [1, .5, .35, .2, .12], decays = [1, .6, .45, .3, .2]) {
  const n = ratios.length, ph = new Float64Array(n), inc = new Float64Array(n), env = new Float64Array(n), dec = new Float64Array(n);
  let amp = 0, beat = 0, bInc = 0;
  return {
    hit(f, a, sec) {
      amp = a;
      for (let i = 0; i < n; i++) { inc[i] = f * ratios[i] / RATE; env[i] = amps[i]; dec[i] = Math.exp(-6.9 / (sec * decays[i] * RATE)); }
      bInc = .7 / RATE;
    },
    next() {
      if (env[0] < .0003) return 0;
      let s = 0;
      for (let i = 0; i < n; i++) { ph[i] += inc[i]; if (ph[i] >= 1) ph[i] -= 1; env[i] *= dec[i]; s += Math.sin(TAU * ph[i]) * env[i]; }
      beat += bInc; if (beat >= 1) beat -= 1;
      return s * amp * (.85 + .15 * Math.sin(TAU * beat)); // tiếng chuông "ngân rung" chậm
    }
  };
}

/** Tiếng gõ bằng tiếng ồn: chổi quét trống, hi-hat, tiếng lắc. */
function hiss(r) {
  let env = 0, dec = 0, amp = 0, lp = 0, cut = .5, att = 1, aStep = 1;
  return {
    hit(a, sec, c = .5, attack = 0) { amp = a; env = 1; dec = Math.exp(-6.9 / (sec * RATE)); cut = c; att = attack ? 0 : 1; aStep = attack ? 1 / (attack * RATE) : 1; },
    next() {
      if (env < .0005) return 0;
      env *= dec; if (att < 1) att += aStep;
      const n = r.next(); lp += cut * (n - lp);
      return (n - lp) * env * amp * (att > 1 ? 1 : att);
    }
  };
}

/** Một nhóm giọng dùng xoay vòng (để các nốt ngân chồng lên nhau). */
function pool(n, make) {
  const vs = Array.from({ length: n }, make); let i = 0;
  return { take: () => vs[i = (i + 1) % n], next() { let s = 0; for (let j = 0; j < n; j++) s += vs[j].next(); return s; } };
}

/** Nhạc cụ: play(nốt midi, âm lượng, độ dài giây). */
function inst(kind, r) {
  const plucked = (d, n = 6) => { const p = pool(n, () => pluck(r)); return { play: (m, a) => p.take().hit(hz(m), a, d), next: p.next }; };
  const struck = (h2, h3, att, len, n = 8) => {
    const p = pool(n, tone);
    return { play: (m, a, d) => p.take().hit(hz(m), a, Math.max(len, d * 1.6), h2, h3, att), next: p.next };
  };
  const mono = (opt, att, rel, glideP = 0, glide = .08) => {
    const v = voice(opt, r); let off = 0;
    return {
      play(m, a, d) { v.note(hz(m), a, att, r.unit() < glideP ? glide : 0); off = Math.max(1, d * .92 * RATE | 0); },
      next() { if (off > 0 && --off === 0) v.off(rel); return v.next(); }
    };
  };
  switch (kind) {
    case 'piano': return struck(.35, .1, .004, 1.8);
    case 'felt': return struck(.18, .04, .012, 2.4);                 // piano phủ nỉ, rất mềm
    case 'ep': return struck(.28, .06, .006, 2.6);                   // piano điện
    case 'celesta': return struck(0, .22, .002, 1.4);
    case 'vibes': return struck(0, .12, .003, 3);
    case 'harp': return plucked(.9985);
    case 'zither': return plucked(.9968);                            // đàn tranh
    case 'guitar': return plucked(.997);
    case 'qin': return plucked(.9982, 4);                            // cổ cầm, trầm và ngân
    case 'pipa': return plucked(.995);                               // tỳ bà
    case 'upright': return plucked(.9975, 3);                        // contrabass gảy
    case 'subbass': return struck(.1, 0, .02, 1.6, 3);
    case 'dizi': return mono({ h2: .22, vib: 5.2, depth: .006, breath: .05 }, .05, .18, .25, .07);
    case 'xiao': return mono({ h2: .1, h3: .04, vib: 4.6, depth: .005, breath: .08 }, .09, .3, .3, .09);
    case 'erhu': return mono({ h2: .45, h3: .22, vib: 6, depth: .012, vibDelay: .2 }, .1, .25, .4, .1);
    case 'bau': return mono({ h2: .06, vib: 5.5, depth: .016, vibDelay: .25 }, .03, .6, .55, .14); // đàn bầu
    case 'flute': return mono({ h2: .15, vib: 5, depth: .005, breath: .025 }, .07, .25, .1, .06);
    case 'strings': return mono({ h2: .3, h3: .12, vib: 5, depth: .005, vibDelay: .4 }, .3, .5, .15, .1);
    case 'cello': return mono({ h2: .4, h3: .18, vib: 4.8, depth: .006, vibDelay: .4 }, .25, .6);
    case 'horn': return mono({ h2: .42, h3: .16, vib: 4.5, depth: .003 }, .14, .4, .1, .06);
    case 'sax': return mono({ h2: .5, h3: .3, vib: 5, depth: .007, vibDelay: .35, breath: .04 }, .06, .2, .3, .06);
    case 'synth': return mono({ h2: .06, vib: .25, depth: .003 }, .35, 1.2, .7, .25);
  }
  throw new Error('Không có nhạc cụ ' + kind);
}

/** Đệm nền (dây, tổng hợp): 2 dãy giọng thay nhau, đổi hợp âm thì dãy cũ tắt dần, dãy mới lên dần. */
function padBank(n, opt, r) {
  const banks = [Array.from({ length: n }, () => voice(opt, r)), Array.from({ length: n }, () => voice(opt, r))];
  let cur = 0;
  return {
    chord(notes, amp, att = 1.6) {
      for (const v of banks[cur]) v.off(att * 1.2);
      cur = 1 - cur;
      notes.slice(0, n).forEach((m, j) => banks[cur][j].note(hz(m), amp * (j ? .8 : 1), att));
    },
    off(rel = 2) { for (const b of banks) for (const v of b) v.off(rel); },
    next() { let s = 0; for (const b of banks) for (const v of b) s += v.next(); return s; }
  };
}

/** Lấy các nốt của thang âm (theo tên nốt 0..11) trong khoảng [lo, hi]. */
const scaleNotes = (pcs, lo, hi) => { const out = []; for (let m = lo; m <= hi; m++) if (pcs.includes(m % 12)) out.push(m); return out; };
const RHYTHMS = [
  [4, 2, 2, 8], [2, 2, 4, 8], [3, 1, 4, 4, 4], [6, 2, 8], [4, 4, 8], [2, 2, 2, 2, 8],
  [4, 2, 2, 4, 4], [3, 1, 2, 2, 8], [8, 4, 4], [2, 4, 2, 8], [4, 4, 4, 4], [6, 2, 4, 4]
];

/**
 * Bộ soạn nhạc chung: chạy một vòng hợp âm, rải đệm, bè trầm, đệm nền, trống nhẹ và một giai điệu
 * có câu cú (motif A, A biến tấu, B, A về chủ âm), xen những đoạn nghỉ để nhạc "thở", hợp làm nền.
 *
 * o.step: giây mỗi nửa phách; o.prog: các hợp âm [nốt trầm, nốt trên...]; o.spc: nửa phách mỗi hợp âm;
 * o.swing: nhịp lệch (jazz, lo-fi); o.pad / o.arp / o.bass / o.mel / o.perc: các bè (xem từng bản).
 */
function song(o) {
  const r = rng(), prog = o.prog, spc = o.spc || 16;
  const rv = room(o.room || 1, o.fb ?? .8, o.damp ?? .45), wet = o.wet ?? .35;
  const ec = o.echo ? echo(...o.echo) : null;
  const pad = o.pad ? padBank(o.pad.n || 3, { h2: .3, h3: .1, vib: .3 + r.unit() * .3, depth: .002, ...(o.pad.tone || {}) }, r) : null;
  const arp = o.arp ? inst(o.arp.inst, r) : null, bass = o.bass ? inst(o.bass.inst, r) : null;
  const M = o.mel, mels = M ? [inst(M.inst, r), M.inst2 ? inst(M.inst2, r) : null] : null;
  const sc = M ? scaleNotes(M.scale, M.lo, M.hi) : null, PL = M ? (M.phrase || 16) : 16, stretch = PL / 16;
  const P = o.perc, kick = P && thump(), snare = P && hiss(r), hat = P && hiss(r), brush = P && hiss(r);
  const extra = o.extra ? o.extra(r) : null;
  let k = 0, chord = prog[0], cyc = 0, melOn = true, mi = 0, center = M ? (sc.length / 2 | 0) : 0;
  let motifA = null, notes = [], ni = 0, swingT = 0;
  const pcsOf = c => c.map(m => m % 12);
  // Nốt gần nhất trong thang thuộc hợp âm hiện tại
  const snap = (i, c) => {
    const pcs = pcsOf(c);
    for (const d of [0, 1, -1, 2, -2]) { const j = clampI(i + d, sc.length); if (pcs.includes(sc[j] % 12)) return j; }
    return clampI(i, sc.length);
  };
  const motif = () => {
    const rh = r.pick(RHYTHMS).map(d => d * stretch), cont = [0];
    for (let j = 1; j < rh.length; j++) cont.push(Math.max(-5, Math.min(5, cont[j - 1] + r.pick([-2, -1, -1, 1, 1, 2, -1, 1, 3, -3]))));
    return { rh, cont };
  };
  const chordAt = step => prog[((step / spc) | 0) % prog.length];
  // Lên danh sách nốt cho câu nhạc bắt đầu ở nửa phách `at`
  const buildPhrase = at => {
    const part = cyc % 4;
    if (part === 0) {
      melOn = M.rest ? r.unit() >= M.rest || cyc === 0 : true;
      motifA = motif();
      center = clampI(center + r.pick([-2, -1, 0, 1, 2]), sc.length);
    }
    const m = part === 2 ? motif() : motifA;
    const base = snap(center + (part === 2 ? 2 : 0), chordAt(at));
    const out = []; let t = 0;
    m.rh.forEach((d, j) => {
      let idx = clampI(base + m.cont[j] + (part === 1 && j >= m.rh.length - 2 ? r.pick([-1, 1, 2]) : 0), sc.length);
      const last = j === m.rh.length - 1;
      if (last && part === 3) { // câu cuối về chủ âm
        let best = idx, bd = 99;
        sc.forEach((n, q) => { if (n % 12 === M.scale[0] && Math.abs(q - idx) < bd) { bd = Math.abs(q - idx); best = q; } });
        idx = best;
      } else if (last || (at + t) % spc === 0) idx = snap(idx, chordAt(at + t));
      out.push([t, sc[idx], d]); t += d;
    });
    return out;
  };
  const onStep = () => {
    const s = k % spc;
    if (s === 0) {
      chord = chordAt(k);
      if (pad) pad.chord(chord.slice(1).map(m => m + (o.pad.oct || 0)), o.pad.amp, o.pad.att || 1.6);
    }
    if (bass) {
      const at = o.bass.at || { 0: 0 };
      if (o.bass.walk && s % 2 === 0) { // bè trầm "đi bộ" (jazz)
        const nx = chordAt(k + spc)[0], q = s / 2, last = q === spc / 2 - 1;
        const m = q === 0 ? chord[0] : last ? nx + r.pick([-1, 1]) : chord[0] + r.pick([7, 5, 3, 4, 10, -2, -5, 12]);
        bass.play(m + (o.bass.oct || 0), o.bass.amp * (q === 0 ? 1 : .8), o.step * 2);
      } else if (at[s] != null) bass.play(chord[0] + at[s] + (o.bass.oct || 0), o.bass.amp, o.step * (o.bass.len || 8));
    }
    if (arp) {
      const A = o.arp, pat = A.pat, x = pat[s % pat.length], up = chord.slice(1);
      if (x === 9) { for (const m of up) arp.play(m + (A.oct || 0), A.amp * (.8 + .2 * r.unit()), o.step * 4); }
      else if (x >= 0 && r.unit() < (A.prob ?? 1)) arp.play(up[x % up.length] + (A.oct || 0) + (x >= up.length ? 12 : 0), A.amp * (s === 0 ? 1.2 : .8 + .3 * r.unit()), o.step * 2);
    }
    if (P) {
      const t = k % 16, v = () => .8 + .25 * r.unit();
      if (P.k?.includes(t)) kick.hit(P.kf || 70, 42, P.ka * v(), P.kl || .35);
      if (P.s?.includes(t)) snare.hit(P.sa * v(), P.sl || .14, .25);
      if (P.h?.includes(t)) hat.hit(P.ha * v() * (t % 4 === 0 ? 1 : .7), .045, .7);
      if (P.b?.includes(t)) brush.hit(P.ba * v(), .3, .5, .08);
    }
    if (M) {
      if (k % PL === 0) { notes = buildPhrase(k); ni = 0; cyc++; }
      const t = k % PL, ld = mels[1] && ((cyc - 1) >> 2) % 2 ? mels[1] : mels[0];
      while (ni < notes.length && notes[ni][0] === t) {
        const [, m, d] = notes[ni++];
        if (melOn) ld.play(m, M.amp * (.85 + .2 * r.unit()), d * o.step);
      }
    }
    extra?.step?.(k, chord);
    k++;
  };
  const sw = o.swing || 0, len = [RATE * o.step * (1 + sw) | 0, RATE * o.step * (1 - sw) | 0];
  let lpY = 0; const lpA = o.lp ? 1 - Math.exp(-TAU * o.lp / RATE) : 1;
  return () => {
    if (--swingT <= 0) { swingT = len[k % 2]; onStep(); }
    let s = 0;
    if (pad) s += pad.next();
    if (arp) s += arp.next();
    if (bass) s += bass.next();
    if (M) { s += mels[0].next(); if (mels[1]) s += mels[1].next(); }
    if (P) s += kick.next() + snare.next() + hat.next() + brush.next();
    if (extra) s += extra.next();
    if (ec) s = ec(s);
    s += rv(s) * wet;
    lpY += lpA * (s - lpY);
    return lpY * o.gain;
  };
}

/* ---------- Phần thêm riêng cho vài bản ---------- */

/** Tiếng gió xa (Sa trường): tiếng ồn qua bộ lọc dải, mạnh yếu và cao thấp trôi chậm. */
function windBed(r, amp) {
  let lo = 0, bd = 0, f = 0, g = .5, gT = .5, c = 400, cT = 400, t = 0;
  return {
    next() {
      if (++t >= 256) { t = 0; if (r.unit() < .004) { gT = .2 + .8 * r.unit(); cT = 250 + 600 * r.unit(); } f = 2 * Math.sin(Math.PI * c / RATE); }
      g += (gT - g) * .00003; c += (cT - c) * .00003;
      lo += f * bd; const hi = r.next() - lo - bd / 3; bd += f * hi;
      return bd * g * amp;
    }
  };
}

/** Tiếng lạo xạo của đĩa than (Lo-fi). */
function vinyl(r, amp) {
  let env = 0, lp = 0;
  return {
    next() {
      if (r.unit() < 7 / RATE) env = .3 + .7 * r.unit();
      env *= .82;
      const n = r.next(); lp += .08 * (n - lp);
      return (n * env * .5 + lp * .05) * amp;
    }
  };
}

/* ---------- Các bản nhạc ---------- */
// Hợp âm viết [nốt trầm, các nốt phía trên] theo số MIDI (60 = Đô giữa).
const PENT_AM = [9, 0, 2, 4, 7], PENT_DM = [2, 5, 7, 9, 0], PENT_G = [7, 9, 11, 2, 4], PENT_D = [2, 4, 6, 9, 11];
const MAJ = t => [0, 2, 4, 5, 7, 9, 11].map(x => (x + t) % 12), MIN = t => [0, 2, 3, 5, 7, 8, 10].map(x => (x + t) % 12);
const DOR = t => [0, 2, 3, 5, 7, 9, 10].map(x => (x + t) % 12);

/** Mõ gỗ + chuông chùa (Chuông sớm). */
function temple(r) {
  const b = bell(), fish = tone(); let n = 0;
  return {
    step(k) {
      if (k % 32 === 0) b.hit(hz(r.pick([45, 43, 48])), .15, 9);
      if (k % 32 >= 16 && k % 2 === 0 && n++ % 3 !== 2) fish.hit(hz(r.pick([79, 79, 76])), .05, .09, 0, 0, .001);
    },
    next: () => b.next() + fish.next()
  };
}
/** Chuông gió nhỏ (Phép thuật, Êm đềm). */
function chimes(r, amp, prob) {
  const p = pool(4, () => bell([1, 2.76, 5.4], [1, .3, .1], [1, .5, .3]));
  return {
    step(k, ch) { if (r.unit() < prob) p.take().hit(hz(r.pick(ch.slice(1)) + 24), amp * (.5 + .5 * r.unit()), 3); },
    next: p.next
  };
}

const MUSIC_SONGS = {
  // ---- châu Á, cổ trang ----
  /** Hào hùng (kiếm hiệp): trống trầm xa, đàn tranh rải, nhị và sáo thay nhau ngân giai điệu rộng. */
  kiemhiep: () => song({
    step: .4, prog: [[38, 62, 65, 69], [34, 62, 65, 70], [41, 60, 65, 69], [36, 60, 64, 67]],
    pad: { amp: .022, att: 2 }, arp: { inst: 'zither', amp: .09, pat: [0, 1, 2, 3, 2, 1, 4, 2], prob: .8 },
    bass: { inst: 'qin', amp: .2, at: { 0: 0, 6: 7, 8: 0 }, oct: 0 },
    mel: { inst: 'erhu', inst2: 'dizi', amp: .07, scale: PENT_DM, lo: 62, hi: 81, rest: .15 },
    perc: { k: [0, 6], ka: .22, kf: 62, kl: .6 }, echo: [.38, .3, .3], gain: 1.4, lp: 4000
  }),
  /** Sa trường: gió xa, trống trận rất nhỏ, kèn đồng trầm ngân chậm như ca khúc tiễn biệt. */
  satruong: () => song({
    step: .46, prog: [[33, 57, 60, 64], [29, 57, 60, 65], [31, 55, 59, 62], [33, 57, 60, 64], [36, 55, 60, 64], [31, 55, 62, 67]],
    pad: { amp: .026, att: 2.5, oct: -12, tone: { h2: .4, h3: .2 } },
    bass: { inst: 'subbass', amp: .2, at: { 0: 0 } },
    mel: { inst: 'horn', inst2: 'xiao', amp: .07, scale: PENT_AM, lo: 57, hi: 74, rest: .25 },
    perc: { k: [0, 3, 8], ka: .2, kf: 55, kl: .7 },
    extra: r => windBed(r, .18), room: 1.3, wet: .45, gain: .9, lp: 3000
  }),
  /** Quê nhà: đàn bầu luyến láy trên nền đàn tranh, ngũ cung trưởng, chậm như ru. */
  quenha: () => song({
    step: .44, prog: [[43, 59, 62, 67], [40, 59, 64, 67], [36, 60, 64, 67], [38, 57, 62, 64]],
    pad: { amp: .014, att: 2 }, arp: { inst: 'zither', amp: .085, pat: [0, -1, 1, 2, 3, 2, 1, -1], prob: .85 },
    bass: { inst: 'qin', amp: .16, at: { 0: 0, 8: 7 } },
    mel: { inst: 'bau', amp: .11, scale: PENT_G, lo: 62, hi: 79, rest: .2 }, echo: [.3, .25, .25], gain: 1.25, lp: 4000
  }),
  /** Chuông sớm: chuông chùa ngân dài, mõ gõ khẽ, tiêu thổi thưa trên nền trầm. */
  chuongsom: () => song({
    step: .5, prog: [[38, 57, 62, 65], [34, 58, 62, 65], [36, 55, 60, 64], [38, 57, 62, 64]],
    pad: { amp: .02, att: 3, oct: -12, tone: { h2: .15 } },
    arp: { inst: 'qin', amp: .1, pat: [0, -1, -1, -1, 2, -1, -1, -1, 1, -1, -1, -1, 3, -1, -1, -1], prob: .6 },
    mel: { inst: 'xiao', amp: .075, scale: PENT_DM, lo: 62, hi: 77, rest: .4 },
    extra: temple, room: 1.4, wet: .5, gain: 1.5, lp: 3500
  }),
  /** Trà thất: cổ cầm gảy thưa, tiêu ngân, rất tĩnh. */
  trathat: () => song({
    step: .52, prog: [[45, 57, 64, 69], [43, 55, 62, 67], [41, 57, 60, 65], [43, 55, 62, 64]],
    arp: { inst: 'qin', amp: .13, pat: [0, -1, 2, -1, 1, -1, -1, -1, 3, -1, 1, -1, -1, -1, -1, -1], prob: .7 },
    bass: { inst: 'qin', amp: .16, at: { 0: 0 } },
    mel: { inst: 'xiao', inst2: 'zither', amp: .08, scale: PENT_AM, lo: 64, hi: 79, rest: .3 },
    room: 1.2, wet: .4, gain: 1.8, lp: 3500
  }),
  tienhiep: null, // giữ bản cổ phong viết tay bên trên

  // ---- phương Tây, hiện đại ----
  /** Phép thuật: celesta và đàn hạc rải, sáo thổi giai điệu Lydia mơ màng, chuông gió lấp lánh. */
  phepthuat: () => song({
    step: .36, prog: [[41, 60, 65, 69], [43, 59, 62, 67], [45, 60, 64, 69], [43, 59, 62, 71]],
    pad: { amp: .018, att: 2 }, arp: { inst: 'celesta', amp: .05, oct: 12, pat: [0, 1, 2, 3, 4, 3, 2, 1] },
    bass: { inst: 'harp', amp: .14, at: { 0: 0, 8: 7 }, oct: 0 },
    mel: { inst: 'flute', amp: .07, scale: [5, 7, 9, 11, 0, 2, 4], lo: 65, hi: 84, rest: .25 },
    extra: r => chimes(r, .05, .04), echo: [.36, .35, .3], gain: 1.8, lp: 5000
  }),
  /** Viễn tưởng: đệm tổng hợp rộng, piano điện vọng xa, giai điệu trượt chậm, tiếng không gian. */
  vientuong: () => song({
    step: .5, prog: [[40, 59, 62, 66], [36, 59, 64, 67], [43, 59, 62, 67], [38, 57, 62, 66]],
    pad: { amp: .024, att: 3, n: 4, tone: { h2: .1, h3: .05, vib: .2, depth: .004 } },
    arp: { inst: 'ep', amp: .05, oct: 12, pat: [0, -1, 2, -1, 1, -1, 3, -1], prob: .7 },
    bass: { inst: 'subbass', amp: .2, at: { 0: 0 } },
    mel: { inst: 'synth', amp: .06, scale: DOR(4), lo: 62, hi: 79, rest: .35, phrase: 32 },
    extra: r => windBed(r, .15), echo: [.75, .5, .4], room: 1.5, wet: .5, gain: 1.4, lp: 4500
  }),
  /** U ám (kinh dị, nhẹ): đệm dây trầm, piano rơi từng nốt cao lạnh, hoà âm thứ lơ lửng. */
  kinhdi: () => song({
    step: .5, prog: [[36, 55, 60, 63], [32, 56, 60, 63], [29, 56, 60, 65], [31, 55, 59, 62]],
    pad: { amp: .024, att: 3.5, oct: -12, tone: { h2: .45, h3: .2, vib: 4, depth: .002 } },
    arp: { inst: 'felt', amp: .07, oct: 24, pat: [0, -1, -1, 2, -1, -1, 1, -1, -1, -1, 3, -1, -1, -1, -1, -1], prob: .6 },
    bass: { inst: 'subbass', amp: .18, at: { 0: 0 } },
    mel: { inst: 'cello', amp: .06, scale: MIN(0), lo: 48, hi: 63, rest: .45 },
    room: 1.6, wet: .55, gain: 1.6, lp: 3000
  }),
  /** Đêm sương (trinh thám): piano điện hợp âm bảy, contrabass gảy, chổi quét trống, kèn sax khẽ. */
  trinhtham: () => song({
    step: .42, swing: .12, prog: [[33, 55, 60, 64, 67], [38, 57, 60, 65, 72], [40, 56, 59, 62, 67], [33, 55, 60, 64, 71]],
    arp: { inst: 'ep', amp: .045, pat: [9, -1, -1, -1, -1, -1, 9, -1, -1, -1, -1, -1, -1, -1, -1, -1] },
    bass: { inst: 'upright', amp: .32, at: { 0: 0, 6: 7, 8: 12, 12: 10 } },
    mel: { inst: 'sax', amp: .05, scale: MIN(9), lo: 60, hi: 76, rest: .35 },
    perc: { b: [0, 4, 8, 12], ba: .05, h: [2, 6, 10, 14], ha: .03 }, room: 1.1, wet: .3, gain: 1.6, lp: 4000
  }),
  /** Jazz đêm: bè trầm đi bộ, piano điện đệm, vibraphone dẫn, trống chổi nhịp lệch. */
  jazz: () => song({
    step: .3, swing: .3, prog: [[38, 60, 64, 65, 69], [43, 59, 64, 65, 69], [36, 59, 62, 64, 67], [33, 58, 61, 64, 67]],
    arp: { inst: 'ep', amp: .04, pat: [9, -1, -1, 9, -1, -1, -1, -1, -1, -1, 9, -1, -1, -1, -1, -1], prob: 1 },
    bass: { inst: 'upright', amp: .3, walk: true },
    mel: { inst: 'vibes', amp: .07, scale: MAJ(0), lo: 64, hi: 81, rest: .3 },
    perc: { b: [0, 4, 8, 12], ba: .04, h: [4, 7, 12, 15], ha: .035 }, room: 1, wet: .28, gain: 1.6, lp: 5000
  }),
  /** Lo-fi: piano phủ nỉ hợp âm, trống mềm, tiếng đĩa than lạo xạo, âm thanh mờ ấm. */
  lofi: () => song({
    step: .38, swing: .18, prog: [[41, 60, 64, 67, 69], [40, 59, 62, 67], [38, 57, 60, 65, 67], [43, 59, 62, 65]],
    arp: { inst: 'felt', amp: .06, pat: [9, -1, -1, 2, -1, -1, 1, -1, 9, -1, -1, -1, 3, -1, -1, -1], prob: .9 },
    bass: { inst: 'subbass', amp: .2, at: { 0: 0, 7: 0, 10: 7 } },
    mel: { inst: 'ep', amp: .05, scale: MAJ(0), lo: 67, hi: 84, rest: .45 },
    perc: { k: [0, 7, 10], ka: .32, kf: 75, s: [4, 12], sa: .05, sl: .18, h: [0, 2, 4, 6, 8, 10, 12, 14], ha: .025 },
    extra: r => vinyl(r, .25), room: .9, wet: .25, gain: 1.5, lp: 2600
  }),

  // ---- cảm xúc ----
  /** Lãng mạn (ngôn tình): piano rải, dây đệm, cello hát giai điệu. */
  ngontinh: () => song({
    step: .38, prog: [[36, 60, 64, 67], [35, 59, 62, 67], [33, 57, 60, 64], [41, 57, 60, 65], [36, 55, 60, 64], [43, 55, 59, 62]],
    pad: { amp: .016, att: 2 }, arp: { inst: 'piano', amp: .055, pat: [0, 1, 2, 4, 2, 1, 0, 1], prob: .95 },
    bass: { inst: 'subbass', amp: .14, at: { 0: 0 } },
    mel: { inst: 'strings', inst2: 'cello', amp: .06, scale: MAJ(0), lo: 60, hi: 79, rest: .15 },
    gain: 1.9, lp: 4500
  }),
  /** Man mác: piano chậm giọng thứ, cello buồn, nhiều khoảng lặng. */
  manmac: () => song({
    step: .46, prog: [[33, 57, 60, 64], [29, 57, 60, 65], [36, 55, 60, 64], [31, 55, 59, 62]],
    pad: { amp: .014, att: 2.5 }, arp: { inst: 'felt', amp: .07, pat: [0, -1, 2, 1, -1, 2, 4, -1], prob: .85 },
    bass: { inst: 'subbass', amp: .14, at: { 0: 0 } },
    mel: { inst: 'cello', amp: .065, scale: MIN(9), lo: 55, hi: 72, rest: .35 },
    room: 1.2, wet: .4, gain: 1.6, lp: 4000
  }),
  /** Thư viện: piano nỉ thưa thớt, rất nhỏ, như tiếng đàn vọng từ phòng bên. */
  thuvien: () => song({
    step: .5, prog: [[41, 57, 60, 64], [36, 55, 60, 64], [38, 57, 62, 65], [43, 55, 59, 62]],
    pad: { amp: .01, att: 3 }, arp: { inst: 'felt', amp: .07, pat: [0, -1, -1, 2, -1, 1, -1, -1], prob: .7 },
    mel: { inst: 'felt', amp: .07, scale: MAJ(0), lo: 64, hi: 79, rest: .4 },
    room: 1.3, wet: .45, gain: 2.1, lp: 3200
  }),
  /** Êm đềm: đàn hạc rải, sáo nhẹ, đệm dây mỏng, ngũ cung trưởng. */
  emdem: () => song({
    step: .44, prog: [[38, 57, 62, 66], [35, 59, 62, 66], [43, 59, 62, 67], [33, 57, 61, 64]],
    pad: { amp: .016, att: 2.5 }, arp: { inst: 'harp', amp: .1, pat: [0, 1, 2, 3, 4, 3, 2, 1], prob: .9 },
    mel: { inst: 'flute', amp: .06, scale: PENT_D, lo: 66, hi: 81, rest: .3 },
    extra: r => chimes(r, .03, .02), room: 1.2, wet: .4, gain: 1.8, lp: 4500
  }),
  /** Phiêu lưu: guitar rải đều, kèn đồng hát giai điệu rộng mở, trống nhẹ bước đi. */
  phieuluu: () => song({
    step: .34, prog: [[43, 59, 62, 67], [38, 57, 62, 66], [40, 59, 64, 67], [36, 60, 64, 67]],
    pad: { amp: .016, att: 1.6 }, arp: { inst: 'guitar', amp: .1, pat: [0, 1, 2, 1, 3, 1, 2, 1], prob: .95 },
    bass: { inst: 'subbass', amp: .16, at: { 0: 0, 6: 7, 8: 0 } },
    mel: { inst: 'horn', inst2: 'strings', amp: .06, scale: MAJ(7), lo: 62, hi: 79, rest: .15 },
    perc: { k: [0, 8, 11], ka: .2, kf: 65, h: [4, 12], ha: .02 }, gain: 1.4, lp: 4500
  }),
  /** Cổ điển: piano rải kiểu Alberti, dây hát giai điệu, vòng hợp âm kiểu thời Baroque. */
  codien: () => song({
    step: .32, spc: 8, prog: [[38, 57, 62, 66], [33, 57, 61, 64], [35, 59, 62, 66], [30, 57, 61, 66], [31, 55, 59, 62], [26, 57, 62, 66], [31, 55, 59, 62], [33, 57, 61, 64]],
    arp: { inst: 'piano', amp: .05, pat: [0, 2, 1, 2] },
    bass: { inst: 'cello', amp: .05, at: { 0: 12 }, len: 8 },
    mel: { inst: 'strings', amp: .06, scale: MAJ(2), lo: 66, hi: 83, rest: .1 }, wet: .35, gain: 1.5, lp: 4500
  })
};

export const MUSIC = {
  /**
   * Cổ phong (nhạc tiên hiệp): giai điệu ngũ cung chậm, buồn, có câu cú rõ ràng. Tiêu (sáo trầm) và đàn tranh
   * thay nhau dẫn giai điệu; đàn tranh rải đệm, vuốt dây đầu mỗi đoạn; dây trầm ngân dưới cùng.
   */
  tienhiep() {
    const r = rng(), ec = echo(.4, .42, .45);
    // Các câu nhạc: [nốt, độ dài tính bằng nửa phách]; mỗi câu 16 nửa phách (thang La thứ ngũ cung)
    const P = [
      [[76, 3], [79, 1], [81, 4], [79, 2], [76, 2], [74, 4]],
      [[72, 3], [74, 1], [76, 4], [74, 2], [72, 2], [69, 4]],
      [[69, 2], [72, 2], [74, 2], [76, 2], [79, 3], [76, 1], [74, 4]],
      [[76, 2], [74, 2], [72, 2], [69, 2], [67, 2], [69, 6]],
      [[81, 3], [79, 1], [76, 4], [74, 2], [76, 2], [79, 4]],
      [[76, 2], [79, 1], [76, 1], [74, 2], [72, 2], [74, 4], [69, 4]]
    ];
    const H = [[45, 48], [41, 45], [45, 43], [41, 45], [45, 43], [48, 45]];     // nốt trầm của từng nửa câu
    const ARP = {
      45: [45, 52, 57, 60, 64, 60, 57, 52], 48: [48, 55, 60, 64, 67, 64, 60, 55],
      41: [41, 48, 53, 57, 60, 57, 53, 48], 43: [43, 50, 55, 57, 62, 57, 55, 50]
    };
    const PAIRS = [[0, 1], [2, 3], [4, 1], [5, 3]];                             // câu hỏi – câu đáp
    const GL = [57, 60, 62, 64, 67, 69, 72, 74, 76, 79];                        // dây vuốt
    const pl = Array.from({ length: 8 }, () => pluck(r)), lead = [pluck(r), pluck(r)], bass = pluck(r);
    const pad = [osc(.2), osc(.2)], fl = osc(.25, 5.2, .006);
    let v = 0, lv = 0, e = 0, ph = 0, pair = -1, second = false, fluteLead = false, ni = 0, left = 0;
    let dip = 0, graceT = 0, graceTo = 0, echoIn = 0, echoNote = 0, gl = 0, glT = 0, glI = 0;
    const play = (m, a) => { pl[v = (v + 1) % pl.length].hit(hz(m), a, .9968); };
    const tick = clock(.44, () => {
      if (e === 0) {
        if (second) { ph = PAIRS[pair][1]; second = false; }
        else {
          let n = r.unit() * PAIRS.length | 0; if (n === pair) n = (n + 1) % PAIRS.length;
          pair = n; ph = PAIRS[pair][0]; second = true;
          fluteLead = !fluteLead;
          if (!fluteLead) fl.to(0, .7);
          if (r.unit() < .75) { gl = GL.length; glT = 1; glI = 0; }             // vuốt dây mở đoạn
        }
        ni = 0; left = 0;
      }
      const root = H[ph][e < 8 ? 0 : 1], s = e % 8;
      if (s === 0) {
        bass.hit(hz(root), .2, .998);
        pad[0].set(hz(root + 12)); pad[1].set(hz(root + 19)); pad[0].to(.024, 1.5); pad[1].to(.016, 1.5);
      } else if (r.unit() < .85) play(ARP[root][s], .06 + .03 * r.unit());
      if (left === 0 && ni < P[ph].length) {
        const [m, d] = P[ph][ni++]; left = d;
        if (fluteLead) {
          // Tiêu: luyến từ nốt dưới lên (thỉnh thoảng), ngắt nhẹ giữa hai nốt
          if (r.unit() < .3) { fl.set(hz(m - 2)); graceT = RATE * .07 | 0; graceTo = m; } else fl.set(hz(m));
          fl.to(.03, .02); dip = RATE * .03 | 0;
        } else {
          lead[lv = 1 - lv].hit(hz(m), .26, .9972);
          if (d >= 4) { echoIn = 2; echoNote = m + 12; }                         // nốt dài: điểm thêm quãng tám
        }
      }
      if (left > 0) left--;
      if (echoIn > 0 && --echoIn === 0) play(echoNote, .09);
      e = (e + 1) % 16;
    });
    return () => {
      tick();
      if (gl > 0 && --glT <= 0) { glT = RATE * .045 | 0; play(GL[glI], .05 + .007 * glI); glI++; gl--; }
      if (dip > 0 && --dip === 0) fl.to(.1, .08);
      if (graceT > 0 && --graceT === 0) fl.set(hz(graceTo));
      let s = bass.next() + fl.next() + pad[0].next() + pad[1].next() + lead[0].next() + lead[1].next();
      for (const p of pl) s += p.next();
      return ec(s) * 1.3;
    };
  },

};
for (const [id, mk] of Object.entries(MUSIC_SONGS)) if (mk) MUSIC[id] = mk;
