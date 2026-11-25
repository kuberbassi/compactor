/**
 * Bounded CPU-parallel task pool and mutual-exclusion helpers for batch exports.
 * Scales worker concurrency to hardware threads while reserving a core for smooth UI updates.
 */

export interface ParallelPoolProgress {
  completed: number;
  total: number;
  index: number;
  succeeded: number;
  failed: number;
}

export type ParallelItemResult<R> =
  | { status: 'fulfilled'; value: R; index: number }
  | { status: 'rejected'; reason: unknown; index: number };

export interface ParallelPoolOptions {
  concurrency?: number;
  signal?: AbortSignal;
  shouldCancel?: () => boolean;
  onProgress?: (progress: ParallelPoolProgress) => void;
  onItemComplete?: <T>(index: number, result: ParallelItemResult<T>) => void;
}

/**
 * Computes safe worker concurrency based on CPU logical thread count (`hardwareConcurrency`).
 */
export function getOptimalConcurrency(cap = 16, reserveUiCore = true): number {
  const rawCores =
    typeof navigator !== 'undefined' &&
    typeof navigator.hardwareConcurrency === 'number' &&
    Number.isFinite(navigator.hardwareConcurrency) &&
    navigator.hardwareConcurrency > 0
      ? navigator.hardwareConcurrency
      : 4;
  const usable = reserveUiCore ? Math.max(1, rawCores - 1) : rawCores;
  return Math.max(1, Math.min(cap, usable));
}

/**
 * Executes `items` concurrently up to `concurrency`, preserving index order in results
 * and isolating per-item errors so one failed export never aborts remaining files.
 */
export async function runParallelPool<T, R>(
  items: readonly T[],
  worker: (item: T, index: number) => Promise<R>,
  options: ParallelPoolOptions = {},
): Promise<ParallelItemResult<R>[]> {
  const total = items.length;
  if (total === 0) return [];

  const isAborted = () => Boolean(options.signal?.aborted || options.shouldCancel?.());
  const concurrency = Math.min(total, Math.max(1, options.concurrency ?? getOptimalConcurrency()));
  const results = new Array<ParallelItemResult<R>>(total);

  let nextIndex = 0;
  let completed = 0;
  let succeeded = 0;
  let failed = 0;

  const workerLoop = async () => {
    while (true) {
      if (isAborted()) return;
      const currentIndex = nextIndex;
      if (currentIndex >= total) return;
      nextIndex += 1;

      try {
        const value = await worker(items[currentIndex], currentIndex);
        const itemResult: ParallelItemResult<R> = { status: 'fulfilled', value, index: currentIndex };
        results[currentIndex] = itemResult;
        succeeded += 1;
        completed += 1;
        options.onItemComplete?.(currentIndex, itemResult);
      } catch (reason) {
        const itemResult: ParallelItemResult<R> = { status: 'rejected', reason, index: currentIndex };
        results[currentIndex] = itemResult;
        failed += 1;
        completed += 1;
        options.onItemComplete?.(currentIndex, itemResult);
      }

      options.onProgress?.({
        completed,
        total,
        index: currentIndex,
        succeeded,
        failed,
      });
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => workerLoop()));
  return results;
}

/**
 * Simple async FIFO mutex used when a shared singleton WASM engine (e.g. FFmpeg WASM)
 * must serialize access inside an otherwise CPU-parallel export batch.
 */
export function createAsyncMutex() {
  let queue: Promise<void> = Promise.resolve();

  return {
    withLock<T>(task: () => Promise<T>): Promise<T> {
      const next = queue.then(task, task);
      queue = next.then(
        () => undefined,
        () => undefined,
      );
      return next;
    },
  };
}
