#!/usr/bin/env bash
# Build libseag2p_jni.so (bộ chuyển chữ thành âm vị sea-g2p cho giọng VieNeu Nano) cho Android
# và chép vào plugins/sherpa-tts/android/src/main/jniLibs/<kiến trúc>/.
# Cần: Rust (rustup) và Android NDK. Máy chủ GitHub có sẵn cả hai.
# Chạy SAU scripts/fetch-sherpa.sh (script đó tạo lại thư mục jniLibs).
set -euo pipefail

CRATE=plugins/sherpa-tts/native/seag2p
SRC=plugins/sherpa-tts/native/sea-g2p-src
SEA_REV=e825173f235d08ea19315b2b279fb11153b44cea   # đổi thì đổi cả SEA_G2P_DICT trong VoiceManager.kt
JNI=plugins/sherpa-tts/android/src/main/jniLibs
ABIS="${SHERPA_ABIS:-arm64-v8a armeabi-v7a}"
API=23

HASH="$( (echo "$SEA_REV-v2"; cat "$CRATE/Cargo.toml" "$CRATE/src/lib.rs") | sha256sum | cut -c1-16)"
ok=1
for abi in $ABIS; do
  [ -f "$JNI/$abi/libseag2p_jni.so" ] && [ "$(cat "$JNI/$abi/.seag2p" 2>/dev/null)" = "$HASH" ] || ok=0
done
if [ "$ok" = 1 ]; then echo "libseag2p_jni.so đã có sẵn, bỏ qua."; exit 0; fi

# Tải mã nguồn sea-g2p: chỉ đúng một commit, bỏ qua tệp lớn (từ điển .bin) không cần cho việc build
if [ "$(cat "$SRC/.rev" 2>/dev/null)" != "$SEA_REV" ]; then
  echo "Đang tải mã nguồn sea-g2p ($SEA_REV)…"
  rm -rf "$SRC"; mkdir -p "$SRC"
  git -C "$SRC" init -q
  git -C "$SRC" remote add origin https://github.com/pnnbao97/sea-g2p
  git -C "$SRC" fetch -q --depth 1 --filter=blob:limit=5m origin "$SEA_REV"
  git -C "$SRC" sparse-checkout set --no-cone '/Cargo.toml' '/Cargo.lock' '/src/' '/build.rs' '/LICENSE'
  git -C "$SRC" checkout -q FETCH_HEAD
  rm -rf "$SRC/.git"
  # Ba bảng từ rất lớn (hàng chục nghìn mục) viết dạng mảng-theo-giá-trị: rustc/LLVM cho ARM mất hơn 15 phút
  # để dịch. Đổi thành tham chiếu tới mảng hằng (nằm thẳng trong vùng dữ liệu chỉ đọc), kết quả chạy y hệt.
  for f in lang/vi/vi_bigrams.rs lang/vi/vi_top_syllables.rs lang/en/top_words.rs; do
    grep -q '^    \[$' "$SRC/src/$f" && grep -q '^    \]\.into_iter()\.collect()$' "$SRC/src/$f" \
      || { echo "Không vá được $f: mã nguồn sea-g2p đã đổi dạng." >&2; exit 1; }
    sed -i -e 's/^    \[$/    (\&[/' -e "s/^    \\]\\.into_iter()\\.collect()\$/    ] as \&[\&'static str]).iter().copied().collect()/" "$SRC/src/$f"
  done
  echo "$SEA_REV" > "$SRC/.rev"
fi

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
