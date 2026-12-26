import { FFmpeg } from '@ffmpeg/ffmpeg';
import coreURL from '@ffmpeg/core?url';
import wasmURL from '@ffmpeg/core/wasm?url';
import {
  markResourceBusy,
  markResourceIdle,
  registerManagedResource,
  touchManagedResource,
} from '../resourceManager';

const FFMPEG_RESOURCE_ID = 'ffmpeg-wasm';
const FFMPEG_IDLE_TIMEOUT_MS = 45_000;

let ffmpegInstance: FFmpeg | null = null;
let isLoaded = false;
let activeFFmpegJobs = 0;
let registered = false;

// Global delegates to handle callbacks on the singleton instance dynamically
let logDelegate: ((message: string) => void) | null = null;
let progressDelegate: ((progress: number) => void) | null = null;

function ensureResourceRegistered() {
  if (registered) return;
  registered = true;
  registerManagedResource({
    id: FFMPEG_RESOURCE_ID,
    label: 'FFmpeg WebAssembly Worker',
    idleTimeoutMs: FFMPEG_IDLE_TIMEOUT_MS,
    isBusy: () => activeFFmpegJobs > 0,
    release: terminateFFmpeg,
  });
}

export const beginFFmpegJob = () => {
  ensureResourceRegistered();
  activeFFmpegJobs += 1;
  markResourceBusy(FFMPEG_RESOURCE_ID);
};

export const endFFmpegJob = () => {
  activeFFmpegJobs = Math.max(0, activeFFmpegJobs - 1);
  markResourceIdle(FFMPEG_RESOURCE_ID);
};

/**
 * Gets or initializes the singleton FFmpeg instance.
 * Loads WebAssembly binaries lazily and auto-terminates after idle periods.
 */
export const getFFmpeg = async (
  onLog?: (message: string) => void,
  onProgress?: (progress: number) => void
): Promise<FFmpeg> => {
  ensureResourceRegistered();
  touchManagedResource(FFMPEG_RESOURCE_ID);

  if (onLog) logDelegate = onLog;
  if (onProgress) progressDelegate = onProgress;

  if (ffmpegInstance) {
    return ffmpegInstance;
  }

  const ffmpeg = new FFmpeg();
  
  ffmpeg.on('log', ({ message }) => {
    touchManagedResource(FFMPEG_RESOURCE_ID);
    if (logDelegate) logDelegate(message);
  });
  
  ffmpeg.on('progress', ({ progress }) => {
    touchManagedResource(FFMPEG_RESOURCE_ID);
    if (progressDelegate) {
      const normalizedPct = progress > 1 ? Math.min(100, Math.max(0, progress)) : Math.min(100, Math.max(0, progress * 100));
      progressDelegate(normalizedPct);
    }
  });

  const canUseMtCore =
    typeof self !== 'undefined' &&
    Boolean((self as { crossOriginIsolated?: boolean }).crossOriginIsolated) &&
    typeof SharedArrayBuffer !== 'undefined';

  let loadedMt = false;
  if (canUseMtCore) {
    try {
      const [{ default: mtCoreURL }, { default: mtWasmURL }, { default: mtWorkerURL }] = await Promise.all([
        import('@ffmpeg/core-mt?url'),
        import('@ffmpeg/core-mt/wasm?url'),
        import('@ffmpeg/core-mt/worker?url'),
      ]);
      await ffmpeg.load({
        coreURL: mtCoreURL,
        wasmURL: mtWasmURL,
        workerURL: mtWorkerURL,
      });
      loadedMt = true;
    } catch {
      loadedMt = false;
    }
  }

  if (!loadedMt) {
    await ffmpeg.load({
      coreURL,
      wasmURL,
    });
  }

  ffmpegInstance = ffmpeg;
  isLoaded = true;
  return ffmpeg;
};

/**
 * Checks if FFmpeg is loaded
 */
export const isFFmpegLoaded = () => isLoaded;

export const terminateFFmpeg = async () => {
  if (ffmpegInstance) {
    const inst = ffmpegInstance;
    ffmpegInstance = null;
    isLoaded = false;
    activeFFmpegJobs = 0;
    logDelegate = null;
    progressDelegate = null;
    try {
      await inst.terminate();
    } catch {
      // Intentionally suppress FFmpeg.terminate worker shutdown exception
    }
  }
};
