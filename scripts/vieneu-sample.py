# Tạm thời: in cấu trúc mô hình VieNeu-TTS v3 Turbo (int8) để chuyển bộ đọc sang Kotlin. Sẽ xoá khi xong.
import json, os
from pathlib import Path
import numpy as np
from huggingface_hub import hf_hub_download
import onnxruntime as ort

REPO, SUB = "pnnbao-ump/VieNeu-TTS-v3-Turbo", "onnx_int8"
CODEC = "OpenMOSS-Team/MOSS-Audio-Tokenizer-Nano-ONNX"
G = ["vieneu_prefill.onnx", "vieneu_decode_step.onnx", "vieneu_acoustic_cached.onnx", "vieneu_backbone_shared.data",
     "vieneu_v3_heads.npz", "config.json", "tokenizer.json"]
C = ["moss_audio_tokenizer_decode_full.onnx", "moss_audio_tokenizer_decode_shared.data",
     "moss_audio_tokenizer_decode_step.onnx", "codec_browser_onnx_meta.json"]
paths = {f: hf_hub_download(REPO, f, subfolder=SUB) for f in G}
paths.update({f: hf_hub_download(CODEC, f) for f in C})
from huggingface_hub import HfApi
api = HfApi()
for repo, sub in ((REPO, SUB), (CODEC, None)):
    info = api.model_info(repo, files_metadata=True)
    for s in info.siblings:
        if sub is None or s.rfilename.startswith(sub + "/"):
            print("FILE", repo, s.rfilename, s.size)
print("URLS", {f: f"https://huggingface.co/{REPO}/resolve/main/{SUB}/{f}" for f in G})
cfg = json.load(open(paths["config.json"]))
print("CONFIG", json.dumps({k: v for k, v in cfg.items() if not isinstance(v, (dict, list)) or len(json.dumps(v)) < 400}, ensure_ascii=False))
tk = json.load(open(paths["tokenizer.json"]))
m = tk["model"]
print("TOK model", m.get("type"), {k: (v if not isinstance(v, (dict, list)) else f"<{type(v).__name__} {len(v)}>") for k, v in m.items()})
print("TOK normalizer", json.dumps(tk.get("normalizer"))[:500])
print("TOK pre_tokenizer", json.dumps(tk.get("pre_tokenizer"))[:500])
print("TOK post_processor", json.dumps(tk.get("post_processor"))[:300])
print("TOK decoder", json.dumps(tk.get("decoder"))[:300])
print("TOK added", [(a["id"], a["content"], a.get("special")) for a in tk.get("added_tokens", [])][:40])
v = m.get("vocab")
if isinstance(v, dict):
    print("TOK vocab sample", list(v.items())[:60], "| multi-char keys:", [k for k in v if len(k) > 1][:60])
if m.get("merges"): print("TOK merges", len(m["merges"]), m["merges"][:10])
from tokenizers import Tokenizer
tok = Tokenizer.from_file(paths["tokenizer.json"])
from vieneu_utils.phonemize_text import phonemize_text_with_emotions
for t in ["Xin chào, đây là giọng đọc mới của bạn.", "Ông lão bật cười [cười]. Cháu à. [thở dài] Năm 1987."]:
    ph = phonemize_text_with_emotions(t)
    print("PH", repr(ph)); print("IDS", tok.encode(ph, add_special_tokens=False).ids)
z = np.load(paths["vieneu_v3_heads.npz"])
for k in z.files: print("NPZ", k, z[k].dtype, z[k].shape)
for f in ["vieneu_prefill.onnx", "vieneu_decode_step.onnx", "vieneu_acoustic_cached.onnx", "moss_audio_tokenizer_decode_full.onnx", "moss_audio_tokenizer_decode_step.onnx"]:
    s = ort.InferenceSession(paths[f], providers=["CPUExecutionProvider"])
    print("ONNX", f, "IN", [(i.name, i.type, i.shape) for i in s.get_inputs()], "OUT", [(o.name, o.type, o.shape) for o in s.get_outputs()][:6])
print("META", json.dumps(json.load(open(paths["codec_browser_onnx_meta.json"])))[:1500])
v = json.load(open(Path(__import__("vieneu").__file__).parent / "assets/voices_v3_turbo.json"))
print("VOICES", [(n, p.get("description"), p.get("region")) for n, p in v["presets"].items()])
