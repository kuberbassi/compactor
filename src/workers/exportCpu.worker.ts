/**
 * Dedicated off-main-thread Web Worker for CPU-bound export tasks (raster resampling,
 * grayscale/contrast filters, and fast image encoding via OffscreenCanvas + createImageBitmap).
 */

export interface WorkerRasterRequest {
  id: number;
  type: 'process-raster';
  buffer: ArrayBuffer;
  mimeType: string;
  targetMimeType: string;
  quality: number;
  width?: number;
  height?: number;
  maxWidth?: number;
  maxHeight?: number;
  rotation?: number;
  flipH?: boolean;
  flipV?: boolean;
  grayscale?: boolean;
}

export interface WorkerRasterResponse {
  id: number;
  ok: true;
  buffer: ArrayBuffer;
  mimeType: string;
  width: number;
  height: number;
}

export interface WorkerErrorResponse {
  id: number;
  ok: false;
  error: string;
}

async function processRasterInWorker(req: WorkerRasterRequest): Promise<WorkerRasterResponse> {
  if (typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') {
    throw new Error('OffscreenCanvas is unavailable in this environment.');
  }

  const inputBlob = new Blob([req.buffer], { type: req.mimeType || 'image/png' });
  const bitmap = await createImageBitmap(inputBlob);
  try {
    const srcW = bitmap.width;
    const srcH = bitmap.height;
    const rotation = ((req.rotation ?? 0) % 360 + 360) % 360;
    const quarterTurn = rotation === 90 || rotation === 270;
    const orientedW = quarterTurn ? srcH : srcW;
    const orientedH = quarterTurn ? srcW : srcH;

    let outW = req.width && req.width > 0 ? Math.round(req.width) : orientedW;
    let outH = req.height && req.height > 0 ? Math.round(req.height) : orientedH;
    if (!req.width && !req.height) {
      if (req.maxWidth && req.maxWidth > 0 && outW > req.maxWidth) {
        outH = Math.max(1, Math.round((outH * req.maxWidth) / outW));
        outW = req.maxWidth;
      }
      if (req.maxHeight && req.maxHeight > 0 && outH > req.maxHeight) {
        outW = Math.max(1, Math.round((outW * req.maxHeight) / outH));
        outH = req.maxHeight;
      }
    }
    outW = Math.max(1, outW);
    outH = Math.max(1, outH);

    const canvas = new OffscreenCanvas(outW, outH);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Failed to create OffscreenCanvas 2D context.');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    if (req.grayscale) {
      ctx.filter = 'grayscale(100%)';
    }

    ctx.save();
    ctx.translate(outW / 2, outH / 2);
    if (rotation !== 0) {
      ctx.rotate((rotation * Math.PI) / 180);
    }
    ctx.scale(req.flipH ? -1 : 1, req.flipV ? -1 : 1);
    const drawW = quarterTurn ? outH : outW;
    const drawH = quarterTurn ? outW : outH;
    ctx.drawImage(bitmap, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();

    const outBlob = await canvas.convertToBlob({
      type: req.targetMimeType,
      quality: Math.max(0.05, Math.min(1, req.quality)),
    });
    const outBuffer = await outBlob.arrayBuffer();

    // Release canvas backing store promptly
    canvas.width = 0;
    canvas.height = 0;

    return {
      id: req.id,
      ok: true,
      buffer: outBuffer,
      mimeType: outBlob.type || req.targetMimeType,
      width: outW,
      height: outH,
    };
  } finally {
    bitmap.close();
  }
}

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<WorkerRasterRequest>) => void) | null;
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
};

workerScope.onmessage = async (event: MessageEvent<WorkerRasterRequest>) => {
  const req = event.data;
  try {
    if (req.type === 'process-raster') {
      const response = await processRasterInWorker(req);
      workerScope.postMessage(response, [response.buffer]);
      return;
    }
    throw new Error('Unsupported worker request');
  } catch (err) {
    const response: WorkerErrorResponse = {
      id: req?.id ?? -1,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
    workerScope.postMessage(response);
  }
};
