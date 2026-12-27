import React, { useEffect, useRef, useState } from 'react';
import { FileUploader } from '../../components/Common/FileUploader';
import { ToolHeader } from '../../components/Common/ToolHeader';
import { ToolModeSwitcher } from '../../components/Common/ToolModeSwitcher';
import { WorkspaceZoomControls } from '../../components/Workspace/WorkspaceControls';
import type { WorkspaceToolItem } from '../../components/Workspace/WorkspaceControls';
import {
  Printer as PrinterIcon,
  LayoutGrid,
  Palette,
  Ruler as RulerIcon,
} from 'lucide-react';
import { PAGE_SIZES, HALFTONE_CELL_SIZE, generatePosterPdfBlob } from '../../utils/posterEngine';
import { PosterSettingsPanel, type PosterTabId } from './components/PosterSettingsPanel';
import { PosterPreviewStage } from './components/PosterPreviewStage';
import { PosterResultCard } from './components/PosterResultCard';
import SlideCommit from '../../components/SlideCommit';
import AnimatedContent from '../../components/AnimatedContent';
import { RibbonTabs } from '../../components/toolbar';
import { useViewportPan } from '../../hooks/useViewportPan';
import { useActionHistory } from '../../hooks/useActionHistory';

interface RasterbatorProps {
  onGoHome: () => void;
  onSelectTool: (toolId: string) => void;
  onUploadSuccess: () => void;
}

const POSTER_TABS: WorkspaceToolItem<PosterTabId>[] = [
  { id: 'grid', label: 'Page Setup', Icon: LayoutGrid },
  { id: 'style', label: 'Style & Rotate', Icon: Palette },
];

export const Rasterbator: React.FC<RasterbatorProps> = ({ onGoHome, onSelectTool, onUploadSuccess }) => {
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [imageDims, setImageDims] = useState<{ width: number; height: number } | null>(null);

  // Workbench layout states
  const [activeTab, setActiveTab] = useState<PosterTabId>('grid');

  // Page & Print settings
  const [pageSize, setPageSize] = useState<keyof typeof PAGE_SIZES>('A4');
  const [orientation, setOrientation] = useState<'Portrait' | 'Landscape'>('Portrait');
  const [columns, setColumns] = useState<number>(5);
  const [rows, setRows] = useState<number>(3);
  const [cropRect, setCropRect] = useState({ x: 0, y: 0, width: 1, height: 1 });
  const [styleMode, setStyleMode] = useState<'color' | 'bw' | 'halftone'>('color');
  const [lockAspect, setLockAspect] = useState<boolean>(true);
  const [showCropMarks, setShowCropMarks] = useState<boolean>(true);
  const [showSheetNumbers, setShowSheetNumbers] = useState<boolean>(true);

  // Transforms & Halftone settings
  const [rotation, setRotation] = useState<number>(0);
  const [flipH, setFlipH] = useState<boolean>(false);
  const [flipV, setFlipV] = useState<boolean>(false);
  const [dotSize, setDotSize] = useState<number>(HALFTONE_CELL_SIZE);
  const [invertHalftone, setInvertHalftone] = useState<boolean>(false);

  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusText, setStatusText] = useState('');

  const [resultUrl, setResultUrl] = useState<string | null>(null);
  const [resultName, setResultName] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [posterZoom, setPosterZoom] = useState(100);
  const posterViewportRef = useRef<HTMLDivElement>(null);
  const isRestoringHistoryRef = useRef(false);
  const skipNextHistoryRecordRef = useRef(false);
  const { panOffset, isPanning, handleViewportPanStart, resetPan } = useViewportPan({
    viewportRef: posterViewportRef,
  });

  const posterHistorySnap = {
    pageSize,
    orientation,
    columns,
    rows,
    cropRect,
    styleMode,
    lockAspect,
    showCropMarks,
    showSheetNumbers,
    rotation,
    flipH,
    flipV,
    dotSize,
    invertHalftone,
  };

  const posterHistory = useActionHistory<typeof posterHistorySnap>(posterHistorySnap, {
    maxEntries: 50,
    enableShortcuts: Boolean(file && !resultUrl && !processing),
    onRestore: (snap) => {
      isRestoringHistoryRef.current = true;
      setPageSize(snap.pageSize);
      setOrientation(snap.orientation);
      setColumns(snap.columns);
      setRows(snap.rows);
      setCropRect(snap.cropRect);
      setStyleMode(snap.styleMode);
      setLockAspect(snap.lockAspect);
      setShowCropMarks(snap.showCropMarks);
      setShowSheetNumbers(snap.showSheetNumbers);
      setRotation(snap.rotation);
      setFlipH(snap.flipH);
      setFlipV(snap.flipV);
      setDotSize(snap.dotSize);
      setInvertHalftone(snap.invertHalftone);
      queueMicrotask(() => {
        isRestoringHistoryRef.current = false;
      });
    },
  });

  useEffect(() => {
    if (!file || resultUrl || processing || isRestoringHistoryRef.current) return;
    if (skipNextHistoryRecordRef.current) {
      skipNextHistoryRecordRef.current = false;
      posterHistory.reset(posterHistorySnap);
      return;
    }
    posterHistory.record(posterHistorySnap);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    file,
    resultUrl,
    processing,
    pageSize,
    orientation,
    columns,
    rows,
    cropRect,
    styleMode,
    lockAspect,
    showCropMarks,
    showSheetNumbers,
    rotation,
    flipH,
    flipV,
    dotSize,
    invertHalftone,
  ]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      if (resultUrl) URL.revokeObjectURL(resultUrl);
    };
  }, [previewUrl, resultUrl]);

  useEffect(() => {
    const viewport = posterViewportRef.current;
    if (!viewport) return;
    const handleWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const factor = event.deltaY < 0 ? 1.12 : 1 / 1.12;
      setPosterZoom(value => Math.max(10, Math.min(4800, Math.round(value * factor))));
    };
    viewport.addEventListener('wheel', handleWheel, { passive: false });
    return () => viewport.removeEventListener('wheel', handleWheel);
  }, [file]);

  const getEffectiveImageDims = () => {
    if (!imageDims) return null;
    const isPerp = rotation === 90 || rotation === 270;
    return {
      width: isPerp ? imageDims.height : imageDims.width,
      height: isPerp ? imageDims.width : imageDims.height,
    };
  };

  const handleFileSelected = (selectedFiles: File[]) => {
    if (selectedFiles.length === 0) return;
    const f = selectedFiles[0];
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    if (resultUrl) URL.revokeObjectURL(resultUrl);
    setFile(f);
    setResultUrl(null);
    setErrorMessage(null);
    resetPan();
    const url = URL.createObjectURL(f);
    setPreviewUrl(url);

    const img = new Image();
    img.onload = () => {
      setImageDims({ width: img.naturalWidth, height: img.naturalHeight });
      if (lockAspect) {
        skipNextHistoryRecordRef.current = true;
        recalcRows(columns, img.naturalWidth, img.naturalHeight, pageSize, orientation);
      }
    };
    img.src = url;
    posterHistory.reset(posterHistorySnap);
  };

  const recalcRows = (cols: number, imgW: number, imgH: number, sizeKey: keyof typeof PAGE_SIZES, orient: 'Portrait' | 'Landscape') => {
    const p = PAGE_SIZES[sizeKey];
    const pW = orient === 'Portrait' ? p.mmW : p.mmH;
    const pH = orient === 'Portrait' ? p.mmH : p.mmW;
    const imgAspect = imgW / imgH;
    const calculated = Math.max(1, Math.min(20, Math.round((cols * pW) / (imgAspect * pH))));
    setRows(calculated);
  };

  const handleColumnsChange = (newCols: number) => {
    const cols = Math.max(1, Math.min(20, newCols));
    setColumns(cols);
    const eff = getEffectiveImageDims();
    if (lockAspect && eff) {
      recalcRows(cols, eff.width, eff.height, pageSize, orientation);
    }
  };

  const handlePageSizeChange = (newSize: keyof typeof PAGE_SIZES) => {
    setPageSize(newSize);
    const eff = getEffectiveImageDims();
    if (lockAspect && eff) {
      recalcRows(columns, eff.width, eff.height, newSize, orientation);
    }
  };

  const handleOrientationChange = (newOrient: 'Portrait' | 'Landscape') => {
    setOrientation(newOrient);
    const eff = getEffectiveImageDims();
    if (lockAspect && eff) {
      recalcRows(columns, eff.width, eff.height, pageSize, newOrient);
    }
  };

  const handleSwapGrid = () => {
    const nextCols = rows;
    const nextRows = columns;
    setColumns(nextCols);
    setRows(nextRows);
  };

  const handleApplyPhysicalWidthPreset = (targetWidthM: number) => {
    const p = PAGE_SIZES[pageSize];
    const pageW = orientation === 'Portrait' ? p.mmW : p.mmH;
    const targetCols = Math.max(1, Math.min(20, Math.round((targetWidthM * 1000) / pageW)));
    setColumns(targetCols);
    const eff = getEffectiveImageDims();
    if (lockAspect && eff) {
      recalcRows(targetCols, eff.width, eff.height, pageSize, orientation);
    }
  };

  const handleRotateCW = () => {
    const nextRot = (rotation + 90) % 360;
    setRotation(nextRot);
    if (lockAspect && imageDims) {
      const isPerp = nextRot === 90 || nextRot === 270;
      const w = isPerp ? imageDims.height : imageDims.width;
      const h = isPerp ? imageDims.width : imageDims.height;
      recalcRows(columns, w, h, pageSize, orientation);
    }
  };

  const handleRotateCCW = () => {
    const nextRot = (rotation + 270) % 360;
    setRotation(nextRot);
    if (lockAspect && imageDims) {
      const isPerp = nextRot === 90 || nextRot === 270;
      const w = isPerp ? imageDims.height : imageDims.width;
      const h = isPerp ? imageDims.width : imageDims.height;
      recalcRows(columns, w, h, pageSize, orientation);
    }
  };

  const handleRotate180 = () => {
    setRotation(r => (r + 180) % 360);
  };

  const handleToggleFlipH = () => setFlipH(f => !f);
  const handleToggleFlipV = () => setFlipV(f => !f);

  const handleResetTransforms = () => {
    setRotation(0);
    setFlipH(false);
    setFlipV(false);
    if (lockAspect && imageDims) {
      recalcRows(columns, imageDims.width, imageDims.height, pageSize, orientation);
    }
  };

  const reset = () => {
    setFile(null);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    if (resultUrl) URL.revokeObjectURL(resultUrl);
    setPreviewUrl(null);
    setImageDims(null);
    setResultUrl(null);
    setResultName('');
    setErrorMessage(null);
    setProgress(0);
    setProcessing(false);
    setPageSize('A4');
    setOrientation('Portrait');
    setColumns(5);
    setRows(3);
    setCropRect({ x: 0, y: 0, width: 1, height: 1 });
    setStyleMode('color');
    setLockAspect(true);
    setShowCropMarks(true);
    setShowSheetNumbers(true);
    setRotation(0);
    setFlipH(false);
    setFlipV(false);
    setDotSize(HALFTONE_CELL_SIZE);
    setInvertHalftone(false);
    setPosterZoom(100);
    resetPan();
    setActiveTab('grid');
    posterHistory.reset({
      pageSize: 'A4',
      orientation: 'Portrait',
      columns: 5,
      rows: 3,
      cropRect: { x: 0, y: 0, width: 1, height: 1 },
      styleMode: 'color',
      lockAspect: true,
      showCropMarks: true,
      showSheetNumbers: true,
      rotation: 0,
      flipH: false,
      flipV: false,
      dotSize: HALFTONE_CELL_SIZE,
      invertHalftone: false,
    });
  };

  // Physical Poster Total Dimensions
  const p = PAGE_SIZES[pageSize];
  const pageMMW = orientation === 'Portrait' ? p.mmW : p.mmH;
  const pageMMH = orientation === 'Portrait' ? p.mmH : p.mmW;
  const totalMMW = columns * pageMMW;
  const totalMMH = rows * pageMMH;
  const posterMeterW = (totalMMW / 1000).toFixed(2);
  const posterMeterH = (totalMMH / 1000).toFixed(2);
  const posterInchW = (totalMMW / 25.4).toFixed(1);
  const posterInchH = (totalMMH / 25.4).toFixed(1);

  const generatePoster = async () => {
    if (!file || !previewUrl) return;
    const totalPages = columns * rows;
    if (totalPages > 100) {
      setErrorMessage('Total poster sheets exceed the safety limit of 100 pages. Please reduce the number of columns or rows.');
      return;
    }

    setErrorMessage(null);
    setProcessing(true);
    setProgress(5);
    setStatusText('Initializing high-precision poster engine...');

    try {
      const img = new Image();
      img.src = previewUrl;
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = reject;
      });

      const pdfBlob = await generatePosterPdfBlob(
        img,
        {
          imageWidth: img.naturalWidth,
          imageHeight: img.naturalHeight,
          pageSize,
          orientation,
          columns,
          rows,
          cropRect,
          styleMode,
          showCropMarks,
          showSheetNumbers,
          rotation,
          flipH,
          flipV,
          dotSize,
          invertHalftone,
          maxSheetsCap: 100,
        },
        (prog, status) => {
          setProgress(prog);
          setStatusText(status);
        }
      );

      if (resultUrl) URL.revokeObjectURL(resultUrl);
      setResultUrl(URL.createObjectURL(pdfBlob));
      setResultName(`${file.name.replace(/\.[^/.]+$/, '')}_tiled_poster_${columns}x${rows}_${pageSize}.pdf`);
      onUploadSuccess();
    } catch (e: any) {
      console.error(e);
      setErrorMessage(e.message || 'Tiled poster printing failed.');
    } finally {
      setProgress(100);
      setProcessing(false);
    }
  };

  const effDims = getEffectiveImageDims();

  return (
    <div className={`tool-layout rasterbator-tool-layout ${file || resultUrl || processing ? 'has-active-session' : 'is-empty-session'}`}>
      <ToolHeader
        title="Poster Printer"
        description="Turn any image into a multi-page printable wall poster with precision cut guides."
        icon={PrinterIcon}
        fileName={file?.name}
        fileMeta={file ? `${effDims ? `${effDims.width} × ${effDims.height}px` : 'Loading image'} · ${columns * rows} sheets` : undefined}
        onUndo={file && !resultUrl && !processing ? () => posterHistory.undo() : undefined}
        onRedo={file && !resultUrl && !processing ? () => posterHistory.redo() : undefined}
        canUndo={Boolean(file && !resultUrl && !processing && posterHistory.canUndo)}
        canRedo={Boolean(file && !resultUrl && !processing && posterHistory.canRedo)}
        onGoHome={() => {
          if (file || resultUrl || processing) {
            reset();
          } else {
            onGoHome();
          }
        }}
        actions={!resultUrl && !processing ? (
          <ToolModeSwitcher
            label="Image tools"
            activeId="rasterbator"
            options={[
              { id: 'image-optimizer', label: 'Edit' },
              { id: 'rasterbator', label: 'Poster' },
            ]}
            onSelect={onSelectTool}
          />
        ) : undefined}
      />

      {errorMessage && (
        <div className="max-w-2xl mx-auto my-4 p-4 border border-rose-500/30 bg-rose-500/10 text-rose-300 rounded-xl text-xs flex items-center justify-between">
          <span>{errorMessage}</span>
          <button onClick={() => setErrorMessage(null)} className="text-rose-400 hover:text-rose-200 font-bold ml-3 cursor-pointer">✕</button>
        </div>
      )}

      {!file && !processing && !resultUrl && (
        <div className="tool-upload-frame max-w-2xl mx-auto py-10">
          <FileUploader
            accept="image/jpeg,image/png,image/webp,image/gif"
            label="Select your image for poster printing"
            subLabel="Drag & drop high-resolution JPEG, PNG, WebP, or GIF artwork"
            watermarkLabel="POSTER"
            modeSwitcher={
              <ToolModeSwitcher
                label="Image tools"
                activeId="rasterbator"
                options={[
                  { id: 'image-optimizer', label: 'Edit' },
                  { id: 'rasterbator', label: 'Poster' },
                ]}
                onSelect={onSelectTool}
              />
            }
            toolTitle="Poster Rasterizer"
            toolDescription="Split artwork across multi-page PDF print tiles with configurable dot halftone grids and paper margins."
            toolEngine="Poster Tile Engine"
            onFilesSelected={handleFileSelected}
            maxSizeMB={500}
          />
        </div>
      )}

      {/* Active Workspace State */}
      {file && !resultUrl && (
        <div className="flex flex-col flex-1 min-h-0 h-full overflow-hidden">
          <RibbonTabs
            ariaLabel="Poster ribbon tabs"
            activeId={activeTab}
            onChange={id => setActiveTab(id as PosterTabId)}
            tabs={POSTER_TABS.map(tab => ({ id: tab.id, label: tab.label }))}
          />

          {/* MS Word Style Horizontal Ribbon Toolbar Shelf */}
          <div className="workspace-shell__ribbon-shelf" role="toolbar" aria-label="Poster ribbon controls">
            <AnimatedContent key={activeTab} distance={8} direction="horizontal" duration={0.18} ease="power2.out" trigger="mount" animateOpacity>
              <PosterSettingsPanel
                activeTab={activeTab}
                pageSize={pageSize}
                orientation={orientation}
                columns={columns}
                rows={rows}
                styleMode={styleMode}
                lockAspect={lockAspect}
                showCropMarks={showCropMarks}
                showSheetNumbers={showSheetNumbers}
                rotation={rotation}
                flipH={flipH}
                flipV={flipV}
                dotSize={dotSize}
                invertHalftone={invertHalftone}
                onPageSizeChange={handlePageSizeChange}
                onOrientationChange={handleOrientationChange}
                onColumnsChange={handleColumnsChange}
                onRowsChange={(r) => setRows(Math.max(1, Math.min(20, Math.round(r))))}
                onSwapGrid={handleSwapGrid}
                onApplyPhysicalWidthPreset={handleApplyPhysicalWidthPreset}
                setStyleMode={setStyleMode}
                setLockAspect={(val) => {
                  setLockAspect(val);
                  const eff = getEffectiveImageDims();
                  if (val && eff) recalcRows(columns, eff.width, eff.height, pageSize, orientation);
                }}
                setShowCropMarks={setShowCropMarks}
                setShowSheetNumbers={setShowSheetNumbers}
                onRotateCW={handleRotateCW}
                onRotateCCW={handleRotateCCW}
                onRotate180={handleRotate180}
                onToggleFlipH={handleToggleFlipH}
                onToggleFlipV={handleToggleFlipV}
                onResetTransforms={handleResetTransforms}
                setDotSize={setDotSize}
                setInvertHalftone={setInvertHalftone}
              />
            </AnimatedContent>
          </div>

          <div className="image-workbench image-workbench--ribbon flex-1 flex flex-col h-full overflow-hidden">
            {/* ═══ FULL-WIDTH MAIN PREVIEW STAGE ═════════════════════════════════ */}
            <div className="image-workbench__main relative flex-1 flex flex-col min-h-0">
              <PosterPreviewStage
                cropRect={cropRect}
                onCropRectChange={setCropRect}
                file={file}
                previewUrl={previewUrl!}
                imageDims={imageDims}
                columns={columns}
                rows={rows}
                pageSize={pageSize}
                orientation={orientation}
                pageMMW={pageMMW}
                pageMMH={pageMMH}
                posterMeterW={posterMeterW}
                posterMeterH={posterMeterH}
                posterInchW={posterInchW}
                posterInchH={posterInchH}
                styleMode={styleMode}
                posterZoom={posterZoom}
                showCropMarks={showCropMarks}
                showSheetNumbers={showSheetNumbers}
                rotation={rotation}
                flipH={flipH}
                flipV={flipV}
                dotSize={dotSize}
                invertHalftone={invertHalftone}
                posterViewportRef={posterViewportRef}
                panOffset={panOffset}
                isPanning={isPanning}
                onPanStart={handleViewportPanStart}
                onPanReset={resetPan}
              />

              {/* Floating Zoom Capsule at Bottom-Right of Canvas */}
              <div className="workspace-floating-zoom">
                <WorkspaceZoomControls
                  value={posterZoom}
                  onChange={setPosterZoom}
                  onReset={resetPan}
                  min={10}
                  max={4800}
                  onFitWidth={() => {
                    resetPan();
                    setPosterZoom(100);
                  }}
                  onFitScreen={() => {
                    const vp = posterViewportRef.current;
                    const eff = getEffectiveImageDims();
                    if (!vp || !eff) return;
                    resetPan();
                    const imgAspect = eff.width / Math.max(1, eff.height);
                    const baseW = imgAspect < 0.25 ? Math.min(vp.clientWidth - 48, 420) : Math.min(vp.clientWidth - 48, (vp.clientHeight - 48) * imgAspect);
                    const baseH = baseW / Math.max(0.01, imgAspect);
                    const scale = Math.min((vp.clientWidth - 48) / Math.max(1, baseW), (vp.clientHeight - 48) / Math.max(1, baseH));
                    setPosterZoom(Math.max(10, Math.min(4800, Math.round(scale * 100))));
                  }}
                />
              </div>
            </div>

            {/* Bottom Strip with Physical Dimensions & Extreme-Right SlideCommit Export */}
            <footer className="workspace-bottom-strip">
              <div className="workspace-bottom-strip__queue">
                <div className="flex items-center gap-3 text-xs text-zinc-300 select-none font-mono">
                  <RulerIcon className="w-3.5 h-3.5 text-zinc-400" />
                  <span className="text-zinc-400">TOTAL POSTER:</span>
                  <strong className="text-white font-bold">{posterMeterW}m × {posterMeterH}m</strong>
                  <span className="text-zinc-500">({posterInchW}″ × {posterInchH}″)</span>
                  <span className="text-zinc-600">·</span>
                  <span className="text-zinc-300 font-semibold">{columns * rows} {pageSize} Sheets</span>
                </div>
              </div>

              <div className="workspace-bottom-strip__actions">
                <SlideCommit
                  label={processing ? 'Generating Poster…' : `Generate (${columns * rows} Pages)`}
                  doneLabel="Poster Compiled"
                  processing={processing}
                  processingProgress={progress}
                  processingLabel="poster"
                  processingDetail={statusText || 'Tiling poster sheets...'}
                  onConfirm={() => {
                    if (!processing) {
                      generatePoster();
                    }
                  }}
                  disabled={processing}
                  trackColor="#141514"
                  handleColor="#ececed"
                  successColor="#2ce583"
                  width={236}
                  height={36}
                  radius={0}
                  className="font-mono text-xs shrink-0"
                />
              </div>
            </footer>
          </div>
        </div>
      )}

      {/* Results State */}
      {resultUrl && !processing && (
        <div className="pdf-export-result-wrap">
          <PosterResultCard
            resultUrl={resultUrl}
            resultName={resultName}
            columns={columns}
            rows={rows}
            pageSize={pageSize}
            posterMeterW={posterMeterW}
            posterMeterH={posterMeterH}
            onReset={reset}
          />
        </div>
      )}
    </div>
  );
};
