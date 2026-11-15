# Tạm thời: đọc thử một đoạn bằng VieNeu-TTS v3 Nano (một giọng) trên máy chủ GitHub,
# để nghe chất lượng và đo tốc độ trước khi đưa vào app Android. Sẽ xoá khi thử xong.
import json, os, sys, time
from pathlib import Path
from vieneu import Vieneu

VOICE = "Đức Trí"   # Nam · Bắc · phong cách đọc truyện
TEXT = ("Đêm ấy trời mưa rất to. Ông lão ngồi bên bếp lửa, chậm rãi kể lại câu chuyện năm xưa. "
        "Năm 1987, khi tôi mới hai mươi tuổi, cả làng chỉ có 3 chiếc xe đạp. "
        "“Cháu có tin không?” – ông hỏi, rồi bật cười. Không ai trả lời. "
        "Ngoài hiên, gió vẫn thổi từng cơn qua rặng tre, mang theo mùi đất ẩm và tiếng ếch kêu xa xa.")

threads = int(os.environ.get("THREADS", "4"))
t0 = time.time()
tts = Vieneu(mode="v3nano", threads=threads)
load = time.time() - t0
print(f"Nạp mô hình: {load:.1f} giây, {threads} luồng CPU")

out = Path("vieneu-out"); out.mkdir(exist_ok=True)
rows = []
for steps, sway in ((16, 0.0), (8, -1.0)):
    t0 = time.time()
    wav = tts.infer(TEXT, voice=VOICE, steps=steps, sway=sway, apply_watermark=False)
    took = time.time() - t0
    secs = len(wav) / tts.sample_rate
    name = f"duc-tri-{steps}-buoc.wav"
    tts.save(wav, str(out / name))
    rows.append((steps, secs, took, took / secs))
    print(f"{steps} bước: {secs:.1f} giây âm thanh, mất {took:.1f} giây (RTF {took / secs:.2f}) → {name}")

# Dung lượng các tệp mô hình đã tải (để biết app phải tải bao nhiêu)
d = Path(tts.engine.s_text._model_path).parent if hasattr(tts.engine.s_text, "_model_path") else None
if d:
    total = 0
    for f in sorted(d.iterdir()):
        n = f.stat().st_size; total += n
        print(f"  {f.name}: {n / 1e6:.1f} MB")
    print(f"  Tổng: {total / 1e6:.1f} MB")

with open(os.environ.get("GITHUB_STEP_SUMMARY", os.devnull), "a", encoding="utf-8") as s:
    s.write(f"### VieNeu-TTS v3 Nano, giọng {VOICE}, {threads} luồng CPU\n\n| Số bước | Âm thanh | Thời gian tạo | RTF |\n|---|---|---|---|\n")
    for steps, secs, took, rtf in rows:
        s.write(f"| {steps} | {secs:.1f} s | {took:.1f} s | {rtf:.2f} |\n")
