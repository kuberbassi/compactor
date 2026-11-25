'use client';

import React, { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  CommandLineIcon,
  File02Icon,
  PencilEdit01Icon,
  RefreshIcon,
  Search01Icon,
  Tick02Icon
} from '@hugeicons/core-free-icons';

export type CallChipStatus = 'idle' | 'running' | 'done' | 'error';
export type CallChipIcon = 'terminal' | 'file' | 'search' | 'edit';

export interface CallChipProps {
  icon?: CallChipIcon | ReactNode;
  name?: string;
  argument?: string;
  status?: CallChipStatus;
  /** Determinate completion percentage (`0` to `100`). When provided, fills cleanly to that exact ratio. */
  progress?: number;
  expectedMs?: number;
  size?: number;
  radius?: number;
  color?: string;
  surfaceColor?: string;
  progressColor?: string;
  progressOpacity?: number;
  doneColor?: string;
  errorColor?: string;
  washOpacity?: number;
  shake?: number;
  showTimer?: boolean;
  onRetry?: () => void;
  className?: string;
  style?: CSSProperties;
}

const SHAKE = [0, -1, 1, -0.66, 0.66, -0.33, 0];
const ICONS: Record<CallChipIcon, typeof CommandLineIcon> = {
  terminal: CommandLineIcon,
  file: File02Icon,
  search: Search01Icon,
  edit: PencilEdit01Icon
};
const WORDS: Record<CallChipStatus, string> = { running: 'running', done: 'done', error: 'failed', idle: 'queued' };

const fmt = (ms: number) => (ms < 10000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`);
const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

const CallChip: React.FC<CallChipProps> = ({
  icon = 'terminal',
  name = 'bash',
  argument = 'npm test',
  status = 'running',
  progress,
  expectedMs = 2500,
  size = 34,
  radius = 10,
  color = 'currentColor',
  surfaceColor = '#27272a',
  progressColor = '#2ce583',
  progressOpacity = 0.2,
  doneColor = '#2ce583',
  errorColor = '#ef4444',
  washOpacity = 0.16,
  shake = 6,
  showTimer = true,
  onRetry,
  className = '',
  style
}) => {
  const rootRef = useRef<HTMLSpanElement>(null);
  const fillRef = useRef<HTMLSpanElement>(null);
  const barRef = useRef<HTMLSpanElement>(null);
  const pctRef = useRef<HTMLSpanElement>(null);
  const timerRef = useRef<HTMLSpanElement>(null);
  const mountedRef = useRef(false);
  const fraction = useRef(0);
  const clock = useRef({ ms: 0 });
  const shakeAnim = useRef<Animation | null>(null);
  const statusRef = useRef(status);
  statusRef.current = status;
  const [mounted, setMounted] = useState(false);
  const [pressed, setPressed] = useState(false);
  const [announce, setAnnounce] = useState('');

  const hasDeterminateProgress = typeof progress === 'number' && Number.isFinite(progress);
  const clampedPct = hasDeterminateProgress ? Math.max(0, Math.min(100, progress)) : null;

  const setFraction = (f: number, instant: boolean) => {
    const safeF = Math.max(0, Math.min(1, f));
    fraction.current = safeF;
    [fillRef.current, barRef.current].forEach(el => {
      if (!el) return;
      if (instant) el.style.transition = 'none';
      el.style.transform = `scaleX(${safeF})`;
      if (instant) {
        void el.getBoundingClientRect();
        el.style.transition = '';
      }
    });
  };

  const apply = (s: CallChipStatus, animate: boolean) => {
    if (s === 'running') {
      shakeAnim.current?.cancel();
      if (clampedPct !== null) {
        setFraction(Math.max(0.03, clampedPct / 100), !animate);
      } else {
        setFraction(0, true);
        if (animate) setFraction(0.85, false);
      }
    } else if (s === 'done') {
      setFraction(1, !animate);
    } else if (s === 'error') {
      const fill = fillRef.current;
      const live = fill ? new DOMMatrix(getComputedStyle(fill).transform).a : fraction.current;
      setFraction(Math.min(1, Math.max(0, live)), true);
      if (animate && shake > 0 && !reduceMotion() && rootRef.current) {
        shakeAnim.current = rootRef.current.animate(
          SHAKE.map(k => ({ transform: `translateX(${k * shake}px)`, easing: 'cubic-bezier(0.77, 0, 0.175, 1)' })),
          { duration: 450, composite: 'add' }
        );
      }
    } else {
      setFraction(0, true);
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    setMounted(true);
    apply(statusRef.current, true);
    return () => {
      mountedRef.current = false;
      shakeAnim.current?.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLayoutEffect(() => {
    if (mountedRef.current) apply(status, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, clampedPct]);

  useEffect(() => {
    const write = (ms: number) => {
      clock.current.ms = ms;
      if (timerRef.current) timerRef.current.textContent = fmt(ms);
      if (pctRef.current && clampedPct === null && status === 'running') {
        const est = Math.min(95, Math.max(0, Math.round(95 * (1 - Math.exp(-(ms / Math.max(400, expectedMs)) * 2.4)))));
        pctRef.current.textContent = `${est}%`;
      }
    };
    if (status !== 'running') {
      if ((status === 'idle' || !clock.current.ms) && timerRef.current) timerRef.current.textContent = '—';
      return undefined;
    }
    const startedAt = performance.now();
    write(0);
    if (reduceMotion()) {
      const id = setInterval(() => write(performance.now() - startedAt), 100);
      return () => {
        clearInterval(id);
        write(performance.now() - startedAt);
      };
    }
    let raf = 0;
    const tick = () => {
      write(performance.now() - startedAt);
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(raf);
      write(performance.now() - startedAt);
    };
  }, [status, clampedPct, expectedMs]);

  useEffect(() => {
    const ms = showTimer && clock.current.ms ? Math.round(clock.current.ms) : 0;
    const when = status === 'done' && ms ? ` in ${ms} ms` : status === 'error' && ms ? ` after ${ms} ms` : '';
    const pctText = clampedPct !== null && status === 'running' ? ` ${Math.round(clampedPct)}%` : '';
    setAnnounce(`${name} ${argument}, ${WORDS[status] ?? status}${pctText}${when}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, clampedPct]);

  const font = Math.max(11, Math.round(size * 0.36));
  const toolIcon = typeof icon === 'string' ? (ICONS[icon as CallChipIcon] ?? ICONS.terminal) : null;
  const iconSize = font + 2;

  return (
    <span
      ref={rootRef}
      role="status"
      aria-busy={status === 'running' || undefined}
      data-status={status}
      data-mounted={mounted ? '' : undefined}
      data-pressed={pressed ? '' : undefined}
      className={`group relative box-border inline-flex items-center overflow-hidden leading-none whitespace-nowrap select-none [-webkit-touch-callout:none] [height:var(--cc-size)] [padding:0_var(--cc-pad)] [gap:var(--cc-gap)] [border-radius:var(--cc-radius)] [background:var(--cc-surface)] [color:var(--cc-color)] [font-size:var(--cc-font)] [transition:transform_160ms_cubic-bezier(0.23,1,0.32,1)] data-[status=error]:cursor-pointer data-[pressed]:scale-[0.97] motion-reduce:data-[pressed]:scale-100${className ? ` ${className}` : ''}`}
      style={
        {
          '--cc-size': `${size}px`,
          '--cc-font': `${font}px`,
          '--cc-pad': `${Math.round(size * 0.34)}px`,
          '--cc-gap': `${Math.round(font * 0.5)}px`,
          '--cc-radius': `${radius}px`,
          '--cc-color': color,
          '--cc-surface': surfaceColor,
          '--cc-progress': progressColor,
          '--cc-progress-pct': `${progressOpacity * 100}%`,
          '--cc-done': doneColor,
          '--cc-error': errorColor,
          '--cc-wash-pct': `${washOpacity * 100}%`,
          '--cc-expected': `${hasDeterminateProgress ? 220 : expectedMs}ms`,
          ...style
        } as CSSProperties
      }
    >
      {/* Determinate / Active Green Fill Backdrop */}
      <span
        ref={fillRef}
        className="pointer-events-none absolute inset-0 origin-left scale-x-0 will-change-transform [background:color-mix(in_srgb,var(--cc-progress)_var(--cc-progress-pct),transparent)] group-data-[status=running]:[transition:transform_var(--cc-expected)_cubic-bezier(0.22,1,0.36,1)] group-data-[status=done]:[background:color-mix(in_srgb,var(--cc-done)_var(--cc-wash-pct),transparent)] group-data-[status=done]:[transition:transform_200ms_cubic-bezier(0.23,1,0.32,1),background-color_120ms_ease] group-data-[status=error]:[background:color-mix(in_srgb,var(--cc-error)_var(--cc-wash-pct),transparent)] group-not-data-[mounted]:transition-none!"
        aria-hidden="true"
      />

      {/* Crisp Bottom Progress Beam Track */}
      <span
        ref={barRef}
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] origin-left scale-x-0 will-change-transform [background:var(--cc-progress)] [box-shadow:0_0_8px_var(--cc-progress)] group-data-[status=running]:[transition:transform_var(--cc-expected)_cubic-bezier(0.22,1,0.36,1)] group-data-[status=done]:[background:var(--cc-done)] group-data-[status=error]:[background:var(--cc-error)] group-not-data-[mounted]:transition-none!"
        aria-hidden="true"
      />

      {/* Crisp Hardware LED / State Glyph (zero motion blur) */}
      <span
        className="relative flex-none flex items-center justify-center [width:calc(var(--cc-font)+2px)] [height:calc(var(--cc-font)+2px)]"
        aria-hidden="true"
      >
        {status === 'running' ? (
          <span className="relative flex items-center justify-center w-2.5 h-2.5">
            <span className="absolute inset-0 bg-[#2ce583]/35 animate-ping" />
            <span className="relative w-1.5 h-1.5 bg-[#2ce583] shadow-[0_0_6px_#2ce583]" />
          </span>
        ) : status === 'done' ? (
          <span className="text-[var(--cc-done)] flex items-center justify-center">
            <HugeiconsIcon icon={Tick02Icon} size={iconSize} strokeWidth={2.2} />
          </span>
        ) : status === 'error' ? (
          <span className="text-[var(--cc-error)] flex items-center justify-center">
            <HugeiconsIcon icon={RefreshIcon} size={iconSize} strokeWidth={2} />
          </span>
        ) : (
          <span className="opacity-80 flex items-center justify-center">
            {toolIcon ? <HugeiconsIcon icon={toolIcon} size={iconSize} strokeWidth={1.8} /> : icon}
          </span>
        )}
      </span>

      <span className="relative flex-none font-semibold tracking-tight" aria-hidden="true">
        {name}
      </span>
      <span className="relative min-w-0 flex-1 truncate opacity-80" aria-hidden="true">
        {argument}
      </span>

      {status === 'running' ? (
        <span
          className="relative min-w-[4.5ch] w-[4.5ch] flex-none text-right font-mono font-bold tabular-nums text-[#2ce583]"
          aria-hidden="true"
        >
          {clampedPct !== null ? `${Math.round(clampedPct)}%` : <span ref={pctRef}>0%</span>}
        </span>
      ) : null}

      {showTimer ? (
        <span
          ref={timerRef}
          className={`relative flex-none text-right tabular-nums opacity-45 text-[0.9em] ${status === 'running' ? 'min-w-[7ch] w-[7ch]' : 'min-w-[2ch]'}`}
          aria-hidden="true"
        >
          0 ms
        </span>
      ) : null}

      {status === 'error' && onRetry ? (
        <button
          type="button"
          className="absolute -inset-[5px] m-0 cursor-pointer touch-manipulation appearance-none border-0 bg-transparent p-0 outline-none [border-radius:var(--cc-radius)] [-webkit-tap-highlight-color:transparent]"
          aria-label={`Retry ${name} ${argument}`}
          onClick={() => onRetry()}
          onPointerDown={() => setPressed(true)}
          onPointerUp={() => setPressed(false)}
          onPointerCancel={() => setPressed(false)}
        />
      ) : null}
      <span className="sr-only">{announce}</span>
    </span>
  );
};

export default CallChip;
