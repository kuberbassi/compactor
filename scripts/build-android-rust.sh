#!/usr/bin/env bash
set -euo pipefail

NDK_VERSION="${NDK_VERSION:-27.2.12479018}"
API_LEVEL="${API_LEVEL:-26}"
PROFILE="${PROFILE:-release}"
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MANIFEST="${REPO_ROOT}/mobile-ffi/Cargo.toml"
JNILIBS_ROOT="${REPO_ROOT}/android/app/src/main/jniLibs"
KOTLIN_OUT="${REPO_ROOT}/android/app/src/main/java"

SDK_ROOT="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-$HOME/Android/Sdk}}"
NDK_ROOT="${ANDROID_NDK_HOME:-${SDK_ROOT}/ndk/${NDK_VERSION}}"

HOST_TAG="linux-x86_64"
if [[ "$(uname -s)" == "Darwin" ]]; then
  HOST_TAG="darwin-x86_64"
fi
BIN="${NDK_ROOT}/toolchains/llvm/prebuilt/${HOST_TAG}/bin"

if [[ ! -d "$BIN" ]]; then
  echo "ERROR: Android NDK toolchain not found at $BIN" >&2
  exit 1
fi

export CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER="${BIN}/aarch64-linux-android${API_LEVEL}-clang"
export CARGO_TARGET_ARMV7_LINUX_ANDROIDEABI_LINKER="${BIN}/armv7a-linux-androideabi${API_LEVEL}-clang"
export CARGO_TARGET_X86_64_LINUX_ANDROID_LINKER="${BIN}/x86_64-linux-android${API_LEVEL}-clang"
export CC_aarch64_linux_android="${CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER}"
export CC_armv7_linux_androideabi="${CARGO_TARGET_ARMV7_LINUX_ANDROIDEABI_LINKER}"
export CC_x86_64_linux_android="${CARGO_TARGET_X86_64_LINUX_ANDROID_LINKER}"
export AR_aarch64_linux_android="${BIN}/llvm-ar"
export AR_armv7_linux_androideabi="${BIN}/llvm-ar"
export AR_x86_64_linux_android="${BIN}/llvm-ar"

CARGO_FLAGS=()
if [[ "$PROFILE" == "release" ]]; then
  CARGO_FLAGS+=(--release)
fi

for pair in "aarch64-linux-android:arm64-v8a" "armv7-linux-androideabi:armeabi-v7a" "x86_64-linux-android:x86_64"; do
  TARGET="${pair%%:*}"
  ABI="${pair##*:}"
  if [[ -n "${ANDROID_ABIS:-}" && " ${ANDROID_ABIS} " != *" ${ABI} "* ]]; then
    echo "Skipping ${ABI} (ANDROID_ABIS=${ANDROID_ABIS})"
    continue
  fi
  echo "Building compactor-mobile (${PROFILE}) for ${TARGET} -> ${ABI}..."
  cargo build --manifest-path "$MANIFEST" --target "$TARGET" --lib "${CARGO_FLAGS[@]}"
  mkdir -p "${JNILIBS_ROOT}/${ABI}"
  cp "${REPO_ROOT}/mobile-ffi/target/${TARGET}/${PROFILE}/libcompactor_mobile.so" "${JNILIBS_ROOT}/${ABI}/libcompactor_mobile.so"
done

echo "Generating UniFFI Kotlin bindings..."
mkdir -p "$KOTLIN_OUT"
(
  cd "${REPO_ROOT}/mobile-ffi"
  cargo run --bin uniffi-bindgen -- generate \
    --library "${JNILIBS_ROOT}/arm64-v8a/libcompactor_mobile.so" \
    --language kotlin \
    --out-dir "$KOTLIN_OUT"
)

ls -lh "${JNILIBS_ROOT}"/*/libcompactor_mobile.so
