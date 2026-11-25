/**
 * Thin browser/Node bridge to the shared `compactor-core` Rust WebAssembly engine.
 * Lazily initializes the WASM module once and exposes typed helpers with safe fallbacks.
 */

import { registerManagedResource, touchManagedResource } from './resourceManager';

type RustCoreModule = typeof import('../wasm/compactor_core/compactor_core');

const RUST_RESOURCE_ID = 'rust-core-wasm';
let initPromise: Promise<RustCoreModule | null> | null = null;
let rustRegistered = false;

export const releaseRustCore = () => {
  initPromise = null;
};

/**
 * Maps a 0.0..=1.0 UI quality slider value to a PNG palette color budget.
 * Returns `0` for lossless mode (quality >= 0.99).
 */
export const pngColorsForQuality = (quality: number): number => {
  if (quality >= 0.99) return 0;
  if (quality >= 0.8) return 256;
  if (quality >= 0.6) return 128;
  if (quality >= 0.4) return 64;
  if (quality >= 0.2) return 32;
  return 16;
};

/**
 * Lazily loads and initializes the Rust WASM core.
 * Returns `null` if WebAssembly initialization fails (e.g. in restricted test environments).
 */
export const loadRustCore = (): Promise<RustCoreModule | null> => {
  if (!rustRegistered) {
    rustRegistered = true;
    registerManagedResource({
      id: RUST_RESOURCE_ID,
      label: 'Compactor Rust Core WASM',
      idleTimeoutMs: 45_000,
      release: releaseRustCore,
    });
  }
  touchManagedResource(RUST_RESOURCE_ID);

  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      const mod = await import('../wasm/compactor_core/compactor_core');
      await mod.default();
      return mod;
    } catch {
      return null;
    }
  })();

  return initPromise;
};

/**
 * Resets cached initialization state (intended for unit tests).
 */
export const resetRustCoreForTests = () => {
  initPromise = null;
};

export interface RustPngOptions {
  quality: number;
  effort?: 0 | 1 | 2;
  dither?: boolean;
  dpi?: number;
}

/**
 * Optimizes straight RGBA8 pixel data into a PNG Blob using the Rust `compactor-core` engine.
 * Returns `null` if the WASM module is unavailable so callers can fall back to Canvas.
 */
export const encodePngWithRust = async (
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  options: RustPngOptions
): Promise<Blob | null> => {
  const core = await loadRustCore();
  if (!core) return null;

  const pixels =
    rgba instanceof Uint8Array
      ? rgba
      : new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength);

  const effort = options.effort ?? 1;
  const maxColors = pngColorsForQuality(options.quality);
  const dither = options.dither ?? true;
  const dpi = options.dpi && options.dpi > 0 ? Math.round(options.dpi) : 0;

  const encoded = core.encodePng(pixels, width, height, effort, maxColors, dither, dpi);
  const bytes = new Uint8Array(encoded);
  return new Blob([bytes], { type: 'image/png' });
};

/**
 * Encodes straight RGBA8 pixel data to a JPEG Blob (with optional JFIF DPI header)
 * using the Rust `compactor-core` engine. Returns `null` if WASM is unavailable.
 */
export const encodeJpegWithRust = async (
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  options: { quality: number; dpi?: number }
): Promise<Blob | null> => {
  const core = await loadRustCore();
  if (!core) return null;

  const pixels =
    rgba instanceof Uint8Array
      ? rgba
      : new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength);

  const q = Math.max(1, Math.min(100, Math.round(options.quality <= 1 ? options.quality * 100 : options.quality)));
  const dpi = options.dpi && options.dpi > 0 ? Math.round(options.dpi) : 0;

  const encoded = core.encodeJpeg(pixels, width, height, q, dpi);
  const bytes = new Uint8Array(encoded);
  return new Blob([bytes], { type: 'image/jpeg' });
};

/**
 * Processes an encoded image file headlessly in Rust (decode, transform, Lanczos3 resize, encode).
 * Returns `null` if WASM is unavailable.
 */
export const processImageBytesWithRust = async (
  input: Uint8Array,
  options: {
    quality: number;
    maxWidth?: number;
    maxHeight?: number;
    rotation?: number;
    flipH?: boolean;
    flipV?: boolean;
    grayscale?: boolean;
    dpi?: number;
    downsampleByDpi?: boolean;
    formatMime?: string;
    cropLeftPct?: number;
    cropTopPct?: number;
    cropWidthPct?: number;
    cropHeightPct?: number;
    scanFilter?: string;
  }
): Promise<Uint8Array | null> => {
  const q = Math.max(1, Math.min(100, Math.round(options.quality <= 1 ? options.quality * 100 : options.quality)));

  const { isTauriDesktop, processImageWithDesktop } = await import('./desktopBridge');
  if (isTauriDesktop()) {
    const desktopOut = await processImageWithDesktop(input, {
      quality: q,
      maxWidth: options.maxWidth,
      maxHeight: options.maxHeight,
      rotation: options.rotation,
      flipH: options.flipH,
      flipV: options.flipV,
      grayscale: options.grayscale,
      dpi: options.dpi,
      downsampleByDpi: options.downsampleByDpi,
      format: options.formatMime,
      cropLeftPct: options.cropLeftPct,
      cropTopPct: options.cropTopPct,
      cropWidthPct: options.cropWidthPct,
      cropHeightPct: options.cropHeightPct,
      scanFilter: options.scanFilter,
    });
    if (desktopOut) return desktopOut.bytes;
  }

  const core = await loadRustCore();
  if (!core) return null;

  const hasExtendedOptions =
    options.cropLeftPct !== undefined ||
    options.cropTopPct !== undefined ||
    options.cropWidthPct !== undefined ||
    options.cropHeightPct !== undefined ||
    Boolean(options.scanFilter && options.scanFilter !== 'original');

  try {
    if (hasExtendedOptions && typeof core.processImageBytesV2 === 'function') {
      return core.processImageBytesV2(
        input,
        q,
        options.maxWidth ?? 0,
        options.maxHeight ?? 0,
        options.rotation ?? 0,
        Boolean(options.flipH),
        Boolean(options.flipV),
        Boolean(options.grayscale),
        options.dpi ?? 0,
        Boolean(options.downsampleByDpi),
        options.formatMime ?? 'preserve',
        options.cropLeftPct ?? 0,
        options.cropTopPct ?? 0,
        options.cropWidthPct ?? 100,
        options.cropHeightPct ?? 100,
        options.scanFilter ?? 'original',
      );
    }

    return core.processImageBytes(
      input,
      q,
      options.maxWidth ?? 0,
      options.maxHeight ?? 0,
      options.rotation ?? 0,
      Boolean(options.flipH),
      Boolean(options.flipV),
      Boolean(options.grayscale),
      options.dpi ?? 0,
      Boolean(options.downsampleByDpi),
      options.formatMime ?? 'preserve'
    );
  } catch {
    return null;
  }
};

/**
 * Compresses a PDF structurally and optionally strips metadata via Rust (`lopdf`).
 * Returns `null` if WASM is unavailable or parsing fails.
 */
export const compressPdfStructuralWithRust = async (
  bytes: Uint8Array,
  removeMetadata: boolean
): Promise<Blob | null> => {
  const { isTauriDesktop, compressPdfWithDesktop } = await import('./desktopBridge');
  if (isTauriDesktop()) {
    const desktopOut = await compressPdfWithDesktop(bytes, removeMetadata);
    if (desktopOut) {
      return new Blob([new Uint8Array(desktopOut)], { type: 'application/pdf' });
    }
  }

  const core = await loadRustCore();
  if (!core) return null;
  try {
    const out = core.compressPdfStructural(bytes, removeMetadata);
    return new Blob([new Uint8Array(out)], { type: 'application/pdf' });
  } catch {
    return null;
  }
};

/**
 * Merges multiple PDF byte buffers via Rust (`lopdf`).
 * Returns `null` if WASM is unavailable or parsing fails.
 */
export const mergePdfsWithRust = async (buffers: Uint8Array[]): Promise<Blob | null> => {
  if (buffers.length === 0) return null;

  const { isTauriDesktop, mergePdfsWithDesktop } = await import('./desktopBridge');
  if (isTauriDesktop()) {
    const desktopOut = await mergePdfsWithDesktop(buffers);
    if (desktopOut) {
      return new Blob([new Uint8Array(desktopOut)], { type: 'application/pdf' });
    }
  }

  const core = await loadRustCore();
  if (!core) return null;
  try {
    const totalLength = buffers.reduce((sum, b) => sum + b.length, 0);
    const concatenated = new Uint8Array(totalLength);
    const lengths = new Uint32Array(buffers.length);
    let offset = 0;
    for (let i = 0; i < buffers.length; i++) {
      concatenated.set(buffers[i], offset);
      lengths[i] = buffers[i].length;
      offset += buffers[i].length;
    }
    const out = core.mergePdfBytes(concatenated, lengths);
    return new Blob([new Uint8Array(out)], { type: 'application/pdf' });
  } catch {
    return null;
  }
};

/**
 * Reorders, filters, and rotates PDF pages via Rust (`lopdf`).
 * Returns `null` if WASM is unavailable or parsing fails.
 */
export const pdfPageCountWithRust = async (bytes: Uint8Array): Promise<number | null> => {
  const { isTauriDesktop, pdfPageCountWithDesktop } = await import('./desktopBridge');
  if (isTauriDesktop()) {
    const desktopCount = await pdfPageCountWithDesktop(bytes);
    if (desktopCount !== null) return desktopCount;
  }

  const core = await loadRustCore();
  if (!core || typeof core.pdfPageCount !== 'function') return null;
  try {
    return core.pdfPageCount(bytes);
  } catch {
    return null;
  }
};

export const reorganizePdfWithRust = async (
  bytes: Uint8Array,
  commands: Array<{ pageNum1Based: number; rotDelta: number }>
): Promise<Blob | null> => {
  if (commands.length === 0) return null;

  const { isTauriDesktop, reorganizePdfWithDesktop } = await import('./desktopBridge');
  if (isTauriDesktop()) {
    const desktopOut = await reorganizePdfWithDesktop(bytes, commands);
    if (desktopOut) {
      return new Blob([new Uint8Array(desktopOut)], { type: 'application/pdf' });
    }
  }

  const core = await loadRustCore();
  if (!core) return null;
  try {
    const flat = new Int32Array(commands.length * 2);
    for (let i = 0; i < commands.length; i++) {
      flat[i * 2] = commands[i].pageNum1Based;
      flat[i * 2 + 1] = commands[i].rotDelta;
    }
    const out = core.reorganizePdfBytes(bytes, flat);
    return new Blob([new Uint8Array(out)], { type: 'application/pdf' });
  } catch {
    return null;
  }
};

export const rotateAllPdfPagesWithRust = async (
  bytes: Uint8Array,
  degrees: number,
): Promise<Blob | null> => {
  const { isTauriDesktop, rotateAllPdfPagesWithDesktop } = await import('./desktopBridge');
  if (isTauriDesktop()) {
    const desktopOut = await rotateAllPdfPagesWithDesktop(bytes, degrees);
    if (desktopOut) {
      return new Blob([new Uint8Array(desktopOut)], { type: 'application/pdf' });
    }
  }

  const core = await loadRustCore();
  if (!core || typeof core.rotateAllPdfPages !== 'function') return null;
  try {
    const out = core.rotateAllPdfPages(bytes, degrees);
    return new Blob([new Uint8Array(out)], { type: 'application/pdf' });
  } catch {
    return null;
  }
};

export const extractPdfPagesWithRust = async (
  bytes: Uint8Array,
  indicesZeroBased: number[],
): Promise<Blob | null> => {
  if (indicesZeroBased.length === 0) return null;

  const { isTauriDesktop, extractPdfPagesWithDesktop } = await import('./desktopBridge');
  if (isTauriDesktop()) {
    const desktopOut = await extractPdfPagesWithDesktop(bytes, indicesZeroBased);
    if (desktopOut) {
      return new Blob([new Uint8Array(desktopOut)], { type: 'application/pdf' });
    }
  }

  const core = await loadRustCore();
  if (!core || typeof core.extractPdfPages !== 'function') return null;
  try {
    const out = core.extractPdfPages(bytes, new Uint32Array(indicesZeroBased));
    return new Blob([new Uint8Array(out)], { type: 'application/pdf' });
  } catch {
    return null;
  }
};

export const cropPdfMarginsWithRust = async (
  bytes: Uint8Array,
  marginPct: number,
): Promise<Blob | null> => {
  const { isTauriDesktop, cropPdfMarginsWithDesktop } = await import('./desktopBridge');
  if (isTauriDesktop()) {
    const desktopOut = await cropPdfMarginsWithDesktop(bytes, marginPct);
    if (desktopOut) {
      return new Blob([new Uint8Array(desktopOut)], { type: 'application/pdf' });
    }
  }

  const core = await loadRustCore();
  if (!core || typeof core.cropPdfMargins !== 'function') return null;
  try {
    const out = core.cropPdfMargins(bytes, marginPct);
    return new Blob([new Uint8Array(out)], { type: 'application/pdf' });
  } catch {
    return null;
  }
};

/**
 * Streams a Blob, File, or Uint8Array through native Desktop/WASM single-pass SHA-256 + SHA-1 + SHA-512
 * hashing in constant ~4-8 MB RAM so multi-GB files never exhaust WebView or browser memory.
 */
export const computeFileHashesWithRust = async (
  input: Blob | Uint8Array,
  onProgress?: (progress: { percent: number; processedBytes?: number; totalBytes?: number; detail?: string }) => void,
): Promise<{ sha256: string; sha1: string; sha512: string; size: number } | null> => {
  const { isTauriDesktop, hashFileWithDesktop } = await import('./desktopBridge');
  if (isTauriDesktop()) {
    const desktopHash = await hashFileWithDesktop(input, onProgress);
    if (desktopHash) {
      return {
        sha256: desktopHash.sha256,
        sha1: desktopHash.sha1,
        sha512: desktopHash.sha512,
        size: desktopHash.totalBytes,
      };
    }
  }

  const core = await loadRustCore();
  if (!core || typeof core.WasmHasherSession !== 'function') return null;

  const CHUNK_BYTES = 4 * 1024 * 1024;
  const session = new core.WasmHasherSession();
  const totalBytes = ArrayBuffer.isView(input) ? input.byteLength : input.size;
  let lastYield = typeof performance !== 'undefined' ? performance.now() : 0;

  try {
    if (ArrayBuffer.isView(input)) {
      const view = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
      for (let offset = 0; offset < view.byteLength; offset += CHUNK_BYTES) {
        const end = Math.min(view.byteLength, offset + CHUNK_BYTES);
        session.update(view.subarray(offset, end));
        const percent = totalBytes > 0 ? Math.min(98, Math.round((end / totalBytes) * 98)) : 98;
        onProgress?.({
          percent,
          processedBytes: end,
          totalBytes,
          detail: 'Hashing memory buffer...',
        });
        if (totalBytes > CHUNK_BYTES && typeof performance !== 'undefined' && performance.now() - lastYield >= 16) {
          await new Promise<void>((resolve) => setTimeout(resolve, 0));
          lastYield = performance.now();
        }
      }
    } else {
      for (let offset = 0; offset < input.size; offset += CHUNK_BYTES) {
        const end = Math.min(input.size, offset + CHUNK_BYTES);
        const slice = input.slice(offset, end);
        const chunk = new Uint8Array(await slice.arrayBuffer());
        session.update(chunk);
        const percent = totalBytes > 0 ? Math.min(98, Math.round((end / totalBytes) * 98)) : 98;
        onProgress?.({
          percent,
          processedBytes: end,
          totalBytes,
          detail: 'Streaming SHA-256 · SHA-1 · SHA-512...',
        });
        if (totalBytes > CHUNK_BYTES && typeof performance !== 'undefined' && performance.now() - lastYield >= 16) {
          await new Promise<void>((resolve) => setTimeout(resolve, 0));
          lastYield = performance.now();
        }
      }
    }

    onProgress?.({ percent: 99, processedBytes: totalBytes, totalBytes, detail: 'Finalizing digests...' });
    const packed = session.finalize();
    const parts = packed.split('|');
    if (parts.length !== 4) return null;
    onProgress?.({ percent: 100, processedBytes: totalBytes, totalBytes, detail: 'Digests ready' });
    return {
      sha256: parts[0],
      sha1: parts[1],
      sha512: parts[2],
      size: Number(parts[3]),
    };
  } catch {
    return null;
  } finally {
    try {
      session.free();
    } catch {
      // ignore double-free if Symbol.dispose already reclaimed it
    }
  }
};

export const createZipWithRust = async (
  entries: Array<{ name: string; bytes: Uint8Array }>,
  level: number,
): Promise<Blob | null> => {
  if (entries.length === 0) return null;

  const { isTauriDesktop, createZipWithDesktop } = await import('./desktopBridge');
  if (isTauriDesktop()) {
    const desktopOut = await createZipWithDesktop(entries, level);
    if (desktopOut) {
      return new Blob([new Uint8Array(desktopOut)], { type: 'application/zip' });
    }
  }

  const core = await loadRustCore();
  if (!core || typeof core.createZipBytes !== 'function') return null;

  const totalLength = entries.reduce((sum, entry) => sum + entry.bytes.byteLength, 0);
  if (totalLength > 512 * 1024 * 1024) return null;

  try {
    const concatenated = new Uint8Array(totalLength);
    const lengths = new Uint32Array(entries.length);
    const names = entries.map((e) => e.name);
    let offset = 0;
    for (let i = 0; i < entries.length; i++) {
      concatenated.set(entries[i].bytes, offset);
      lengths[i] = entries[i].bytes.byteLength;
      offset += entries[i].bytes.byteLength;
    }
    const zipped = core.createZipBytes(names, concatenated, lengths, level);
    return new Blob([new Uint8Array(zipped)], { type: 'application/zip' });
  } catch {
    return null;
  }
};

export const inspectZipWithRust = async (
  bytes: Uint8Array,
): Promise<Array<{ name: string; size: number; data: Uint8Array }> | null> => {
  const { isTauriDesktop, inspectZipWithDesktop } = await import('./desktopBridge');
  if (isTauriDesktop()) {
    const desktopEntries = await inspectZipWithDesktop(bytes);
    if (desktopEntries) return desktopEntries;
  }

  const core = await loadRustCore();
  if (!core || typeof core.inspectZipBytes !== 'function') return null;

  const framed = core.inspectZipBytes(bytes);
  if (framed.byteLength < 4) return [];
  const view = new DataView(framed.buffer, framed.byteOffset, framed.byteLength);
  const count = view.getUint32(0, true);
  let offset = 4;
  const decoder = new TextDecoder();
  const entries: Array<{ name: string; size: number; data: Uint8Array }> = [];

  for (let i = 0; i < count; i++) {
    if (offset + 4 > framed.byteLength) {
      throw new Error('Truncated ZIP entry header.');
    }
    const nameLen = view.getUint32(offset, true);
    offset += 4;
    if (offset + nameLen + 4 > framed.byteLength) {
      throw new Error('Truncated ZIP entry name.');
    }
    const name = decoder.decode(framed.subarray(offset, offset + nameLen));
    offset += nameLen;
    const dataLen = view.getUint32(offset, true);
    offset += 4;
    if (offset + dataLen > framed.byteLength) {
      throw new Error('Truncated ZIP entry payload.');
    }
    const data = framed.slice(offset, offset + dataLen);
    offset += dataLen;
    entries.push({ name, size: dataLen, data });
  }

  return entries;
};
