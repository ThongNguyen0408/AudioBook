package vn.dochoi.tts

import kotlin.math.PI
import kotlin.math.exp
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin

/**
 * Nhạc nền theo thể loại truyện (tiên hiệp, kiếm hiệp, ngôn tình, kinh dị, trinh thám, phiêu lưu).
 *
 * Giống các âm thiên nhiên trong Ambient.kt, nhạc được TẠO RA bằng công thức ngay trên máy
 * (dây gảy Karplus–Strong, nốt sin có bồi âm, tiếng vọng), không dùng tệp nhạc nào nên không vướng
 * bản quyền. Giai điệu được chọn ngẫu nhiên trong thang âm nên không lặp lại y hệt.
 *
 * Bản JavaScript cùng công thức (dùng khi chạy thử trên trình duyệt) ở src/voice-music.js:
 * sửa bên nào thì sửa cả bên kia.
 */
internal object AmbientMusic {
    private const val RATE = Ambient.RATE
    private const val TAU = 6.2831855f
    val TYPES = listOf("tienhiep", "kiemhiep", "ngontinh", "kinhdi", "trinhtham", "phieuluu")

    interface Music { fun next(): Float }

    fun make(t: String): Music? = when (t) {
        "tienhiep" -> TienHiep()
        "kiemhiep" -> KiemHiep()
        "ngontinh" -> NgonTinh()
        "kinhdi" -> KinhDi()
        "trinhtham" -> TrinhTham()
        "phieuluu" -> PhieuLuu()
        else -> null
    }

    /** Tần số (Hz) của nốt MIDI. */
    private fun hz(m: Int): Float = 440f * 2.0.pow((m - 69) / 12.0).toFloat()

    private class Rng {
        private var x = (System.nanoTime().toInt() xor (this.hashCode() * 0x9E3779B1.toInt())) or 1
        /** -1..1 */
        fun next(): Float {
            x = x xor (x shl 13); x = x xor (x ushr 17); x = x xor (x shl 5)
            return x * 4.656613e-10f
        }
        /** 0..1 */
        fun unit() = next() * 0.5f + 0.5f
        fun pick(a: IntArray): Int = a[min(a.size - 1, (unit() * a.size).toInt())]
        /** Số nguyên 0..n-1 */
        fun int(n: Int): Int = min(n - 1, (unit() * n).toInt())
    }

    /** Dây gảy (Karplus–Strong): tiếng đàn tranh, tỳ bà. */
    private class Pluck(private val r: Rng) {
        private val buf = FloatArray(RATE / 40 + 2)
        private var n = 2; private var p = 0; private var damp = 0.996f; private var amp = 0f; private var life = 0
        fun hit(f: Float, a: Float, d: Float = 0.996f) {
            n = (RATE / f).toInt().coerceIn(2, buf.size)
            var prev = 0f
            for (i in 0 until n) { prev = (prev + r.next()) * 0.5f; buf[i] = prev } // lọc bớt tiếng chói lúc gảy
            p = 0; damp = d; amp = a; life = RATE * 6
        }
        fun next(): Float {
            if (life <= 0) return 0f
            life--
            val q = if (p + 1 >= n) 0 else p + 1
            val v = (buf[p] + buf[q]) * 0.5f * damp
            buf[p] = v; p = q
            return v * amp
        }
    }

    /** Nốt ngân rồi tắt dần (piano mềm, chuông, kèn): sóng sin + 2 bồi âm. */
    private class Tone {
        private var ph = 0f; private var inc = 0f; private var env = 0f; private var decay = 0f
        private var att = 1f; private var attStep = 1f; private var amp = 0f; private var h2 = 0f; private var h3 = 0f
        private var live = false
        fun hit(f: Float, a: Float, sec: Float, b2: Float = 0f, b3: Float = 0f, attack: Float = 0.005f) {
            inc = f / RATE; amp = a; env = 1f; decay = exp(-6.9f / (sec * RATE)); h2 = b2; h3 = b3
            att = 0f; attStep = 1f / max(1f, attack * RATE); live = true
        }
        fun next(): Float {
            if (!live) return 0f
            ph += inc; if (ph >= 1f) ph -= 1f
            if (att < 1f) att = min(1f, att + attStep)
            env *= decay; if (env < 0.0005f) live = false
            val x = TAU * ph
            return (sin(x) + h2 * sin(2f * x) + h3 * sin(3f * x)) * env * att * amp
        }
    }

    /** Nốt ngân dài (sáo, đệm dây): âm lượng lên xuống từ từ, có thể rung nhẹ. */
    private class Osc(private val h2: Float = 0f, private val vibHz: Float = 0f, private val vibDepth: Float = 0f) {
        private var ph = 0f; private var inc = 0f; private var g = 0f; private var target = 0f
        private var vp = 0f; private var slew = 1f / (RATE * 0.5f)
        fun set(f: Float) { inc = f / RATE }
        fun to(v: Float, sec: Float = 0.5f) { target = v; slew = 1f / (RATE * sec) }
        fun next(): Float {
            g += (target - g) * slew * 3f
            if (g < 0.00005f && target == 0f) return 0f
            var k = inc
            if (vibHz > 0f) { vp += vibHz / RATE; if (vp >= 1f) vp -= 1f; k *= 1f + vibDepth * sin(TAU * vp) }
            ph += k; if (ph >= 1f) ph -= 1f
            val x = TAU * ph
            return (sin(x) + h2 * sin(2f * x)) * g
        }
    }

    /** Tiếng trống trầm: sóng sin trượt từ f0 xuống f1. */
    private class Thump {
        private var ph = 0f; private var f = 0f; private var f1 = 0f; private var k = 1f
        private var env = 0f; private var decay = 0f; private var amp = 0f
        fun hit(f0: Float, fEnd: Float, a: Float, sec: Float) {
            f = f0; f1 = fEnd; k = exp(-6.9f / (sec * 0.4f * RATE)); env = 1f; decay = exp(-6.9f / (sec * RATE)); amp = a; ph = 0f
        }
        fun next(): Float {
            if (env < 0.0005f) return 0f
            f = f1 + (f - f1) * k
            ph += f / RATE; if (ph >= 1f) ph -= 1f
            env *= decay
            return sin(TAU * ph) * env * amp
        }
    }

    /** Tiếng vọng (một đường trễ có hồi tiếp, lọc bớt âm cao): tạo cảm giác không gian. */
    private class Echo(sec: Float, private val fb: Float, private val mix: Float) {
        private val buf = FloatArray((RATE * sec).toInt()); private var p = 0; private var lp = 0f
        fun f(x: Float): Float {
            val y = buf[p]
            lp += 0.35f * (y - lp)
            buf[p] = x + lp * fb
            if (++p >= buf.size) p = 0
            return x + y * mix
        }
    }

    private fun clampI(i: Int, n: Int) = if (i < 0) 0 else if (i >= n) n - 1 else i

    /** Tiên hiệp: đàn tranh ngũ cung thong thả, sáo ngân xa, tiếng vọng. */
    private class TienHiep : Music {
        val r = Rng(); val scale = intArrayOf(60, 62, 64, 67, 69, 72, 74, 76, 79, 81)
        val pl = Array(5) { Pluck(r) }; val bass = Pluck(r); val fl = Osc(0.15f, 5f, 0.004f); val ec = Echo(0.36f, 0.38f, 0.4f)
        val moves = intArrayOf(-2, -1, -1, 1, 1, 2); val bassNotes = intArrayOf(48, 43, 48, 45); val near = intArrayOf(-1, 1)
        val stepLen = (RATE * 0.42f).toInt(); var t = 0
        var i = 4; var k = 0; var v = 0; var grace = 0; var graceNote = 0; var flLeft = 0
        fun play(m: Int, a: Float) { v = (v + 1) % pl.size; pl[v].hit(hz(m), a, 0.9965f) }
        fun tick() {
            val s = k % 8
            if (r.unit() < (if (s >= 6) 0.25f else 0.7f)) {
                i = clampI(i + r.pick(moves), scale.size)
                play(scale[i], 0.2f + 0.1f * r.unit())
                if (r.unit() < 0.18f) { grace = (RATE * 0.21f).toInt(); graceNote = scale[clampI(i + r.pick(near), scale.size)] }
            }
            if (s == 0) bass.hit(hz(r.pick(bassNotes)), 0.22f, 0.998f)
            if (flLeft > 0 && --flLeft == 0) fl.to(0f, 1.2f)
            if (k % 16 == 8 && r.unit() < 0.6f) { fl.set(hz(scale[5 + r.int(4)])); fl.to(0.06f, 0.8f); flLeft = 5 + r.int(4) }
            else if (flLeft == 3 && r.unit() < 0.5f) fl.set(hz(scale[4 + r.int(5)]))
            k++
        }
        override fun next(): Float {
            if (--t <= 0) { t = stepLen; tick() }
            if (grace > 0 && --grace == 0) play(graceNote, 0.14f)
            var s = bass.next() + fl.next()
            for (p in pl) s += p.next()
            return ec.f(s) * 2.0f
        }
    }

    /** Kiếm hiệp: tỳ bà gảy nhanh, dứt khoát, trống trầm giữ nhịp. */
    private class KiemHiep : Music {
        val r = Rng(); val scale = intArrayOf(57, 60, 62, 64, 67, 69, 72, 74, 76)
        val pl = Array(4) { Pluck(r) }; val bass = Pluck(r); val drum = Thump(); val fl = Osc(0.2f, 5.5f, 0.005f); val ec = Echo(0.27f, 0.3f, 0.3f)
        val acc = floatArrayOf(1f, 0.3f, 0.6f, 0.3f, 0.9f, 0.3f, 0.6f, 0.5f)
        val moves = intArrayOf(-3, -2, -1, -1, 1, 1, 2, 3); val bassNotes = intArrayOf(45, 40, 43, 45)
        val stepLen = (RATE * 0.22f).toInt(); val tremLen = (RATE * 0.073f).toInt(); var t = 0
        var i = 4; var k = 0; var v = 0; var trem = 0; var tremT = 0; var flLeft = 0
        fun play(m: Int, a: Float) { v = (v + 1) % pl.size; pl[v].hit(hz(m), a, 0.995f) }
        fun tick() {
            val s = k % 8; val bar = k / 8
            if (r.unit() < acc[s]) {
                i = clampI(i + r.pick(moves), scale.size)
                play(scale[i], (0.16f + 0.1f * r.unit()) * (0.7f + 0.3f * acc[s]))
                if (s == 4 && r.unit() < 0.3f) { trem = 3; tremT = tremLen } // vê dây
            }
            if (s == 0) { drum.hit(95f, 48f, 0.3f, 0.35f); bass.hit(hz(bassNotes[bar % 4]), 0.22f, 0.997f) }
            else if (s == 4 && r.unit() < 0.6f) drum.hit(80f, 45f, 0.18f, 0.25f)
            else if (s == 6 && r.unit() < 0.35f) drum.hit(120f, 70f, 0.12f, 0.12f)
            if (flLeft > 0 && --flLeft == 0) fl.to(0f, 0.6f)
            if (s == 0 && bar % 4 == 2 && r.unit() < 0.6f) { fl.set(hz(scale[4 + r.int(4)])); fl.to(0.05f, 0.3f); flLeft = 6 + r.int(6) }
            k++
        }
        override fun next(): Float {
            if (--t <= 0) { t = stepLen; tick() }
            if (trem > 0 && --tremT <= 0) { trem--; tremT = tremLen; play(scale[i], 0.12f) }
            var s = bass.next() + drum.next() + fl.next()
            for (p in pl) s += p.next()
            return ec.f(s) * 1.6f
        }
    }

    /** Ngôn tình: piano mềm rải hợp âm chậm, thỉnh thoảng một nét giai điệu. */
    private class NgonTinh : Music {
        val r = Rng(); val ec = Echo(0.3f, 0.3f, 0.3f)
        val chords = arrayOf(intArrayOf(48, 60, 64, 67), intArrayOf(43, 59, 62, 67), intArrayOf(45, 60, 64, 69), intArrayOf(41, 60, 65, 69))
        val arp = intArrayOf(0, 1, 2, 3, 2, 1, 2, 3)
        val vs = Array(8) { Tone() }; var v = 0; var k = 0
        val stepLen = (RATE * 0.5f).toInt(); var t = 0
        fun play(m: Int, a: Float, sec: Float) { v = (v + 1) % vs.size; vs[v].hit(hz(m), a, sec, 0.35f, 0.1f, 0.004f) }
        fun tick() {
            val s = k % 8; val c = chords[(k / 8) % 4]
            play(c[arp[s]], (if (s == 0) 0.15f else 0.09f) + 0.03f * r.unit(), if (s == 0) 3f else 1.8f)
            if ((s == 0 || s == 4 || s == 6) && r.unit() < 0.45f) play(c[1 + r.int(3)] + 12, 0.11f + 0.03f * r.unit(), 2.6f)
            k++
        }
        override fun next(): Float {
            if (--t <= 0) { t = stepLen; tick() }
            var s = 0f
            for (x in vs) s += x.next()
            return ec.f(s) * 1.7f
        }
    }

    /** Kinh dị: âm trầm u ám lệch tông, gió rít xa, tiếng chuông lạnh và nhịp thình thịch thưa. */
    private class KinhDi : Music {
        val r = Rng(); val ec = Echo(0.47f, 0.55f, 0.5f)
        val d = arrayOf(Osc(0.3f), Osc(0.3f), Osc(0.2f))
        val bell = arrayOf(Tone(), Tone()); val drum = Thump()
        val bellNotes = intArrayOf(75, 76, 81, 82, 87, 88); val offs = intArrayOf(1, 6, -6)
        var by = 0f; var wf = 0f; var wl = 0f; var wb = 0f; var wg = 0.3f; var wgT = 0.3f; var wc = 700f; var wcT = 700f; var t = 0
        var nextBell = RATE * 4; var second = 0; var secondNote = 0; var nextDrum = RATE * 9; var sway = 0
        init { d[0].set(55f); d[1].set(55.7f); d[2].set(81.2f) }
        override fun next(): Float {
            // Âm trầm: ba nốt lệch nhau, mạnh yếu thay đổi chậm
            if (--sway <= 0) {
                sway = RATE * 3
                for (o in d) o.to(0.04f + 0.07f * r.unit(), 3f)
                wgT = r.unit(); wcT = 500f + 1100f * r.unit()
            }
            // Gió rít: tiếng ồn qua bộ lọc thông dải, tần số trôi chậm
            wg += (wgT - wg) / (RATE * 1.5f); wc += (wcT - wc) / (RATE * 1.5f)
            if (++t >= 32) { t = 0; wf = 2f * sin(PI.toFloat() * wc / RATE) }
            val n = r.next()
            by = (by + 0.02f * n) / 1.02f
            wl += wf * wb; val high = n * 0.3f - wl - wb / 4f; wb += wf * high
            if (--nextBell <= 0) {
                nextBell = (RATE * (6f + 8f * r.unit())).toInt()
                val m = r.pick(bellNotes)
                bell[0].hit(hz(m), 0.05f, 5f, 0f, 0.2f, 0.8f)
                if (r.unit() < 0.5f) { second = (RATE * 1.5f).toInt(); secondNote = m + r.pick(offs) }
            }
            if (second > 0 && --second == 0) bell[1].hit(hz(secondNote), 0.04f, 5f, 0f, 0.2f, 0.8f)
            if (--nextDrum <= 0) { nextDrum = (RATE * (9f + 11f * r.unit())).toInt(); drum.hit(60f, 36f, 0.3f, 0.6f) }
            return ec.f(d[0].next() + d[1].next() + d[2].next() + by * 1.2f + wb * wg * wg * 0.5f + bell[0].next() + bell[1].next() + drum.next())
        }
    }

    /** Trinh thám: bè trầm lặp đi lặp lại, tiếng gõ khẽ, vài nốt chuông gợi hồi hộp. */
    private class TrinhTham : Music {
        val r = Rng(); val ec = Echo(0.42f, 0.4f, 0.35f)
        val bassV = arrayOf(Tone(), Tone()); val vib = arrayOf(Tone(), Tone(), Tone()); val pad = arrayOf(Osc(0.2f), Osc(0.2f), Osc(0.2f))
        /** Bước trong ô nhịp 16 → quãng so với nốt gốc (99 = nghỉ). */
        val bassAt = intArrayOf(0, 99, 99, 0, 99, 99, 3, 99, 0, 99, 99, 0, 99, 99, -2, 99)
        val roots = intArrayOf(38, 38, 34, 31)
        val pads = arrayOf(intArrayOf(50, 53, 57), intArrayOf(50, 53, 57), intArrayOf(50, 53, 58), intArrayOf(50, 55, 58))
        val mel = intArrayOf(62, 65, 69, 72, 74, 77); val steps = intArrayOf(3, 5, -2)
        val stepLen = (RATE * 0.28f).toInt(); var t = 0
        var k = 0; var b = 0; var vv = 0; var hat = 0f; var hl = 0f; var melAt = -1; var melNext = -1; var melNote = 0
        fun tick() {
            val s = k % 16; val bar = k / 16; val c = (bar / 2) % 4
            if (s == 0) {
                for (j in 0 until 3) { pad[j].set(hz(pads[c][j])); pad[j].to(0.028f, 1.5f) }
                melAt = if (r.unit() < 0.65f) 2 + r.int(10) else -1; melNext = -1
            }
            if (bassAt[s] != 99) { b = 1 - b; bassV[b].hit(hz(roots[c] + bassAt[s] + 12), 0.16f, 0.5f, 0.7f, 0.4f, 0.004f) }
            if (s % 4 == 2) hat = 0.05f + 0.02f * r.unit()
            if (s == melAt) {
                melNote = r.pick(mel); vv = (vv + 1) % 3
                vib[vv].hit(hz(melNote), 0.09f, 2.4f, 0f, 0.1f, 0.003f)
                if (r.unit() < 0.5f) melNext = s + 2
            } else if (s == melNext) { vv = (vv + 1) % 3; vib[vv].hit(hz(melNote + r.pick(steps)), 0.07f, 2.4f, 0f, 0.1f, 0.003f) }
            k++
        }
        override fun next(): Float {
            if (--t <= 0) { t = stepLen; tick() }
            val n = r.next()
            hl += 0.5f * (n - hl); hat *= 0.9985f
            var s = (n - hl) * hat
            for (x in bassV) s += x.next()
            for (x in vib) s += x.next()
            for (o in pad) s += o.next()
            return ec.f(s) * 2.0f
        }
    }

    /** Phiêu lưu: đệm dây đổi hợp âm chậm, tiếng kèn xa và trống định âm. */
    private class PhieuLuu : Music {
        val r = Rng(); val ec = Echo(0.38f, 0.4f, 0.4f)
        val chords = arrayOf(intArrayOf(45, 52, 57, 60), intArrayOf(41, 48, 57, 60), intArrayOf(48, 55, 60, 64), intArrayOf(43, 50, 59, 62))
        val pad = arrayOf(Osc(0.3f), Osc(0.3f), Osc(0.25f), Osc(0.2f)); val horn = arrayOf(Tone(), Tone(), Tone()); val drum = Thump()
        val scale = intArrayOf(69, 72, 74, 76, 79, 81); val moves = intArrayOf(-2, -1, -1, 1, 1, 2)
        val stepLen = (RATE * 0.55f).toInt(); var t = 0
        var k = 0; var i = 2; var v = 0
        fun tick() {
            val s = k % 8; val c = chords[(k / 8) % 4]
            if (s == 0) {
                for (j in 0 until 4) { pad[j].set(hz(c[j])); pad[j].to(if (j == 0) 0.06f else 0.04f, 1.2f) }
                drum.hit(85f, 50f, 0.28f, 0.7f)
            } else if (s == 4 && r.unit() < 0.4f) drum.hit(75f, 48f, 0.15f, 0.5f)
            if (r.unit() < (if (s % 2 == 1) 0.3f else 0.55f)) {
                i = clampI(i + r.pick(moves), scale.size)
                v = (v + 1) % 3
                horn[v].hit(hz(scale[i]), 0.1f, 1.6f, 0.5f, 0.25f, 0.06f)
            }
            k++
        }
        override fun next(): Float {
            if (--t <= 0) { t = stepLen; tick() }
            var s = drum.next()
            for (o in pad) s += o.next()
            for (x in horn) s += x.next()
            return ec.f(s) * 1.4f
        }
    }
}
