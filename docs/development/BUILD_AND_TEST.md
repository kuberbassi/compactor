# Build and Test Guide

Always use `npm.cmd` and `npx.cmd` on Windows PowerShell (PowerShell execution policies may block `npm.ps1`).

## 1. Web Application (`src/`)
```powershell
npm.cmd ci
npm.cmd run dev          # Local dev server with COOP/COEP headers for @ffmpeg/core-mt
npm.cmd run lint         # oxlint
npm.cmd run typecheck    # tsc -b
npm.cmd run build        # tsc -b && vite build (also emits prerendered SEO HTML & sitemap.xml)
npm.cmd run check:seo    # Verify 44 prerendered routes and sitemap sync
npx.cmd vitest run --maxWorkers=4
```

### Browser Acceptance Scripts
```powershell
npm.cmd run test:browser:smoke
npm.cmd run test:browser:responsive
npm.cmd run check:compressors
```

## 2. Shared Rust Core (`core/`)
```powershell
cargo test --manifest-path core/Cargo.toml --features parallel
npm.cmd run build:wasm   # Runs wasm-pack release build + wasm-opt (--enable-simd) -> src/wasm/compactor_core/
```

## 3. Desktop Application (`src-tauri/`)
```powershell
cargo test --manifest-path src-tauri/Cargo.toml
npm.cmd run tauri:dev
npm.cmd run tauri:build  # Builds Windows installers (NSIS / WiX) under src-tauri/target/release/bundle/
```
Optional host tools detected automatically at runtime:
- `ffmpeg` / `ffprobe` (enables native GPU/CPU media processing & direct-to-disk zero-RAM save)
- `soffice` / `libreoffice` (enables native headless DOCX/PPTX/XLSX ↔ PDF conversion)

## 4. Android Native Rust Core & App (`mobile-ffi/` + `android/`)
Prerequisites: JDK 21, Android SDK (`platforms;android-36`, `build-tools;36.0.0`, `ndk;27.2.12479018`), Rust targets `aarch64-linux-android`, `armv7-linux-androideabi`, `x86_64-linux-android`.

```powershell
# Rust unit tests for UniFFI wrapper
cargo test --manifest-path mobile-ffi/Cargo.toml

# Cross-compile .so libraries for arm64-v8a, armeabi-v7a, x86_64 & generate Kotlin bindings
powershell -ExecutionPolicy Bypass -File scripts/build-android-rust.ps1 -Profile release
```
Linux / macOS equivalent:
```bash
bash scripts/build-android-rust.sh
```
After native `.so` libraries and Kotlin bindings are generated under `android/app/src/main/jniLibs/` and `android/app/src/main/java/uniffi/`, open `android/` in Android Studio (or run Gradle with JDK 21) to build `assembleDebug` / `assembleRelease`.

## 5. Security & Dependency Audit
```powershell
npm.cmd audit --omit=dev --audit-level=high
npm.cmd audit
```
