import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import {
  pngColorsForQuality,
  encodePngWithRust,
  encodeJpegWithRust,
  processImageBytesWithRust,
  compressPdfStructuralWithRust,
  mergePdfsWithRust,
  reorganizePdfWithRust,
  pdfPageCountWithRust,
  rotateAllPdfPagesWithRust,
  extractPdfPagesWithRust,
  cropPdfMarginsWithRust,
  computeFileHashesWithRust,
  createZipWithRust,
  inspectZipWithRust,
  resetRustCoreForTests,
} from '../utils/rustCore';
import { buildHardwareVideoEncoderArgs } from '../utils/desktopBridge';

describe('compactor-core Rust WASM engine', () => {
  beforeEach(() => {
    resetRustCoreForTests();
    vi.restoreAllMocks();
  });

  it('maps UI quality slider values to expected PNG color budgets', () => {
    expect(pngColorsForQuality(1.0)).toBe(0);
    expect(pngColorsForQuality(0.99)).toBe(0);
    expect(pngColorsForQuality(0.85)).toBe(256);
    expect(pngColorsForQuality(0.7)).toBe(128);
    expect(pngColorsForQuality(0.5)).toBe(64);
    expect(pngColorsForQuality(0.3)).toBe(32);
    expect(pngColorsForQuality(0.1)).toBe(16);
  });

  it('gracefully returns null when WASM fetch is unavailable before initialization', async () => {
    const rgba = new Uint8ClampedArray(4 * 4 * 4);
    const result = await encodePngWithRust(rgba, 4, 4, { quality: 0.8 });
    expect(result).toBeNull();
  });

  it('instantiates the compiled WASM binary and encodes lossless & quantized PNGs', async () => {
    const wasmPath = resolve(process.cwd(), 'src/wasm/compactor_core/compactor_core_bg.wasm');
    const wasmBytes = readFileSync(wasmPath);

    const mod = await import('../wasm/compactor_core/compactor_core');
    mod.initSync({ module: wasmBytes });

    expect(mod.coreVersion()).toBe('0.2.0');

    // Create a 32x32 textured RGBA buffer
    const width = 32;
    const height = 32;
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        rgba[i] = (x * 8) & 0xff;
        rgba[i + 1] = (y * 8) & 0xff;
        rgba[i + 2] = ((x + y) * 4) & 0xff;
        rgba[i + 3] = 255;
      }
    }

    const losslessBlob = await encodePngWithRust(rgba, width, height, {
      quality: 1.0,
      effort: 1,
      dither: false,
    });
    expect(losslessBlob).not.toBeNull();
    expect(losslessBlob?.type).toBe('image/png');
    const losslessHeader = new Uint8Array(await losslessBlob!.slice(0, 8).arrayBuffer());
    expect(Array.from(losslessHeader)).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

    const quantizedBlob = await encodePngWithRust(rgba, width, height, {
      quality: 0.3,
      effort: 1,
      dither: true,
    });
    expect(quantizedBlob).not.toBeNull();
    expect(quantizedBlob?.type).toBe('image/png');
    expect(quantizedBlob!.size).toBeGreaterThan(64);

    const jpegBlob = await encodeJpegWithRust(rgba, width, height, {
      quality: 0.85,
      dpi: 200,
    });
    expect(jpegBlob).not.toBeNull();
    expect(jpegBlob?.type).toBe('image/jpeg');
    const jpegBytes = new Uint8Array(await jpegBlob!.arrayBuffer());
    expect(Array.from(jpegBytes.slice(0, 2))).toEqual([0xff, 0xd8]);
    expect((jpegBytes[14] << 8) | jpegBytes[15]).toBe(200);

    // Headless file-to-file transform in Rust WASM (PNG -> rotated & resized JPEG)
    const srcPngBytes = new Uint8Array(await losslessBlob!.arrayBuffer());
    const transformed = await processImageBytesWithRust(srcPngBytes, {
      quality: 80,
      maxWidth: 16,
      rotation: 90,
      dpi: 150,
      formatMime: 'image/jpeg',
    });
    expect(transformed).not.toBeNull();
    expect(Array.from(transformed!.slice(0, 2))).toEqual([0xff, 0xd8]);
    expect((transformed![14] << 8) | transformed![15]).toBe(150);

    // Extended V2 pipeline with percentage crop & document scan filter
    const croppedScan = await processImageBytesWithRust(srcPngBytes, {
      quality: 85,
      cropLeftPct: 10,
      cropTopPct: 10,
      cropWidthPct: 50,
      cropHeightPct: 50,
      scanFilter: 'smart-scan',
      formatMime: 'image/png',
    });
    expect(croppedScan).not.toBeNull();
    expect(Array.from(croppedScan!.slice(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const view = new DataView(croppedScan!.buffer, croppedScan!.byteOffset, croppedScan!.byteLength);
    expect(view.getUint32(16, false)).toBe(16);
    expect(view.getUint32(20, false)).toBe(16);
  });

  it('merges, compresses, and reorganizes PDFs via Rust lopdf WASM', async () => {
    const wasmPath = resolve(process.cwd(), 'src/wasm/compactor_core/compactor_core_bg.wasm');
    const mod = await import('../wasm/compactor_core/compactor_core');
    mod.initSync({ module: readFileSync(wasmPath) });

    const makePdf = async (pages: number, title: string) => {
      const doc = await PDFDocument.create();
      doc.setTitle(title);
      for (let i = 0; i < pages; i++) doc.addPage([200, 300]);
      return new Uint8Array(await doc.save());
    };

    const pdfA = await makePdf(2, 'First');
    const pdfB = await makePdf(3, 'Second');

    const mergedBlob = await mergePdfsWithRust([pdfA, pdfB]);
    expect(mergedBlob).not.toBeNull();
    const mergedBytes = new Uint8Array(await mergedBlob!.arrayBuffer());
    expect(mod.pdfPageCount(mergedBytes)).toBe(5);

    const compressedBlob = await compressPdfStructuralWithRust(mergedBytes, true);
    expect(compressedBlob).not.toBeNull();
    const compressedBytes = new Uint8Array(await compressedBlob!.arrayBuffer());
    expect(mod.pdfPageCount(compressedBytes)).toBe(5);

    const reorganizedBlob = await reorganizePdfWithRust(compressedBytes, [
      { pageNum1Based: 5, rotDelta: 90 },
      { pageNum1Based: 1, rotDelta: 180 },
    ]);
    expect(reorganizedBlob).not.toBeNull();
    const reorgBytes = new Uint8Array(await reorganizedBlob!.arrayBuffer());
    expect(await pdfPageCountWithRust(reorgBytes)).toBe(2);

    const rotatedBlob = await rotateAllPdfPagesWithRust(compressedBytes, 90);
    expect(rotatedBlob).not.toBeNull();
    const rotatedBytes = new Uint8Array(await rotatedBlob!.arrayBuffer());
    expect(await pdfPageCountWithRust(rotatedBytes)).toBe(5);
    const rotatedDoc = await PDFDocument.load(rotatedBytes);
    expect(rotatedDoc.getPages().map((p) => p.getRotation().angle)).toEqual([90, 90, 90, 90, 90]);

    const extractedBlob = await extractPdfPagesWithRust(compressedBytes, [0, 2, 4]);
    expect(extractedBlob).not.toBeNull();
    expect(await pdfPageCountWithRust(new Uint8Array(await extractedBlob!.arrayBuffer()))).toBe(3);

    const croppedBlob = await cropPdfMarginsWithRust(compressedBytes, 10);
    expect(croppedBlob).not.toBeNull();
    const croppedDoc = await PDFDocument.load(await croppedBlob!.arrayBuffer());
    const box = croppedDoc.getPage(0).getCropBox();
    expect(box.x).toBeCloseTo(20, 1);
    expect(box.y).toBeCloseTo(30, 1);
    expect(box.width).toBeCloseTo(160, 1);
    expect(box.height).toBeCloseTo(240, 1);
  });

  it('streams hashes and builds/inspects safe ZIP archives in Rust WASM', async () => {
    const wasmPath = resolve(process.cwd(), 'src/wasm/compactor_core/compactor_core_bg.wasm');
    const mod = await import('../wasm/compactor_core/compactor_core');
    mod.initSync({ module: readFileSync(wasmPath) });

    const sampleText = 'Compactor Rust multi-hash verification payload!';
    const payload = new TextEncoder().encode(sampleText);

    const hashFromArray = await computeFileHashesWithRust(payload);
    expect(hashFromArray).not.toBeNull();
    expect(hashFromArray!.size).toBe(payload.byteLength);
    expect(hashFromArray!.sha256).toBe(createHash('sha256').update(payload).digest('hex'));
    expect(hashFromArray!.sha1).toBe(createHash('sha1').update(payload).digest('hex'));
    expect(hashFromArray!.sha512).toBe(createHash('sha512').update(payload).digest('hex'));

    const hashFromBlob = await computeFileHashesWithRust(new Blob([payload]));
    expect(hashFromBlob).toEqual(hashFromArray);

    const zipBlob = await createZipWithRust(
      [
        { name: '../../evil/secret.txt', bytes: new TextEncoder().encode('hello') },
        { name: 'nested/data.txt', bytes: new TextEncoder().encode('world') },
      ],
      6,
    );
    expect(zipBlob).not.toBeNull();
    const zipBytes = new Uint8Array(await zipBlob!.arrayBuffer());
    const inspected = await inspectZipWithRust(zipBytes);
    expect(inspected).not.toBeNull();
    expect(inspected!.map((e) => e.name)).toEqual(['evil/secret.txt', 'nested/data.txt']);
    expect(new TextDecoder().decode(inspected![0].data)).toBe('hello');
    expect(new TextDecoder().decode(inspected![1].data)).toBe('world');
  });

  it('selects optimal local hardware GPU encoder with CPU fallback plan', () => {
    const baseCaps = {
      isDesktop: true,
      engineVersion: '0.2.0',
      hasFfmpeg: true,
      hasFfprobe: true,
      hasLibreOffice: false,
      cpuThreads: 16,
    };

    const nvencPlan = buildHardwareVideoEncoderArgs(
      { ...baseCaps, hwVideoEncoders: ['h264_nvenc', 'h264_qsv'] },
      { format: 'mp4', crf: 24, preset: 'veryfast' },
    );
    expect(nvencPlan.encoderName).toBe('h264_nvenc');
    expect(nvencPlan.videoArgs).toContain('h264_nvenc');
    expect(nvencPlan.videoArgs).toContain('-spatial-aq');
    expect(nvencPlan.fallbackVideoArgs).toContain('libx264');
    expect(nvencPlan.fallbackVideoArgs).toContain('-threads');

    const nvencCappedPlan = buildHardwareVideoEncoderArgs(
      { ...baseCaps, hwVideoEncoders: ['h264_nvenc'] },
      { format: 'mp4', crf: 28, targetVideoBitrateKbps: 1400 },
    );
    expect(nvencCappedPlan.videoArgs).toContain('1400k');
    expect(nvencCappedPlan.fallbackVideoArgs).toContain('1400k');

    const cpuPlan = buildHardwareVideoEncoderArgs(
      { ...baseCaps, hwVideoEncoders: [] },
      { format: 'mp4', crf: 24 },
    );
    expect(cpuPlan.encoderName).toBe('libx264');
    expect(cpuPlan.videoArgs).toContain('libx264');

    const vp9Plan = buildHardwareVideoEncoderArgs(
      { ...baseCaps, hwVideoEncoders: ['h264_nvenc'] },
      { format: 'webm', crf: 30, videoBitrateKbps: 900 },
    );
    expect(vp9Plan.encoderName).toBe('libvpx-vp9');
    expect(vp9Plan.videoArgs).toContain('-row-mt');
  });
});
