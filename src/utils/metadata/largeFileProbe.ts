/**
 * Bounded container probing for multi-gigabyte (3 GB+) media files.
 * Extracts only container header / metadata atoms rather than reading gigabytes into WASM memory.
 */

export const BOUNDED_PROBE_THRESHOLD_BYTES = 64 * 1024 * 1024;
const MAX_ISOBMFF_BOXES = 128;
const MAX_EXTRACTED_ATOM_BYTES = 48 * 1024 * 1024;
const HEAD_PROBE_BYTES = 20 * 1024 * 1024;
const TAIL_PROBE_BYTES = 4 * 1024 * 1024;

const ISOBMFF_FORMATS = new Set(['mp4', 'mov', 'm4a', 'm4v', '3gp', '3g2', 'mj2']);
const ISOBMFF_METADATA_BOXES = new Set(['ftyp', 'moov', 'meta', 'udta', 'uuid']);

function readFourCC(bytes: Uint8Array, start = 4): string {
  return String.fromCharCode(bytes[start], bytes[start + 1], bytes[start + 2], bytes[start + 3]);
}

function concatChunks(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
  const combined = new Uint8Array(total);
  let cursor = 0;
  for (const chunk of chunks) {
    combined.set(chunk, cursor);
    cursor += chunk.byteLength;
  }
  return combined;
}

/**
 * Walks top-level ISOBMFF (MP4/MOV/M4A) boxes using tiny 16-byte slices so multi-GB
 * files with `moov` at the tail can be probed without reading `mdat` payload gigabytes.
 */
export async function extractIsobmffMetadataProbe(file: File): Promise<Uint8Array | null> {
  const collected: Uint8Array[] = [];
  let totalCollectedBytes = 0;
  let hasFtyp = false;
  let hasMoov = false;
  let offset = 0;

  for (let i = 0; i < MAX_ISOBMFF_BOXES && offset + 8 <= file.size; i += 1) {
    const headerSlice = file.slice(offset, Math.min(file.size, offset + 16));
    const headerBuf = await headerSlice.arrayBuffer();
    if (headerBuf.byteLength < 8) break;

    const headerBytes = new Uint8Array(headerBuf);
    const view = new DataView(headerBuf);
    const size32 = view.getUint32(0, false);
    const boxType = readFourCC(headerBytes, 4);

    let boxSize: number;
    if (size32 === 1) {
      if (headerBuf.byteLength < 16) break;
      boxSize = Number(view.getBigUint64(8, false));
      if (!Number.isFinite(boxSize) || boxSize < 16) break;
    } else if (size32 === 0) {
      boxSize = file.size - offset;
    } else {
      if (size32 < 8) break;
      boxSize = size32;
    }

    const boundedEnd = Math.min(file.size, offset + boxSize);
    const actualBoxSize = boundedEnd - offset;
    if (actualBoxSize <= 0) break;

    if (ISOBMFF_METADATA_BOXES.has(boxType) && actualBoxSize <= MAX_EXTRACTED_ATOM_BYTES - totalCollectedBytes) {
      const boxBytes = new Uint8Array(await file.slice(offset, boundedEnd).arrayBuffer());
      collected.push(boxBytes);
      totalCollectedBytes += boxBytes.byteLength;
      if (boxType === 'ftyp') hasFtyp = true;
      if (boxType === 'moov') hasMoov = true;
    }

    offset = boundedEnd;
    if (hasFtyp && hasMoov && offset >= file.size) break;
  }

  if (!hasMoov || collected.length === 0) {
    return null;
  }
  return concatChunks(collected);
}

/**
 * Returns a memory-safe byte payload for FFmpeg container probing (`-i`).
 * Keeps small/medium files intact and extracts header slices for huge (3 GB+) media.
 */
export async function extractBoundedMediaProbeBytes(
  file: File,
  containerFormat: string,
): Promise<{ bytes: Uint8Array; isBoundedSlice: boolean }> {
  if (file.size <= BOUNDED_PROBE_THRESHOLD_BYTES) {
    return {
      bytes: new Uint8Array(await file.arrayBuffer()),
      isBoundedSlice: false,
    };
  }

  const normalized = containerFormat.toLowerCase();
  if (ISOBMFF_FORMATS.has(normalized)) {
    const atomProbe = await extractIsobmffMetadataProbe(file);
    if (atomProbe && atomProbe.byteLength > 0) {
      return { bytes: atomProbe, isBoundedSlice: true };
    }
  }

  const headLength = Math.min(file.size, HEAD_PROBE_BYTES);
  const headBytes = new Uint8Array(await file.slice(0, headLength).arrayBuffer());

  if (file.size <= headLength + TAIL_PROBE_BYTES) {
    return { bytes: headBytes, isBoundedSlice: true };
  }

  // Append tail slice for ID3v1 / trailing tag containers without exceeding ~24 MB RAM.
  if (['mp3', 'wav', 'avi'].includes(normalized)) {
    const tailBytes = new Uint8Array(await file.slice(file.size - TAIL_PROBE_BYTES, file.size).arrayBuffer());
    return { bytes: concatChunks([headBytes, tailBytes]), isBoundedSlice: true };
  }

  return { bytes: headBytes, isBoundedSlice: true };
}
