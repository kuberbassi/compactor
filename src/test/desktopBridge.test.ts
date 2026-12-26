import { describe, expect, it } from 'vitest';
import {
  buildHardwareVideoEncoderArgs,
  compressPdfWithDesktop,
  convertOfficeToPdfWithDesktop,
  getDesktopCapabilities,
  getDroppedSourceKey,
  getGpuScaleFilterForEncoder,
  isTauriDesktop,
} from '../utils/desktopBridge';
import { buildAudioFilters } from '../utils/ffmpeg/audio';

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

  it('selects fast VP9 and GPU zero-copy scale filters accurately', () => {
    const plan = buildHardwareVideoEncoderArgs(
      {
        isDesktop: true,
        engineVersion: 'native-0.2',
        hasFfmpeg: true,
        hasLibreOffice: false,
        hwVideoEncoders: ['h264_nvenc'],
        cpuThreads: 8,
      },
      { format: 'webm', crf: 28, preset: 'fast' },
    );
    expect(plan.encoderName).toBe('libvpx-vp9');
    expect(plan.videoArgs).toContain('-cpu-used');
    expect(plan.videoArgs).toContain('4');
    expect(plan.videoArgs).toContain('-tile-columns');

    expect(getGpuScaleFilterForEncoder('h264_nvenc', '1280:720')).toBe('scale_cuda=1280:720');
    expect(getGpuScaleFilterForEncoder('h264_qsv', '1920:1080')).toBe('scale_qsv=1920:1080');
    expect(getGpuScaleFilterForEncoder('h264_videotoolbox', '854:480')).toBe('scale_vt=854:480');
    expect(getGpuScaleFilterForEncoder('libx264', '1280:720')).toBeNull();
  });

  it('builds consistent dropped source keys and O(1) streaming audio fade-out filters', () => {
    const sample = new File(['abc123'], 'MyClip.MP4', { type: 'video/mp4' });
    expect(getDroppedSourceKey(sample)).toBe('myclip.mp4:6');
    expect(getDroppedSourceKey(new Uint8Array([1, 2, 3]))).toBeNull();

    const directFade = buildAudioFilters(
      { bitrate: '192k', format: 'mp3', fadeOutDuration: 2 },
      30,
    );
    expect(directFade).toEqual(['afade=t=out:st=28:d=2']);
    expect(directFade).not.toContain('areverse');

    const dynamicFade = buildAudioFilters(
      { bitrate: '192k', format: 'mp3', fadeOutDuration: 2, removeSilence: true },
      30,
    );
    expect(dynamicFade).toContain('areverse');
  });
});
