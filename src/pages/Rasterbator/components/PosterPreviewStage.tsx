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
  file: _file,
  previewUrl,
  imageDims,
  columns,
  rows,
  pageSize: _pageSize,
  orientation: _orientation,
  pageMMW,
  pageMMH,
  posterMeterW: _posterMeterW,
  posterMeterH: _posterMeterH,
  posterInchW: _posterInchW,
  posterInchH: _posterInchH,
  styleMode,
  posterZoom,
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
  const gridAspect = (columns * pageMMW) / (rows * pageMMH);

  let gridStyle: React.CSSProperties = {};

  if (gridAspect > imgAspect) {
    const hPct = (imgAspect / gridAspect) * 100;
    const topPct = (100 - hPct) / 2;
    gridStyle = {
      left: '0%',
      top: `${topPct}%`,
      width: '100%',
      height: `${hPct}%`,
    };
  } else {
    const wPct = (gridAspect / imgAspect) * 100;
    const leftPct = (100 - wPct) / 2;
    gridStyle = {
      left: `${leftPct}%`,
      top: '0%',
      width: `${wPct}%`,
      height: '100%',
    };
  }

  return (
    <div className="poster-preview-shell flex-1 min-h-0 flex flex-col bg-[var(--bg-color)]">
      <div
        ref={posterViewportRef}
        onMouseDown={onPanStart}
        onDoubleClick={onPanReset}
        className={`rasterbator-preview-viewport image-preview-viewport workbench-scroll-region flex-1 min-h-0 relative ${isPanning ? 'cursor-grabbing' : 'cursor-grab'}`}
      >
        <div className="image-preview-stage relative min-w-full min-h-full p-6 flex items-center justify-center overflow-hidden">
          <div
            className="image-preview-pan-space"
            style={{
              transform: panOffset.x !== 0 || panOffset.y !== 0 ? `translate3d(${panOffset.x}px, ${panOffset.y}px, 0)` : undefined,
            }}
          >
            <div className="image-preview-zoom-layer" style={{ zoom: `${posterZoom}%` }}>
          <div
            className="relative rounded-lg overflow-hidden border border-zinc-800 shadow-2xl bg-zinc-950 select-none flex items-center justify-center transition-all duration-300"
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
                className="absolute border-2 border-white rounded-sm pointer-events-none transition-all duration-300 z-10"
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
                      <span className="text-[11px] font-mono font-black text-white/70 select-none drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">
                        {i + 1}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
          </div>
        </div>
      </div>
    </div>
  );
};
