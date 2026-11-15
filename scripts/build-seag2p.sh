#!/usr/bin/env bash
# Build libseag2p_jni.so (bộ chuyển chữ thành âm vị sea-g2p cho giọng VieNeu Nano) cho Android
# và chép vào plugins/sherpa-tts/android/src/main/jniLibs/<kiến trúc>/.
# Cần: Rust (rustup) và Android NDK. Máy chủ GitHub có sẵn cả hai.
# Chạy SAU scripts/fetch-sherpa.sh (script đó tạo lại thư mục jniLibs).
set -euo pipefail

CRATE=plugins/sherpa-tts/native/seag2p
JNI=plugins/sherpa-tts/android/src/main/jniLibs
ABIS="${SHERPA_ABIS:-arm64-v8a armeabi-v7a}"
API=23

HASH="$(cat "$CRATE/Cargo.toml" "$CRATE/src/lib.rs" | sha256sum | cut -c1-16)"
ok=1
for abi in $ABIS; do
  [ -f "$JNI/$abi/libseag2p_jni.so" ] && [ "$(cat "$JNI/$abi/.seag2p" 2>/dev/null)" = "$HASH" ] || ok=0
done
if [ "$ok" = 1 ]; then echo "libseag2p_jni.so đã có sẵn, bỏ qua."; exit 0; fi

command -v cargo >/dev/null || { echo "Thiếu Rust. Cài tại https://rustup.rs rồi chạy lại." >&2; exit 1; }

NDK="${ANDROID_NDK_LATEST_HOME:-${ANDROID_NDK_HOME:-${ANDROID_NDK_ROOT:-}}}"
if [ -z "$NDK" ] || [ ! -d "$NDK" ]; then
  SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
  NDK="$(ls -d "$SDK"/ndk/* 2>/dev/null | sort -V | tail -1 || true)"
fi
[ -n "$NDK" ] && [ -d "$NDK" ] || { echo "Không tìm thấy Android NDK (đặt biến ANDROID_NDK_HOME)." >&2; exit 1; }
BIN="$(ls -d "$NDK"/toolchains/llvm/prebuilt/*/bin | head -1)"
echo "Dùng NDK: $NDK"

for abi in $ABIS; do
  case "$abi" in
    arm64-v8a)   target=aarch64-linux-android;   clang=aarch64-linux-android$API-clang ;;
    armeabi-v7a) target=armv7-linux-androideabi; clang=armv7a-linux-androideabi$API-clang ;;
    x86_64)      target=x86_64-linux-android;    clang=x86_64-linux-android$API-clang ;;
    *) echo "Kiến trúc không hỗ trợ: $abi" >&2; exit 1 ;;
  esac
  rustup target add "$target" >/dev/null
  var="CARGO_TARGET_$(echo "$target" | tr 'a-z-' 'A-Z_')_LINKER"
  echo "Đang build sea-g2p cho $abi…"
  # max-page-size 16 KB: bắt buộc với máy Android 15+ dùng trang nhớ 16 KB
  env "$var=$BIN/$clang" RUSTFLAGS="-C link-arg=-Wl,-z,max-page-size=16384" \
    cargo build --release --manifest-path "$CRATE/Cargo.toml" --target "$target"
  mkdir -p "$JNI/$abi"
  cp "$CRATE/target/$target/release/libseag2p_jni.so" "$JNI/$abi/"
  echo "$HASH" > "$JNI/$abi/.seag2p"
done
ls -l "$JNI"/*/libseag2p_jni.so
