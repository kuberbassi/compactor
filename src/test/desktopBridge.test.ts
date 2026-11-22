import { describe, expect, it } from 'vitest';
import {
  compressPdfWithDesktop,
  convertOfficeToPdfWithDesktop,
  getDesktopCapabilities,
  isTauriDesktop,
} from '../utils/desktopBridge';

describe('desktopBridge in browser/non-Tauri environment', () => {
  it('detects non-Tauri browser environment and falls back cleanly', async () => {
    expect(isTauriDesktop()).toBe(false);
    const caps = await getDesktopCapabilities();
    expect(caps).toEqual({
      isDesktop: false,
      engineVersion: 'web-wasm',
      hasFfmpeg: false,
      hasFfprobe: false,
      hasLibreOffice: false,
      hwVideoEncoders: [],
      cpuThreads: expect.any(Number),
    });

    const dummyDocx = new File(['hello'], 'doc.docx', {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    expect(await convertOfficeToPdfWithDesktop(dummyDocx, 'docx')).toBeNull();
    expect(await compressPdfWithDesktop(new Uint8Array([1, 2, 3]), false)).toBeNull();
  });
});
