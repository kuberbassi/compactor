/* tslint:disable */
/* eslint-disable */

/**
 * Streaming multi-hash session (SHA-256 + SHA-1 + SHA-512) for multi-GB files in constant memory.
 */
export class WasmHasherSession {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Finalizes hashes and returns `"sha256|sha1|sha512|totalBytes"`.
     */
    finalize(): string;
    constructor();
    update(chunk: Uint8Array | number[]): void;
}

/**
 * Compresses PDF streams structurally and optionally strips Info/XMP metadata.
 */
export function compressPdfStructural(bytes: Uint8Array | number[], remove_metadata: boolean): Uint8Array;

/**
 * Engine build version (for diagnostics in the UI).
 */
export function coreVersion(): string;

/**
 * Builds a ZIP archive from concatenated entry payloads, newline-separated names, and lengths.
 */
export function createZipBytes(names: string[], concatenated: Uint8Array | number[], lengths: Uint32Array | number[], level: number): Uint8Array;

/**
 * Crops margins off every page in a PDF by percentage.
 */
export function cropPdfMargins(bytes: Uint8Array | number[], margin_pct: number): Uint8Array;

/**
 * Encodes straight RGBA8 pixels to JPEG with optional JFIF DPI metadata.
 */
export function encodeJpeg(rgba: Uint8Array | number[], width: number, height: number, quality: number, dpi: number): Uint8Array;

/**
 * Encodes straight RGBA8 pixels to an optimized PNG.
 */
export function encodePng(rgba: Uint8Array | number[], width: number, height: number, effort: number, max_colors: number, dither: boolean, dpi: number): Uint8Array;

/**
 * Extracts specific 0-based page indices from a PDF.
 */
export function extractPdfPages(bytes: Uint8Array | number[], indices_zero_based: Uint32Array | number[]): Uint8Array;

/**
 * Compiles encoded JPEG/PNG/WebP images directly into a multi-page PDF via shared Rust core.
 */
export function imagesToPdfBytes(concatenated: Uint8Array | number[], lengths: Uint32Array | number[], page_size: string, orientation: string, margin_pts: number): Uint8Array;

/**
 * Packed result of safe ZIP inspection (binary framed to avoid JSON allocation overhead).
 * Binary layout: `[u32 count][for each entry: u32 nameLen, nameUtf8, u32 dataLen, dataBytes]`.
 */
export function inspectZipBytes(zip_bytes: Uint8Array | number[]): Uint8Array;

/**
 * Merges a flat concatenated buffer of PDFs given their byte lengths.
 */
export function mergePdfBytes(concatenated: Uint8Array | number[], lengths: Uint32Array | number[]): Uint8Array;

/**
 * Returns the number of pages in a PDF document.
 */
export function pdfPageCount(bytes: Uint8Array | number[]): number;

/**
 * Processes raw image file bytes headlessly (decode -> transform -> Lanczos3 resize -> encode).
 */
export function processImageBytes(input: Uint8Array | number[], quality: number, max_width: number, max_height: number, rotation: number, flip_h: boolean, flip_v: boolean, grayscale: boolean, dpi: number, downsample_by_dpi: boolean, format_mime: string): Uint8Array;

/**
 * Extended headless image pipeline with percentage cropping and document scan filters.
 */
export function processImageBytesV2(input: Uint8Array | number[], quality: number, max_width: number, max_height: number, rotation: number, flip_h: boolean, flip_v: boolean, grayscale: boolean, dpi: number, downsample_by_dpi: boolean, format_mime: string, crop_left_pct: number, crop_top_pct: number, crop_width_pct: number, crop_height_pct: number, scan_filter: string): Uint8Array;

/**
 * Reorders, filters, and rotates pages in a PDF using paired `[pageNum1Based, rotDeltaDeg, ...]` commands.
 */
export function reorganizePdfBytes(bytes: Uint8Array | number[], page_commands: Int32Array | number[]): Uint8Array;

/**
 * Rotates every page in a PDF by `degrees`.
 */
export function rotateAllPdfPages(bytes: Uint8Array | number[], degrees: number): Uint8Array;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_wasmhashersession_free: (a: number, b: number) => void;
    readonly compressPdfStructural: (a: number, b: number, c: number) => [number, number, number, number];
    readonly coreVersion: () => [number, number];
    readonly createZipBytes: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => [number, number, number, number];
    readonly cropPdfMargins: (a: number, b: number, c: number) => [number, number, number, number];
    readonly encodeJpeg: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number, number];
    readonly encodePng: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => [number, number, number, number];
    readonly extractPdfPages: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly imagesToPdfBytes: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number) => [number, number, number, number];
    readonly inspectZipBytes: (a: number, b: number) => [number, number, number, number];
    readonly mergePdfBytes: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly pdfPageCount: (a: number, b: number) => [number, number, number];
    readonly processImageBytes: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number, l: number, m: number) => [number, number, number, number];
    readonly processImageBytesV2: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number, l: number, m: number, n: number, o: number, p: number, q: number, r: number, s: number) => [number, number, number, number];
    readonly reorganizePdfBytes: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly rotateAllPdfPages: (a: number, b: number, c: number) => [number, number, number, number];
    readonly wasmhashersession_finalize: (a: number) => [number, number, number, number];
    readonly wasmhashersession_new: () => number;
    readonly wasmhashersession_update: (a: number, b: number, c: number) => void;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_exn_store: (a: number) => void;
    readonly __externref_table_alloc: () => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __externref_drop_slice: (a: number, b: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
