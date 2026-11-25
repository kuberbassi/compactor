import { unzipSync, zip } from 'fflate';
import {
  computeFileHashesWithRust,
  createZipWithRust,
  inspectZipWithRust,
} from './rustCore';

export interface ZipEntryInfo {
  name: string;
  size: number;
  data: Uint8Array;
}

export interface FileHashDigest {
  sha256: string;
  sha1: string;
  sha512: string;
  size: number;
  name: string;
}

export type ZipCompressionLevel = 0 | 1 | 6 | 9;

export interface ArchiveHashProgress {
  percent: number;
  processedBytes?: number;
  totalBytes?: number;
  detail?: string;
}

const yieldToFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

async function readBlobWithProgress(
  blob: Blob,
  startPct: number,
  endPct: number,
  detail: string,
  onProgress?: (progress: ArchiveHashProgress) => void,
): Promise<Uint8Array> {
  const CHUNK_BYTES = 4 * 1024 * 1024;
  if (blob.size <= CHUNK_BYTES) {
    onProgress?.({ percent: startPct, processedBytes: 0, totalBytes: blob.size, detail });
    const out = new Uint8Array(await blob.arrayBuffer());
    onProgress?.({ percent: endPct, processedBytes: blob.size, totalBytes: blob.size, detail });
    return out;
  }

  const out = new Uint8Array(blob.size);
  let lastYield = typeof performance !== 'undefined' ? performance.now() : 0;
  for (let offset = 0; offset < blob.size; offset += CHUNK_BYTES) {
    const end = Math.min(blob.size, offset + CHUNK_BYTES);
    const slice = new Uint8Array(await blob.slice(offset, end).arrayBuffer());
    out.set(slice, offset);
    const ratio = blob.size > 0 ? end / blob.size : 1;
    onProgress?.({
      percent: Math.round(startPct + ratio * (endPct - startPct)),
      processedBytes: end,
      totalBytes: blob.size,
      detail,
    });
    if (typeof performance !== 'undefined' && performance.now() - lastYield >= 16) {
      await yieldToFrame();
      lastYield = performance.now();
    }
  }
  return out;
}

/**
 * Strip leading slashes and parent-directory traversal segments so extracted
 * entries cannot escape or produce misleading paths.
 */
export function sanitizeArchiveEntryPath(rawPath: string): string {
  const normalized = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const safeParts = normalized
    .split('/')
    .filter((segment) => segment.length > 0 && segment !== '.' && segment !== '..');
  return safeParts.join('/');
}

function deduplicateFileNames(files: File[]): Array<{ name: string; file: File }> {
  const usedNames = new Map<string, number>();
  return files.map((file) => {
    const baseName = sanitizeArchiveEntryPath(file.name) || 'file';
    const count = usedNames.get(baseName) ?? 0;
    usedNames.set(baseName, count + 1);
    if (count === 0) {
      return { name: baseName, file };
    }
    const dotIdx = baseName.lastIndexOf('.');
    const uniqueName =
      dotIdx > 0
        ? `${baseName.slice(0, dotIdx)} (${count})${baseName.slice(dotIdx)}`
        : `${baseName} (${count})`;
    return { name: uniqueName, file };
  });
}

export async function createZipArchive(
  files: File[],
  level: ZipCompressionLevel = 6,
  onProgress?: (progress: ArchiveHashProgress) => void,
): Promise<{ blob: Blob; totalInputBytes: number; entryCount: number }> {
  if (files.length === 0) {
    throw new Error('Select at least one file to create a ZIP archive.');
  }

  const namedFiles = deduplicateFileNames(files);
  const entryBuffers: Array<{ name: string; bytes: Uint8Array }> = [];
  const totalExpectedBytes = files.reduce((sum, file) => sum + file.size, 0);
  let totalInputBytes = 0;
  let lastYield = typeof performance !== 'undefined' ? performance.now() : 0;

  for (let i = 0; i < namedFiles.length; i += 1) {
    const { name, file } = namedFiles[i];
    const ratio = totalExpectedBytes > 0 ? totalInputBytes / totalExpectedBytes : i / namedFiles.length;
    onProgress?.({
      percent: Math.max(4, Math.min(58, Math.round(ratio * 58))),
      processedBytes: totalInputBytes,
      totalBytes: totalExpectedBytes,
      detail: `Reading ${i + 1}/${namedFiles.length}: ${name}`,
    });
    const buffer = await file.arrayBuffer();
    totalInputBytes += buffer.byteLength;
    entryBuffers.push({ name, bytes: new Uint8Array(buffer) });
    if (totalExpectedBytes > 4 * 1024 * 1024 && typeof performance !== 'undefined' && performance.now() - lastYield >= 16) {
      await yieldToFrame();
      lastYield = performance.now();
    }
  }

  onProgress?.({
    percent: 65,
    processedBytes: totalInputBytes,
    totalBytes: totalInputBytes,
    detail: `Deflating ${namedFiles.length} ${namedFiles.length === 1 ? 'entry' : 'entries'} (Level ${level})...`,
  });
  if (totalInputBytes > 2 * 1024 * 1024) {
    await yieldToFrame();
  }

  const rustZip = await createZipWithRust(entryBuffers, level);
  if (rustZip) {
    onProgress?.({
      percent: 100,
      processedBytes: totalInputBytes,
      totalBytes: totalInputBytes,
      detail: 'ZIP archive ready',
    });
    return {
      blob: rustZip,
      totalInputBytes,
      entryCount: namedFiles.length,
    };
  }

  const inputMap: Record<string, [Uint8Array, { level: ZipCompressionLevel }]> = {};
  for (const entry of entryBuffers) {
    inputMap[entry.name] = [entry.bytes, { level }];
  }

  onProgress?.({
    percent: 80,
    processedBytes: totalInputBytes,
    totalBytes: totalInputBytes,
    detail: `Compressing ZIP stream (Level ${level})...`,
  });

  const zipped = await new Promise<Uint8Array>((resolve, reject) => {
    zip(inputMap, (err, data) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(data);
    });
  });

  const copy = new Uint8Array(zipped.byteLength);
  copy.set(zipped);
  onProgress?.({
    percent: 100,
    processedBytes: totalInputBytes,
    totalBytes: totalInputBytes,
    detail: 'ZIP archive ready',
  });
  return {
    blob: new Blob([copy.buffer], { type: 'application/zip' }),
    totalInputBytes,
    entryCount: namedFiles.length,
  };
}

export async function inspectZipArchive(
  input: File | Uint8Array,
  onProgress?: (progress: ArchiveHashProgress) => void,
): Promise<ZipEntryInfo[]> {
  const bytes = ArrayBuffer.isView(input)
    ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
    : await readBlobWithProgress(input, 8, 55, 'Reading ZIP archive...', onProgress);

  const totalBytes = bytes.byteLength;
  onProgress?.({
    percent: 65,
    processedBytes: totalBytes,
    totalBytes,
    detail: 'Decoding ZIP central directory...',
  });
  if (totalBytes > 2 * 1024 * 1024) {
    await yieldToFrame();
  }

  const rustEntries = await inspectZipWithRust(bytes);
  if (rustEntries) {
    const cleaned = rustEntries
      .map((entry) => ({
        name: sanitizeArchiveEntryPath(entry.name),
        size: entry.size,
        data: entry.data,
      }))
      .filter((entry) => entry.name.length > 0);
    onProgress?.({
      percent: 100,
      processedBytes: totalBytes,
      totalBytes,
      detail: `${cleaned.length} entries unpacked`,
    });
    return cleaned;
  }

  const rawEntries = unzipSync(bytes);
  const entries: ZipEntryInfo[] = [];

  for (const [rawName, data] of Object.entries(rawEntries)) {
    if (rawName.endsWith('/') && data.byteLength === 0) {
      continue;
    }
    const safeName = sanitizeArchiveEntryPath(rawName);
    if (!safeName) continue;
    entries.push({
      name: safeName,
      size: data.byteLength,
      data,
    });
  }

  onProgress?.({
    percent: 100,
    processedBytes: totalBytes,
    totalBytes,
    detail: `${entries.length} entries unpacked`,
  });
  return entries;
}

function bufferToHex(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export async function computeFileHashes(
  input: File | Blob | Uint8Array,
  fileName = 'file',
  onProgress?: (progress: ArchiveHashProgress) => void,
): Promise<FileHashDigest> {
  const name = !ArrayBuffer.isView(input) && input instanceof File && input.name ? input.name : fileName;

  // Prefer streaming constant-memory Rust/Desktop single-pass multi-hash engine first
  const rustDigests = await computeFileHashesWithRust(input, onProgress);
  if (rustDigests) {
    return {
      sha256: rustDigests.sha256,
      sha1: rustDigests.sha1,
      sha512: rustDigests.sha512,
      size: rustDigests.size,
      name,
    };
  }

  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto API is not available in this environment.');
  }

  let arrayBuffer: ArrayBuffer;
  let size: number;

  if (ArrayBuffer.isView(input)) {
    const view = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    const copy = new Uint8Array(view.byteLength);
    copy.set(view);
    arrayBuffer = copy.buffer;
    size = view.byteLength;
    onProgress?.({ percent: 55, processedBytes: size, totalBytes: size, detail: 'Digesting memory buffer...' });
  } else {
    const bytes = await readBlobWithProgress(input, 5, 60, 'Reading file stream for Web Crypto...', onProgress);
    arrayBuffer = bytes.buffer as ArrayBuffer;
    size = input.size;
    onProgress?.({ percent: 62, processedBytes: size, totalBytes: size, detail: 'Computing SHA-256 · SHA-1 · SHA-512...' });
    if (size > 2 * 1024 * 1024) {
      await yieldToFrame();
    }
  }

  let finishedDigests = 0;
  const trackDigest = <T,>(promise: Promise<T>, label: string) =>
    promise.then((res) => {
      finishedDigests += 1;
      onProgress?.({
        percent: finishedDigests === 1 ? 75 : finishedDigests === 2 ? 88 : 100,
        processedBytes: size,
        totalBytes: size,
        detail: `${label} complete`,
      });
      return res;
    });

  const [sha256Buf, sha1Buf, sha512Buf] = await Promise.all([
    trackDigest(subtle.digest('SHA-256', arrayBuffer), 'SHA-256'),
    trackDigest(subtle.digest('SHA-1', arrayBuffer), 'SHA-1'),
    trackDigest(subtle.digest('SHA-512', arrayBuffer), 'SHA-512'),
  ]);

  return {
    sha256: bufferToHex(sha256Buf),
    sha1: bufferToHex(sha1Buf),
    sha512: bufferToHex(sha512Buf),
    size,
    name,
  };
}

export function normalizeHashInput(raw: string): string {
  return raw
    .trim()
    .replace(/^(sha256|sha-256|sha1|sha-1|sha512|sha-512)\s*[:=]\s*/i, '')
    .replace(/\s+/g, '')
    .toLowerCase();
}

export function verifyHashMatch(
  digests: Pick<FileHashDigest, 'sha256' | 'sha1' | 'sha512'>,
  expectedInput: string,
): { status: 'empty' | 'match' | 'mismatch'; algorithm?: 'SHA-256' | 'SHA-1' | 'SHA-512'; normalizedExpected: string } {
  const normalizedExpected = normalizeHashInput(expectedInput);
  if (!normalizedExpected) {
    return { status: 'empty', normalizedExpected: '' };
  }

  if (normalizedExpected === digests.sha256) {
    return { status: 'match', algorithm: 'SHA-256', normalizedExpected };
  }
  if (normalizedExpected === digests.sha1) {
    return { status: 'match', algorithm: 'SHA-1', normalizedExpected };
  }
  if (normalizedExpected === digests.sha512) {
    return { status: 'match', algorithm: 'SHA-512', normalizedExpected };
  }

  return { status: 'mismatch', normalizedExpected };
}
