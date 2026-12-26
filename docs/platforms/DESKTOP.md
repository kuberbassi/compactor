# Compactor Desktop (`src-tauri/`)

Compactor Desktop (`v0.2.0`) wraps the shared React/TypeScript frontend in Tauri 2 with a native Rust backend linked directly to `compactor-core` (`features = ["zopfli", "parallel"]`).

## Backend Module Structure (`src-tauri/src/`)

| Module | Ownership |
|---|---|
| `lib.rs` | Slim Tauri entry point: capability query, plugin registration (`tauri-plugin-dialog`, debug `tauri-plugin-log`), `WindowEvent::DragDrop` hook, command registration, `RunEvent::Exit` process sweep. |
| `session.rs` | `ACTIVE_SESSIONS` (PID + persistent `cancelled` flag to prevent multi-cut spawn races), `DROPPED_SOURCE_PATHS` canonical source registry (capped at 256), `TempWorkDir`, `sessions_root_dir`, `sanitize_ext`, `session_dir_from_id`, `wait_with_timeout`, `kill_process_by_pid`, `terminate_all_active_processes`. |
| `binaries.rs` | Hardened absolute-path binary discovery (`find_ffmpeg`, `find_ffprobe`, `find_libreoffice`) skipping relative `PATH` segments and canonicalizing executables; HW encoder detection (`h264/hevc/vp9/av1` NVENC/QSV/AMF/VideoToolbox/VAAPI); `FFMPEG_SEMAPHORE` (2) and `OFFICE_SEMAPHORE` (2). |
| `office.rs` | Unified `run_libreoffice_conversion` helper enforcing `office_semaphore()`, `180s` timeout (`wait_with_timeout`), and PID tracking across all 4 LibreOffice IPC commands. |
| `ffmpeg.rs` | Strict `validate_ffmpeg_args` allow/deny checks, zero-copy GPU decode/scale selection with CPU fallback, progress pipe events (`compactor://ffmpeg-progress`), cancellation-safe multi-cut lossless concat (`native_lossless_multi_cut_session`), `native_open_source_with_dialog`, and `native_save_session_output_with_dialog` (zero JS RAM direct-to-disk save). |
| `core_commands.rs` | Binary raw IPC (`tauri::ipc::Request`/`Response`) and legacy JSON commands delegating image/batch/PDF/ZIP/hash operations directly to `compactor-core` (including `native_images_to_pdf_raw` and `compactor_core::fs_ops::hash_file`). |

## Security Hardening
- Strict CSP in `src-tauri/tauri.conf.json` (`'self'`, `'wasm-unsafe-eval'`, `blob:`, `data:`, `ipc:`, `object-src 'none'`).
- License metadata corrected to **`AGPL-3.0-only`** matching root `LICENSE`.
- `validate_ffmpeg_args` blocks `-filter_script`, `-lavfi`, `-attach`, `-dump_attachment`, `-sdp_file`, `-report`, `movie=`, `amovie=`, `sendcmd=`, `zmq=`, external URI schemes, capture devices, and raw filesystem paths.
- OS Open/Save dialogs are invoked directly inside Rust via `tauri-plugin-dialog` so untrusted JS cannot pass arbitrary filesystem destination paths.

## Known Tradeoffs & Release Checklist
- **`dragDropEnabled: false`**: Kept false in `tauri.conf.json` so WebView2 HTML5 drag-and-drop continues working across all `FileUploader` instances. Because of this, OS `WindowEvent::DragDrop` does not fire; zero-copy source paths currently enter through `native_open_source_with_dialog`. Migrating all drop zones to Tauri's `onDragDropEvent` is a future enhancement if zero-copy drag-drop is desired.
- **Host dependencies**: FFmpeg/FFprobe and LibreOffice are optional system tools detected at runtime. When absent, Compactor seamlessly falls back to in-app WASM/JS engines.
- **Installer verification**: Release builds require running `npm.cmd run tauri:build`, testing install/launch/uninstall in a clean Windows environment, verifying bundled icons/version/license, and completing code signing + SHA-256 checksums before public distribution.
- **Third-party licenses**: See `THIRD_PARTY_LICENSE_REVIEW.md` before redistributing installers containing `rubberband-wasm`, `essentia.js`, `heic-to`, or `soundtouchjs`.
