---
name: compactor-tauri-desktop
description: Architecture, security, IPC, and subprocess safety rules for Compactor's Tauri 2 Desktop backend (`src-tauri/`). Use when modifying Rust commands, FFmpeg/LibreOffice integration, dialogs, CSP, or installers.
---

# Compactor Tauri Desktop

## Module Layout
- `src-tauri/src/lib.rs`: Tauri app wiring, capabilities command, plugins, window events, exit cleanup.
- `src-tauri/src/session.rs`: Active session PID + cancellation flags (`ACTIVE_SESSIONS`), canonical source registry, `TempWorkDir`, path sanitization.
- `src-tauri/src/binaries.rs`: Safe absolute-path executable discovery (`find_ffmpeg`, `find_ffprobe`, `find_libreoffice`), HW encoder detection, concurrency semaphores.
- `src-tauri/src/office.rs`: Single LibreOffice runner enforcing `office_semaphore()`, `wait_with_timeout(180s)`, and PID tracking.
- `src-tauri/src/ffmpeg_security.rs`: Argument validation (`validate_ffmpeg_args`), slot sanitization, HW decode selection, and `build_ffmpeg_command`.
- `src-tauri/src/ffmpeg.rs`: Progress emission, cancellation-safe multi-cut muxing, native open/save dialogs.
- `src-tauri/src/core_commands.rs`: Binary IPC (`tauri::ipc::Request`/`Response`) wrappers delegating to `compactor-core`.

## Security Invariants
- Never weaken `validate_ffmpeg_args` or allow raw file paths / URIs / capture devices in FFmpeg args from JS.
- Never accept arbitrary destination paths from IPC; open OS dialogs directly from Rust (`tauri-plugin-dialog`).
- Keep `src-tauri/tauri.conf.json` license synchronized with root `LICENSE` (`AGPL-3.0-only`).
- Always enforce semaphores, timeouts, and `is_session_cancelled` checks around subprocesses.
- Never switch `dragDropEnabled` to `true` without migrating all frontend drop zones to Tauri's `onDragDropEvent`.
