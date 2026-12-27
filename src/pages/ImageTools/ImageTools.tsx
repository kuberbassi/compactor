import { useState, useEffect, useLayoutEffect, useRef } from 'react';
import ReactCrop, { type PercentCrop } from 'react-image-crop';
import 'react-image-crop/dist/ReactCrop.css';
import { FileUploader } from '../../components/Common/FileUploader';
import { ToolHeader } from '../../components/Common/ToolHeader';
import { ToolModeSwitcher } from '../../components/Common/ToolModeSwitcher';
import { WorkspaceShell } from '../../components/Workspace/WorkspaceShell';
import { WorkspaceZoomControls } from '../../components/Workspace/WorkspaceControls';
import HoldButton from '../../components/HoldButton';
import { processImage, formatBytes, loadImage, watermarkImage } from '../../utils/image';
import type { ImageProcessResult } from '../../utils/image';
import { appendUniqueFiles, downloadAll, downloadResult, isEditableShortcutTarget, loadSetting, saveSetting } from '../../utils/batch';
import type { CompressionPreset } from '../../utils/batch';
import { 
  Image as ImageIcon,
  Plus,
  X,
  Download,
  FileCheck2,
} from 'lucide-react';

import { renderClassicHalftone } from '../../utils/posterEngine';
import { ImageSidebarControls } from './components/ImageSidebarControls';
import { ImageBatchResults } from './components/ImageBatchResults';
import {
  FabricPdfLayer,
  type FabricPdfLayerHandle,
  type PdfCanvasObjectSummary,
  type PdfCanvasTool,
  type PdfStyleDefaults,
} from '../PdfTools/components/FabricPdfLayer';
import { renderFabricStateToCanvas, type FabricSerializedState } from '../../utils/fabricRender';
import { createObjectUrlOwner } from '../../utils/objectUrl';
import { IMAGE_TABS as TABS, normalizeImageTab } from './imageToolsConfig';
import type { FileSettings, ImageTabId as TabId, LegacyImageTabId } from './imageToolsConfig';
import { useActionHistory } from '../../hooks/useActionHistory';
import { moveQueueItem, remapActiveQueueIndex } from './imagePdfQueue';
import SlideCommit from '../../components/SlideCommit';
import SquishSwitch from '../../components/SquishSwitch';
import AnimatedContent from '../../components/AnimatedContent';
import { isTauriDesktop } from '../../utils/desktopBridge';
import { getOptimalConcurrency, runParallelPool } from '../../utils/parallelPool';
import { useViewportPan } from '../../hooks/useViewportPan';

const HalftoneImagePreview: React.FC<{
  src: string;
  dotSize: number;
  invert: boolean;
  transform?: string;
  clipPath?: string;
  onLoad?: () => void;
}> = ({ src, dotSize, invert, transform, clipPath, onLoad }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const rafRef = useRef<number | null>(null);

  const render = () => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img) return;

    if (rafRef.current) cancelAnimationFrame(rafRef.current);

    rafRef.current = requestAnimationFrame(() => {
      const targetW = Math.min(1200, Math.max(600, img.naturalWidth || img.width));
      const targetH = Math.max(1, Math.round((targetW * (img.naturalHeight || img.height)) / (img.naturalWidth || img.width)));

      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, targetW, targetH);
      const mappedDotSize = Math.max(4, Math.round((dotSize / 14) * (targetW / 80)));
      renderClassicHalftone(ctx, targetW, targetH, mappedDotSize, 0, 0, invert);
    });
  };

  useEffect(() => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      imgRef.current = img;
      onLoad?.();
      render();
    };
    img.src = src;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  useEffect(() => {
    render();
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dotSize, invert]);

  return (
    <canvas
      ref={canvasRef}
      draggable={false}
      className="max-w-full max-h-[calc(100vh-14rem)] object-contain rounded-lg shadow-2xl select-none"
      style={{
        transform: transform || undefined,
        clipPath: clipPath || undefined,
      }}
      aria-label="Halftone preview"
    />
  );
};

type PdfImageFilter = 'original' | 'smart-scan' | 'whiteboard' | 'bw' | 'vibrant';

const DocumentFilterPreview: React.FC<{
  src: string;
  filter: PdfImageFilter;
  transform?: string;
}> = ({ src, filter, transform }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let cancelled = false;
    const image = new Image();
    image.onload = async () => {
      if (cancelled || !canvasRef.current) return;
      const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
      const width = Math.max(1, Math.round(image.naturalWidth * scale));
      const height = Math.max(1, Math.round(image.naturalHeight * scale));
      const canvas = canvasRef.current;
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) return;
      context.drawImage(image, 0, 0, width, height);
      const { applyDocumentScanFilter } = await import('../../utils/pdf');
      if (cancelled) return;
      applyDocumentScanFilter(context, width, height, filter);
    };
    image.src = src;
    return () => {
      cancelled = true;
    };
  }, [src, filter]);

  return (
    <canvas
      ref={canvasRef}
      draggable={false}
      className="max-w-full max-h-[calc(100vh-14rem)] object-contain rounded-lg shadow-2xl select-none"
      style={{ transform: transform || undefined }}
      aria-label={`${filter} document filter preview`}
    />
  );
};

interface ImageToolsProps {
  initialTab?: LegacyImageTabId;
  onGoHome: () => void;
  onSelectTool: (toolId: string) => void;
  onUploadSuccess: () => void;
}

export const ImageTools: React.FC<ImageToolsProps> = ({ initialTab = 'compress', onGoHome, onSelectTool, onUploadSuccess }) => {
  const [files, setFiles] = useState<File[]>([]);
  const [fileSettingsList, setFileSettingsList] = useState<FileSettings[]>([]);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [sameForAll, setSameForAll] = useState(true);
  const [compressionPreset, setCompressionPreset] = useState<CompressionPreset>(() =>
    loadSetting('compactor_image_compression_preset', 'balanced')
  );
  const [removeMetadata, setRemoveMetadata] = useState(() =>
    loadSetting('compactor_image_remove_metadata', true)
  );
  const [activeTab, setActiveTab] = useState<TabId>(() => normalizeImageTab(initialTab));
  const [cropMode, setCropMode] = useState<boolean>(initialTab === 'crop');
  const [pdfFilter, setPdfFilter] = useState<PdfImageFilter>('smart-scan');
  const [pdfOrientation, setPdfOrientation] = useState<'auto' | 'portrait' | 'landscape'>('auto');
  const [pdfPageSize, setPdfPageSize] = useState<'fit' | 'a4' | 'letter'>('fit');
  const [pdfMargin, setPdfMargin] = useState<'none' | 'small' | 'big'>('none');
  const [processing, setProcessing] = useState(false);
  const [currentFileIndex, setCurrentFileIndex] = useState(0);
  const [progress, setProgress] = useState(0);
  const [results, setResultsState] = useState<ImageProcessResult[]>([]);
  const resultsOwnerRef = useRef(createObjectUrlOwner<ImageProcessResult[]>([], currentResults =>
    currentResults.map(result => result.url)
  ));
  const [failedFileIndexes, setFailedFileIndexes] = useState<number[]>([]);
  const [imageZoom, setImageZoom] = useState(80);
  const [draggedQueueIndex, setDraggedQueueIndex] = useState<number | null>(null);
  const [dragOverQueueIndex, setDragOverQueueIndex] = useState<number | null>(null);
  const draggedQueueIndexRef = useRef<number | null>(null);
  const queueFileIdsRef = useRef(new WeakMap<File, string>());
  const queueFileCounterRef = useRef(0);
  const getQueueFileKey = (file: File) => {
    let id = queueFileIdsRef.current.get(file);
    if (!id) {
      queueFileCounterRef.current += 1;
      id = `queue-file-${queueFileCounterRef.current}`;
      queueFileIdsRef.current.set(file, id);
    }
    return id;
  };
  const previewViewportRef = useRef<HTMLDivElement>(null);
  const cancellationRef = useRef<boolean>(false);
  const [isSpaceHeld, setIsSpaceHeld] = useState(false);
  const { panOffset, isPanning, handleViewportPanStart, resetPan } = useViewportPan({
    viewportRef: previewViewportRef,
    disabled: cropMode || activeTab === 'annotate',
    spaceHeld: isSpaceHeld,
  });

  // ── Fabric Canvas Overlay (Edit Image: Text, Shapes, Uploaded Overlays) ──
  const [canvasTool, setCanvasTool] = useState<PdfCanvasTool>('select');
  const [selectedObjectId, setSelectedObjectId] = useState<string | null>(null);
  const [canvasObjects, setCanvasObjects] = useState<PdfCanvasObjectSummary[]>([]);
  const [, setAnnotationHistoryTick] = useState(0);
  const [annotationDefaults, setAnnotationDefaults] = useState<PdfStyleDefaults>({
    strokeColor: '#ff4d2e',
    fillColor: 'transparent',
    strokeWidth: 3,
    opacity: 1,
    fontSize: 28,
    textColor: '#ffffff',
    fontFamily: 'Helvetica',
    textAlign: 'left',
    lineHeight: 1.2,
    letterSpacing: 0,
    isBold: false,
    isItalic: false,
    isUnderline: false,
    isStrikethrough: false,
    redactStyle: 'blackout',
    redactText: '',
  });
  const fabricLayerRef = useRef<FabricPdfLayerHandle>(null);
  const overlayImageInputRef = useRef<HTMLInputElement>(null);
  const annotationStatesRef = useRef<Record<string, FabricSerializedState | null>>({});
  const [imageDisplaySize, setImageDisplaySize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });

  useEffect(() => {
    setActiveTab(normalizeImageTab(initialTab));
    setCropMode(initialTab === 'crop');
  }, [initialTab]);

  // Canvas encoding does not expose granular progress for one image. Keep the
  // user-facing percentage tied to completed work so both processing surfaces
  // report the same, honest batch progress.
  const batchProgress = files.length > 0
    ? Math.min(100, Math.max(0, ((currentFileIndex + progress / 100) / files.length) * 100))
    : 0;

  useEffect(() => {
    saveSetting('compactor_image_compression_preset', compressionPreset);
    saveSetting('compactor_image_remove_metadata', removeMetadata);
  }, [compressionPreset, removeMetadata]);

  const pendingZoomAnchorRef = useRef<{
    cursorX: number;
    cursorY: number;
    clientX: number;
    clientY: number;
    ratio: number;
  } | null>(null);

  useLayoutEffect(() => {
    const anchor = pendingZoomAnchorRef.current;
    const viewport = previewViewportRef.current;
    if (!anchor || !viewport) return;
    pendingZoomAnchorRef.current = null;
    const rect = viewport.getBoundingClientRect();
    viewport.scrollLeft = anchor.cursorX * anchor.ratio - (anchor.clientX - rect.left);
    viewport.scrollTop = anchor.cursorY * anchor.ratio - (anchor.clientY - rect.top);
  }, [imageZoom]);

  useEffect(() => {
    const viewport = previewViewportRef.current;
    if (!viewport) return;
    const handleWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const rect = viewport.getBoundingClientRect();
      const cursorX = event.clientX - rect.left + viewport.scrollLeft;
      const cursorY = event.clientY - rect.top + viewport.scrollTop;
      const stepDelta = Math.abs(event.deltaY) >= 40
        ? Math.sign(-event.deltaY) * 15
        : Math.round(-event.deltaY * 0.28) || (event.deltaY < 0 ? 5 : -5);
      setImageZoom(current => {
        const next = Math.max(10, Math.min(1600, current + stepDelta));
        if (next === current) return current;
        pendingZoomAnchorRef.current = {
          cursorX,
          cursorY,
          clientX: event.clientX,
          clientY: event.clientY,
          ratio: next / current,
        };
        return next;
      });
    };
    viewport.addEventListener('wheel', handleWheel, { passive: false });
    return () => viewport.removeEventListener('wheel', handleWheel);
  }, [files.length]);

  useEffect(() => {
    const isInteractiveForSpace = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      return Boolean(
        el?.closest(
          'button, a, summary, [role="button"], [role="checkbox"], [role="switch"], [role="radio"], [role="tab"], [role="menuitem"], [role="option"]',
        ),
      );
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (files.length === 0) return;
      if (isEditableShortcutTarget(e.target) || isInteractiveForSpace(e.target)) return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (!e.repeat) setIsSpaceHeld(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setIsSpaceHeld(false);
    };
    const onBlur = () => setIsSpaceHeld(false);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [files.length]);

  useEffect(() => {
    setImageZoom(80);
    resetPan();
  }, [activeIndex, resetPan]);

  const [compressMethod, setCompressMethod] = useState<'auto' | 'dpi' | 'target'>('auto');
  const [targetSize, setTargetSize] = useState<string>('30');
  const [targetUnit, setTargetUnit] = useState<'KB' | 'MB'>('KB');
  const [quality, setQuality] = useState(80);
  const [format, setFormat] = useState('preserve');
  const [maxWidth, setMaxWidth] = useState<string>('');
  const [maxHeight, setMaxHeight] = useState<string>('');
  const [aspectRatioLocked, setAspectRatioLocked] = useState(true);
  const [origWidth, setOrigWidth] = useState<number>(0);
  const [origHeight, setOrigHeight] = useState<number>(0);
  const [rotation, setRotation] = useState<number>(0);
  // Keep an unbounded display angle so quarter-turn animations always travel
  // in the direction the user clicked (for example, 0 -> -90 instead of 270).
  const [previewRotation, setPreviewRotation] = useState<number>(0);
  const [flipH, setFlipH] = useState<boolean>(false);
  const [flipV, setFlipV] = useState<boolean>(false);
  const [cropAspect, setCropAspect] = useState<string>('none');
  const [grayscale, setGrayscale] = useState<boolean>(false);
  const [cropLeftPct, setCropLeftPct] = useState<number>(0);
  const [cropTopPct, setCropTopPct] = useState<number>(0);
  const [cropWidthPct, setCropWidthPct] = useState<number>(100);
  const [cropHeightPct, setCropHeightPct] = useState<number>(100);
  const [cropApplied, setCropApplied] = useState<boolean>(false);

  const [displayGrid, setDisplayGrid] = useState(true);
  const isRestoringImageHistoryRef = useRef(false);
  const hadImageSessionRef = useRef(false);

  const imageHistorySnap = {
    fileSettingsList,
    activeIndex,
    sameForAll,
    compressionPreset,
    removeMetadata,
    compressMethod,
    targetSize,
    targetUnit,
    quality,
    format,
    maxWidth,
    maxHeight,
    aspectRatioLocked,
    rotation,
    previewRotation,
    flipH,
    flipV,
    cropAspect,
    grayscale,
    cropLeftPct,
    cropTopPct,
    cropWidthPct,
    cropHeightPct,
    cropApplied,
    pdfFilter,
    pdfOrientation,
    pdfPageSize,
    pdfMargin,
  };

  const imageHistory = useActionHistory<typeof imageHistorySnap>(imageHistorySnap, {
    maxEntries: 50,
    enableShortcuts: Boolean(files.length > 0 && !processing && results.length === 0 && activeTab !== 'annotate'),
    onRestore: (snap) => {
      isRestoringImageHistoryRef.current = true;
      setFileSettingsList(snap.fileSettingsList);
      setActiveIndex(snap.activeIndex);
      setSameForAll(snap.sameForAll);
      setCompressionPreset(snap.compressionPreset);
      setRemoveMetadata(snap.removeMetadata);
      setCompressMethod(snap.compressMethod);
      setTargetSize(snap.targetSize);
      setTargetUnit(snap.targetUnit);
      setQuality(snap.quality);
      setFormat(snap.format);
      setMaxWidth(snap.maxWidth);
      setMaxHeight(snap.maxHeight);
      setAspectRatioLocked(snap.aspectRatioLocked);
      setRotation(snap.rotation);
      setPreviewRotation(snap.previewRotation);
      setFlipH(snap.flipH);
      setFlipV(snap.flipV);
      setCropAspect(snap.cropAspect);
      setGrayscale(snap.grayscale);
      setCropLeftPct(snap.cropLeftPct);
      setCropTopPct(snap.cropTopPct);
      setCropWidthPct(snap.cropWidthPct);
      setCropHeightPct(snap.cropHeightPct);
      setCropApplied(snap.cropApplied);
      setPdfFilter(snap.pdfFilter);
      setPdfOrientation(snap.pdfOrientation);
      setPdfPageSize(snap.pdfPageSize);
      setPdfMargin(snap.pdfMargin);
      queueMicrotask(() => {
        isRestoringImageHistoryRef.current = false;
      });
    },
  });

  useEffect(() => {
    const active = files.length > 0 && fileSettingsList.length > 0;
    if (!active) {
      hadImageSessionRef.current = false;
      return;
    }
    if (processing || results.length > 0 || isRestoringImageHistoryRef.current) return;
    if (!hadImageSessionRef.current) {
      hadImageSessionRef.current = true;
      imageHistory.reset(imageHistorySnap);
      return;
    }
    imageHistory.record(imageHistorySnap);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    files.length,
    fileSettingsList,
    activeIndex,
    sameForAll,
    compressionPreset,
    removeMetadata,
    compressMethod,
    targetSize,
    targetUnit,
    quality,
    format,
    maxWidth,
    maxHeight,
    aspectRatioLocked,
    rotation,
    previewRotation,
    flipH,
    flipV,
    cropAspect,
    grayscale,
    cropLeftPct,
    cropTopPct,
    cropWidthPct,
    cropHeightPct,
    cropApplied,
    pdfFilter,
    pdfOrientation,
    pdfPageSize,
    pdfMargin,
    processing,
    results.length,
  ]);

  const applyCompressionPreset = (preset: CompressionPreset) => {
    setCompressionPreset(preset);
    const presetQuality = preset === 'light' ? 90 : preset === 'balanced' ? 80 : 55;
    updateSetting('quality', presetQuality);
    updateSetting('compressMethod', 'auto');
  };

  // Preview URLs managed with ref and explicit cleanup on file removal
  const [previewUrls, setPreviewUrls] = useState<string[]>([]);
  const previewUrlsRef = useRef<string[]>([]);

  useEffect(() => {
    previewUrlsRef.current = previewUrls;
  }, [previewUrls]);

  useEffect(() => {
    return () => {
      previewUrlsRef.current.forEach(u => URL.revokeObjectURL(u));
    };
  }, []);

  const replaceResults = (
    nextOrUpdater: ImageProcessResult[] | ((previous: ImageProcessResult[]) => ImageProcessResult[]),
  ) => {
    const previous = resultsOwnerRef.current.current();
    const next = typeof nextOrUpdater === 'function' ? nextOrUpdater(previous) : nextOrUpdater;
    resultsOwnerRef.current.replace(next);
    setResultsState(next);
  };

  useEffect(() => {
    const resultsOwner = resultsOwnerRef.current;
    return () => {
      resultsOwner.cleanup();
    };
  }, []);

  const [, setImageRect] = useState<{ width: number; height: number; left: number; top: number } | null>(null);
  const imageRef = useRef<HTMLImageElement>(null);

  const getCropNumericAspect = (aspect: string): number | undefined => {
    if (aspect === 'none' || aspect === 'full') return undefined;
    const parts = aspect.split(':');
    if (parts.length !== 2) return undefined;
    const w = parseFloat(parts[0]);
    const h = parseFloat(parts[1]);
    return w > 0 && h > 0 ? w / h : undefined;
  };

  const commitCropPercentages = (percentCrop: PercentCrop) => {
    if (!percentCrop.width || !percentCrop.height) return;
    const { x, y, width, height } = percentCrop;
    setCropLeftPct(x);
    setCropTopPct(y);
    setCropWidthPct(width);
    setCropHeightPct(height);
    setFileSettingsList((prev) => {
      const copy = prev.map(item => ({ ...item }));
      if (activeIndex !== null && copy[activeIndex]) {
        copy[activeIndex] = {
          ...copy[activeIndex],
          cropLeftPct: x,
          cropTopPct: y,
          cropWidthPct: width,
          cropHeightPct: height,
        };
      }
      return copy;
    });
  };

  const applyImmediateCrop = async () => {
    updateSetting('cropApplied', true);
    setCropApplied(true);
    setCropMode(false);
  };

  const revertImmediateCrop = () => {
    updateSetting('cropLeftPct', 0);
    updateSetting('cropTopPct', 0);
    updateSetting('cropWidthPct', 100);
    updateSetting('cropHeightPct', 100);
    updateSetting('cropAspect', 'none');
    updateSetting('cropApplied', false);

    setCropLeftPct(0);
    setCropTopPct(0);
    setCropWidthPct(100);
    setCropHeightPct(100);
    setCropAspect('none');
    setCropApplied(false);
    setCropMode(false);
  };

  const measureImage = () => {
    if (imageRef.current) {
      const img = imageRef.current;
      setImageRect({
        width: img.clientWidth,
        height: img.clientHeight,
        left: img.offsetLeft,
        top: img.offsetTop,
      });
      setImageDisplaySize({
        width: img.clientWidth,
        height: img.clientHeight,
      });
    }
  };

  useEffect(() => {
    window.addEventListener('resize', measureImage);
    return () => window.removeEventListener('resize', measureImage);
  }, []);

  useEffect(() => {
    const img = imageRef.current;
    if (!img || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => measureImage());
    ro.observe(img);
    return () => ro.disconnect();
  }, [activeIndex, activeTab, files.length]);

  useEffect(() => {
    setTimeout(measureImage, 150);
  }, [activeIndex, activeTab, files]);

  // Hidden file input for queue add-more
  const addMoreRef = useRef<HTMLInputElement>(null);

  // ── Settings sync ──────────────────────────────────────────────────────────
  const updateSetting = <K extends keyof FileSettings>(key: K, value: FileSettings[K]) => {
    if (key === 'quality') setQuality(value as number);
    else if (key === 'format') setFormat(value as string);
    else if (key === 'maxWidth') setMaxWidth(value as string);
    else if (key === 'maxHeight') setMaxHeight(value as string);
    else if (key === 'compressMethod') setCompressMethod(value as 'auto' | 'target');
    else if (key === 'targetSize') setTargetSize(value as string);
    else if (key === 'targetUnit') setTargetUnit(value as 'KB' | 'MB');
    else if (key === 'aspectRatioLocked') setAspectRatioLocked(value as boolean);
    else if (key === 'rotation') {
      const nextRotation = value as number;
      setRotation(nextRotation);
      setPreviewRotation((current) => {
        const normalizedCurrent = ((current % 360) + 360) % 360;
        let delta = nextRotation - normalizedCurrent;
        if (delta > 180) delta -= 360;
        if (delta < -180) delta += 360;
        return current + delta;
      });
    }
    else if (key === 'flipH') setFlipH(value as boolean);
    else if (key === 'flipV') setFlipV(value as boolean);
    else if (key === 'cropAspect') setCropAspect(value as string);
    else if (key === 'grayscale') setGrayscale(value as boolean);
    else if (key === 'cropLeftPct') setCropLeftPct(value as number);
    else if (key === 'cropTopPct') setCropTopPct(value as number);
    else if (key === 'cropWidthPct') setCropWidthPct(value as number);
    else if (key === 'cropHeightPct') setCropHeightPct(value as number);
    else if (key === 'cropApplied') setCropApplied(value as boolean);

    setFileSettingsList((prev) => {
      const copy = prev.map(item => ({ ...item }));
      const isCropSetting = ['cropLeftPct','cropTopPct','cropWidthPct','cropHeightPct','cropApplied'].includes(key as string);
      if (sameForAll && !isCropSetting) return copy.map(item => ({ ...item, [key]: value }));
      if (activeIndex !== null && copy[activeIndex]) copy[activeIndex] = { ...copy[activeIndex], [key]: value };
      return copy;
    });
  };

  const toggleSameForAll = (checked: boolean) => {
    setSameForAll(checked);
    if (checked && activeIndex !== null) {
      const active = fileSettingsList[activeIndex];
      if (active) setFileSettingsList(prev => prev.map(item => ({
        ...active,
        cropLeftPct: item.cropLeftPct,
        cropTopPct: item.cropTopPct,
        cropWidthPct: item.cropWidthPct,
        cropHeightPct: item.cropHeightPct,
        cropApplied: item.cropApplied
      })));
    }
  };

  const persistCurrentAnnotationState = () => {
    if (activeIndex === null || !files[activeIndex] || !fabricLayerRef.current) return;
    const key = getQueueFileKey(files[activeIndex]);
    annotationStatesRef.current[key] = fabricLayerRef.current.exportState();
  };

  const selectActiveFile = (index: number) => {
    persistCurrentAnnotationState();
    setSelectedObjectId(null);
    setCanvasObjects([]);
    setActiveIndex(index);
    const s = fileSettingsList[index];
    if (!s) return;
    setQuality(s.quality); setFormat(s.format); setMaxWidth(s.maxWidth); setMaxHeight(s.maxHeight);
    setCompressMethod(s.compressMethod); setTargetSize(s.targetSize); setTargetUnit(s.targetUnit);
    setAspectRatioLocked(s.aspectRatioLocked); setOrigWidth(s.origWidth); setOrigHeight(s.origHeight);
    setRotation(s.rotation); setPreviewRotation(s.rotation); setFlipH(s.flipH); setFlipV(s.flipV); setCropAspect(s.cropAspect);
    setGrayscale(s.grayscale);
    setCropLeftPct(s.cropLeftPct ?? 0); setCropTopPct(s.cropTopPct ?? 0);
    setCropWidthPct(s.cropWidthPct ?? 100); setCropHeightPct(s.cropHeightPct ?? 100);
    setCropApplied(s.cropApplied ?? false);
  };

  const handleWidthChange = (val: string) => {
    updateSetting('maxWidth', val);
    const s = activeIndex !== null ? fileSettingsList[activeIndex] : null;
    const ow = s?.origWidth ?? origWidth; const oh = s?.origHeight ?? origHeight;
    const locked = s?.aspectRatioLocked ?? aspectRatioLocked;
    if (locked && ow && oh && val) {
      const w = parseInt(val, 10);
      if (!isNaN(w)) updateSetting('maxHeight', Math.round((w * oh) / ow).toString());
    }
  };

  const handleHeightChange = (val: string) => {
    updateSetting('maxHeight', val);
    const s = activeIndex !== null ? fileSettingsList[activeIndex] : null;
    const ow = s?.origWidth ?? origWidth; const oh = s?.origHeight ?? origHeight;
    const locked = s?.aspectRatioLocked ?? aspectRatioLocked;
    if (locked && ow && oh && val) {
      const h = parseInt(val, 10);
      if (!isNaN(h)) updateSetting('maxWidth', Math.round((h * ow) / oh).toString());
    }
  };

  const handleFilesSelected = async (selectedFiles: File[]) => {
    replaceResults([]);
    const rawUniqueFiles = appendUniqueFiles(files, selectedFiles).slice(files.length);
    if (rawUniqueFiles.length === 0) return;

    const { isHeicFile, decodeHeicToStandardFile } = await import('../../utils/heic');
    const uniqueFiles = await Promise.all(
      rawUniqueFiles.map(async (f) => (isHeicFile(f) ? await decodeHeicToStandardFile(f) : f))
    );

    const newUrls = uniqueFiles.map(f => URL.createObjectURL(f));
    const newSettings: FileSettings[] = [];
    for (const file of uniqueFiles) {
      let ow = 0, oh = 0;
      try { const img = await loadImage(file); ow = img.naturalWidth; oh = img.naturalHeight; } catch {}
      newSettings.push({
        quality, format, maxWidth: ow ? ow.toString() : maxWidth,
        maxHeight: oh ? oh.toString() : maxHeight, compressMethod, dpi: 150, targetSize, targetUnit,
        aspectRatioLocked, origWidth: ow, origHeight: oh, rotation, flipH, flipV, cropAspect: 'none',
        grayscale, cropLeftPct, cropTopPct, cropWidthPct, cropHeightPct, cropApplied: false,
        watermarkText: '', watermarkPosition: 'center', watermarkOpacity: 0.4,
        watermarkFontSize: 48, watermarkColor: '#ffffff',
        scanEnhanceMode: 'none',
        halftoneDotSize: 10,
        halftoneInvert: false,
      });
    }
    setFiles(prev => [...prev, ...uniqueFiles]);
    setPreviewUrls(prev => [...prev, ...newUrls]);
    setFileSettingsList(prev => [...prev, ...newSettings]);
    if (activeIndex === null && uniqueFiles.length > 0) {
      setActiveIndex(0);
      const f = newSettings[0];
      setQuality(f.quality); setFormat(f.format); setMaxWidth(f.maxWidth); setMaxHeight(f.maxHeight);
      setCompressMethod(f.compressMethod); setTargetSize(f.targetSize); setTargetUnit(f.targetUnit);
      setOrigWidth(f.origWidth); setOrigHeight(f.origHeight);
    }
  };

  const removeFile = (index: number) => {
    const fileToRemove = files[index];
    if (fileToRemove) {
      delete annotationStatesRef.current[getQueueFileKey(fileToRemove)];
    }
    const urlToRemove = previewUrls[index];
    if (urlToRemove) URL.revokeObjectURL(urlToRemove);
    setPreviewUrls(prev => prev.filter((_, i) => i !== index));
    setFiles(prev => prev.filter((_, i) => i !== index));
    setFileSettingsList(prev => prev.filter((_, i) => i !== index));
    if (activeIndex === index) {
      setSelectedObjectId(null);
      setCanvasObjects([]);
      setActiveIndex(files.length > 1 ? Math.min(index, files.length - 2) : null);
    }
    else if (activeIndex !== null && activeIndex > index) setActiveIndex(activeIndex - 1);
  };

  const reorderQueue = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0 || from >= files.length || to >= files.length) return;
    persistCurrentAnnotationState();
    setFiles(items => moveQueueItem(items, from, to));
    setPreviewUrls(items => moveQueueItem(items, from, to));
    setFileSettingsList(items => moveQueueItem(items, from, to));
    setActiveIndex(current => remapActiveQueueIndex(current, from, to));
  };

  const clearQueue = () => {
    previewUrls.forEach(u => URL.revokeObjectURL(u));
    annotationStatesRef.current = {};
    setSelectedObjectId(null);
    setCanvasObjects([]);
    setCanvasTool('select');
    setPreviewUrls([]);
    setFiles([]); setFileSettingsList([]); setActiveIndex(null); replaceResults([]);
    setFailedFileIndexes([]); setSameForAll(true);
    setCompressionPreset('balanced'); setRemoveMetadata(true); setActiveTab('compress');
    setCompressMethod('auto'); setTargetSize('30'); setTargetUnit('KB');
    setQuality(80); setFormat('preserve'); setMaxWidth(''); setMaxHeight('');
    setAspectRatioLocked(true); setOrigWidth(0); setOrigHeight(0); setRotation(0); setPreviewRotation(0);
    setFlipH(false); setFlipV(false); setCropAspect('none'); setGrayscale(false);
    setCropLeftPct(0); setCropTopPct(0); setCropWidthPct(100); setCropHeightPct(100);
    setCropApplied(false); setImageZoom(80); resetPan();
  };

  const selectedAnnotationObject = canvasObjects.find(obj => obj.id === selectedObjectId) ?? null;

  const updateAnnotationProp = (updates: Partial<PdfCanvasObjectSummary> & Partial<PdfStyleDefaults>) => {
    setAnnotationDefaults(prev => ({ ...prev, ...updates }));
    if (selectedObjectId && fabricLayerRef.current) {
      fabricLayerRef.current.updateById(selectedObjectId, updates);
    }
  };

  const handleAddAnnotationText = () => {
    setCanvasTool('select');
    fabricLayerRef.current?.addTextbox(annotationDefaults);
  };

  const handleOverlayImagePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    if (picked) {
      setCanvasTool('select');
      await fabricLayerRef.current?.addImageFile(picked);
    }
    e.target.value = '';
  };

  const buildAnnotatedImageFile = async (sourceFile: File, index: number): Promise<File> => {
    const key = getQueueFileKey(sourceFile);
    const liveState = index === activeIndex ? fabricLayerRef.current?.exportState() ?? null : null;
    const savedState = liveState ?? annotationStatesRef.current[key] ?? null;
    if (!savedState) return sourceFile;

    try {
      const img = await loadImage(sourceFile);
      const targetW = img.naturalWidth || origWidth || savedState.width;
      const targetH = img.naturalHeight || origHeight || savedState.height;
      const overlayCanvas =
        index === activeIndex && fabricLayerRef.current
          ? fabricLayerRef.current.exportToCanvas(Math.max(targetW / savedState.width, targetH / savedState.height))
          : await renderFabricStateToCanvas(savedState, targetW, targetH);

      if (!overlayCanvas) return sourceFile;

      const composite = document.createElement('canvas');
      composite.width = targetW;
      composite.height = targetH;
      const ctx = composite.getContext('2d');
      if (!ctx) {
        composite.width = 0;
        composite.height = 0;
        overlayCanvas.width = 0;
        overlayCanvas.height = 0;
        return sourceFile;
      }
      ctx.drawImage(img, 0, 0, targetW, targetH);
      ctx.drawImage(overlayCanvas, 0, 0, targetW, targetH);
      overlayCanvas.width = 0;
      overlayCanvas.height = 0;

      const blob = await new Promise<Blob | null>((resolve) => {
        if (typeof composite.toBlob !== 'function') {
          resolve(null);
          return;
        }
        const timer = window.setTimeout(() => resolve(null), 15_000);
        try {
          composite.toBlob((b) => {
            window.clearTimeout(timer);
            resolve(b);
          }, 'image/png');
        } catch {
          window.clearTimeout(timer);
          resolve(null);
        }
      });
      composite.width = 0;
      composite.height = 0;
      if (!blob) {
        throw new Error('Failed to render image annotations before export.');
      }
      const pngName = sourceFile.name.replace(/\.[^.]+$/, '') + '.png';
      return new File([blob], pngName, { type: 'image/png' });
    } catch (err) {
      throw err instanceof Error ? err : new Error('Failed to render image annotations.');
    }
  };

  const bakeBlurAndTransformsIfNeeded = async (
    sourceFile: File,
    s?: FileSettings,
    includeRotation = true,
  ): Promise<File> => {
    if (!s) return sourceFile;
    const hasBlur = Boolean(s.blurRegions && s.blurRegions.length > 0);
    const hasRotation = includeRotation && Boolean(s.rotation && s.rotation % 360 !== 0);
    const hasTransform = Boolean(s.cropApplied || s.flipH || s.flipV || s.grayscale || hasRotation);
    if (!hasBlur && !hasTransform) return sourceFile;

    const processed = await processImage(sourceFile, {
      quality: 1.0,
      format: 'image/png',
      rotation: includeRotation ? s.rotation : 0,
      flipH: s.flipH,
      flipV: s.flipV,
      grayscale: s.grayscale,
      blurRegions: s.blurRegions,
      cropAspect: s.cropApplied ? s.cropAspect : undefined,
      cropLeftPct: s.cropApplied ? s.cropLeftPct : undefined,
      cropTopPct: s.cropApplied ? s.cropTopPct : undefined,
      cropWidthPct: s.cropApplied ? s.cropWidthPct : undefined,
      cropHeightPct: s.cropApplied ? s.cropHeightPct : undefined,
    });
    return new File([processed.blob], processed.name || sourceFile.name, {
      type: processed.blob.type || sourceFile.type || 'image/png',
    });
  };

  const startBatchCompression = async (retryIndexes?: number[]) => {
    if (files.length === 0) return;
    const indexes = retryIndexes ?? files.map((_, index) => index);
    setProcessing(true);
    setCurrentFileIndex(0);
    setProgress(12);
    if (!retryIndexes) replaceResults([]);

    cancellationRef.current = false;
    const resultSlots = new Array<ImageProcessResult | undefined>(indexes.length);
    const failedIndexes: number[] = [];

    const resolveSettings = (i: number) =>
      fileSettingsList[i] || {
        quality, format, maxWidth, maxHeight, compressMethod, targetSize, targetUnit,
        aspectRatioLocked, origWidth, origHeight, rotation, flipH, flipV, cropAspect,
        grayscale, cropLeftPct, cropTopPct, cropWidthPct, cropHeightPct, cropApplied: false,
        watermarkText: '', watermarkPosition: 'center' as const, watermarkOpacity: 0.4,
        watermarkFontSize: 48, watermarkColor: '#ffffff',
        scanEnhanceMode: 'smart-contrast' as const,
      };

    persistCurrentAnnotationState();
    const preparedFiles = await Promise.all(
      indexes.map((origIdx) => buildAnnotatedImageFile(files[origIdx], origIdx)),
    );

    // On Tauri Desktop, route eligible batches through native Rayon multi-core Rust pipeline
    const fallbackPositions: number[] = [];
    const { isTauriDesktop, processImageBatchWithDesktop } = await import('../../utils/desktopBridge');
    if (isTauriDesktop() && indexes.length > 1) {
      const batchEligible: Array<{
        position: number;
        file: File;
        options: import('../../utils/desktopBridge').DesktopImageOptions;
        targetMime: string;
        hasVisualTransform: boolean;
      }> = [];

      for (let position = 0; position < indexes.length; position++) {
        const file = preparedFiles[position];
        const s = resolveSettings(indexes[position]);
        const parsedFormat = s.format === 'preserve' || s.format === 'original' ? file.type : s.format;
        const targetMime = ['image/jpeg', 'image/png', 'image/webp'].includes(parsedFormat) ? parsedFormat : 'image/jpeg';
        const lowerName = file.name.toLowerCase();
        const isEligible =
          s.compressMethod !== 'target' &&
          (targetMime === 'image/jpeg' || targetMime === 'image/png') &&
          !s.blurRegions?.length &&
          !s.watermarkText?.trim() &&
          !(s.cropAspect && s.cropAspect !== 'none') &&
          Boolean(file.type) &&
          !lowerName.endsWith('.heic') &&
          !lowerName.endsWith('.heif');

        if (!isEligible) {
          fallbackPositions.push(position);
          continue;
        }

        const q = Math.max(1, Math.min(100, Math.round(s.quality)));
        const hasVisualTransform =
          Boolean(s.rotation && s.rotation % 360 !== 0) ||
          Boolean(s.flipH) ||
          Boolean(s.flipV) ||
          Boolean(s.cropApplied) ||
          Boolean(s.grayscale) ||
          Boolean(s.dpi) ||
          Boolean(s.maxWidth) ||
          Boolean(s.maxHeight) ||
          targetMime !== file.type;

        batchEligible.push({
          position,
          file,
          targetMime,
          hasVisualTransform,
          options: {
            quality: q,
            maxWidth: s.maxWidth ? parseInt(s.maxWidth, 10) : undefined,
            maxHeight: s.maxHeight ? parseInt(s.maxHeight, 10) : undefined,
            rotation: s.rotation,
            flipH: s.flipH,
            flipV: s.flipV,
            grayscale: s.grayscale,
            dpi: s.compressMethod === 'dpi' ? (s.dpi > 0 ? s.dpi : undefined) : undefined,
            downsampleByDpi: s.compressMethod === 'dpi',
            format: targetMime,
            cropLeftPct: s.cropApplied ? s.cropLeftPct : undefined,
            cropTopPct: s.cropApplied ? s.cropTopPct : undefined,
            cropWidthPct: s.cropApplied ? s.cropWidthPct : undefined,
            cropHeightPct: s.cropApplied ? s.cropHeightPct : undefined,
          },
        });
      }

      // Chunk Rayon IPC payloads cleanly around ~40 MB so RAM stays low while all CPU cores stay busy
      let completedCount = 0;
      const MAX_BATCH_BYTES = 40 * 1024 * 1024;
      let cursor = 0;
      while (cursor < batchEligible.length && !cancellationRef.current) {
        const group: typeof batchEligible = [];
        let groupBytes = 0;
        while (cursor < batchEligible.length) {
          const candidate = batchEligible[cursor];
          if (group.length > 0 && groupBytes + candidate.file.size > MAX_BATCH_BYTES) break;
          group.push(candidate);
          groupBytes += candidate.file.size;
          cursor += 1;
        }

        const payload = await Promise.all(
          group.map(async (item) => ({
            bytes: new Uint8Array(await item.file.arrayBuffer()),
            options: item.options,
          })),
        );
        const batchRes = await processImageBatchWithDesktop(payload);
        if (!batchRes || batchRes.length !== group.length) {
          group.forEach((item) => fallbackPositions.push(item.position));
          continue;
        }
        group.forEach((item, gIdx) => {
          const out = batchRes[gIdx];
          if (out && out.bytes.byteLength > 0 && (out.bytes.byteLength < item.file.size || item.hasVisualTransform)) {
            const mime = out.mime || item.targetMime;
            const blob = new Blob([new Uint8Array(out.bytes)], { type: mime });
            const ext = mime.split('/')[1] || 'jpg';
            const base = item.file.name.includes('.') ? item.file.name.substring(0, item.file.name.lastIndexOf('.')) : item.file.name;
            resultSlots[item.position] = {
              blob,
              url: URL.createObjectURL(blob),
              name: `${base}_optimized.${ext}`,
              originalSize: item.file.size,
              newSize: blob.size,
              width: out.width,
              height: out.height,
            };
            onUploadSuccess();
          } else {
            fallbackPositions.push(item.position);
          }
          completedCount += 1;
          setProgress((completedCount / indexes.length) * 100);
        });
      }
    } else {
      for (let p = 0; p < indexes.length; p++) fallbackPositions.push(p);
    }

    const baseCompleted = indexes.length - fallbackPositions.length;
    await runParallelPool(
      fallbackPositions,
      async (position) => {
        const i = indexes[position];
        setCurrentFileIndex(i);
        const file = preparedFiles[position];
        const s = resolveSettings(i);

        const parsedFormat = s.format === 'preserve' || s.format === 'original' ? file.type : s.format;
        const sizeVal = parseFloat(s.targetSize);
        const targetSizeKB = s.targetUnit === 'MB' ? sizeVal * 1024 : sizeVal;

        let result = await processImage(file, {
          quality: s.quality / 100, format: parsedFormat,
          maxWidth: s.maxWidth ? parseInt(s.maxWidth, 10) : undefined,
          maxHeight: s.maxHeight ? parseInt(s.maxHeight, 10) : undefined,
          targetSizeKB: s.compressMethod === 'target' ? targetSizeKB : undefined,
          dpi: s.compressMethod === 'dpi' || s.compressMethod === 'target' ? (s.dpi > 0 ? s.dpi : undefined) : undefined,
          downsampleByDpi: s.compressMethod === 'dpi',
          rotation: s.rotation, flipH: s.flipH, flipV: s.flipV,
          cropAspect: s.cropApplied ? s.cropAspect : undefined,
          grayscale: s.grayscale,
          blurRegions: s.blurRegions,
          cropLeftPct: s.cropApplied ? s.cropLeftPct : undefined,
          cropTopPct: s.cropApplied ? s.cropTopPct : undefined,
          cropWidthPct: s.cropApplied ? s.cropWidthPct : undefined,
          cropHeightPct: s.cropApplied ? s.cropHeightPct : undefined,
        });
        if (s.watermarkText?.trim()) {
          const wmInput = new File([result.blob], result.name || file.name, {
            type: result.blob.type || parsedFormat || 'image/png',
          });
          const wmResult = await watermarkImage(wmInput, {
            text: s.watermarkText.trim(),
            position: s.watermarkPosition ?? 'center',
            opacity: s.watermarkOpacity ?? 0.4,
            fontSize: s.watermarkFontSize ?? 48,
            color: s.watermarkColor ?? '#ffffff',
            rotation: s.watermarkRotation ?? ((s.watermarkPosition ?? 'center') === 'pattern' ? -30 : 0),
          });
          URL.revokeObjectURL(result.url);
          result = { ...wmResult, originalSize: result.originalSize };
        }
        resultSlots[position] = result;
        onUploadSuccess();
        return result;
      },
      {
        concurrency: getOptimalConcurrency(16, true),
        shouldCancel: () => cancellationRef.current,
        onItemComplete: (fallbackIdx, itemResult) => {
          if (itemResult.status === 'rejected') {
            const position = fallbackPositions[fallbackIdx];
            const origIdx = indexes[position];
            failedIndexes.push(origIdx);
            console.error(`Failed: ${files[origIdx]?.name}`, itemResult.reason);
          }
        },
        onProgress: ({ completed }) => {
          setProgress(((baseCompleted + completed) / indexes.length) * 100);
        },
      },
    );

    const processedResults = resultSlots.filter((item): item is ImageProcessResult => Boolean(item));
    failedIndexes.sort((a, b) => a - b);

    replaceResults(prev => retryIndexes ? [...prev, ...processedResults] : processedResults);
    setFailedFileIndexes(failedIndexes);
    setProcessing(false);
  };

  const startBatchWatermark = async () => {
    if (files.length === 0) return;
    setProcessing(true);
    setCurrentFileIndex(0);
    setProgress(12);
    replaceResults([]);

    cancellationRef.current = false;
    const resultSlots = new Array<ImageProcessResult | undefined>(files.length);
    const failedIndexes: number[] = [];

    persistCurrentAnnotationState();
    const preparedFiles = await Promise.all(files.map((f, i) => buildAnnotatedImageFile(f, i)));

    await runParallelPool(
      preparedFiles,
      async (file, i) => {
        setCurrentFileIndex(i);
        const s = fileSettingsList[i];
        const preparedInput = await bakeBlurAndTransformsIfNeeded(file, s, true);
        const wText = s?.watermarkText || 'WATERMARK';
        const result = await watermarkImage(preparedInput, {
          text: wText,
          position: s?.watermarkPosition ?? 'center',
          opacity: s?.watermarkOpacity ?? 0.4,
          fontSize: s?.watermarkFontSize ?? 48,
          color: s?.watermarkColor ?? '#ffffff',
          rotation: s?.watermarkRotation ?? ((s?.watermarkPosition ?? 'center') === 'pattern' ? -30 : 0),
        });
        resultSlots[i] = result;
        onUploadSuccess();
        return result;
      },
      {
        concurrency: getOptimalConcurrency(16, true),
        shouldCancel: () => cancellationRef.current,
        onItemComplete: (i, itemResult) => {
          if (itemResult.status === 'rejected') {
            failedIndexes.push(i);
            console.error(`Watermark failed: ${files[i]?.name}`, itemResult.reason);
          }
        },
        onProgress: ({ completed, total }) => {
          setProgress((completed / total) * 100);
        },
      },
    );

    const processedResults = resultSlots.filter((item): item is ImageProcessResult => Boolean(item));
    failedIndexes.sort((a, b) => a - b);

    replaceResults(processedResults);
    setFailedFileIndexes(failedIndexes);
    setProcessing(false);
  };

  const startBatchImageToPdf = async () => {
    if (files.length === 0) return;
    setProcessing(true);
    replaceResults([]);
   
    persistCurrentAnnotationState();
    cancellationRef.current = false;
    const { imagesToPdf } = await import('../../utils/pdf');
    try {
      setCurrentFileIndex(0);
      setProgress(20);
      const annotatedFiles = await Promise.all(files.map((f, i) => buildAnnotatedImageFile(f, i)));
      const preparedFiles = await Promise.all(
        annotatedFiles.map((f, i) => bakeBlurAndTransformsIfNeeded(f, fileSettingsList[i], false)),
      );
      const blob = await imagesToPdf(preparedFiles, {
        pageSize: pdfPageSize,
        orientation: pdfOrientation,
        margin: pdfMargin,
        filter: pdfFilter,
        rotations: fileSettingsList.map(settings => settings.rotation),
      });
      if (cancellationRef.current) return;
      const url = URL.createObjectURL(blob);
      replaceResults([{
        blob,
        url,
        name: files.length === 1 ? `${files[0].name.replace(/\.[^.]+$/, '')}.pdf` : 'images.pdf',
        originalSize: files.reduce((total, file) => total + file.size, 0),
        newSize: blob.size,
        width: 0,
        height: 0,
      }]);
      setFailedFileIndexes([]);
      setProgress(100);
      onUploadSuccess();
    } catch (err) {
      console.error('PDF conversion failed', err);
      setFailedFileIndexes(files.map((_, index) => index));
    } finally {
      setProcessing(false);
    }
  };

  const startBatchScanEnhance = async () => {
    if (files.length === 0) return;
    setProcessing(true);
    setCurrentFileIndex(0);
    setProgress(12);
    replaceResults([]);

    cancellationRef.current = false;
    const resultSlots = new Array<ImageProcessResult | undefined>(files.length);
    const failedIndexes: number[] = [];

    const { enhanceScanImage } = await import('../../utils/imageCleanup');

    persistCurrentAnnotationState();
    const preparedFiles = await Promise.all(files.map((f, i) => buildAnnotatedImageFile(f, i)));

    await runParallelPool(
      preparedFiles,
      async (file, i) => {
        setCurrentFileIndex(i);
        const s = fileSettingsList[i];
        const preparedInput = await bakeBlurAndTransformsIfNeeded(file, s, true);
        const result = await enhanceScanImage(preparedInput, {
          mode: s?.scanEnhanceMode ?? 'smart-contrast',
          halftoneDotSize: s?.halftoneDotSize ?? 10,
          halftoneInvert: s?.halftoneInvert ?? false,
        });
        resultSlots[i] = result;
        onUploadSuccess();
        return result;
      },
      {
        concurrency: getOptimalConcurrency(16, true),
        shouldCancel: () => cancellationRef.current,
        onItemComplete: (i, itemResult) => {
          if (itemResult.status === 'rejected') {
            failedIndexes.push(i);
            console.error(`Scan enhancement failed: ${files[i]?.name}`, itemResult.reason);
          }
        },
        onProgress: ({ completed, total }) => {
          setProgress((completed / total) * 100);
        },
      },
    );

    const processedResults = resultSlots.filter((item): item is ImageProcessResult => Boolean(item));
    failedIndexes.sort((a, b) => a - b);

    replaceResults(processedResults);
    setFailedFileIndexes(failedIndexes);
    setProcessing(false);
  };

  const getActionLabel = () => {
    const count = files.length;
    const countSuffix = count > 1 ? ` (${count})` : '';
    if (activeTab === 'watermark') return `Watermark & Export${countSuffix}`;
    if (activeTab === 'image-to-pdf') return `Convert to PDF${countSuffix}`;
    if (activeTab === 'filter') return `Apply Filters & Export${countSuffix}`;
    if (activeTab === 'compress') return `Compress${countSuffix}`;
    return `Export${countSuffix}`;
  };

  const handlePrimaryAction = () => {
    if (activeTab === 'watermark') startBatchWatermark();
    else if (activeTab === 'image-to-pdf') startBatchImageToPdf();
    else if (activeTab === 'filter' && activeSettings?.scanEnhanceMode && activeSettings.scanEnhanceMode !== 'none') {
      startBatchScanEnhance();
    }
    else startBatchCompression();
  };

  const shortcutHandlerRef = useRef<(event: KeyboardEvent) => void>(() => {});
  shortcutHandlerRef.current = (event: KeyboardEvent) => {
    if (isEditableShortcutTarget(event.target)) return;
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (mod && activeTab === 'annotate' && files.length > 0 && !processing && results.length === 0) {
      if (key === 'z' && !event.shiftKey && fabricLayerRef.current?.canUndo()) {
        event.preventDefault();
        void fabricLayerRef.current.undo();
        return;
      }
      if (((key === 'z' && event.shiftKey) || key === 'y') && fabricLayerRef.current?.canRedo()) {
        event.preventDefault();
        void fabricLayerRef.current.redo();
        return;
      }
    }
    if (event.key === 'Escape' && files.length > 0 && !processing && results.length === 0) {
      if (cropMode) {
        event.preventDefault();
        setCropMode(false);
        return;
      }
      if (activeTab === 'annotate') {
        const deselected = fabricLayerRef.current?.deselectAll() ?? false;
        if (!deselected && canvasTool !== 'select') {
          setCanvasTool('select');
        }
        return;
      }
    }
    if (
      (event.key === 'Delete' || event.key === 'Backspace') &&
      activeTab === 'annotate' &&
      selectedObjectId &&
      files.length > 0 &&
      !processing &&
      results.length === 0
    ) {
      event.preventDefault();
      fabricLayerRef.current?.deleteById(selectedObjectId);
      return;
    }
    if (mod && event.key === 'Enter' && files.length > 0 && !processing) {
      event.preventDefault();
      handlePrimaryAction();
    } else if (mod && key === 's' && results.length > 0) {
      event.preventDefault();
      downloadAll(results);
    }
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => shortcutHandlerRef.current(event);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // ── Active image info ──────────────────────────────────────────────────────
  const activeFile = activeIndex !== null ? files[activeIndex] : null;
  const activeSettings = activeIndex !== null ? fileSettingsList[activeIndex] : null;

  // Preview CSS filter (live preview for filters and enhance tabs)
  const activeFlipH = activeSettings?.flipH ?? flipH;
  const activeFlipV = activeSettings?.flipV ?? flipV;
  const activeGrayscale = activeSettings?.grayscale ?? grayscale;
  const activeEnhanceMode = activeSettings?.scanEnhanceMode ?? 'none';

  const previewFilter = [
    activeGrayscale ? 'grayscale(100%)' : '',
    activeEnhanceMode === 'smart-contrast'
      ? 'contrast(145%) brightness(104%)'
      : activeEnhanceMode === 'crisp-bw'
      ? 'grayscale(100%) contrast(240%) brightness(98%)'
      : '',
  ].filter(Boolean).join(' ');

  const previewTransform = [
    previewRotation !== 0 ? `rotate(${previewRotation}deg)` : '',
    activeTab !== 'image-to-pdf' && activeFlipH ? 'scaleX(-1)' : '',
    activeTab !== 'image-to-pdf' && activeFlipV ? 'scaleY(-1)' : '',
  ].filter(Boolean).join(' ');



  const naturalW = activeSettings?.origWidth || origWidth || imageDisplaySize.width || 640;
  const naturalH = activeSettings?.origHeight || origHeight || imageDisplaySize.height || 480;
  const fabricBaseScale = Math.min(1, 760 / Math.max(1, naturalW, naturalH));
  const fabricLogicalW = Math.max(1, Math.round(naturalW * fabricBaseScale));
  const fabricLogicalH = Math.max(1, Math.round(naturalH * fabricBaseScale));
  const fabricScaleX = imageDisplaySize.width > 0 ? imageDisplaySize.width / fabricLogicalW : 1;
  const fabricScaleY = imageDisplaySize.height > 0 ? imageDisplaySize.height / fabricLogicalH : 1;

  // ── RENDER ─────────────────────────────────────────────────────────────────
  return (
    <div className={`tool-layout image-tool-layout ${files.length > 0 || processing || results.length > 0 ? 'has-active-session' : 'is-empty-session'}`}>
      <ToolHeader
        title="Images"
        description="Compress, convert, resize, crop, and edit images right in your browser." 
        icon={ImageIcon} 
        onGoHome={() => {
          if (files.length > 0 || results.length > 0 || processing) {
            clearQueue();
          } else {
            onGoHome();
          }
        }} 
        actions={!processing && results.length === 0 ? <ToolModeSwitcher
          label="Image tools"
          activeId="image-optimizer"
          options={[
            { id: 'image-optimizer', label: 'Edit' },
            { id: 'rasterbator', label: 'Poster' },
          ]}
          onSelect={onSelectTool}
        /> : undefined}
      />

      {files.length === 0 && !processing && results.length === 0 && (
        <div className="tool-upload-frame max-w-2xl mx-auto py-10">
          <FileUploader
            accept="image/jpeg,image/png,image/webp,.heic,.heif,image/heic,image/heif"
            multiple={true}
            label="Upload images to process"
            subLabel="Drag & drop JPEG, PNG, WebP, or HEIC images for local batch editing"
            watermarkLabel="IMAGES"
            modeSwitcher={
              <ToolModeSwitcher
                label="Image tools"
                activeId="image-optimizer"
                options={[
                  { id: 'image-optimizer', label: 'Edit' },
                  { id: 'rasterbator', label: 'Poster' },
                ]}
                onSelect={onSelectTool}
              />
            }
            toolTitle="Image Optimizer"
            toolDescription="Batch compress, resize, crop, watermark, strip EXIF tags, or build PDFs from images."
            toolEngine={isTauriDesktop() ? 'Rust Native + Canvas' : 'Canvas + WebAssembly'}
            onFilesSelected={handleFilesSelected}
            maxSizeMB={10240}
          />
        </div>
      )}

      {(files.length > 0 || processing || results.length > 0) && (
        <WorkspaceShell
          className="workspace-shell--embedded"
          title="Images"
          fileName={activeFile?.name || (files.length > 1 ? `${files.length} images` : 'Image workspace')}
          fileMeta={activeFile ? `${formatBytes(activeFile.size)}${activeSettings?.origWidth ? ` · ${activeSettings.origWidth} × ${activeSettings.origHeight}px` : ''}` : `${files.length} files in queue`}
          status={processing ? 'Processing' : results.length > 0 ? 'Export ready' : 'Ready to edit'}
          statusDetail={processing ? `${Math.round(progress)}% · file ${currentFileIndex + 1} of ${files.length}` : activeTab ? `${TABS.find(tab => tab.id === activeTab)?.label || 'Edit'} controls active` : undefined}
          onExit={() => {
            if (files.length > 0 || results.length > 0 || processing) {
              clearQueue();
            } else {
              onGoHome();
            }
          }}
          onUndo={() => {
            if (activeTab === 'annotate') void fabricLayerRef.current?.undo();
            else imageHistory.undo();
          }}
          onRedo={() => {
            if (activeTab === 'annotate') void fabricLayerRef.current?.redo();
            else imageHistory.redo();
          }}
          canUndo={
            activeTab === 'annotate'
              ? Boolean(fabricLayerRef.current?.canUndo())
              : files.length > 0 && !processing && results.length === 0 && imageHistory.canUndo
          }
          canRedo={
            activeTab === 'annotate'
              ? Boolean(fabricLayerRef.current?.canRedo())
              : files.length > 0 && !processing && results.length === 0 && imageHistory.canRedo
          }
          modeSwitcher={!processing && results.length === 0 ? (
            <ToolModeSwitcher
              label="Image tools"
              activeId="image-optimizer"
              options={[
                { id: 'image-optimizer', label: 'Edit' },
                { id: 'rasterbator', label: 'Poster' },
              ]}
              onSelect={onSelectTool}
            />
          ) : undefined}
          ribbonTabs={files.length > 0 && !processing && results.length === 0 ? TABS.map(t => ({
            id: t.id,
            label: t.label,
            content: (
              <ImageSidebarControls
                activeTab={activeTab}
                activeFile={activeFile}
                activeSettings={activeSettings}
                compressionPreset={compressionPreset}
                applyCompressionPreset={applyCompressionPreset}
                removeMetadata={removeMetadata}
                setRemoveMetadata={setRemoveMetadata}
                updateSetting={updateSetting}
                handleWidthChange={handleWidthChange}
                handleHeightChange={handleHeightChange}
                imageRef={imageRef}
                setCropLeftPct={setCropLeftPct}
                setCropTopPct={setCropTopPct}
                setCropWidthPct={setCropWidthPct}
                setCropHeightPct={setCropHeightPct}
                setCropApplied={setCropApplied}
                setCropAspect={setCropAspect}
                measureImage={measureImage}
                displayGrid={displayGrid}
                setDisplayGrid={setDisplayGrid}
                cropMode={cropMode}
                setCropMode={setCropMode}
                applyImmediateCrop={applyImmediateCrop}
                revertImmediateCrop={revertImmediateCrop}
                pdfFilter={pdfFilter}
                setPdfFilter={setPdfFilter}
                pdfOrientation={pdfOrientation}
                setPdfOrientation={setPdfOrientation}
                pdfPageSize={pdfPageSize}
                setPdfPageSize={setPdfPageSize}
                pdfMargin={pdfMargin}
                setPdfMargin={setPdfMargin}
                canvasTool={canvasTool}
                setCanvasTool={setCanvasTool}
                annotationDefaults={annotationDefaults}
                updateAnnotationProp={updateAnnotationProp}
                selectedObject={selectedAnnotationObject}
                canvasObjectCount={canvasObjects.length}
                onAddText={handleAddAnnotationText}
                onRequestOverlayImage={() => overlayImageInputRef.current?.click()}
                onToggleList={(listStyle) => {
                  if (selectedObjectId) fabricLayerRef.current?.toggleListFormat(selectedObjectId, listStyle);
                }}
                onMoveSelectedLayer={(dir) => {
                  if (selectedObjectId) fabricLayerRef.current?.moveLayer(selectedObjectId, dir);
                }}
                onDeleteSelectedObject={() => {
                  if (selectedObjectId) fabricLayerRef.current?.deleteById(selectedObjectId);
                }}
                onClearAllAnnotations={() => fabricLayerRef.current?.clearAll()}
              />
            ),
          })) : undefined}
          activeRibbonTab={activeTab}
          onRibbonTabChange={(id) => {
            setActiveTab(id as TabId);
            if (id !== 'transform') setCropMode(false);
            if (id !== 'annotate') setCanvasTool('select');
          }}
        >
        <div className={`image-workbench image-workbench--ribbon ${results.length > 0 && !processing ? 'is-results' : ''}`}>

          {/* ═══ FULL-WIDTH MAIN CANVAS AREA ═══════════════════════════════════════════ */}
          <div className="image-workbench__main">

            {/* ── Editing state ── */}
            {files.length > 0 && results.length === 0 && (
          <>
            <input ref={addMoreRef} type="file" className="hidden" accept="image/jpeg,image/png,image/webp" multiple onChange={(e) => { handleFilesSelected(Array.from(e.target.files || [])); e.target.value = ''; }} />
            <input ref={overlayImageInputRef} type="file" className="hidden" accept="image/jpeg,image/png,image/webp,image/svg+xml" aria-label="Insert overlay image" onChange={(e) => void handleOverlayImagePicked(e)} />

            {/* Image preview and bottom horizontal queue strip */}
            <div className="image-editor-stage image-editor-stage--ribbon relative">
            <div className="relative flex-1 min-h-0 flex overflow-hidden">
            <div
              ref={previewViewportRef}
              onMouseDown={handleViewportPanStart}
              onDoubleClick={() => {
                if (!cropMode && activeTab !== 'annotate') resetPan();
              }}
              className={`image-preview-viewport workbench-scroll-region flex-1 bg-[var(--bg-color)] relative ${cropMode || activeTab === 'annotate' ? 'cursor-default' : isPanning ? 'cursor-grabbing' : 'cursor-grab'}`}
            >
               {activeIndex !== null && previewUrls[activeIndex] ? (
                <div
                  className="image-preview-stage relative min-w-full min-h-full p-6 flex items-center justify-center overflow-hidden"
                >
                  <div
                    className="image-preview-pan-space"
                    style={
                      panOffset.x !== 0 || panOffset.y !== 0
                        ? { transform: `translate3d(${panOffset.x}px, ${panOffset.y}px, 0)` }
                        : undefined
                    }
                  >
                    <div
                      className="image-preview-zoom-layer"
                      style={
                        {
                          zoom: `${imageZoom}%`,
                          '--inv-zoom': String(100 / Math.max(10, imageZoom)),
                        } as React.CSSProperties
                      }
                    >
                    <div
                      className="image-preview-image-frame relative inline-flex"
                      style={!cropMode && activeTab !== 'image-to-pdf' ? { transform: previewTransform || undefined } : undefined}
                    >
                    {activeTab === 'image-to-pdf' ? (
                      <DocumentFilterPreview
                        key={activeIndex}
                        src={previewUrls[activeIndex]}
                        filter={pdfFilter}
                        transform={previewTransform}
                      />
                    ) : (() => {
                      const previewMedia = activeEnhanceMode === 'halftone' ? (
                        <HalftoneImagePreview
                          key={activeIndex}
                          src={previewUrls[activeIndex]}
                          dotSize={activeSettings?.halftoneDotSize ?? 10}
                          invert={activeSettings?.halftoneInvert ?? false}
                          transform={cropMode ? previewTransform : undefined}
                          clipPath={cropApplied ? `inset(${cropTopPct}% ${100 - cropLeftPct - cropWidthPct}% ${100 - cropTopPct - cropHeightPct}% ${cropLeftPct}%)` : undefined}
                          onLoad={measureImage}
                        />
                      ) : (
                        <img
                          key={activeIndex}
                          ref={imageRef}
                          src={previewUrls[activeIndex]}
                          alt={activeFile?.name ?? 'Preview'}
                          decoding="async"
                          className="max-w-full max-h-[calc(100vh-14rem)] object-contain rounded-lg shadow-2xl select-none"
                          style={{
                            filter: previewFilter || 'none',
                            transform: cropMode ? (previewTransform || undefined) : undefined,
                            clipPath: cropApplied ? `inset(${cropTopPct}% ${100 - cropLeftPct - cropWidthPct}% ${100 - cropTopPct - cropHeightPct}% ${cropLeftPct}%)` : undefined,
                          }}
                          draggable={false}
                          onLoad={measureImage}
                        />
                      );

                      if (activeTab === 'transform' && cropMode && !cropApplied) {
                        return (
                          <ReactCrop
                            crop={{
                              unit: '%',
                              x: cropLeftPct,
                              y: cropTopPct,
                              width: cropWidthPct,
                              height: cropHeightPct,
                            }}
                            aspect={getCropNumericAspect(cropAspect)}
                            ruleOfThirds={displayGrid}
                            keepSelection
                            minWidth={10}
                            minHeight={10}
                            onChange={(_pixelCrop, percentCrop) => {
                              if (!percentCrop.width || !percentCrop.height) return;
                              setCropLeftPct(percentCrop.x);
                              setCropTopPct(percentCrop.y);
                              setCropWidthPct(percentCrop.width);
                              setCropHeightPct(percentCrop.height);
                            }}
                            onComplete={(_pixelCrop, percentCrop) => commitCropPercentages(percentCrop)}
                            className="obsidian-react-crop"
                          >
                            {previewMedia}
                          </ReactCrop>
                        );
                      }

                      return previewMedia;
                    })()}

                    {/* Interactive Fabric Annotation Canvas Overlay (Text, Uploaded Images, Shapes) */}
                    {activeTab !== 'image-to-pdf' && !cropMode && activeFile && (
                      <div
                        className={`absolute top-0 left-0 ${activeTab === 'annotate' && !isSpaceHeld ? 'pointer-events-auto' : 'pointer-events-none'}`}
                        style={{
                          width: imageDisplaySize.width > 0 ? imageDisplaySize.width : fabricLogicalW,
                          height: imageDisplaySize.height > 0 ? imageDisplaySize.height : fabricLogicalH,
                          zIndex: 18,
                        }}
                      >
                        <FabricPdfLayer
                          key={getQueueFileKey(activeFile)}
                          ref={fabricLayerRef}
                          pageIndex={activeIndex ?? 0}
                          width={fabricLogicalW}
                          height={fabricLogicalH}
                          zoomScale={Math.max(0.1, Math.min(fabricScaleX, fabricScaleY))}
                          initialState={annotationStatesRef.current[getQueueFileKey(activeFile)] ?? null}
                          activeTool={activeTab === 'annotate' && !isSpaceHeld ? canvasTool : 'copy-text'}
                          defaults={annotationDefaults}
                          onToolComplete={() => setCanvasTool('select')}
                          onPageActivated={() => undefined}
                          onObjectsChanged={(_idx, list) => {
                            setCanvasObjects(list);
                            if (activeIndex !== null && files[activeIndex]) {
                              annotationStatesRef.current[getQueueFileKey(files[activeIndex])] =
                                fabricLayerRef.current?.exportState() ?? null;
                            }
                          }}
                          onSelectionChanged={(_idx, id) => setSelectedObjectId(id)}
                          onHistoryChanged={() => {
                            setAnnotationHistoryTick(t => t + 1);
                            if (activeIndex !== null && files[activeIndex]) {
                              annotationStatesRef.current[getQueueFileKey(files[activeIndex])] =
                                fabricLayerRef.current?.exportState() ?? null;
                            }
                          }}
                        />
                      </div>
                    )}

                    {/* Live privacy & face blur region preview overlays (movable & resizable) */}
                    {activeSettings?.blurRegions && activeSettings.blurRegions.length > 0 && activeSettings.blurRegions.map((region, idx) => (
                      <div
                        key={region.id}
                        data-no-pan="true"
                        aria-label={`Blur region ${idx + 1}`}
                        onMouseDown={(e) => e.stopPropagation()}
                        onPointerDown={(e) => {
                          if (e.button !== 0) return;
                          e.stopPropagation();
                          e.preventDefault();
                          const parent = e.currentTarget.parentElement;
                          if (!parent) return;
                          const rect = parent.getBoundingClientRect();
                          if (rect.width <= 0 || rect.height <= 0) return;
                          const startX = e.clientX;
                          const startY = e.clientY;
                          const initLeft = region.leftPct;
                          const initTop = region.topPct;
                          const onMove = (me: PointerEvent) => {
                            const dxPct = ((me.clientX - startX) / rect.width) * 100;
                            const dyPct = ((me.clientY - startY) / rect.height) * 100;
                            const nextLeft = Math.max(0, Math.min(100 - region.widthPct, initLeft + dxPct));
                            const nextTop = Math.max(0, Math.min(100 - region.heightPct, initTop + dyPct));
                            updateSetting(
                              'blurRegions',
                              (activeSettings?.blurRegions ?? []).map(r =>
                                r.id === region.id
                                  ? { ...r, leftPct: Number(nextLeft.toFixed(2)), topPct: Number(nextTop.toFixed(2)) }
                                  : r,
                              ),
                            );
                          };
                          const onUp = () => {
                            window.removeEventListener('pointermove', onMove);
                            window.removeEventListener('pointerup', onUp);
                          };
                          window.addEventListener('pointermove', onMove);
                          window.addEventListener('pointerup', onUp);
                        }}
                        className="group absolute pointer-events-auto cursor-move border border-[#2ce583]/85 hover:border-[#2ce583] select-none"
                        style={{
                          left: `${region.leftPct}%`,
                          top: `${region.topPct}%`,
                          width: `${region.widthPct}%`,
                          height: `${region.heightPct}%`,
                          backdropFilter: `blur(${Math.max(4, Math.round(region.strength * 0.7))}px)`,
                          backgroundColor: region.style === 'pixelate' ? 'rgba(16, 185, 129, 0.14)' : 'rgba(255, 255, 255, 0.08)',
                          zIndex: 15,
                        }}
                      >
                        <button
                          type="button"
                          aria-label={`Remove blur region ${idx + 1}`}
                          onPointerDown={e => e.stopPropagation()}
                          onClick={e => {
                            e.stopPropagation();
                            updateSetting(
                              'blurRegions',
                              (activeSettings?.blurRegions ?? []).filter(r => r.id !== region.id),
                            );
                          }}
                          className="opacity-0 group-hover:opacity-100 absolute -top-2.5 -right-2.5 w-5 h-5 bg-[#151615] border border-[#2ce583] text-white text-[10px] font-mono flex items-center justify-center cursor-pointer hover:bg-[#ff4d4d] hover:border-[#ff4d4d] transition-opacity origin-top-right"
                          style={{ transform: 'scale(var(--inv-zoom, 1))' }}
                        >
                          ×
                        </button>
                        <div
                          role="presentation"
                          data-no-pan="true"
                          onMouseDown={e => e.stopPropagation()}
                          onPointerDown={(e) => {
                            if (e.button !== 0) return;
                            e.stopPropagation();
                            e.preventDefault();
                            const box = e.currentTarget.parentElement;
                            const parent = box?.parentElement;
                            if (!parent) return;
                            const rect = parent.getBoundingClientRect();
                            if (rect.width <= 0 || rect.height <= 0) return;
                            const startX = e.clientX;
                            const startY = e.clientY;
                            const initW = region.widthPct;
                            const initH = region.heightPct;
                            const onMove = (me: PointerEvent) => {
                              const dxPct = ((me.clientX - startX) / rect.width) * 100;
                              const dyPct = ((me.clientY - startY) / rect.height) * 100;
                              const nextW = Math.max(4, Math.min(100 - region.leftPct, initW + dxPct));
                              const nextH = Math.max(4, Math.min(100 - region.topPct, initH + dyPct));
                              updateSetting(
                                'blurRegions',
                                (activeSettings?.blurRegions ?? []).map(r =>
                                  r.id === region.id
                                    ? { ...r, widthPct: Number(nextW.toFixed(2)), heightPct: Number(nextH.toFixed(2)) }
                                    : r,
                                ),
                              );
                            };
                            const onUp = () => {
                              window.removeEventListener('pointermove', onMove);
                              window.removeEventListener('pointerup', onUp);
                            };
                            window.addEventListener('pointermove', onMove);
                            window.addEventListener('pointerup', onUp);
                          }}
                          className="absolute -bottom-1.5 -right-1.5 w-3 h-3 bg-white border border-[#151615] cursor-nwse-resize origin-bottom-right"
                          style={{ transform: 'scale(var(--inv-zoom, 1))' }}
                        />
                      </div>
                    ))}

                    {/* Live Watermark Overlay Preview */}
                    {activeTab === 'watermark' && (activeSettings?.watermarkText || '') && (
                      (activeSettings?.watermarkPosition ?? 'center') === 'pattern' ? (
                        <div
                          className="absolute inset-0 pointer-events-none overflow-hidden select-none z-20 flex items-center justify-center"
                          style={{ opacity: activeSettings?.watermarkOpacity ?? 0.4 }}
                        >
                          <div
                            className="w-[220%] h-[220%] flex flex-wrap content-center justify-center gap-x-20 gap-y-14 shrink-0 select-none"
                            style={{
                              transform: `rotate(${activeSettings?.watermarkRotation ?? -30}deg)`,
                              color: activeSettings?.watermarkColor ?? '#ffffff',
                              fontSize: `${Math.max(12, Math.min(36, (activeSettings?.watermarkFontSize ?? 48) * (imageZoom / 100) * 0.75))}px`,
                              fontWeight: 800,
                              textShadow: '0 2px 8px rgba(0,0,0,0.85)',
                              letterSpacing: '0.04em',
                            }}
                          >
                            {Array.from({ length: 48 }).map((_, pIdx) => (
                              <span key={pIdx} className="whitespace-nowrap select-none">
                                {activeSettings?.watermarkText}
                              </span>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <div 
                          className="absolute inset-0 pointer-events-none flex z-20 overflow-hidden"
                          style={{
                            justifyContent:
                              (activeSettings?.watermarkPosition ?? 'center') === 'top-left' || (activeSettings?.watermarkPosition ?? 'center') === 'bottom-left'
                                ? 'flex-start'
                                : (activeSettings?.watermarkPosition ?? 'center') === 'top-right' || (activeSettings?.watermarkPosition ?? 'center') === 'bottom-right'
                                ? 'flex-end'
                                : 'center',
                            alignItems:
                              (activeSettings?.watermarkPosition ?? 'center') === 'top-left' || (activeSettings?.watermarkPosition ?? 'center') === 'top-right'
                                ? 'flex-start'
                                : (activeSettings?.watermarkPosition ?? 'center') === 'bottom-left' || (activeSettings?.watermarkPosition ?? 'center') === 'bottom-right'
                                ? 'flex-end'
                                : 'center',
                            padding: '1.75rem',
                          }}
                        >
                          <div
                            style={{
                              opacity: activeSettings?.watermarkOpacity ?? 0.4,
                              transform: `rotate(${activeSettings?.watermarkRotation ?? 0}deg)`,
                              fontSize: `${Math.max(14, Math.min(64, (activeSettings?.watermarkFontSize ?? 48) * (imageZoom / 100)))}px`,
                              color: activeSettings?.watermarkColor ?? '#ffffff',
                              fontWeight: 800,
                              textShadow: '0 2px 10px rgba(0,0,0,0.85)',
                              userSelect: 'none',
                              letterSpacing: '0.04em',
                              textAlign: 'center',
                            }}
                          >
                            {activeSettings?.watermarkText}
                          </div>
                        </div>
                      )
                    )}
                    </div>
                  </div>
                  </div>
                </div>
              ) : (
                <div className="text-center space-y-3 text-zinc-700">
                  <ImageIcon className="w-16 h-16 mx-auto opacity-30" />
                  <p className="text-sm">Select an image from the queue</p>
                </div>
              )}

            </div>
              {/* Floating Zoom Capsule Locked at Bottom-Right of Non-Scrolling Stage */}
              <div className="workspace-floating-zoom">
                <WorkspaceZoomControls
                  value={imageZoom}
                  onChange={setImageZoom}
                  onReset={resetPan}
                  onFitScreen={() => {
                    resetPan();
                    setImageZoom(100);
                  }}
                  onFitWidth={() => {
                    const vp = previewViewportRef.current;
                    const dispW = imageDisplaySize.width || 0;
                    if (!vp || dispW <= 0) return;
                    resetPan();
                    const fitPct = Math.round(((Math.max(120, vp.clientWidth - 48)) / dispW) * 100);
                    setImageZoom(Math.max(10, Math.min(1600, fitPct)));
                  }}
                />
              </div>
            </div>

            {/* Bottom Horizontal Queue & Export Commit Strip */}
            <footer className="workspace-bottom-strip" aria-label={`${files.length} image${files.length === 1 ? '' : 's'} in queue`}>
              <div className="workspace-bottom-strip__queue">
                <div className="image-queue-rail__header">Queue <b>{files.length}</b></div>
                <button
                  type="button"
                  onClick={() => addMoreRef.current?.click()}
                  title="Add images to queue"
                  aria-label="Add images to queue"
                  className="image-queue-strip__add"
                >
                  <Plus aria-hidden="true" />
                </button>
                {files.length > 1 && (
                  <HoldButton
                    size="sm"
                    radius={0}
                    holdTime={380}
                    resetAfter={240}
                    backgroundColor="#151615"
                    fillColor="#ff4d4d"
                    textColor="#a1a1aa"
                    fillTextColor="#ffffff"
                    doneLabel="Cleared"
                    onHold={clearQueue}
                    aria-label="Clear all queued images"
                    title="Hold to clear all"
                    className="!h-7 !px-2 text-[10px] font-mono font-semibold border border-[var(--hw-border)] shrink-0"
                  >
                    Clear all
                  </HoldButton>
                )}
                <div className="image-queue-strip image-queue-strip--horizontal" role="list">
                  {files.map((queuedFile, idx) => {
                    const canDragQueue = files.length > 1;
                    const isDragging = draggedQueueIndex === idx;
                    const isDragOver = dragOverQueueIndex === idx && draggedQueueIndex !== idx;
                    return (
                      <div
                        key={getQueueFileKey(queuedFile)}
                        className={`image-queue-strip__item ${isDragging ? 'is-dragging' : ''} ${isDragOver ? 'is-drag-over' : ''}`}
                        role="listitem"
                        draggable={canDragQueue}
                        onDragStart={(event) => {
                          if (!canDragQueue) return;
                          draggedQueueIndexRef.current = idx;
                          setDraggedQueueIndex(idx);
                          event.dataTransfer.effectAllowed = 'move';
                          event.dataTransfer.setData('text/plain', String(idx));
                        }}
                        onDragEnter={(event) => {
                          if (!canDragQueue) return;
                          event.preventDefault();
                          if (dragOverQueueIndex !== idx) {
                            setDragOverQueueIndex(idx);
                          }
                        }}
                        onDragOver={(event) => {
                          if (!canDragQueue) return;
                          event.preventDefault();
                          event.dataTransfer.dropEffect = 'move';
                          if (dragOverQueueIndex !== idx) {
                            setDragOverQueueIndex(idx);
                          }
                        }}
                        onDragLeave={(event) => {
                          if (event.currentTarget.contains(event.relatedTarget as Node)) return;
                          if (dragOverQueueIndex === idx) {
                            setDragOverQueueIndex(null);
                          }
                        }}
                        onDrop={(event) => {
                          if (!canDragQueue) return;
                          event.preventDefault();
                          const rawFrom = event.dataTransfer.getData('text/plain');
                          const parsedFrom = rawFrom !== '' ? Number.parseInt(rawFrom, 10) : NaN;
                          const from = draggedQueueIndexRef.current ?? (Number.isInteger(parsedFrom) ? parsedFrom : null);
                          if (from !== null && from !== idx) {
                            reorderQueue(from, idx);
                          }
                          draggedQueueIndexRef.current = null;
                          setDraggedQueueIndex(null);
                          setDragOverQueueIndex(null);
                        }}
                        onDragEnd={() => {
                          draggedQueueIndexRef.current = null;
                          setDraggedQueueIndex(null);
                          setDragOverQueueIndex(null);
                        }}
                        title={canDragQueue ? 'Drag to reorder queue' : undefined}
                      >
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={() => selectActiveFile(idx)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              selectActiveFile(idx);
                            }
                          }}
                          title={`Image ${idx + 1}: ${queuedFile.name}${canDragQueue ? ' · Drag to reorder' : ''}`}
                          aria-label={`Select image ${idx + 1}: ${queuedFile.name}`}
                          aria-current={activeIndex === idx ? 'true' : undefined}
                          className={`image-queue-strip__thumb ${activeIndex === idx ? 'is-active' : ''}`}
                        >
                          {previewUrls[idx] ? (
                            <img src={previewUrls[idx]} alt="" draggable={false} className="pointer-events-none select-none" />
                          ) : (
                            <ImageIcon className="pointer-events-none" aria-hidden="true" />
                          )}
                          <span className="image-queue-strip__index pointer-events-none select-none" aria-hidden="true">{idx + 1}</span>
                        </div>
                        <span
                          className="contents"
                          draggable={false}
                          onMouseDown={(event) => event.stopPropagation()}
                          onDragStart={(event) => event.preventDefault()}
                        >
                          <HoldButton
                            size="sm"
                            radius={0}
                            holdTime={380}
                            resetAfter={250}
                            backgroundColor="#181918"
                            fillColor="#ff4d4d"
                            textColor="#e4e4e7"
                            fillTextColor="#ffffff"
                            icon={<X className="w-3 h-3" aria-hidden="true" />}
                            doneIcon={<X className="w-3 h-3" aria-hidden="true" />}
                            doneLabel={null}
                            onHold={() => removeFile(idx)}
                            title={`Hold to remove ${queuedFile.name}`}
                            aria-label={`Remove ${queuedFile.name} from queue`}
                            className="image-queue-strip__remove !px-0"
                          >
                            {null}
                          </HoldButton>
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="workspace-bottom-strip__actions">
                {files.length > 1 && (
                  <div className="ctb-toggle">
                    <SquishSwitch
                      checked={sameForAll}
                      onChange={toggleSameForAll}
                      ariaLabel={`Apply to all (${files.length})`}
                      width={36}
                      height={18}
                      radius={9}
                      trackColor="#27272a"
                      trackOnColor="#f5f5f5"
                      thumbColor="#71717a"
                      thumbOnColor="#151615"
                    />
                    <span>Apply to all ({files.length})</span>
                  </div>
                )}
                <SlideCommit
                  label={getActionLabel()}
                  doneLabel="Processing..."
                  processing={processing}
                  processingProgress={batchProgress}
                  processingLabel="image"
                  processingDetail="Optimizing queue..."
                  onConfirm={handlePrimaryAction}
                  trackColor="#141514"
                  handleColor="#ececed"
                  successColor="#2ce583"
                  width={216}
                  height={36}
                  radius={0}
                  className="font-mono text-xs shrink-0"
                />
              </div>
            </footer>
            </div>
          </>
        )}

        {/* ── Results state ── */}
        {results.length > 0 && !processing && (
          activeTab === 'image-to-pdf' ? (
            <div className="pdf-export-result-wrap">
              <AnimatedContent distance={14} direction="vertical" duration={0.28} ease="power2.out" trigger="mount" animateOpacity>
              <section className="pdf-export-result w-full max-w-xl p-8 text-center space-y-5">
                <span className="pdf-export-result__success-icon"><FileCheck2 aria-hidden="true" /></span>
                <div><h2 className="text-xl font-bold text-white">PDF created</h2><p className="mt-1 text-sm text-zinc-400">{files.length} {files.length === 1 ? 'image' : 'images'} exported as ordered PDF pages.</p></div>
                <div className="pdf-export-result__file flex items-center justify-between gap-4 p-4 text-left">
                  <div className="min-w-0"><strong className="block truncate text-sm text-white">{results[0].name}</strong><span className="text-xs text-zinc-400">{formatBytes(results[0].newSize)} · {files.length} {files.length === 1 ? 'page' : 'pages'}</span></div>
                  <button
                    type="button"
                    className="pdf-export-result__primary inline-flex items-center gap-2 px-4 text-xs font-bold cursor-pointer"
                    onClick={() => downloadResult(results[0])}
                  >
                    <Download className="w-4 h-4" aria-hidden="true" />
                    Download PDF
                  </button>
                </div>
              </section>
              </AnimatedContent>
            </div>
          ) : <ImageBatchResults
            results={results}
            files={files}
            previewUrls={previewUrls}
            failedFileIndexes={failedFileIndexes}
            onRetryFailed={(indexes) => startBatchCompression(indexes)}
          />
        )}
      </div>
    </div>
    </WorkspaceShell>
  )}
</div>
  );
};
