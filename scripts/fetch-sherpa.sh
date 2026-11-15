#!/usr/bin/env bash
# Tải thư viện sherpa-onnx cho Android vào plugin:
#   - các file .so (mã máy) → plugins/sherpa-tts/android/src/main/jniLibs/<kiến trúc>/
#   - Tts.kt (lớp Kotlin gọi vào .so) → plugins/sherpa-tts/android/src/main/java/com/k2fsa/sherpa/onnx/
# Hai thứ này phải cùng phiên bản, nên luôn tải theo cùng một SHERPA_VERSION.
#
# Đổi phiên bản: SHERPA_VERSION=2.0.0 bash scripts/fetch-sherpa.sh
set -euo pipefail

VER="${SHERPA_VERSION:-2.0.0}"
# Lớp Java của ONNX Runtime (cho giọng VieNeu Nano). Chỉ lấy classes.jar và libonnxruntime4j_jni.so;
# libonnxruntime.so thì dùng chung bản đi kèm sherpa-onnx (1.28.2), nên số này phải <= bản đó.
ORT_VER="${ORT_JAVA_VERSION:-1.28.0}"
ABIS="${SHERPA_ABIS:-arm64-v8a armeabi-v7a}"   # thêm x86_64 nếu muốn chạy trên máy ảo Intel
PLUGIN=plugins/sherpa-tts/android/src/main
STAMP="$PLUGIN/jniLibs/.version"

LIBS=plugins/sherpa-tts/android/libs
if [ -f "$STAMP" ] && [ "$(cat "$STAMP")" = "$VER+ort$ORT_VER+v2" ] && [ -f "$LIBS/onnxruntime-android.jar" ] && [ -f "$PLUGIN/java/com/k2fsa/sherpa/onnx/Tts.kt" ]; then
  echo "sherpa-onnx $VER đã có sẵn, bỏ qua."
  exit 0
fi

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "Đang tải sherpa-onnx $VER…"
curl -fL --retry 3 -o "$TMP/sherpa.aar" \
  "https://github.com/k2-fsa/sherpa-onnx/releases/download/v$VER/sherpa-onnx-$VER.aar"

unzip -q "$TMP/sherpa.aar" -d "$TMP/aar"
rm -rf "$PLUGIN/jniLibs"
mkdir -p "$PLUGIN/jniLibs"
for abi in $ABIS; do
  if [ -d "$TMP/aar/jni/$abi" ]; then
    cp -r "$TMP/aar/jni/$abi" "$PLUGIN/jniLibs/"
  else
    echo "Cảnh báo: gói không có thư mục jni/$abi" >&2
  fi
done
ls -R "$PLUGIN/jniLibs"

mkdir -p "$PLUGIN/java/com/k2fsa/sherpa/onnx"
curl -fL --retry 3 -o "$PLUGIN/java/com/k2fsa/sherpa/onnx/Tts.kt" \
  "https://raw.githubusercontent.com/k2-fsa/sherpa-onnx/v$VER/sherpa-onnx/kotlin-api/Tts.kt"

echo "Đang tải lớp Java của ONNX Runtime $ORT_VER…"
curl -fL --retry 3 -o "$TMP/ort.aar" \
  "https://repo1.maven.org/maven2/com/microsoft/onnxruntime/onnxruntime-android/$ORT_VER/onnxruntime-android-$ORT_VER.aar"
unzip -q "$TMP/ort.aar" -d "$TMP/ort"
mkdir -p "$LIBS"
cp "$TMP/ort/classes.jar" "$LIBS/onnxruntime-android.jar"
for abi in $ABIS; do
  cp "$TMP/ort/jni/$abi/libonnxruntime4j_jni.so" "$PLUGIN/jniLibs/$abi/"
  # Lớp JNI (bản Maven) phải đòi đúng phiên bản ký hiệu của libonnxruntime.so đi kèm sherpa-onnx
  python3 scripts/patch-ort-version.py "$PLUGIN/jniLibs/$abi/libonnxruntime.so" "$PLUGIN/jniLibs/$abi/libonnxruntime4j_jni.so"
done

echo "$VER+ort$ORT_VER+v2" > "$STAMP"
echo "Xong: sherpa-onnx $VER"
