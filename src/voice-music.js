// [Vùng: GIỌNG ĐỌC] Nhạc nền theo thể loại truyện, do máy tự tạo bằng công thức (không dùng tệp nhạc).
//
// Đây là bản JavaScript dùng khi chạy thử trên trình duyệt; trên Android cùng công thức này nằm trong
// plugins/sherpa-tts/.../AmbientMusic.kt (sửa bên nào thì sửa cả bên kia).
// Mỗi hàm trong MUSIC trả về một hàm next() cho ra từng mẫu âm thanh (22 050 Hz, mono, khoảng -1..1).

export const MUSIC_TYPES = [
  ['tienhiep', 'Tiên hiệp'], ['kiemhiep', 'Kiếm hiệp'], ['ngontinh', 'Ngôn tình'],
  ['kinhdi', 'Kinh dị'], ['trinhtham', 'Trinh thám'], ['phieuluu', 'Phiêu lưu']
];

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

  /** Kiếm hiệp: tỳ bà gảy nhanh, dứt khoát, trống trầm giữ nhịp. */
  kiemhiep() {
    const r = rng(), scale = [57, 60, 62, 64, 67, 69, 72, 74, 76];
    const pl = [pluck(r), pluck(r), pluck(r), pluck(r)], bass = pluck(r), drum = thump(), fl = osc(.2, 5.5, .005), ec = echo(.27, .3, .3);
    const acc = [1, .3, .6, .3, .9, .3, .6, .5];
    let i = 4, k = 0, v = 0, trem = 0, tremT = 0, flLeft = 0;
    const play = (m, a) => { pl[v = (v + 1) % pl.length].hit(hz(m), a, .995); };
    const tick = clock(.22, () => {
      const s = k % 8, bar = k / 8 | 0;
      if (r.unit() < acc[s]) {
        i = clampI(i + r.pick([-3, -2, -1, -1, 1, 1, 2, 3]), scale.length);
        play(scale[i], (.16 + .1 * r.unit()) * (.7 + .3 * acc[s]));
        if (s === 4 && r.unit() < .3) { trem = 3; tremT = RATE * .073 | 0; } // vê dây
      }
      if (s === 0) { drum.hit(95, 48, .3, .35); bass.hit(hz([45, 40, 43, 45][bar % 4]), .22, .997); }
      else if (s === 4 && r.unit() < .6) drum.hit(80, 45, .18, .25);
      else if (s === 6 && r.unit() < .35) drum.hit(120, 70, .12, .12);
      if (flLeft > 0 && --flLeft === 0) fl.to(0, .6);
      if (s === 0 && bar % 4 === 2 && r.unit() < .6) { fl.set(hz(scale[4 + (r.unit() * 4 | 0)])); fl.to(.05, .3); flLeft = 6 + (r.unit() * 6 | 0); }
      k++;
    });
    return () => {
      tick();
      if (trem > 0 && --tremT <= 0) { trem--; tremT = RATE * .073 | 0; play(scale[i], .12); }
      let s = bass.next() + drum.next() + fl.next();
      for (const p of pl) s += p.next();
      return ec(s) * 1.6;
    };
  },

  /** Ngôn tình: piano mềm rải hợp âm chậm, thỉnh thoảng một nét giai điệu. */
  ngontinh() {
    const r = rng(), ec = echo(.3, .3, .3);
    const chords = [[48, 60, 64, 67], [43, 59, 62, 67], [45, 60, 64, 69], [41, 60, 65, 69]];
    const arp = [0, 1, 2, 3, 2, 1, 2, 3];
    const vs = Array.from({ length: 8 }, tone); let v = 0, k = 0;
    const play = (m, a, sec) => { vs[v = (v + 1) % vs.length].hit(hz(m), a, sec, .35, .1, .004); };
    const tick = clock(.5, () => {
      const s = k % 8, c = chords[(k / 8 | 0) % 4];
      play(c[arp[s]], (s === 0 ? .15 : .09) + .03 * r.unit(), s === 0 ? 3 : 1.8);
      if ((s === 0 || s === 4 || s === 6) && r.unit() < .45) play(r.pick([c[1], c[2], c[3]]) + 12, .11 + .03 * r.unit(), 2.6);
      k++;
    });
    return () => {
      tick();
      let s = 0;
      for (const t of vs) s += t.next();
      return ec(s) * 1.7;
    };
  },

  /** Kinh dị: âm trầm u ám lệch tông, gió rít xa, tiếng chuông lạnh và nhịp thình thịch thưa. */
  kinhdi() {
    const r = rng(), ec = echo(.47, .55, .5);
    const d = [osc(.3), osc(.3), osc(.2)]; d[0].set(55); d[1].set(55.7); d[2].set(81.2);
    const bell = [tone(), tone()], drum = thump();
    let by = 0, wf = 0, wl = 0, wb = 0, wg = .3, wgT = .3, wc = 700, wcT = 700, t = 0;
    let nextBell = RATE * 4, second = 0, secondNote = 0, nextDrum = RATE * 9, sway = 0;
    return () => {
      // Âm trầm: ba nốt lệch nhau, mạnh yếu thay đổi chậm
      if (--sway <= 0) { sway = RATE * 3; for (const o of d) o.to(.04 + .07 * r.unit(), 3); wgT = r.unit(); wcT = 500 + 1100 * r.unit(); }
      // Gió rít: tiếng ồn qua bộ lọc thông dải, tần số trôi chậm
      wg += (wgT - wg) / (RATE * 1.5); wc += (wcT - wc) / (RATE * 1.5);
      if (++t >= 32) { t = 0; wf = 2 * Math.sin(Math.PI * wc / RATE); }
      const n = r.next();
      by = (by + .02 * n) / 1.02;
      wl += wf * wb; const high = n * .3 - wl - wb / 4; wb += wf * high;
      if (--nextBell <= 0) {
        nextBell = RATE * (6 + 8 * r.unit()) | 0;
        const m = r.pick([75, 76, 81, 82, 87, 88]);
        bell[0].hit(hz(m), .05, 5, 0, .2, .8);
        if (r.unit() < .5) { second = RATE * 1.5 | 0; secondNote = m + r.pick([1, 6, -6]); }
      }
      if (second > 0 && --second === 0) bell[1].hit(hz(secondNote), .04, 5, 0, .2, .8);
      if (--nextDrum <= 0) { nextDrum = RATE * (9 + 11 * r.unit()) | 0; drum.hit(60, 36, .3, .6); }
      return ec(d[0].next() + d[1].next() + d[2].next() + by * 1.2 + wb * wg * wg * .5 + bell[0].next() + bell[1].next() + drum.next());
    };
  },

  /** Trinh thám: bè trầm lặp đi lặp lại, tiếng gõ khẽ, vài nốt chuông gợi hồi hộp. */
  trinhtham() {
    const r = rng(), ec = echo(.42, .4, .35);
    const bassV = [tone(), tone()], vib = [tone(), tone(), tone()], pad = [osc(.2), osc(.2), osc(.2)];
    const bassAt = { 0: 0, 3: 0, 6: 3, 8: 0, 11: 0, 14: -2 };
    const roots = [38, 38, 34, 31], pads = [[50, 53, 57], [50, 53, 57], [50, 53, 58], [50, 55, 58]];
    const mel = [62, 65, 69, 72, 74, 77];
    let k = 0, b = 0, vv = 0, hat = 0, hl = 0, melAt = -1, melNext = -1, melNote = 0;
    const tick = clock(.28, () => {
      const s = k % 16, bar = k / 16 | 0, c = (bar / 2 | 0) % 4;
      if (s === 0) {
        pads[c].forEach((m, j) => { pad[j].set(hz(m)); pad[j].to(.028, 1.5); });
        melAt = r.unit() < .65 ? 2 + (r.unit() * 10 | 0) : -1; melNext = -1;
      }
      if (bassAt[s] != null) bassV[b = 1 - b].hit(hz(roots[c] + bassAt[s] + 12), .16, .5, .7, .4, .004);
      if (s % 4 === 2) hat = .05 + .02 * r.unit();
      if (s === melAt) { melNote = r.pick(mel); vib[vv = (vv + 1) % 3].hit(hz(melNote), .09, 2.4, 0, .1, .003); if (r.unit() < .5) melNext = s + 2; }
      else if (s === melNext) vib[vv = (vv + 1) % 3].hit(hz(melNote + r.pick([3, 5, -2])), .07, 2.4, 0, .1, .003);
      k++;
    });
    return () => {
      tick();
      const n = r.next();
      hl += .5 * (n - hl); hat *= .9985;
      let s = (n - hl) * hat;
      for (const t of bassV) s += t.next();
      for (const t of vib) s += t.next();
      for (const o of pad) s += o.next();
      return ec(s) * 2.0;
    };
  },

  /** Phiêu lưu: đệm dây đổi hợp âm chậm, tiếng kèn xa và trống định âm. */
  phieuluu() {
    const r = rng(), ec = echo(.38, .4, .4);
    const chords = [[45, 52, 57, 60], [41, 48, 57, 60], [48, 55, 60, 64], [43, 50, 59, 62]];
    const pad = [osc(.3), osc(.3), osc(.25), osc(.2)], horn = [tone(), tone(), tone()], drum = thump();
    const scale = [69, 72, 74, 76, 79, 81];
    let k = 0, i = 2, v = 0;
    const tick = clock(.55, () => {
      const s = k % 8, c = chords[(k / 8 | 0) % 4];
      if (s === 0) { c.forEach((m, j) => { pad[j].set(hz(m)); pad[j].to(j === 0 ? .06 : .04, 1.2); }); drum.hit(85, 50, .28, .7); }
      else if (s === 4 && r.unit() < .4) drum.hit(75, 48, .15, .5);
      if (r.unit() < (s % 2 ? .3 : .55)) {
        i = clampI(i + r.pick([-2, -1, -1, 1, 1, 2]), scale.length);
        horn[v = (v + 1) % 3].hit(hz(scale[i]), .1, 1.6, .5, .25, .06);
      }
      k++;
    });
    return () => {
      tick();
      let s = drum.next();
      for (const o of pad) s += o.next();
      for (const t of horn) s += t.next();
      return ec(s) * 1.4;
    };
  }
};
