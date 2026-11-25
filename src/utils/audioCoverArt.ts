const MAX_HEADER_PROBE_BYTES = 4 * 1024 * 1024;
const MP4_ATOM_PROBE_BYTES = 64 * 1024;

function readUint24BE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] << 16) | (bytes[offset + 1] << 8) | bytes[offset + 2];
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) >>> 0)
    | (bytes[offset + 1] << 16)
    | (bytes[offset + 2] << 8)
    | bytes[offset + 3]
  );
}

function readSyncSafeInt(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] & 0x7f) << 21)
    | ((bytes[offset + 1] & 0x7f) << 14)
    | ((bytes[offset + 2] & 0x7f) << 7)
    | (bytes[offset + 3] & 0x7f)
  );
}

function readAscii(bytes: Uint8Array, start: number, end: number): string {
  let out = '';
  for (let i = start; i < end; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function detectImageMime(bytes: Uint8Array, fallback?: string): string | null {
  if (bytes.length < 4) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (
    bytes.length >= 12
    && readAscii(bytes, 0, 4) === 'RIFF'
    && readAscii(bytes, 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (readAscii(bytes, 0, 4) === 'GIF8') return 'image/gif';
  if (fallback && fallback.startsWith('image/')) return fallback;
  return null;
}

function toImageBlob(bytes: Uint8Array, mime: string): Blob {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy], { type: mime });
}

function findImageSignatureOffset(bytes: Uint8Array, maxScan = 512): { offset: number; mime: string } | null {
  const limit = Math.min(bytes.length - 4, maxScan);
  for (let i = 0; i <= limit; i++) {
    if (bytes[i] === 0xff && bytes[i + 1] === 0xd8 && bytes[i + 2] === 0xff) {
      return { offset: i, mime: 'image/jpeg' };
    }
    if (bytes[i] === 0x89 && bytes[i + 1] === 0x50 && bytes[i + 2] === 0x4e && bytes[i + 3] === 0x47) {
      return { offset: i, mime: 'image/png' };
    }
    if (
      i + 12 <= bytes.length
      && bytes[i] === 0x52 && bytes[i + 1] === 0x49 && bytes[i + 2] === 0x46 && bytes[i + 3] === 0x46
      && readAscii(bytes, i + 8, i + 12) === 'WEBP'
    ) {
      return { offset: i, mime: 'image/webp' };
    }
  }
  return null;
}

function extractFromId3v2(bytes: Uint8Array): Blob | null {
  if (bytes.length < 10 || readAscii(bytes, 0, 3) !== 'ID3') return null;
  const majorVersion = bytes[3];
  if (majorVersion < 2 || majorVersion > 4) return null;

  const tagFlags = bytes[5];
  const declaredTagSize = readSyncSafeInt(bytes, 6);
  const tagEnd = Math.min(bytes.length, 10 + declaredTagSize);
  let pos = 10;

  if ((tagFlags & 0x40) !== 0 && pos + 4 <= tagEnd) {
    const extSize = majorVersion === 4 ? readSyncSafeInt(bytes, pos) : readUint32BE(bytes, pos);
    pos += majorVersion === 4 ? Math.max(4, extSize) : 4 + extSize;
  }

  while (pos < tagEnd) {
    if (bytes[pos] === 0) break;

    if (majorVersion === 2) {
      if (pos + 6 > tagEnd) break;
      const frameId = readAscii(bytes, pos, pos + 3);
      const frameSize = readUint24BE(bytes, pos + 3);
      const frameStart = pos + 6;
      const frameEnd = frameStart + frameSize;
      if (frameSize <= 0 || frameEnd > tagEnd) break;

      if (frameId === 'PIC' && frameSize > 6) {
        const payload = bytes.subarray(frameStart, frameEnd);
        const enc = payload[0];
        const fmt = readAscii(payload, 1, 4).toUpperCase();
        const declaredMime = fmt === 'PNG' ? 'image/png' : fmt === 'JPG' ? 'image/jpeg' : undefined;
        let p = 5;
        if (enc === 1 || enc === 2) {
          while (p + 1 < payload.length && (payload[p] !== 0 || payload[p + 1] !== 0)) p += 2;
          p += 2;
        } else {
          while (p < payload.length && payload[p] !== 0) p++;
          p += 1;
        }
        const sig = findImageSignatureOffset(payload, Math.min(payload.length, p + 64));
        const imgStart = sig ? sig.offset : p;
        if (imgStart < payload.length) {
          const imgBytes = payload.subarray(imgStart);
          const mime = detectImageMime(imgBytes, sig?.mime ?? declaredMime);
          if (mime) return toImageBlob(imgBytes, mime);
        }
      }
      pos = frameEnd;
      continue;
    }

    if (pos + 10 > tagEnd) break;
    const frameId = readAscii(bytes, pos, pos + 4);
    const frameSize = majorVersion === 4 ? readSyncSafeInt(bytes, pos + 4) : readUint32BE(bytes, pos + 4);
    const frameStart = pos + 10;
    const frameEnd = frameStart + frameSize;
    if (frameSize <= 0 || frameEnd > tagEnd) break;

    if (frameId === 'APIC' && frameSize > 4) {
      const payload = bytes.subarray(frameStart, frameEnd);
      const enc = payload[0];
      let p = 1;
      let mimeStr = '';
      while (p < payload.length && payload[p] !== 0) {
        mimeStr += String.fromCharCode(payload[p]);
        p++;
      }
      p += 2; // null terminator + pictureType byte
      if (enc === 1 || enc === 2) {
        while (p + 1 < payload.length && (payload[p] !== 0 || payload[p + 1] !== 0)) p += 2;
        p += 2;
      } else {
        while (p < payload.length && payload[p] !== 0) p++;
        p += 1;
      }

      const fallbackMime = mimeStr.includes('/') ? mimeStr.toLowerCase() : mimeStr ? `image/${mimeStr.toLowerCase()}` : undefined;
      const directBytes = p < payload.length ? payload.subarray(p) : new Uint8Array(0);
      const directMime = detectImageMime(directBytes, fallbackMime);
      if (directMime && directBytes.length > 16) {
        return toImageBlob(directBytes, directMime);
      }
      const sig = findImageSignatureOffset(payload);
      if (sig && sig.offset < payload.length) {
        return toImageBlob(payload.subarray(sig.offset), sig.mime);
      }
    }

    pos = frameEnd;
  }

  return null;
}

function extractFromFlac(bytes: Uint8Array): Blob | null {
  if (bytes.length < 8 || readAscii(bytes, 0, 4) !== 'fLaC') return null;
  let pos = 4;
  while (pos + 4 <= bytes.length) {
    const header = bytes[pos];
    const isLast = (header & 0x80) !== 0;
    const blockType = header & 0x7f;
    const blockLen = readUint24BE(bytes, pos + 1);
    const dataStart = pos + 4;
    const dataEnd = dataStart + blockLen;
    if (dataEnd > bytes.length) break;

    if (blockType === 6 && blockLen >= 32) {
      const block = bytes.subarray(dataStart, dataEnd);
      let p = 4; // skip picture type
      const mimeLen = readUint32BE(block, p);
      p += 4;
      if (p + mimeLen + 4 <= block.length) {
        const declaredMime = readAscii(block, p, p + mimeLen).toLowerCase();
        p += mimeLen;
        const descLen = readUint32BE(block, p);
        p += 4 + descLen + 16; // skip desc + width/height/depth/colors
        if (p + 4 <= block.length) {
          const imgLen = readUint32BE(block, p);
          p += 4;
          if (imgLen > 0 && p + imgLen <= block.length) {
            const imgBytes = block.subarray(p, p + imgLen);
            const mime = detectImageMime(imgBytes, declaredMime);
            if (mime) return toImageBlob(imgBytes, mime);
          }
        }
      }
    }

    pos = dataEnd;
    if (isLast) break;
  }
  return null;
}

function findMp4BoxRange(
  bytes: Uint8Array,
  start: number,
  end: number,
  targetName: string,
): { payloadStart: number; end: number } | null {
  let pos = start;
  while (pos + 8 <= end) {
    let boxSize = readUint32BE(bytes, pos);
    const boxName = readAscii(bytes, pos + 4, pos + 8);
    let headerLen = 8;
    if (boxSize === 1 && pos + 16 <= end) {
      const high = readUint32BE(bytes, pos + 8);
      const low = readUint32BE(bytes, pos + 12);
      boxSize = high * 0x100000000 + low;
      headerLen = 16;
    } else if (boxSize === 0) {
      boxSize = end - pos;
    }
    if (boxSize < headerLen || pos + boxSize > end) break;
    if (boxName === targetName) {
      return { payloadStart: pos + headerLen, end: pos + boxSize };
    }
    pos += boxSize;
  }
  return null;
}

async function extractFromMp4(blob: Blob): Promise<Blob | null> {
  let offset = 0;
  while (offset + 8 <= blob.size) {
    const headerBuf = new Uint8Array(await blob.slice(offset, offset + 16).arrayBuffer());
    if (headerBuf.length < 8) break;
    let boxSize = readUint32BE(headerBuf, 0);
    const boxName = readAscii(headerBuf, 4, 8);
    let headerLen = 8;
    if (boxSize === 1 && headerBuf.length >= 16) {
      boxSize = readUint32BE(headerBuf, 8) * 0x100000000 + readUint32BE(headerBuf, 12);
      headerLen = 16;
    } else if (boxSize === 0) {
      boxSize = blob.size - offset;
    }
    if (boxSize < headerLen || offset + boxSize > blob.size) break;

    if (boxName === 'moov') {
      const moovLen = Math.min(boxSize, MAX_HEADER_PROBE_BYTES);
      const moovBytes = new Uint8Array(await blob.slice(offset, offset + moovLen).arrayBuffer());
      const udta = findMp4BoxRange(moovBytes, headerLen, moovBytes.length, 'udta');
      if (!udta) return null;
      const meta = findMp4BoxRange(moovBytes, udta.payloadStart, udta.end, 'meta');
      if (!meta || meta.payloadStart + 4 > meta.end) return null;
      const ilst = findMp4BoxRange(moovBytes, meta.payloadStart + 4, meta.end, 'ilst');
      if (!ilst) return null;
      const covr = findMp4BoxRange(moovBytes, ilst.payloadStart, ilst.end, 'covr');
      if (!covr) return null;
      const dataBox = findMp4BoxRange(moovBytes, covr.payloadStart, covr.end, 'data');
      if (!dataBox || dataBox.payloadStart + 8 >= dataBox.end) return null;
      const imgBytes = moovBytes.subarray(dataBox.payloadStart + 8, dataBox.end);
      const mime = detectImageMime(imgBytes);
      return mime ? toImageBlob(imgBytes, mime) : null;
    }

    offset += boxSize;
  }
  return null;
}

/**
 * Extracts embedded front/album artwork from MP3 (ID3v2), FLAC, or MP4/M4A containers
 * using bounded header slice reads without decoding audio PCM.
 */
export async function extractAudioCoverArt(source?: Blob | null): Promise<string | null> {
  if (!source || source.size < 16) return null;

  try {
    const sniffBytes = new Uint8Array(await source.slice(0, Math.min(source.size, 32)).arrayBuffer());
    const sig = readAscii(sniffBytes, 0, 4);

    let imageBlob: Blob | null = null;

    if (sig.startsWith('ID3')) {
      const tagLen = Math.min(source.size, Math.max(MP4_ATOM_PROBE_BYTES, 10 + readSyncSafeInt(sniffBytes, 6)), MAX_HEADER_PROBE_BYTES);
      const id3Bytes = new Uint8Array(await source.slice(0, tagLen).arrayBuffer());
      imageBlob = extractFromId3v2(id3Bytes);
    } else if (sig === 'fLaC') {
      const probeBytes = new Uint8Array(await source.slice(0, Math.min(source.size, MAX_HEADER_PROBE_BYTES)).arrayBuffer());
      imageBlob = extractFromFlac(probeBytes);
    } else if (sniffBytes.length >= 8 && readAscii(sniffBytes, 4, 8) === 'ftyp') {
      imageBlob = await extractFromMp4(source);
    }

    return imageBlob ? URL.createObjectURL(imageBlob) : null;
  } catch {
    return null;
  }
}
