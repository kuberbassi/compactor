# Compactor Web (`src/`)

Compactor Web (`v0.2.0`) is a React 19 + TypeScript 6 + Vite 8 + Tailwind CSS 4 browser application sharing its full UI shell, routes, validation, queues, and tool configuration directly with Compactor Desktop.

## Runtime Separation & Reuse Map
- **Shared Frontend**: `src/pages/`, `src/components/`, `src/compact/`, `src/config/toolRouteData.ts`, `src/hooks/`, `src/styles/`, `src/utils/` (non-native engines).
- **Canonical Platform Adapter**: [`src/platform/runtime.ts`](../../src/platform/runtime.ts) exposes `getActivePlatform()`, `isMultithreadedWasmSupported()`, `getPlatformRuntime()`, and `openNativeSourceDialog()` so feature code queries runtime capabilities consistently.
- **Desktop Adapter**: `src/utils/desktopBridge.ts` wraps Tauri IPC commands and gracefully returns `null` / `false` in standard browsers.
- **Web Engines**:
  - `src/wasm/compactor_core/` (`compactor_core_bg.wasm`, SIMD-enabled) — PNG quantization, headless image ops, PDF structural ops, `imagesToPdfBytes`, ZIP create/inspect, streaming SHA hashing.
  - `src/workers/cpuWorkerPool.ts` + `src/workers/exportCpu.worker.ts` — Lazy `OffscreenCanvas` worker pool (auto-terminates when idle).
  - `src/utils/ffmpeg/core.ts` — Lazy `@ffmpeg/core-mt` (when `self.crossOriginIsolated` & `SharedArrayBuffer` exist) with automatic fallback to single-threaded `@ffmpeg/core`.
  - Document & OCR engines (`pdfjs-dist`, `pdf-lib`, `tesseract.js`, `mammoth`, `docx`, `pdfmake`) loaded dynamically on demand.

## Dual Presentation Modes
- **Full Workspace (`>=768px`)**: Studio ribbon/workbench layout for desktop and tablet screens.
- **Compact Mode (`<768px`)**: Purpose-built touch-first flow (`src/compact/`) using canonical routes from `TOOL_ROUTES`.
- Global `<ExportToastHost />` mounts at the root of `src/App.tsx` outside both presentation branches so export/download toasts display in both Full and Compact modes.

## Browser Limitations (Honest Boundaries)
- **Memory ceiling**: Browser WebAssembly cannot safely load multi-GB video files into memory; `getBrowserVideoProcessingLimitBytes` enforces device-calibrated caps before calling `fetchFile`.
- **Single vs multi-threaded FFmpeg**: `vite.config.ts` sets `COOP`/`COEP` headers for `dev` and `preview` so `@ffmpeg/core-mt` runs locally. On hosts without `COEP` (such as `vercel.json` keeping analytics scripts working), FFmpeg automatically runs single-threaded `@ffmpeg/core`.
- **Office fidelity**: Browser PDF→DOCX is not equivalent to LibreOffice native import; supported conversions are explicitly scoped via `conversionCapabilities.ts`.
- **Animated GIF output in Image Optimizer**: Canvas cannot faithfully preserve animated GIFs; Video Studio handles video-to-GIF.

## SEO & Deployment
- Static prerendered route HTML pages and `sitemap.xml` are generated in `vite.config.ts` (`seoEntryPages`) and verified via `npm.cmd run check:seo` (44 routes).
