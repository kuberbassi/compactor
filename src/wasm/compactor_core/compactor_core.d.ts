/* tslint:disable */
/* eslint-disable */

/**
 * Compresses PDF streams structurally and optionally strips Info/XMP metadata.
 */
export function compressPdfStructural(bytes: Uint8Array | number[], remove_metadata: boolean): Uint8Array;

/**
 * Engine build version (for diagnostics in the UI).
 */
export function coreVersion(): string;

/**
 * Encodes straight RGBA8 pixels to JPEG with optional JFIF DPI metadata.
 */
export function encodeJpeg(rgba: Uint8Array | number[], width: number, height: number, quality: number, dpi: number): Uint8Array;

/**
 * Encodes straight RGBA8 pixels (e.g. `ImageData.data`) to an optimized PNG.
 *
 * * `effort`: 0 = fast, 1 = balanced, 2 = max (zopfli).
 * * `max_colors`: 0 = lossless, otherwise quantize to 2..=256 colours.
 * * `dither`: Floyd-Steinberg dithering when quantizing.
 * * `dpi`: 0 = omit `pHYs`, otherwise physical DPI metadata to embed.
 */
export function encodePng(rgba: Uint8Array | number[], width: number, height: number, effort: number, max_colors: number, dither: boolean, dpi: number): Uint8Array;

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
 * Reorders, filters, and rotates pages in a PDF using paired `[pageNum1Based, rotDeltaDeg, ...]` commands.
 */
export function reorganizePdfBytes(bytes: Uint8Array | number[], page_commands: Int32Array | number[]): Uint8Array;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly compressPdfStructural: (a: number, b: number, c: number) => [number, number, number, number];
    readonly coreVersion: () => [number, number];
    readonly encodeJpeg: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number, number];
    readonly encodePng: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => [number, number, number, number];
    readonly mergePdfBytes: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly pdfPageCount: (a: number, b: number) => [number, number, number];
    readonly processImageBytes: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number, l: number, m: number) => [number, number, number, number];
    readonly reorganizePdfBytes: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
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
