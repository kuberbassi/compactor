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

## Post-Implementation Verification Matrix (Commit `ea8b7b4` + Local Security Pass)

| Area | Check | Status | Observed Evidence |
|---|---|---|---|
| Dependabot Audit | 6 open alerts inventoried via `gh api` | 5/6 FIXED LOCALLY | Fixed `#38`/`#41` (`lopdf 0.35.0 -> 0.42.0`, HIGH), `#42` (`cookie 0.18.2 -> 0.18.3`, MEDIUM), `#30`/`#27` (`@vitest/mocker 4.1.11 -> 4.1.12`, MEDIUM); remaining `#45` (`fabric@7.4.0 -> jsdom@26.1.0 -> parse5@7.3.0`, HIGH Node SSR dep) has **0** occurrences in `dist/assets/*.js` |
| Shared Rust Core | Unit tests (`lopdf 0.42.0`) + file-backed PDF + ZIP-slip/ADS | VERIFIED | `cargo test --manifest-path core/Cargo.toml --features parallel` -> **23 passed, 0 failed** |
| Shared Rust Core | WASM release rebuild (`lopdf` `wasm_js`) | VERIFIED | `npm.cmd run build:wasm` -> exit `0` (`compactor_core_bg.wasm`: `1,592,037` B) |
| UniFFI Bridge | Rust tests + 3-ABI `.so` + Kotlin bindings | VERIFIED | `mobile-ffi` **2 passed, 0 failed**; `arm64-v8a`, `armeabi-v7a`, `x86_64` built & packaged |
| Android P0 | JVM unit tests, Debug APK & unsigned Release R8 APK | VERIFIED (local + CI) | `BatchQueueAndParsingTest` **5 passed, 0 failed**; `app-debug.apk` (`29,527,812` B, `6d3e7fc1...c153b`), `app-release-unsigned.apk` (`13,461,809` B, `361692dd...fa864`); GitHub Actions `Android Build` (`51932376590`) **success** on `ea8b7b4` |
| Android P0 | Emulator runtime QA (R8 APK, `Medium_Phone_API_37.0`, `x86_64`) | VERIFIED (emulator) | Scratch debug-signed R8 APK launched cleanly (`compactor-core v0.2.0` live via UniFFI/JNA, **0 crashes**); fixed `file://` Share Intent MIME routing (`tiny.png` verified opening in **Images**); minor note: `file://` size display shows `0 B` |
| Android P0 | Physical phone QA (ARM devices, API 26–28 SAF, WorkManager BG) & Play keystore signing | PENDING | No physical device connected; external release keystore not configured |
| Desktop Backend | Modular security/collision tests (`lopdf 0.42.0`, `cookie 0.18.3`) | VERIFIED | `cargo test --manifest-path src-tauri/Cargo.toml` -> **7 passed, 0 failed** |
| Desktop RC | Windows x64 NSIS & WiX installers (`npm.cmd run tauri:build`) | VERIFIED (unsigned) | `app.exe` (`37,394,944` B, `4f98bda5...f0d0`), MSI (`28,286,976` B, `3a287110...a7c1`), NSIS (`26,918,451` B, `9a0df234...9d68`), all `NotSigned` |
| Desktop RC | Clean-VM install/launch/uninstall, signing, FFmpeg/LO host QA, macOS/Linux CI runs | PENDING | `ffmpeg`/`ffprobe`/`soffice` not on `PATH` here; `release-desktop.yml` (tag/dispatch only) has not executed yet (confirm Linux `webkit2gtk v3.1.0` build in CI) |
| Web Frontend | `lint`, `typecheck`, `build`, `check:seo`, `vitest 4.1.12` | VERIFIED (local + CI) | `lint` 0 errors, `typecheck` PASS, `build` PASS, `check:seo` 44/44 routes, Vitest **69/69 files (292/292 tests)**; GitHub Actions `Quality` (`51932376540`) **success** on `ea8b7b4` |

## Dependency Vulnerability Report (Refreshed via `gh api` + `npm audit`)
- **Initial baseline (`b45e0e5` / `751a214`)**: GitHub Dependabot reported up to 20 alerts (`1 critical, 10 high, 8 moderate, 1 low`).
- **After `ea8b7b4` (Tauri `2.13.1` alignment)**: Dropped to **6 open alerts** (`3 high, 3 moderate`, `0 critical`).
- **Fixed in current working tree (uncommitted, 5 of 6 resolved locally)**:
  - `#38` (`core/Cargo.lock`) & `#41` (`src-tauri/Cargo.lock`) — **HIGH** `lopdf 0.35.0` (`GHSA-6fj4-rcr3-r7rr`, stack overflow on deeply nested PDFs; **reachable** in Web WASM, Desktop, and Android): bumped `core/Cargo.toml` to `lopdf = "0.42"` (with `wasm_js` under `cfg(target_arch = "wasm32")`).
  - `#42` (`src-tauri/Cargo.lock`) — **MEDIUM** `cookie 0.18.2` (`GHSA-8wcq-xq25-7fhm` / `CVE-2026-140014`, private cookie nonce reuse after `fork()`; **not reachable** since Tauri desktop does not fork/use private cookies): bumped to `cookie 0.18.3`.
  - `#30` & `#27` (`package-lock.json`) — **MEDIUM** `@vitest/mocker 4.1.11` (`GHSA-qxg6-89mg-rqv8`, `GHSA-xp26-3454-mjgp`; **dev-only**): bumped `vitest` to `^4.1.12`.
- **Remaining open alert (1 of 6 — unbundled transitive SSR dep)**:
  - `#45` (`package-lock.json`) — **HIGH** `parse5 7.3.0` (`GHSA-wp8c-jm64-5g84` / `CVE-2026-133245`) pulled via `fabric@7.4.0` (latest) -> `jsdom@26.1.0` -> `parse5@7.3.0`. Verified **0** occurrences of `parse5` / `_processSurrogate` in `dist/assets/*.js`; forcing `npm audit fix --force` would downgrade `fabric` to breaking `5.5.2`. Monitor upstream `fabric` for a fix.

## Repository Organization Summary
- Removed unreferenced 32.4 MB `refero.design 51addc55-c519-47b1-a4c9-2b90f93b2670.jpg` from working tree (recoverable from git history `30e1b1d`; no history rewrite performed).
- Aligned versions to `0.2.0` across `package.json`, `core/Cargo.toml`, `mobile-ffi/Cargo.toml`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, and `android/app/build.gradle.kts`.
- Deferred full `apps/`/`crates/`/`packages/` directory migration because keeping root layout preserves all Vite, Vercel, Tauri, WASM, and test paths cleanly.
