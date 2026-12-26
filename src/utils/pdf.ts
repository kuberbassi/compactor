import { PDFDocument, rgb, StandardFonts, PDFPage, degrees as pdfLibDegrees } from 'pdf-lib';
import { encryptPDF } from '@pdfsmaller/pdf-encrypt';
import { decryptPDF } from '@pdfsmaller/pdf-decrypt';
import { extractRealPdfMarkdown, renderPdfPagesToCanvases, renderPdfPagesToImages } from './pdfRenderer';
import {
  compressPdfStructuralWithRust,
  cropPdfMarginsWithRust,
  extractPdfPagesWithRust,
  mergePdfsWithRust,
  pdfPageCountWithRust,
  processImageBytesWithRust,
  reorganizePdfWithRust,
  rotateAllPdfPagesWithRust,
} from './rustCore';
import { isTauriDesktop, processImageBatchWithDesktop } from './desktopBridge';
import { parseEncodedImageDimensions } from './image';
import { getOptimalConcurrency, runParallelPool } from './parallelPool';

const isPdfEncryptionError = (error: unknown): boolean => {
  const candidate = error as { name?: string; message?: string };
  const message = String(candidate?.message || error).toLowerCase();
  return candidate?.name === 'EncryptedPDFError' || message.includes('encrypt') || message.includes('password');
};

export interface PageOrganizeSpec {
  originalIndex: number;
  rotation: number; // 0, 90, 180, 270
}

/**
 * Gets page count from a PDF File
 */
export const getPdfPageCount = async (file: File): Promise<number> => {
  try {
    const arrayBuffer = await file.arrayBuffer();
    const rustCount = await pdfPageCountWithRust(new Uint8Array(arrayBuffer));
    if (rustCount !== null && rustCount > 0) return rustCount;
    const pdf = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
    return pdf.getPageCount();
  } catch (e) {
    console.error('Failed to get page count:', e);
    return 1;
  }
};

/**
 * Detects if a PDF file is password protected / encrypted
 */
export const checkPdfEncryptionStatus = async (
  file: File
): Promise<{ isEncrypted: boolean; pageCount: number }> => {
  const arrayBuffer = await file.arrayBuffer();
  try {
    const pdf = await PDFDocument.load(arrayBuffer);
    return { isEncrypted: false, pageCount: pdf.getPageCount() };
  } catch (e: any) {
    const isEncrypted = isPdfEncryptionError(e);
    
    let count = 1;
    try {
      const pdfIgnore = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
      count = pdfIgnore.getPageCount();
    } catch {}

    return { isEncrypted, pageCount: count };
  }
};

/**
 * Merges multiple PDF Files into a single Blob
 */
export const mergePdfs = async (files: File[]): Promise<Blob> => {
  const buffers = await Promise.all(files.map(async (file) => new Uint8Array(await file.arrayBuffer())));
  const rustMerged = await mergePdfsWithRust(buffers);
  if (rustMerged) return rustMerged;

  const mergedPdf = await PDFDocument.create();

  for (const bytes of buffers) {
    const pdf = await PDFDocument.load(bytes);
    const copiedPages = await mergedPdf.copyPages(pdf, pdf.getPageIndices());
    copiedPages.forEach((page) => mergedPdf.addPage(page));
  }

  const pdfBytes = await mergedPdf.save({ useObjectStreams: true });
  return new Blob([pdfBytes as any], { type: 'application/pdf' });
};

/**
 * Rotates ALL pages in a PDF document by a fixed degree clockwise (90, 180, 270)
 */
export const rotatePdfAllPages = async (
  file: File,
  degrees: 90 | 180 | 270
): Promise<Blob> => {
  const arrayBuffer = await file.arrayBuffer();
  const rustRotated = await rotateAllPdfPagesWithRust(new Uint8Array(arrayBuffer), degrees);
  if (rustRotated) return rustRotated;

  const pdf = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
  pdf.getPages().forEach((page) => {
    const current = (page.getRotation().angle || 0) as number;
    const newAngle = (current + degrees) % 360;
    page.setRotation(pdfLibDegrees(newAngle));
  });
  const pdfBytes = await pdf.save({ useObjectStreams: true });
  return new Blob([pdfBytes as any], { type: 'application/pdf' });
};

/**
 * Reorganizes, rotates, and extracts selected pages from a single PDF
 */
export const reorganizePdfPages = async (
  file: File,
  specs: PageOrganizeSpec[]
): Promise<Blob> => {
  const arrayBuffer = await file.arrayBuffer();
  const rustReorganized = await reorganizePdfWithRust(
    new Uint8Array(arrayBuffer),
    specs.map((s) => ({
      pageNum1Based: s.originalIndex + 1,
      rotDelta: s.rotation || 0,
    })),
  );
  if (rustReorganized) return rustReorganized;

  const srcPdf = await PDFDocument.load(arrayBuffer);
  const newPdf = await PDFDocument.create();

  const indicesToCopy = specs.map((s) => s.originalIndex);
  const copiedPages = await newPdf.copyPages(srcPdf, indicesToCopy);

  copiedPages.forEach((page, i) => {
    const rot = specs[i].rotation || 0;
    if (rot !== 0) {
      const currentRot = page.getRotation().angle;
      page.setRotation(pdfLibDegrees((currentRot + rot) % 360));
    }
    newPdf.addPage(page);
  });

  const pdfBytes = await newPdf.save({ useObjectStreams: true });
  return new Blob([pdfBytes as any], { type: 'application/pdf' });
};

/**
 * Extracts specific pages from a PDF File by 0-based page indices
 */
export const extractPdfPages = async (file: File, pageIndices: number[]): Promise<Blob> => {
  const arrayBuffer = await file.arrayBuffer();
  const rustExtracted = await extractPdfPagesWithRust(new Uint8Array(arrayBuffer), pageIndices);
  if (rustExtracted) return rustExtracted;

  const pdf = await PDFDocument.load(arrayBuffer);
  const newPdf = await PDFDocument.create();

  const copiedPages = await newPdf.copyPages(pdf, pageIndices);
  copiedPages.forEach((page) => newPdf.addPage(page));

  const pdfBytes = await newPdf.save({ useObjectStreams: true });
  return new Blob([pdfBytes as any], { type: 'application/pdf' });
};

/**
 * Pixel-Perfect Document Scan Filter Engine
 */
export const applyDocumentScanFilter = (
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  filterType: 'original' | 'smart-scan' | 'camscanner' | 'whiteboard' | 'bw' | 'vibrant'
) => {
  if (filterType === 'original') return;

  const imgData = ctx.getImageData(0, 0, width, height);
  const d = imgData.data;
  const totalPixels = width * height;

  if (filterType === 'smart-scan' || filterType === 'camscanner') {
    for (let i = 0; i < d.length; i += 4) {
      let r = d[i];
      let g = d[i + 1];
      let b = d[i + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;

      if (lum > 150) {
        const f = (lum - 150) / 105;
        r = Math.min(255, r + (255 - r) * f * 1.3);
        g = Math.min(255, g + (255 - g) * f * 1.3);
        b = Math.min(255, b + (255 - b) * f * 1.3);
      } else {
        const f = (150 - lum) / 150;
        r = Math.max(0, r - r * f * 0.4);
        g = Math.max(0, g - g * f * 0.4);
        b = Math.max(0, b - b * f * 0.4);
      }

      d[i] = Math.min(255, Math.max(0, r));
      d[i + 1] = Math.min(255, Math.max(0, g));
      d[i + 2] = Math.min(255, Math.max(0, b));
    }
  } else if (filterType === 'whiteboard') {
    for (let i = 0; i < d.length; i += 4) {
      let r = d[i];
      let g = d[i + 1];
      let b = d[i + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;

      if (lum > 135) {
        r = 255; g = 255; b = 255;
      } else {
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        if (maxC - minC < 25) {
          r = 0; g = 0; b = 0;
        } else {
          r = r < maxC ? Math.max(0, r - 35) : Math.min(255, r + 25);
          g = g < maxC ? Math.max(0, g - 35) : Math.min(255, g + 25);
          b = b < maxC ? Math.max(0, b - 35) : Math.min(255, b + 25);
        }
      }
      d[i] = r; d[i + 1] = g; d[i + 2] = b;
    }
  } else if (filterType === 'bw') {
    let sumLum = 0;
    for (let i = 0; i < d.length; i += 4) {
      sumLum += (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
    }
    const avgLum = sumLum / totalPixels;
    const threshold = Math.min(195, Math.max(100, avgLum * 0.9));

    for (let i = 0; i < d.length; i += 4) {
      const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      const val = lum < threshold ? 0 : 255;
      d[i] = val; d[i + 1] = val; d[i + 2] = val;
    }
  } else if (filterType === 'vibrant') {
    for (let i = 0; i < d.length; i += 4) {
      let r = d[i]; let g = d[i + 1]; let b = d[i + 2];
      const avg = (r + g + b) / 3;
      r = Math.min(255, Math.max(0, avg + (r - avg) * 1.5));
      g = Math.min(255, Math.max(0, avg + (g - avg) * 1.5));
      b = Math.min(255, Math.max(0, avg + (b - avg) * 1.5));
      d[i] = Math.min(255, Math.max(0, r));
      d[i + 1] = Math.min(255, Math.max(0, g));
      d[i + 2] = Math.min(255, Math.max(0, b));
    }
  }

  ctx.putImageData(imgData, 0, 0);
};

/**
 * Compiles PNG/JPG/WebP/BMP image files into a single PDF with Smart Scan document filters
 */
export const imagesToPdf = async (
  imageFiles: File[],
  options?: {
    orientation?: 'auto' | 'portrait' | 'landscape';
    pageSize?: 'fit' | 'a4' | 'letter';
    margin?: 'none' | 'small' | 'big';
    filter?: 'original' | 'smart-scan' | 'camscanner' | 'whiteboard' | 'bw' | 'vibrant';
    rotations?: number[];
  }
): Promise<Blob> => {
  const pdf = await PDFDocument.create();
  const orientationOpt = options?.orientation || 'auto';
  const pageSizeOpt = options?.pageSize || 'fit';
  const marginOpt = options?.margin || 'none';
  const filterOpt = options?.filter || 'original';

  const marginMap = { none: 0, small: 20, big: 45 };
  const margin = marginMap[marginOpt] || 0;

  type PreparedPdfImage = { buffer: ArrayBuffer; width: number; height: number; isPng: boolean };
  const preparedSlots = new Array<PreparedPdfImage | null>(imageFiles.length).fill(null);

  const isRustBatchable = (file: File): boolean => {
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    const mime = file.type.toLowerCase();
    if (ext === 'heic' || ext === 'heif' || ext === 'svg' || mime.includes('heic') || mime.includes('heif') || mime.includes('svg')) {
      return false;
    }
    return ['jpg', 'jpeg', 'png', 'webp'].includes(ext) || mime === 'image/jpeg' || mime === 'image/png' || mime === 'image/webp';
  };

  if (isTauriDesktop()) {
    const batchableIndices = imageFiles
      .map((f, idx) => (isRustBatchable(f) ? idx : -1))
      .filter((idx) => idx >= 0);

    const MAX_BATCH_BYTES = 40 * 1024 * 1024;
    let cursor = 0;
    while (cursor < batchableIndices.length) {
      const groupIndices: number[] = [];
      let groupBytes = 0;
      while (cursor < batchableIndices.length) {
        const idx = batchableIndices[cursor];
        const candidateSize = imageFiles[idx].size;
        if (groupIndices.length > 0 && groupBytes + candidateSize > MAX_BATCH_BYTES) break;
        groupIndices.push(idx);
        groupBytes += candidateSize;
        cursor += 1;
      }

      try {
        const payload = await Promise.all(
          groupIndices.map(async (idx) => {
            const rotation = ((options?.rotations?.[idx] || 0) % 360 + 360) % 360;
            return {
              bytes: new Uint8Array(await imageFiles[idx].arrayBuffer()),
              options: {
                quality: 92,
                rotation,
                format: 'image/jpeg',
                scanFilter: filterOpt,
              },
            };
          }),
        );
        const batchOut = await processImageBatchWithDesktop(payload);
        if (batchOut && batchOut.length === groupIndices.length) {
          groupIndices.forEach((idx, gIdx) => {
            const item = batchOut[gIdx];
            if (item && item.bytes.byteLength > 0 && item.width > 0 && item.height > 0) {
              const copy = new Uint8Array(item.bytes);
              preparedSlots[idx] = {
                buffer: copy.buffer,
                width: item.width,
                height: item.height,
                isPng: item.mime === 'image/png',
              };
            }
          });
        }
      } catch {
        // Fallback smoothly to per-item WASM / Canvas below
      }
    }
  }

  const remainingIndices = imageFiles
    .map((_, idx) => (preparedSlots[idx] === null ? idx : -1))
    .filter((idx) => idx >= 0);

  await runParallelPool(
    remainingIndices,
    async (index) => {
      const file = imageFiles[index];
      const rotation = ((options?.rotations?.[index] || 0) % 360 + 360) % 360;

      if (isRustBatchable(file)) {
        try {
          const rawBytes = new Uint8Array(await file.arrayBuffer());
          const rustBytes = await processImageBytesWithRust(rawBytes, {
            quality: 92,
            rotation,
            formatMime: 'image/jpeg',
            scanFilter: filterOpt,
          });
          if (rustBytes && rustBytes.byteLength > 0) {
            const dims = parseEncodedImageDimensions(rustBytes);
            if (dims && dims.width > 0 && dims.height > 0) {
              const copy = new Uint8Array(rustBytes);
              preparedSlots[index] = {
                buffer: copy.buffer,
                width: dims.width,
                height: dims.height,
                isPng: false,
              };
              return preparedSlots[index]!;
            }
          }
        } catch {
          // Fall back cleanly to canvas rendering below
        }
      }

      const fallbackImg = await new Promise<PreparedPdfImage>((resolve) => {
        const img = new Image();
        const url = URL.createObjectURL(file);
        img.onload = () => {
          URL.revokeObjectURL(url);
          const sourceWidth = img.naturalWidth || img.width || 800;
          const sourceHeight = img.naturalHeight || img.height || 600;
          const isQuarterTurn = rotation === 90 || rotation === 270;
          const width = isQuarterTurn ? sourceHeight : sourceWidth;
          const height = isQuarterTurn ? sourceWidth : sourceHeight;
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.save();
            ctx.translate(width / 2, height / 2);
            ctx.rotate((rotation * Math.PI) / 180);
            ctx.drawImage(img, -sourceWidth / 2, -sourceHeight / 2);
            ctx.restore();

            if (filterOpt !== 'original') {
              applyDocumentScanFilter(ctx, width, height, filterOpt);
            }
          }
          canvas.toBlob(async (blob) => {
            canvas.width = 0;
            canvas.height = 0;
            if (blob) {
              const buf = await blob.arrayBuffer();
              resolve({ buffer: buf, width, height, isPng: false });
            } else {
              const buf = await file.arrayBuffer();
              resolve({ buffer: buf, width, height, isPng: file.type.includes('png') });
            }
          }, 'image/jpeg', 0.95);
        };
        img.onerror = async () => {
          URL.revokeObjectURL(url);
          const buf = await file.arrayBuffer();
          resolve({ buffer: buf, width: 800, height: 600, isPng: file.type.includes('png') });
        };
        img.src = url;
      });
      preparedSlots[index] = fallbackImg;
      return fallbackImg;
    },
    { concurrency: getOptimalConcurrency(16, true) },
  );

  for (const imgData of preparedSlots) {
    if (!imgData) continue;

    const image = imgData.isPng 
      ? await pdf.embedPng(imgData.buffer) 
      : await pdf.embedJpg(imgData.buffer);

    const rawW = imgData.width;
    const rawH = imgData.height;

    let pageWidth = rawW;
    let pageHeight = rawH;

    if (pageSizeOpt === 'fit') {
      pageWidth = rawW + margin * 2;
      pageHeight = rawH + margin * 2;
    } else {
      if (pageSizeOpt === 'a4') {
        pageWidth = 595.28;
        pageHeight = 841.89;
      } else if (pageSizeOpt === 'letter') {
        pageWidth = 612.00;
        pageHeight = 792.00;
      }

      let isLandscape = false;
      if (orientationOpt === 'landscape') {
        isLandscape = true;
      } else if (orientationOpt === 'portrait') {
        isLandscape = false;
      } else {
        isLandscape = rawW > rawH;
      }

      if (isLandscape && pageWidth < pageHeight) {
        const temp = pageWidth;
        pageWidth = pageHeight;
        pageHeight = temp;
      } else if (!isLandscape && pageWidth > pageHeight) {
        const temp = pageWidth;
        pageWidth = pageHeight;
        pageHeight = temp;
      }
    }

    const page = pdf.addPage([pageWidth, pageHeight]);

    const drawAreaWidth = Math.max(pageWidth - margin * 2, 10);
    const drawAreaHeight = Math.max(pageHeight - margin * 2, 10);

    const imgAspect = rawW / rawH;
    const areaAspect = drawAreaWidth / drawAreaHeight;

    let drawW = drawAreaWidth;
    let drawH = drawAreaHeight;

    if (imgAspect > areaAspect) {
      drawW = drawAreaWidth;
      drawH = drawAreaWidth / imgAspect;
    } else {
      drawH = drawAreaHeight;
      drawW = drawAreaHeight * imgAspect;
    }

    const x = margin + (drawAreaWidth - drawW) / 2;
    const y = margin + (drawAreaHeight - drawH) / 2;

    page.drawImage(image, {
      x,
      y,
      width: drawW,
      height: drawH,
    });
  }

  const pdfBytes = await pdf.save({ useObjectStreams: true });
  return new Blob([pdfBytes as any], { type: 'application/pdf' });
};

/**
 * Compress PDF by re-saving with object streams enabled
 */
export interface PdfCompressOptions {
  preset?: 'light' | 'balanced' | 'maximum';
  mode?: 'lossless' | 'dpi' | 'target';
  dpi?: number;
  jpegQuality?: number;
  targetSizeKB?: number;
  removeMetadata?: boolean;
}

const finalizePdfDocument = async (
  output: PDFDocument,
  baseTitle: string,
  removeMetadata?: boolean
): Promise<Blob> => {
  if (removeMetadata) {
    output.setTitle('');
    output.setAuthor('');
    output.setSubject('');
    output.setKeywords([]);
  } else {
    output.setTitle(baseTitle);
  }
  output.setCreator('Compactor');
  output.setProducer('Compactor');
  const bytes = await output.save({ useObjectStreams: true });
  return new Blob([new Uint8Array(bytes)], { type: 'application/pdf' });
};

const encodeCanvasesToPdfBlob = async (
  renderedCanvases: Array<{ pageNumber: number; canvas: HTMLCanvasElement }>,
  pageSizes: Array<{ width: number; height: number }>,
  baseTitle: string,
  jpegQuality: number,
  removeMetadata?: boolean
): Promise<Blob> => {
  const clampedQ = Math.max(0.1, Math.min(1, jpegQuality));
  const encodedBuffers = await runParallelPool(
    renderedCanvases,
    ({ pageNumber, canvas }) =>
      new Promise<ArrayBuffer>((resolve, reject) => {
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              reject(new Error(`Failed to encode PDF page ${pageNumber}`));
              return;
            }
            void blob.arrayBuffer().then(resolve, reject);
          },
          'image/jpeg',
          clampedQ,
        );
      }),
    { concurrency: getOptimalConcurrency(8, true) },
  );

  const output = await PDFDocument.create();
  for (let index = 0; index < encodedBuffers.length; index += 1) {
    const item = encodedBuffers[index];
    if (item.status !== 'fulfilled') {
      throw item.reason;
    }
    const { width, height } = pageSizes[index];
    const image = await output.embedJpg(item.value);
    const page = output.addPage([width, height]);
    page.drawImage(image, { x: 0, y: 0, width, height });
  }

  return finalizePdfDocument(output, baseTitle, removeMetadata);
};

const releaseRenderedCanvases = (canvases: Array<{ canvas: HTMLCanvasElement }>) => {
  for (const { canvas } of canvases) {
    canvas.width = 0;
    canvas.height = 0;
  }
};

const renderAndCompressPdfForDpi = async (
  file: File,
  sourcePageSizes: Array<{ width: number; height: number }>,
  dpi: number,
  jpegQuality: number,
  removeMetadata?: boolean
): Promise<Blob> => {
  const baseTitle = file.name.replace(/\.pdf$/i, '');
  if (typeof renderPdfPagesToCanvases === 'function') {
    const canvases = await renderPdfPagesToCanvases(file, dpi / 72);
    try {
      return await encodeCanvasesToPdfBlob(canvases, sourcePageSizes, baseTitle, jpegQuality, removeMetadata);
    } finally {
      releaseRenderedCanvases(canvases);
    }
  }

  const renderedPages = await renderPdfPagesToImages(file, 'jpg', dpi / 72, jpegQuality);
  const output = await PDFDocument.create();
  try {
    for (let index = 0; index < renderedPages.length; index += 1) {
      const rendered = renderedPages[index];
      const { width, height } = sourcePageSizes[index];
      const image = await output.embedJpg(await rendered.blob.arrayBuffer());
      const page = output.addPage([width, height]);
      page.drawImage(image, { x: 0, y: 0, width, height });
    }
    return finalizePdfDocument(output, baseTitle, removeMetadata);
  } finally {
    renderedPages.forEach(page => URL.revokeObjectURL(page.url));
  }
};

export const compressPdf = async (
  file: File,
  options: PdfCompressOptions = {}
): Promise<Blob> => {
  const arrayBuffer = await file.arrayBuffer();
  const mode = options.mode ?? 'lossless';

  const runStructural = async (): Promise<Blob> => {
    if (options.preset !== 'light') {
      const rustBlob = await compressPdfStructuralWithRust(new Uint8Array(arrayBuffer), Boolean(options.removeMetadata));
      if (rustBlob && rustBlob.size < file.size) {
        return rustBlob;
      }
    }
    const pdf = await PDFDocument.load(arrayBuffer);
    if (options.removeMetadata) {
      pdf.setTitle('');
      pdf.setAuthor('');
      pdf.setSubject('');
      pdf.setKeywords([]);
      pdf.setProducer('Compactor');
      pdf.setCreator('Compactor');
    }
    const pdfBytes = await pdf.save({
      useObjectStreams: options.preset !== 'light',
      addDefaultPage: false,
      updateFieldAppearances: false,
    });
    const optimized = new Blob([pdfBytes as any], { type: 'application/pdf' });
    return optimized.size < file.size
      ? optimized
      : file.slice(0, file.size, 'application/pdf');
  };

  if (mode === 'lossless') {
    return runStructural();
  }

  const sourceDoc = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
  const sourcePageSizes = sourceDoc.getPages().map((page) => page.getSize());

  if (mode === 'dpi') {
    const dpi = Math.max(50, Math.min(300, Math.round(options.dpi ?? 150)));
    const defaultQ = options.preset === 'light' ? 0.88 : options.preset === 'maximum' ? 0.65 : 0.78;
    const jpegQuality = options.jpegQuality ?? defaultQ;
    const rasterized = await renderAndCompressPdfForDpi(file, sourcePageSizes, dpi, jpegQuality, options.removeMetadata);
    return rasterized.size < file.size
      ? rasterized
      : runStructural();
  }

  // Target size mode (e.g. 100 KB / 200 KB govt portal limits)
  const targetKB = Math.max(10, options.targetSizeKB ?? 200);
  const targetBytes = targetKB * 1024;

  // Try lossless first if it already meets the target
  const structural = await runStructural();
  if (structural.size <= targetBytes) {
    return structural;
  }

  // Render pages ONCE per DPI step and binary-search JPEG quality against the cached canvases
  const baseTitle = file.name.replace(/\.pdf$/i, '');
  const dpiSteps = [150, 120, 96, 72, 56, 48, 36];
  let bestBlob: Blob | null = null;

  const findBestQuality = async (
    floorQ: number,
    encodeAtQuality: (quality: number) => Promise<Blob>,
  ): Promise<{ withinTarget: boolean; blob: Blob }> => {
    const floorBlob = await encodeAtQuality(floorQ);
    if (floorBlob.size > targetBytes) {
      return { withinTarget: false, blob: floorBlob };
    }

    let lowQ = floorQ;
    let highQ = 0.88;
    let matched = floorBlob;
    for (let iter = 0; iter < 4; iter += 1) {
      const midQ = (lowQ + highQ) / 2;
      const candidate = await encodeAtQuality(midQ);
      if (candidate.size <= targetBytes) {
        matched = candidate;
        lowQ = midQ;
      } else {
        highQ = midQ;
      }
    }
    return { withinTarget: true, blob: matched };
  };

  for (const dpi of dpiSteps) {
    const floorQ = dpi <= 48 ? 0.35 : 0.5;
    let outcome: { withinTarget: boolean; blob: Blob };
    if (typeof renderPdfPagesToCanvases === 'function') {
      const canvases = await renderPdfPagesToCanvases(file, dpi / 72);
      try {
        outcome = await findBestQuality(floorQ, (q) =>
          encodeCanvasesToPdfBlob(canvases, sourcePageSizes, baseTitle, q, options.removeMetadata),
        );
      } finally {
        releaseRenderedCanvases(canvases);
      }
    } else {
      outcome = await findBestQuality(floorQ, (q) =>
        renderAndCompressPdfForDpi(file, sourcePageSizes, dpi, q, options.removeMetadata),
      );
    }
    if (outcome.withinTarget) return outcome.blob;
    if (!bestBlob || outcome.blob.size < bestBlob.size) {
      bestBlob = outcome.blob;
    }
  }

  // Final fallback at lowest DPI & aggressive quality
  const minBlob = await renderAndCompressPdfForDpi(file, sourcePageSizes, 36, 0.22, options.removeMetadata);
  const smallest = bestBlob && bestBlob.size < minBlob.size ? bestBlob : minBlob;
  if (smallest.size <= targetBytes || smallest.size < file.size) {
    return smallest;
  }
  throw new Error(`Could not compress PDF under ${targetKB} KB while keeping pages legible. Try a slightly larger target or split pages first.`);
};

/**
 * Advanced Watermark PDF
 */
export const watermarkPdfAdvanced = async (
  file: File,
  options: {
    text: string;
    color?: 'red' | 'blue' | 'black' | 'gray';
    position?: 'diagonal' | 'header' | 'footer' | 'pattern';
    opacity?: number;
  }
): Promise<Blob> => {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await PDFDocument.load(arrayBuffer);
  const pages = pdf.getPages();
  const font = await pdf.embedFont(StandardFonts.HelveticaBold);

  const text = options.text || 'CONFIDENTIAL';
  const colorType = options.color || 'red';
  const position = options.position || 'diagonal';
  const opacity = options.opacity !== undefined ? options.opacity : 0.35;

  let textColor = rgb(0.9, 0.1, 0.1);
  if (colorType === 'blue') textColor = rgb(0.1, 0.3, 0.9);
  if (colorType === 'black') textColor = rgb(0.1, 0.1, 0.1);
  if (colorType === 'gray') textColor = rgb(0.5, 0.5, 0.5);

  pages.forEach((page) => {
    const { width, height } = page.getSize();

    if (position === 'pattern') {
      const fontSize = 16;
      const textWidth = font.widthOfTextAtSize(text, fontSize);
      const stepX = Math.max(textWidth + 50, 130);
      const stepY = 110;

      for (let x = -40; x < width + 100; x += stepX) {
        for (let y = -40; y < height + 100; y += stepY) {
          page.drawText(text, {
            x,
            y,
            size: fontSize,
            font,
            color: textColor,
            opacity: opacity * 0.7,
            rotate: { type: 'degrees', angle: 30 } as any,
          });
        }
      }
    } else {
      const fontSize = position === 'diagonal' ? 42 : 24;
      const textWidth = font.widthOfTextAtSize(text, fontSize);

      if (position === 'diagonal') {
        page.drawText(text, {
          x: width / 2 - textWidth / 2,
          y: height / 2,
          size: fontSize,
          font,
          color: textColor,
          opacity,
          rotate: { type: 'degrees', angle: 45 } as any,
        });
      } else if (position === 'header') {
        page.drawText(text, {
          x: width / 2 - textWidth / 2,
          y: height - 40,
          size: fontSize,
          font,
          color: textColor,
          opacity,
        });
      } else if (position === 'footer') {
        page.drawText(text, {
          x: width / 2 - textWidth / 2,
          y: 30,
          size: fontSize,
          font,
          color: textColor,
          opacity,
        });
      }
    }
  });

  const pdfBytes = await pdf.save({ useObjectStreams: true });
  return new Blob([pdfBytes as any], { type: 'application/pdf' });
};

/**
 * Adds Page Numbers to Header or Footer
 */
export const addPageNumbersToPdf = async (
  file: File,
  position: 'top' | 'bottom' = 'bottom'
): Promise<Blob> => {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await PDFDocument.load(arrayBuffer);
  const pages = pdf.getPages();
  const total = pages.length;

  pages.forEach((page, index) => {
    const { width, height } = page.getSize();
    const text = `Page ${index + 1} of ${total}`;
    page.drawText(text, {
      x: width / 2 - 25,
      y: position === 'bottom' ? 30 : height - 30,
      size: 10,
      color: rgb(0.5, 0.5, 0.5),
    });
  });
  const pdfBytes = await pdf.save({ useObjectStreams: true });
  return new Blob([pdfBytes as any], { type: 'application/pdf' });
};

export { removePdfMetadata } from './pdfMetadata';

/**
 * Crops margins off PDF pages
 */
export const cropPdfMargins = async (file: File, marginPct: number): Promise<Blob> => {
  const arrayBuffer = await file.arrayBuffer();
  const rustCropped = await cropPdfMarginsWithRust(new Uint8Array(arrayBuffer), marginPct);
  if (rustCropped) return rustCropped;

  const pdf = await PDFDocument.load(arrayBuffer);
  const pages = pdf.getPages();
  pages.forEach((page) => {
    const { width, height } = page.getSize();
    const dx = width * (marginPct / 100);
    const dy = height * (marginPct / 100);
    page.setCropBox(dx, dy, width - dx * 2, height - dy * 2);
  });
  const pdfBytes = await pdf.save({ useObjectStreams: true });
  return new Blob([pdfBytes as any], { type: 'application/pdf' });
};

export interface PdfFormFieldInfo {
  name: string;
  type: 'text' | 'checkbox' | 'dropdown' | 'radio' | 'button' | 'unknown';
  value: string | boolean;
}

/**
 * Inspects all interactive form fields within a PDF.
 */
export const getPdfFormFields = async (file: File): Promise<PdfFormFieldInfo[]> => {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
  const form = pdf.getForm();
  const fields = form.getFields();

  return fields.map((f) => {
    const name = f.getName();
    const constructorName = f.constructor.name;
    let type: PdfFormFieldInfo['type'] = 'unknown';
    let value: string | boolean = '';

    if (constructorName.includes('PDFTextField')) {
      type = 'text';
      try { value = (f as any).getText() || ''; } catch {}
    } else if (constructorName.includes('PDFCheckBox')) {
      type = 'checkbox';
      try { value = (f as any).isChecked(); } catch {}
    } else if (constructorName.includes('PDFDropdown')) {
      type = 'dropdown';
      try { value = (f as any).getSelected()?.[0] || ''; } catch {}
    } else if (constructorName.includes('PDFRadioGroup')) {
      type = 'radio';
      try { value = (f as any).getSelected() || ''; } catch {}
    } else if (constructorName.includes('PDFButton')) {
      type = 'button';
    }

    return { name, type, value };
  });
};

/**
 * Populates interactive PDF form fields with user-provided data.
 */
export const fillPdfFormFields = async (
  file: File,
  values: Record<string, string | boolean>,
  flattenAfterFill: boolean = false
): Promise<Blob> => {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
  const form = pdf.getForm();

  for (const [name, val] of Object.entries(values)) {
    try {
      const field = form.getField(name);
      if (!field) continue;
      const cName = field.constructor.name;

      if (cName.includes('PDFTextField')) {
        (field as any).setText(String(val));
      } else if (cName.includes('PDFCheckBox')) {
        if (val) (field as any).check();
        else (field as any).uncheck();
      } else if (cName.includes('PDFDropdown')) {
        (field as any).select(String(val));
      } else if (cName.includes('PDFRadioGroup')) {
        (field as any).select(String(val));
      }
    } catch (e) {
      console.warn(`Could not set field "${name}":`, e);
    }
  }

  if (flattenAfterFill) {
    try {
      form.flatten();
    } catch {}
  }

  const pdfBytes = await pdf.save({ useObjectStreams: true });
  return new Blob([pdfBytes as any], { type: 'application/pdf' });
};

/**
 * Creates PDF Form fields
 */
export const createPdfForm = async (file: File): Promise<Blob> => {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await PDFDocument.load(arrayBuffer);
  const form = pdf.getForm();
  const page = pdf.getPages()[0];
  if (page) {
    const { width } = page.getSize();
    const textField = form.createTextField('user.signature');
    textField.setText('Fillable Form Signature Block');
    textField.addToPage(page, { x: 50, y: 100, width: width - 100, height: 35 });
  }
  const pdfBytes = await pdf.save({ useObjectStreams: true });
  return new Blob([pdfBytes as any], { type: 'application/pdf' });
};

/**
 * Flattens all interactive PDF form fields into permanent uneditable vector graphics
 */
export const flattenPdfForm = async (file: File): Promise<Blob> => {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
  try {
    const form = pdf.getForm();
    form.flatten();
  } catch (e) {
    console.warn("Form flatten notice:", e);
  }

  const pdfBytes = await pdf.save({ useObjectStreams: true });
  return new Blob([pdfBytes as any], { type: 'application/pdf' });
};

/**
 * Renders every page into a new image-only PDF. Unlike form flattening, this
 * intentionally removes the selectable text layer and all interactive objects.
 */
export const flattenPdfCompletely = async (
  file: File,
  quality: 'standard' | 'high' | 'print' = 'high',
): Promise<Blob> => {
  const scale = quality === 'standard' ? 1.5 : quality === 'print' ? 3 : 2.25;
  const renderedPages = await renderPdfPagesToImages(file, 'jpg', scale);
  const source = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
  const output = await PDFDocument.create();

  try {
    for (let index = 0; index < renderedPages.length; index += 1) {
      const rendered = renderedPages[index];
      const sourcePage = source.getPage(index);
      const { width, height } = sourcePage.getSize();
      const image = await output.embedJpg(await rendered.blob.arrayBuffer());
      const page = output.addPage([width, height]);
      page.drawImage(image, { x: 0, y: 0, width, height });
    }

    output.setTitle(file.name.replace(/\.pdf$/i, ''));
    output.setCreator('Compactor');
    output.setProducer('Compactor complete PDF flattener');
    return new Blob([new Uint8Array(await output.save({ useObjectStreams: true }))], { type: 'application/pdf' });
  } finally {
    renderedPages.forEach(page => URL.revokeObjectURL(page.url));
  }
};

/**
 * Adds Pre-designed Vector Document Stamps (APPROVED, CONFIDENTIAL, FINAL DRAFT, EXPIRED, PAID, CANCELLED)
 */
export const addVectorStampToPdf = async (
  file: File,
  options: {
    preset: 'APPROVED' | 'CONFIDENTIAL' | 'FINAL DRAFT' | 'EXPIRED' | 'PAID' | 'CANCELLED';
    targetPages?: 'last-page' | 'first-page' | 'all-pages';
    position?: 'bottom-right' | 'bottom-left' | 'top-right' | 'center';
  }
): Promise<Blob> => {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await PDFDocument.load(arrayBuffer);
  const font = await pdf.embedFont(StandardFonts.HelveticaBold);
  const pages = pdf.getPages();

  let pagesToStamp: PDFPage[] = [];
  if (options.targetPages === 'first-page') pagesToStamp = [pages[0]];
  else if (options.targetPages === 'all-pages') pagesToStamp = pages;
  else pagesToStamp = [pages[pages.length - 1]];

  const stampColorMap = {
    'APPROVED': rgb(0.05, 0.65, 0.3),    // Emerald Green
    'CONFIDENTIAL': rgb(0.85, 0.1, 0.1), // Crimson Red
    'FINAL DRAFT': rgb(0.1, 0.4, 0.85),  // Royal Blue
    'EXPIRED': rgb(0.85, 0.4, 0.05),     // Amber Orange
    'PAID': rgb(0.05, 0.6, 0.5),         // Teal Green
    'CANCELLED': rgb(0.7, 0.1, 0.1),     // Deep Red
  };

  const stampColor = stampColorMap[options.preset] || rgb(0.8, 0.1, 0.1);
  const presetText = options.preset;

  pagesToStamp.forEach((page) => {
    if (!page) return;
    const { width, height } = page.getSize();
    let x = width - 190;
    let y = 70;

    if (options.position === 'bottom-left') { x = 50; y = 70; }
    else if (options.position === 'top-right') { x = width - 190; y = height - 90; }
    else if (options.position === 'center') { x = width / 2 - 80; y = height / 2; }

    const textWidth = font.widthOfTextAtSize(presetText, 14);
    const rectW = Math.max(textWidth + 24, 130);
    const rectH = 34;

    // Double-border vector stamp frame
    page.drawRectangle({
      x,
      y,
      width: rectW,
      height: rectH,
      borderColor: stampColor,
      borderWidth: 2,
      color: rgb(1, 1, 1),
      opacity: 0.95,
    });

    page.drawRectangle({
      x: x + 2,
      y: y + 2,
      width: rectW - 4,
      height: rectH - 4,
      borderColor: stampColor,
      borderWidth: 0.8,
    });

    page.drawText(presetText, {
      x: x + (rectW - textWidth) / 2,
      y: y + 10,
      size: 14,
      font,
      color: stampColor,
    });
  });

  const pdfBytes = await pdf.save({ useObjectStreams: true });
  return new Blob([pdfBytes as any], { type: 'application/pdf' });
};

/**
 * Censorship Redaction & Text / Custom Image Overlay onto PDF Page
 */
export const annotateOrRedactPdf = async (
  file: File,
  options: {
    mode: 'redact' | 'text' | 'image';
    redactBox?: { xPct: number; yPct: number; widthPct: number; heightPct: number };
    textOverlay?: { content: string; xPct: number; yPct: number; fontSize?: number };
    imageFile?: File;
  }
): Promise<Blob> => {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await PDFDocument.load(arrayBuffer);
  const page = pdf.getPages()[0];
  if (!page) return new Blob([arrayBuffer], { type: 'application/pdf' });

  const { width, height } = page.getSize();

  if (options.mode === 'redact' && options.redactBox) {
    const boxX = (options.redactBox.xPct / 100) * width;
    const boxY = (options.redactBox.yPct / 100) * height;
    const boxW = (options.redactBox.widthPct / 100) * width;
    const boxH = (options.redactBox.heightPct / 100) * height;

    page.drawRectangle({
      x: boxX,
      y: boxY,
      width: boxW,
      height: boxH,
      color: rgb(0, 0, 0),
    });
  } else if (options.mode === 'text' && options.textOverlay) {
    const font = await pdf.embedFont(StandardFonts.HelveticaBold);
    const textX = (options.textOverlay.xPct / 100) * width;
    const textY = (options.textOverlay.yPct / 100) * height;
    
    page.drawText(options.textOverlay.content || 'Sample Text', {
      x: textX,
      y: textY,
      size: options.textOverlay.fontSize || 14,
      font,
      color: rgb(0.1, 0.1, 0.1),
    });
  } else if (options.mode === 'image' && options.imageFile) {
    const imgBuf = await options.imageFile.arrayBuffer();
    let embeddedImg;
    if (options.imageFile.type.includes('png')) {
      embeddedImg = await pdf.embedPng(imgBuf);
    } else {
      embeddedImg = await pdf.embedJpg(imgBuf);
    }

    const imgW = Math.min(embeddedImg.width, 180);
    const imgH = (imgW / embeddedImg.width) * embeddedImg.height;

    page.drawImage(embeddedImg, {
      x: width - imgW - 40,
      y: 40,
      width: imgW,
      height: imgH,
    });
  }

  const pdfBytes = await pdf.save({ useObjectStreams: true });
  return new Blob([pdfBytes as any], { type: 'application/pdf' });
};

/**
 * Sign document visually with customizable position, color, and target pages
 */
export const signPdfDocumentAdvanced = async (
  file: File,
  signatureText: string,
  position: 'bottom-right' | 'bottom-left' | 'top-right' | 'center' = 'bottom-right',
  color: 'blue' | 'black' | 'red' = 'blue',
  targetPages: 'last-page' | 'first-page' | 'all-pages' = 'last-page'
): Promise<Blob> => {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await PDFDocument.load(arrayBuffer);
  const pages = pdf.getPages();
  const font = await pdf.embedFont(StandardFonts.TimesRomanItalic);

  let pagesToSign: PDFPage[] = [];
  if (targetPages === 'last-page') {
    pagesToSign = [pages[pages.length - 1]];
  } else if (targetPages === 'first-page') {
    pagesToSign = [pages[0]];
  } else {
    pagesToSign = pages;
  }

  let strokeColor = rgb(0.1, 0.2, 0.8);
  if (color === 'black') strokeColor = rgb(0.1, 0.1, 0.1);
  if (color === 'red') strokeColor = rgb(0.8, 0.1, 0.1);

  pagesToSign.forEach((page) => {
    if (!page) return;
    const { width, height } = page.getSize();
    let x = width - 220;
    let y = 60;

    if (position === 'bottom-left') { x = 50; y = 60; }
    else if (position === 'top-right') { x = width - 220; y = height - 80; }
    else if (position === 'center') { x = width / 2 - 80; y = height / 2; }

    page.drawText(signatureText || 'Digitally Signed', {
      x,
      y,
      size: 18,
      font,
      color: strokeColor,
    });

    page.drawText(`Date: ${new Date().toLocaleDateString()}`, {
      x,
      y: y - 14,
      size: 9,
      color: rgb(0.4, 0.4, 0.4),
    });
  });

  const pdfBytes = await pdf.save({ useObjectStreams: true });
  return new Blob([pdfBytes as any], { type: 'application/pdf' });
};

/**
 * Signature exporter helper
 */
export const signPdfDocument = async (
  file: File,
  signatureText?: string
): Promise<Blob> => {
  return signPdfDocumentAdvanced(file, signatureText || 'Digitally Signed', 'bottom-right', 'blue', 'last-page');
};

/**
 * Legacy watermark exporter for backwards compatibility
 */
export const watermarkPdf = async (
  file: File,
  text?: string
): Promise<Blob> => {
  return watermarkPdfAdvanced(file, { text: text || 'CONFIDENTIAL' });
};

/**
 * Encrypts PDF document with user password
 */
export const protectPdfWithPassword = async (file: File, userPasswordStr: string): Promise<Blob> => {
  if (!userPasswordStr.trim()) throw new Error('Enter a password before protecting this PDF.');
  const arrayBuffer = await file.arrayBuffer();
  const encryptedBytes = await encryptPDF(new Uint8Array(arrayBuffer), userPasswordStr, {
    algorithm: 'AES-256',
    allowPrinting: true,
    allowHighQualityPrint: true,
    allowModifying: false,
    allowCopying: false,
    allowAnnotating: false,
    allowFillingForms: true,
    allowExtraction: false,
    allowAssembly: false,
  });

  try {
    await PDFDocument.load(encryptedBytes);
    throw new Error('PDF protection verification failed.');
  } catch (error) {
    if (!isPdfEncryptionError(error)) throw error;
  }

  return new Blob([encryptedBytes as any], { type: 'application/pdf' });
};

/**
 * Decrypts / Removes password protection from a PDF document
 */
export const unlockPdfWithPassword = async (file: File, userPasswordStr?: string): Promise<Blob> => {
  if (!userPasswordStr?.trim()) throw new Error('Enter the current PDF password.');
  const arrayBuffer = await file.arrayBuffer();
  const decryptedBytes = await decryptPDF(new Uint8Array(arrayBuffer), userPasswordStr);
  await PDFDocument.load(decryptedBytes);
  return new Blob([decryptedBytes as any], { type: 'application/pdf' });
};



/** Structured Markdown export, shared with the workspace. */
export const markdownToPdf = async (markdown: string, title?: string): Promise<Blob> => {
  const { compileMarkdownPdf } = await import('./markdownPdf');
  return (await compileMarkdownPdf(markdown, title)).blob;
};

export const textToPdf = async (text: string, title?: string): Promise<Blob> => {
  const { compilePlainTextPdf } = await import('./markdownPdf');
  return compilePlainTextPdf(text, title);
};

/**
 * 100% REAL PDF Text Extraction into Markdown using PDF.js
 */
export const extractPdfMarkdown = async (file: File): Promise<string> => {
  return extractRealPdfMarkdown(file);
};

export const extractPdfText = async (file: File): Promise<string> => {
  return extractPdfMarkdown(file);
};
