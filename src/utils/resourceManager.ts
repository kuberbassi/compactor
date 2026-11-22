/**
 * Centralized lifecycle registry for heavy WASM runtimes, Web Workers, audio contexts,
 * and GPU/offscreen scratch buffers. Loads remain lazy; registered engines are
 * automatically released after an idle period or when the page becomes hidden
 * (provided no active job is running).
 */

export interface ManagedResourceDescriptor {
  id: string;
  label: string;
  idleTimeoutMs: number;
  isBusy?: () => boolean;
  release: () => Promise<void> | void;
}

interface InternalEntry {
  descriptor: ManagedResourceDescriptor;
  timer: ReturnType<typeof setTimeout> | null;
  busyCount: number;
  lastUsedAt: number;
}

const registry = new Map<string, InternalEntry>();
let listenersAttached = false;

function scheduleIdleTimer(id: string, entry: InternalEntry): void {
  if (entry.timer) {
    clearTimeout(entry.timer);
    entry.timer = null;
  }
  if (entry.descriptor.idleTimeoutMs <= 0 || !Number.isFinite(entry.descriptor.idleTimeoutMs)) {
    return;
  }
  entry.timer = setTimeout(() => {
    entry.timer = null;
    const current = registry.get(id);
    if (!current) return;
    if (current.busyCount > 0 || current.descriptor.isBusy?.()) {
      scheduleIdleTimer(id, current);
      return;
    }
    void releaseManagedResource(id);
  }, entry.descriptor.idleTimeoutMs);
}

function attachGlobalListeners(): void {
  if (listenersAttached || typeof document === 'undefined' || typeof window === 'undefined') {
    return;
  }
  listenersAttached = true;

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      void releaseIdleResources(false);
    }
  });

  window.addEventListener('pagehide', () => {
    void releaseIdleResources(true);
  });
}

/**
 * Registers or updates a lazily-loaded heavy engine for idle & navigation cleanup.
 */
export function registerManagedResource(descriptor: ManagedResourceDescriptor): void {
  attachGlobalListeners();
  const existing = registry.get(descriptor.id);
  if (existing?.timer) {
    clearTimeout(existing.timer);
  }
  const entry: InternalEntry = {
    descriptor,
    timer: null,
    busyCount: existing?.busyCount ?? 0,
    lastUsedAt: Date.now(),
  };
  registry.set(descriptor.id, entry);
  if (entry.busyCount === 0 && !descriptor.isBusy?.()) {
    scheduleIdleTimer(descriptor.id, entry);
  }
}

/**
 * Records activity for a registered engine and refreshes its idle unloading countdown.
 */
export function touchManagedResource(id: string): void {
  const entry = registry.get(id);
  if (!entry) return;
  entry.lastUsedAt = Date.now();
  if (entry.busyCount === 0 && !entry.descriptor.isBusy?.()) {
    scheduleIdleTimer(id, entry);
  }
}

/**
 * Marks a managed engine as actively running a job so idle timers will not unload it mid-task.
 */
export function markResourceBusy(id: string): void {
  const entry = registry.get(id);
  if (!entry) return;
  entry.busyCount += 1;
  entry.lastUsedAt = Date.now();
  if (entry.timer) {
    clearTimeout(entry.timer);
    entry.timer = null;
  }
}

/**
 * Decrements active job count and starts the idle countdown once no jobs remain.
 */
export function markResourceIdle(id: string): void {
  const entry = registry.get(id);
  if (!entry) return;
  entry.busyCount = Math.max(0, entry.busyCount - 1);
  entry.lastUsedAt = Date.now();
  if (entry.busyCount === 0 && !entry.descriptor.isBusy?.()) {
    scheduleIdleTimer(id, entry);
  }
}

/**
 * Explicitly releases a registered resource by id unless it is busy and `force` is false.
 */
export async function releaseManagedResource(id: string, force = false): Promise<boolean> {
  const entry = registry.get(id);
  if (!entry) return false;
  if (!force && (entry.busyCount > 0 || entry.descriptor.isBusy?.())) {
    return false;
  }
  if (entry.timer) {
    clearTimeout(entry.timer);
    entry.timer = null;
  }
  try {
    await entry.descriptor.release();
  } catch {
    // Cleanup failures must not interrupt caller lifecycle
  }
  return true;
}

/**
 * Releases all non-busy managed engines (or all engines when `force` is true).
 * Ideal when returning to the home dashboard or receiving page hide notifications.
 */
export async function releaseIdleResources(force = false): Promise<string[]> {
  const released: string[] = [];
  const entries = Array.from(registry.entries());
  await Promise.all(
    entries.map(async ([id]) => {
      const didRelease = await releaseManagedResource(id, force);
      if (didRelease) released.push(id);
    }),
  );
  return released;
}

export function getManagedResourceIds(): string[] {
  return Array.from(registry.keys());
}
