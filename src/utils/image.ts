/**
 * Utility helper for image compression, resizing, and format conversion
 */
import {
  encodeJpegWithRust,
  encodePngWithRust,
  loadRustCore,
  processImageBytesWithRust,
} from './rustCore';
import { isTauriDesktop, processImageWithDesktop } from './desktopBridge';
import type { BlurRegion } from './faceDetection';
import { canUseCpuWorkerPool, runRasterInCpuWorker } from '../workers/cpuWorkerPool';

function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

export function parseEncodedImageDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.byteLength >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return {
      width: view.getUint32(16, false),
      height: view.getUint32(20, false),
    };
  }
  if (bytes.byteLength >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let offset = 2;
    while (offset + 4 <= bytes.byteLength) {
      if (bytes[offset] !== 0xff) break;
      const marker = bytes[offset + 1];
      offset += 2;
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        continue;
      }
      if (offset + 2 > bytes.byteLength) break;
      const segLen = view.getUint16(offset, false);
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        if (offset + 7 <= bytes.byteLength) {
          return {
            height: view.getUint16(offset + 3, false),
            width: view.getUint16(offset + 5, false),
          };
        }
        break;
      }
      if (segLen < 2) break;
      offset += segLen;
    }
  }
  return null;
}

export interface ImageProcessOptions {
  quality: number; // 0.1 to 1.0
  maxWidth?: number;
  maxHeight?: number;
  format?: string; // 'image/jpeg' | 'image/png' | 'image/webp'
  targetSizeKB?: number;
  dpi?: number;
  downsampleByDpi?: boolean;
  rotation?: number; // 0, 90, 180, 270
  flipH?: boolean;
  flipV?: boolean;
  cropAspect?: string; // 'none', '1:1', '16:9', '4:3', '9:16'
  grayscale?: boolean;
  scanEnhanceMode?: 'none' | 'smart-contrast' | 'crisp-bw' | 'deskew';
  cropLeftPct?: number;
  cropTopPct?: number;
  cropWidthPct?: number;
  cropHeightPct?: number;
  pixelateBox?: { leftPct: number; topPct: number; widthPct: number; heightPct: number; pixelSize?: number };
  blurRegions?: BlurRegion[];
  watermarkText?: string;
  watermarkOpacity?: number;
}

export interface ImageProcessResult {
  blob: Blob;
  url: string;
  name: string;
  originalSize: number;
  newSize: number;
  width: number;
  height: number;
}

/**
 * Loads a file as an HTMLImageElement
 */
export const loadImage = async (file: File): Promise<HTMLImageElement> => {
  const { isHeicFile, decodeHeicToStandardFile } = await import('./heic');
  const sourceFile = isHeicFile(file) ? await decodeHeicToStandardFile(file) : file;

  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(sourceFile);
    
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    
    img.src = url;
  });
};

/**
 * Embeds or updates the JFIF APP0 DPI density header inside a JPEG Blob.
 */
export const setJpegDpi = async (blob: Blob, dpi: number): Promise<Blob> => {
  const safeDpi = Math.max(1, Math.min(65535, Math.round(dpi)));
  const buf = new Uint8Array(await blob.arrayBuffer());
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) {
    return blob;
  }

  const hi = (safeDpi >> 8) & 0xff;
  const lo = safeDpi & 0xff;

  // Existing JFIF APP0 segment immediately after SOI
  if (
    buf.length >= 20 &&
    buf[2] === 0xff &&
    buf[3] === 0xe0 &&
    buf[6] === 0x4a && // 'J'
    buf[7] === 0x46 && // 'F'
    buf[8] === 0x49 && // 'I'
    buf[9] === 0x46 && // 'F'
    buf[10] === 0x00
  ) {
    const out = new Uint8Array(buf);
    out[13] = 1; // units = dots per inch
    out[14] = hi;
    out[15] = lo;
    out[16] = hi;
    out[17] = lo;
    return new Blob([out], { type: 'image/jpeg' });
  }

  // Insert a minimal 18-byte JFIF APP0 header right after SOI (FF D8)
  const jfif = new Uint8Array([
    0xff, 0xe0, 0x00, 0x10,
    0x4a, 0x46, 0x49, 0x46, 0x00, // JFIF\0
    0x01, 0x01,                   // version 1.1
    0x01,                         // units = DPI
    hi, lo,                       // Xdensity
    hi, lo,                       // Ydensity
    0x00, 0x00,                   // no thumbnail
  ]);
  const out = new Uint8Array(buf.length + jfif.length);
  out.set(buf.subarray(0, 2), 0);
  out.set(jfif, 2);
  out.set(buf.subarray(2), 2 + jfif.length);
  return new Blob([out], { type: 'image/jpeg' });
};

/**
 * Utility to format byte sizes into readable strings
 */
export const formatBytes = (bytes: number, decimals = 2): string => {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
};

/**
 * Compresses and/or resizes an image file in-browser using HTML5 Canvas
 */
export const processImage = async (
  file: File,
  options: ImageProcessOptions
): Promise<ImageProcessResult> => {
  const outputFormatRequested = options.format === 'preserve' || options.format === 'original'
    ? file.type
    : options.format || file.type || 'image/jpeg';
  const normalizedTargetMime = ['image/jpeg', 'image/png', 'image/webp'].includes(outputFormatRequested)
    ? outputFormatRequested
    : 'image/jpeg';
  const isTargetSizeSet = !!(options.targetSizeKB && options.targetSizeKB > 0);
  const hasCrop =
    options.cropLeftPct !== undefined ||
    options.cropTopPct !== undefined ||
    options.cropWidthPct !== undefined ||
    options.cropHeightPct !== undefined;
  const hasVisualTransform =
    Boolean(options.rotation && options.rotation % 360 !== 0) ||
    Boolean(options.flipH) ||
    Boolean(options.flipV) ||
    hasCrop ||
    Boolean(options.grayscale) ||
    Boolean(options.scanEnhanceMode && options.scanEnhanceMode !== 'none') ||
    Boolean(options.dpi) ||
    Boolean(options.downsampleByDpi) ||
    Boolean(options.maxWidth) ||
    Boolean(options.maxHeight) ||
    normalizedTargetMime !== file.type;

  const canUseRustHeadless =
    !isTargetSizeSet &&
    (normalizedTargetMime === 'image/jpeg' || normalizedTargetMime === 'image/png') &&
    !options.watermarkText?.trim() &&
    !(options.pixelateBox && options.pixelateBox.widthPct > 0) &&
    !(options.blurRegions && options.blurRegions.length > 0) &&
    !(options.cropAspect && options.cropAspect !== 'none') &&
    options.scanEnhanceMode !== 'deskew' &&
    file.type !== '' &&
    !file.name.toLowerCase().endsWith('.heic') &&
    !file.name.toLowerCase().endsWith('.heif');

  // Prefer native multi-core Rust engine (or headless WASM for PNG / DPI / crop / scan pipelines)
  const shouldTryRustHeadlessFirst =
    canUseRustHeadless &&
    (isTauriDesktop() ||
      normalizedTargetMime === 'image/png' ||
      hasCrop ||
      Boolean(options.dpi) ||
      Boolean(options.downsampleByDpi) ||
      Boolean(options.scanEnhanceMode && options.scanEnhanceMode !== 'none'));

  if (shouldTryRustHeadlessFirst) {
    try {
      const rawBytes = new Uint8Array(await file.arrayBuffer());
      const mappedScanFilter =
        options.scanEnhanceMode === 'smart-contrast'
          ? 'smart-scan'
          : options.scanEnhanceMode === 'crisp-bw'
            ? 'bw'
            : 'original';
      const q = Math.max(1, Math.min(100, Math.round(options.quality <= 1 ? options.quality * 100 : options.quality)));

      let outBytes: Uint8Array | null = null;
      let outWidth = 0;
      let outHeight = 0;
      let outMime = normalizedTargetMime;

      if (isTauriDesktop()) {
        const desktopRes = await processImageWithDesktop(rawBytes, {
          quality: q,
          maxWidth: options.maxWidth,
          maxHeight: options.maxHeight,
          rotation: options.rotation,
          flipH: options.flipH,
          flipV: options.flipV,
          grayscale: options.grayscale,
          dpi: options.dpi,
          downsampleByDpi: options.downsampleByDpi,
          format: normalizedTargetMime,
          cropLeftPct: options.cropLeftPct,
          cropTopPct: options.cropTopPct,
          cropWidthPct: options.cropWidthPct,
          cropHeightPct: options.cropHeightPct,
          scanFilter: mappedScanFilter,
        });
        if (desktopRes) {
          outBytes = desktopRes.bytes;
          outWidth = desktopRes.width;
          outHeight = desktopRes.height;
          outMime = desktopRes.mime || normalizedTargetMime;
        }
      } else {
        outBytes = await processImageBytesWithRust(rawBytes, {
          quality: q,
          maxWidth: options.maxWidth,
          maxHeight: options.maxHeight,
          rotation: options.rotation,
          flipH: options.flipH,
          flipV: options.flipV,
          grayscale: options.grayscale,
          dpi: options.dpi,
          downsampleByDpi: options.downsampleByDpi,
          formatMime: normalizedTargetMime,
          cropLeftPct: options.cropLeftPct,
          cropTopPct: options.cropTopPct,
          cropWidthPct: options.cropWidthPct,
          cropHeightPct: options.cropHeightPct,
          scanFilter: mappedScanFilter,
        });
        if (outBytes) {
          const parsedDims = parseEncodedImageDimensions(outBytes);
          if (parsedDims) {
            outWidth = parsedDims.width;
            outHeight = parsedDims.height;
          }
        }
      }

      if (outBytes && outBytes.byteLength > 0 && (outBytes.byteLength < file.size || hasVisualTransform)) {
        if (outWidth === 0 || outHeight === 0) {
          const probe = new Blob([new Uint8Array(outBytes)], { type: outMime });
          if (typeof createImageBitmap === 'function') {
            const bmp = await createImageBitmap(probe).catch(() => null);
            if (bmp) {
              outWidth = bmp.width;
              outHeight = bmp.height;
              bmp.close();
            }
          }
        }
        if (outWidth > 0 && outHeight > 0) {
          const rustBlob = new Blob([new Uint8Array(outBytes)], { type: outMime });
          const ext = outMime.split('/')[1] || 'jpg';
          const base = file.name.includes('.') ? file.name.substring(0, file.name.lastIndexOf('.')) : file.name;
          return {
            blob: rustBlob,
            url: URL.createObjectURL(rustBlob),
            name: `${base}_optimized.${ext}`,
            originalSize: file.size,
            newSize: rustBlob.size,
            width: outWidth,
            height: outHeight,
          };
        }
      }
    } catch {
      // Fall back to worker / canvas pipeline seamlessly
    }
  }

  const canOffloadToWorker =
    !isTargetSizeSet &&
    normalizedTargetMime !== 'image/png' &&
    !options.watermarkText?.trim() &&
    !(options.pixelateBox && options.pixelateBox.widthPct > 0) &&
    !(options.blurRegions && options.blurRegions.length > 0) &&
    !(options.cropAspect && options.cropAspect !== 'none') &&
    options.cropLeftPct === undefined &&
    options.cropTopPct === undefined &&
    options.cropWidthPct === undefined &&
    options.cropHeightPct === undefined &&
    !options.dpi &&
    file.type !== '' &&
    !file.name.toLowerCase().endsWith('.heic') &&
    !file.name.toLowerCase().endsWith('.heif') &&
    canUseCpuWorkerPool();

  if (canOffloadToWorker) {
    try {
      const rawBuffer = await file.arrayBuffer();
      const workerResult = await runRasterInCpuWorker({
        type: 'process-raster',
        buffer: rawBuffer,
        mimeType: file.type,
        targetMimeType: normalizedTargetMime,
        quality: options.quality,
        maxWidth: options.maxWidth,
        maxHeight: options.maxHeight,
        rotation: options.rotation,
        flipH: options.flipH,
        flipV: options.flipV,
        grayscale: options.grayscale,
      });
      if (workerResult.buffer.byteLength > 0 && workerResult.buffer.byteLength < file.size) {
        const workerBlob = new Blob([workerResult.buffer], { type: workerResult.mimeType });
        const ext = workerResult.mimeType.split('/')[1] || 'jpg';
        const base = file.name.includes('.') ? file.name.substring(0, file.name.lastIndexOf('.')) : file.name;
        return {
          blob: workerBlob,
          url: URL.createObjectURL(workerBlob),
          name: `${base}_optimized.${ext}`,
          originalSize: file.size,
          newSize: workerBlob.size,
          width: workerResult.width,
          height: workerResult.height,
        };
      }
    } catch {
      // Fallback transparently to main-thread canvas pipeline
    }
  }

  const img = await loadImage(file);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not get 2D context from canvas');
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  try {

  let originalWidth = img.naturalWidth;
  let originalHeight = img.naturalHeight;

  // 1. Calculate Crop bounds
  let cropX = 0;
  let cropY = 0;
  let cropW = originalWidth;
  let cropH = originalHeight;

  const hasManualCrop = 
    options.cropLeftPct !== undefined &&
    options.cropTopPct !== undefined &&
    options.cropWidthPct !== undefined &&
    options.cropHeightPct !== undefined &&
    (options.cropLeftPct > 0 || options.cropTopPct > 0 || options.cropWidthPct < 100 || options.cropHeightPct < 100);

  if (hasManualCrop) {
    const left = options.cropLeftPct || 0;
    const top = options.cropTopPct || 0;
    const wPct = options.cropWidthPct || 100;
    const hPct = options.cropHeightPct || 100;

    cropX = Math.round((left / 100) * originalWidth);
    cropY = Math.round((top / 100) * originalHeight);
    cropW = Math.round((wPct / 100) * originalWidth);
    cropH = Math.round((hPct / 100) * originalHeight);
  } else if (options.cropAspect && options.cropAspect !== 'none') {
    let targetRatio = 1;
    if (options.cropAspect === '1:1') targetRatio = 1;
    else if (options.cropAspect === '16:9') targetRatio = 16 / 9;
    else if (options.cropAspect === '4:3') targetRatio = 4 / 3;
    else if (options.cropAspect === '9:16') targetRatio = 9 / 16;

    const currentRatio = originalWidth / originalHeight;

    if (currentRatio > targetRatio) {
      cropW = originalHeight * targetRatio;
      cropH = originalHeight;
      cropX = (originalWidth - cropW) / 2;
      cropY = 0;
    } else {
      cropW = originalWidth;
      cropH = originalWidth / targetRatio;
      cropX = 0;
      cropY = (originalHeight - cropH) / 2;
    }
  }

  // 2. Calculate scaling based on max dimensions
  let width = cropW;
  let height = cropH;

  if (options.maxWidth && width > options.maxWidth) {
    height = Math.round((height * options.maxWidth) / width);
    width = options.maxWidth;
  }

  if (options.maxHeight && height > options.maxHeight) {
    width = Math.round((width * options.maxHeight) / height);
    height = options.maxHeight;
  }

  if (options.dpi && options.dpi > 0 && options.downsampleByDpi && !options.maxWidth && !options.maxHeight) {
    const maxDpiEdge = Math.max(120, Math.round(options.dpi * 11.7));
    const longEdge = Math.max(width, height);
    if (longEdge > maxDpiEdge) {
      const ratio = maxDpiEdge / longEdge;
      width = Math.max(1, Math.round(width * ratio));
      height = Math.max(1, Math.round(height * ratio));
    }
  }

  const rotation = options.rotation || 0;
  const isRotated90or270 = rotation === 90 || rotation === 270;
  const drawWatermark = (targetContext: CanvasRenderingContext2D, targetWidth: number, targetHeight: number) => {
    const text = options.watermarkText?.trim();
    if (!text) return;
    const fontSize = Math.max(14, Math.round(Math.min(targetWidth, targetHeight) * .055));
    targetContext.save();
    targetContext.globalAlpha = Math.min(.85, Math.max(.08, options.watermarkOpacity ?? .32));
    targetContext.font = `700 ${fontSize}px sans-serif`;
    targetContext.textAlign = 'right';
    targetContext.textBaseline = 'bottom';
    targetContext.lineWidth = Math.max(2, fontSize * .08);
    targetContext.strokeStyle = 'rgba(0,0,0,.72)';
    targetContext.fillStyle = '#fff';
    targetContext.strokeText(text, targetWidth - fontSize * .55, targetHeight - fontSize * .45, targetWidth * .8);
    targetContext.fillText(text, targetWidth - fontSize * .55, targetHeight - fontSize * .45, targetWidth * .8);
    targetContext.restore();
  };

  if (isRotated90or270) {
    canvas.width = height;
    canvas.height = width;
  } else {
    canvas.width = width;
    canvas.height = height;
  }

  ctx.save();

  if (isRotated90or270) {
    ctx.translate(height / 2, width / 2);
  } else {
    ctx.translate(width / 2, height / 2);
  }

  if (rotation !== 0) {
    ctx.rotate((rotation * Math.PI) / 180);
  }

  const scaleX = options.flipH ? -1 : 1;
  const scaleY = options.flipV ? -1 : 1;
  ctx.scale(scaleX, scaleY);

  if (options.grayscale) {
    ctx.filter = 'grayscale(100%)';
  }

  ctx.drawImage(
    img,
    cropX, cropY, cropW, cropH,
    -width / 2, -height / 2, width, height
  );

  ctx.restore();
  drawWatermark(ctx, canvas.width, canvas.height);

  const applyBlurRegionsToCanvas = (
    targetCtx: CanvasRenderingContext2D,
    canvasW: number,
    canvasH: number,
  ) => {
    const regions: Array<{
      leftPct: number;
      topPct: number;
      widthPct: number;
      heightPct: number;
      style: 'pixelate' | 'blur';
      strength: number;
    }> = [];

    if (options.pixelateBox && options.pixelateBox.widthPct > 0 && options.pixelateBox.heightPct > 0) {
      regions.push({
        leftPct: options.pixelateBox.leftPct,
        topPct: options.pixelateBox.topPct,
        widthPct: options.pixelateBox.widthPct,
        heightPct: options.pixelateBox.heightPct,
        style: 'pixelate',
        strength: options.pixelateBox.pixelSize || 14,
      });
    }

    if (options.blurRegions && options.blurRegions.length > 0) {
      for (const region of options.blurRegions) {
        if (region.widthPct > 0 && region.heightPct > 0) {
          regions.push({
            leftPct: region.leftPct,
            topPct: region.topPct,
            widthPct: region.widthPct,
            heightPct: region.heightPct,
            style: region.style || 'pixelate',
            strength: region.strength || 14,
          });
        }
      }
    }

    for (const region of regions) {
      const pxLeft = Math.max(0, (region.leftPct / 100) * canvasW);
      const pxTop = Math.max(0, (region.topPct / 100) * canvasH);
      const pxWidth = Math.min(canvasW - pxLeft, (region.widthPct / 100) * canvasW);
      const pxHeight = Math.min(canvasH - pxTop, (region.heightPct / 100) * canvasH);
      if (pxWidth <= 1 || pxHeight <= 1) continue;

      if (region.style === 'blur') {
        const tempCanvas = document.createElement('canvas');
        tempCanvas.width = Math.max(1, Math.ceil(pxWidth));
        tempCanvas.height = Math.max(1, Math.ceil(pxHeight));
        const tempCtx = tempCanvas.getContext('2d');
        if (tempCtx) {
          tempCtx.filter = `blur(${Math.max(4, region.strength)}px)`;
          tempCtx.drawImage(
            targetCtx.canvas,
            pxLeft,
            pxTop,
            pxWidth,
            pxHeight,
            0,
            0,
            tempCanvas.width,
            tempCanvas.height,
          );
          targetCtx.drawImage(tempCanvas, pxLeft, pxTop, pxWidth, pxHeight);
        }
        releaseCanvas(tempCanvas);
      } else {
        const pxSize = Math.max(4, region.strength);
        for (let x = pxLeft; x < pxLeft + pxWidth; x += pxSize) {
          for (let y = pxTop; y < pxTop + pxHeight; y += pxSize) {
            const w = Math.min(pxSize, pxLeft + pxWidth - x);
            const h = Math.min(pxSize, pxTop + pxHeight - y);
            const data = targetCtx.getImageData(Math.floor(x), Math.floor(y), 1, 1).data;
            targetCtx.fillStyle = `rgb(${data[0]}, ${data[1]}, ${data[2]})`;
            targetCtx.fillRect(Math.floor(x), Math.floor(y), Math.ceil(w), Math.ceil(h));
          }
        }
      }
    }
  };

  // 3. Pixelating / Gaussian Blur Privacy Regions
  applyBlurRegionsToCanvas(ctx, canvas.width, canvas.height);

  let finalFormat = options.format === 'preserve' || options.format === 'original'
    ? file.type
    : options.format || file.type || 'image/jpeg';
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(finalFormat)) {
    finalFormat = 'image/jpeg';
  }

  const outputFormat = finalFormat;
  const isLossy = outputFormat === 'image/jpeg' || outputFormat === 'image/webp';

  const createScaledCanvas = (scaleFactor: number) => {
    const cvs = document.createElement('canvas');
    const cCtx = cvs.getContext('2d');
    if (!cCtx) throw new Error('Could not get 2D context from canvas');
    cCtx.imageSmoothingEnabled = true;
    cCtx.imageSmoothingQuality = 'high';

    const scaledW = Math.max(1, Math.round(width * scaleFactor));
    const scaledH = Math.max(1, Math.round(height * scaleFactor));

    if (isRotated90or270) {
      cvs.width = scaledH;
      cvs.height = scaledW;
    } else {
      cvs.width = scaledW;
      cvs.height = scaledH;
    }

    cCtx.save();

    if (isRotated90or270) {
      cCtx.translate(scaledH / 2, scaledW / 2);
    } else {
      cCtx.translate(scaledW / 2, scaledH / 2);
    }

    if (rotation !== 0) {
      cCtx.rotate((rotation * Math.PI) / 180);
    }

    cCtx.scale(scaleX, scaleY);

    if (options.grayscale) {
      cCtx.filter = 'grayscale(100%)';
    }

    cCtx.drawImage(
      img,
      cropX, cropY, cropW, cropH,
      -scaledW / 2, -scaledH / 2, scaledW, scaledH
    );

    cCtx.restore();
    drawWatermark(cCtx, cvs.width, cvs.height);
    applyBlurRegionsToCanvas(cCtx, cvs.width, cvs.height);

    return { cvs, scaledW, scaledH };
  };

  const rustCoreReady =
    outputFormat === 'image/png' || outputFormat === 'image/jpeg'
      ? Boolean(await loadRustCore())
      : false;
  const rustPngReady = outputFormat === 'image/png' && rustCoreReady;

  const getBlobFromCanvas = async (cvs: HTMLCanvasElement, fmt: string, q: number): Promise<Blob | null> => {
    if ((fmt === 'image/png' || fmt === 'image/jpeg') && rustCoreReady) {
      try {
        const cCtx = cvs.getContext('2d');
        if (cCtx) {
          const imgData = cCtx.getImageData(0, 0, cvs.width, cvs.height);
          const rustBlob =
            fmt === 'image/png'
              ? await encodePngWithRust(imgData.data, cvs.width, cvs.height, {
                  quality: q,
                  effort: 1,
                  dither: true,
                  dpi: options.dpi,
                })
              : await encodeJpegWithRust(imgData.data, cvs.width, cvs.height, {
                  quality: q,
                  dpi: options.dpi,
                });
          if (rustBlob) return rustBlob;
        }
      } catch {
        // Fallback to native canvas.toBlob if getImageData or WASM encoding fails
      }
    }
    const blob = await new Promise<Blob | null>((resolve) => {
      cvs.toBlob((b) => resolve(b), fmt, q);
    });
    if (blob && fmt === 'image/jpeg' && options.dpi && options.dpi > 0) {
      return setJpegDpi(blob, options.dpi);
    }
    return blob;
  };

  let finalWidth = width;
  let finalHeight = height;
  let finalBlob: Blob | null = null;

  const hasRequestedTransform = Boolean(
    (options.maxWidth && img.naturalWidth > options.maxWidth) ||
    (options.maxHeight && img.naturalHeight > options.maxHeight) ||
    options.rotation || options.flipH || options.flipV || options.grayscale ||
    (options.cropAspect && options.cropAspect !== 'none') ||
    (options.cropWidthPct !== undefined && options.cropWidthPct < 100) ||
    (options.cropHeightPct !== undefined && options.cropHeightPct < 100) ||
    (options.pixelateBox && options.pixelateBox.widthPct > 0) ||
    Boolean(options.blurRegions?.length) ||
    options.watermarkText?.trim()
  );

  if (isTargetSizeSet) {
    const targetBytes = options.targetSizeKB! * 1024;
    if (file.size <= targetBytes && !hasRequestedTransform && outputFormat === file.type) {
      finalBlob = file;
      finalWidth = img.naturalWidth;
      finalHeight = img.naturalHeight;
    }
    const initialCanvasObj = createScaledCanvas(1.0);
    const initialBlob = await getBlobFromCanvas(initialCanvasObj.cvs, outputFormat, options.quality);

    if (!finalBlob && initialBlob && initialBlob.size <= targetBytes) {
      finalBlob = initialBlob;
      if (isLossy && initialBlob.size < targetBytes) {
        // Try increasing quality up to 1.0 to get optimal visual fidelity within target limit
        let minQ = options.quality;
        let maxQ = 1.0;
        for (let i = 0; i < 5; i++) {
          const midQ = (minQ + maxQ) / 2;
          const testBlob = await getBlobFromCanvas(initialCanvasObj.cvs, outputFormat, midQ);
          if (testBlob && testBlob.size <= targetBytes) {
            finalBlob = testBlob;
            minQ = midQ;
          } else {
            maxQ = midQ;
          }
        }
      }
    } else if (!finalBlob) {
      // Step 1: If lossy or Rust PNG quantization is active, binary search quality first at 1.0 scale
      if (isLossy || rustPngReady) {
        let minQ = 0.05;
        let maxQ = options.quality;
        let bestQBlob: Blob | null = null;

        for (let i = 0; i < 7; i++) {
          const midQ = (minQ + maxQ) / 2;
          const testBlob = await getBlobFromCanvas(initialCanvasObj.cvs, outputFormat, midQ);
          if (testBlob) {
            if (testBlob.size <= targetBytes) {
              bestQBlob = testBlob;
              minQ = midQ;
            } else {
              maxQ = midQ;
            }
          }
        }
        if (bestQBlob) {
          finalBlob = bestQBlob;
        }
      }

      // Step 2: If quality search was insufficient or format is PNG (quality ignored), binary search scale factor
      if (!finalBlob) {
        let minScale = 0.05;
        let maxScale = 1.0;
        let bestScaleBlob: Blob | null = null;
        let bestScaleW = width;
        let bestScaleH = height;

        for (let i = 0; i < 8; i++) {
          const midScale = (minScale + maxScale) / 2;
          const { cvs: candidateCvs, scaledW: candidateW, scaledH: candidateH } = createScaledCanvas(midScale);
          const candidateQ = isLossy ? Math.min(options.quality, 0.75) : options.quality;
          const candidateBlob = await getBlobFromCanvas(candidateCvs, outputFormat, candidateQ);

          if (candidateBlob) {
            if (candidateBlob.size <= targetBytes) {
              bestScaleBlob = candidateBlob;
              bestScaleW = candidateW;
              bestScaleH = candidateH;
              minScale = midScale;
            } else {
              maxScale = midScale;
            }
          }
        }

        if (bestScaleBlob) {
          finalBlob = bestScaleBlob;
          finalWidth = bestScaleW;
          finalHeight = bestScaleH;
        } else {
          // Fallback: render at minimum scale (0.05) if target size is extremely small
          const { cvs: minCvs, scaledW: minW, scaledH: minH } = createScaledCanvas(0.05);
          finalBlob = await getBlobFromCanvas(minCvs, outputFormat, 0.1);
          finalWidth = minW;
          finalHeight = minH;
        }
      }
    }
  } else {
    // Automatic Compression Mode (Rust PNG quantizes palette without shrinking dimensions)
    let initialScale = 1.0;
    if (outputFormat === 'image/png' && !rustPngReady && options.quality < 0.99) {
      initialScale = Math.min(1.0, Math.sqrt(options.quality));
    }

    const { cvs: autoCvs, scaledW: autoW, scaledH: autoH } = createScaledCanvas(initialScale);
    finalWidth = autoW;
    finalHeight = autoH;
    finalBlob = await getBlobFromCanvas(autoCvs, outputFormat, options.quality);

    const hasVisualMods = 
      (options.maxWidth && img.naturalWidth > options.maxWidth) ||
      (options.maxHeight && img.naturalHeight > options.maxHeight) ||
      (options.rotation && options.rotation !== 0) ||
      (options.flipH) ||
      (options.flipV) ||
      (options.cropLeftPct !== undefined && options.cropLeftPct > 0) ||
      (options.cropTopPct !== undefined && options.cropTopPct > 0) ||
      (options.cropWidthPct !== undefined && options.cropWidthPct < 100) ||
      (options.cropHeightPct !== undefined && options.cropHeightPct < 100) ||
      (options.cropAspect && options.cropAspect !== 'none') ||
      (options.grayscale) ||
      (options.pixelateBox && options.pixelateBox.widthPct > 0) ||
      Boolean(options.blurRegions?.length) ||
      Boolean(options.watermarkText?.trim());

    // If result is >= original file size, force compression by stepping down quality / scale
    if (finalBlob && finalBlob.size >= file.size) {
      let reducedBlob: Blob | null = null;

      if (isLossy || rustPngReady) {
        const stepQualities = [options.quality * 0.85, options.quality * 0.7, 0.5, 0.35, 0.2];
        for (const q of stepQualities) {
          const lowerBlob = await getBlobFromCanvas(autoCvs, outputFormat, q);
          if (lowerBlob && lowerBlob.size < file.size) {
            reducedBlob = lowerBlob;
            break;
          }
        }
      }

      if (!reducedBlob) {
        const stepScales = [0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2, 0.12];
        for (const s of stepScales) {
          const { cvs: stepCvs, scaledW: stepW, scaledH: stepH } = createScaledCanvas(s * initialScale);
          const stepBlob = await getBlobFromCanvas(stepCvs, outputFormat, isLossy ? options.quality * 0.8 : options.quality);
          if (stepBlob && stepBlob.size < file.size) {
            reducedBlob = stepBlob;
            finalWidth = stepW;
            finalHeight = stepH;
            break;
          }
        }
      }

      if (reducedBlob) {
        finalBlob = reducedBlob;
      } else if (!hasVisualMods) {
        finalBlob = file;
        finalFormat = file.type;
        finalWidth = img.naturalWidth;
        finalHeight = img.naturalHeight;
      }
    }
  }

  if (!finalBlob) {
    throw new Error('Canvas serialization failed');
  }
  if (isTargetSizeSet && finalBlob.size > options.targetSizeKB! * 1024) {
    throw new Error(`This image cannot reach ${Math.round(options.targetSizeKB!)} KB without becoming unusably small. Choose a larger target or a lossy format such as JPG or WebP.`);
  }

  const originalNameWithoutExt = file.name.substring(0, file.name.lastIndexOf('.'));
  const ext = finalFormat.split('/')[1] || 'png';
  const newName = `${originalNameWithoutExt}_optimized.${ext}`;
  const url = URL.createObjectURL(finalBlob);

  return {
    blob: finalBlob,
    url,
    name: newName,
    originalSize: file.size,
    newSize: finalBlob.size,
    width: finalWidth,
    height: finalHeight
  };
  } finally {
    releaseCanvas(canvas);
  }
};

export interface WatermarkOptions {
  text: string;
  position: 'center' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'pattern';
  opacity: number;
  fontSize: number;
  color: string;
  rotation?: number;
}

/**
 * Draws a text watermark onto an image and returns the result as a Blob.
 */
export const watermarkImage = async (
  file: File,
  options: WatermarkOptions
): Promise<ImageProcessResult> => {
  const img = await loadImage(file);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || img.width;
  canvas.height = img.naturalHeight || img.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not get 2D canvas context');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  ctx.drawImage(img, 0, 0);

  const fontSize = Math.max(12, options.fontSize);
  ctx.font = `bold ${fontSize}px sans-serif`;
  ctx.globalAlpha = Math.max(0, Math.min(1, options.opacity));
  ctx.fillStyle = options.color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const textW = ctx.measureText(options.text).width;
  const padding = 24;
  const w = canvas.width;
  const h = canvas.height;

  if (options.position === 'pattern') {
    const angleDeg = options.rotation ?? -30;
    const angle = (angleDeg * Math.PI) / 180;
    const stepX = Math.max(textW + 72, fontSize * 3.8);
    const stepY = Math.max(fontSize * 3.2, 64);
    const diag = Math.sqrt(w * w + h * h);

    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate(angle);

    for (let py = -diag; py < diag; py += stepY) {
      const rowOffset = (Math.round(py / stepY) % 2) * (stepX / 2);
      for (let px = -diag; px < diag; px += stepX) {
        ctx.fillText(options.text, px + rowOffset, py);
      }
    }
    ctx.restore();
  } else {
    let x: number;
    let y: number;

    switch (options.position) {
      case 'top-left':    x = textW / 2 + padding; y = fontSize / 2 + padding; break;
      case 'top-right':   x = w - textW / 2 - padding; y = fontSize / 2 + padding; break;
      case 'bottom-left': x = textW / 2 + padding; y = h - fontSize / 2 - padding; break;
      case 'bottom-right':x = w - textW / 2 - padding; y = h - fontSize / 2 - padding; break;
      default:            x = w / 2; y = h / 2; // center
    }

    const angle = ((options.rotation ?? 0) * Math.PI) / 180;
    ctx.save();
    ctx.translate(x, y);
    if (angle !== 0) ctx.rotate(angle);
    ctx.fillText(options.text, 0, 0);
    ctx.restore();
  }

  ctx.globalAlpha = 1;

  const mimeType = file.type || 'image/jpeg';
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(b => b ? resolve(b) : reject(new Error('toBlob failed')), mimeType, 0.92);
  });
  const outWidth = canvas.width;
  const outHeight = canvas.height;
  releaseCanvas(canvas);

  const ext = mimeType.split('/')[1] || 'jpg';
  const baseName = file.name.substring(0, file.name.lastIndexOf('.'));
  const url = URL.createObjectURL(blob);

  return {
    blob,
    url,
    name: `${baseName}_watermarked.${ext}`,
    originalSize: file.size,
    newSize: blob.size,
    width: outWidth,
    height: outHeight,
  };
};
