import { act, fireEvent, render, screen } from '@testing-library/react';
import { Bold, Italic, RotateCcw, RotateCw, Trash2 } from 'lucide-react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AdaptiveToolbarRow,
  computeOverflowGroups,
  ToolbarColorPicker,
  ToolbarIconButton,
} from '../components/toolbar';
import GlideSelect from '../components/GlideSelect';

describe('computeOverflowGroups', () => {
  const sample = [
    { id: 'mode', priority: 100, overflowEligible: false, width: 120 },
    { id: 'rotate', priority: 80, width: 100 },
    { id: 'format', priority: 50, width: 150 },
    { id: 'advanced', priority: 20, width: 140 },
  ];

  it('keeps all items inline when width is sufficient or unmeasured (<= 0)', () => {
    expect(computeOverflowGroups(sample, 0)).toEqual({
      visibleIds: ['mode', 'rotate', 'format', 'advanced'],
      overflowIds: [],
    });
    expect(computeOverflowGroups(sample, 800)).toEqual({
      visibleIds: ['mode', 'rotate', 'format', 'advanced'],
      overflowIds: [],
    });
  });

  it('collapses lowest-priority eligible groups first and never collapses non-eligible items', () => {
    // Total inline = 120+100+150+140 + 3*15 = 555.
    // With overflow trigger reserved (54+15=69): budget = width - 69.
    // Keeping mode+rotate+format requires 120+100+150+2*15 = 400 -> width >= 469.
    const step1 = computeOverflowGroups(sample, 480);
    expect(step1).toEqual({
      visibleIds: ['mode', 'rotate', 'format'],
      overflowIds: ['advanced'],
    });

    // At 320 (budget 251): mode+rotate = 235 fits, format+advanced collapse.
    const step2 = computeOverflowGroups(sample, 320, { previousOverflowIds: step1.overflowIds });
    expect(step2).toEqual({
      visibleIds: ['mode', 'rotate'],
      overflowIds: ['format', 'advanced'],
    });

    // At extremely narrow 100px, mode stays inline because overflowEligible === false.
    const step3 = computeOverflowGroups(sample, 100);
    expect(step3.visibleIds).toEqual(['mode']);
    expect(step3.overflowIds).toEqual(['rotate', 'format', 'advanced']);
  });

  it('breaks priority ties right-to-left and restores original declaration order', () => {
    const tied = [
      { id: 'first', priority: 50, width: 100 },
      { id: 'second', priority: 50, width: 100 },
      { id: 'third', priority: 50, width: 100 },
    ];
    expect(computeOverflowGroups(tied, 270)).toEqual({
      visibleIds: ['first'],
      overflowIds: ['second', 'third'],
    });

    // Widening restores in original declaration order.
    expect(computeOverflowGroups(tied, 600, { previousOverflowIds: ['second', 'third'] })).toEqual({
      visibleIds: ['first', 'second', 'third'],
      overflowIds: [],
    });
  });

  it('applies restore hysteresis buffer to avoid borderline flickering', () => {
    const two = [
      { id: 'a', priority: 100, width: 200 },
      { id: 'b', priority: 20, width: 200 },
    ];
    // Exact inline width is 415. With b already overflowed + 10px buffer, 420 still keeps b overflowed.
    expect(computeOverflowGroups(two, 420, { previousOverflowIds: ['b'], restoreBuffer: 10 }).overflowIds).toEqual(['b']);
    expect(computeOverflowGroups(two, 430, { previousOverflowIds: ['b'], restoreBuffer: 10 }).overflowIds).toEqual([]);
  });
});

describe('AdaptiveToolbarRow', () => {
  let activeWidth = 800;
  let observerCallbacks: Array<() => void> = [];
  const disconnectSpy = vi.fn();
  const originalClientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
  const originalOffsetWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
  const originalResizeObserver = globalThis.ResizeObserver;
  const originalRaf = globalThis.requestAnimationFrame;
  const originalCaf = globalThis.cancelAnimationFrame;

  beforeEach(() => {
    activeWidth = 800;
    observerCallbacks = [];
    disconnectSpy.mockClear();

    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get() {
        return this.classList?.contains('ctb-row') ? activeWidth : 0;
      },
    });
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
      configurable: true,
      get() {
        if (this.classList?.contains('ctb-section')) return 180;
        return 0;
      },
    });

    globalThis.requestAnimationFrame = (cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    };
    globalThis.cancelAnimationFrame = () => {};

    globalThis.ResizeObserver = class {
      private cb: () => void;
      constructor(cb: ResizeObserverCallback) {
        this.cb = () => cb([], this as unknown as ResizeObserver);
        observerCallbacks.push(this.cb);
      }
      observe() {}
      unobserve() {}
      disconnect() {
        observerCallbacks = observerCallbacks.filter(entry => entry !== this.cb);
        disconnectSpy();
      }
    } as unknown as typeof ResizeObserver;
  });

  afterEach(() => {
    if (originalClientWidth) Object.defineProperty(HTMLElement.prototype, 'clientWidth', originalClientWidth);
    if (originalOffsetWidth) Object.defineProperty(HTMLElement.prototype, 'offsetWidth', originalOffsetWidth);
    globalThis.ResizeObserver = originalResizeObserver;
    globalThis.requestAnimationFrame = originalRaf;
    globalThis.cancelAnimationFrame = originalCaf;
  });

  it('collapses low-priority groups whole, keeps alignEnd action pinned, restores on widen, and disconnects observer', () => {
    const onColor = vi.fn();
    const { unmount } = render(
      <AdaptiveToolbarRow
        ariaLabel="Editor toolbar"
        overflowTitle="More tools"
        sections={[
          {
            id: 'rotate',
            label: 'Rotate',
            priority: 100,
            overflowEligible: false,
            minWidth: 180,
            content: (
              <>
                <ToolbarIconButton icon={<RotateCcw />} label="Rotate left" />
                <ToolbarIconButton icon={<RotateCw />} label="Rotate right" />
              </>
            ),
          },
          {
            id: 'emphasis',
            label: 'Emphasis',
            priority: 60,
            minWidth: 180,
            content: (
              <>
                <ToolbarIconButton icon={<Bold />} label="Bold" />
                <ToolbarIconButton icon={<Italic />} label="Italic" />
              </>
            ),
          },
          {
            id: 'style',
            label: 'Style',
            priority: 20,
            minWidth: 180,
            content: <ToolbarColorPicker label="Stroke" value="#ef4444" onChange={onColor} />,
          },
          {
            id: 'delete',
            priority: 95,
            overflowEligible: false,
            alignEnd: true,
            minWidth: 60,
            content: <ToolbarIconButton icon={<Trash2 />} label="Delete" danger />,
          },
        ]}
      />,
    );

    // Wide container: all groups inline, no overflow trigger.
    expect(screen.queryByRole('button', { name: /more tools/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rotate left' })).toBeVisible();
    expect(screen.getByRole('button', { name: /stroke color/i })).toBeVisible();

    // Shrink container to 650: 3*180+2*15+69 = 639 fits, so only Style (lowest priority) collapses.
    activeWidth = 650;
    act(() => {
      for (const cb of [...observerCallbacks]) cb();
    });

    const overflowTrigger = screen.getByRole('button', { name: 'More tools (1 hidden group)' });
    expect(overflowTrigger).toBeVisible();
    expect(screen.getByRole('button', { name: 'Rotate left' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Rotate right' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeVisible();
    expect(screen.queryByRole('button', { name: /stroke color/i })).not.toBeInTheDocument();

    // Opening overflow reveals grouped section with interactive nested color picker.
    fireEvent.click(overflowTrigger);
    const overflowDialog = screen.getByRole('dialog', { name: 'More tools' });
    expect(overflowDialog).toBeVisible();
    expect(screen.getByRole('group', { name: 'Style' })).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: /stroke color/i }));
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Select color #22c55e' }));
    fireEvent.click(screen.getByRole('button', { name: 'Select color #22c55e' }));
    expect(onColor).toHaveBeenCalledWith('#22c55e');
    expect(overflowDialog).toBeVisible();

    // Escape closes inner color picker first, second Escape closes overflow and restores focus.
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(overflowDialog).toBeVisible();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'More tools' })).not.toBeInTheDocument();
    expect(overflowTrigger).toHaveFocus();

    // Widen container back: Style restores inline and overflow trigger disappears.
    activeWidth = 900;
    act(() => {
      for (const cb of [...observerCallbacks]) cb();
    });
    expect(screen.queryByRole('button', { name: /more tools/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /stroke color/i })).toBeVisible();

    const disconnectsBeforeUnmount = disconnectSpy.mock.calls.length;
    unmount();
    expect(disconnectSpy.mock.calls.length).toBe(disconnectsBeforeUnmount + 1);
  });

  it('keeps overflow open when opening and using a portaled GlideSelect inside AdaptiveToolbarRow overflow', () => {
    const onPreset = vi.fn();
    activeWidth = 320;
    render(
      <AdaptiveToolbarRow
        ariaLabel="Video toolbar"
        overflowTitle="More tools"
        sections={[
          {
            id: 'primary',
            label: 'Primary',
            priority: 100,
            overflowEligible: false,
            minWidth: 180,
            content: <ToolbarIconButton icon={<RotateCcw />} label="Reset" />,
          },
          {
            id: 'encoder',
            label: 'Encoder',
            priority: 20,
            minWidth: 180,
            content: (
              <GlideSelect
                value="fast"
                ariaLabel="Encoder speed"
                options={[
                  { value: 'fast', label: 'Fast' },
                  { value: 'slow', label: 'Slow' },
                ]}
                onChange={v => onPreset(v)}
              />
            ),
          },
        ]}
      />,
    );

    const overflowTrigger = screen.getByRole('button', { name: 'More tools (1 hidden group)' });
    fireEvent.click(overflowTrigger);
    const overflowDialog = screen.getByRole('dialog', { name: 'More tools' });
    const selectTrigger = screen.getByRole('combobox', { name: 'Encoder speed' });

    fireEvent.pointerDown(selectTrigger, { button: 0, pointerId: 1 });
    const listbox = screen.getByRole('listbox', { name: 'Encoder speed' });
    expect(listbox.closest('[data-toolbar-portal="true"]')?.parentElement).toBe(document.body);

    fireEvent.mouseDown(screen.getByRole('option', { name: 'Slow' }));
    fireEvent.keyDown(selectTrigger, { key: 'ArrowDown' });
    fireEvent.keyDown(selectTrigger, { key: 'Enter' });
    expect(onPreset).toHaveBeenCalledWith('slow');
    expect(overflowDialog).toBeVisible();

    fireEvent.pointerDown(selectTrigger, { button: 0, pointerId: 2 });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('listbox', { name: 'Encoder speed' })).not.toBeInTheDocument();
    expect(overflowDialog).toBeVisible();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'More tools' })).not.toBeInTheDocument();
    expect(overflowTrigger).toHaveFocus();
  });
});
