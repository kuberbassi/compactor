---
name: compactor-rust-core
description: Engineering standards for evolving Compactor's canonical shared Rust processing core (`core/`) and UniFFI bindings (`mobile-ffi/`). Use whenever adding or modifying image, PDF, ZIP, hashing, or streaming file APIs across Web, Desktop, and Android.
---

# Compactor Shared Rust Core

## Ownership Rule
All shared image, PDF, archive, quantization, PNG encoding, and cryptographic hashing algorithms live **only** in `core/` (`compactor-core`). Never duplicate them in TypeScript, Kotlin, or desktop-only Rust commands.

## Feature Gates & Compatibility
- Default / WASM builds must compile cleanly for `wasm32-unknown-unknown`.
- Native-only file-backed streaming helpers belong in `core/src/fs_ops.rs` behind `#[cfg(not(target_arch = "wasm32"))]`.
- Multi-core Rayon pixel/archive parallelism is gated behind `features = ["parallel"]`.
- `zopfli` ultra-compression is gated behind `features = ["zopfli"]`.
- Keep `mobile-ffi/` (`compactor-mobile`) and `core/src/wasm.rs` as thin adapters: type conversion + error mapping only.

## Verification
- `cargo test --manifest-path core/Cargo.toml --features parallel`
- `cargo test --manifest-path mobile-ffi/Cargo.toml`
- `npm.cmd run build:wasm` (when `wasm.rs` or WASM-visible behavior changes)
- `scripts/build-android-rust.ps1` (Windows) or `scripts/build-android-rust.sh` (Linux/macOS) when `mobile-ffi` changes.
