#!/usr/bin/env bash
# Tải thư viện sherpa-onnx cho Android vào plugin:
#   - các file .so (mã máy) → plugins/sherpa-tts/android/src/main/jniLibs/<kiến trúc>/
#   - Tts.kt (lớp Kotlin gọi vào .so) → plugins/sherpa-tts/android/src/main/java/com/k2fsa/sherpa/onnx/
# Hai thứ này phải cùng phiên bản, nên luôn tải theo cùng một SHERPA_VERSION.
#
# Đổi phiên bản: SHERPA_VERSION=2.0.0 bash scripts/fetch-sherpa.sh
set -euo pipefail

VER="${SHERPA_VERSION:-2.0.0}"
ABIS="${SHERPA_ABIS:-arm64-v8a armeabi-v7a}"   # thêm x86_64 nếu muốn chạy trên máy ảo Intel
PLUGIN=plugins/sherpa-tts/android/src/main
STAMP="$PLUGIN/jniLibs/.version"

if [ -f "$STAMP" ] && [ "$(cat "$STAMP")" = "$VER" ] && [ -f "$PLUGIN/java/com/k2fsa/sherpa/onnx/Tts.kt" ]; then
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

echo "$VER" > "$STAMP"
echo "Xong: sherpa-onnx $VER"
