# Tạm thời: tạo giọng "Thục Đoan" cho bản Nano và đọc thử để nghe, chạy trên máy chủ GitHub. Sẽ xoá khi xong.
#
# "Thục Đoan" (nữ, miền Nam, phong cách kể chuyện) là giọng có sẵn của VieNeu-TTS v3 Turbo, bản Nano không có.
# Cách làm: cho Turbo đọc một đoạn mẫu bằng giọng Thục Đoan, rồi dùng tính năng "ghi nhận giọng" của Nano
# trên đoạn mẫu đó để lấy véc-tơ giọng (192 số) và mảng phong cách [50, 256] mà app cần.
import gc, json, os, time
from pathlib import Path
import numpy as np
from vieneu import Vieneu

NAME = "Thục Đoan"
REF_TEXT = ("Ngày xưa, ở một làng nhỏ ven sông, có hai mẹ con sống trong căn nhà lá đơn sơ. "
            "Mỗi buổi sáng, người mẹ dậy thật sớm, nhóm bếp nấu cơm rồi ra đồng làm việc.")
TEXT = ("Đêm ấy trời mưa rất to. Ông lão ngồi bên bếp lửa, chậm rãi kể lại câu chuyện năm xưa. "
        "Năm 1987, khi tôi mới hai mươi tuổi, cả làng chỉ có 3 chiếc xe đạp. "
        "“Cháu có tin không?” – ông hỏi, rồi bật cười. Không ai trả lời. "
        "Ngoài hiên, gió vẫn thổi từng cơn qua rặng tre, mang theo mùi đất ẩm và tiếng ếch kêu xa xa.")
out = Path("vieneu-out"); out.mkdir(exist_ok=True)
rows = []

def timed(label, fn, sr):
    t0 = time.time(); wav = fn(); took = time.time() - t0; secs = len(wav) / sr
    rows.append((label, secs, took, took / secs)); print(f"{label}: {secs:.1f} giây âm thanh, mất {took:.1f} giây (RTF {took / secs:.2f})")
    return wav

# 1) Bản gốc: v3 Turbo (48 kHz)
turbo = Vieneu()
print("Turbo có giọng:", [n for _, n in turbo.list_preset_voices()])
ref = timed("Turbo · đoạn mẫu", lambda: turbo.infer(REF_TEXT, voice=NAME, apply_watermark=False), turbo.sample_rate)
turbo.save(ref, str(out / "thuc-doan-mau.wav"))
orig = timed("Turbo · bản gốc", lambda: turbo.infer(TEXT, voice=NAME, apply_watermark=False), turbo.sample_rate)
turbo.save(orig, str(out / "thuc-doan-TURBO-ban-goc.wav"))
try: turbo.close()
except Exception: pass
del turbo; gc.collect()

# 2) Nano ghi nhận giọng từ đoạn mẫu
nano = Vieneu(mode="v3nano", threads=int(os.environ.get("THREADS", "4")))
spk, style = nano.encode_reference(str(out / "thuc-doan-mau.wav"), denoise=False)
spk = np.asarray(spk, dtype=np.float32).reshape(-1); style = np.asarray(style, dtype=np.float32).reshape(-1, 256)
print("Giọng Nano:", spk.shape, style.shape)
voice = {"speaker_emb": spk, "style": style}
for steps, sway in ((8, -1.0), (16, 0.0)):
    wav = timed(f"Nano · {steps} bước", lambda: nano.infer(TEXT, voice=voice, steps=steps, sway=sway, apply_watermark=False), nano.sample_rate)
    nano.save(wav, str(out / f"thuc-doan-NANO-{steps}-buoc.wav"))

# 3) Tệp giọng đóng sẵn trong app: Thục Đoan + hai giọng miền Nam có sẵn của Nano
def pack(name, gender, desc, s, st):
    return {"name": name, "gender": gender, "description": desc,
            "speaker_emb": [round(float(x), 6) for x in np.asarray(s).reshape(-1)],
            "style": [[round(float(x), 5) for x in row] for row in np.asarray(st).reshape(-1, 256)]}
voices = [pack(NAME, "female", "Nữ · Nam · Phong cách kể chuyện (ghi nhận từ giọng Thục Đoan của v3 Turbo)", spk, style)]
for n in ("Adam", "Ái Hân"):
    p = nano.get_preset_voice(n)
    voices.append(pack(n, p.get("gender", ""), p.get("description", ""), p["speaker_emb"], p["style"]))
dest = Path("plugins/sherpa-tts/android/src/main/assets/vieneu-nano-voices.json")
dest.write_text(json.dumps({
    "source": "VieNeu-TTS (https://github.com/pnnbao97/VieNeu-TTS, Apache-2.0). Adam, Ái Hân: giọng có sẵn của v3 Nano. "
              "Thục Đoan: ghi nhận bằng v3 Nano từ đoạn mẫu do v3 Turbo đọc. Tạo bởi scripts/vieneu-sample.py.",
    "voices": voices}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print("Đã ghi", dest, dest.stat().st_size, "byte;", [v["name"] for v in voices])

with open(os.environ.get("GITHUB_STEP_SUMMARY", os.devnull), "a", encoding="utf-8") as f:
    f.write("### Giọng Thục Đoan: Turbo (gốc) và Nano (ghi nhận lại)\n\n| Bản | Âm thanh | Thời gian tạo | RTF |\n|---|---|---|---|\n")
    for label, secs, took, rtf in rows:
        f.write(f"| {label} | {secs:.1f} s | {took:.1f} s | {rtf:.2f} |\n")
