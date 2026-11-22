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
): Promise<{ blob: Blob; totalInputBytes: number; entryCount: number }> {
  if (files.length === 0) {
    throw new Error('Select at least one file to create a ZIP archive.');
  }

  const namedFiles = deduplicateFileNames(files);
  const entryBuffers: Array<{ name: string; bytes: Uint8Array }> = [];
  let totalInputBytes = 0;

  for (const { name, file } of namedFiles) {
    const buffer = await file.arrayBuffer();
    totalInputBytes += buffer.byteLength;
    entryBuffers.push({ name, bytes: new Uint8Array(buffer) });
  }

  const rustZip = await createZipWithRust(entryBuffers, level);
  if (rustZip) {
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
  return {
    blob: new Blob([copy.buffer], { type: 'application/zip' }),
    totalInputBytes,
    entryCount: namedFiles.length,
  };
}

export async function inspectZipArchive(input: File | Uint8Array): Promise<ZipEntryInfo[]> {
  const bytes = ArrayBuffer.isView(input)
    ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
    : new Uint8Array(await input.arrayBuffer());

  const rustEntries = await inspectZipWithRust(bytes);
  if (rustEntries) {
    return rustEntries
      .map((entry) => ({
        name: sanitizeArchiveEntryPath(entry.name),
        size: entry.size,
        data: entry.data,
      }))
      .filter((entry) => entry.name.length > 0);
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

export async function computeFileHashes(input: File | Blob | Uint8Array, fileName = 'file'): Promise<FileHashDigest> {
  const name = !ArrayBuffer.isView(input) && input instanceof File && input.name ? input.name : fileName;

  // Prefer streaming constant-memory Rust/Desktop single-pass multi-hash engine first
  const rustDigests = await computeFileHashesWithRust(input);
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
  } else {
    arrayBuffer = await input.arrayBuffer();
    size = input.size;
  }

  const [sha256Buf, sha1Buf, sha512Buf] = await Promise.all([
    subtle.digest('SHA-256', arrayBuffer),
    subtle.digest('SHA-1', arrayBuffer),
    subtle.digest('SHA-512', arrayBuffer),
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
