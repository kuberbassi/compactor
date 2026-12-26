# Compactor Implementation Plans & Roadmap

## Multi-Platform Status (v0.2.0 — Baseline `b45e0e5`)

| Phase / Plan | Title | Status | Notes |
|---|---|---|---|
| 001 | Fix object-URL ownership and failure cleanup | DONE | Merged (`86b77d0`, `e9b6bdb`) |
| 002 | Enforce one strict quality gate | DONE | Merged (`2b41441`) |
| 003 | Characterize critical editor workflows | DONE | Merged (`d5e5f37`) |
| 004 | Centralize the simple PDF result lifecycle | DONE | Merged (`c5cb365`, `f644e7d`) |
| 005 | Make the processed-file metric honest | DONE | Merged (`eee3c38`) |
| 006 | Upgrade metadata editor identifiers and format support | DONE | Completed |
| Mobile Web | Responsive tablets & Compact Compactor (`<768px`) | DONE | Desktop-browser acceptance passed; physical phone checks separate |
| MP-1 | Repository recon & architecture map | DONE | `docs/architecture/OVERVIEW.md`, `docs/architecture/SHARED_RUST_CORE.md` |
| MP-2 | Security, license & dependency remediation | DONE | Fixed `vite` CRITICAL, `mammoth`/`undici`/`source-map-js` HIGH, Tauri `MIT` -> `AGPL-3.0-only`; documented upstream `fabric` -> `jsdom` -> `parse5` & `vitest` 4.x |
| MP-3 | Desktop stabilization & modular decomposition | DONE | Split `src-tauri/src/lib.rs` (2,467 lines) into `session`, `binaries`, `office`, `ffmpeg`, `core_commands`, `lib`; fixed multi-cut cancel race & LibreOffice semaphore/timeout |
| MP-4 | Shared Rust core & UniFFI parity | DONE | Added `images_to_pdf`, native `fs_ops.rs`, `imagesToPdfBytes` WASM, expanded `mobile-ffi` v0.2.0 |
| MP-5 | Android native foundation & P0 app | DONE (build + JVM tests) | File-backed PDF/Image/ZIP/Hash, API 26–28 SAF Save As fallback, WorkManager BG worker, adaptive icons, `BatchQueueAndParsingTest` (5/5), `app-debug.apk` (`28.58 MB`), unsigned R8 `app-release-unsigned.apk` (`12.51 MB`, 3 ABIs); physical-device QA & signing remain TODO |
| MP-6 | Web runtime adapter & documentation | DONE | Canonical `src/platform/runtime.ts` adapter adopted across UI shell & `ffmpeg/core.ts`, root `AGENTS.md`, specialist skills, CI/release workflows |
| MP-7 | Android P1 (Media/Audio/Metadata) | TODO (separate from P0) | Requires Android `MediaCodec`/`Media3` codec/licensing evaluation |
| MP-8 | Desktop RC installers & clean-VM QA | IN PROGRESS | Tauri `2.13.1` / `dialog 2.9.0` aligned; Windows x64 NSIS (`26.73 MB`) & WiX MSI (`28.05 MB`) built unsigned with SHA-256 checksums; clean-VM install/launch/uninstall, host FFmpeg/LibreOffice runtime checks, & Authenticode signing remain TODO |

## Post-Implementation Verification Matrix (Commit `751a214` + Working Tree)

| Area | Check | Status | Observed Evidence |
|---|---|---|---|
| Shared Rust Core | Unit tests + file-backed PDF + ZIP-slip/ADS | VERIFIED | `cargo test --manifest-path core/Cargo.toml --features parallel` -> **23 passed, 0 failed** |
| Shared Rust Core | WASM release rebuild | VERIFIED | `npm.cmd run build:wasm` -> exit `0` |
| UniFFI Bridge | Rust tests + 3-ABI `.so` + Kotlin bindings | VERIFIED | `mobile-ffi` **2 passed, 0 failed**; `arm64-v8a`, `armeabi-v7a`, `x86_64` built & packaged |
| Android P0 | JVM unit tests, Debug APK & unsigned Release R8 APK | VERIFIED | `BatchQueueAndParsingTest` **5 passed, 0 failed**; `app-debug.apk` (`28,577,540` B), `app-release-unsigned.apk` (`12,511,537` B) |
| Android P0 | Physical device / emulator runtime QA & Play signing | PENDING | `adb devices` returned empty; external release keystore not configured |
| Desktop Backend | Modular security/collision tests (`session`, `ffmpeg_security`) | VERIFIED | `cargo test --manifest-path src-tauri/Cargo.toml` -> **7 passed, 0 failed** |
| Desktop RC | Windows x64 NSIS & WiX installers (`npm.cmd run tauri:build`) | VERIFIED (unsigned) | MSI `28,053,504` B (`40480f4f...d152`), NSIS `26,727,582` B (`4a4791ad...25eb`), both `NotSigned` |
| Desktop RC | Clean-VM install/launch/uninstall, signing, FFmpeg/LO host QA | PENDING | `ffmpeg`/`ffprobe`/`soffice` not on `PATH` here; no VM or signing cert |
| Web Frontend | `lint`, `typecheck`, `build`, `check:seo`, `vitest` | VERIFIED | `lint` 0 errors, `typecheck` PASS, `build` PASS, `check:seo` 44/44 routes, Vitest **69/69 files (292/292 tests)** |

## Dependency Vulnerability Report (Refreshed)
- **Before**: 9 vulnerabilities reported by `npm audit` (1 critical `vite`, 6 high, 2 moderate); 4 high in `--omit=dev`.
- **After upgrading `mammoth@^1.13.1`, `vite@^8.3.5`, and npm overrides (`source-map-js@^1.2.2`, `undici@^7.30.1`)**:
  - **0 critical**, `mammoth` ReDoS fixed, `undici` fixed, `source-map-js` fixed.
  - **Remaining production report (3 high, single transitive chain)**: `fabric@7.4.0` -> `jsdom@26.1.0` -> `parse5@7.x` (Node SSR dependency not bundled into browser build; forcing `npm audit fix --force` would downgrade `fabric` to breaking `5.5.2`). Monitor upstream `fabric` for a fix.
  - **Remaining dev report (2 moderate)**: `vitest@4.1.11` / `@vitest/mocker` (test-only; `vitest@5` is a major upgrade deferred to a dedicated PR).

## Repository Organization Summary
- Removed unreferenced 32.4 MB `refero.design 51addc55-c519-47b1-a4c9-2b90f93b2670.jpg` from working tree (recoverable from git history `30e1b1d`; no history rewrite performed).
- Aligned versions to `0.2.0` across `package.json`, `core/Cargo.toml`, `mobile-ffi/Cargo.toml`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, and `android/app/build.gradle.kts`.
- Deferred full `apps/`/`crates/`/`packages/` directory migration because keeping root layout preserves all Vite, Vercel, Tauri, WASM, and test paths cleanly.
