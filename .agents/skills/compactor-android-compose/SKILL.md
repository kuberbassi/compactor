---
name: compactor-android-compose
description: Architecture and quality standards for Compactor's native Android application (`android/`), built with Kotlin, Jetpack Compose, Material 3, SAF, Photo Picker, Share Intents, and UniFFI bindings to `compactor-mobile`.
---

# Compactor Android (Kotlin + Jetpack Compose)

## Layer Separation
- `ui/` (Compose Material 3): Rendering, user actions, accessibility, dark-charcoal Compactor palette.
- `domain/` (`ProcessingModels.kt`): Typed models, queue state, tool metadata.
- `data/` (`UriStorageHelper.kt`, `HistoryStore.kt`): SAF streaming `content://` I/O, MediaStore Downloads export, `FileProvider` sharing, local `AtomicFile` history JSON.
- `core/` (`NativeCoreAdapter.kt`): Thin coroutine-dispatched (`Dispatchers.IO`) adapter over generated `uniffi.compactor_mobile.*`. Never hand-edit generated files under `java/uniffi/`.

## Constraints
- Never duplicate image/PDF/ZIP/hash logic in Kotlin.
- Never load multi-file batches entirely into JVM heap; stream URIs to cache work files and call file-backed Rust APIs (`processImageFile`, `compressPdfFile`, `mergePdfPaths`, `imagesToPdfPaths`, `createZipFromFiles`, `extractZipToDir`, `hashFile`).
- Clean up temporary cache files in `finally` blocks.
- In `mobile-ffi`, avoid naming `uniffi::Error` variant fields `message` — UniFFI `0.28` Kotlin codegen collides with `kotlin.Exception.message` (use `detail`).
- Always invoke `uniffi-bindgen` with working directory set to `mobile-ffi/` so `cargo metadata` resolves `mobile-ffi/Cargo.toml`.
- Request `POST_NOTIFICATIONS` cleanly on Android 13+ before posting long-running job notifications.
- Never claim physical-device verification unless tested on a connected device/emulator.
