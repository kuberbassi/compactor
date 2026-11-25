import piexif from 'piexifjs';
import { unzlibSync } from 'fflate';
import type { FriendlyMetadataValues } from './types';

export const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const METADATA_CHUNK_TYPES = new Set(['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME']);

// Ancillary header/palette chunks that must stay ahead of metadata / IDAT chunks per PNG spec
const PRE_METADATA_CHUNK_ORDER = new Set([
  'IHDR',
  'cHRM',
  'gAMA',
  'iCCP',
  'sBIT',
  'sRGB',
  'cICP',
  'mDCV',
  'cLLI',
  'PLTE',
  'bKGD',
  'hIST',
  'tRNS',
  'pHYs',
  'sPLT',
]);

export interface PngChunk {
  type: string;
  data: Uint8Array;
}

export interface PngTextChunkEntry {
  keyword: string;
  value: string;
  chunkType: 'tEXt' | 'iTXt' | 'zTXt';
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder('utf-8', { fatal: false });
const latin1Decoder = new TextDecoder('iso-8859-1');

export function isPngBytes(bytes: Uint8Array): boolean {
  if (bytes.byteLength < PNG_SIGNATURE.length) return false;
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return false;
  }
  return true;
}

export function crc32OfTypeAndData(type: string, data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < 4; i++) {
    crc = CRC32_TABLE[(crc ^ type.charCodeAt(i)) & 0xff] ^ (crc >>> 8);
  }
  for (let i = 0; i < data.length; i++) {
    crc = CRC32_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) >>> 0)
    | (bytes[offset + 1] << 16)
    | (bytes[offset + 2] << 8)
    | bytes[offset + 3]
  );
}

function writeUint32BE(target: Uint8Array, offset: number, value: number): void {
  target[offset] = (value >>> 24) & 0xff;
  target[offset + 1] = (value >>> 16) & 0xff;
  target[offset + 2] = (value >>> 8) & 0xff;
  target[offset + 3] = value & 0xff;
}

export function parsePngChunks(bytes: Uint8Array): PngChunk[] {
  if (!isPngBytes(bytes)) {
    throw new Error('Invalid PNG header signature.');
  }

  const chunks: PngChunk[] = [];
  let pos = PNG_SIGNATURE.length;

  while (pos + 12 <= bytes.length) {
    const length = readUint32BE(bytes, pos);
    const chunkEnd = pos + 12 + length;
    if (length > 0x7fffffff || chunkEnd > bytes.length) {
      throw new Error('Truncated or invalid PNG chunk length.');
    }

    const type = String.fromCharCode(
      bytes[pos + 4],
      bytes[pos + 5],
      bytes[pos + 6],
      bytes[pos + 7],
    );
    const data = bytes.slice(pos + 8, pos + 8 + length);
    chunks.push({ type, data });
    pos = chunkEnd;
    if (type === 'IEND') break;
  }

  if (chunks.length === 0 || chunks[0].type !== 'IHDR') {
    throw new Error('Malformed PNG: missing IHDR header chunk.');
  }
  return chunks;
}

export function serializePngChunks(chunks: PngChunk[]): Uint8Array {
  let totalBytes = PNG_SIGNATURE.length;
  for (const chunk of chunks) {
    totalBytes += 12 + chunk.data.byteLength;
  }

  const output = new Uint8Array(totalBytes);
  output.set(PNG_SIGNATURE, 0);

  let pos = PNG_SIGNATURE.length;
  for (const chunk of chunks) {
    if (chunk.type.length !== 4) {
      throw new Error(`Invalid PNG chunk type "${chunk.type}".`);
    }
    writeUint32BE(output, pos, chunk.data.byteLength);
    for (let i = 0; i < 4; i++) {
      output[pos + 4 + i] = chunk.type.charCodeAt(i) & 0xff;
    }
    output.set(chunk.data, pos + 8);
    const crc = crc32OfTypeAndData(chunk.type, chunk.data);
    writeUint32BE(output, pos + 8 + chunk.data.byteLength, crc);
    pos += 12 + chunk.data.byteLength;
  }

  return output;
}

function encodeLatin1(str: string): Uint8Array {
  const bytes = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    bytes[i] = str.charCodeAt(i) & 0xff;
  }
  return bytes;
}

function isPureLatin1(str: string): boolean {
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code > 0xff || code === 0) return false;
  }
  return true;
}

function createTextChunk(keyword: string, value: string): PngChunk {
  const safeValue = value.replaceAll('\0', '');
  const safeKeyword = keyword.replaceAll('\0', '').slice(0, 79);
  const kwBytes = encodeLatin1(safeKeyword);

  if (isPureLatin1(safeValue)) {
    const valBytes = encodeLatin1(safeValue);
    const data = new Uint8Array(kwBytes.length + 1 + valBytes.length);
    data.set(kwBytes, 0);
    data[kwBytes.length] = 0;
    data.set(valBytes, kwBytes.length + 1);
    return { type: 'tEXt', data };
  }

  // Use uncompressed iTXt for full UTF-8 fidelity outside Latin-1
  const valBytes = utf8Encoder.encode(safeValue);
  // keyword + \0 + compFlag(0) + compMethod(0) + langTag(\0) + translatedKw(\0) + text
  const data = new Uint8Array(kwBytes.length + 5 + valBytes.length);
  data.set(kwBytes, 0);
  data[kwBytes.length] = 0;
  data[kwBytes.length + 1] = 0;
  data[kwBytes.length + 2] = 0;
  data[kwBytes.length + 3] = 0;
  data[kwBytes.length + 4] = 0;
  data.set(valBytes, kwBytes.length + 5);
  return { type: 'iTXt', data };
}

function decodeTextChunk(chunk: PngChunk): PngTextChunkEntry | null {
  const { type, data } = chunk;
  const nullIdx = data.indexOf(0);
  if (nullIdx <= 0) return null;
  const keyword = latin1Decoder.decode(data.subarray(0, nullIdx)).trim();
  if (!keyword) return null;

  if (type === 'tEXt') {
    const value = latin1Decoder.decode(data.subarray(nullIdx + 1));
    return { keyword, value, chunkType: 'tEXt' };
  }

  if (type === 'zTXt') {
    if (nullIdx + 2 > data.length) return null;
    const compressionMethod = data[nullIdx + 1];
    if (compressionMethod !== 0) return null;
    try {
      const inflated = unzlibSync(data.subarray(nullIdx + 2));
      return { keyword, value: latin1Decoder.decode(inflated), chunkType: 'zTXt' };
    } catch {
      return null;
    }
  }

  if (type === 'iTXt') {
    if (nullIdx + 5 > data.length) return null;
    const compressionFlag = data[nullIdx + 1];
    const compressionMethod = data[nullIdx + 2];
    let p = nullIdx + 3;
    const langEnd = data.indexOf(0, p);
    if (langEnd < 0) return null;
    p = langEnd + 1;
    const transEnd = data.indexOf(0, p);
    if (transEnd < 0) return null;
    const payload = data.subarray(transEnd + 1);
    if (compressionFlag === 1) {
      if (compressionMethod !== 0) return null;
      try {
        const inflated = unzlibSync(payload);
        return { keyword, value: utf8Decoder.decode(inflated), chunkType: 'iTXt' };
      } catch {
        return null;
      }
    }
    return { keyword, value: utf8Decoder.decode(payload), chunkType: 'iTXt' };
  }

  return null;
}

export function readPngTextEntries(bytes: Uint8Array): PngTextChunkEntry[] {
  if (!isPngBytes(bytes)) return [];
  const entries: PngTextChunkEntry[] = [];
  let chunks: PngChunk[];
  try {
    chunks = parsePngChunks(bytes);
  } catch {
    return [];
  }

  for (const chunk of chunks) {
    if (chunk.type === 'tEXt' || chunk.type === 'iTXt' || chunk.type === 'zTXt') {
      const decoded = decodeTextChunk(chunk);
      if (decoded && decoded.value.trim()) {
        entries.push(decoded);
      }
    }
  }
  return entries;
}

function bytesToBinaryString(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function binaryStringToBytes(str: string): Uint8Array {
  const bytes = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    bytes[i] = str.charCodeAt(i) & 0xff;
  }
  return bytes;
}

function encodeUtf8ToBinaryString(value: string): string {
  return bytesToBinaryString(utf8Encoder.encode(value));
}

function formatExifDate(dateStr: string): string {
  try {
    const parsed = new Date(dateStr);
    if (!Number.isNaN(parsed.getTime())) {
      const pad = (n: number) => String(n).padStart(2, '0');
      return (
        `${parsed.getFullYear()}:${pad(parsed.getMonth() + 1)}:${pad(parsed.getDate())} `
        + `${pad(parsed.getHours())}:${pad(parsed.getMinutes())}:${pad(parsed.getSeconds())}`
      );
    }
  } catch {
    // preserve caller format
  }
  return dateStr;
}

function hasAnyExifTags(exifObj: Record<string, any>): boolean {
  const ifds = ['0th', 'Exif', 'GPS', 'Interop', '1st'];
  return ifds.some(name => exifObj[name] && Object.keys(exifObj[name]).length > 0) || Boolean(exifObj.thumbnail);
}

const PNG_TEXT_UPDATES: Array<{
  field: keyof FriendlyMetadataValues;
  keyword: string;
  aliases: string[];
}> = [
  { field: 'imageDescription', keyword: 'Description', aliases: ['description', 'imagedescription', 'title'] },
  { field: 'software', keyword: 'Software', aliases: ['software', 'creator tool'] },
  { field: 'artistCreator', keyword: 'Author', aliases: ['author', 'artist'] },
  { field: 'copyrightNotice', keyword: 'Copyright', aliases: ['copyright'] },
  { field: 'dateTime', keyword: 'Creation Time', aliases: ['creation time', 'datetime', 'createdate', 'modifydate'] },
];

/**
 * Losslessly updates PNG `eXIf` and `tEXt`/`iTXt` metadata chunks and recomputes chunk CRC-32 checksums
 * without decoding or re-encoding image pixel streams (`IHDR`/`IDAT`/`PLTE`).
 */
export async function writePngMetadata(
  file: File,
  updates: FriendlyMetadataValues,
): Promise<{ blob: Blob; url: string; name: string }> {
  const sourceBytes = new Uint8Array(await file.arrayBuffer());
  const chunks = parsePngChunks(sourceBytes);

  // 1. Merge updates into optional PNG eXIf chunk
  const existingExifChunk = chunks.find(c => c.type === 'eXIf');
  let exifObj: Record<string, any> = {
    '0th': {},
    Exif: {},
    GPS: {},
    Interop: {},
    '1st': {},
    thumbnail: null,
  };
  if (existingExifChunk && existingExifChunk.data.length >= 6) {
    try {
      exifObj = piexif.load(`Exif\x00\x00${bytesToBinaryString(existingExifChunk.data)}`);
    } catch {
      exifObj = { '0th': {}, Exif: {}, GPS: {}, Interop: {}, '1st': {}, thumbnail: null };
    }
  }
  if (!exifObj['0th']) exifObj['0th'] = {};
  if (!exifObj.Exif) exifObj.Exif = {};

  const setOrDeleteIfd0 = (tagId: number, val?: string, dateField = false) => {
    if (val === undefined) return;
    const trimmed = val.trim();
    if (!trimmed) {
      delete exifObj['0th'][tagId];
      return;
    }
    const formatted = dateField ? formatExifDate(trimmed) : trimmed;
    exifObj['0th'][tagId] = encodeUtf8ToBinaryString(formatted);
  };

  setOrDeleteIfd0(piexif.ImageIFD.ImageDescription, updates.imageDescription);
  setOrDeleteIfd0(piexif.ImageIFD.Make, updates.make);
  setOrDeleteIfd0(piexif.ImageIFD.Model, updates.model);
  setOrDeleteIfd0(piexif.ImageIFD.Software, updates.software);
  setOrDeleteIfd0(piexif.ImageIFD.Artist, updates.artistCreator);
  setOrDeleteIfd0(piexif.ImageIFD.Copyright, updates.copyrightNotice);
  setOrDeleteIfd0(piexif.ImageIFD.DateTime, updates.dateTime, true);

  let nextExifChunk: PngChunk | null = null;
  if (hasAnyExifTags(exifObj)) {
    const dumped = piexif.dump(exifObj as any);
    // PNG eXIf chunk stores raw TIFF bytes without the 6-byte "Exif\0\0" prefix
    const rawTiffBinary = dumped.startsWith('Exif\x00\x00') ? dumped.slice(6) : dumped;
    nextExifChunk = { type: 'eXIf', data: binaryStringToBytes(rawTiffBinary) };
  }

  // 2. Determine text keywords touched by updates
  const suppressedKeywords = new Set<string>();
  const appendedTextChunks: PngChunk[] = [];
  for (const mapping of PNG_TEXT_UPDATES) {
    const rawVal = updates[mapping.field];
    if (rawVal === undefined) continue;
    mapping.aliases.forEach(alias => suppressedKeywords.add(alias));
    const trimmed = rawVal.trim();
    if (trimmed) {
      const valueToStore = mapping.field === 'dateTime' ? formatExifDate(trimmed) : trimmed;
      appendedTextChunks.push(createTextChunk(mapping.keyword, valueToStore));
    }
  }

  // 3. Preserve critical/pixel/color chunks untouched, replacing eXIf and touched text chunks cleanly before IDAT
  const preDataChunks: PngChunk[] = [];
  const customTextChunks: PngChunk[] = [];
  const dataAndAfterChunks: PngChunk[] = [];
  let sawImageDataOrEnd = false;

  for (const chunk of chunks) {
    if (chunk.type === 'eXIf') {
      continue;
    }

    if (chunk.type === 'tEXt' || chunk.type === 'iTXt' || chunk.type === 'zTXt') {
      const decoded = decodeTextChunk(chunk);
      if (decoded && suppressedKeywords.has(decoded.keyword.toLowerCase())) {
        continue;
      }
      if (!sawImageDataOrEnd) {
        customTextChunks.push(chunk);
      } else {
        dataAndAfterChunks.push(chunk);
      }
      continue;
    }

    if (!sawImageDataOrEnd && PRE_METADATA_CHUNK_ORDER.has(chunk.type)) {
      preDataChunks.push(chunk);
      continue;
    }

    if (chunk.type === 'IDAT' || chunk.type === 'IEND' || chunk.type === 'acTL' || chunk.type === 'fcTL') {
      sawImageDataOrEnd = true;
    }

    if (!sawImageDataOrEnd) {
      preDataChunks.push(chunk);
    } else {
      dataAndAfterChunks.push(chunk);
    }
  }

  const rebuiltChunks: PngChunk[] = [
    ...preDataChunks,
    ...customTextChunks,
    ...appendedTextChunks,
    ...(nextExifChunk ? [nextExifChunk] : []),
    ...dataAndAfterChunks,
  ];

  const outBytes = serializePngChunks(rebuiltChunks);
  const outCopy = new Uint8Array(outBytes.byteLength);
  outCopy.set(outBytes);
  const blob = new Blob([outCopy], { type: 'image/png' });
  const url = URL.createObjectURL(blob);
  const dotIdx = file.name.lastIndexOf('.');
  const baseName = dotIdx >= 0 ? file.name.slice(0, dotIdx) : file.name;
  return { blob, url, name: `${baseName}_tagged.png` };
}

/**
 * Losslessly strips PNG metadata/text/EXIF/timestamp chunks (`tEXt`, `zTXt`, `iTXt`, `eXIf`, `tIME`)
 * while preserving pixel (`IHDR`/`PLTE`/`IDAT`/`IEND`), transparency, DPI, APNG animation, and color profile chunks.
 */
export async function stripPngMetadata(
  file: File,
): Promise<{ blob: Blob; url: string; name: string }> {
  const sourceBytes = new Uint8Array(await file.arrayBuffer());
  const chunks = parsePngChunks(sourceBytes);
  const strippedChunks = chunks.filter(chunk => !METADATA_CHUNK_TYPES.has(chunk.type));
  const outBytes = serializePngChunks(strippedChunks);
  const outCopy = new Uint8Array(outBytes.byteLength);
  outCopy.set(outBytes);
  const blob = new Blob([outCopy], { type: 'image/png' });
  const url = URL.createObjectURL(blob);
  const dotIdx = file.name.lastIndexOf('.');
  const baseName = (dotIdx >= 0 ? file.name.slice(0, dotIdx) : file.name).replace(/_tagged$/, '');
  return { blob, url, name: `${baseName}_clean.png` };
}
