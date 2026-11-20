import { describe, expect, it } from 'vitest';
import { isHeicFile } from '../utils/heic';
import {
  getPreferredTarget,
  getSupportedTargets,
  isSupportedSourceFormat,
} from '../utils/conversionCapabilities';

describe('HEIC / HEIF support', () => {
  it('detects HEIC and HEIF files by extension or MIME type', () => {
    expect(isHeicFile({ name: 'IMG_1024.HEIC', type: '' })).toBe(true);
    expect(isHeicFile({ name: 'photo.heif', type: '' })).toBe(true);
    expect(isHeicFile({ name: 'upload.bin', type: 'image/heic' })).toBe(true);
    expect(isHeicFile({ name: 'photo.jpg', type: 'image/jpeg' })).toBe(false);
  });

  it('registers HEIC and HEIF conversion targets and preferred output', () => {
    expect(isSupportedSourceFormat('heic')).toBe(true);
    expect(isSupportedSourceFormat('heif')).toBe(true);

    const targets = getSupportedTargets('heic');
    expect(targets.has('jpg')).toBe(true);
    expect(targets.has('png')).toBe(true);
    expect(targets.has('webp')).toBe(true);
    expect(targets.has('pdf')).toBe(true);

    expect(getPreferredTarget([{ name: 'IMG_001.heic' }], targets)).toBe('jpg');
  });
});
