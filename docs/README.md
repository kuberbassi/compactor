# Compactor Documentation

Project documentation that is useful to contributors and maintainers lives here so the repository root stays focused on source, configuration, and standard community files.

## Architecture
- [Overview & Ecosystem Matrix](architecture/OVERVIEW.md) — Shared Rust core across Desktop, Android, and Web.
- [Shared Rust Core & UniFFI](architecture/SHARED_RUST_CORE.md) — `compactor-core` modules, feature gates, `fs_ops`, and `mobile-ffi`.

## Platforms
- [Desktop (Tauri 2)](platforms/DESKTOP.md) — Modular Rust backend, security invariants, FFmpeg/LibreOffice, and release checklist.
- [Android (Kotlin + Jetpack Compose)](platforms/ANDROID.md) — Native P0 app, UniFFI bindings, SAF/Share Intents, and build prerequisites.
- [Web (React + WASM)](platforms/WEB.md) — Runtime adapter, `@ffmpeg/core-mt`, lazy engines, browser limits, and SEO.

## Development & Operations
- [Build and Test](development/BUILD_AND_TEST.md) — Exact commands across Web, Rust, WASM, Desktop, and Android.
- [Release Process](development/RELEASE_PROCESS.md) — Version/license parity, CI separation, signing, and verification gates.
- [Release Integration Guide](development/RELEASE_INTEGRATION_GUIDE.md) — Blueprint for automated SemVer, unified release CI, silent updater, and Android signing rollout.
- [Agent Skills](development/AGENT_SKILLS.md) — `.agents/skills/` catalog and import policy.
- [Maintenance](maintenance.md) — routine dependency, test, build, and release checks.
- [Production readiness](production-readiness.md) — release evidence, limitations, and remaining risks.
- [Code quality](code-quality.md) — maintainability assessment and engineering rules.
- [Responsive support](mobile-support.md) — compact and tablet behavior and verification matrix.
- [SEO routing](seo-routing.md) — clean entry pages, metadata, and sitemap parity.
- [Android UniFFI Guide](ANDROID_UNIFFI_GUIDE.md) — quick reference for building `.so` libraries and Kotlin bindings.
- [Rust Core Procedure](RUST_CORE_PROCEDURE.md) — original step-by-step history of `compactor-core`.
