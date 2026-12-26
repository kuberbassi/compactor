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
- **PDF Tools**: Compress (+ metadata strip), Merge (ordered), Split/Extract page indices, Rotate All, Crop Margins, Page Count, and Images to PDF (`fit`, `a4`, `letter`).
- **Archive & Checksum**: Create ZIP (multi-file streaming via `createZipFromFiles`), Extract ZIP safely into app cache (`extractZipToDir`) with ZIP-slip rejection, and SHA-256 / SHA-1 / SHA-512 file verification (`hashFile`).
- **Mobile-Native Integrations**:
  - `ACTION_SEND` / `ACTION_SEND_MULTIPLE` share-to-Compactor intent filters.
  - Persistent local JSON history (`HistoryStore` backed by `AtomicFile`).
  - Notification channel (`compactor_jobs`) for processing status.
  - Offline-first execution with zero internet permission required in `AndroidManifest.xml`.

### P1 Roadmap (Not Yet Implemented)
- Audio conversion/compression & video processing (requires evaluating Android `MediaCodec`/`Media3` licensing, codec support, and binary size; desktop FFmpeg/LibreOffice are **not** bundled).
- Metadata editor.
- Foreground service + `WorkManager` persistence for multi-minute background queues.
- App icon vector/adaptive launcher mipmaps replacing the placeholder system icon.
- Physical-device matrix validation and signed Release APK/AAB.

## Build Prerequisites & Commands
- **Required**: JDK 21, Android SDK (`platforms;android-36`, `build-tools;36.0.0`, `ndk;27.2.12479018`), Rust targets `aarch64-linux-android`, `armv7-linux-androideabi`, `x86_64-linux-android`.
- **Build `.so` libs + UniFFI Kotlin bindings** (must run `uniffi-bindgen` with cwd `mobile-ffi/`, handled by the scripts):
  - Windows PowerShell: `powershell -ExecutionPolicy Bypass -File scripts/build-android-rust.ps1 -Profile release`
  - Linux/macOS: `bash scripts/build-android-rust.sh`
- **Build Debug APK**: Open `android/` in Android Studio or run Gradle 8.14.3 with JDK 21 and `ANDROID_HOME` set (`:app:assembleDebug`).
- **Verified Debug APK Output**: `android/app/build/outputs/apk/debug/app-debug.apk` (28,031,031 bytes) compiled cleanly with all 3 ABIs packaged (`lib/arm64-v8a/libcompactor_mobile.so` 3.95 MB, `lib/armeabi-v7a/libcompactor_mobile.so` 2.68 MB, `lib/x86_64/libcompactor_mobile.so` 3.98 MB).
- **API 26–28 note**: `MediaStore.Downloads` export requires Android 10 (API 29+); on API 26–28 users can still export via `FileProvider` Share Sheet.

## Important Honesty Note
- Cross-compilation, UniFFI binding generation, and `:app:assembleDebug` packaging were executed and verified, **not** runtime execution on a physical Android phone or emulator (`adb devices` returned empty).
- Release APK/AAB signing, Play Store readiness, and custom adaptive launcher mipmaps remain pending.
