# Compactor Architecture Overview

Compactor (`0.2.0`) is a local-first, zero-server-upload file processing ecosystem sharing one canonical Rust engine across three platform-native applications.

## Ecosystem Architecture

```mermaid
flowchart TD
    subgraph Core["Shared Rust Core (core/)"]
        CORE["compactor-core v0.2.0\nimage_ops · pdf_ops · archive_ops\nhash_ops · png_encode · quantize\nfs_ops (native) · wasm (wasm32)"]
    end

    subgraph Desktop["Compactor Desktop (src-tauri/ + src/)"]
        TAURI_UI["React 19 / TypeScript 6 UI\n(shared with Web)"]
        RUNTIME_D["src/platform/runtime.ts\n& src/utils/desktopBridge.ts"]
        TAURI_RS["src-tauri/src/\nlib · session · binaries\noffice · ffmpeg · core_commands"]
        EXT["Local Host Binaries (optional)\nFFmpeg · FFprobe · LibreOffice"]
        TAURI_UI --> RUNTIME_D --> TAURI_RS
        TAURI_RS --> CORE
        TAURI_RS --> EXT
    end

    subgraph Android["Compactor Android (android/ + mobile-ffi/)"]
        COMPOSE["Kotlin + Jetpack Compose\nMaterial 3 UI"]
        ADAPTER["NativeCoreAdapter\n+ UriStorageHelper\n+ HistoryStore"]
        UNIFFI["mobile-ffi (compactor-mobile v0.2.0)\nUniFFI v0.28 Kotlin Bindings\narm64-v8a · armeabi-v7a · x86_64"]
        COMPOSE --> ADAPTER --> UNIFFI --> CORE
    end

    subgraph Web["Compactor Web (src/)"]
        WEB_UI["React 19 / TypeScript 6 UI\n(Full >=768px & Compact <768px)"]
        WEB_ENGINES["Web Workers · @ffmpeg/core(-mt)\nPDF.js · PDF-Lib · Tesseract OCR\nfflate · Rubberband WASM"]
        WASM["src/wasm/compactor_core/\ncompactor_core_bg.wasm (SIMD)"]
        WEB_UI --> WEB_ENGINES
        WEB_UI --> WASM --> CORE
    end
```

## Cross-Platform Feature & Engine Matrix

| Capability | Desktop (Tauri 2) | Android (Compose + UniFFI) | Web (Browser) |
|---|---|---|---|
| Image compress / resize / convert / rotate / flip / crop / grayscale / scan filters | `compactor-core` native Rayon (via binary IPC) | `compactor-core` via UniFFI file-backed API (`processImageFile`) | `compactor-core` SIMD WASM + Worker OffscreenCanvas fallback |
| PNG palette quantization (lossy/lossless) | `compactor-core` native | `compactor-core` native | `compactor-core` WASM |
| PDF structural compress / metadata strip | `compactor-core` native | `compactor-core` (`compressPdfFile`) | `compactor-core` WASM + `pdf-lib` fallback |
| PDF merge / split / extract / rotate / reorganize / crop / page count | `compactor-core` native | `compactor-core` UniFFI | `compactor-core` WASM + `pdf-lib` |
| Images to PDF | `compactor-core` (`native_images_to_pdf_raw`) + Rust scan batch | `compactor-core` (`imagesToPdfPaths`) | `compactor-core` WASM (`imagesToPdfBytes`) + `pdf-lib` fallback |
| PDF raster target-size compress / OCR / visual annotate & redact | Frontend PDF.js + `pdf-lib` + Tesseract.js + Fabric.js | Planned P1/P2 | PDF.js + `pdf-lib` + Tesseract.js + Fabric.js |
| ZIP create & inspect / extract (ZIP-slip protected) | `compactor-core` native Rayon | `compactor-core` (`createZipFromFiles`, `extractZipToDir`) | `compactor-core` WASM + streaming `fflate` ZIP download |
| SHA-256 / SHA-1 / SHA-512 checksums | `compactor-core::fs_ops::hash_file` (4 MB O(1) streaming) | `compactor-core` (`hashFile`, O(1) streaming) | `compactor-core` `WasmHasherSession` streaming |
| Video compress / trim / multi-cut lossless / GIF / mute | Native FFmpeg (GPU zero-copy + CPU fallback + direct-to-disk Save dialog) | Planned P1 (MediaCodec/Media3 evaluation required) | `@ffmpeg/core-mt` (when `crossOriginIsolated`) or `@ffmpeg/core` |
| Audio compress / join / normalize / fade-out / BPM / pitch-speed | Native FFmpeg + Web Audio / Essentia / Rubberband | Planned P1 | FFmpeg WASM + Web Audio / Essentia / Rubberband |
| Office DOCX/PPTX/XLSX ↔ PDF | LibreOffice headless (when installed) + JS fallback | Planned P1/P2 (external limitation documented) | `mammoth`, `docx`, `pdfmake` (no PDF→DOCX fidelity claim) |
| Metadata inspect/edit/strip | Shared TS metadata engine + FFmpeg native | Planned P1 | Shared TS metadata engine + FFmpeg WASM |
| Poster Maker / Rasterbator | Shared canvas + `pdf-lib` halftone engine | Out of scope (desktop-class tool) | Shared canvas + `pdf-lib` halftone engine |
| Share-to-app / Photo Picker / SAF / Downloads | OS file picker + HTML5 drag-drop | Native `ACTION_SEND`/`SEND_MULTIPLE`, SAF, MediaStore, FileProvider | Browser file picker, drag-drop, clipboard paste |

## Structural Decision: Keep Root Layout vs Monorepo Move
A full `apps/` + `crates/` + `packages/` directory move was evaluated and **deferred** because:
1. Root `vite.config.ts`, `vercel.json`, `src-tauri/tauri.conf.json` (`frontendDist: "../dist"`), `package.json` (`build:wasm`), and all 69 Vitest suites currently resolve cleanly without churn.
2. Keeping `core/`, `mobile-ffi/`, `android/`, `src-tauri/`, and `src/` at the root keeps every build and deployment path backward compatible while maintaining clean architectural boundaries.
3. Revisit a workspace move only if additional crates or a separate web-only package diverge from the desktop UI shell.
