import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const instances: Array<{
  load: ReturnType<typeof vi.fn>;
  terminate: ReturnType<typeof vi.fn>;
  on: ReturnType<typeof vi.fn>;
  off: ReturnType<typeof vi.fn>;
  writeFile: ReturnType<typeof vi.fn>;
  exec: ReturnType<typeof vi.fn>;
  readFile: ReturnType<typeof vi.fn>;
  deleteFile: ReturnType<typeof vi.fn>;
}> = [];

let nextLoadImpl: (() => Promise<boolean>) | null = null;
const mockWorkerUrl = vi.hoisted(() => ({ value: 'data:text/javascript;base64,ZmFrZQ==' }));

vi.mock('@ffmpeg/ffmpeg', () => ({
  FFmpeg: class {
    load = vi.fn(() => (nextLoadImpl ? nextLoadImpl() : Promise.resolve(true)));
    terminate = vi.fn(async () => undefined);
    on = vi.fn();
    off = vi.fn();
    writeFile = vi.fn(async () => true);
    exec = vi.fn(async () => 0);
    readFile = vi.fn(async () => new Uint8Array());
    deleteFile = vi.fn(async () => true);
    constructor() {
      instances.push(this);
    }
  },
}));

vi.mock('@ffmpeg/core?url', () => ({ default: '/assets/ffmpeg-core.js' }));
vi.mock('@ffmpeg/core/wasm?url', () => ({ default: '/assets/ffmpeg-core.wasm' }));
vi.mock('@ffmpeg/core-mt?url', () => ({ default: '/assets/ffmpeg-core-mt.js' }));
vi.mock('@ffmpeg/core-mt/wasm?url', () => ({ default: '/assets/ffmpeg-core-mt.wasm' }));
vi.mock('@ffmpeg/core-mt/worker?url', () => ({
  get default() {
    return mockWorkerUrl.value;
  },
}));

vi.mock('../platform/runtime', () => ({
  isMultithreadedWasmSupported: () => true,
  isTauriDesktop: () => false,
}));

import {
  getFFmpeg,
  resetFFmpegLoaderStateForTests,
  terminateFFmpeg,
} from '../utils/ffmpeg/core';
import { parseFfprobeJsonToRawTags } from '../utils/metadata/metadataService';

describe('FFmpeg core loader hardening', () => {
  beforeEach(() => {
    instances.length = 0;
    nextLoadImpl = null;
    mockWorkerUrl.value = 'data:text/javascript;base64,ZmFrZQ==';
    resetFFmpegLoaderStateForTests();
  });

  afterEach(async () => {
    nextLoadImpl = null;
    await terminateFFmpeg();
  });

  it('rejects data-URI MT worker, terminates MT instance, and falls back to a fresh ST instance', async () => {
    const logs: string[] = [];
    const ffmpeg = await getFFmpeg(msg => logs.push(msg));
    expect(instances).toHaveLength(2);
    expect(instances[0].terminate).toHaveBeenCalledOnce();
    expect(instances[0].load).not.toHaveBeenCalled();
    expect(instances[1].load).toHaveBeenCalledOnce();
    expect(ffmpeg).toBe(instances[1]);
    expect(logs.some(m => m.includes('switching to standard WASM core'))).toBe(true);
  });

  it('deduplicates concurrent getFFmpeg calls into a single load', async () => {
    const [a, b] = await Promise.all([
      getFFmpeg(undefined, undefined, { preferSingleThreaded: true }),
      getFFmpeg(undefined, undefined, { preferSingleThreaded: true }),
    ]);
    expect(a).toBe(b);
    expect(instances).toHaveLength(1);
    expect(instances[0].load).toHaveBeenCalledOnce();
  });

  it('terminates an in-flight ST load cleanly and rejects with cancellation', async () => {
    let rejectLoad!: (err: Error) => void;
    nextLoadImpl = () =>
      new Promise<boolean>((_res, rej) => {
        rejectLoad = rej;
      });

    const pendingLoad = getFFmpeg(undefined, undefined, {
      preferSingleThreaded: true,
      timeoutMs: 5_000,
    });
    await Promise.resolve();
    const st = instances[0];
    expect(st).toBeDefined();

    await terminateFFmpeg();
    expect(st.terminate).toHaveBeenCalled();
    rejectLoad(new Error('stopped'));

    await expect(pendingLoad).rejects.toThrow(/cancelled/i);
    expect(instances).toHaveLength(1);
  });

  it('terminates an in-flight MT load without falling back to ST or disabling MT', async () => {
    mockWorkerUrl.value = '/assets/ffmpeg-core.worker.js';
    let rejectMt!: (err: Error) => void;
    nextLoadImpl = () =>
      new Promise<boolean>((_res, rej) => {
        rejectMt = rej;
      });

    const pendingMt = getFFmpeg(undefined, undefined, { timeoutMs: 5_000 });
    // Flush dynamic imports so mtFfmpeg.load() starts
    await vi.waitFor(() => {
      expect(instances).toHaveLength(1);
      expect(instances[0].load).toHaveBeenCalledOnce();
    });

    await terminateFFmpeg();
    expect(instances[0].terminate).toHaveBeenCalled();
    rejectMt(new Error('worker terminated'));

    await expect(pendingMt).rejects.toThrow(/cancelled/i);
    expect(instances).toHaveLength(1);

    // Subsequent call should still attempt MT (mtCoreFailed must remain false)
    nextLoadImpl = null;
    const retried = await getFFmpeg();
    expect(instances).toHaveLength(2);
    expect(retried).toBe(instances[1]);
    expect(instances[1].load).toHaveBeenCalledOnce();
  });

  it('rejects and cleans up when load times out', async () => {
    vi.useFakeTimers();
    try {
      nextLoadImpl = () => new Promise<boolean>(() => undefined);
      const pending = getFFmpeg(undefined, undefined, {
        preferSingleThreaded: true,
        timeoutMs: 250,
      });
      const assertion = expect(pending).rejects.toThrow(/timed out/i);
      await vi.advanceTimersByTimeAsync(300);
      await assertion;
      expect(instances[0].terminate).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('parseFfprobeJsonToRawTags', () => {
  it('omits invalid N/A durations instead of emitting NaNs and parses tags/bitrate', () => {
    const raw = parseFfprobeJsonToRawTags(
      JSON.stringify({
        format: {
          duration: 'N/A',
          bit_rate: '128400',
          tags: { title: 'Demo Track', artist: 'Compactor' },
        },
        streams: [
          {
            index: 0,
            codec_type: 'audio',
            tags: { language: 'eng' },
          },
        ],
      }),
    );

    expect(raw.find(t => t.key === 'duration')).toBeUndefined();
    expect(raw).toContainEqual({ key: 'bitrate', value: '128 kbps', isStreamLevel: false });
    expect(raw).toContainEqual({ key: 'title', value: 'Demo Track', isStreamLevel: false });
    expect(raw).toContainEqual({
      key: 'language',
      value: 'eng',
      streamIndex: 0,
      streamType: 'audio',
      isStreamLevel: true,
    });
  });

  it('formats finite non-negative numeric durations to two decimals', () => {
    const raw = parseFfprobeJsonToRawTags(
      JSON.stringify({
        format: { duration: '42.196', bit_rate: '0' },
      }),
    );
    expect(raw).toContainEqual({ key: 'duration', value: '42.20s', isStreamLevel: false });
    expect(raw.find(t => t.key === 'bitrate')).toBeUndefined();
  });
});
