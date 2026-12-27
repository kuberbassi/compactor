import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { TextContent } from 'pdfjs-dist/types/src/display/api';
import type { PageViewport } from 'pdfjs-dist/types/src/display/page_viewport';
import { nextPreviewZoom } from '../../../utils/markdownPreviewZoom';
import { SelectablePdfTextLayer } from './SelectablePdfTextLayer';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

function PdfPage({ pdf, number, width, scrollRoot }: { pdf: PDFDocumentProxy; number: number; width: number; scrollRoot: HTMLDivElement | null }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(false);
  const [ratio, setRatio] = useState(1.414);
  const [renderWidth, setRenderWidth] = useState(width);
  const [textLayerData, setTextLayerData] = useState<{ textContent: TextContent; viewport: PageViewport } | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observer = new IntersectionObserver(
      entries => setVisible(entries.some(entry => entry.isIntersecting)),
      { root: scrollRoot, rootMargin: '800px' },
    );
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [scrollRoot]);

  // Debounce expensive PDF.js rasterization on rapid wheel zoom so CSS scales smoothly at 60fps
  useEffect(() => {
    if (!visible) return;
    const timer = window.setTimeout(() => setRenderWidth(width), 140);
    return () => window.clearTimeout(timer);
  }, [width, visible]);

  // Do not wipe canvas dimensions before visibility check; keep rendered bitmap buffered in offscreen pass
  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    let task: ReturnType<Awaited<ReturnType<PDFDocumentProxy['getPage']>>['render']> | undefined;
    const render = async () => {
      const page = await pdf.getPage(number);
      if (cancelled || !canvasRef.current) return;
      const base = page.getViewport({ scale: 1 });
      const nextRatio = base.height / base.width;
      setRatio(nextRatio);

      const displayScale = renderWidth / base.width;
      const textViewport = page.getViewport({ scale: displayScale });
      // High-DPI super-sampled render capped at 3.5x DPR (and 4096px max edge) for print-sharp local text
      const dpr = Math.min(Math.max(window.devicePixelRatio || 1.5, 2) * 1.4, 3.5);
      const maxEdgeScale = 4096 / Math.max(base.width, base.height);
      const safeRenderScale = Math.min(displayScale * dpr, maxEdgeScale);
      const viewport = page.getViewport({ scale: safeRenderScale });

      const offscreen = document.createElement('canvas');
      offscreen.width = Math.max(1, Math.ceil(viewport.width));
      offscreen.height = Math.max(1, Math.ceil(viewport.height));
      task = page.render({ canvas: offscreen, viewport });
      const [textContent] = await Promise.all([
        page.getTextContent({ includeMarkedContent: true }).catch(() => ({ items: [], styles: {}, lang: null })),
        task.promise,
      ]);
      if (!cancelled && canvasRef.current) {
        const target = canvasRef.current;
        if (target.width !== offscreen.width || target.height !== offscreen.height) {
          target.width = offscreen.width;
          target.height = offscreen.height;
        }
        const ctx = target.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, target.width, target.height);
          ctx.drawImage(offscreen, 0, 0);
        }
        offscreen.width = 0;
        offscreen.height = 0;
        setTextLayerData({ textContent, viewport: textViewport });
        setError('');
      } else {
        offscreen.width = 0;
        offscreen.height = 0;
      }
    };
    void render().catch(error => { if (!cancelled) setError(error instanceof Error ? error.message : 'Could not render page'); });
    return () => { cancelled = true; task?.cancel(); };
  }, [pdf, number, renderWidth, visible]);

  const height = Math.round(width * ratio);
  const layerScale = renderWidth > 0 ? width / renderWidth : 1;
  return (
    <figure className={`markdown-pdf-page ${error ? 'has-error' : ''}`} style={{ width, height, position: 'relative', overflow: 'hidden' }}>
      <canvas ref={canvasRef} role="img" aria-label={`PDF page ${number}`} style={{ width, height, display: 'block' }} />
      {textLayerData && (
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: renderWidth,
            height: Math.round(renderWidth * ratio),
            transform: layerScale === 1 ? undefined : `scale(${layerScale})`,
            transformOrigin: 'top left',
          }}
        >
          <SelectablePdfTextLayer
            textContent={textLayerData.textContent}
            viewport={textLayerData.viewport}
            interactive={true}
            ariaLabel={`Selectable text for preview page ${number}`}
          />
        </div>
      )}
      <figcaption className={error ? '' : 'sr-only'}>{error || `Page ${number}`}</figcaption>
    </figure>
  );
}

export function MarkdownPdfPreview({ blob, zoom, onZoomChange, scrollProgress, onScrollProgress }: {
  blob: Blob;
  zoom: number;
  onZoomChange: (zoom: number) => void;
  scrollProgress?: number;
  onScrollProgress?: (progress: number) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const suppressScrollReportRef = useRef(false);
  const pendingZoomAnchorRef = useRef<{
    contentX: number;
    contentY: number;
    pointerX: number;
    pointerY: number;
    ratio: number;
  } | null>(null);
  const [scrollRoot, setScrollRoot] = useState<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(520);
  const [loaded, setLoaded] = useState<{
    blob: Blob;
    pdf: PDFDocumentProxy;
    loading: ReturnType<typeof pdfjs.getDocument>;
  } | null>(null);
  const activeLoadingRef = useRef<ReturnType<typeof pdfjs.getDocument> | null>(null);
  // Keep displaying the previous compiled document while the updated PDF loads to prevent canvas flash
  const pdf = loaded?.pdf ?? null;
  const [error, setError] = useState('');

  const setContainer = useCallback((node: HTMLDivElement | null) => {
    containerRef.current = node;
    setScrollRoot(node);
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let rafId = 0;
    const measure = (rawWidth: number) => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        setContainerWidth(Math.max(240, Math.round(rawWidth)));
      });
    };
    measure(container.clientWidth || 520);
    const observer = new ResizeObserver(entries => {
      if (entries[0]) measure(entries[0].contentRect.width);
    });
    observer.observe(container);
    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    let loading: ReturnType<typeof pdfjs.getDocument> | undefined;
    void blob.arrayBuffer().then(async data => {
      if (cancelled) return;
      loading = pdfjs.getDocument({ data: new Uint8Array(data), verbosity: 0 });
      const currentLoading = loading;
      const document = await loading.promise;
      if (!cancelled) {
        activeLoadingRef.current = currentLoading;
        setLoaded(prev => {
          if (prev && prev.loading !== currentLoading) {
            void prev.loading.destroy();
          }
          return { blob, pdf: document, loading: currentLoading };
        });
        setError('');
      } else {
        void currentLoading.destroy();
      }
    }).catch(error => { if (!cancelled) setError(error instanceof Error ? error.message : 'Could not open preview'); });
    return () => { cancelled = true; void loading?.destroy(); };
  }, [blob]);

  useEffect(() => {
    return () => {
      if (activeLoadingRef.current) {
        void activeLoadingRef.current.destroy();
        activeLoadingRef.current = null;
      }
    };
  }, []);

  // Natural centered A4 width (~740px max at 100%) scaled cleanly by zoom without right-edge overflow
  const baseWidth = Math.max(240, Math.min(containerWidth - 48, 740));
  const pageWidth = Math.round(baseWidth * (zoom / 100));

  useEffect(() => {
    const container = containerRef.current;
    if (!container || scrollProgress === undefined) return;
    const maxScroll = container.scrollHeight - container.clientHeight;
    if (maxScroll <= 0) return;
    const target = maxScroll * scrollProgress;
    if (Math.abs(container.scrollTop - target) <= 1) return;
    suppressScrollReportRef.current = true;
    container.scrollTop = target;
    requestAnimationFrame(() => { suppressScrollReportRef.current = false; });
  }, [pageWidth, pdf, scrollProgress]);

  useLayoutEffect(() => {
    const anchor = pendingZoomAnchorRef.current;
    const container = containerRef.current;
    if (!anchor || !container) return;
    pendingZoomAnchorRef.current = null;
    container.scrollLeft = anchor.contentX * anchor.ratio - anchor.pointerX;
    container.scrollTop = anchor.contentY * anchor.ratio - anchor.pointerY;
  }, [pageWidth]);

  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const handleWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      event.stopPropagation();
      const rect = container.getBoundingClientRect();
      const pointerX = event.clientX - rect.left;
      const pointerY = event.clientY - rect.top;
      const contentX = container.scrollLeft + pointerX;
      const contentY = container.scrollTop + pointerY;
      const currentScale = zoomRef.current / 100;
      const next = nextPreviewZoom(currentScale, event.deltaY);
      if (Math.abs(next - currentScale) < 0.001) return;
      pendingZoomAnchorRef.current = {
        contentX,
        contentY,
        pointerX,
        pointerY,
        ratio: next / currentScale,
      };
      onZoomChange(Math.round(next * 100));
    };
    container.addEventListener('wheel', handleWheel, { passive: false });
    return () => container.removeEventListener('wheel', handleWheel);
  }, [onZoomChange]);

  return (
    <div
      className="markdown-pdf-viewport workbench-scroll-region"
      ref={setContainer}
      tabIndex={0}
      aria-label={`Scrollable PDF page preview, ${zoom}% zoom. Hold Control or Command and scroll to zoom.`}
      onScroll={onScrollProgress ? event => {
        if (suppressScrollReportRef.current) return;
        const node = event.currentTarget;
        const maxScroll = node.scrollHeight - node.clientHeight;
        onScrollProgress(maxScroll > 0 ? node.scrollTop / maxScroll : 0);
      } : undefined}
    >
      <div className="markdown-pdf-pages">
        {error && <p role="alert">{error}</p>}
        {!pdf && !error && <p role="status">Opening PDF preview…</p>}
        {pdf && Array.from({ length: pdf.numPages }, (_, i) => (
          <PdfPage key={`${pdf.fingerprints[0]}-${i}`} pdf={pdf} number={i + 1} width={pageWidth} scrollRoot={scrollRoot} />
        ))}
      </div>
      <span className="sr-only" aria-live="polite">Preview zoom {zoom}%</span>
    </div>
  );
}
