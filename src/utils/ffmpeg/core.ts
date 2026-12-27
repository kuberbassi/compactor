import { FFmpeg } from '@ffmpeg/ffmpeg';
import coreURL from '@ffmpeg/core?url';
import wasmURL from '@ffmpeg/core/wasm?url';
import {
  markResourceBusy,
  markResourceIdle,
  registerManagedResource,
  touchManagedResource,
} from '../resourceManager';
import { isMultithreadedWasmSupported } from '../../platform/runtime';

const FFMPEG_RESOURCE_ID = 'ffmpeg-wasm';
const FFMPEG_IDLE_TIMEOUT_MS = 45_000;
const MT_LOAD_TIMEOUT_MS = 12_000;
const ST_LOAD_TIMEOUT_MS = 30_000;

export interface GetFFmpegOptions {
  /** Use the lightweight single-threaded WASM core (ideal for quick header/metadata probing). */
  preferSingleThreaded?: boolean;
  /** Override load timeout in milliseconds. */
  timeoutMs?: number;
}

let ffmpegInstance: FFmpeg | null = null;
let ffmpegIsMt = false;
let loadingInstance: FFmpeg | null = null;
let loadPromise: Promise<FFmpeg> | null = null;
let loadGeneration = 0;
let mtCoreFailed = false;
let isLoaded = false;
let activeFFmpegJobs = 0;
let registered = false;

// Global delegates to handle callbacks on the singleton instance dynamically
let logDelegate: ((message: string) => void) | null = null;
let progressDelegate: ((progress: number) => void) | null = null;

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s.`));
    }, timeoutMs);
    promise.then(
      value => {
        clearTimeout(timer);
        resolve(value);
      },
      err => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

function createFFmpegInstance(): FFmpeg {
  const ffmpeg = new FFmpeg();
  ffmpeg.on('log', ({ message }) => {
    touchManagedResource(FFMPEG_RESOURCE_ID);
    if (logDelegate) logDelegate(message);
  });
  ffmpeg.on('progress', ({ progress }) => {
    touchManagedResource(FFMPEG_RESOURCE_ID);
    if (progressDelegate) {
      const normalizedPct =
        progress > 1 ? Math.min(100, Math.max(0, progress)) : Math.min(100, Math.max(0, progress * 100));
      progressDelegate(normalizedPct);
    }
  });
  return ffmpeg;
}

async function safeTerminate(instance: FFmpeg | null) {
  if (!instance) return;
  try {
    await instance.terminate();
  } catch {
    // Intentionally suppress FFmpeg.terminate worker shutdown exception
  }
}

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
 * Loads WebAssembly binaries lazily with bounded timeouts, deduplicates concurrent loads,
 * terminates wedged multi-threaded workers before falling back to a fresh single-threaded
 * instance, and auto-terminates after idle periods.
 */
export const getFFmpeg = async (
  onLog?: (message: string) => void,
  onProgress?: (progress: number) => void,
  options?: GetFFmpegOptions,
): Promise<FFmpeg> => {
  ensureResourceRegistered();
  touchManagedResource(FFMPEG_RESOURCE_ID);

  if (onLog) logDelegate = onLog;
  if (onProgress) progressDelegate = onProgress;

  if (ffmpegInstance) {
    return ffmpegInstance;
  }

  if (loadPromise) {
    return loadPromise;
  }

  const preferSingleThreaded = Boolean(options?.preferSingleThreaded);
  const canUseMtCore = !preferSingleThreaded && !mtCoreFailed && isMultithreadedWasmSupported();
  const stTimeoutMs = options?.timeoutMs ?? ST_LOAD_TIMEOUT_MS;
  const mtTimeoutMs = options?.timeoutMs ? Math.min(options.timeoutMs, MT_LOAD_TIMEOUT_MS) : MT_LOAD_TIMEOUT_MS;
  const myGeneration = loadGeneration;

  const task = (async () => {
    if (canUseMtCore) {
      const mtFfmpeg = createFFmpegInstance();
      loadingInstance = mtFfmpeg;
      try {
        logDelegate?.('Loading multi-threaded FFmpeg WASM core...');
        const [{ default: mtCoreURL }, { default: mtWasmURL }, { default: mtWorkerURL }] = await Promise.all([
          import('@ffmpeg/core-mt?url'),
          import('@ffmpeg/core-mt/wasm?url'),
          import('@ffmpeg/core-mt/worker?url'),
        ]);
        if (loadGeneration !== myGeneration) {
          throw new Error('FFmpeg initialization was cancelled.');
        }
        // Guard against any bundler accidentally inlining worker script as a data: URI
        if (mtWorkerURL.startsWith('data:')) {
          throw new Error('Multi-threaded FFmpeg worker URL cannot be inlined as a data URI.');
        }
        await withTimeout(
          mtFfmpeg.load({
            coreURL: mtCoreURL,
            wasmURL: mtWasmURL,
            workerURL: mtWorkerURL,
          }),
          mtTimeoutMs,
          'Multi-threaded FFmpeg load',
        );
        if (loadGeneration !== myGeneration || loadingInstance !== mtFfmpeg) {
          await safeTerminate(mtFfmpeg);
          throw new Error('FFmpeg initialization was cancelled.');
        }
        ffmpegInstance = mtFfmpeg;
        ffmpegIsMt = true;
        isLoaded = true;
        loadingInstance = null;
        return mtFfmpeg;
      } catch (err) {
        if (loadingInstance === mtFfmpeg) loadingInstance = null;
        await safeTerminate(mtFfmpeg);
        // If caller explicitly terminated the load, propagate cancellation without disabling MT or falling back to ST.
        if (loadGeneration !== myGeneration) {
          throw new Error('FFmpeg initialization was cancelled.', { cause: err });
        }
        mtCoreFailed = true;
        logDelegate?.('Multi-threaded core unavailable, switching to standard WASM core...');
      }
    }

    if (loadGeneration !== myGeneration) {
      throw new Error('FFmpeg initialization was cancelled.');
    }

    const stFfmpeg = createFFmpegInstance();
    loadingInstance = stFfmpeg;
    try {
      logDelegate?.('Loading standard FFmpeg WASM core...');
      await withTimeout(
        stFfmpeg.load({
          coreURL,
          wasmURL,
        }),
        stTimeoutMs,
        'FFmpeg WASM load',
      );
      if (loadGeneration !== myGeneration || loadingInstance !== stFfmpeg) {
        await safeTerminate(stFfmpeg);
        throw new Error('FFmpeg initialization was cancelled.');
      }
      ffmpegInstance = stFfmpeg;
      ffmpegIsMt = false;
      isLoaded = true;
      loadingInstance = null;
      return stFfmpeg;
    } catch (err) {
      if (loadingInstance === stFfmpeg) loadingInstance = null;
      await safeTerminate(stFfmpeg);
      if (loadGeneration !== myGeneration) {
        throw new Error('FFmpeg initialization was cancelled.', { cause: err });
      }
      throw err;
    }
  })();

  loadPromise = task;
  try {
    return await task;
  } finally {
    if (loadPromise === task) loadPromise = null;
  }
};

/**
 * Checks if FFmpeg is loaded
 */
export const isFFmpegLoaded = () => isLoaded;
export const isFFmpegMultithreaded = () => ffmpegIsMt;

export const terminateFFmpeg = async () => {
  loadGeneration += 1;
  const loaded = ffmpegInstance;
  const inflight = loadingInstance;
  ffmpegInstance = null;
  loadingInstance = null;
  loadPromise = null;
  ffmpegIsMt = false;
  isLoaded = false;
  activeFFmpegJobs = 0;
  logDelegate = null;
  progressDelegate = null;
  if (inflight && inflight !== loaded) {
    await safeTerminate(inflight);
  }
  await safeTerminate(loaded);
};

export const resetFFmpegLoaderStateForTests = () => {
  mtCoreFailed = false;
  loadGeneration = 0;
};
