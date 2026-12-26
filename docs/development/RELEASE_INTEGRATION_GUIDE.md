# Compactor — Workspace & Release Integration Guide

> **Purpose:** Blueprint to integrate the exact release pipeline, auto-updater, build/RAM optimizations, credits, and repo-hygiene upgrades standardized across `ControlON`, `FeatherRPC`, `Mimora`, `PhaseMiX`, `savewave`, `semester`, and `trackmark` — tailored to `compactor`'s current codebase when you are ready to ship.
>
> **Reference standard:** `../RELEASE_STANDARD.md`

---

## 1. Current State Snapshot (Inspected 2026-12-26)

**Already in place (keep):**
- `src-tauri/tauri.conf.json`: `installMode: "currentUser"`, `compression: "lzma"`, `publisher: "Kuber Bassi"`, `homepage: "https://kuberbassi.com"`, `digestAlgorithm: "sha256"`.
- `core/Cargo.toml`: `opt-level = 3`, `lto = true`, `codegen-units = 1`, `panic = "abort"`, `wasm-opt` flags.
- `.github/workflows/quality.yml`: PR + `main` web quality & Rust core/`mobile-ffi`/WASM checks with `timeout-minutes: 20` and `permissions: contents: read`.
- `.github/workflows/dependency-health.yml`: scheduled weekly `npm audit` + `npm run quality`.
- `LICENSE`, `SECURITY.md`, `.editorconfig`, `.gitattributes`, `.nvmrc`, `.github/dependabot.yml` (npm only).
- **On-demand design:** `src-tauri/src/lib.rs` currently has no autostart or system tray — **keep it that way**.

**Gaps & risks to fix when integrating:**
1. **No automated patch versioning** (`scripts/release/next-version.mjs` and `scripts/release/set-version.mjs` do not exist yet; current version is `0.2.0` across 6+ manifests).
2. **Split/manual release workflows:** `.github/workflows/release-desktop.yml` only fires on `v*` tags via `tauri-action@v0`, and `.github/workflows/android.yml` only builds unsigned `.so` libs/bindings on `main` (no signed APK release, no `checksums-sha256.txt`, no all-or-nothing publish gate).
3. **No Rust caching in `release-desktop.yml` or `android.yml`** (only `quality.yml` caches Cargo).
4. **No in-app silent updater** on desktop or Android (`src-tauri/src/updater.rs` and Android `AppUpdater.kt` not yet present).
5. **CRITICAL Android R8/JNA crash risk:** `android/app/build.gradle.kts` currently has `isMinifyEnabled = true` and `isShrinkResources = true`, while `android/app/proguard-rules.pro` lacks `-keep class * extends com.sun.jna.Structure { *; }`, `getFieldOrder()`, and `-keepattributes`. This is the **exact bug that caused `semester` `v3.2.5` to crash instantly on launch** — fix before your first signed release (see Section 5).
6. **Android ABI bloat:** `android/app/build.gradle.kts` and `scripts/build-android-rust.sh` build 3 ABIs (`arm64-v8a`, `armeabi-v7a`, `x86_64`). Narrowing release builds to `arm64-v8a` cuts APK size sharply.
7. **Missing `[profile.release]` in `src-tauri/Cargo.toml`**, missing `src-tauri/src/webview_opt.rs`, and `.github/dependabot.yml` does not yet cover Cargo crates or `github-actions`.
8. **Missing `docs/RELEASING.md`** and landing page dynamic GitHub Releases download buttons.
9. **Double-build check:** Once `release.yml` runs on `push: [main]`, keep `quality.yml` on `pull_request` / `workflow_dispatch` (or leave it scoped so it doesn't duplicate expensive release builds).

---

## 2. Strict 3-Part SemVer Automation

Create `scripts/release/next-version.mjs` and `scripts/release/set-version.mjs`.

### `scripts/release/next-version.mjs`
- Reads highest existing `vX.Y.Z` tag via `git tag --list 'v*'`.
- If no tags exist yet, starts at `1.0.0` (or change the initial fallback to `0.2.1` / `0.2.0` if you want to continue from `0.2.0`).
- Default bump: `patch` (`0.2.0` → `0.2.1`), with `minor` / `major` via `workflow_dispatch` input.

### `scripts/release/set-version.mjs <X.Y.Z>`
Must stamp **all** Compactor version files atomically:
- `package.json` (`"version"`)
- `package-lock.json` (root `version` and `packages[""].version`)
- `src-tauri/tauri.conf.json` (`"version"`)
- `src-tauri/Cargo.toml` (`[package] version`, crate `app`)
- `core/Cargo.toml` (`[package] version`, crate `compactor-core`)
- `mobile-ffi/Cargo.toml` (`[package] version`, crate `compactor-mobile`)
- Corresponding `Cargo.lock` files (`src-tauri/Cargo.lock`, `core/Cargo.lock`, `mobile-ffi/Cargo.lock`) if present
- `android/app/build.gradle.kts`:
  - Switch hardcoded `versionName = "0.2.0"` and `versionCode = 200` to Gradle properties with defaults:
    ```kotlin
    val appVersionName = providers.gradleProperty("appVersion").orElse("0.2.0").get()
    val appVersionCode = providers.gradleProperty("versionCode").orElse("200000").get().toInt()
    ```
  - Stamp both defaults using monotonic formula:
    ```js
    const versionCode = major * 1_000_000 + minor * 1_000 + patch;
    ```
  - *(Note: `0.2.0` → `2000` is higher than existing `200`, so in-place upgrades work cleanly.)*

> **Bug lesson from `semester`:** If supporting an optional `--root <dir>` flag, always guard `rootFlag < 0 || i !== rootFlag + 1` when finding the positional `<X.Y.Z>` argument. Otherwise `indexOf('--root') === -1` causes `i !== 0` and skips `args[0]`.

---

## 3. Unified Release Pipeline (`.github/workflows/release.yml`)

Replace `release-desktop.yml` and the release role of `android.yml` with one all-or-nothing `.github/workflows/release.yml`:

- **Triggers:**
  - `push` to `main`, `paths-ignore`: `docs/**`, `**/*.md`, `plans/**`, `.github/release-notes/**`
  - `workflow_dispatch` with `bump` choice: `[patch, minor, major]` (default `patch`)
- **Concurrency:**
  ```yaml
  concurrency:
    group: release
    cancel-in-progress: false
  ```
- **Skip guard in `prepare`:** skip when commit message contains `[skip ci]` or `chore(release)`, when `HEAD` already has a `v*` tag, or when all commits since the latest `v*` tag are `chore(release)`.
- **Permissions:**
  - `contents: read` on build jobs
  - `contents: write` on the `release` job (and workflow top-level only if needed)
- **Timeouts:**
  - `prepare`: `timeout-minutes: 5`
  - `build-windows` (and optional `build-linux` / `build-macos`): `timeout-minutes: 30`–`45`
  - `build-android`: `timeout-minutes: 35`
  - `release`: `timeout-minutes: 5`
- **Caching & CI speed:**
  - `actions/setup-node@v4` with `node-version: 24`, `cache: npm`
  - `swatinem/rust-cache@v2` with `workspaces: src-tauri` (and `core`, `mobile-ffi` in Android/WASM jobs)
  - `gradle/actions/setup-gradle@v4` in `build-android`
  - Prefer prebuilt binaries via `taiki-e/install-action@v2` (e.g., `wasm-pack`, `cargo-ndk`) instead of `cargo install`
- **Desktop build (`build-windows`):**
  - Run `node scripts/release/set-version.mjs $env:VERSION`
  - Run `npm ci`
  - Build NSIS only: `npx tauri build --bundles nsis` (drop redundant `.msi` to cut build time and artifact bloat; add `build-macos` / `build-linux` matrix jobs only if actively distributing those installers)
  - Copy installer to `dist-release/Compactor-$env:VERSION-windows-x64-setup.exe`
- **Android build (`build-android`):**
  - Decode keystore from `ANDROID_KEYSTORE_BASE64` into a temp file; **fail loudly** if any of the 4 signing secrets is missing
  - Build `arm64-v8a` native lib + UniFFI Kotlin bindings (pass an env flag like `ABIS="arm64-v8a"` to `scripts/build-android-rust.sh` so release CI skips `armeabi-v7a` and `x86_64`)
  - Build signed APK: `./gradlew assembleRelease -PappVersion="$VERSION" -PversionCode="$VERSION_CODE" -PrequireReleaseSigning=true`
  - Copy APK to `dist-release/Compactor-$VERSION-android-universal.apk`
- **Publish job (`release`):**
  - `needs: [prepare, build-windows, build-android]` (plus any other enabled desktop OS jobs)
  - `if: needs.prepare.outputs.skip != 'true' && needs.build-windows.result == 'success' && needs.build-android.result == 'success'`
  - Generate checksums: `sha256sum Compactor-* > checksums-sha256.txt`
  - Publish with `softprops/action-gh-release@v2` (`generate_release_notes: true`, `fail_on_unmatched_files: true`)
  - Stamp versions and push back to `main` as `github-actions[bot]` with `chore(release): $TAG [skip ci]` and `git pull --rebase origin main` before `git push origin HEAD:main`.

> **Workflow editing rule:** Never push edits to `.github/workflows/release.yml` while another release run is mid-flight on `main`, or GitHub will reject the earlier run's version-commit/tag push with `403` / `workflows` permission error.

---

## 4. Standard Artifact Names

Pattern: `{AppName}-{version}-{platform}-{arch}{-kind}.{ext}`

- Windows NSIS: `Compactor-{version}-windows-x64-setup.exe`
- Android APK: `Compactor-{version}-android-universal.apk` *(arm64-v8a release build, standardized name for updater compatibility)*
- Optional macOS / Linux (if enabled):
  - `Compactor-{version}-macos-arm64.dmg`
  - `Compactor-{version}-linux-x64.AppImage`
- Checksums: `checksums-sha256.txt`

---

## 5. Android Signing, ABI Size & CRITICAL R8/JNA Fix

### Required GitHub Actions Repository Secrets
Add all 4 to `kuberbassi/compactor` (verify via `gh secret list -R kuberbassi/compactor`):
- `ANDROID_KEYSTORE_BASE64`
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_ALIAS`
- `ANDROID_KEY_PASSWORD`

Configure `signingConfigs.release` in `android/app/build.gradle.kts` to read from env vars (or gitignored `android/keystore.properties`) and throw in `gradle.taskGraph.whenReady` if building `Release` without signing credentials. **Never fall back to debug signing for releases.**

### ABI Optimization
- In `android/app/build.gradle.kts`: change `abiFilters` to `listOf("arm64-v8a")` for production releases (this single change cut `semester` APK size ~50% and `savewave` ~74%).
- Make `scripts/build-android-rust.sh` respect an optional `ANDROID_ABIS` env var so release CI only compiles `aarch64-linux-android` while local scripts can still build all 3 if needed.

### CRITICAL: Fix `android/app/proguard-rules.pro` (Prevents Instant Launch Crash)
`compactor` uses UniFFI + JNA (`net.java.dev.jna:jna:5.15.0@aar`), the exact same bridge as `semester`. Its current `proguard-rules.pro` is missing class-level keeps for JNA subclasses and `getFieldOrder()`.

Replace `android/app/proguard-rules.pro` with:
```proguard
# Keep JNA & UniFFI native Rust bridge classes
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod,Exceptions
-keep class com.sun.jna.** { *; }
-keep class * implements com.sun.jna.** { *; }
-keep class * extends com.sun.jna.Structure { *; }
-keep class * extends com.sun.jna.PointerType { *; }
-keep class * extends com.sun.jna.Union { *; }
-keep class * extends com.sun.jna.Callback { *; }
-keepclassmembers class * extends com.sun.jna.Structure {
    public <fields>;
    public java.util.List getFieldOrder();
}
-keep class uniffi.compactor_mobile.** { *; }
-keep class uniffi.** { *; }
-dontwarn java.awt.**
-dontwarn java.lang.ref.Cleaner

# Keep background update workers and receivers
-keep class app.compactor.android.updater.UpdateCheckWorker { *; }
-keep class app.compactor.android.updater.InstallResultReceiver { *; }
-keepclassmembers class * extends androidx.work.ListenableWorker {
    public <init>(android.content.Context, androidx.work.WorkerParameters);
}
-dontwarn org.slf4j.**
```

> **Safe rollout rule:** Until you test a signed release APK on a real Android device (with `adb logcat`), keep `isMinifyEnabled = false` and `isShrinkResources = false` in `android/app/build.gradle.kts` (while keeping `abiFilters += listOf("arm64-v8a")`). Once verified on-device with the rules above, turn both back to `true`.

---

## 6. Silent Instant One-Click Auto-Update (Mimora Model)

Implement on both desktop (`src-tauri/src/updater.rs` + frontend hook/card) and Android (`AppUpdater.kt` + `UpdateCheckWorker` + `InstallResultReceiver`):

- **Endpoint:** `https://api.github.com/repos/kuberbassi/compactor/releases/latest`
- **Schedule:** check 10 seconds after launch and every 6 hours (plus manual Check button in Settings).
- **Mandatory Download URL Allowlist (ALL 3 hosts):**
  - `https://github.com/kuberbassi/compactor/releases/download/`
  - `https://objects.githubusercontent.com/`
  - `https://release-assets.githubusercontent.com/` *(GitHub actively 302-redirects release asset downloads here — omitting this caused `ControlON v2.0.5` to fail with "redirected to an untrusted host"!)*
- **Integrity:** verify downloaded file `SHA-256` against GitHub release asset `digest` (`sha256:...`), falling back to `checksums-sha256.txt`.
- **Desktop silent install:**
  - Rely on `bundle.windows.nsis.installMode: "currentUser"` (already set in `src-tauri/tauri.conf.json` — no UAC prompt).
  - Run downloaded installer with `/S /UPDATE /R`, exit app so NSIS replaces & relaunches silently.
  - Delete downloaded temp installer on next app startup.
- **Android silent install:**
  - Use `PackageInstaller` with `USER_ACTION_NOT_REQUIRED` on Android 12+ (only unattended after installed from the same release keystore; older Android falls back to the system prompt).
  - Clean up `cacheDir/updates` after install / on launch.
  - In update popup, provide a fallback button opening `releaseUrl` (`html_url`) on GitHub Releases.
- **Button-spam / duplicate-dialog protection (all platforms):**
  - Synchronous in-flight lock (`useRef` in React, `AtomicBool` in Rust, `@Volatile` in Kotlin)
  - 2.5-second manual cooldown (`SystemClock.elapsedRealtime()` / `Date.now()`)
  - Disable update button while checking/downloading/installing
  - Single-dialog guard so repeated clicks never stack modals/alerts

---

## 7. Idle RAM/CPU Optimization & Cargo Release Profile

Because Compactor is an **on-demand workbench** (like `savewave` and `semester`):
- **NO autostart-at-login** and **NO system tray icon** — closing the window exits cleanly.
- **Add `src-tauri/src/webview_opt.rs`** (copy pattern from `../semester/src-tauri/src/webview_opt.rs`):
  - On Windows: sets `ICoreWebView2_19::SetMemoryUsageTargetLevel(COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW)` when unfocused/minimized (`NORMAL` when active).
  - Walks the process tree via `CreateToolhelp32Snapshot` and calls `SetProcessWorkingSetSize(handle, usize::MAX, usize::MAX)` on the Tauri process + WebView2 Browser/GPU/Renderer children on startup settle and idle.
- **Frontend idle pausing:**
  - Pause any polling, `requestAnimationFrame` loops, and Three.js/R3F canvas rendering when `document.hidden` is true.
- **Add `[profile.release]` to `src-tauri/Cargo.toml`:**
  ```toml
  [profile.release]
  lto = "thin"
  codegen-units = 1
  strip = true
  panic = "abort"
  ```
  *(Note: `core/Cargo.toml` already has `lto = true`, `codegen-units = 1`, `panic = "abort"`. Switch to `lto = "thin"` + `strip = true` if CI build times get slow.)*

---

## 8. Landing Page Dynamic Download Buttons

In the web app (`src/` download/landing section), avoid hardcoding version numbers or installer URLs:
- Fetch `https://api.github.com/repos/kuberbassi/compactor/releases/latest` at runtime.
- **Windows button:** select asset ending in `-windows-x64-setup.exe` and link directly to `browser_download_url`.
- **Android button:** link to the release page (`json.html_url`, fallback `https://github.com/kuberbassi/compactor/releases/latest`) — **do NOT direct-link the `.apk`** from mobile browsers, because mobile browsers can stall at 100% on GitHub's CDN redirect.
- Display the resolved tag version (e.g., `v1.0.0`) with graceful fallback to `/releases/latest` if GitHub API rate-limits.

---

## 9. Developer Credits & External Links

Add a clean, consistent credits footer in desktop Settings/About and Android Settings/About:
- Text: `© Kuber Bassi` linking to `https://kuberbassi.com`
- Rounded icon buttons using **Phosphor Icons** (or matching VectorDrawables on Android):
  - **GitHub** (`aria-label="Compactor GitHub repository"`) → `https://github.com/kuberbassi/compactor`
  - **Mail** (`aria-label="Email Kuber Bassi"`) → `mailto:me@kuberbassi.com`
- In Tauri (`src-tauri`), implement a safe `open_external_url` command that only allows `https://` and `mailto:` schemes (no arbitrary shell/file URLs).

---

## 10. Repository Hygiene Upgrades

1. **Upgrade `.github/dependabot.yml`** (currently only tracks `npm` at `/`) to match all other release repos:
   - Keep `npm` (`/`, weekly Monday 09:00 `Asia/Kolkata`, grouped minor/patch, `open-pull-requests-limit: 3`)
   - Add `cargo` for `/src-tauri`, `/core`, and `/mobile-ffi` (weekly, grouped minor/patch, `open-pull-requests-limit: 3`)
   - Add `github-actions` (`/`, monthly, grouped `["*"]`, `open-pull-requests-limit: 3`)
2. **Add `docs/RELEASING.md`** summarizing the SemVer flow, required secrets, manual `workflow_dispatch` bump options, and rollback procedure.
3. **Confirm `SECURITY.md`** lists private vulnerability reporting via `me@kuberbassi.com` / `kuberbassi.com`.
4. **Optional:** add `timeout-minutes` audit & SHA-pinning later only if desired; keep workflows simple and readable.

---

## 11. Integration Checklist (Run When Finishing Compactor)

- [ ] Add `scripts/release/next-version.mjs` and `scripts/release/set-version.mjs` covering all 6 manifests + lockfiles + Gradle properties.
- [ ] Add the 4 Android signing secrets to `kuberbassi/compactor` and confirm with `gh secret list -R kuberbassi/compactor`.
- [ ] Update `android/app/build.gradle.kts` (`appVersion`/`versionCode` properties, `signingConfigs.release` fail-loud check, `abiFilters = arm64-v8a`, `isMinifyEnabled = false` until device-tested).
- [ ] Update `android/app/proguard-rules.pro` with the full JNA/UniFFI `extends Structure` + `getFieldOrder()` rules above.
- [ ] Update `scripts/build-android-rust.sh` to support single-ABI `arm64-v8a` release builds.
- [ ] Add `.github/workflows/release.yml` (unified prepare → desktop + signed Android → `checksums-sha256.txt` → GH Release → version bump commit) and retire `release-desktop.yml`.
- [ ] Add `src-tauri/src/updater.rs` + Android `AppUpdater.kt` with all 3 GitHub URL prefixes (including `release-assets.githubusercontent.com`), SHA-256 verification, silent install, and button-spam guards.
- [ ] Add `src-tauri/src/webview_opt.rs`, `[profile.release]` (`lto = "thin"`, `strip = true`), and verify idle `document.hidden` pausing.
- [ ] Add dynamic latest-release buttons on the web landing page (Android → `html_url`, Windows → direct `.exe`).
- [ ] Add `© Kuber Bassi` + Phosphor GitHub & Mail credits bar and safe `open_external_url` handler (`https://`, `mailto:`).
- [ ] Upgrade `.github/dependabot.yml` (npm + cargo dirs + github-actions) and add `docs/RELEASING.md`.
- [ ] **Verify end-to-end before announcing:**
  - Trigger first release CI run and confirm all artifacts + `checksums-sha256.txt` publish cleanly.
  - Clean install + upgrade test on Windows NSIS (`currentUser`, no UAC, temp installer deleted on relaunch).
  - Real-device Android cold launch (no instant crash), download/compression check, and in-app update test (including redirect check).
  - Confirm spam-clicking "Check for updates" opens at most one dialog and respects the 2.5s cooldown.
  - Once Android R8 is verified on-device with `adb logcat`, re-enable `isMinifyEnabled = true` and `isShrinkResources = true`.
