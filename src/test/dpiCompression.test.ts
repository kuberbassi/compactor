import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { setJpegDpi } from '../utils/image';
import { encodePngWithRust, resetRustCoreForTests } from '../utils/rustCore';

describe('DPI-based compression & header embedding', () => {
  beforeEach(() => {
    resetRustCoreForTests();
    vi.restoreAllMocks();
  });

  it('inserts JFIF APP0 DPI density bytes when missing in JPEG', async () => {
    // Minimal JPEG SOI + DQT marker without JFIF APP0
    const bareJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x04, 0x00, 0x00, 0xff, 0xd9]);
    const outBlob = await setJpegDpi(new Blob([bareJpeg], { type: 'image/jpeg' }), 200);
    const out = new Uint8Array(await outBlob.arrayBuffer());

    expect(out[0]).toBe(0xff);
    expect(out[1]).toBe(0xd8);
    expect(out[2]).toBe(0xff);
    expect(out[3]).toBe(0xe0);
    // 'JFIF\0'
    expect(String.fromCharCode(out[6], out[7], out[8], out[9])).toBe('JFIF');
    expect(out[13]).toBe(1); // DPI units
    const xDpi = (out[14] << 8) | out[15];
    const yDpi = (out[16] << 8) | out[17];
    expect(xDpi).toBe(200);
    expect(yDpi).toBe(200);
  });

  it('updates existing JFIF APP0 DPI density in-place', async () => {
    const existingJpeg = new Uint8Array([
      0xff, 0xd8,
      0xff, 0xe0, 0x00, 0x10,
      0x4a, 0x46, 0x49, 0x46, 0x00,
      0x01, 0x01, 0x00, 0x00, 0x48, 0x00, 0x48, 0x00, 0x00,
      0xff, 0xd9,
    ]);
    const outBlob = await setJpegDpi(new Blob([existingJpeg], { type: 'image/jpeg' }), 300);
    const out = new Uint8Array(await outBlob.arrayBuffer());

    expect(out.length).toBe(existingJpeg.length);
    expect(out[13]).toBe(1);
    expect((out[14] << 8) | out[15]).toBe(300);
    expect((out[16] << 8) | out[17]).toBe(300);
  });

  it('embeds PNG pHYs DPI chunk via Rust WASM core', async () => {
    const wasmPath = resolve(process.cwd(), 'src/wasm/compactor_core/compactor_core_bg.wasm');
    const mod = await import('../wasm/compactor_core/compactor_core');
    mod.initSync({ module: readFileSync(wasmPath) });

    const rgba = new Uint8ClampedArray(8 * 8 * 4).fill(255);
    const blob = await encodePngWithRust(rgba, 8, 8, { quality: 1.0, dpi: 200 });
    expect(blob).not.toBeNull();
    const bytes = new Uint8Array(await blob!.arrayBuffer());
    const ascii = String.fromCharCode(...bytes);
    expect(ascii.includes('pHYs')).toBe(true);
  });
});
