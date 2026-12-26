# Shared Rust Core (`core/`) & Mobile FFI (`mobile-ffi/`)

`compactor-core` (`v0.2.0`) is the single source of truth for deterministic, pure-Rust file processing across Web, Desktop, and Android.

## Module Map (`core/src/`)

| Module | Target | Responsibility |
|---|---|---|
| `lib.rs` | All | Public module declarations, `CoreError`, `CoreResult`, `VERSION`. |
| `quantize.rs` | All | NeuQuant palette quantization (`16..=256` colors, alpha reservation, Floyd-Steinberg dithering). |
| `png_encode.rs` | All | Optimal PNG encoding (1/2/4/8-bit palette, greyscale, RGB/RGBA, scanline filter selection, `pHYs` DPI, optional `zopfli`). |
| `image_ops.rs` | All | Headless image decode (decompression-bomb bounded: `16,384 px`, `512 MB`), crop, rotate, flip, grayscale, document scan filters (`smart-scan`, `whiteboard`, `bw`, `vibrant`), Lanczos3 resize, DPI downsampling, JPEG/PNG/WebP encoding with JFIF DPI. |
| `pdf_ops.rs` | All | `lopdf` structural operations: page count, structural compression & metadata stripping, order-preserving merge, page reorganize/rotate, extract, margin crop, and `images_to_pdf` (lossless JPEG `/DCTDecode` passthrough + zlib `/FlateDecode` RGB for PNG/WebP, Fit/A4/Letter, Auto/Portrait/Landscape). |
| `archive_ops.rs` | All | ZIP creation and safe inspection (`sanitize_archive_path`, deduplication, CRC-32 verification, zip-bomb ratio and total-size ceilings, parallel Rayon entry compression on native). |
| `hash_ops.rs` | All | Pure-Rust streaming `HasherSession` computing SHA-256, SHA-1, and SHA-512 in constant memory. |
| `fs_ops.rs` | Native (`not(wasm32)`) | File-backed streaming APIs shared by Desktop and Android: `hash_file`, `process_image_file`, `compress_pdf_file`, `pdf_page_count_file`, `reorganize_pdf_file`, `rotate_all_pdf_pages_file`, `extract_pdf_pages_file`, `crop_pdf_margins_file`, `merge_pdf_files`, `images_to_pdf_files`, `create_zip_from_files`, `extract_zip_to_dir` (sequence-scoped atomic sibling writes + canonical parent symlink/ZIP-slip checks). |
| `wasm.rs` | `wasm32` | Thin `wasm-bindgen` bindings compiled into `src/wasm/compactor_core/`. |

## Feature Gates (`core/Cargo.toml`)
- `default = ["zopfli"]` — Pure-Rust deflate optimization at max effort.
- `parallel = ["dep:rayon"]` — Multi-core Rayon pixel & archive acceleration on native targets (enabled in `src-tauri` and `mobile-ffi`).
- `wasm-opt` release flags: `["-O", "--enable-bulk-memory", "--enable-nontrapping-float-to-int", "--enable-simd"]`.

## UniFFI Adapter (`mobile-ffi/`, `compactor-mobile` v0.2.0)
Thin UniFFI `v0.28` scaffolding exposing both byte-buffer and file-backed APIs to Kotlin (and future Swift):
- `core_version()`
- `process_image`, `process_image_file` (includes `crop` and `scan_filter`)
- `compress_pdf`, `compress_pdf_file`
- `merge_pdf_files`, `merge_pdf_paths`
- `pdf_page_count`, `pdf_page_count_file`, `reorganize_pdf`, `reorganize_pdf_file`, `rotate_all_pdf_pages`, `rotate_all_pdf_pages_file`, `extract_pdf_pages`, `extract_pdf_pages_file`, `crop_pdf_margins`, `crop_pdf_margins_file`
- `images_to_pdf`, `images_to_pdf_paths`
- `create_zip_archive`, `create_zip_from_files`, `inspect_zip_archive`, `extract_zip_to_dir`
- `hash_bytes`, `hash_file`

## Safety Guarantees
- Input bounds: decompression dimension/allocation caps, PDF page cap (`25,000`), archive entry cap (`10,000`), entry uncompressed cap (`512 MB`), total extraction cap (`1.5 GB`), zip-bomb ratio checks, CRC-32 validation.
- Path hygiene: `sanitize_archive_path` strips drive letters, leading slashes, NUL, colon (NTFS ADS), control chars, trailing dots/spaces, `.`, and `..`; `extract_zip_to_dir` re-checks both `target` and canonicalized parent directory stay inside `canonical_root`.
- Atomic file writes via PID + sequence-scoped sibling `.compactor.tmp` with cleanup on write/flush failure and rename/copy fallback.
