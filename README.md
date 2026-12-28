<p align="center">
  <img src="public/logo.svg" width="96" alt="Compactor Logo" />
</p>

<h1 align="center">Compactor</h1>

<p align="center">
  <b>Local-first file processing across Desktop, Android, and Web — powered by one shared Rust core</b>
</p>

<p align="center">
  <a href="https://compactor.kuberbassi.com"><strong>⚡ Open Live App »</strong></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/React-19-61dafb?style=flat-square&logo=react" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-6-3178c6?style=flat-square&logo=typescript" alt="TypeScript 6" />
  <img src="https://img.shields.io/badge/Vite-8-646cff?style=flat-square&logo=vite" alt="Vite" />
  <img src="https://img.shields.io/badge/FFmpeg-WASM-orange?style=flat-square" alt="FFmpeg WASM" />
  <img src="https://img.shields.io/badge/License-AGPL--3.0--only-zinc?style=flat-square" alt="AGPL-3.0-only" />
</p>

---

## Multi-Platform Ecosystem (v0.2.0)

**Compactor** runs completely locally with zero server uploads, sharing one canonical Rust processing core ([`core/`](core/)) across three platform applications:

- **Desktop (`src-tauri/` + React)** — Native Tauri 2 workbench with unrestricted-by-product-limit file handling, direct-to-disk exports, native FFmpeg/FFprobe, LibreOffice integration, and full PDF/media editors.
- **Android (`android/` + Kotlin / Jetpack Compose)** — Native Material 3 mobile app calling `compactor-core` via UniFFI (`mobile-ffi/`) for offline image, PDF, ZIP, and checksum workflows, plus Share-to-Compactor intents and local history.
- **Web (`src/` + React / TypeScript / Vite)** — Browser-first workspace across 44 routes using WebAssembly (`@ffmpeg/ffmpeg`, `compactor-core` WASM), Web Workers, PDF.js, PDF-Lib, and Tesseract OCR.

- **Zero Server Uploads** — Your videos, photos, and documents never leave your device.
- **One Shared Rust Core** — Image, PDF, archive, and hash algorithms live in `core/` and are compiled to native Desktop, Android `.so`, and Web WASM targets.
- **Strict Verification** — Real file conversion and compression. Unsupported formats (like PDF-to-Word) are explicitly disabled rather than producing fake or low-fidelity files.

---

## ✨ Features

### 🎬 Video Suite
- **Target Size Preset Compressor** — One-click compression tailored for Discord (≤10 MB), WhatsApp (≤16 MB), TikTok (≤70 MB), and Instagram (≤95 MB) with 2-pass bitrate matching.
- **Trim & Timeline** — Precise visual timeline scrubbing and sub-second trimming.
- **Video to Audio & GIF** — Extract crystal-clear MP3, WAV, or AAC audio tracks; generate smooth animated GIFs.
- **Mute Video** — Instant zero-re-encoding audio stripping.

### 📄 PDF Studio & Markdown
- **PDF Annotation & Editor** — Add vector text, stamps, signatures, freehand drawings, shapes, and permanent redactions.
- **Page Organizer** — Drag-and-drop page reordering, rotation, deletion, and split extraction.
- **Merge, Split, Protect & Unlock** — Client-side AES-128/256 encryption, password removal, and document joining.
- **Markdown Workspace** — Full GFM editor with split live preview, templates, and high-fidelity PDF rendering.
- **Document Scan Filters** — Whiteboard Clean, Magic Color, B&W Binary Thresholding, and Vibrant Diagram filters.

### 🖼️ Image Optimizer
- **Multi-Format Compression** — Lossless & lossy optimization for PNG, JPG, WebP, GIF, and AVIF.
- **Raster to SVG Vectorizer** — Color quantization, layered edge tracing, line fitting, and spline generation.
- **Censorship Brush** — Interactive canvas pixelation and blurring for redacting sensitive documents and photos.

### 🎵 Audio Suite & Universal Converter
- **Compress Audio & Joiner** — High-efficiency WASM compression and seamless multi-track audio concatenation.
- **Pitch & Speed Transposer** — Real-time tempo adjustment (0.5×–2.0×) and musical key transposing (-12 to +12 semitones).
- **Key & BPM Detection** — 100% in-browser Web Audio API musical key, Camelot wheel, and tempo analyzer.
- **Universal Batch Converter** — Strict engine-backed format conversions for documents, images, audio, video, and tabular data. Mixed files convert sequentially with shared-target filtering, per-file retry, and one-click ZIP download.

---

## 📱 Responsive & Mobile First

Compactor provides a tailored dual-presentation experience:
- **Desktop & Tablet Workspaces (≥768px)**: Immersive studio layouts with collapsible sidebars, multi-row command bars, canvas editors, and live audio/video players.
- **Compact Phone App (<768px)**: Purpose-built mobile touch interfaces for fast on-the-go compression, file conversions, and PDF actions without cluttered desktop toolbars.

---

## 🛠️ Tech Stack

- **Framework**: React 19, TypeScript 6, Vite 8, Rolldown
- **Styles**: TailwindCSS v4, Base UI, custom dark-charcoal glassmorphism design tokens
- **Engines**: `@ffmpeg/ffmpeg` (WASM), `pdf-lib`, `pdfjs-dist`, `docx`, `mammoth`, `tesseract.js`
- **Testing**: Vitest, Playwright (Chromium & WebKit), Testing Library, JSDOM
- **Hosting**: Vercel with strict security headers (COOP, CORP, HSTS, frame-ancestors CSP) and clean pre-rendered SEO entry pages

---

## 🚀 Getting Started

### Local Setup

```bash
# Clone the repository
git clone https://github.com/kuberbassi/compactor.git
cd compactor

# Install dependencies
npm ci

# Start local development server
npm run dev
```

### Automated Testing & Verification

The repository provides unit, browser and release checks. Browser checks require their dependencies and a supported browser:

```bash
# Fast 9-point browser smoke test (cross-platform, auto-starts preview server)
npm run test:browser:smoke

# Multi-viewport responsive suite across Chromium & WebKit (320px to 1024px)
npm run test:browser:responsive

# Comprehensive production release gate (lint, tests, typecheck, build, SEO, compressors, audit)
npm run check:production
```

---

## 📚 Documentation

Detailed architectural, platform, and operational documentation is located in [`docs/`](docs/):

- [`AGENTS.md`](AGENTS.md) — AI agent architecture rules, constraints, and verification commands.
- [`docs/architecture/OVERVIEW.md`](docs/architecture/OVERVIEW.md) — Multi-platform architecture and repository layout.
- [`docs/architecture/SHARED_RUST_CORE.md`](docs/architecture/SHARED_RUST_CORE.md) — Shared Rust core (`core/`) and UniFFI (`mobile-ffi/`) contract.
- [`docs/platforms/DESKTOP.md`](docs/platforms/DESKTOP.md), [`docs/platforms/ANDROID.md`](docs/platforms/ANDROID.md), [`docs/platforms/WEB.md`](docs/platforms/WEB.md) — Platform guides and honest capability boundaries.
- [`docs/development/BUILD_AND_TEST.md`](docs/development/BUILD_AND_TEST.md) — Exact build and test commands across Web, Desktop, Rust, and Android.
- [`docs/development/RELEASE_PROCESS.md`](docs/development/RELEASE_PROCESS.md) — Release pipelines, signing, and verification checklists.
- [`docs/development/AGENT_SKILLS.md`](docs/development/AGENT_SKILLS.md) — Repo-local specialist skills under `.agents/skills/`.
- [`plans/README.md`](plans/README.md) — Implementation status, dependency audit report, and roadmap.

---

## 👤 Author & License

Designed & Developed with ❤️ by **[Kuber Bassi](https://kuberbassi.com)**.

License: [AGPL-3.0-only](LICENSE)


Copyright © 2026 Kuber Bassi. Original project source code is licensed under the [GNU Affero General Public License v3.0 only](LICENSE). Third-party components and assets retain their own licenses and notices.


## Code signing policy

See [CODE_SIGNING_POLICY.md](CODE_SIGNING_POLICY.md) for signing status, team roles, privacy policy, and verification details. Windows installers are currently unsigned and verified with SHA-256 checksums and GitHub Artifact Attestations (free SignPath Foundation signing deferred until broader community visibility).
