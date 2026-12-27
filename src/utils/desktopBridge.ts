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
  signal?: AbortSignal;
  directSaveDefaultName?: string;
}

export interface DesktopFfmpegOutput {
  blob?: Blob;
  savedFilePath?: string;
  outputSize: number;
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

async function invokeTauriRawBytes(
  command: string,
  payload: Uint8Array,
  headers: Record<string, string>,
): Promise<Uint8Array> {
  const { invoke } = await import('@tauri-apps/api/core');
  const res = await invoke<ArrayBuffer | ArrayBufferView | number[]>(command, payload, { headers });
  return toUint8Array(res);
}

const MIME_FROM_CODE: Record<number, string> = {
  0: 'image/jpeg',
  1: 'image/png',
  2: 'image/webp',
};

function packBatchImagePayload(
  items: Array<{ bytes: Uint8Array; options: DesktopImageOptions }>,
): Uint8Array {
  const encoder = new TextEncoder();
  const encodedOpts = items.map((item) =>
    encoder.encode(JSON.stringify(serializeDesktopImageOptions(item.options))),
  );
  let totalBytes = 4;
  for (let i = 0; i < items.length; i++) {
    totalBytes += 8 + encodedOpts[i].byteLength + items[i].bytes.byteLength;
  }
  const out = new Uint8Array(totalBytes);
  const view = new DataView(out.buffer);
  view.setUint32(0, items.length, true);
  let cursor = 4;
  for (let i = 0; i < items.length; i++) {
    const optBytes = encodedOpts[i];
    const imgBytes = items[i].bytes;
    view.setUint32(cursor, optBytes.byteLength, true);
    cursor += 4;
    out.set(optBytes, cursor);
    cursor += optBytes.byteLength;
    view.setUint32(cursor, imgBytes.byteLength, true);
    cursor += 4;
    out.set(imgBytes, cursor);
    cursor += imgBytes.byteLength;
  }
  return out;
}

function packZipEntriesPayload(
  entries: Array<{ name: string; bytes: Uint8Array }>,
): Uint8Array {
  const encoder = new TextEncoder();
  const encodedNames = entries.map((e) => encoder.encode(e.name));
  let totalBytes = 4;
  for (let i = 0; i < entries.length; i++) {
    totalBytes += 8 + encodedNames[i].byteLength + entries[i].bytes.byteLength;
  }
  const out = new Uint8Array(totalBytes);
  const view = new DataView(out.buffer);
  view.setUint32(0, entries.length, true);
  let cursor = 4;
  for (let i = 0; i < entries.length; i++) {
    const nameBytes = encodedNames[i];
    const dataBytes = entries[i].bytes;
    view.setUint32(cursor, nameBytes.byteLength, true);
    cursor += 4;
    out.set(nameBytes, cursor);
    cursor += nameBytes.byteLength;
    view.setUint32(cursor, dataBytes.byteLength, true);
    cursor += 4;
    out.set(dataBytes, cursor);
    cursor += dataBytes.byteLength;
  }
  return out;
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

export function getGpuScaleFilterForEncoder(encoderName: string, scale: string): string | null {
  if (!scale || scale === 'no-scale') return null;
  if (!/^\d+:\d+$/.test(scale)) return null;
  if (encoderName.endsWith('_nvenc')) return `scale_cuda=${scale}`;
  if (encoderName.endsWith('_qsv')) return `scale_qsv=${scale}`;
  if (encoderName.endsWith('_videotoolbox')) return `scale_vt=${scale}`;
  return null;
}

/**
 * Selects the fastest available local GPU video encoder from native FFmpeg probe results
 * and pairs it with a multi-threaded CPU (`libx264` / `libvpx-vp9`) fallback plan for driver resilience.
 */
export function buildHardwareVideoEncoderArgs(
  caps: DesktopCapabilities,
  options: {
    format: string;
    crf: number;
    preset?: string;
    videoBitrateKbps?: number;
    targetVideoBitrateKbps?: number;
  },
): HardwareVideoEncoderPlan {
  const crf = Math.max(16, Math.min(42, Math.round(options.crf)));
  const preset = options.preset || 'veryfast';
  const targetKbps = options.targetVideoBitrateKbps
    ? Math.max(80, Math.round(options.targetVideoBitrateKbps))
    : undefined;
  const encoders = caps.hwVideoEncoders ?? [];

  if (options.format === 'webm') {
    const kbps = targetKbps ?? Math.max(150, Math.round(options.videoBitrateKbps ?? 1200));
    const vp9CpuArgs = [
      '-threads', '0',
      '-vcodec', 'libvpx-vp9',
      '-crf', String(crf),
      '-b:v', `${kbps}k`,
      ...(targetKbps ? ['-maxrate', `${targetKbps}k`, '-bufsize', `${targetKbps * 2}k`] : []),
      '-cpu-used', '4',
      '-row-mt', '1',
      '-tile-columns', '2',
      '-pix_fmt', 'yuv420p',
    ];
    if (encoders.includes('vp9_qsv')) {
      return {
        videoArgs: [
          '-threads', '0',
          '-vcodec', 'vp9_qsv',
          '-global_quality', String(crf),
          '-preset', 'faster',
          '-lookahead', '0',
          '-pix_fmt', 'nv12',
        ],
        fallbackVideoArgs: vp9CpuArgs,
        encoderName: 'vp9_qsv',
      };
    }
    return {
      videoArgs: vp9CpuArgs,
      fallbackVideoArgs: vp9CpuArgs,
      encoderName: 'libvpx-vp9',
    };
  }

  const faststart = options.format === 'mp4' ? ['-movflags', '+faststart'] : [];
  const rateControlCpu = targetKbps
    ? ['-b:v', `${targetKbps}k`, '-maxrate', `${targetKbps}k`, '-bufsize', `${targetKbps * 2}k`]
    : ['-crf', String(crf)];

  const cpuFallback = [
    '-threads', '0',
    '-vcodec', 'libx264',
    ...rateControlCpu,
    '-preset', preset,
    '-pix_fmt', 'yuv420p',
    ...faststart,
  ];

  if (encoders.includes('h264_nvenc')) {
    const nvencRate = targetKbps
      ? ['-rc', 'vbr', '-b:v', `${targetKbps}k`, '-maxrate', `${targetKbps}k`, '-bufsize', `${targetKbps * 2}k`]
      : ['-rc', 'vbr', '-cq', String(crf), '-b:v', '0'];
    const nvencPreset = preset === 'ultrafast' ? 'p1' : preset === 'veryfast' || preset === 'fast' ? 'p3' : 'p4';
    return {
      videoArgs: [
        '-threads', '0',
        '-vcodec', 'h264_nvenc',
        '-preset', nvencPreset,
        '-tune', 'hq',
        '-spatial-aq', '1',
        '-bf', '2',
        ...nvencRate,
        '-pix_fmt', 'yuv420p',
        ...faststart,
      ],
      fallbackVideoArgs: cpuFallback,
      encoderName: 'h264_nvenc',
    };
  }

  if (encoders.includes('h264_videotoolbox')) {
    const vtRate = targetKbps
      ? ['-b:v', `${targetKbps}k`]
      : ['-q:v', String(Math.max(35, Math.min(85, 105 - crf * 2)))];
    return {
      videoArgs: [
        '-threads', '0',
        '-vcodec', 'h264_videotoolbox',
        '-realtime', 'true',
        ...vtRate,
        '-pix_fmt', 'yuv420p',
        ...faststart,
      ],
      fallbackVideoArgs: cpuFallback,
      encoderName: 'h264_videotoolbox',
    };
  }

  if (encoders.includes('h264_qsv')) {
    const qsvRate = targetKbps
      ? ['-b:v', `${targetKbps}k`, '-maxrate', `${targetKbps}k`, '-bufsize', `${targetKbps * 2}k`]
      : ['-global_quality', String(crf)];
    return {
      videoArgs: [
        '-threads', '0',
        '-vcodec', 'h264_qsv',
        ...qsvRate,
        '-preset', 'faster',
        '-async_depth', '4',
        '-lookahead', '0',
        '-pix_fmt', 'nv12',
        ...faststart,
      ],
      fallbackVideoArgs: cpuFallback,
      encoderName: 'h264_qsv',
    };
  }

  if (encoders.includes('h264_amf')) {
    const amfRate = targetKbps
      ? ['-rc', 'vbr_peak', '-b:v', `${targetKbps}k`, '-maxrate', `${targetKbps}k`, '-bufsize', `${targetKbps * 2}k`]
      : ['-rc', 'cqp', '-qp_i', String(crf), '-qp_p', String(crf)];
    const amfQuality = preset === 'ultrafast' || preset === 'veryfast' || preset === 'fast' ? 'speed' : 'balanced';
    return {
      videoArgs: [
        '-threads', '0',
        '-vcodec', 'h264_amf',
        ...amfRate,
        '-quality', amfQuality,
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
    const rawBytes = new Uint8Array(await file.arrayBuffer());
    const out = await invokeTauriRawBytes('native_convert_office_to_pdf_raw', rawBytes, {
      'x-extension': extension,
    });
    return new Blob([new Uint8Array(out)], { type: 'application/pdf' });
  } catch {
    return null;
  }
}

export async function convertPdfToDocxWithDesktop(file: File): Promise<Blob | null> {
  const caps = await getDesktopCapabilities();
  if (!caps.isDesktop || !caps.hasLibreOffice) return null;

  try {
    const rawBytes = new Uint8Array(await file.arrayBuffer());
    const out = await invokeTauriRawBytes('native_convert_pdf_to_docx_raw', rawBytes, {});
    return new Blob([new Uint8Array(out)], {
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
    return await invokeTauriRawBytes('native_compress_pdf_raw', bytes, {
      'x-remove-metadata': removeMetadata ? 'true' : 'false',
    });
  } catch {
    return null;
  }
}

export function getDroppedSourceKey(file: Blob | Uint8Array): string | null {
  if (typeof File !== 'undefined' && file instanceof File && file.name) {
    return `${file.name.toLowerCase()}:${file.size}`;
  }
  return null;
}

async function resolveDroppedSourceKeyForBlob(file: Blob | Uint8Array): Promise<string | null> {
  const key = getDroppedSourceKey(file);
  if (!key) return null;
  try {
    const exists = await invokeTauri<boolean>('native_has_dropped_source', { sourceKey: key });
    return exists ? key : null;
  } catch {
    return null;
  }
}

function packPdfMergePayload(files: Uint8Array[]): Uint8Array {
  let totalBytes = 4;
  for (const f of files) {
    totalBytes += 4 + f.byteLength;
  }
  const out = new Uint8Array(totalBytes);
  const view = new DataView(out.buffer);
  view.setUint32(0, files.length, true);
  let cursor = 4;
  for (const f of files) {
    view.setUint32(cursor, f.byteLength, true);
    cursor += 4;
    out.set(f, cursor);
    cursor += f.byteLength;
  }
  return out;
}

export async function mergePdfsWithDesktop(files: Uint8Array[]): Promise<Uint8Array | null> {
  if (!isTauriDesktop() || files.length === 0) return null;
  try {
    const packed = packPdfMergePayload(files);
    return await invokeTauriRawBytes('native_merge_pdfs_raw', packed, {});
  } catch {
    try {
      const out = await invokeTauri<number[]>('native_merge_pdfs', {
        files: files.map((file) => Array.from(file)),
      });
      return new Uint8Array(out);
    } catch {
      return null;
    }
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
  inputSlot = 'input',
): Promise<boolean> {
  if (preferRaw) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('native_append_temp_chunk_raw', chunkBytes, {
        headers: {
          'x-session-id': sessionId,
          'x-input-ext': inputExt,
          'x-input-slot': inputSlot,
        },
      });
      return true;
    } catch {
      // Fallback to legacy JSON chunk command only when uploading default slot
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
    return await invokeTauriRawBytes('native_reorganize_pdf_raw', bytes, {
      'x-page-commands': JSON.stringify(commands),
    });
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
    return await invokeTauriRawBytes('native_rotate_all_pdf_pages_raw', bytes, {
      'x-degrees': String(Math.round(degrees)),
    });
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
    return await invokeTauriRawBytes('native_extract_pdf_pages_raw', bytes, {
      'x-indices': JSON.stringify(indicesZeroBased),
    });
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
    return await invokeTauriRawBytes('native_crop_pdf_margins_raw', bytes, {
      'x-margin-pct': String(marginPct),
    });
  } catch {
    return null;
  }
}

export async function pdfPageCountWithDesktop(bytes: Uint8Array): Promise<number | null> {
  if (!isTauriDesktop()) return null;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<number>('native_pdf_page_count_raw', bytes);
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
    const packed = packZipEntriesPayload(entries);
    return await invokeTauriRawBytes('native_create_zip_raw', packed, {
      'x-zip-level': String(Math.max(0, Math.min(9, Math.round(level)))),
    });
  } catch {
    return null;
  }
}

export async function inspectZipWithDesktop(bytes: Uint8Array): Promise<DesktopZipEntry[] | null> {
  if (!isTauriDesktop()) return null;
  try {
    const out = await invokeTauriRawBytes('native_inspect_zip_raw', bytes, {});
    if (out.byteLength < 4) return null;
    const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
    const decoder = new TextDecoder();
    const count = view.getUint32(0, true);
    let cursor = 4;
    const entries: DesktopZipEntry[] = [];
    for (let i = 0; i < count; i++) {
      if (cursor + 16 > out.byteLength) return null;
      const nameLen = view.getUint32(cursor, true);
      const lowSize = view.getUint32(cursor + 4, true);
      const highSize = view.getUint32(cursor + 8, true);
      const uncompressedSize = highSize * 2 ** 32 + lowSize;
      const dataLen = view.getUint32(cursor + 12, true);
      cursor += 16;
      if (cursor + nameLen + dataLen > out.byteLength) return null;
      const name = decoder.decode(out.subarray(cursor, cursor + nameLen));
      cursor += nameLen;
      const data = new Uint8Array(out.subarray(cursor, cursor + dataLen));
      cursor += dataLen;
      entries.push({ name, size: uncompressedSize, data });
    }
    return entries;
  } catch {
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
}

export async function hashFileWithDesktop(
  input: Blob | Uint8Array,
  onProgress?: (progress: { percent: number; processedBytes?: number; totalBytes?: number; detail?: string }) => void,
): Promise<NativeHashDigest | null> {
  if (!isTauriDesktop()) return null;

  if (!ArrayBuffer.isView(input)) {
    const droppedKey = await resolveDroppedSourceKeyForBlob(input);
    if (droppedKey) {
      try {
        onProgress?.({ percent: 45, processedBytes: 0, totalBytes: input.size, detail: 'Hashing native file directly on disk...' });
        const digest = await invokeTauri<NativeHashDigest>('native_hash_dropped_source', {
          sourceKey: droppedKey,
        });
        onProgress?.({ percent: 100, processedBytes: input.size, totalBytes: input.size, detail: 'Digests ready' });
        return digest;
      } catch {
        // Fall through to streamed hash if source moved or key mismatched
      }
    }
  }

  const SINGLE_BUFFER_CAP = 64 * 1024 * 1024;
  if (ArrayBuffer.isView(input)) {
    if (input.byteLength > 256 * 1024 * 1024) return null;
    try {
      onProgress?.({ percent: 35, processedBytes: 0, totalBytes: input.byteLength, detail: 'Computing native hashes...' });
      const view = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
      const { invoke } = await import('@tauri-apps/api/core');
      const digest = await invoke<NativeHashDigest>('native_hash_bytes_raw', view);
      onProgress?.({ percent: 100, processedBytes: input.byteLength, totalBytes: input.byteLength, detail: 'Digests ready' });
      return digest;
    } catch {
      return null;
    }
  }

  if (input.size <= SINGLE_BUFFER_CAP) {
    try {
      onProgress?.({ percent: 25, processedBytes: 0, totalBytes: input.size, detail: 'Reading file bytes...' });
      const bytes = new Uint8Array(await input.arrayBuffer());
      onProgress?.({ percent: 70, processedBytes: input.size, totalBytes: input.size, detail: 'Computing native hashes...' });
      const { invoke } = await import('@tauri-apps/api/core');
      const digest = await invoke<NativeHashDigest>('native_hash_bytes_raw', bytes);
      onProgress?.({ percent: 100, processedBytes: input.size, totalBytes: input.size, detail: 'Digests ready' });
      return digest;
    } catch {
      return null;
    }
  }

  const CHUNK_BYTES = 24 * 1024 * 1024;
  let sessionId: string | null = null;
  const inputExt = input instanceof File ? input.name.split('.').pop()?.toLowerCase() || 'bin' : 'bin';
  try {
    sessionId = await invokeTauri<string>('native_create_temp_session', { inputExt });
    let preferRaw = true;
    for (let offset = 0; offset < input.size; offset += CHUNK_BYTES) {
      const slice = input.slice(offset, Math.min(input.size, offset + CHUNK_BYTES));
      const chunkBytes = new Uint8Array(await slice.arrayBuffer());
      preferRaw = await appendTempChunkStreamed(sessionId, inputExt, chunkBytes, preferRaw);
      const processed = Math.min(input.size, offset + chunkBytes.byteLength);
      onProgress?.({
        percent: input.size > 0 ? Math.min(82, Math.round((processed / input.size) * 82)) : 82,
        processedBytes: processed,
        totalBytes: input.size,
        detail: 'Streaming file to native hash engine...',
      });
    }
    onProgress?.({ percent: 88, processedBytes: input.size, totalBytes: input.size, detail: 'Finalizing SHA digests...' });
    const digest = await invokeTauri<NativeHashDigest>('native_hash_temp_session', {
      sessionId,
      inputExt,
    });
    onProgress?.({ percent: 100, processedBytes: input.size, totalBytes: input.size, detail: 'Digests ready' });
    return digest;
  } catch {
    return null;
  } finally {
    if (sessionId) {
      await invokeTauri('native_cleanup_temp_session', { sessionId }).catch(() => undefined);
    }
  }
}

const FF_CHUNK_BYTES = 24 * 1024 * 1024;
const DIRECT_SAVE_THRESHOLD_BYTES = 450 * 1024 * 1024;

async function subscribeFfmpegProgress(
  sessionId: string,
  basePercent: number,
  scaleFactor: number,
  onProgress?: (percent: number) => void,
): Promise<(() => void) | null> {
  if (!onProgress) return null;
  try {
    const { listen } = await import('@tauri-apps/api/event');
    return await listen<{ sessionId: string; percent: number }>(
      'compactor://ffmpeg-progress',
      (event) => {
        if (event.payload?.sessionId === sessionId) {
          const pct = Math.max(0, Math.min(100, event.payload.percent));
          onProgress(basePercent + Math.round(pct * scaleFactor));
        }
      },
    );
  } catch {
    return null;
  }
}

async function readFfmpegOutputBlob(
  sessionId: string,
  outputExt: string,
  outputSize: number,
  outputMime: string,
): Promise<Blob> {
  const outputChunks: BlobPart[] = [];
  for (let offset = 0; offset < outputSize; offset += FF_CHUNK_BYTES) {
    const len = Math.min(FF_CHUNK_BYTES, outputSize - offset);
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
  return new Blob(outputChunks, { type: outputMime });
}

async function executeDesktopFfmpegSession(
  file: Blob,
  inputExt: string,
  outputExt: string,
  outputMime: string,
  options: {
    onProgress?: (percent: number) => void;
    signal?: AbortSignal;
    directSaveDefaultName?: string;
    runCommand: (ctx: {
      caps: DesktopCapabilities;
      sessionId: string;
      sourceKey: string | null;
    }) => Promise<number>;
  },
): Promise<DesktopFfmpegOutput | null> {
  const caps = await getDesktopCapabilities();
  if (!caps.isDesktop || !caps.hasFfmpeg) return null;

  let sessionId: string | null = null;
  let unlistenProgress: (() => void) | null = null;
  let onAbort: (() => void) | null = null;

  try {
    if (options.signal?.aborted) {
      throw new Error('Processing cancelled by user.');
    }
    sessionId = await invokeTauri<string>('native_create_temp_session', { inputExt });
    if (options.signal) {
      const sid = sessionId;
      onAbort = () => {
        void invokeTauri('native_cancel_session', { sessionId: sid }).catch(() => undefined);
      };
      options.signal.addEventListener('abort', onAbort, { once: true });
    }

    const sourceKey = await resolveDroppedSourceKeyForBlob(file);
    if (!sourceKey) {
      let preferRaw = true;
      for (let offset = 0; offset < file.size; offset += FF_CHUNK_BYTES) {
        if (options.signal?.aborted) {
          throw new Error('Processing cancelled by user.');
        }
        const slice = file.slice(offset, Math.min(file.size, offset + FF_CHUNK_BYTES));
        const chunkBytes = new Uint8Array(await slice.arrayBuffer());
        preferRaw = await appendTempChunkStreamed(sessionId, inputExt, chunkBytes, preferRaw);
        if (options.onProgress && file.size > 0) {
          options.onProgress(Math.min(35, Math.round(((offset + chunkBytes.byteLength) / file.size) * 35)));
        }
      }
    } else {
      options.onProgress?.(35);
    }

    unlistenProgress = await subscribeFfmpegProgress(sessionId, 35, 0.5, options.onProgress);
    options.onProgress?.(40);
    const outputSize = await options.runCommand({ caps, sessionId, sourceKey });
    options.onProgress?.(85);

    const shouldDirectSave =
      Boolean(options.directSaveDefaultName) || outputSize > DIRECT_SAVE_THRESHOLD_BYTES;
    if (shouldDirectSave) {
      const defaultName =
        options.directSaveDefaultName ||
        (file instanceof File && file.name
          ? `${file.name.replace(/\.[^.]+$/, '')}_optimized.${outputExt}`
          : `compactor_export.${outputExt}`);
      const savedPath = await invokeTauri<string | null>('native_save_session_output_with_dialog', {
        sessionId,
        outputExt,
        defaultName,
      });
      if (savedPath) {
        options.onProgress?.(100);
        return { savedFilePath: savedPath, outputSize };
      }
      if (outputSize > DIRECT_SAVE_THRESHOLD_BYTES) {
        throw new Error('Direct disk save was cancelled (file exceeds safe in-memory preview size).');
      }
    }

    const blob = await readFfmpegOutputBlob(sessionId, outputExt, outputSize, outputMime);
    options.onProgress?.(100);
    return { blob, outputSize };
  } catch (err) {
    if (options.signal?.aborted || (err instanceof Error && err.message.includes('Direct disk save was cancelled'))) {
      throw err instanceof Error ? err : new Error('Processing cancelled by user.');
    }
    return null;
  } finally {
    if (onAbort && options.signal) {
      options.signal.removeEventListener('abort', onAbort);
    }
    if (unlistenProgress) {
      unlistenProgress();
    }
    if (sessionId) {
      await invokeTauri('native_cleanup_temp_session', { sessionId }).catch(() => undefined);
    }
  }
}

export async function runFfmpegDirectOrBlobWithDesktop(
  file: Blob,
  inputName: string,
  outputName: string,
  args: string[],
  outputMime: string,
  onProgress?: (percent: number) => void,
  extra?: RunDesktopFfmpegOptions,
): Promise<DesktopFfmpegOutput | null> {
  const inputExt = inputName.split('.').pop()?.toLowerCase() || 'bin';
  const outputExt = outputName.split('.').pop()?.toLowerCase() || 'mp4';
  const mapArgToken = (arg: string) =>
    arg === inputName ? '{INPUT}' : arg === outputName ? '{OUTPUT}' : arg;
  const mappedArgs = args.map(mapArgToken);
  const mappedFallbackArgs = extra?.fallbackArgs?.map(mapArgToken) ?? null;

  return executeDesktopFfmpegSession(file, inputExt, outputExt, outputMime, {
    onProgress,
    signal: extra?.signal,
    directSaveDefaultName: extra?.directSaveDefaultName,
    runCommand: async ({ caps, sessionId, sourceKey }) => {
      let durationSecs = extra?.durationSecs;
      if ((!durationSecs || durationSecs <= 0) && caps.hasFfprobe) {
        durationSecs = await invokeTauri<number>('native_probe_media_duration', {
          sessionId,
          inputExt,
          sourceKey,
        }).catch(() => undefined);
      }
      return invokeTauri<number>('native_run_ffmpeg_session', {
        sessionId,
        inputExt,
        outputExt,
        args: mappedArgs,
        fallbackArgs: mappedFallbackArgs,
        durationSecs: durationSecs ?? null,
        sourceKey,
      });
    },
  });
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
  const res = await runFfmpegDirectOrBlobWithDesktop(
    file,
    inputName,
    outputName,
    args,
    outputMime,
    onProgress,
    extra ? { ...extra, directSaveDefaultName: undefined } : undefined,
  );
  return res?.blob ?? null;
}

export async function probeMediaMetadataWithDesktop(
  file: Blob,
  inputExt: string,
  options?: { signal?: AbortSignal; onProgress?: (percent: number) => void },
): Promise<string | null> {
  const caps = await getDesktopCapabilities();
  if (!caps.isDesktop || !caps.hasFfprobe) return null;

  let sessionId: string | null = null;
  let onAbort: (() => void) | null = null;
  try {
    if (options?.signal?.aborted) {
      throw new DOMException('Metadata probe cancelled.', 'AbortError');
    }
    sessionId = await invokeTauri<string>('native_create_temp_session', { inputExt });
    if (options?.signal) {
      const sid = sessionId;
      onAbort = () => {
        void invokeTauri('native_cancel_session', { sessionId: sid }).catch(() => undefined);
      };
      options.signal.addEventListener('abort', onAbort, { once: true });
    }

    const sourceKey = await resolveDroppedSourceKeyForBlob(file);
    // Avoid copying multi-hundred-MB / multi-GB files across IPC just to probe container headers;
    // returning null lets readAnyMetadata fall back to extractBoundedMediaProbeBytes.
    if (!sourceKey && file.size > 64 * 1024 * 1024) {
      return null;
    }
    if (!sourceKey) {
      let preferRaw = true;
      for (let offset = 0; offset < file.size; offset += FF_CHUNK_BYTES) {
        if (options?.signal?.aborted) {
          throw new DOMException('Metadata probe cancelled.', 'AbortError');
        }
        const slice = file.slice(offset, Math.min(file.size, offset + FF_CHUNK_BYTES));
        const chunkBytes = new Uint8Array(await slice.arrayBuffer());
        preferRaw = await appendTempChunkStreamed(sessionId, inputExt, chunkBytes, preferRaw);
        if (options?.onProgress && file.size > 0) {
          options.onProgress(20 + Math.round(((offset + chunkBytes.byteLength) / file.size) * 35));
        }
      }
    } else {
      options?.onProgress?.(50);
    }

    return await invokeTauri<string>('native_probe_media_metadata', {
      sessionId,
      inputExt,
      sourceKey,
    });
  } catch (err) {
    if (options?.signal?.aborted) {
      throw new DOMException('Metadata probe cancelled.', 'AbortError');
    }
    console.warn('Native ffprobe metadata probe failed, falling back to WASM:', err);
    return null;
  } finally {
    if (onAbort && options?.signal) {
      options.signal.removeEventListener('abort', onAbort);
    }
    if (sessionId) {
      await invokeTauri('native_cleanup_temp_session', { sessionId }).catch(() => undefined);
    }
  }
}

export async function runFfmpegLosslessMultiCutDirectOrBlobWithDesktop(
  file: Blob,
  inputExt: string,
  outputExt: string,
  intervals: Array<{ start: number; end: number }>,
  outputMime: string,
  options: {
    removeAudio?: boolean;
    removeMetadata?: boolean;
    onProgress?: (percent: number) => void;
    signal?: AbortSignal;
    directSaveDefaultName?: string;
  } = {},
): Promise<DesktopFfmpegOutput | null> {
  if (intervals.length === 0) return null;
  return executeDesktopFfmpegSession(file, inputExt, outputExt, outputMime, {
    onProgress: options.onProgress,
    signal: options.signal,
    directSaveDefaultName: options.directSaveDefaultName,
    runCommand: async ({ sessionId, sourceKey }) =>
      invokeTauri<number>('native_lossless_multi_cut_session', {
        sessionId,
        inputExt,
        outputExt,
        intervals,
        removeAudio: Boolean(options.removeAudio),
        removeMetadata: Boolean(options.removeMetadata),
        sourceKey,
      }),
  });
}

export async function runFfmpegLosslessMultiCutWithDesktop(
  file: Blob,
  inputExt: string,
  outputExt: string,
  intervals: Array<{ start: number; end: number }>,
  outputMime: string,
  options: {
    removeAudio?: boolean;
    removeMetadata?: boolean;
    onProgress?: (percent: number) => void;
    signal?: AbortSignal;
  } = {},
): Promise<Blob | null> {
  const res = await runFfmpegLosslessMultiCutDirectOrBlobWithDesktop(
    file,
    inputExt,
    outputExt,
    intervals,
    outputMime,
    options,
  );
  return res?.blob ?? null;
}

export async function runFfmpegMultiInputWithDesktop(
  files: Blob[],
  inputNames: string[],
  outputName: string,
  args: string[],
  outputMime: string,
  onProgress?: (percent: number) => void,
  durationSecs?: number,
  signal?: AbortSignal,
): Promise<Blob | null> {
  const caps = await getDesktopCapabilities();
  if (!caps.isDesktop || !caps.hasFfmpeg || files.length === 0) return null;

  const firstExt = inputNames[0]?.split('.').pop()?.toLowerCase() || 'bin';
  const outputExt = outputName.split('.').pop()?.toLowerCase() || 'wav';
  const mappedArgs = args.map((token) => {
    if (token === outputName) return '{OUTPUT}';
    const idx = inputNames.indexOf(token);
    if (idx >= 0) return `{INPUT_${idx}}`;
    return token;
  });

  const CHUNK_BYTES = 24 * 1024 * 1024;
  let sessionId: string | null = null;
  let unlistenProgress: (() => void) | null = null;
  let onAbort: (() => void) | null = null;
  const totalBytes = files.reduce((sum, f) => sum + f.size, 0);

  try {
    if (signal?.aborted) {
      throw new Error('Processing cancelled by user.');
    }
    sessionId = await invokeTauri<string>('native_create_temp_session', { inputExt: firstExt });
    if (signal) {
      const sid = sessionId;
      onAbort = () => {
        void invokeTauri('native_cancel_session', { sessionId: sid }).catch(() => undefined);
      };
      signal.addEventListener('abort', onAbort, { once: true });
    }

    let uploadedBytes = 0;
    for (let idx = 0; idx < files.length; idx++) {
      if (signal?.aborted) {
        throw new Error('Processing cancelled by user.');
      }
      const file = files[idx];
      const ext = inputNames[idx]?.split('.').pop()?.toLowerCase() || 'bin';
      const slot = `input_${idx}`;
      if (file.size === 0) {
        await appendTempChunkStreamed(sessionId, ext, new Uint8Array(0), true, slot);
      } else {
        for (let offset = 0; offset < file.size; offset += CHUNK_BYTES) {
          const slice = file.slice(offset, Math.min(file.size, offset + CHUNK_BYTES));
          const chunkBytes = new Uint8Array(await slice.arrayBuffer());
          await appendTempChunkStreamed(sessionId, ext, chunkBytes, true, slot);
          uploadedBytes += chunkBytes.byteLength;
          if (onProgress && totalBytes > 0) {
            onProgress(Math.min(35, Math.round((uploadedBytes / totalBytes) * 35)));
          }
        }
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
        // Optional listener
      }
    }

    onProgress?.(40);
    const outputSize = await invokeTauri<number>('native_run_ffmpeg_session', {
      sessionId,
      inputExt: firstExt,
      outputExt,
      args: mappedArgs,
      fallbackArgs: null,
      durationSecs: durationSecs ?? null,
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
  } catch (err) {
    if (signal?.aborted) {
      throw err instanceof Error ? err : new Error('Processing cancelled by user.');
    }
    return null;
  } finally {
    if (onAbort && signal) {
      signal.removeEventListener('abort', onAbort);
    }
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
    const out = await invokeTauriRawBytes('native_process_image_raw', bytes, {
      'x-image-options': JSON.stringify(serializeDesktopImageOptions(options)),
    });
    if (out.byteLength < 9) return null;
    const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
    const width = view.getUint32(0, true);
    const height = view.getUint32(4, true);
    const mime = MIME_FROM_CODE[out[8]] ?? 'image/jpeg';
    return {
      bytes: out.subarray(9),
      width,
      height,
      mime,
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
    const packed = packBatchImagePayload(items);
    const out = await invokeTauriRawBytes('native_process_images_batch_raw', packed, {});
    if (out.byteLength < 4) return null;
    const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
    const count = view.getUint32(0, true);
    let cursor = 4;
    const results: DesktopImageResult[] = [];
    for (let i = 0; i < count; i++) {
      if (cursor + 13 > out.byteLength) return null;
      const width = view.getUint32(cursor, true);
      const height = view.getUint32(cursor + 4, true);
      const mime = MIME_FROM_CODE[out[cursor + 8]] ?? 'image/jpeg';
      const len = view.getUint32(cursor + 9, true);
      cursor += 13;
      if (cursor + len > out.byteLength) return null;
      results.push({
        bytes: out.subarray(cursor, cursor + len),
        width,
        height,
        mime,
      });
      cursor += len;
    }
    return results;
  } catch {
    return null;
  }
}
