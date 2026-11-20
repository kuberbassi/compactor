import { describe, expect, it } from 'vitest';
import { detectFaceRegionsFromRgba } from '../utils/faceDetection';

describe('faceDetection utilities', () => {
  it('detects a textured skin-tone face region and ignores flat background', () => {
    const width = 100;
    const height = 100;
    const rgba = new Uint8ClampedArray(width * height * 4);

    // Fill background with cool blue-gray (non-skin)
    for (let i = 0; i < width * height; i += 1) {
      rgba[i * 4] = 40;
      rgba[i * 4 + 1] = 60;
      rgba[i * 4 + 2] = 90;
      rgba[i * 4 + 3] = 255;
    }

    // Paint a 24x28 textured skin-tone oval/rectangle at (38, 26)
    for (let y = 26; y < 54; y += 1) {
      for (let x = 38; x < 62; x += 1) {
        const idx = (y * width + x) * 4;
        // Vary brightness for eyes/mouth contrast so luminance variance passes
        const isDarkFeature = (y >= 34 && y <= 37 && ((x >= 43 && x <= 46) || (x >= 54 && x <= 57))) ||
          (y >= 46 && y <= 48 && x >= 45 && x <= 55);
        rgba[idx] = isDarkFeature ? 130 : 215;
        rgba[idx + 1] = isDarkFeature ? 95 : 165;
        rgba[idx + 2] = isDarkFeature ? 78 : 135;
        rgba[idx + 3] = 255;
      }
    }

    const regions = detectFaceRegionsFromRgba(rgba, width, height, 'pixelate', 16);
    expect(regions.length).toBeGreaterThanOrEqual(1);
    const first = regions[0];
    expect(first.leftPct).toBeGreaterThanOrEqual(30);
    expect(first.leftPct).toBeLessThanOrEqual(42);
    expect(first.topPct).toBeGreaterThanOrEqual(18);
    expect(first.topPct).toBeLessThanOrEqual(30);
    expect(first.style).toBe('pixelate');
    expect(first.strength).toBe(16);
  });

  it('rejects completely flat skin-colored walls with zero facial contrast', () => {
    const width = 60;
    const height = 60;
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i += 1) {
      rgba[i * 4] = 210;
      rgba[i * 4 + 1] = 160;
      rgba[i * 4 + 2] = 130;
      rgba[i * 4 + 3] = 255;
    }

    const regions = detectFaceRegionsFromRgba(rgba, width, height);
    expect(regions).toEqual([]);
  });
});
