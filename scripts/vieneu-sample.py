# Tạm thời: thử giọng Thục Đoan của VieNeu-TTS v3 Turbo trên máy chủ GitHub (CPU 4 luồng):
# đo tốc độ fp32/int8, dung lượng mô hình, và nghe các mức "diễn cảm" (temperature) + tiếng cười/thở dài. Sẽ xoá khi xong.
import os, time
from pathlib import Path
from vieneu import Vieneu

VOICE = "Thục Đoan"
TEXT = ("Đêm ấy trời mưa rất to. Ông lão ngồi bên bếp lửa, chậm rãi kể lại câu chuyện năm xưa. "
        "Năm 1987, khi tôi mới hai mươi tuổi, cả làng chỉ có 3 chiếc xe đạp. "
        "“Cháu có tin không?” – ông hỏi, rồi bật cười. Không ai trả lời. "
        "Ngoài hiên, gió vẫn thổi từng cơn qua rặng tre, mang theo mùi đất ẩm và tiếng ếch kêu xa xa.")
CUES = ("Ông lão nhìn tôi rồi bật cười [cười]. Cháu à, đời người ngắn lắm. [thở dài] "
        "Năm ấy, ông cũng từng nghĩ mình sẽ đi thật xa.")
threads = int(os.environ.get("THREADS", "4"))
out = Path("vieneu-out"); out.mkdir(exist_ok=True)
rows = []

def run(tts, label, text, fname, **kw):
    t0 = time.time(); wav = tts.infer(text, voice=VOICE, apply_watermark=False, **kw); took = time.time() - t0
    secs = len(wav) / tts.sample_rate
    tts.save(wav, str(out / fname)); rows.append((label, secs, took, took / secs))
    print(f"{label}: {secs:.1f}s âm thanh, mất {took:.1f}s (RTF {took / secs:.2f}) → {fname}", flush=True)

def sizes(tag):
    import glob
    root = Path.home() / ".cache/huggingface/hub"
    tot = 0
    for f in sorted(root.rglob("*")):
        if f.is_file() and not f.is_symlink() and "blobs" in f.parts:
            tot += f.stat().st_size
    print(f"[{tag}] dung lượng bộ nhớ đệm HF: {tot/1e6:.0f} MB", flush=True)
    for d in root.glob("models--*"):
        s = sum(p.stat().st_size for p in (d / "blobs").glob("*") if p.is_file()) if (d / "blobs").exists() else 0
        print(f"   {d.name}: {s/1e6:.0f} MB", flush=True)

for prec in ("int8", "fp32"):
    try:
        t0 = time.time(); tts = Vieneu(precision=prec, threads=threads); load = time.time() - t0
        print(f"== Turbo {prec}: nạp {load:.1f}s, {threads} luồng", flush=True)
        sizes(prec)
        run(tts, f"Turbo {prec} · diễn cảm 0,8 (mặc định)", TEXT, f"turbo-{prec}-t0.8.wav", temperature=0.8)
        if prec == "int8":
            run(tts, "Turbo int8 · diễn cảm 0,5 (đều, chắc)", TEXT, "turbo-int8-t0.5.wav", temperature=0.5)
            run(tts, "Turbo int8 · diễn cảm 1,0 (bay bổng)", TEXT, "turbo-int8-t1.0.wav", temperature=1.0)
            run(tts, "Turbo int8 · cười / thở dài", CUES, "turbo-int8-cam-xuc.wav", temperature=0.8)
        del tts
    except Exception as e:
        print(f"== Turbo {prec}: LỖI {e!r}", flush=True)

with open(os.environ.get("GITHUB_STEP_SUMMARY", os.devnull), "a", encoding="utf-8") as f:
    f.write(f"### VieNeu-TTS v3 Turbo, giọng {VOICE}, {threads} luồng CPU\n\n| Bản | Âm thanh | Thời gian tạo | RTF |\n|---|---|---|---|\n")
    for label, secs, took, rtf in rows:
        f.write(f"| {label} | {secs:.1f} s | {took:.1f} s | {rtf:.2f} |\n")
