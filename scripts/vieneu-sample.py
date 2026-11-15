# Tạm thời: đọc thử một đoạn bằng VieNeu-TTS v3 Nano (một giọng) trên máy chủ GitHub,
# để nghe chất lượng và đo tốc độ trước khi đưa vào app Android. Sẽ xoá khi thử xong.
import json, os, sys, time
from pathlib import Path
from vieneu import Vieneu

VOICES = ["Adam", "Ái Hân"]   # hai giọng miền Nam của bản Nano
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
for voice in VOICES:
    for steps, sway in ((8, -1.0), (16, 0.0)):
        t0 = time.time()
        wav = tts.infer(TEXT, voice=voice, steps=steps, sway=sway, apply_watermark=False)
        took = time.time() - t0
        secs = len(wav) / tts.sample_rate
        name = f"{voice.replace(' ', '-')}-{steps}-buoc.wav"
        tts.save(wav, str(out / name))
        rows.append((voice, steps, secs, took, took / secs))
        print(f"{voice}, {steps} bước: {secs:.1f} giây âm thanh, mất {took:.1f} giây (RTF {took / secs:.2f}) → {name}")

# Thông số mô hình, để đối chiếu với bản Kotlin trong app (NanoEngine.kt)
e = tts.engine
for nm, sess in (("text_encoder", e.s_text), ("duration_predictor", e.s_dur), ("vector_estimator", e.s_ve), ("codec_decoder", e.s_dec)):
    print(nm, "IN", [(i.name, i.type, i.shape) for i in sess.get_inputs()], "OUT", [(o.name, o.type, o.shape) for o in sess.get_outputs()])
print("config:", {k: (v if not isinstance(v, (dict, list)) else f"<{type(v).__name__} {len(v)}>") for k, v in e.cfg.items()})
print("emotion_tags:", e.cfg.get("emotion_tags"))
print("vocab (30 mục đầu):", list(e.cfg["vocab"].items())[:30], "| khoá dài hơn 1 ký tự:", [k for k in e.cfg["vocab"] if len(k) != 1][:20])
import numpy as np
from huggingface_hub import hf_hub_download
c = np.load(hf_hub_download("pnnbao-ump/VieNeu-TTS-v3-Nano", "constants.npz"))
print("constants:", {k: (c[k].dtype.str, c[k].shape) for k in c.files})
from vieneu_utils.phonemize_text import phonemize_text_with_emotions
for t in ("Xin chào, đây là giọng đọc mới của bạn.", "Năm 1987, cả làng chỉ có 3 chiếc xe đạp."):
    ph = phonemize_text_with_emotions(t); print("phones:", repr(ph), "→ ids", e.encode_phones(ph).tolist()[0][:40])
import sea_g2p; print("sea-g2p", getattr(sea_g2p, "__version__", "?"))
import importlib.metadata as md; print("sea-g2p dist", md.version("sea-g2p"), "| vieneu", md.version("vieneu"), "| onnxruntime", md.version("onnxruntime"))

# Dung lượng các tệp mô hình đã tải (để biết app phải tải bao nhiêu)
d = Path(tts.engine.s_text._model_path).parent if hasattr(tts.engine.s_text, "_model_path") else None
if d:
    total = 0
    for f in sorted(d.iterdir()):
        n = f.stat().st_size; total += n
        print(f"  {f.name}: {n / 1e6:.1f} MB")
    print(f"  Tổng: {total / 1e6:.1f} MB")

with open(os.environ.get("GITHUB_STEP_SUMMARY", os.devnull), "a", encoding="utf-8") as f:
    f.write(f"### VieNeu-TTS v3 Nano, {threads} luồng CPU\n\n| Giọng | Số bước | Âm thanh | Thời gian tạo | RTF |\n|---|---|---|---|---|\n")
    for voice, steps, secs, took, rtf in rows:
        f.write(f"| {voice} | {steps} | {secs:.1f} s | {took:.1f} s | {rtf:.2f} |\n")
