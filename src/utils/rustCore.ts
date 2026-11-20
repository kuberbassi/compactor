/**
 * Thin browser/Node bridge to the shared `compactor-core` Rust WebAssembly engine.
 * Lazily initializes the WASM module once and exposes typed helpers with safe fallbacks.
 */

type RustCoreModule = typeof import('../wasm/compactor_core/compactor_core');

let initPromise: Promise<RustCoreModule | null> | null = null;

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
    });
    if (desktopOut) return desktopOut.bytes;
  }

  const core = await loadRustCore();
  if (!core) return null;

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
export const reorganizePdfWithRust = async (
  bytes: Uint8Array,
  commands: Array<{ pageNum1Based: number; rotDelta: number }>
): Promise<Blob | null> => {
  const core = await loadRustCore();
  if (!core || commands.length === 0) return null;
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
