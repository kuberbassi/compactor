# Release Process

## Version Parity Checklist (Current: `0.2.0`)
Before cutting any release tag (`vX.Y.Z`), ensure the version matches across:
- `package.json` (`version`)
- `core/Cargo.toml` (`version`)
- `mobile-ffi/Cargo.toml` (`version`)
- `src-tauri/Cargo.toml` (`version`)
- `src-tauri/tauri.conf.json` (`version`)
- `android/app/build.gradle.kts` (`versionName` & monotonic `versionCode`)

## License & Compliance Gate
- Confirm root `LICENSE` is `AGPL-3.0-only` and matches `core/Cargo.toml`, `mobile-ffi/Cargo.toml`, `src-tauri/tauri.conf.json`, and `README.md`.
- Review `THIRD_PARTY_LICENSE_REVIEW.md` for every redistributed binary/artifact (`rubberband-wasm`, `essentia.js`, `heic-to`, `soundtouchjs`, bundled fonts, WASM binaries, and any external FFmpeg distribution).

## Platform Release Steps

### Website
1. Run `.github/workflows/quality.yml` checks (`npm.cmd run lint`, `typecheck`, `build`, `check:seo`, `vitest`).
2. Confirm `dist/` contains prerendered route HTML and `sitemap.xml`.
3. Verify live deployment headers and dynamic chunk loading (FFmpeg/PDF/OCR).

### Desktop (`.github/workflows/release-desktop.yml`)
1. Run `cargo test --manifest-path core/Cargo.toml --features parallel` and `cargo test --manifest-path src-tauri/Cargo.toml`.
2. Build via `npm.cmd run tauri:build` (or tag `v*` to trigger the matrix workflow on Windows, Linux, and macOS).
3. Generate SHA-256 checksums for every installer bundle (NSIS `.exe`, WiX `.msi`, macOS `.dmg`, Linux `.AppImage`/`.deb`).
4. Sign installers with platform certificates when configured (Windows Authenticode / Apple Developer ID + notarization).
5. Install, launch, smoke-test core workflows, and uninstall on a clean machine before publishing release notes.

### Android (`.github/workflows/android.yml`)
1. Run `scripts/build-android-rust.ps1 -Profile release` (or `.sh`) and verify all 3 ABIs exist: `arm64-v8a`, `armeabi-v7a`, `x86_64`.
2. Verify R8/ProGuard rules keep `com.sun.jna.**` and `uniffi.compactor_mobile.**`.
3. Build signed Release APK/AAB using an external keystore (never commit keystores or passwords).
4. Record SHA-256 checksums and test on physical Android devices (install, Share-to-Compactor, offline processing, Downloads export, Share Sheet).

## CI Separation
- Fast PR gate: `.github/workflows/quality.yml` (Web quality + Rust core/FFI tests + `wasm32` compile check).
- Android native build: `.github/workflows/android.yml` (path-scoped on `core/`, `mobile-ffi/`, `android/`).
- Heavy desktop installers: `.github/workflows/release-desktop.yml` (manual dispatch or `v*` tags).
- Scheduled audit: `.github/workflows/dependency-health.yml`.
