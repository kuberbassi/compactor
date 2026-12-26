---
name: compactor-release-audit
description: Pre-release verification checklist for Compactor Desktop, Android, and Web covering version parity, AGPL-3.0-only license consistency, dependency audits, real output verification, SEO parity, and installer/APK checks.
---

# Compactor Release & Audit Checklist

## Version & License Parity
- Verify `0.2.0` (or target version) matches across: `package.json`, `core/Cargo.toml`, `mobile-ffi/Cargo.toml`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, and `android/app/build.gradle.kts` (`versionName`).
- Verify license declarations match root `LICENSE` (`AGPL-3.0-only`) everywhere, including `src-tauri/tauri.conf.json`.
- Review `THIRD_PARTY_LICENSE_REVIEW.md` before any public binary distribution (especially `rubberband-wasm`, `essentia.js`, `heic-to`, `soundtouchjs`, and any bundled FFmpeg/WASM assets).

## Verification Gates
- Web: `npm.cmd run lint`, `npm.cmd run typecheck`, `npm.cmd run build`, `npm.cmd run check:seo`, `npx.cmd vitest run --maxWorkers=4`, `npm.cmd audit --omit=dev --audit-level=high`.
- Rust: `cargo test --manifest-path core/Cargo.toml --features parallel`, `cargo test --manifest-path mobile-ffi/Cargo.toml`, `cargo test --manifest-path src-tauri/Cargo.toml`.
- WASM: `npm.cmd run build:wasm`.
- Android: `scripts/build-android-rust.ps1` (verify `arm64-v8a`, `armeabi-v7a`, `x86_64` `.so` outputs + UniFFI Kotlin bindings) + Gradle build.
- Never claim physical device testing, clean-VM installer testing, or signing completed unless actually executed.
