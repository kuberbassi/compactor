import { render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import CallChip from '../components/CallChip';
import { createAsyncMutex, getOptimalConcurrency, runParallelPool } from '../utils/parallelPool';
import {
  markResourceBusy,
  markResourceIdle,
  registerManagedResource,
  releaseIdleResources,
  releaseManagedResource,
} from '../utils/resourceManager';

describe('CPU parallel processing & resource lifecycle', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('bounds worker concurrency and runs batch items in parallel while preserving result order', async () => {
    let activeWorkers = 0;
    let maxObservedConcurrency = 0;
    const inputs = ['a', 'b', 'c', 'd', 'e'];

    const results = await runParallelPool(
      inputs,
      async (item, index) => {
        activeWorkers += 1;
        maxObservedConcurrency = Math.max(maxObservedConcurrency, activeWorkers);
        await new Promise((resolve) => setTimeout(resolve, (inputs.length - index) * 4));
        activeWorkers -= 1;
        if (item === 'c') throw new Error('isolated item failure');
        return `${item.toUpperCase()}-${index}`;
      },
      { concurrency: 3 },
    );

    expect(maxObservedConcurrency).toBe(3);
    expect(results).toHaveLength(5);
    expect(results[0]).toEqual({ status: 'fulfilled', value: 'A-0', index: 0 });
    expect(results[2].status).toBe('rejected');
    expect(results[4]).toEqual({ status: 'fulfilled', value: 'E-4', index: 4 });
  });

  it('computes safe UI-reserving concurrency from navigator.hardwareConcurrency', () => {
    const original = Object.getOwnPropertyDescriptor(navigator, 'hardwareConcurrency');
    Object.defineProperty(navigator, 'hardwareConcurrency', { configurable: true, value: 16 });
    expect(getOptimalConcurrency()).toBe(15);
    Object.defineProperty(navigator, 'hardwareConcurrency', { configurable: true, value: 8 });
    expect(getOptimalConcurrency(4, true)).toBe(4);
    expect(getOptimalConcurrency(16, true)).toBe(7);
    Object.defineProperty(navigator, 'hardwareConcurrency', { configurable: true, value: 2 });
    expect(getOptimalConcurrency(4, true)).toBe(1);
    if (original) {
      Object.defineProperty(navigator, 'hardwareConcurrency', original);
    }
  });

  it('serializes singleton resource access cleanly via createAsyncMutex', async () => {
    const mutex = createAsyncMutex();
    const order: string[] = [];

    await Promise.all([
      mutex.withLock(async () => {
        order.push('start-1');
        await new Promise((r) => setTimeout(r, 15));
        order.push('end-1');
      }),
      mutex.withLock(async () => {
        order.push('start-2');
        await new Promise((r) => setTimeout(r, 5));
        order.push('end-2');
      }),
    ]);

    expect(order).toEqual(['start-1', 'end-1', 'start-2', 'end-2']);
  });

  it('unloads idle managed resources on timeout and protects active busy engines', async () => {
    vi.useFakeTimers();
    const releaseMock = vi.fn();

    registerManagedResource({
      id: 'test-heavy-wasm',
      label: 'Test Heavy WASM',
      idleTimeoutMs: 500,
      release: releaseMock,
    });

    markResourceBusy('test-heavy-wasm');
    await vi.advanceTimersByTimeAsync(1000);
    expect(releaseMock).not.toHaveBeenCalled();

    // Even explicit idle sweeps skip busy engines unless forced
    await releaseIdleResources(false);
    expect(releaseMock).not.toHaveBeenCalled();

    markResourceIdle('test-heavy-wasm');
    await vi.advanceTimersByTimeAsync(500);
    expect(releaseMock).toHaveBeenCalledTimes(1);

    await releaseManagedResource('test-heavy-wasm', true);
    expect(releaseMock).toHaveBeenCalledTimes(2);
  });

  it('renders determinate green progress fill and percentage badge in CallChip', () => {
    const { container } = render(
      createElement(CallChip, {
        name: 'ffmpeg',
        argument: 'Encoding streams...',
        status: 'running',
        progress: 64,
      }),
    );
    expect(screen.getByText('64%')).toBeInTheDocument();
    const fillEls = container.querySelectorAll<HTMLElement>('[style*="scaleX(0.64)"]');
    expect(fillEls.length).toBeGreaterThanOrEqual(2);
  });

  it('still displays a percentage readout while running even when progress prop is omitted', () => {
    render(
      createElement(CallChip, {
        name: 'sha',
        argument: 'installer.exe',
        status: 'running',
      }),
    );
    expect(screen.getByText(/^\d+%$/)).toBeInTheDocument();
  });
});
