import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { ArrowLeft, ArrowRight, FileText, Lock as LockIcon } from 'lucide-react';
import { WorkspaceZoomControls } from '../../../components/Workspace/WorkspaceControls';
import WarmTooltip from '../../../components/WarmTooltip';
import { useViewportPan } from '../../../hooks/useViewportPan';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker;

interface PdfSinglePageStageProps {
  file?: File;
  /** 1-based page number in source PDF */
  pageNumber: number;
  /** 1-based index displayed in toolbar ("Page X of Y") */
  displayPageNumber: number;
  totalPages: number;
  thumbnailUrl?: string;
  rotation?: number;
  zoom: number;
  onZoomChange: (nextZoom: number) => void;
  minZoom?: number;
  maxZoom?: number;
  zoomStep?: number;
  onPreviousPage?: () => void;
  onNextPage?: () => void;
  canPreviousPage?: boolean;
  canNextPage?: boolean;
  extraToolbarActions?: React.ReactNode;
  overlays?: React.ReactNode;
  lockedTitle?: string;
  lockedDescription?: string;
  emptyMessage?: string;
}

/**
 * Shared Edit-PDF-style single-page stage viewport used across Organize, Split,
 * Watermark/Sign/Stamp, Security, and Convert workflows. Renders one page at
 * high DPI via pdf.js with pan, wheel-zoom, and hardware-styled zoom capsule.
 */
export const PdfSinglePageStage: React.FC<PdfSinglePageStageProps> = ({
  file,
  pageNumber,
  displayPageNumber,
  totalPages,
  thumbnailUrl,
  rotation = 0,
  zoom,
  onZoomChange,
  minZoom = 40,
  maxZoom = 200,
  zoomStep = 10,
  onPreviousPage,
  onNextPage,
  canPreviousPage = displayPageNumber > 1,
  canNextPage = displayPageNumber < totalPages,
  extraToolbarActions,
  overlays,
  lockedTitle,
  lockedDescription,
  emptyMessage,
}) => {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pdfDocRef = useRef<{
    file: File;
    doc: PDFDocumentProxy;
    loading: ReturnType<typeof pdfjsLib.getDocument>;
  } | null>(null);
  const pageCacheRef = useRef<{
    file: File;
    entries: Map<string, { bitmap: HTMLCanvasElement; renderedScale: number; maxCapReached: boolean }>;
  } | null>(null);
  const pendingZoomAnchorRef = useRef<{
    cursorX: number;
    cursorY: number;
    clientX: number;
    clientY: number;
    ratio: number;
  } | null>(null);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const [canvasReady, setCanvasReady] = useState(false);

  const { panOffset, isPanning, resetPan, handleViewportPanStart } = useViewportPan({
    viewportRef: stageRef,
    disabled: Boolean(lockedTitle || emptyMessage),
  });

  useLayoutEffect(() => {
    const anchor = pendingZoomAnchorRef.current;
    const stage = stageRef.current;
    if (!anchor || !stage) return;
    pendingZoomAnchorRef.current = null;
    const rect = stage.getBoundingClientRect();
    stage.scrollLeft = anchor.cursorX * anchor.ratio - (anchor.clientX - rect.left);
    stage.scrollTop = anchor.cursorY * anchor.ratio - (anchor.clientY - rect.top);
  }, [zoom]);

  // Cursor-anchored Ctrl/Cmd + wheel zoom with zero layout jump
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const handleWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const current = zoomRef.current;
      const stepDelta = Math.abs(event.deltaY) >= 40
        ? Math.sign(-event.deltaY) * 8
        : Math.round(-event.deltaY * 0.16) || (event.deltaY < 0 ? 4 : -4);
      const next = Math.max(minZoom, Math.min(maxZoom, current + stepDelta));
      if (next === current) return;
      const rect = stage.getBoundingClientRect();
      pendingZoomAnchorRef.current = {
        cursorX: event.clientX - rect.left + stage.scrollLeft,
        cursorY: event.clientY - rect.top + stage.scrollTop,
        clientX: event.clientX,
        clientY: event.clientY,
        ratio: next / current,
      };
      onZoomChange(next);
    };
    stage.addEventListener('wheel', handleWheel, { passive: false });
    return () => stage.removeEventListener('wheel', handleWheel);
  }, [maxZoom, minZoom, onZoomChange]);

  const blitToStageCanvas = (source: HTMLCanvasElement) => {
    const target = canvasRef.current;
    if (!target || source.width === 0 || source.height === 0) return;
    if (target.width !== source.width || target.height !== source.height) {
      target.width = source.width;
      target.height = source.height;
    }
    const ctx = target.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, target.width, target.height);
    ctx.drawImage(source, 0, 0);
  };

  // High-DPI single-page canvas render using LRU bitmap cache + offscreen blit (never flashes blank on zoom)
  useEffect(() => {
    if (!file || lockedTitle || emptyMessage || pageNumber < 1) {
      setCanvasReady(false);
      return;
    }

    let cancelled = false;
    let activeRenderTask: { cancel?: () => void; promise: Promise<unknown> } | undefined;
    let warmTimer = 0;

    if (pageCacheRef.current?.file !== file) {
      if (pageCacheRef.current) {
        pageCacheRef.current.entries.forEach(entry => {
          entry.bitmap.width = 0;
          entry.bitmap.height = 0;
        });
      }
      pageCacheRef.current = { file, entries: new Map() };
    }

    const cache = pageCacheRef.current.entries;
    const cacheKey = `${pageNumber}:${rotation}`;
    const cached = cache.get(cacheKey);
    if (cached) {
      // Refresh LRU insertion order and blit cached sharp frame immediately
      cache.delete(cacheKey);
      cache.set(cacheKey, cached);
      blitToStageCanvas(cached.bitmap);
      setCanvasReady(true);

      const dpr = Math.min(Math.max(window.devicePixelRatio || 1.5, 2), 3);
      const neededZoomScale = (Math.max(240, Math.round(736 * (zoom / 100))) * dpr) / 612;
      if (cached.maxCapReached || neededZoomScale <= cached.renderedScale * 1.32) {
        return;
      }
    }

    const delayMs = cached ? 180 : 12;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          let doc: PDFDocumentProxy;
          if (pdfDocRef.current?.file === file) {
            doc = pdfDocRef.current.doc;
          } else {
            const previousLoading = pdfDocRef.current?.loading;
            pdfDocRef.current = null;
            if (previousLoading) void previousLoading.destroy();

            if (typeof file.arrayBuffer !== 'function') {
              if (!cancelled && !cached) setCanvasReady(false);
              return;
            }
            const bytes = await file.arrayBuffer();
            if (cancelled || bytes.byteLength === 0) return;

            const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(bytes), verbosity: 0 });
            doc = await loadingTask.promise;
            if (cancelled) {
              void loadingTask.destroy();
              return;
            }
            pdfDocRef.current = { file, doc, loading: loadingTask };
          }

          const renderIntoCache = async (targetPageNum: number, zoomTarget: number) => {
            const clampedPage = Math.max(1, Math.min(targetPageNum, doc.numPages || 1));
            const page = await doc.getPage(clampedPage);
            if (cancelled) return null;

            const baseViewport = page.getViewport({ scale: 1, rotation });
            const effectiveZoom = Math.max(130, zoomTarget);
            const displayWidth = Math.max(240, Math.round(736 * (effectiveZoom / 100)));
            const baseScale = displayWidth / Math.max(1, baseViewport.width);
            const dpr = Math.min(Math.max(window.devicePixelRatio || 1.5, 2), 3);
            const maxEdgeScale = 3072 / Math.max(1, baseViewport.width, baseViewport.height);
            const desiredScale = baseScale * dpr;
            const safeScale = Math.min(desiredScale, maxEdgeScale);
            const maxCapReached = desiredScale >= maxEdgeScale - 0.01;
            const viewport = page.getViewport({ scale: safeScale, rotation });

            const offscreen = document.createElement('canvas');
            offscreen.width = Math.max(1, Math.ceil(viewport.width));
            offscreen.height = Math.max(1, Math.ceil(viewport.height));

            const renderTask = page.render({ canvas: offscreen, viewport });
            activeRenderTask = renderTask;
            await renderTask.promise;
            if (cancelled) {
              offscreen.width = 0;
              offscreen.height = 0;
              return null;
            }
            return { bitmap: offscreen, renderedScale: safeScale, maxCapReached };
          };

          const rendered = await renderIntoCache(pageNumber, zoom);
          if (cancelled || !rendered || !canvasRef.current) return;

          const existing = cache.get(cacheKey);
          if (existing && existing.bitmap !== rendered.bitmap) {
            existing.bitmap.width = 0;
            existing.bitmap.height = 0;
          }
          cache.set(cacheKey, rendered);
          while (cache.size > 8) {
            const oldestKey = cache.keys().next().value;
            if (oldestKey === undefined) break;
            const evicted = cache.get(oldestKey);
            if (evicted) {
              evicted.bitmap.width = 0;
              evicted.bitmap.height = 0;
            }
            cache.delete(oldestKey);
          }

          blitToStageCanvas(rendered.bitmap);
          setCanvasReady(true);

          // Pre-warm next page in idle time for instantaneous page turn
          const nextNum = pageNumber + 1;
          const nextKey = `${nextNum}:${rotation}`;
          if (nextNum <= (doc.numPages || 1) && !cache.has(nextKey)) {
            warmTimer = window.setTimeout(() => {
              void renderIntoCache(nextNum, zoomRef.current).then(nextRendered => {
                if (cancelled || !nextRendered) return;
                if (!cache.has(nextKey)) {
                  cache.set(nextKey, nextRendered);
                } else {
                  nextRendered.bitmap.width = 0;
                  nextRendered.bitmap.height = 0;
                }
              }).catch(() => undefined);
            }, 140);
          }
        } catch {
          if (!cancelled && !cached) {
            setCanvasReady(false);
          }
        }
      })();
    }, delayMs);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.clearTimeout(warmTimer);
      activeRenderTask?.cancel?.();
    };
  }, [emptyMessage, file, lockedTitle, pageNumber, rotation, zoom]);

  useEffect(() => {
    const cacheRef = pageCacheRef;
    return () => {
      if (cacheRef.current) {
        cacheRef.current.entries.forEach(entry => {
          entry.bitmap.width = 0;
          entry.bitmap.height = 0;
        });
        cacheRef.current = null;
      }
      if (pdfDocRef.current?.loading) {
        void pdfDocRef.current.loading.destroy();
        pdfDocRef.current = null;
      }
    };
  }, []);

  if (emptyMessage) {
    return (
      <main className="pdf-organizer__stage">
        <div ref={stageRef} className="pdf-organizer__stage-scroll">
          <div className="pdf-organizer__empty">{emptyMessage}</div>
        </div>
      </main>
    );
  }

  return (
    <main className="pdf-organizer__stage">
      {!lockedTitle && (
        <div className="pdf-organizer__page-toolbar">
          <span>
            {totalPages > 1 ? `Page ${displayPageNumber} of ${totalPages}` : `Page ${displayPageNumber}`}
          </span>
          {(onPreviousPage || onNextPage) && (
            <>
              <WarmTooltip content="Previous page" side="bottom" size="sm" radius={0} surfaceColor="#1b1c1b" inkColor="#ececed">
                <button
                  type="button"
                  onClick={onPreviousPage}
                  disabled={!canPreviousPage}
                  aria-label="Previous page"
                >
                  <ArrowLeft aria-hidden="true" />
                </button>
              </WarmTooltip>
              <WarmTooltip content="Next page" side="bottom" size="sm" radius={0} surfaceColor="#1b1c1b" inkColor="#ececed">
                <button
                  type="button"
                  onClick={onNextPage}
                  disabled={!canNextPage}
                  aria-label="Next page"
                >
                  <ArrowRight aria-hidden="true" />
                </button>
              </WarmTooltip>
            </>
          )}
          {extraToolbarActions && (
            <>
              <span className="pdf-organizer__separator" />
              {extraToolbarActions}
            </>
          )}
        </div>
      )}

      <div
        ref={stageRef}
        onMouseDown={handleViewportPanStart}
        className={`pdf-organizer__stage-scroll select-none ${
          isPanning ? 'cursor-grabbing' : lockedTitle ? '' : 'cursor-grab'
        }`}
      >
        {lockedTitle ? (
          <div className="pdf-locked-preview" role="status">
            <LockIcon aria-hidden="true" />
            <strong>{lockedTitle}</strong>
            <p>{lockedDescription || 'Enter the document password to unlock this PDF.'}</p>
          </div>
        ) : (
          <div
            className="pdf-organizer__preview"
            style={{
              width: `${zoom * 0.85}%`,
              maxWidth: `${zoom * 0.56}rem`,
              transform: panOffset.x !== 0 || panOffset.y !== 0 ? `translate3d(${panOffset.x}px, ${panOffset.y}px, 0)` : undefined,
            }}
          >
            <span
              className={canvasReady || thumbnailUrl ? 'pdf-organizer__preview-paper' : undefined}
              style={{
                transform: !canvasReady && rotation ? `rotate(${rotation}deg)` : undefined,
              }}
            >
              <canvas
                ref={canvasRef}
                role={canvasReady ? 'img' : undefined}
                aria-label={canvasReady ? `Page ${displayPageNumber}` : undefined}
                aria-hidden={canvasReady ? undefined : true}
                className={canvasReady ? 'w-full h-auto block pointer-events-none' : 'hidden'}
              />
              {!canvasReady && thumbnailUrl && (
                <img src={thumbnailUrl} alt={`Page ${displayPageNumber}`} draggable={false} />
              )}
              {!canvasReady && !thumbnailUrl && (
                <>
                  <FileText aria-hidden="true" />
                  Rendering page {displayPageNumber}…
                </>
              )}
              {(canvasReady || thumbnailUrl) && overlays}
            </span>
          </div>
        )}
      </div>

      {!lockedTitle && (
        <div className="workspace-floating-zoom">
          <WorkspaceZoomControls
            value={zoom}
            onChange={onZoomChange}
            onReset={resetPan}
            min={minZoom}
            max={maxZoom}
            step={zoomStep}
          />
        </div>
      )}
    </main>
  );
};
