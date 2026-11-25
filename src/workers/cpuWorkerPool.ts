/**
 * Lazy Web Worker thread pool backed by `exportCpu.worker.ts` and managed by `resourceManager`.
 * Automatically terminates idle workers when exports finish or the tab hides.
 */

import { getOptimalConcurrency } from '../utils/parallelPool';
import { markResourceBusy, markResourceIdle, registerManagedResource, touchManagedResource } from '../utils/resourceManager';
import type { WorkerErrorResponse, WorkerRasterRequest, WorkerRasterResponse } from './exportCpu.worker';

interface WorkerSlot {
  worker: Worker;
  busy: boolean;
}

interface PendingJob {
  request: Omit<WorkerRasterRequest, 'id'>;
  resolve: (value: WorkerRasterResponse) => void;
  reject: (reason?: unknown) => void;
}

const RESOURCE_ID = 'export-cpu-workers';
const WORKER_IDLE_TIMEOUT_MS = 25_000;

let poolSlots: WorkerSlot[] = [];
let pendingQueue: PendingJob[] = [];
const inflight = new Map<number, { slot: WorkerSlot; resolve: (v: WorkerRasterResponse) => void; reject: (e?: unknown) => void }>();
let nextJobId = 1;
let registered = false;

function ensureRegistered(): void {
  if (registered) return;
  registered = true;
  registerManagedResource({
    id: RESOURCE_ID,
    label: 'Export CPU Worker Pool',
    idleTimeoutMs: WORKER_IDLE_TIMEOUT_MS,
    isBusy: () => inflight.size > 0 || pendingQueue.length > 0,
    release: terminateExportCpuWorkers,
  });
}

export function canUseCpuWorkerPool(): boolean {
  return (
    typeof Worker !== 'undefined' &&
    typeof OffscreenCanvas !== 'undefined' &&
    typeof createImageBitmap !== 'undefined'
  );
}

function createWorkerSlot(): WorkerSlot {
  const worker = new Worker(new URL('./exportCpu.worker.ts', import.meta.url), { type: 'module' });
  const slot: WorkerSlot = { worker, busy: false };

  worker.onmessage = (event: MessageEvent<WorkerRasterResponse | WorkerErrorResponse>) => {
    const data = event.data;
    const entry = inflight.get(data.id);
    if (!entry) return;

    inflight.delete(data.id);
    slot.busy = false;
    markResourceIdle(RESOURCE_ID);

    if (data.ok) {
      entry.resolve(data);
    } else {
      entry.reject(new Error(data.error));
    }

    drainQueue();
  };

  worker.onerror = (event: ErrorEvent) => {
    for (const [id, entry] of inflight.entries()) {
      if (entry.slot === slot) {
        inflight.delete(id);
        markResourceIdle(RESOURCE_ID);
        entry.reject(new Error(event.message || 'CPU worker failure'));
      }
    }
    slot.busy = false;
    poolSlots = poolSlots.filter(s => s !== slot);
    try {
      worker.terminate();
    } catch {
      // Safe shutdown
    }
    drainQueue();
  };

  return slot;
}

function dispatchToSlot(slot: WorkerSlot, job: PendingJob): void {
  const id = nextJobId++;
  slot.busy = true;
  markResourceBusy(RESOURCE_ID);
  inflight.set(id, { slot, resolve: job.resolve, reject: job.reject });
  const payload: WorkerRasterRequest = { ...job.request, id };
  slot.worker.postMessage(payload, [payload.buffer]);
}

function drainQueue(): void {
  if (pendingQueue.length === 0) return;
  const maxWorkers = getOptimalConcurrency(16, true);

  while (pendingQueue.length > 0) {
    let slot = poolSlots.find(s => !s.busy);
    if (!slot && poolSlots.length < maxWorkers) {
      slot = createWorkerSlot();
      poolSlots.push(slot);
    }
    if (!slot) break;
    const job = pendingQueue.shift()!;
    dispatchToSlot(slot, job);
  }
}

export function runRasterInCpuWorker(request: Omit<WorkerRasterRequest, 'id'>): Promise<WorkerRasterResponse> {
  if (!canUseCpuWorkerPool()) {
    return Promise.reject(new Error('Worker/OffscreenCanvas not supported'));
  }
  ensureRegistered();
  touchManagedResource(RESOURCE_ID);

  return new Promise<WorkerRasterResponse>((resolve, reject) => {
    pendingQueue.push({ request, resolve, reject });
    drainQueue();
  });
}

export function terminateExportCpuWorkers(): void {
  for (const job of pendingQueue) {
    job.reject(new Error('CPU worker pool terminated'));
  }
  pendingQueue = [];
  for (const [id, entry] of inflight.entries()) {
    inflight.delete(id);
    markResourceIdle(RESOURCE_ID);
    entry.reject(new Error('CPU worker pool terminated'));
  }
  for (const slot of poolSlots) {
    try {
      slot.worker.terminate();
    } catch {
      // Ignore worker shutdown error
    }
  }
  poolSlots = [];
}
