export interface BlurRegion {
  id: string;
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
  style: 'pixelate' | 'blur';
  strength: number;
}

interface NativeFaceDetectorResult {
  boundingBox: { x: number; y: number; width: number; height: number };
}

interface NativeFaceDetector {
  detect: (image: ImageBitmapSource) => Promise<NativeFaceDetectorResult[]>;
}

interface NativeFaceDetectorConstructor {
  new (options?: { fastMode?: boolean; maxDetectedFaces?: number }): NativeFaceDetector;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function makeRegionId(index: number): string {
  return `blur-${Date.now().toString(36)}-${index}-${Math.random().toString(36).slice(2, 6)}`;
}

function normalizeBoxToRegion(
  x: number,
  y: number,
  w: number,
  h: number,
  imgW: number,
  imgH: number,
  index: number,
  style: 'pixelate' | 'blur',
  strength: number,
  padFactor = 0.12,
): BlurRegion {
  const padX = w * padFactor;
  const padY = h * padFactor;
  const left = clamp(((x - padX) / imgW) * 100, 0, 98);
  const top = clamp(((y - padY) / imgH) * 100, 0, 98);
  const right = clamp(((x + w + padX) / imgW) * 100, left + 2, 100);
  const bottom = clamp(((y + h + padY) / imgH) * 100, top + 2, 100);
  return {
    id: makeRegionId(index),
    leftPct: Number(left.toFixed(2)),
    topPct: Number(top.toFixed(2)),
    widthPct: Number((right - left).toFixed(2)),
    heightPct: Number((bottom - top).toFixed(2)),
    style,
    strength,
  };
}

/**
 * Pure-TypeScript offline heuristic face-region detector using YCbCr skin-tone
 * segmentation, 4-connected component clustering, and internal luminance variance
 * (to reject flat beige backgrounds).
 */
export function detectFaceRegionsFromRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  style: 'pixelate' | 'blur' = 'pixelate',
  strength = 14,
): BlurRegion[] {
  if (width <= 0 || height <= 0 || rgba.length < width * height * 4) return [];

  const totalPixels = width * height;
  const mask = new Uint8Array(totalPixels);
  const luma = new Float32Array(totalPixels);

  for (let i = 0; i < totalPixels; i += 1) {
    const p = i * 4;
    const r = rgba[p];
    const g = rgba[p + 1];
    const b = rgba[p + 2];
    const a = rgba[p + 3];
    if (a < 128) continue;

    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
    const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
    luma[i] = y;

    if (y > 38 && cb >= 75 && cb <= 132 && cr >= 131 && cr <= 176) {
      mask[i] = 1;
    }
  }

  const visited = new Uint8Array(totalPixels);
  const queue = new Int32Array(totalPixels);
  const candidates: Array<{
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    area: number;
    score: number;
  }> = [];

  const minArea = Math.max(14, Math.floor(totalPixels * 0.0008));
  const maxArea = Math.floor(totalPixels * 0.45);

  for (let start = 0; start < totalPixels; start += 1) {
    if (mask[start] === 0 || visited[start] === 1) continue;

    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    visited[start] = 1;

    let minX = width;
    let minY = height;
    let maxX = 0;
    let maxY = 0;
    let area = 0;
    let lumaSum = 0;
    let lumaSqSum = 0;

    while (head < tail) {
      const idx = queue[head++];
      const x = idx % width;
      const y = (idx - x) / width;

      area += 1;
      const yVal = luma[idx];
      lumaSum += yVal;
      lumaSqSum += yVal * yVal;

      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      // 4-neighbor BFS
      if (x > 0) {
        const leftIdx = idx - 1;
        if (mask[leftIdx] === 1 && visited[leftIdx] === 0) {
          visited[leftIdx] = 1;
          queue[tail++] = leftIdx;
        }
      }
      if (x + 1 < width) {
        const rightIdx = idx + 1;
        if (mask[rightIdx] === 1 && visited[rightIdx] === 0) {
          visited[rightIdx] = 1;
          queue[tail++] = rightIdx;
        }
      }
      if (y > 0) {
        const upIdx = idx - width;
        if (mask[upIdx] === 1 && visited[upIdx] === 0) {
          visited[upIdx] = 1;
          queue[tail++] = upIdx;
        }
      }
      if (y + 1 < height) {
        const downIdx = idx + width;
        if (mask[downIdx] === 1 && visited[downIdx] === 0) {
          visited[downIdx] = 1;
          queue[tail++] = downIdx;
        }
      }
    }

    if (area < minArea || area > maxArea) continue;

    const boxW = maxX - minX + 1;
    const boxH = maxY - minY + 1;
    const aspect = boxW / boxH;
    if (aspect < 0.55 || aspect > 1.55) continue;

    const fillRatio = area / (boxW * boxH);
    if (fillRatio < 0.30) continue;

    const meanLuma = lumaSum / area;
    const variance = lumaSqSum / area - meanLuma * meanLuma;
    if (variance < 45) continue;

    candidates.push({
      minX,
      minY,
      maxX,
      maxY,
      area,
      score: area * Math.min(variance, 1200),
    });
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates.slice(0, 12).map((c, idx) =>
    normalizeBoxToRegion(
      c.minX,
      c.minY,
      c.maxX - c.minX + 1,
      c.maxY - c.minY + 1,
      width,
      height,
      idx,
      style,
      strength,
      0.1,
    ),
  );
}

export async function detectFacesInImage(
  img: HTMLImageElement,
  options: { style?: 'pixelate' | 'blur'; strength?: number } = {},
): Promise<BlurRegion[]> {
  const style = options.style ?? 'pixelate';
  const strength = options.strength ?? 14;
  const imgW = img.naturalWidth || img.width;
  const imgH = img.naturalHeight || img.height;
  if (!imgW || !imgH) return [];

  const NativeDetector = (globalThis as { FaceDetector?: NativeFaceDetectorConstructor })
    .FaceDetector;
  if (typeof NativeDetector === 'function') {
    try {
      const detector = new NativeDetector({ fastMode: false, maxDetectedFaces: 25 });
      const faces = await detector.detect(img);
      if (faces.length > 0) {
        return faces.map((face, idx) =>
          normalizeBoxToRegion(
            face.boundingBox.x,
            face.boundingBox.y,
            face.boundingBox.width,
            face.boundingBox.height,
            imgW,
            imgH,
            idx,
            style,
            strength,
            0.12,
          ),
        );
      }
    } catch {
      // Fall through to offline heuristic detector
    }
  }

  const maxSide = 420;
  const scale = Math.min(1, maxSide / Math.max(imgW, imgH));
  const analysisW = Math.max(16, Math.round(imgW * scale));
  const analysisH = Math.max(16, Math.round(imgH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = analysisW;
  canvas.height = analysisH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return [];

  ctx.drawImage(img, 0, 0, analysisW, analysisH);
  const { data } = ctx.getImageData(0, 0, analysisW, analysisH);
  return detectFaceRegionsFromRgba(data, analysisW, analysisH, style, strength);
}
