# Compactor Android (`android/`)

Compactor Android (`v0.2.0`) is a native Kotlin + Jetpack Compose + Material 3 utility application powered by the shared `compactor-core` Rust engine via `compactor-mobile` (UniFFI `v0.28`).

## Architecture

```text
Jetpack Compose UI (Material 3, dark Compactor theme)
        ↓
Screen state & coroutines (Dispatchers.IO)
        ↓
NativeCoreAdapter (thin Kotlin adapter)
        ↓
Generated UniFFI bindings (java/uniffi/compactor_mobile/)
        ↓
libcompactor_mobile.so (arm64-v8a · armeabi-v7a · x86_64)
        ↓
compactor-core (shared pure-Rust engine)
```

## Implemented vs Planned Scope

### P0 Foundation & Core Tools
- **Images**: Multi-file Photo Picker / SAF selection, quality slider, resize (`maxWidth`), rotate, grayscale, document scan filters (`original`, `smart-scan`, `whiteboard`, `bw`, `vibrant`), format output (`preserve`, JPEG, PNG, WebP), bounded sequential batch queue with progress/cancellation/partial-success, MediaStore Downloads save, and `FileProvider` Share Sheet.
- **PDF Tools**: Compress (+ metadata strip), Merge (ordered), Split/Extract page indices, Rotate All, Crop Margins, Page Count, and Images to PDF (`fit`, `a4`, `letter`) — all calling file-backed `compactor-core` APIs (`pdfPageCountFile`, `extractPdfPagesFile`, `rotateAllPdfPagesFile`, `cropPdfMarginsFile`, `reorganizePdfFile`, `compressPdfFile`, `mergePdfPaths`, `imagesToPdfPaths`).
- **Archive & Checksum**: Create ZIP (multi-file streaming via `createZipFromFiles`), Extract ZIP safely into app cache (`extractZipToDir`) with ZIP-slip rejection, and SHA-256 / SHA-1 / SHA-512 file verification (`hashFile`).
- **Mobile-Native Integrations**:
  - `ACTION_SEND` / `ACTION_SEND_MULTIPLE` share-to-Compactor intent filters with `clipData` URI fallback and defensive `contentResolver.query` + MIME extension inference.
  - Android 10+ `MediaStore.Downloads` export off the main thread (`Dispatchers.IO`) + automatic Android 8–9 (API 26–28) / fallback SAF **Save As** (`ACTION_CREATE_DOCUMENT`) picker and explicit `Save As` + `Share` buttons.
  - Persistent local JSON history (`HistoryStore` backed by `AtomicFile`).
  - `WorkManager` background image queue (`CompactorImageWorker` with `dataSync` foreground service type) and 24-hour stale cache cleanup on startup.
  - Adaptive vector launcher icons (`ic_launcher_background.xml`, `ic_launcher_foreground.xml`, `mipmap-anydpi-v26/`) matching `public/logo.svg`.
  - Notification channel (`compactor_jobs`) for processing status.
  - Offline-first execution with zero internet permission required in `AndroidManifest.xml`.

### P1 Roadmap (Separate from P0 Release Scope)
- Audio conversion/compression & video processing (requires evaluating Android `MediaCodec`/`Media3` licensing, codec support, and binary size; desktop FFmpeg/LibreOffice are **not** bundled).
- Metadata editor.
- Physical-device matrix validation (including unusual content providers and Android 8–9 SAF flow) and signed Release APK/AAB.

## Build Prerequisites & Commands
- **Required**: JDK 21, Android SDK (`platforms;android-36`, `build-tools;36.0.0`, `ndk;27.2.12479018`), Rust targets `aarch64-linux-android`, `armv7-linux-androideabi`, `x86_64-linux-android`.
- **Build `.so` libs + UniFFI Kotlin bindings** (must run `uniffi-bindgen` with cwd `mobile-ffi/`, handled by the scripts):
  - Windows PowerShell: `powershell -ExecutionPolicy Bypass -File scripts/build-android-rust.ps1 -Profile release`
  - Linux/macOS: `bash scripts/build-android-rust.sh`
- **Build & Test APKs**: Open `android/` in Android Studio or run Gradle 8.14.3 with JDK 21 and `ANDROID_HOME` set (`:app:testDebugUnitTest :app:assembleDebug :app:assembleRelease`).
- **Verified Outputs**:
  - JUnit (`BatchQueueAndParsingTest`): **5 passed, 0 failed**.
  - `app-debug.apk`: `28,577,540` bytes (`SHA256: 3203cf0f354d49d8d494c7f2ee26f1514284f1525ce0ccc78588a5f2e7b596f1`).
  - `app-release-unsigned.apk`: `12,511,537` bytes (`SHA256: 1473d597a3c0410856aca424811c34c8e90fbeec9ec3f46fb6ad296cf7d8d008`, R8 minified & resource shrunk, all 3 ABIs packaged: `arm64-v8a` 4.00 MB, `armeabi-v7a` 2.70 MB, `x86_64` 4.02 MB).
- **API 26–28 note**: `MediaStore.Downloads` export requires Android 10 (API 29+); on API 26–28 `Save` seamlessly falls back to the SAF `CreateDocument` ("Save As") picker, and both **Save As** and **Share** remain explicitly available on every output.

## Important Honesty Note
- Cross-compilation, UniFFI binding generation, JVM unit tests, `:app:assembleDebug`, and unsigned R8 `:app:assembleRelease` packaging were executed and verified, **not** runtime execution on a physical Android phone or emulator (`adb devices` returned empty).
- Release APK/AAB signing and Play Store readiness remain pending.
