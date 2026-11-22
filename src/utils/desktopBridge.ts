export interface DesktopCapabilities {
  isDesktop: boolean;
  engineVersion: string;
  hasFfmpeg: boolean;
  hasFfprobe?: boolean;
  hasLibreOffice: boolean;
  hwVideoEncoders?: string[];
  cpuThreads?: number;
}

export interface DesktopImageOptions {
  quality: number;
  maxWidth?: number;
  maxHeight?: number;
  rotation?: number;
  flipH?: boolean;
  flipV?: boolean;
  grayscale?: boolean;
  dpi?: number;
  downsampleByDpi?: boolean;
  format?: string;
  cropLeftPct?: number;
  cropTopPct?: number;
  cropWidthPct?: number;
  cropHeightPct?: number;
  scanFilter?: string;
}

export interface DesktopImageResult {
  bytes: Uint8Array;
  width: number;
  height: number;
  mime: string;
}

export interface NativeHashDigest {
  sha256: string;
  sha1: string;
  sha512: string;
  totalBytes: number;
}

export interface DesktopZipEntry {
  name: string;
  size: number;
  data: Uint8Array;
}

export interface RunDesktopFfmpegOptions {
  fallbackArgs?: string[];
  durationSecs?: number;
}

export interface HardwareVideoEncoderPlan {
  videoArgs: string[];
  fallbackVideoArgs: string[];
  encoderName: string;
}

let cachedCapabilities: DesktopCapabilities | null = null;

export function isTauriDesktop(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

async function invokeTauri<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(command, args);
}

async function invokeTauriRaw<T>(
  command: string,
  payload: Uint8Array,
  headers: Record<string, string>,
): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(command, payload, { headers });
}

function defaultCpuThreads(): number {
  return typeof navigator !== 'undefined' && navigator.hardwareConcurrency > 0
    ? navigator.hardwareConcurrency
    : 4;
}

export async function getDesktopCapabilities(): Promise<DesktopCapabilities> {
  if (!isTauriDesktop()) {
    return {
      isDesktop: false,
      engineVersion: 'web-wasm',
      hasFfmpeg: false,
      hasFfprobe: false,
      hasLibreOffice: false,
      hwVideoEncoders: [],
      cpuThreads: defaultCpuThreads(),
    };
  }
  if (cachedCapabilities) return cachedCapabilities;
  try {
    cachedCapabilities = await invokeTauri<DesktopCapabilities>('get_desktop_capabilities');
    return cachedCapabilities;
  } catch {
    return {
      isDesktop: true,
      engineVersion: 'desktop',
      hasFfmpeg: false,
      hasFfprobe: false,
      hasLibreOffice: false,
      hwVideoEncoders: [],
      cpuThreads: defaultCpuThreads(),
    };
  }
}

/**
 * Selects the fastest available local GPU video encoder from native FFmpeg probe results
 * and pairs it with a multi-threaded CPU (`libx264`) fallback plan for driver resilience.
 */
export function buildHardwareVideoEncoderArgs(
  caps: DesktopCapabilities,
  options: {
    format: string;
    crf: number;
    preset?: string;
    videoBitrateKbps?: number;
  },
): HardwareVideoEncoderPlan {
  const crf = Math.max(16, Math.min(42, Math.round(options.crf)));
  const preset = options.preset || 'veryfast';

  if (options.format === 'webm') {
    const kbps = Math.max(150, Math.round(options.videoBitrateKbps ?? 1200));
    const vp9Args = [
      '-threads', '0',
      '-vcodec', 'libvpx-vp9',
      '-crf', String(crf),
      '-b:v', `${kbps}k`,
      '-row-mt', '1',
      '-pix_fmt', 'yuv420p',
    ];
    return {
      videoArgs: vp9Args,
      fallbackVideoArgs: vp9Args,
      encoderName: 'libvpx-vp9',
    };
  }

  const faststart = options.format === 'mp4' ? ['-movflags', '+faststart'] : [];
  const cpuFallback = [
    '-threads', '0',
    '-vcodec', 'libx264',
    '-crf', String(crf),
    '-preset', preset,
    '-pix_fmt', 'yuv420p',
    ...faststart,
  ];

  const encoders = caps.hwVideoEncoders ?? [];
  if (encoders.includes('h264_nvenc')) {
    return {
      videoArgs: [
        '-threads', '0',
        '-vcodec', 'h264_nvenc',
        '-preset', 'p4',
        '-rc', 'vbr',
        '-cq', String(crf),
        '-b:v', '0',
        '-pix_fmt', 'yuv420p',
        ...faststart,
      ],
      fallbackVideoArgs: cpuFallback,
      encoderName: 'h264_nvenc',
    };
  }

  if (encoders.includes('h264_videotoolbox')) {
    const vtQuality = String(Math.max(35, Math.min(85, 105 - crf * 2)));
    return {
      videoArgs: [
        '-threads', '0',
        '-vcodec', 'h264_videotoolbox',
        '-q:v', vtQuality,
        '-pix_fmt', 'yuv420p',
        ...faststart,
      ],
      fallbackVideoArgs: cpuFallback,
      encoderName: 'h264_videotoolbox',
    };
  }

  if (encoders.includes('h264_qsv')) {
    return {
      videoArgs: [
        '-threads', '0',
        '-vcodec', 'h264_qsv',
        '-global_quality', String(crf),
        '-preset', 'faster',
        '-pix_fmt', 'nv12',
        ...faststart,
      ],
      fallbackVideoArgs: cpuFallback,
      encoderName: 'h264_qsv',
    };
  }

  if (encoders.includes('h264_amf')) {
    return {
      videoArgs: [
        '-threads', '0',
        '-vcodec', 'h264_amf',
        '-rc', 'cqp',
        '-qp_i', String(crf),
        '-qp_p', String(crf),
        '-quality', 'speed',
        '-pix_fmt', 'yuv420p',
        ...faststart,
      ],
      fallbackVideoArgs: cpuFallback,
      encoderName: 'h264_amf',
    };
  }

  return {
    videoArgs: cpuFallback,
    fallbackVideoArgs: cpuFallback,
    encoderName: 'libx264',
  };
}

export async function convertOfficeToPdfWithDesktop(
  file: File,
  extension: string,
): Promise<Blob | null> {
  const caps = await getDesktopCapabilities();
  if (!caps.isDesktop || !caps.hasLibreOffice) return null;

  try {
    const bytes = Array.from(new Uint8Array(await file.arrayBuffer()));
    const pdfBytes = await invokeTauri<number[]>('native_convert_office_to_pdf', {
      bytes,
      extension,
    });
    return new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' });
  } catch {
    return null;
  }
}

export async function convertPdfToDocxWithDesktop(file: File): Promise<Blob | null> {
  const caps = await getDesktopCapabilities();
  if (!caps.isDesktop || !caps.hasLibreOffice) return null;

  try {
    const bytes = Array.from(new Uint8Array(await file.arrayBuffer()));
    const docxBytes = await invokeTauri<number[]>('native_convert_pdf_to_docx', { bytes });
    return new Blob([new Uint8Array(docxBytes)], {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
  } catch {
    return null;
  }
}

export async function compressPdfWithDesktop(
  bytes: Uint8Array,
  removeMetadata: boolean,
): Promise<Uint8Array | null> {
  if (!isTauriDesktop()) return null;
  try {
    const out = await invokeTauri<number[]>('native_compress_pdf', {
      bytes: Array.from(bytes),
      removeMetadata,
    });
    return new Uint8Array(out);
  } catch {
    return null;
  }
}

export async function mergePdfsWithDesktop(files: Uint8Array[]): Promise<Uint8Array | null> {
  if (!isTauriDesktop()) return null;
  try {
    const out = await invokeTauri<number[]>('native_merge_pdfs', {
      files: files.map((file) => Array.from(file)),
    });
    return new Uint8Array(out);
  } catch {
    return null;
  }
}

function toUint8Array(payload: ArrayBuffer | ArrayBufferView | number[]): Uint8Array {
  if (payload instanceof ArrayBuffer) return new Uint8Array(payload);
  if (ArrayBuffer.isView(payload)) {
    return new Uint8Array(payload.buffer, payload.byteOffset, payload.byteLength);
  }
  return new Uint8Array(payload);
}

async function appendTempChunkStreamed(
  sessionId: string,
  inputExt: string,
  chunkBytes: Uint8Array,
  preferRaw: boolean,
): Promise<boolean> {
  if (preferRaw) {
    try {
      await invokeTauriRaw('native_append_temp_chunk_raw', chunkBytes, {
        'x-session-id': sessionId,
        'x-input-ext': inputExt,
      });
      return true;
    } catch {
      // Fallback to standard JSON-serialized command when raw body transport is unavailable
    }
  }
  await invokeTauri('native_append_temp_chunk', {
    sessionId,
    inputExt,
    chunk: Array.from(chunkBytes),
  });
  return false;
}

export async function reorganizePdfWithDesktop(
  bytes: Uint8Array,
  commands: Array<{ pageNum1Based: number; rotDelta: number }>,
): Promise<Uint8Array | null> {
  if (!isTauriDesktop()) return null;
  try {
    const out = await invokeTauri<number[]>('native_reorganize_pdf', {
      bytes: Array.from(bytes),
      commands,
    });
    return new Uint8Array(out);
  } catch {
    return null;
  }
}

export async function rotateAllPdfPagesWithDesktop(
  bytes: Uint8Array,
  degrees: number,
): Promise<Uint8Array | null> {
  if (!isTauriDesktop()) return null;
  try {
    const out = await invokeTauri<number[]>('native_rotate_all_pdf_pages', {
      bytes: Array.from(bytes),
      degrees,
    });
    return new Uint8Array(out);
  } catch {
    return null;
  }
}

export async function extractPdfPagesWithDesktop(
  bytes: Uint8Array,
  indicesZeroBased: number[],
): Promise<Uint8Array | null> {
  if (!isTauriDesktop()) return null;
  try {
    const out = await invokeTauri<number[]>('native_extract_pdf_pages', {
      bytes: Array.from(bytes),
      indices: indicesZeroBased,
    });
    return new Uint8Array(out);
  } catch {
    return null;
  }
}

export async function cropPdfMarginsWithDesktop(
  bytes: Uint8Array,
  marginPct: number,
): Promise<Uint8Array | null> {
  if (!isTauriDesktop()) return null;
  try {
    const out = await invokeTauri<number[]>('native_crop_pdf_margins', {
      bytes: Array.from(bytes),
      marginPct,
    });
    return new Uint8Array(out);
  } catch {
    return null;
  }
}

export async function pdfPageCountWithDesktop(bytes: Uint8Array): Promise<number | null> {
  if (!isTauriDesktop()) return null;
  try {
    return await invokeTauri<number>('native_pdf_page_count', {
      bytes: Array.from(bytes),
    });
  } catch {
    return null;
  }
}

export async function createZipWithDesktop(
  entries: Array<{ name: string; bytes: Uint8Array }>,
  level: number,
): Promise<Uint8Array | null> {
  if (!isTauriDesktop()) return null;
  try {
    const out = await invokeTauri<number[]>('native_create_zip', {
      entries: entries.map((e) => ({ name: e.name, bytes: Array.from(e.bytes) })),
      level,
    });
    return new Uint8Array(out);
  } catch {
    return null;
  }
}

export async function inspectZipWithDesktop(bytes: Uint8Array): Promise<DesktopZipEntry[] | null> {
  if (!isTauriDesktop()) return null;
  try {
    const entries = await invokeTauri<Array<{ name: string; size: number; bytes: number[] }>>(
      'native_inspect_zip',
      { bytes: Array.from(bytes) },
    );
    return entries.map((e) => ({
      name: e.name,
      size: e.size,
      data: new Uint8Array(e.bytes),
    }));
  } catch {
    return null;
  }
}

export async function hashFileWithDesktop(
  input: Blob | Uint8Array,
): Promise<NativeHashDigest | null> {
  if (!isTauriDesktop()) return null;

  const SINGLE_BUFFER_CAP = 32 * 1024 * 1024;
  if (ArrayBuffer.isView(input)) {
    if (input.byteLength > 128 * 1024 * 1024) return null;
    try {
      const view = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
      return await invokeTauri<NativeHashDigest>('native_hash_bytes', {
        bytes: Array.from(view),
      });
    } catch {
      return null;
    }
  }

  if (input.size <= SINGLE_BUFFER_CAP) {
    try {
      const bytes = new Uint8Array(await input.arrayBuffer());
      return await invokeTauri<NativeHashDigest>('native_hash_bytes', {
        bytes: Array.from(bytes),
      });
    } catch {
      return null;
    }
  }

  const CHUNK_BYTES = 8 * 1024 * 1024;
  let sessionId: string | null = null;
  const inputExt = input instanceof File ? input.name.split('.').pop()?.toLowerCase() || 'bin' : 'bin';
  try {
    sessionId = await invokeTauri<string>('native_create_temp_session', { inputExt });
    let preferRaw = true;
    for (let offset = 0; offset < input.size; offset += CHUNK_BYTES) {
      const slice = input.slice(offset, Math.min(input.size, offset + CHUNK_BYTES));
      const chunkBytes = new Uint8Array(await slice.arrayBuffer());
      preferRaw = await appendTempChunkStreamed(sessionId, inputExt, chunkBytes, preferRaw);
    }
    return await invokeTauri<NativeHashDigest>('native_hash_temp_session', {
      sessionId,
      inputExt,
    });
  } catch {
    return null;
  } finally {
    if (sessionId) {
      await invokeTauri('native_cleanup_temp_session', { sessionId }).catch(() => undefined);
    }
  }
}

export async function runFfmpegWithDesktop(
  file: Blob,
  inputName: string,
  outputName: string,
  args: string[],
  outputMime: string,
  onProgress?: (percent: number) => void,
  extra?: RunDesktopFfmpegOptions,
): Promise<Blob | null> {
  const caps = await getDesktopCapabilities();
  if (!caps.isDesktop || !caps.hasFfmpeg) return null;

  const inputExt = inputName.split('.').pop()?.toLowerCase() || 'bin';
  const outputExt = outputName.split('.').pop()?.toLowerCase() || 'mp4';
  const mapArgToken = (arg: string) =>
    arg === inputName ? '{INPUT}' : arg === outputName ? '{OUTPUT}' : arg;
  const mappedArgs = args.map(mapArgToken);
  const mappedFallbackArgs = extra?.fallbackArgs?.map(mapArgToken) ?? null;

  // Stream in 8 MB binary slices so multi-GB (3GB+) files never hit 2GB ArrayBuffer limits
  const CHUNK_BYTES = 8 * 1024 * 1024;
  let sessionId: string | null = null;
  let unlistenProgress: (() => void) | null = null;

  try {
    sessionId = await invokeTauri<string>('native_create_temp_session', { inputExt });

    let preferRaw = true;
    for (let offset = 0; offset < file.size; offset += CHUNK_BYTES) {
      const slice = file.slice(offset, Math.min(file.size, offset + CHUNK_BYTES));
      const chunkBytes = new Uint8Array(await slice.arrayBuffer());
      preferRaw = await appendTempChunkStreamed(sessionId, inputExt, chunkBytes, preferRaw);
      if (onProgress && file.size > 0) {
        onProgress(Math.min(35, Math.round(((offset + chunkBytes.byteLength) / file.size) * 35)));
      }
    }

    if (onProgress) {
      try {
        const { listen } = await import('@tauri-apps/api/event');
        const activeSessionId = sessionId;
        unlistenProgress = await listen<{ sessionId: string; percent: number }>(
          'compactor://ffmpeg-progress',
          (event) => {
            if (event.payload?.sessionId === activeSessionId) {
              const pct = Math.max(0, Math.min(100, event.payload.percent));
              onProgress(35 + Math.round(pct * 0.5));
            }
          },
        );
      } catch {
        // Fallback to coarse stage updates if event listener is unavailable
      }
    }

    onProgress?.(40);
    const outputSize = await invokeTauri<number>('native_run_ffmpeg_session', {
      sessionId,
      inputExt,
      outputExt,
      args: mappedArgs,
      fallbackArgs: mappedFallbackArgs,
      durationSecs: extra?.durationSecs ?? null,
    });

    onProgress?.(85);
    const outputChunks: BlobPart[] = [];
    for (let offset = 0; offset < outputSize; offset += CHUNK_BYTES) {
      const len = Math.min(CHUNK_BYTES, outputSize - offset);
      const outBytes = await invokeTauri<ArrayBuffer | ArrayBufferView | number[]>(
        'native_read_temp_chunk',
        {
          sessionId,
          outputExt,
          offset,
          length: len,
        },
      );
      outputChunks.push(toUint8Array(outBytes) as BlobPart);
    }

    onProgress?.(100);
    return new Blob(outputChunks, { type: outputMime });
  } catch {
    return null;
  } finally {
    if (unlistenProgress) {
      unlistenProgress();
    }
    if (sessionId) {
      await invokeTauri('native_cleanup_temp_session', { sessionId }).catch(() => undefined);
    }
  }
}

function serializeDesktopImageOptions(options: DesktopImageOptions) {
  return {
    quality: Math.max(1, Math.min(100, Math.round(options.quality))),
    maxWidth: options.maxWidth ?? null,
    maxHeight: options.maxHeight ?? null,
    rotation: options.rotation ?? 0,
    flipH: Boolean(options.flipH),
    flipV: Boolean(options.flipV),
    grayscale: Boolean(options.grayscale),
    dpi: options.dpi ?? null,
    downsampleByDpi: Boolean(options.downsampleByDpi),
    format: options.format ?? 'preserve',
    cropLeftPct: options.cropLeftPct ?? null,
    cropTopPct: options.cropTopPct ?? null,
    cropWidthPct: options.cropWidthPct ?? null,
    cropHeightPct: options.cropHeightPct ?? null,
    scanFilter: options.scanFilter ?? null,
  };
}

export async function processImageWithDesktop(
  bytes: Uint8Array,
  options: DesktopImageOptions,
): Promise<DesktopImageResult | null> {
  if (!isTauriDesktop()) return null;
  try {
    const res = await invokeTauri<{
      bytes: number[];
      width: number;
      height: number;
      mime: string;
    }>('native_process_image', {
      bytes: Array.from(bytes),
      options: serializeDesktopImageOptions(options),
    });
    return {
      bytes: new Uint8Array(res.bytes),
      width: res.width,
      height: res.height,
      mime: res.mime,
    };
  } catch {
    return null;
  }
}

export async function processImageBatchWithDesktop(
  items: Array<{ bytes: Uint8Array; options: DesktopImageOptions }>,
): Promise<DesktopImageResult[] | null> {
  if (!isTauriDesktop() || items.length === 0) return null;
  try {
    const res = await invokeTauri<
      Array<{ bytes: number[]; width: number; height: number; mime: string }>
    >('native_process_images_batch', {
      items: items.map((item) => ({
        bytes: Array.from(item.bytes),
        options: serializeDesktopImageOptions(item.options),
      })),
    });
    return res.map((entry) => ({
      bytes: new Uint8Array(entry.bytes),
      width: entry.width,
      height: entry.height,
      mime: entry.mime,
    }));
  } catch {
    return null;
  }
}
