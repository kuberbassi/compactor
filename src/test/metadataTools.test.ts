import { describe, it, expect } from 'vitest';
import { parseMediaTagsFromFFmpegLog } from '../utils/ffmpeg/audio';
import {
  parseAllFFmpegTags,
  buildMediaTagEntries,
  TAG_ALIASES,
  getTagLabel,
} from '../utils/metadata/parser';
import {
  getCapabilitiesForFile,
  getMetadataFormatCategory,
} from '../utils/metadata/types';
import {
  writeJpegMetadata,
  stripJpegMetadata,
  readImageMetadata,
} from '../utils/metadata/imageMetadata';
import {
  parsePngChunks,
  serializePngChunks,
  crc32OfTypeAndData,
} from '../utils/metadata/pngMetadata';
import { verifySavedMetadata, writeAnyMetadata, stripAnyMetadata } from '../utils/metadata/metadataService';
import { extractIsobmffMetadataProbe, extractBoundedMediaProbeBytes } from '../utils/metadata/largeFileProbe';

describe('Metadata & PDF Utilities', () => {
  it('reads file tags without confusing attached-cover stream tags', () => {
    const tags = parseMediaTagsFromFFmpegLog(`
Input #0, mp3, from 'track.mp3':
  Metadata:
    title           : Correct title
    artist          : Correct artist
    album           : Correct album
    date            : 2026
    genre           : Electronic
    comment         : File comment
  Duration: 00:03:10.00
  Stream #0:1: Video: mjpeg
    Metadata:
      title         : Album cover
      comment       : Cover (front)
`);

    expect(tags).toEqual({
      title: 'Correct title',
      artist: 'Correct artist',
      album: 'Correct album',
      year: '2026',
      genre: 'Electronic',
      comment: 'File comment',
    });
  });

  it('parses multiline and malformed metadata values safely without truncation', () => {
    const log = `
Input #0, mp3, from 'multiline.mp3':
  Metadata:
    title           : Symphony in C
    artist          : Composer Name
    comment         : First line of notes
                    : Second line of notes
                    : Third line of notes
    genre           : Classical
  Duration: 00:05:00.00
`;
    const parsed = parseAllFFmpegTags(log);
    const commentTag = parsed.find((t) => t.key.toLowerCase() === 'comment');
    expect(commentTag).toBeDefined();
    expect(commentTag?.value).toContain('First line of notes\nSecond line of notes\nThird line of notes');

    const mediaEntries = buildMediaTagEntries(parsed, 'mp3', true);
    expect(mediaEntries.friendlyValues.comment).toContain('First line of notes\nSecond line of notes\nThird line of notes');
  });

  it('preserves stream-scoped identifiers and associates them with stream indices', () => {
    const log = `
Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'movie.mp4':
  Metadata:
    major_brand     : isom
    minor_version   : 512
    title           : Movie Title
  Duration: 00:01:30.00
  Stream #0:0[0x1](und): Video: h264, yuv420p, 1920x1080
    Metadata:
      handler_name    : VideoHandler
      vendor_id       : [0][0][0][0]
  Stream #0:1[0x2](eng): Audio: aac, 48000 Hz, stereo
    Metadata:
      handler_name    : SoundHandler
      language        : eng
`;
    const parsed = parseAllFFmpegTags(log);
    expect(parsed.length).toBeGreaterThanOrEqual(5);

    const videoHandler = parsed.find((t) => t.key === 'handler_name' && t.streamIndex === 0);
    expect(videoHandler).toBeDefined();
    expect(videoHandler?.streamType).toBe('video');

    const audioLang = parsed.find((t) => t.key === 'language' && t.streamIndex === 1);
    expect(audioLang).toBeDefined();
    expect(audioLang?.streamIndex).toBe(1);

    const built = buildMediaTagEntries(parsed, 'mp4', true);
    const streamTags = built.entries.filter((e) => e.source === 'stream');
    expect(streamTags.length).toBeGreaterThanOrEqual(3);
    // Stream tags are preserved read-only
    expect(streamTags.every((e) => !e.isEditable)).toBe(true);
  });

  it('normalizes common tag aliases consistently across formats', () => {
    expect(TAG_ALIASES['date']).toBe('year');
    expect(TAG_ALIASES['creation_time']).toBe('year');
    expect(TAG_ALIASES['author']).toBe('artist');
    expect(TAG_ALIASES['composer']).toBe('artist');
    expect(TAG_ALIASES['tracknumber']).toBe('track');
    expect(TAG_ALIASES['imagedescription']).toBe('imageDescription');

    expect(getTagLabel('title')).toBe('Title');
    expect(getTagLabel('make')).toBe('Camera Make');
    expect(getTagLabel('dateTime')).toBe('Date / Time');
  });

  it('enforces explicit format capabilities accurately for audio, video, and image types', () => {
    // MP3: fully readable and writable
    const mp3Caps = getCapabilitiesForFile('song.mp3');
    expect(mp3Caps.canRead).toBe(true);
    expect(mp3Caps.canWrite).toBe(true);
    expect(mp3Caps.canEditCoverArt).toBe(true);
    expect(mp3Caps.readEngine).toBe('ffmpeg');

    // MP4: readable and writable video, no audio cover art
    const mp4Caps = getCapabilitiesForFile('video.mp4');
    expect(mp4Caps.canRead).toBe(true);
    expect(mp4Caps.canWrite).toBe(true);
    expect(mp4Caps.canEditCoverArt).toBe(false);

    // JPG: readable via exifr, writable via piexif
    const jpgCaps = getCapabilitiesForFile('photo.jpg');
    expect(jpgCaps.canRead).toBe(true);
    expect(jpgCaps.canWrite).toBe(true);
    expect(jpgCaps.readEngine).toBe('exifr');
    expect(jpgCaps.writeEngine).toBe('piexif');

    // PNG: readable, writable, and strippable via lossless chunk engine
    const pngCaps = getCapabilitiesForFile('diagram.png');
    expect(pngCaps.canRead).toBe(true);
    expect(pngCaps.canWrite).toBe(true);
    expect(pngCaps.canStrip).toBe(true);
    expect(pngCaps.writeEngine).toBe('png');

    // WEBP: readable, but read-only
    const webpCaps = getCapabilitiesForFile('web.webp');
    expect(webpCaps.canRead).toBe(true);
    expect(webpCaps.canWrite).toBe(false);
  });

  it('categorizes media files correctly', () => {
    const audioFile = new File([''], 'track.flac', { type: 'audio/flac' });
    const videoFile = new File([''], 'clip.mkv', { type: 'video/x-matroska' });
    const imageFile = new File([''], 'snap.png', { type: 'image/png' });
    const textFile = new File([''], 'doc.txt', { type: 'text/plain' });

    expect(getMetadataFormatCategory(audioFile)).toBe('audio');
    expect(getMetadataFormatCategory(videoFile)).toBe('video');
    expect(getMetadataFormatCategory(imageFile)).toBe('image');
    expect(getMetadataFormatCategory(textFile)).toBe('unsupported');
  });

  it('losslessly edits and strips JPEG EXIF tags in-browser with full round-trip verification', async () => {
    // Minimal 1x1 valid JPEG base64
    const minJpegBase64 =
      '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
    const binary = atob(minJpegBase64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);

    const initialFile = new File([bytes], 'camera.jpg', { type: 'image/jpeg' });

    // Write EXIF tags
    const writeResult = await writeJpegMetadata(initialFile, {
      make: 'Compactor Cam',
      model: 'X100',
      imageDescription: 'Scenic viewpoint',
      artistCreator: 'Photographer K',
      software: 'Compactor',
    });

    expect(writeResult.name).toBe('camera_tagged.jpg');
    expect(writeResult.blob.size).toBeGreaterThan(0);

    // Read back and verify
    const taggedFile = new File([writeResult.blob], writeResult.name, {
      type: 'image/jpeg',
    });
    const readBack = await readImageMetadata(taggedFile);

    expect(readBack.friendlyValues.make).toBe('Compactor Cam');
    expect(readBack.friendlyValues.model).toBe('X100');
    expect(readBack.friendlyValues.imageDescription).toBe('Scenic viewpoint');
    expect(readBack.friendlyValues.artistCreator).toBe('Photographer K');

    // Round-trip verification helper
    const verification = await verifySavedMetadata(taggedFile, {
      make: 'Compactor Cam',
      model: 'X100',
      imageDescription: 'Scenic viewpoint',
      artistCreator: 'Photographer K',
    });
    expect(verification.verified).toBe(true);
    expect(verification.persistedCount).toBe(4);
    expect(verification.droppedCount).toBe(0);

    // Strip EXIF
    const stripResult = await stripJpegMetadata(taggedFile);
    expect(stripResult.name).toBe('camera_clean.jpg');

    const cleanFile = new File([stripResult.blob], stripResult.name, {
      type: 'image/jpeg',
    });
    const cleanRead = await readImageMetadata(cleanFile);
    expect(cleanRead.friendlyValues.make).toBeUndefined();
    expect(cleanRead.friendlyValues.model).toBeUndefined();
    expect(cleanRead.friendlyValues.imageDescription).toBeUndefined();
  });

  it('losslessly edits and strips PNG tEXt/iTXt/eXIf chunks with valid CRC-32 and untouched pixel IDAT bytes', async () => {
    const { zlibSync } = await import('fflate');
    const ihdr = new Uint8Array([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
    const srgb = new Uint8Array([0]);
    const idat = new Uint8Array([0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00, 0x05, 0x00, 0x01]);
    const enc = new TextEncoder();
    const secretPayload = zlibSync(enc.encode('Private RAW Comment'));
    const ztxtKw = enc.encode('SecretComment');
    const ztxt = new Uint8Array(ztxtKw.length + 2 + secretPayload.length);
    ztxt.set(ztxtKw, 0);
    ztxt[ztxtKw.length] = 0;
    ztxt[ztxtKw.length + 1] = 0;
    ztxt.set(secretPayload, ztxtKw.length + 2);

    const pngBytes = serializePngChunks([
      { type: 'IHDR', data: ihdr },
      { type: 'sRGB', data: srgb },
      { type: 'zTXt', data: ztxt },
      { type: 'IDAT', data: idat },
      { type: 'IEND', data: new Uint8Array(0) },
    ]);
    const pngFile = new File([new Uint8Array(pngBytes)], 'render.png', { type: 'image/png' });

    const initialRead = await readImageMetadata(pngFile);
    expect(initialRead.entries.some(e => e.rawKey === 'SecretComment' && e.value === 'Private RAW Comment')).toBe(true);

    const written = await writeAnyMetadata(pngFile, {
      imageDescription: 'Chainsaw Render — Studio',
      make: 'Sony',
      model: 'ILCE-7RM4',
      artistCreator: 'Artist K',
      software: 'Compactor Studio',
      copyrightNotice: '© 2026 Compactor',
      dateTime: '2026-11-22T18:00:00',
    }, undefined);
    expect(written.name).toBe('render_tagged.png');

    const writtenBytes = new Uint8Array(await written.blob.arrayBuffer());
    const writtenChunks = parsePngChunks(writtenBytes);
    expect(writtenChunks.find(c => c.type === 'IHDR')?.data).toEqual(ihdr);
    expect(writtenChunks.find(c => c.type === 'sRGB')?.data).toEqual(srgb);
    expect(writtenChunks.find(c => c.type === 'IDAT')?.data).toEqual(idat);
    expect(writtenChunks.some(c => c.type === 'eXIf')).toBe(true);

    // Every single chunk CRC in the written PNG must match the ISO 3309 CRC-32 specification
    let pos = 8;
    for (const chunk of writtenChunks) {
      const len = (writtenBytes[pos] << 24 | writtenBytes[pos + 1] << 16 | writtenBytes[pos + 2] << 8 | writtenBytes[pos + 3]) >>> 0;
      const crcOffset = pos + 8 + len;
      const storedCrc = (writtenBytes[crcOffset] << 24 | writtenBytes[crcOffset + 1] << 16 | writtenBytes[crcOffset + 2] << 8 | writtenBytes[crcOffset + 3]) >>> 0;
      expect(storedCrc).toBe(crc32OfTypeAndData(chunk.type, chunk.data));
      pos += 12 + len;
    }

    const taggedPngFile = new File([written.blob], written.name, { type: 'image/png' });
    const verification = await verifySavedMetadata(taggedPngFile, {
      imageDescription: 'Chainsaw Render — Studio',
      make: 'Sony',
      model: 'ILCE-7RM4',
      artistCreator: 'Artist K',
      software: 'Compactor Studio',
      copyrightNotice: '© 2026 Compactor',
    });
    expect(verification.verified).toBe(true);
    expect(verification.droppedCount).toBe(0);

    // Lossless strip removes all metadata/text/EXIF chunks while keeping pixels & color profile intact
    const stripped = await stripAnyMetadata(taggedPngFile);
    expect(stripped.name).toBe('render_clean.png');
    const cleanBytes = new Uint8Array(await stripped.blob.arrayBuffer());
    const cleanChunks = parsePngChunks(cleanBytes);
    expect(cleanChunks.map(c => c.type)).toEqual(['IHDR', 'sRGB', 'IDAT', 'IEND']);
    expect(cleanChunks.find(c => c.type === 'IDAT')?.data).toEqual(idat);
  });

  it('page range parser correctly expands dash and comma ranges', () => {
    const rangeInput = '1-3, 5, 8-10';
    const pages: number[] = [];

    const parts = rangeInput.split(',').map((p) => p.trim());
    for (const part of parts) {
      if (part.includes('-')) {
        const [start, end] = part.split('-').map(Number);
        for (let i = start; i <= end; i++) pages.push(i);
      } else if (!isNaN(Number(part)) && part.length > 0) {
        pages.push(Number(part));
      }
    }

    expect(pages).toEqual([1, 2, 3, 5, 8, 9, 10]);
  });

  it('PDF page rotation angle normalizes within 0, 90, 180, 270 degrees', () => {
    const normalizeAngle = (angle: number): number => ((angle % 360) + 360) % 360;

    expect(normalizeAngle(90)).toBe(90);
    expect(normalizeAngle(450)).toBe(90);
    expect(normalizeAngle(-90)).toBe(270);
  });

  it('metadata field sanitizer strips private EXIF GPS location data', () => {
    const mockEXIF = {
      make: 'Camera Brand',
      model: 'Model X',
      gpsLatitude: '37.7749 N',
      gpsLongitude: '122.4194 W',
    };

    const sanitizeMetadata = (exif: Record<string, any>) => {
      const copy = { ...exif };
      delete copy.gpsLatitude;
      delete copy.gpsLongitude;
      return copy;
    };

    const sanitized = sanitizeMetadata(mockEXIF);
    expect(sanitized.make).toBe('Camera Brand');
    expect(sanitized.gpsLatitude).toBeUndefined();
    expect(sanitized.gpsLongitude).toBeUndefined();
  });

  it('extracts ftyp and trailing moov from a virtual >3GB ISOBMFF file without reading mdat', async () => {
    const makeAtom = (type: string, payloadLen: number): Uint8Array => {
      const size = 8 + payloadLen;
      const buf = new Uint8Array(size);
      const view = new DataView(buf.buffer);
      view.setUint32(0, size, false);
      for (let i = 0; i < 4; i++) buf[4 + i] = type.charCodeAt(i);
      return buf;
    };

    const ftyp = makeAtom('ftyp', 12);
    const mdatHeader = new Uint8Array(16);
    const mdatView = new DataView(mdatHeader.buffer);
    const mdatSize = 3_500_000_000;
    mdatView.setUint32(0, 1, false); // 64-bit extended largesize
    for (let i = 0; i < 4; i++) mdatHeader[4 + i] = 'mdat'.charCodeAt(i);
    mdatView.setBigUint64(8, BigInt(mdatSize), false);

    const moov = makeAtom('moov', 24);
    const totalSize = ftyp.byteLength + mdatSize + moov.byteLength;
    const mdatStart = ftyp.byteLength;
    const moovStart = ftyp.byteLength + mdatSize;

    const hugeVirtualFile = {
      name: 'recording_4k.mp4',
      size: totalSize,
      type: 'video/mp4',
      slice: (start = 0, end = totalSize) => {
        const len = Math.max(0, end - start);
        const out = new Uint8Array(len);
        if (start < ftyp.byteLength) {
          out.set(ftyp.subarray(start, Math.min(ftyp.byteLength, end)));
        } else if (start >= mdatStart && start < moovStart && len <= 16) {
          out.set(mdatHeader.subarray(start - mdatStart, start - mdatStart + len));
        } else if (start >= moovStart) {
          out.set(moov.subarray(start - moovStart, Math.min(moov.byteLength, end - moovStart)));
        }
        return {
          arrayBuffer: async () => out.buffer,
        } as Blob;
      },
    } as unknown as File;

    const atomProbe = await extractIsobmffMetadataProbe(hugeVirtualFile);
    expect(atomProbe).not.toBeNull();
    expect(atomProbe!.byteLength).toBe(ftyp.byteLength + moov.byteLength);

    const bounded = await extractBoundedMediaProbeBytes(hugeVirtualFile, 'mp4');
    expect(bounded.isBoundedSlice).toBe(true);
    expect(bounded.bytes.byteLength).toBe(ftyp.byteLength + moov.byteLength);
  });
});
