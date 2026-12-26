import React, { useRef, useEffect } from 'react';
import { HALFTONE_CELL_SIZE, renderClassicHalftone, createTransformedImageCanvas } from '../../../utils/posterEngine';

interface PosterSourcePreviewProps {
  src: string;
  styleMode: 'color' | 'bw' | 'halftone';
  rotation?: number;
  flipH?: boolean;
  flipV?: boolean;
  dotSize?: number;
  invertHalftone?: boolean;
}

const PosterSourcePreview: React.FC<PosterSourcePreviewProps> = ({
  src,
  styleMode,
  rotation = 0,
  flipH = false,
  flipV = false,
  dotSize = HALFTONE_CELL_SIZE,
  invertHalftone = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cachedImgRef = useRef<HTMLImageElement | null>(null);
  const srcRef = useRef<string>('');
  const rafRef = useRef<number | null>(null);

  const renderPreview = () => {
    const canvas = canvasRef.current;
    const image = cachedImgRef.current;
    if (!canvas || !image) return;

    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
    }

    rafRef.current = requestAnimationFrame(() => {
      const transformed = createTransformedImageCanvas(image, rotation, flipH, flipV);
      const targetW = Math.min(1600, Math.max(600, transformed.width));
      const targetH = Math.max(1, Math.round((targetW * transformed.height) / transformed.width));
      
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) return;

      if (styleMode === 'halftone') {
        context.drawImage(transformed, 0, 0, targetW, targetH);
        const mappedCellSize = Math.max(4, Math.round((dotSize / 14) * (targetW / 80)));
        renderClassicHalftone(context, targetW, targetH, mappedCellSize, 0, 0, invertHalftone);
      } else {
        if (styleMode === 'bw') {
          context.filter = 'grayscale(100%)';
        } else {
          context.filter = 'none';
        }
        context.drawImage(transformed, 0, 0, targetW, targetH);
        context.filter = 'none';
      }
    });
  };

  // Load and cache decoded image
  useEffect(() => {
    if (srcRef.current === src && cachedImgRef.current) {
      renderPreview();
      return;
    }
    srcRef.current = src;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      cachedImgRef.current = img;
      renderPreview();
    };
    img.src = src;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  useEffect(() => {
    renderPreview();
    return () => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [styleMode, rotation, flipH, flipV, dotSize, invertHalftone]);

  return (
    <canvas
      ref={canvasRef}
      className="h-full w-full pointer-events-none select-none object-cover"
      aria-label="Poster source preview"
    />
  );
};

export interface PosterPreviewStageProps {
  cropRect: { x: number; y: number; width: number; height: number };
  onCropRectChange: (rect: { x: number; y: number; width: number; height: number }) => void;
  file: File;
  previewUrl: string;
  imageDims: { width: number; height: number } | null;
  columns: number;
  rows: number;
  pageSize: string;
  orientation: 'Portrait' | 'Landscape';
  pageMMW: number;
  pageMMH: number;
  posterMeterW: string;
  posterMeterH: string;
  posterInchW: string;
  posterInchH: string;
  styleMode: 'color' | 'bw' | 'halftone';
  posterZoom: number;
  showCropMarks?: boolean;
  showSheetNumbers?: boolean;
  rotation?: number;
  flipH?: boolean;
  flipV?: boolean;
  dotSize?: number;
  invertHalftone?: boolean;
  posterViewportRef: React.RefObject<HTMLDivElement | null>;
  panOffset?: { x: number; y: number };
  isPanning?: boolean;
  onPanStart?: (e: React.MouseEvent<HTMLElement>) => void;
  onPanReset?: () => void;
}

export const PosterPreviewStage: React.FC<PosterPreviewStageProps> = ({
  cropRect,
  onCropRectChange,
  file: _file,
  previewUrl,
  imageDims,
  columns,
  rows,
  pageSize: _pageSize,
  orientation: _orientation,
  pageMMW: _pageMMW,
  pageMMH: _pageMMH,
  posterMeterW: _posterMeterW,
  posterMeterH: _posterMeterH,
  posterInchW: _posterInchW,
  posterInchH: _posterInchH,
  styleMode,
  posterZoom,
  showCropMarks = true,
  showSheetNumbers = true,
  rotation = 0,
  flipH = false,
  flipV = false,
  dotSize = HALFTONE_CELL_SIZE,
  invertHalftone = false,
  posterViewportRef,
  panOffset = { x: 0, y: 0 },
  isPanning = false,
  onPanStart,
  onPanReset,
}) => {
  const isPerp = rotation === 90 || rotation === 270;
  const rawW = imageDims?.width || 1000;
  const rawH = imageDims?.height || 600;
  const imgW = isPerp ? rawH : rawW;
  const imgH = isPerp ? rawW : rawH;
  const imgAspect = imgW / imgH;

  const gridStyle: React.CSSProperties = {
    left: `${cropRect.x * 100}%`, top: `${cropRect.y * 100}%`,
    width: `${cropRect.width * 100}%`, height: `${cropRect.height * 100}%`,
  };
  const dragRef = useRef<{ x: number; y: number; rect: typeof cropRect } | null>(null);

  return (
    <div className="poster-preview-shell flex-1 min-h-0 flex flex-col bg-[var(--bg-color)]">
      <div
        ref={posterViewportRef}
        onMouseDown={onPanStart}
        onDoubleClick={onPanReset}
        className={`rasterbator-preview-viewport image-preview-viewport workbench-scroll-region flex-1 min-h-0 relative overflow-auto ${isPanning ? 'cursor-grabbing' : 'cursor-grab'}`}
      >
        <div className="image-preview-stage relative min-w-full min-h-full p-6 flex items-center justify-center">
          <div
            className="image-preview-pan-space"
            style={{
              transform: panOffset.x !== 0 || panOffset.y !== 0 ? `translate3d(${panOffset.x}px, ${panOffset.y}px, 0)` : undefined,
            }}
          >
            <div className="image-preview-zoom-layer" style={{ zoom: `${posterZoom}%` }}>
          <div
            className="relative rounded-lg overflow-hidden border border-zinc-800 shadow-2xl bg-zinc-950 select-none flex items-center justify-center"
            style={{
              aspectRatio: `${imgW} / ${imgH}`,
              maxHeight: 'calc(100cqh - 3rem)',
              maxWidth: 'calc(100cqw - 3rem)',
              width: `min(calc(100cqw - 3rem), calc((100cqh - 3rem) * ${imgAspect}))`,
            }}
          >
            <PosterSourcePreview
              src={previewUrl}
              styleMode={styleMode}
              rotation={rotation}
              flipH={flipH}
              flipV={flipV}
              dotSize={dotSize}
              invertHalftone={invertHalftone}
            />

              {/* Active printable region & tiled grid overlay */}
              <div
                className="absolute border-2 border-white rounded-sm z-10 cursor-move touch-none"
                onPointerDown={event => {
                  event.stopPropagation();
                  event.currentTarget.setPointerCapture(event.pointerId);
                  dragRef.current = { x: event.clientX, y: event.clientY, rect: cropRect };
                }}
                onPointerMove={event => {
                  if (!dragRef.current) return;
                  const bounds = event.currentTarget.parentElement?.getBoundingClientRect();
                  if (!bounds) return;
                  const dx = (event.clientX - dragRef.current.x) / bounds.width;
                  const dy = (event.clientY - dragRef.current.y) / bounds.height;
                  const start = dragRef.current.rect;
                  onCropRectChange({ ...start, x: Math.max(0, Math.min(1 - start.width, start.x + dx)), y: Math.max(0, Math.min(1 - start.height, start.y + dy)) });
                }}
                onPointerUp={() => { dragRef.current = null; }}
                style={{
                  ...gridStyle,
                  boxShadow: '0 0 0 9999px rgba(4, 6, 10, 0.70)',
                }}
              >
                <div
                  className="absolute inset-0 grid pointer-events-none z-20"
                  style={{
                    gridTemplateColumns: `repeat(${columns}, 1fr)`,
                    gridTemplateRows: `repeat(${rows}, 1fr)`,
                  }}
                >
                  {Array.from({ length: columns * rows }).map((_, i) => (
                    <div
                      key={i}
                      className="border border-white/60 flex items-center justify-center relative bg-white/[0.02]"
                    >
                      {showCropMarks && (
                        <>
                          <span className="absolute top-0.5 left-0.5 w-1.5 h-1.5 border-t border-l border-[#2ce583]/90" aria-hidden="true" />
                          <span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 border-t border-r border-[#2ce583]/90" aria-hidden="true" />
                          <span className="absolute bottom-0.5 left-0.5 w-1.5 h-1.5 border-b border-l border-[#2ce583]/90" aria-hidden="true" />
                          <span className="absolute bottom-0.5 right-0.5 w-1.5 h-1.5 border-b border-r border-[#2ce583]/90" aria-hidden="true" />
                        </>
                      )}
                      {showSheetNumbers && (
                        <span className="text-[11px] font-mono font-black text-white/70 select-none drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">
                          {i + 1}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
                <button type="button" aria-label="Resize printable selection" title="Drag to resize selection" className="absolute -bottom-2 -right-2 z-30 h-4 w-4 border border-black bg-white cursor-nwse-resize touch-none" onPointerDown={event => { event.stopPropagation(); event.currentTarget.setPointerCapture(event.pointerId); dragRef.current = { x: event.clientX, y: event.clientY, rect: cropRect }; }} onPointerMove={event => { if (!dragRef.current) return; event.stopPropagation(); const bounds = event.currentTarget.parentElement?.parentElement?.getBoundingClientRect(); if (!bounds) return; const start = dragRef.current.rect; onCropRectChange({ ...start, width: Math.max(.05, Math.min(1 - start.x, start.width + (event.clientX - dragRef.current.x) / bounds.width)), height: Math.max(.05, Math.min(1 - start.y, start.height + (event.clientY - dragRef.current.y) / bounds.height)) }); }} onPointerUp={event => { event.stopPropagation(); dragRef.current = null; }} />
              </div>
            </div>
          </div>
          </div>
        </div>
      </div>
    </div>
  );
};
