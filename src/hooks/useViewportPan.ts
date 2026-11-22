import { useCallback, useEffect, useRef, useState } from 'react';
import type React from 'react';

export interface ViewportPanOffset {
  x: number;
  y: number;
}

interface ComputeAxisParams {
  initPan: number;
  initScroll: number;
  delta: number;
  maxScroll: number;
  maxPan: number;
}

/** Splits pointer drag delta seamlessly between container scroll bounds and free canvas pan. */
export function computeViewportPanAxis({
  initPan,
  initScroll,
  delta,
  maxScroll,
  maxPan,
}: ComputeAxisParams): { scroll: number; pan: number } {
  const targetNet = initPan - initScroll + delta;
  const scroll = Math.max(0, Math.min(maxScroll, -targetNet));
  const pan = Math.max(-maxPan, Math.min(maxPan, targetNet + scroll));
  return { scroll, pan };
}

interface UseViewportPanOptions {
  viewportRef: React.RefObject<HTMLDivElement | null>;
  disabled?: boolean;
}

/** Enables left-button canvas drag panning across both overflowing and fit-to-view viewports. */
export function useViewportPan({ viewportRef, disabled = false }: UseViewportPanOptions) {
  const [panOffset, setPanOffset] = useState<ViewportPanOffset>({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const panOffsetRef = useRef<ViewportPanOffset>({ x: 0, y: 0 });
  const cleanupRef = useRef<(() => void) | null>(null);

  const resetPan = useCallback(() => {
    const zero = { x: 0, y: 0 };
    panOffsetRef.current = zero;
    setPanOffset(zero);
    if (viewportRef.current) {
      viewportRef.current.scrollLeft = 0;
      viewportRef.current.scrollTop = 0;
    }
  }, [viewportRef]);

  useEffect(() => {
    return () => {
      cleanupRef.current?.();
    };
  }, []);

  const handleViewportPanStart = useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      if (disabled || e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, input, select, textarea, a, [role="slider"], .ReactCrop__drag-handle, .ReactCrop__crop-selection')) {
        return;
      }
      const viewport = viewportRef.current;
      if (!viewport) return;

      e.preventDefault();
      cleanupRef.current?.();

      const startX = e.clientX;
      const startY = e.clientY;
      const initScrollLeft = viewport.scrollLeft;
      const initScrollTop = viewport.scrollTop;
      const initPan = panOffsetRef.current;
      setIsPanning(true);

      const onMove = (moveEvent: MouseEvent) => {
        const dx = moveEvent.clientX - startX;
        const dy = moveEvent.clientY - startY;
        const maxScrollLeft = Math.max(0, viewport.scrollWidth - viewport.clientWidth);
        const maxScrollTop = Math.max(0, viewport.scrollHeight - viewport.clientHeight);
        const maxPanX = Math.max(viewport.clientWidth * 0.75, 420);
        const maxPanY = Math.max(viewport.clientHeight * 0.75, 420);

        const nextX = computeViewportPanAxis({
          initPan: initPan.x,
          initScroll: initScrollLeft,
          delta: dx,
          maxScroll: maxScrollLeft,
          maxPan: maxPanX,
        });
        const nextY = computeViewportPanAxis({
          initPan: initPan.y,
          initScroll: initScrollTop,
          delta: dy,
          maxScroll: maxScrollTop,
          maxPan: maxPanY,
        });

        viewport.scrollLeft = nextX.scroll;
        viewport.scrollTop = nextY.scroll;

        if (panOffsetRef.current.x !== nextX.pan || panOffsetRef.current.y !== nextY.pan) {
          const next = { x: nextX.pan, y: nextY.pan };
          panOffsetRef.current = next;
          setPanOffset(next);
        }
      };

      const cleanup = () => {
        setIsPanning(false);
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', cleanup);
        window.removeEventListener('blur', cleanup);
        cleanupRef.current = null;
      };

      cleanupRef.current = cleanup;
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', cleanup);
      window.addEventListener('blur', cleanup);
    },
    [disabled, viewportRef],
  );

  return {
    panOffset,
    isPanning,
    handleViewportPanStart,
    resetPan,
  };
}
