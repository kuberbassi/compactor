import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import {
  AlertTriangle,
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Bold,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  Copy,
  Eye,
  EyeOff,
  FileText,
  Highlighter,
  ImagePlus,
  Italic,
  Layers,
  List,
  ListOrdered,
  Minus,
  MousePointer,
  MousePointerClick,
  RefreshCw,
  Shield,
  Signature,
  Square,
  Stamp,
  Strikethrough,
  Trash2,
  Type,
  Underline,
} from 'lucide-react';
import HoldButton from '../../components/HoldButton';
import ScrubField from '../../components/ScrubField';
import SlideCommit from '../../components/SlideCommit';
import { ErrorBanner } from '../../components/Common/ErrorBanner';
import { ExportNotice } from '../../components/Common/ExportNotice';
import { notifyExportSuccess } from '../../components/Common/ExportToastHost';
import { ToolModeSwitcher } from '../../components/Common/ToolModeSwitcher';
import { WorkspaceShell, type WorkspaceRibbonTab } from '../../components/Workspace/WorkspaceShell';
import { WorkspaceZoomControls } from '../../components/Workspace/WorkspaceControls';
import { ColorPopoverButton } from '../../components/Workspace/ColorPopoverButton';
import GlideSelect from '../../components/GlideSelect';
import { WarmTooltip, WarmTooltipGroup } from '../../components/WarmTooltip';
import type { TextContent } from 'pdfjs-dist/types/src/display/api';
import type { PageViewport } from 'pdfjs-dist/types/src/display/page_viewport';
import {
  FabricPdfLayer,
  type FabricPdfLayerHandle,
  type PdfCanvasObjectSummary,
  type PdfCanvasTool,
  type PdfObjectType,
  type PdfStyleDefaults,
} from './components/FabricPdfLayer';
import type { FabricSerializedState } from '../../utils/fabricRender';
import { useActionHistory } from '../../hooks/useActionHistory';
import { SelectablePdfTextLayer } from './components/SelectablePdfTextLayer';
import {
  getClosestPageIndex,
  getTargetPageIndexes,
  getWatermarkPatternPositions,
  PDF_EDITOR_PREFERENCES_KEY,
  readPdfEditorPreferences,
  togglePageEffect,
  type PdfEditorPreferences,
} from '../../utils/pdfEditor';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker;

const STAMP_PRESETS = [
  { label: 'APPROVED', color: '#16a34a', bg: 'rgba(22, 163, 74, 0.1)' },
  { label: 'CONFIDENTIAL', color: '#dc2626', bg: 'rgba(220, 38, 38, 0.1)' },
  { label: 'FINAL DRAFT', color: '#2563eb', bg: 'rgba(37, 99, 235, 0.1)' },
  { label: 'CANCELLED', color: '#991b1b', bg: 'rgba(153, 27, 27, 0.1)' },
  { label: 'COMPLETED', color: '#059669', bg: 'rgba(5, 150, 105, 0.1)' },
  { label: 'VOID', color: '#d97706', bg: 'rgba(217, 119, 6, 0.1)' },
];

interface PdfEditorProps {
  file: File;
  mode?: 'edit' | 'redact';
  onGoHome?: () => void;
  onSaveSuccess?: () => void;
  onSelectTool?: (toolId: string) => void;
}

interface PdfDocHistorySnapshot {
  pages: Record<number, FabricSerializedState | null>;
  watermarkPages: number[];
  patternWatermarkPages: number[];
  watermarkText: string;
  watermarkOpacity: number;
  watermarkRotation: number;
  watermarkDensity: number;
  watermarkFontSize: number;
  watermarkColor: string;
  patternWatermarkText: string;
  patternWatermarkOpacity: number;
  patternWatermarkRotation: number;
  patternWatermarkFontSize: number;
  patternWatermarkColor: string;
}

export const PdfEditor: React.FC<PdfEditorProps> = ({
  file,
  mode = 'edit',
  onGoHome,
  onSaveSuccess,
  onSelectTool,
}) => {
  const savedPreferences = useMemo(readPdfEditorPreferences, []);

  // PDF document pages state
  const [numPages, setNumPages] = useState<number>(1);
  const [currentPage, setCurrentPage] = useState<number>(0);
  const [pageImages, setPageImages] = useState<string[]>([]);
  const [pageDimensions, setPageDimensions] = useState<{ width: number; height: number }[]>([]);
  const [pageTextContents, setPageTextContents] = useState<TextContent[]>([]);
  const [pageViewports, setPageViewports] = useState<PageViewport[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [exportedFileName, setExportedFileName] = useState<string | null>(null);

  // Canvas workspace & Ribbon UI state
  const [activeRibbonTab, setActiveRibbonTab] = useState<string>(mode === 'redact' ? 'redact' : 'edit');
  const [activeTool, setActiveTool] = useState<PdfCanvasTool>(mode === 'redact' ? 'redact' : 'select');
  const [zoom, setZoom] = useState<number>(savedPreferences.zoom ?? 85);
  const [showLayersDrawer, setShowLayersDrawer] = useState<boolean>(true);
  const [layerFilter, setLayerFilter] = useState<'all' | 'current'>('all');
  const [showRemoveAllConfirm, setShowRemoveAllConfirm] = useState<boolean>(false);
  const [showNoAnnotsWarning, setShowNoAnnotsWarning] = useState<boolean>(false);
  const [isSpaceHeld, setIsSpaceHeld] = useState<boolean>(false);
  const [isPanning, setIsPanning] = useState<boolean>(false);

  // Copy-text feedback
  const [selectedPdfText, setSelectedPdfText] = useState<string>('');
  const [copiedNotice, setCopiedNotice] = useState<boolean>(false);

  // Fabric per-page refs & state projection
  const fabricRefs = useRef<Array<FabricPdfLayerHandle | null>>([]);
  const [objectsByPage, setObjectsByPage] = useState<Record<number, PdfCanvasObjectSummary[]>>({});
  const [selectedPageIdx, setSelectedPageIdx] = useState<number | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [historyTick, setHistoryTick] = useState<number>(0);
  const isRestoringHistoryRef = useRef<boolean>(false);

  // Scope & Watermark state
  const [elementScope, setElementScope] = useState<'current' | 'all'>(savedPreferences.elementScope ?? 'current');
  const [watermarkPages, setWatermarkPages] = useState<number[]>([]);
  const [patternWatermarkPages, setPatternWatermarkPages] = useState<number[]>([]);
  const [watermarkText, setWatermarkText] = useState(savedPreferences.watermarkText ?? 'CONFIDENTIAL');
  const [watermarkOpacity, setWatermarkOpacity] = useState(savedPreferences.watermarkOpacity ?? 18);
  const [watermarkRotation, setWatermarkRotation] = useState(savedPreferences.watermarkRotation ?? -30);
  const [watermarkDensity, setWatermarkDensity] = useState(savedPreferences.watermarkDensity ?? 3);
  const [watermarkFontSize, setWatermarkFontSize] = useState(savedPreferences.watermarkFontSize ?? 48);
  const [watermarkColor, setWatermarkColor] = useState(savedPreferences.watermarkColor ?? '#dc2626');
  const [patternWatermarkText, setPatternWatermarkText] = useState(savedPreferences.patternWatermarkText ?? 'CONFIDENTIAL');
  const [patternWatermarkOpacity, setPatternWatermarkOpacity] = useState(savedPreferences.patternWatermarkOpacity ?? 18);
  const [patternWatermarkRotation, setPatternWatermarkRotation] = useState(savedPreferences.patternWatermarkRotation ?? -30);
  const [patternWatermarkFontSize, setPatternWatermarkFontSize] = useState(savedPreferences.patternWatermarkFontSize ?? 11);
  const [patternWatermarkColor, setPatternWatermarkColor] = useState(savedPreferences.patternWatermarkColor ?? '#dc2626');

  // Default styles for newly inserted objects
  const [strokeColor, setStrokeColor] = useState<string>(savedPreferences.strokeColor ?? (mode === 'redact' ? '#000000' : '#ef4444'));
  const [fillColor, setFillColor] = useState<string>(savedPreferences.fillColor ?? (mode === 'redact' ? '#000000' : 'transparent'));
  const [strokeWidth, setStrokeWidth] = useState<number>(savedPreferences.strokeWidth ?? (mode === 'redact' ? 0 : 2));
  const [borderRadius, setBorderRadius] = useState<number>(0);
  const [opacity, setOpacity] = useState<number>(savedPreferences.opacity ?? 1);
  const [rotation, setRotation] = useState<number>(savedPreferences.rotation ?? 0);
  const [fontSize, setFontSize] = useState<number>(savedPreferences.fontSize ?? 18);
  const [textColor, setTextColor] = useState<string>(savedPreferences.textColor ?? '#111827');
  const [fontFamily, setFontFamily] = useState<string>(savedPreferences.fontFamily ?? 'sans-serif');
  const [textAlign, setTextAlign] = useState<'left' | 'center' | 'right' | 'justify'>(savedPreferences.textAlign ?? 'left');
  const [lineHeight, setLineHeight] = useState<number>(savedPreferences.lineHeight ?? 1.2);
  const [letterSpacing, setLetterSpacing] = useState<number>(savedPreferences.letterSpacing ?? 0);
  const [isBold, setIsBold] = useState<boolean>(savedPreferences.isBold ?? false);
  const [isItalic, setIsItalic] = useState<boolean>(savedPreferences.isItalic ?? false);
  const [isUnderline, setIsUnderline] = useState<boolean>(savedPreferences.isUnderline ?? false);
  const [isStrikethrough, setIsStrikethrough] = useState<boolean>(savedPreferences.isStrikethrough ?? false);
  const [redactText, setRedactText] = useState<string>(savedPreferences.redactText ?? '[REDACTED]');
  const [redactStyle, setRedactStyle] = useState<'blackout' | 'whiteout' | 'custom-text'>(savedPreferences.redactStyle ?? 'blackout');
  const [redactColor, setRedactColor] = useState<string>(savedPreferences.redactColor ?? '#000000');
  const [signatureStyle, setSignatureStyle] = useState<'executive' | 'minimal' | 'seal'>(savedPreferences.signatureStyle ?? 'executive');
  const [signatureName, setSignatureName] = useState<string>(savedPreferences.signatureName ?? 'Authorized Signer');
  const [signatureColor, setSignatureColor] = useState<string>(savedPreferences.signatureColor ?? '#0f172a');
  const [signatureMenuOpen, setSignatureMenuOpen] = useState<boolean>(false);
  const [signatureMenuCoords, setSignatureMenuCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  const signatureTriggerRef = useRef<HTMLButtonElement>(null);
  const signaturePopoverRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const imageUploadRef = useRef<HTMLInputElement>(null);
  const sourcePdfBytesRef = useRef<ArrayBuffer | null>(null);
  const pageObjectUrlsRef = useRef<string[]>([]);
  const pdfDocRef = useRef<Awaited<ReturnType<typeof pdfjsLib.getDocument>['promise']> | null>(null);
  const pdfPagesRef = useRef<Awaited<ReturnType<Awaited<ReturnType<typeof pdfjsLib.getDocument>['promise']>['getPage']>>[]>([]);
  const renderedPagesRef = useRef<Set<number>>(new Set());
  const inFlightPagesRef = useRef<Set<number>>(new Set());
  const isMountedPdfRef = useRef(true);
  const pendingZoomAnchorRef = useRef<{
    cursorX: number;
    cursorY: number;
    clientX: number;
    clientY: number;
    ratio: number;
  } | null>(null);

  useLayoutEffect(() => {
    if (!signatureMenuOpen || !signatureTriggerRef.current) return;
    const updatePosition = () => {
      const rect = signatureTriggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const menuW = 260;
      const menuH = 260;
      const left = Math.max(8, Math.min(window.innerWidth - menuW - 8, rect.left));
      const top =
        rect.bottom + menuH + 8 <= window.innerHeight
          ? rect.bottom + 6
          : Math.max(8, rect.top - menuH - 6);
      setSignatureMenuCoords({ top, left });
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [signatureMenuOpen]);

  useEffect(() => {
    if (!signatureMenuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (signatureTriggerRef.current?.contains(target) || signaturePopoverRef.current?.contains(target)) {
        return;
      }
      setSignatureMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSignatureMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [signatureMenuOpen]);

  useEffect(() => {
    if (mode === 'redact') {
      setActiveRibbonTab('redact');
      setActiveTool('redact');
    } else {
      setActiveTool('select');
    }
  }, [mode]);

  useEffect(() => {
    const preferences: PdfEditorPreferences = {
      zoom,
      elementScope,
      strokeColor,
      fillColor,
      strokeWidth,
      opacity,
      rotation,
      fontSize,
      textColor,
      fontFamily,
      textAlign,
      lineHeight,
      letterSpacing,
      isBold,
      isItalic,
      isUnderline,
      isStrikethrough,
      redactText,
      redactStyle,
      redactColor,
      signatureStyle,
      signatureName,
      signatureColor,
      watermarkText,
      watermarkOpacity,
      watermarkRotation,
      watermarkDensity,
      watermarkFontSize,
      watermarkColor,
      patternWatermarkText,
      patternWatermarkOpacity,
      patternWatermarkRotation,
      patternWatermarkFontSize,
      patternWatermarkColor,
    };
    try {
      window.localStorage.setItem(PDF_EDITOR_PREFERENCES_KEY, JSON.stringify(preferences));
    } catch {
      // Ignore storage blocks cleanly
    }
  }, [
    elementScope, fillColor, fontFamily, fontSize, isBold, isItalic, isStrikethrough, isUnderline, letterSpacing, lineHeight, opacity,
    patternWatermarkColor, patternWatermarkFontSize, patternWatermarkOpacity,
    patternWatermarkRotation, patternWatermarkText, redactColor, redactStyle, redactText,
    rotation, signatureColor, signatureName, signatureStyle, strokeColor, strokeWidth, textAlign, textColor, watermarkColor,
    watermarkDensity, watermarkFontSize, watermarkOpacity, watermarkRotation,
    watermarkText, zoom,
  ]);

  const styleDefaults: PdfStyleDefaults = useMemo(
    () => ({
      strokeColor,
      fillColor,
      strokeWidth,
      opacity,
      fontSize,
      textColor,
      fontFamily,
      textAlign,
      lineHeight,
      letterSpacing,
      isBold,
      isItalic,
      isUnderline,
      isStrikethrough,
      redactStyle,
      redactText,
      redactColor,
      signatureStyle,
      signatureName,
      signatureColor,
    }),
    [
      strokeColor, fillColor, strokeWidth, opacity, fontSize, textColor,
      fontFamily, textAlign, lineHeight, letterSpacing, isBold, isItalic, isUnderline, isStrikethrough,
      redactColor, redactStyle, redactText, signatureColor, signatureName, signatureStyle,
    ],
  );

  // Derived object collection & active selection
  const allObjects = useMemo(() => {
    const list: PdfCanvasObjectSummary[] = [];
    for (let i = 0; i < numPages; i++) {
      const items = objectsByPage[i];
      if (items?.length) list.push(...items);
    }
    return list;
  }, [numPages, objectsByPage]);

  const hasDocumentChanges = allObjects.length > 0 || watermarkPages.length > 0 || patternWatermarkPages.length > 0;

  const selectedSummary = useMemo(() => {
    if (!selectedId) return null;
    if (selectedPageIdx !== null && objectsByPage[selectedPageIdx]) {
      const hit = objectsByPage[selectedPageIdx].find(item => item.id === selectedId);
      if (hit) return hit;
    }
    return allObjects.find(item => item.id === selectedId) ?? null;
  }, [allObjects, objectsByPage, selectedId, selectedPageIdx]);

  // Render PDF pages to print-sharp local ObjectURLs + extract selectable text layer
  useEffect(() => {
    let isMounted = true;
    isMountedPdfRef.current = true;
    let loadingTask: ReturnType<typeof pdfjsLib.getDocument> | null = null;
    const renderedSet = renderedPagesRef.current;
    const inFlightSet = inFlightPagesRef.current;
    sourcePdfBytesRef.current = null;
    pdfDocRef.current = null;
    pdfPagesRef.current = [];
    renderedSet.clear();
    inFlightSet.clear();
    for (const prevUrl of pageObjectUrlsRef.current) {
      URL.revokeObjectURL(prevUrl);
    }
    pageObjectUrlsRef.current = [];

    const canvasToPreviewSrc = async (canvas: HTMLCanvasElement): Promise<string> => {
      if (typeof canvas.toBlob === 'function') {
        const blob = await new Promise<Blob | null>(resolve => {
          let settled = false;
          const finish = (value: Blob | null) => {
            if (settled) return;
            settled = true;
            window.clearTimeout(fallbackTimer);
            resolve(value);
          };
          const fallbackTimer = window.setTimeout(() => finish(null), 1500);
          try {
            canvas.toBlob(result => finish(result), 'image/webp', 0.92);
          } catch {
            finish(null);
          }
        });
        if (blob) {
          const url = URL.createObjectURL(blob);
          if (!isMounted) {
            URL.revokeObjectURL(url);
            return '';
          }
          pageObjectUrlsRef.current.push(url);
          return url;
        }
      }
      return canvas.toDataURL('image/png');
    };

    const loadPdf = async () => {
      setLoading(true);
      setErrorMessage(null);
      setObjectsByPage({});
      setSelectedId(null);
      setSelectedPageIdx(null);
      setPageTextContents([]);
      setPageViewports([]);

      try {
        const arrayBuffer = await file.arrayBuffer();
        if (!isMounted) return;
        sourcePdfBytesRef.current = arrayBuffer.slice(0);
        loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer.slice(0)), verbosity: 0 });
        const pdf = await loadingTask.promise;
        if (!isMounted) return;
        pdfDocRef.current = pdf;

        setNumPages(pdf.numPages);
        const imgs: string[] = Array.from({ length: pdf.numPages }, () => '');
        const dims: { width: number; height: number }[] = [];
        const textContents: TextContent[] = [];
        const viewports: PageViewport[] = [];
        const pages: Awaited<ReturnType<typeof pdf.getPage>>[] = [];
        const targetHiResScale = Math.max(1.8, Math.min(2.5, 1.35 * (window.devicePixelRatio || 1.25)));

        // Fast metadata pass so document dimensions & scroll bounds stabilize immediately
        for (let i = 1; i <= pdf.numPages; i++) {
          const page = await pdf.getPage(i);
          if (!isMounted) return;
          const displayViewport = page.getViewport({ scale: 1.6 });
          pages.push(page);
          dims.push({ width: displayViewport.width, height: displayViewport.height });
          viewports.push(displayViewport);
          textContents.push({ items: [], styles: {}, lang: null } as TextContent);
        }
        pdfPagesRef.current = pages;

        const renderSinglePage = async (pageIdx: number) => {
          const page = pages[pageIdx];
          const baseVp = page.getViewport({ scale: 1 });
          const safeHiResScale = Math.min(
            targetHiResScale,
            2400 / Math.max(1, baseVp.width, baseVp.height),
          );
          const renderViewport = page.getViewport({ scale: safeHiResScale });
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.floor(renderViewport.width));
          canvas.height = Math.max(1, Math.floor(renderViewport.height));
          const ctx = canvas.getContext('2d', { alpha: false });
          if (ctx) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            await (page.render as any)({ canvasContext: ctx, viewport: renderViewport, canvas }).promise;
          }
          if (!isMounted) {
            canvas.width = 0;
            canvas.height = 0;
            return null;
          }
          const imgUrl = await canvasToPreviewSrc(canvas);
          canvas.width = 0;
          canvas.height = 0;
          const textContent = await page.getTextContent({ includeMarkedContent: true }).catch(() => ({
            items: [],
            styles: {},
            lang: null,
          }));
          return { imgUrl, textContent };
        };

        // Render Page 1 immediately and unlock editor interactivity without blocking on pages 2..N
        if (pdf.numPages >= 1) {
          const first = await renderSinglePage(0);
          if (!isMounted || !first) return;
          imgs[0] = first.imgUrl;
          textContents[0] = first.textContent;
          renderedPagesRef.current.add(0);
        }

        if (isMounted) {
          setPageImages([...imgs]);
          setPageDimensions(dims);
          setPageViewports(viewports);
          setPageTextContents([...textContents]);
          setWatermarkPages([]);
          setPatternWatermarkPages([]);
          docHistoryResetRef.current();
          setCurrentPage(0);
          setLoading(false);
        }
      } catch (err) {
        console.error('Failed to load PDF pages for editor:', err);
        if (isMounted) {
          setErrorMessage('Could not load the PDF document for editing. The file may be corrupted or encrypted.');
          setLoading(false);
        }
      }
    };

    void loadPdf();

    return () => {
      isMounted = false;
      isMountedPdfRef.current = false;
      pdfPagesRef.current = [];
      pdfDocRef.current = null;
      renderedSet.clear();
      inFlightSet.clear();
      for (const prevUrl of pageObjectUrlsRef.current) {
        URL.revokeObjectURL(prevUrl);
      }
      pageObjectUrlsRef.current = [];
      void loadingTask?.destroy();
    };
  }, [file]);

  // On-demand viewport-window rendering around currentPage (zero eager all-page background spin)
  useEffect(() => {
    const pages = pdfPagesRef.current;
    if (loading || pages.length <= 1) return;
    let cancelled = false;
    const targetIndices = [currentPage - 1, currentPage, currentPage + 1, currentPage + 2]
      .filter(i => i >= 0 && i < pages.length && !renderedPagesRef.current.has(i) && !inFlightPagesRef.current.has(i));
    if (targetIndices.length === 0) return;

    const targetHiResScale = Math.max(1.8, Math.min(2.5, 1.35 * (window.devicePixelRatio || 1.25)));

    const renderWindow = async () => {
      for (const pageIdx of targetIndices) {
        if (cancelled || !isMountedPdfRef.current) return;
        const page = pdfPagesRef.current[pageIdx];
        if (!page || renderedPagesRef.current.has(pageIdx) || inFlightPagesRef.current.has(pageIdx)) continue;
        inFlightPagesRef.current.add(pageIdx);
        await new Promise<void>(resolve => window.setTimeout(resolve, 0));
        if (cancelled || !isMountedPdfRef.current) {
          inFlightPagesRef.current.delete(pageIdx);
          return;
        }
        try {
          const baseVp = page.getViewport({ scale: 1 });
          const safeScale = Math.min(targetHiResScale, 2400 / Math.max(1, baseVp.width, baseVp.height));
          const renderViewport = page.getViewport({ scale: safeScale });
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.floor(renderViewport.width));
          canvas.height = Math.max(1, Math.floor(renderViewport.height));
          const ctx = canvas.getContext('2d', { alpha: false });
          if (ctx) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            await (page.render as any)({ canvasContext: ctx, viewport: renderViewport, canvas }).promise;
          }
          if (cancelled || !isMountedPdfRef.current) {
            canvas.width = 0;
            canvas.height = 0;
            return;
          }
          let imgUrl = '';
          if (typeof canvas.toBlob === 'function') {
            const blob = await new Promise<Blob | null>(resolve => {
              let settled = false;
              const finish = (v: Blob | null) => {
                if (settled) return;
                settled = true;
                window.clearTimeout(timer);
                resolve(v);
              };
              const timer = window.setTimeout(() => finish(null), 1500);
              try {
                canvas.toBlob(res => finish(res), 'image/webp', 0.92);
              } catch {
                finish(null);
              }
            });
            if (blob && !cancelled && isMountedPdfRef.current) {
              imgUrl = URL.createObjectURL(blob);
              pageObjectUrlsRef.current.push(imgUrl);
            }
          }
          if (!imgUrl && !cancelled && isMountedPdfRef.current) {
            imgUrl = canvas.toDataURL('image/png');
          }
          canvas.width = 0;
          canvas.height = 0;
          const textContent = await page.getTextContent({ includeMarkedContent: true }).catch(() => ({
            items: [],
            styles: {},
            lang: null,
          }));
          if (!cancelled && isMountedPdfRef.current) {
            renderedPagesRef.current.add(pageIdx);
            setPageImages(prev => {
              if (prev.length !== pdfPagesRef.current.length) return prev;
              const next = [...prev];
              next[pageIdx] = imgUrl;
              return next;
            });
            setPageTextContents(prev => {
              if (prev.length !== pdfPagesRef.current.length) return prev;
              const next = [...prev];
              next[pageIdx] = textContent;
              return next;
            });
          }
        } catch {
          // Ignore transient render failure for offscreen page
        } finally {
          inFlightPagesRef.current.delete(pageIdx);
        }
      }
    };

    void renderWindow();
    return () => {
      cancelled = true;
    };
  }, [currentPage, loading, numPages]);

  // Keep current page aligned with scroll position
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || loading || pageImages.length === 0) return;
    let frame = 0;
    const updateCurrentPage = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const viewportRect = viewport.getBoundingClientRect();
        const pages = Array.from(viewport.querySelectorAll<HTMLElement>('[data-pdf-page-index]'));
        const closest = getClosestPageIndex(
          { top: viewportRect.top, height: viewport.clientHeight },
          pages.map(page => {
            const rect = page.getBoundingClientRect();
            return { top: rect.top, height: rect.height };
          }),
        );
        setCurrentPage(prev => (prev === closest ? prev : closest));
      });
    };
    updateCurrentPage();
    viewport.addEventListener('scroll', updateCurrentPage, { passive: true });
    const resizeObserver = new ResizeObserver(updateCurrentPage);
    resizeObserver.observe(viewport);
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener('scroll', updateCurrentPage);
      resizeObserver.disconnect();
    };
  }, [loading, pageImages.length]);

  // Synchronize viewport scroll position on exact zoom commit frame (zero jitter)
  useLayoutEffect(() => {
    const anchor = pendingZoomAnchorRef.current;
    const elem = viewportRef.current;
    if (!anchor || !elem) return;
    pendingZoomAnchorRef.current = null;
    const rect = elem.getBoundingClientRect();
    elem.scrollLeft = anchor.cursorX * anchor.ratio - (anchor.clientX - rect.left);
    elem.scrollTop = anchor.cursorY * anchor.ratio - (anchor.clientY - rect.top);
  }, [zoom]);

  // Cursor-anchored Ctrl/Cmd + wheel zoom
  useEffect(() => {
    const elem = viewportRef.current;
    if (!elem) return;
    const handleWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const rect = elem.getBoundingClientRect();
      const cursorX = e.clientX - rect.left + elem.scrollLeft;
      const cursorY = e.clientY - rect.top + elem.scrollTop;
      const stepDelta = Math.abs(e.deltaY) >= 40 ? Math.sign(-e.deltaY) * 6 : Math.round(-e.deltaY * 0.15) || (e.deltaY < 0 ? 4 : -4);
      setZoom(currentZoom => {
        const nextZoom = Math.max(40, Math.min(200, currentZoom + stepDelta));
        if (nextZoom === currentZoom) return currentZoom;
        pendingZoomAnchorRef.current = {
          cursorX,
          cursorY,
          clientX: e.clientX,
          clientY: e.clientY,
          ratio: nextZoom / currentZoom,
        };
        return nextZoom;
      });
    };
    elem.addEventListener('wheel', handleWheel, { passive: false });
    return () => elem.removeEventListener('wheel', handleWheel);
  }, []);

  // Track highlighted PDF text for Copy Selected button
  useEffect(() => {
    const onSelectionChange = () => {
      if (activeTool !== 'copy-text') {
        setSelectedPdfText('');
        return;
      }
      const selection = window.getSelection();
      const text = selection?.toString().trim() ?? '';
      setSelectedPdfText(text);
    };
    document.addEventListener('selectionchange', onSelectionChange);
    return () => document.removeEventListener('selectionchange', onSelectionChange);
  }, [activeTool]);

  const buildDocSnapshot = useCallback((): PdfDocHistorySnapshot => {
    const pages: Record<number, FabricSerializedState | null> = {};
    for (let i = 0; i < numPages; i++) {
      const state = fabricRefs.current[i]?.exportState() ?? null;
      if (state) pages[i] = state;
    }
    return {
      pages,
      watermarkPages: [...watermarkPages],
      patternWatermarkPages: [...patternWatermarkPages],
      watermarkText,
      watermarkOpacity,
      watermarkRotation,
      watermarkDensity,
      watermarkFontSize,
      watermarkColor,
      patternWatermarkText,
      patternWatermarkOpacity,
      patternWatermarkRotation,
      patternWatermarkFontSize,
      patternWatermarkColor,
    };
  }, [
    numPages,
    watermarkPages,
    patternWatermarkPages,
    watermarkText,
    watermarkOpacity,
    watermarkRotation,
    watermarkDensity,
    watermarkFontSize,
    watermarkColor,
    patternWatermarkText,
    patternWatermarkOpacity,
    patternWatermarkRotation,
    patternWatermarkFontSize,
    patternWatermarkColor,
  ]);

  const initialEmptySnapshot = useMemo<PdfDocHistorySnapshot>(
    () => ({
      pages: {},
      watermarkPages: [],
      patternWatermarkPages: [],
      watermarkText: savedPreferences.watermarkText ?? 'CONFIDENTIAL',
      watermarkOpacity: savedPreferences.watermarkOpacity ?? 18,
      watermarkRotation: savedPreferences.watermarkRotation ?? -30,
      watermarkDensity: savedPreferences.watermarkDensity ?? 3,
      watermarkFontSize: savedPreferences.watermarkFontSize ?? 48,
      watermarkColor: savedPreferences.watermarkColor ?? '#dc2626',
      patternWatermarkText: savedPreferences.patternWatermarkText ?? 'CONFIDENTIAL',
      patternWatermarkOpacity: savedPreferences.patternWatermarkOpacity ?? 18,
      patternWatermarkRotation: savedPreferences.patternWatermarkRotation ?? -30,
      patternWatermarkFontSize: savedPreferences.patternWatermarkFontSize ?? 11,
      patternWatermarkColor: savedPreferences.patternWatermarkColor ?? '#dc2626',
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const docHistory = useActionHistory<PdfDocHistorySnapshot>(initialEmptySnapshot, {
    maxEntries: 60,
    enableShortcuts: false,
  });
  const docHistoryResetRef = useRef<() => void>(() => {});
  docHistoryResetRef.current = () => docHistory.reset(initialEmptySnapshot);

  const restoreDocSnapshot = useCallback(
    async (snap: PdfDocHistorySnapshot) => {
      isRestoringHistoryRef.current = true;
      setWatermarkPages([...snap.watermarkPages]);
      setPatternWatermarkPages([...snap.patternWatermarkPages]);
      setWatermarkText(snap.watermarkText);
      setWatermarkOpacity(snap.watermarkOpacity);
      setWatermarkRotation(snap.watermarkRotation);
      setWatermarkDensity(snap.watermarkDensity);
      setWatermarkFontSize(snap.watermarkFontSize);
      setWatermarkColor(snap.watermarkColor);
      setPatternWatermarkText(snap.patternWatermarkText);
      setPatternWatermarkOpacity(snap.patternWatermarkOpacity);
      setPatternWatermarkRotation(snap.patternWatermarkRotation);
      setPatternWatermarkFontSize(snap.patternWatermarkFontSize);
      setPatternWatermarkColor(snap.patternWatermarkColor);
      try {
        await Promise.all(
          Array.from({ length: numPages }, (_, i) =>
            fabricRefs.current[i]?.loadState(snap.pages[i] ?? null),
          ),
        );
      } finally {
        queueMicrotask(() => {
          isRestoringHistoryRef.current = false;
        });
      }
    },
    [numPages],
  );

  // Record unified chronological history whenever Fabric layers or watermarks change
  useEffect(() => {
    if (loading || isRestoringHistoryRef.current) return;
    docHistory.record(buildDocSnapshot());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, historyTick, buildDocSnapshot]);

  const handleUndo = useCallback(async () => {
    const snap = docHistory.undo();
    if (snap) {
      await restoreDocSnapshot(snap);
    }
  }, [docHistory, restoreDocSnapshot]);

  const handleRedo = useCallback(async () => {
    const snap = docHistory.redo();
    if (snap) {
      await restoreDocSnapshot(snap);
    }
  }, [docHistory, restoreDocSnapshot]);

  const canUndo = docHistory.canUndo;
  const canRedo = docHistory.canRedo;

  // Global keyboard shortcuts (Undo / Redo / Delete / Spacebar pan)
  useEffect(() => {
    const isEditable = (target: EventTarget | null) =>
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement ||
      (target instanceof HTMLElement && target.isContentEditable);

    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditable(e.target)) return;

      if (e.code === 'Space' && !e.repeat) {
        setIsSpaceHeld(true);
      }

      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      const targetPage = selectedPageIdx ?? selectedSummary?.pageIndex ?? currentPage;
      const layerRef = fabricRefs.current[targetPage];

      if (mod && key === 'z' && !e.shiftKey) {
        e.preventDefault();
        void handleUndo();
      } else if ((mod && key === 'z' && e.shiftKey) || (mod && key === 'y')) {
        e.preventDefault();
        void handleRedo();
      } else if (mod && key === 'g' && !e.shiftKey) {
        if (layerRef?.groupSelected()) e.preventDefault();
      } else if (mod && key === 'g' && e.shiftKey) {
        if (layerRef?.ungroupSelected()) e.preventDefault();
      } else if (mod && key === 'd') {
        if (selectedId) {
          e.preventDefault();
          void layerRef?.duplicateSelected();
        }
      } else if (mod && key === 'a' && activeTool !== 'copy-text') {
        e.preventDefault();
        fabricRefs.current[currentPage]?.selectAll();
      } else if (mod && key === 'c' && activeTool !== 'copy-text' && selectedId) {
        e.preventDefault();
        void layerRef?.copySelected();
      } else if (mod && key === 'v' && activeTool !== 'copy-text') {
        void fabricRefs.current[currentPage]?.pasteCopied().then((pasted) => {
          if (pasted) e.preventDefault();
        });
      } else if (mod && e.key === ']' && selectedId && selectedId !== '__multi__') {
        e.preventDefault();
        layerRef?.moveLayer(selectedId, 'up');
      } else if (mod && e.key === '[' && selectedId && selectedId !== '__multi__') {
        e.preventDefault();
        layerRef?.moveLayer(selectedId, 'down');
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
        e.preventDefault();
        layerRef?.deleteById(selectedId);
      } else if (e.key === 'Escape') {
        const deselected = layerRef?.deselectAll() ?? false;
        if (!deselected && activeTool !== 'select') {
          setActiveTool('select');
        }
      } else if (
        selectedId &&
        !mod &&
        (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown')
      ) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        layerRef?.nudgeSelected(dx, dy);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setIsSpaceHeld(false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [activeTool, currentPage, handleRedo, handleUndo, selectedId, selectedPageIdx, selectedSummary?.pageIndex]);

  // Middle-click or Spacebar viewport panning
  const handleViewportPanStart = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isSpaceHeld && e.button !== 1) return;
    const viewport = viewportRef.current;
    if (!viewport) return;
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const initLeft = viewport.scrollLeft;
    const initTop = viewport.scrollTop;
    setIsPanning(true);

    const onMove = (moveEvent: MouseEvent) => {
      viewport.scrollLeft = initLeft - (moveEvent.clientX - startX);
      viewport.scrollTop = initTop - (moveEvent.clientY - startY);
    };
    const onUp = () => {
      setIsPanning(false);
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  };

  // Property setter forwarding either to selected Fabric object or default styles
  const applyPropertyChange = (updates: Partial<PdfCanvasObjectSummary>) => {
    if (updates.fillColor !== undefined) setFillColor(updates.fillColor);
    if (updates.strokeColor !== undefined) setStrokeColor(updates.strokeColor);
    if (updates.strokeWidth !== undefined) setStrokeWidth(updates.strokeWidth);
    if (updates.borderRadius !== undefined) setBorderRadius(updates.borderRadius);
    if (updates.opacity !== undefined) setOpacity(updates.opacity);
    if (updates.rotation !== undefined) setRotation(updates.rotation);
    if (updates.textColor !== undefined) setTextColor(updates.textColor);
    if (updates.fontSize !== undefined) setFontSize(updates.fontSize);
    if (updates.fontFamily !== undefined) setFontFamily(updates.fontFamily);
    if (updates.textAlign !== undefined) setTextAlign(updates.textAlign);
    if (updates.lineHeight !== undefined) setLineHeight(updates.lineHeight);
    if (updates.letterSpacing !== undefined) setLetterSpacing(updates.letterSpacing);
    if (updates.isBold !== undefined) setIsBold(updates.isBold);
    if (updates.isItalic !== undefined) setIsItalic(updates.isItalic);
    if (updates.isUnderline !== undefined) setIsUnderline(updates.isUnderline);
    if (updates.isStrikethrough !== undefined) setIsStrikethrough(updates.isStrikethrough);

    if (selectedSummary) {
      fabricRefs.current[selectedSummary.pageIndex]?.updateById(selectedSummary.id, updates);
    }
  };

  const toggleTextListFormat = (listStyle: 'bullet' | 'number') => {
    const targetPage = selectedSummary?.pageIndex ?? currentPage;
    if (selectedSummary && selectedSummary.type === 'text') {
      fabricRefs.current[targetPage]?.toggleListFormat(selectedSummary.id, listStyle);
      return;
    }
    setActiveTool('select');
    fabricRefs.current[targetPage]?.addTextbox(styleDefaults);
    window.setTimeout(() => {
      fabricRefs.current[targetPage]?.toggleListFormat(undefined, listStyle);
    }, 20);
  };

  const targetPageIndexes = () => getTargetPageIndexes(elementScope, currentPage, numPages);

  const insertTextboxNow = () => {
    setActiveTool('select');
    fabricRefs.current[currentPage]?.addTextbox(styleDefaults);
  };

  const handleImageFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const uploaded = e.target.files?.[0];
    e.target.value = '';
    if (!uploaded) return;
    setActiveTool('select');
    await fabricRefs.current[currentPage]?.addImageFile(uploaded);
  };

  const addStampToTargets = (preset: { label: string; color: string; bg: string }) => {
    setActiveTool('select');
    for (const pIdx of targetPageIndexes()) {
      fabricRefs.current[pIdx]?.addStamp(preset);
    }
  };

  const addSignatureToTargets = () => {
    setActiveTool('select');
    const dateStr = new Date().toLocaleDateString();
    const resolvedName = signatureName.trim() || 'Authorized Signer';
    for (const pIdx of targetPageIndexes()) {
      fabricRefs.current[pIdx]?.addSignature(resolvedName, dateStr, {
        style: signatureStyle,
        inkColor: signatureColor,
      });
    }
  };

  const toggleWatermark = () => {
    const targets = targetPageIndexes();
    setWatermarkPages(prev => togglePageEffect(prev, targets));
  };

  const togglePatternWatermark = () => {
    const targets = targetPageIndexes();
    setPatternWatermarkPages(prev => togglePageEffect(prev, targets));
  };

  const copySelectedPdfText = async () => {
    if (!selectedPdfText) return;
    try {
      await navigator.clipboard.writeText(selectedPdfText);
      setCopiedNotice(true);
      window.setTimeout(() => setCopiedNotice(false), 1600);
    } catch {
      // Fallback copy if clipboard permission restricted
      const ta = document.createElement('textarea');
      ta.value = selectedPdfText;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      setCopiedNotice(true);
      window.setTimeout(() => setCopiedNotice(false), 1600);
    }
  };

  const clearAllWorkspaceObjects = () => {
    for (let i = 0; i < numPages; i++) {
      fabricRefs.current[i]?.clearAll();
    }
    setWatermarkPages([]);
    setPatternWatermarkPages([]);
    setSelectedId(null);
    setSelectedPageIdx(null);
    setShowRemoveAllConfirm(false);
  };

  const jumpToPage = (idx: number) => {
    const clamped = Math.max(0, Math.min(numPages - 1, idx));
    setCurrentPage(clamped);
    viewportRef.current
      ?.querySelector<HTMLElement>(`[data-pdf-page-index="${clamped}"]`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  // Composite PDF pages + Fabric layer + Watermarks on export
  const handleSaveChanges = async () => {
    if (!hasDocumentChanges) {
      setShowNoAnnotsWarning(true);
      return;
    }

    setSaving(true);
    try {
      await document.fonts?.ready;
      const origBuffer = sourcePdfBytesRef.current?.slice(0) ?? (await file.arrayBuffer());
      if (!sourcePdfBytesRef.current) sourcePdfBytesRef.current = origBuffer.slice(0);
      const pdfDoc = await PDFDocument.load(origBuffer);
      const pages = pdfDoc.getPages();
      const hasAnyRedactions = allObjects.some(o => o.type === 'redact');
      const outputPdf = hasAnyRedactions ? await PDFDocument.create() : pdfDoc;
      const sourceLoadingTask = hasAnyRedactions
        ? pdfjsLib.getDocument({ data: new Uint8Array(origBuffer.slice(0)), verbosity: 0 })
        : null;
      const sourcePdf = sourceLoadingTask ? await sourceLoadingTask.promise : null;

      const fontCache = new Map<string, Awaited<ReturnType<PDFDocument['embedFont']>>>();
      const resolvePdfFont = async (fontFamily: string, isBold: boolean, isItalic: boolean) => {
        const fam = fontFamily.toLowerCase();
        const key = fam.includes('mono') || fam.includes('courier')
          ? (isBold && isItalic ? StandardFonts.CourierBoldOblique : isBold ? StandardFonts.CourierBold : isItalic ? StandardFonts.CourierOblique : StandardFonts.Courier)
          : fam.includes('serif') && !fam.includes('sans')
            ? (isBold && isItalic ? StandardFonts.TimesRomanBoldItalic : isBold ? StandardFonts.TimesRomanBold : isItalic ? StandardFonts.TimesRomanItalic : StandardFonts.TimesRoman)
            : (isBold && isItalic ? StandardFonts.HelveticaBoldOblique : isBold ? StandardFonts.HelveticaBold : isItalic ? StandardFonts.HelveticaOblique : StandardFonts.Helvetica);
        let cached = fontCache.get(key);
        if (!cached && typeof outputPdf.embedFont === 'function') {
          cached = await outputPdf.embedFont(key);
          fontCache.set(key, cached);
        }
        return cached;
      };

      const parseHexRgb = (hex: string) => {
        const clean = hex.trim().replace('#', '');
        if (clean.length === 6) {
          return rgb(
            parseInt(clean.slice(0, 2), 16) / 255,
            parseInt(clean.slice(2, 4), 16) / 255,
            parseInt(clean.slice(4, 6), 16) / 255,
          );
        }
        return rgb(0.07, 0.09, 0.15);
      };

      for (let pIdx = 0; pIdx < pages.length; pIdx++) {
        const visibleItems = (objectsByPage[pIdx] || []).filter(item => item.isVisible);
        const pageHasRedactions = visibleItems.some(item => item.type === 'redact');
        const hasWatermark = watermarkPages.includes(pIdx);
        const hasPatternWatermark = patternWatermarkPages.includes(pIdx);

        if (!pageHasRedactions) {
          let targetPage = pages[pIdx];
          if (hasAnyRedactions) {
            const [copied] = await outputPdf.copyPages(pdfDoc, [pIdx]);
            outputPdf.addPage(copied);
            targetPage = copied;
          }
          if (visibleItems.length === 0 && !hasWatermark && !hasPatternWatermark) continue;

          const { width: pWidth, height: pHeight } = targetPage.getSize();
          const displayWidth = pageDimensions[pIdx]?.width || pWidth * 1.6;
          const displayHeight = pageDimensions[pIdx]?.height || pHeight * 1.6;
          const scale = Math.min(3.5, 4096 / Math.max(1, pWidth, pHeight));

          // 1. Draw vector watermarks when drawText is available
          if (typeof targetPage.drawText === 'function') {
            if (hasWatermark) {
              const wmFont = await resolvePdfFont('sans-serif', true, false);
              if (wmFont) {
                targetPage.drawText(watermarkText || 'WATERMARK', {
                  x: pWidth * 0.2,
                  y: pHeight / 2,
                  size: watermarkFontSize,
                  font: wmFont,
                  color: parseHexRgb(watermarkColor),
                  opacity: watermarkOpacity / 100,
                  rotate: degrees(-watermarkRotation),
                });
              }
            }
            if (hasPatternWatermark) {
              const wmFont = await resolvePdfFont('sans-serif', true, false);
              if (wmFont) {
                for (const pos of getWatermarkPatternPositions(watermarkDensity)) {
                  targetPage.drawText(patternWatermarkText || 'WATERMARK', {
                    x: (pWidth * pos.x) / 100,
                    y: pHeight - (pHeight * pos.y) / 100,
                    size: patternWatermarkFontSize,
                    font: wmFont,
                    color: parseHexRgb(patternWatermarkColor),
                    opacity: patternWatermarkOpacity / 100,
                    rotate: degrees(-patternWatermarkRotation),
                  });
                }
              }
            }
          }

          // 2. Draw added Textbox objects as real copyable vector PDF text
          const vectorTexts = fabricRefs.current[pIdx]?.getVectorTextObjects() ?? [];
          const hasVectorTextDraw = vectorTexts.length > 0 && typeof targetPage.drawText === 'function';
          if (hasVectorTextDraw) {
            const sx = pWidth / displayWidth;
            const sy = pHeight / displayHeight;
            for (const item of vectorTexts) {
              if (!item.text) continue;
              const font = await resolvePdfFont(item.fontFamily, item.isBold, item.isItalic);
              if (!font) continue;
              const pdfFontSize = Math.max(4, item.fontSize * sy);
              const pdfX = item.left * sx;
              const pdfY = pHeight - item.top * sy - pdfFontSize;
              targetPage.drawText(item.text, {
                x: pdfX,
                y: pdfY,
                size: pdfFontSize,
                lineHeight: pdfFontSize * item.lineHeight,
                maxWidth: Math.max(20, item.width * sx),
                font,
                color: parseHexRgb(item.textColor),
                opacity: item.opacity,
                rotate: degrees(-item.angle),
              });
            }
          }

          // 3. Draw non-text Fabric overlays (signatures, stamps, shapes, highlights, images)
          const overlayMultiplier = Math.max(1, (pWidth * scale) / displayWidth);
          const fabricOverlay = fabricRefs.current[pIdx]?.exportToCanvas(overlayMultiplier, hasVectorTextDraw) ?? null;
          if (fabricOverlay) {
            const pngUrl = fabricOverlay.toDataURL('image/png');
            fabricOverlay.width = 0;
            fabricOverlay.height = 0;
            const pngImg = await outputPdf.embedPng(pngUrl);
            targetPage.drawImage(pngImg, { x: 0, y: 0, width: pWidth, height: pHeight });
          } else if (visibleItems.some(item => item.type !== 'text')) {
            // Safe fallback for non-canvas headless environments (e.g., unit tests)
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.floor(pWidth));
            canvas.height = Math.max(1, Math.floor(pHeight));
            const ctx = canvas.getContext('2d');
            if (ctx) {
              for (const item of visibleItems) {
                ctx.fillStyle = item.fillColor !== 'transparent' ? item.fillColor : item.strokeColor;
                ctx.fillRect(40, 40, 140, 44);
              }
              const pngImg = await outputPdf.embedPng(canvas.toDataURL('image/png'));
              targetPage.drawImage(pngImg, { x: 0, y: 0, width: pWidth, height: pHeight });
            }
            canvas.width = 0;
            canvas.height = 0;
          }
          continue;
        }

        // Securely burn pages that contain redaction boxes so hidden text underneath cannot be copied
        const page = pages[pIdx];
        const { width: pWidth, height: pHeight } = page.getSize();
        const displayWidth = pageDimensions[pIdx]?.width || pWidth * 1.6;
        const scale = Math.min(2.8, 2800 / Math.max(1, pWidth, pHeight));
        await new Promise<void>(resolve => window.setTimeout(resolve, 0));

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.floor(pWidth * scale));
        canvas.height = Math.max(1, Math.floor(pHeight * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) continue;

        if (sourcePdf) {
          const sourcePage = await sourcePdf.getPage(pIdx + 1);
          const sourceViewport = sourcePage.getViewport({ scale });
          const sourceCanvas = document.createElement('canvas');
          sourceCanvas.width = Math.max(1, Math.floor(sourceViewport.width));
          sourceCanvas.height = Math.max(1, Math.floor(sourceViewport.height));
          const sourceContext = sourceCanvas.getContext('2d');
          if (!sourceContext) throw new Error('Could not render a source PDF page.');
          await (sourcePage.render as any)({ canvasContext: sourceContext, viewport: sourceViewport, canvas: sourceCanvas }).promise;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(sourceCanvas, 0, 0, canvas.width, canvas.height);
          sourceCanvas.width = 0;
          sourceCanvas.height = 0;
        }

        ctx.save();
        ctx.scale(scale, scale);

        if (hasWatermark) {
          ctx.save();
          ctx.globalAlpha = watermarkOpacity / 100;
          ctx.fillStyle = watermarkColor;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.font = `bold ${watermarkFontSize}px sans-serif`;
          ctx.translate(pWidth / 2, pHeight / 2);
          ctx.rotate((watermarkRotation * Math.PI) / 180);
          ctx.fillText(watermarkText || 'WATERMARK', 0, 0, pWidth * 0.8);
          ctx.restore();
        }

        if (hasPatternWatermark) {
          ctx.save();
          ctx.globalAlpha = patternWatermarkOpacity / 100;
          ctx.fillStyle = patternWatermarkColor;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.font = `bold ${patternWatermarkFontSize}px sans-serif`;
          for (const pos of getWatermarkPatternPositions(watermarkDensity)) {
            ctx.save();
            ctx.translate((pWidth * pos.x) / 100, (pHeight * pos.y) / 100);
            ctx.rotate((patternWatermarkRotation * Math.PI) / 180);
            ctx.fillText(patternWatermarkText || 'WATERMARK', 0, 0, (pWidth / watermarkDensity) * 0.9);
            ctx.restore();
          }
          ctx.restore();
        }

        const overlayMultiplier = Math.max(1, (pWidth * scale) / displayWidth);
        const fabricOverlay = fabricRefs.current[pIdx]?.exportToCanvas(overlayMultiplier) ?? null;
        if (fabricOverlay) {
          ctx.drawImage(fabricOverlay, 0, 0, pWidth, pHeight);
          fabricOverlay.width = 0;
          fabricOverlay.height = 0;
        } else if (visibleItems.length > 0) {
          for (const item of visibleItems) {
            ctx.fillStyle = item.fillColor !== 'transparent' ? item.fillColor : item.strokeColor;
            ctx.fillRect(40, 40, 140, 44);
          }
        }

        ctx.restore();

        const pngUrl = canvas.toDataURL('image/png');
        canvas.width = 0;
        canvas.height = 0;

        const pngImg = await outputPdf.embedPng(pngUrl);
        const outputPage = outputPdf.addPage([pWidth, pHeight]);
        outputPage.drawImage(pngImg, {
          x: 0,
          y: 0,
          width: pWidth,
          height: pHeight,
        });
      }

      await sourceLoadingTask?.destroy();

      const pdfBytes = await outputPdf.save({ useObjectStreams: true });
      const blob = new Blob([pdfBytes as any], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = mode === 'redact' ? `redacted_${file.name}` : `edited_${file.name}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setExportedFileName(a.download);
      notifyExportSuccess(
        `Saved ${a.download}`,
        mode === 'redact' ? 'Redacted PDF saved locally on this device.' : 'Edited PDF saved locally on this device.'
      );
      onSaveSuccess?.();
    } catch (err: any) {
      console.error('Error saving edited PDF:', err);
      setErrorMessage(`Failed to save document: ${err?.message || 'Please check console for details and try again.'}`);
    } finally {
      setSaving(false);
    }
  };

  // Resolve current effective values for controls (selected item overrides defaults)
  const effectiveFill = selectedSummary?.fillColor ?? fillColor;
  const effectiveStroke = selectedSummary?.strokeColor ?? strokeColor;
  const effectiveStrokeW = selectedSummary?.strokeWidth ?? strokeWidth;
  const effectiveRadius = selectedSummary?.borderRadius ?? borderRadius;
  const effectiveOpacity = selectedSummary?.opacity ?? opacity;
  const effectiveRotation = selectedSummary?.rotation ?? rotation;
  const effectiveFontSize = selectedSummary?.fontSize ?? fontSize;
  const effectiveFontFamily = selectedSummary?.fontFamily ?? fontFamily;
  const effectiveTextColor = selectedSummary?.textColor ?? textColor;
  const effectiveAlign = selectedSummary?.textAlign ?? textAlign;
  const effectiveLineHeight = selectedSummary?.lineHeight ?? lineHeight;
  const effectiveLetterSpacing = selectedSummary?.letterSpacing ?? letterSpacing;
  const effectiveBold = selectedSummary?.isBold ?? isBold;
  const effectiveItalic = selectedSummary?.isItalic ?? isItalic;
  const effectiveUnderline = selectedSummary?.isUnderline ?? isUnderline;
  const effectiveStrikethrough = selectedSummary?.isStrikethrough ?? isStrikethrough;

  const ribbonTabs: WorkspaceRibbonTab[] = [
    {
      id: 'edit',
      label: 'Edit & Format',
      content: (
        <WarmTooltipGroup delay={200} warmWindow={400}>
          <div className="ribbon-toolbar-strip">
            <div className="ribbon-toolbar-row">
              <div className="ribbon-group">
                <span className="ribbon-group__label">Mode</span>
                <WarmTooltip content="Select, drag, resize & edit annotations" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <button
                    type="button"
                    onClick={() => setActiveTool('select')}
                    className={`ribbon-action-btn ${activeTool === 'select' ? 'is-active' : ''}`}
                    aria-pressed={activeTool === 'select'}
                  >
                    <MousePointer className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Select</span>
                  </button>
                </WarmTooltip>
                <WarmTooltip content="Drag over PDF text to highlight and copy directly" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <button
                    type="button"
                    onClick={() => setActiveTool('copy-text')}
                    className={`ribbon-action-btn ${activeTool === 'copy-text' ? 'is-active' : ''}`}
                    aria-pressed={activeTool === 'copy-text'}
                  >
                    <MousePointerClick className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Copy Text</span>
                  </button>
                </WarmTooltip>
                {activeTool === 'copy-text' && selectedPdfText && (
                  <button
                    type="button"
                    onMouseDown={e => e.preventDefault()}
                    onClick={copySelectedPdfText}
                    className={`ribbon-action-btn ${copiedNotice ? 'is-active' : ''}`}
                  >
                    {copiedNotice ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
                    <span>{copiedNotice ? 'Copied' : 'Copy Selected'}</span>
                  </button>
                )}
              </div>

              <span className="ribbon-divider" aria-hidden="true" />

              <div className="ribbon-group">
                <span className="ribbon-group__label">Insert</span>
                <WarmTooltip content="Click on page to add editable wrapping text box" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <button
                    type="button"
                    onClick={() => setActiveTool('text')}
                    onDoubleClick={insertTextboxNow}
                    className={`ribbon-icon-btn ${activeTool === 'text' ? 'is-active' : ''}`}
                    aria-label="Add text"
                    aria-pressed={activeTool === 'text'}
                  >
                    <Type className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </WarmTooltip>
                <WarmTooltip content="Place an image anywhere on this page" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <button
                    type="button"
                    onClick={() => imageUploadRef.current?.click()}
                    className="ribbon-icon-btn"
                    aria-label="Insert image"
                  >
                    <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </WarmTooltip>
                <WarmTooltip content="Draw highlight strip" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <button
                    type="button"
                    onClick={() => setActiveTool('highlight')}
                    className={`ribbon-icon-btn ${activeTool === 'highlight' ? 'is-active' : ''}`}
                    aria-label="Highlight tool"
                    aria-pressed={activeTool === 'highlight'}
                  >
                    <Highlighter className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </WarmTooltip>
                <WarmTooltip content="Rectangle" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <button
                    type="button"
                    onClick={() => setActiveTool('rectangle')}
                    className={`ribbon-icon-btn ${activeTool === 'rectangle' ? 'is-active' : ''}`}
                    aria-label="Rectangle tool"
                    aria-pressed={activeTool === 'rectangle'}
                  >
                    <Square className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </WarmTooltip>
                <WarmTooltip content="Ellipse / Circle" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <button
                    type="button"
                    onClick={() => setActiveTool('circle')}
                    className={`ribbon-icon-btn ${activeTool === 'circle' ? 'is-active' : ''}`}
                    aria-label="Circle tool"
                    aria-pressed={activeTool === 'circle'}
                  >
                    <Circle className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </WarmTooltip>
                <WarmTooltip content="Line" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <button
                    type="button"
                    onClick={() => setActiveTool('line')}
                    className={`ribbon-icon-btn ${activeTool === 'line' ? 'is-active' : ''}`}
                    aria-label="Line tool"
                    aria-pressed={activeTool === 'line'}
                  >
                    <Minus className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </WarmTooltip>
                <WarmTooltip content="Arrow" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <button
                    type="button"
                    onClick={() => setActiveTool('arrow')}
                    className={`ribbon-icon-btn ${activeTool === 'arrow' ? 'is-active' : ''}`}
                    aria-label="Arrow tool"
                    aria-pressed={activeTool === 'arrow'}
                  >
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </WarmTooltip>
              </div>

              <span className="ribbon-divider" aria-hidden="true" />

              <div className="ribbon-group">
                <span className="ribbon-group__label">Stamp &amp; Sign</span>
                <WarmTooltip content="Insert vector document stamp" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <div>
                    <GlideSelect
                      placeholder="Stamp"
                      ariaLabel="Stamp preset"
                      options={STAMP_PRESETS.map(p => ({ value: p.label, label: p.label }))}
                      onChange={val => {
                        const found = STAMP_PRESETS.find(item => item.label === val);
                        if (found) addStampToTargets(found);
                      }}
                      surfaceColor="#151615"
                      highlightColor="#242624"
                      accentColor="#ececed"
                      textColor="#ececed"
                      size="sm"
                      radius={0}
                      menuWidth={172}
                      className="font-mono text-xs"
                    />
                  </div>
                </WarmTooltip>
                <WarmTooltip content="Configure & place digital signature" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <button
                    ref={signatureTriggerRef}
                    type="button"
                    onClick={() => setSignatureMenuOpen(prev => !prev)}
                    className={`ribbon-action-btn ${signatureMenuOpen ? 'is-active' : ''}`}
                    aria-haspopup="dialog"
                    aria-expanded={signatureMenuOpen}
                    aria-label="Signature"
                  >
                    <Signature className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Signature</span>
                    <ChevronDown className="w-3 h-3 opacity-70" aria-hidden="true" />
                  </button>
                </WarmTooltip>
              </div>

              {/* Reserved right-side slot for selection delete action (fixed height prevents layout shift) */}
              <div className="ribbon-group ml-auto min-h-[28px] shrink-0">
                {selectedSummary ? (
                  <>
                    <span className="ribbon-group__label">Selected</span>
                    <WarmTooltip content="Hold to delete selected element" shortcut="Del" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                      <div>
                        <HoldButton
                          size="sm"
                          radius={0}
                          holdTime={340}
                          resetAfter={200}
                          backgroundColor="#151615"
                          fillColor="#ff4d2e"
                          textColor="#a1a1aa"
                          fillTextColor="#ffffff"
                          icon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
                          doneIcon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
                          doneLabel={null}
                          onHold={() => fabricRefs.current[selectedSummary.pageIndex]?.deleteById(selectedSummary.id)}
                          aria-label="Delete selected element"
                          className="!h-7 !w-7 !px-0 border border-[var(--hw-border)]"
                        >
                          {null}
                        </HoldButton>
                      </div>
                    </WarmTooltip>
                  </>
                ) : (
                  <span className="font-mono text-[10px] text-zinc-500 uppercase tracking-wider px-1 whitespace-nowrap">
                    Default Style
                  </span>
                )}
              </div>
            </div>

            <div className="ribbon-toolbar-row border-t border-[var(--hw-border)]/70 pt-1">
              <div className="ribbon-group">
                <span className="ribbon-group__label">Text</span>
                <WarmTooltip content="Typeface for text boxes" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <div>
                    <GlideSelect
                      value={effectiveFontFamily}
                      ariaLabel="Font family"
                      options={[
                        { value: 'sans-serif', label: 'Sans-serif' },
                        { value: 'serif', label: 'Serif' },
                        { value: 'monospace', label: 'Monospace' },
                        { value: 'Arial, sans-serif', label: 'Arial' },
                        { value: 'Georgia, serif', label: 'Georgia' },
                        { value: 'Courier New, monospace', label: 'Courier New' },
                      ]}
                      onChange={v => v && applyPropertyChange({ fontFamily: v })}
                      surfaceColor="#151615"
                      highlightColor="#242624"
                      accentColor="#ececed"
                      textColor="#ececed"
                      size="sm"
                      radius={0}
                      menuWidth={172}
                      className="font-mono text-xs"
                    />
                  </div>
                </WarmTooltip>
                <WarmTooltip content="Font size in points" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <div>
                    <ScrubField
                      label="Size"
                      suffix="pt"
                      value={effectiveFontSize}
                      min={8}
                      max={72}
                      step={1}
                      size="sm"
                      accent="#ececed"
                      chipColor="#151615"
                      onChange={v => applyPropertyChange({ fontSize: Math.round(v) })}
                      className="w-24 font-mono text-xs"
                    />
                  </div>
                </WarmTooltip>
                <WarmTooltip content="Text ink color" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <div>
                    <ColorPopoverButton
                      label="Text"
                      value={effectiveTextColor}
                      ariaLabel="Text color"
                      onChange={color => applyPropertyChange({ textColor: color })}
                    />
                  </div>
                </WarmTooltip>
                <WarmTooltip content="Bold" shortcut="Ctrl+B" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <button
                    type="button"
                    onClick={() => applyPropertyChange({ isBold: !effectiveBold })}
                    className={`ribbon-icon-btn ${effectiveBold ? 'is-active' : ''}`}
                    aria-label="Bold"
                    aria-pressed={effectiveBold}
                  >
                    <Bold className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </WarmTooltip>
                <WarmTooltip content="Italic" shortcut="Ctrl+I" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <button
                    type="button"
                    onClick={() => applyPropertyChange({ isItalic: !effectiveItalic })}
                    className={`ribbon-icon-btn ${effectiveItalic ? 'is-active' : ''}`}
                    aria-label="Italic"
                    aria-pressed={effectiveItalic}
                  >
                    <Italic className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </WarmTooltip>
                <WarmTooltip content="Underline" shortcut="Ctrl+U" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <button
                    type="button"
                    onClick={() => applyPropertyChange({ isUnderline: !effectiveUnderline })}
                    className={`ribbon-icon-btn ${effectiveUnderline ? 'is-active' : ''}`}
                    aria-label="Underline"
                    aria-pressed={effectiveUnderline}
                  >
                    <Underline className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </WarmTooltip>
                <WarmTooltip content="Strikethrough" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <button
                    type="button"
                    onClick={() => applyPropertyChange({ isStrikethrough: !effectiveStrikethrough })}
                    className={`ribbon-icon-btn ${effectiveStrikethrough ? 'is-active' : ''}`}
                    aria-label="Strikethrough"
                    aria-pressed={effectiveStrikethrough}
                  >
                    <Strikethrough className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </WarmTooltip>
              </div>

              <span className="ribbon-divider" aria-hidden="true" />

              <div className="ribbon-group">
                <span className="ribbon-group__label">Paragraph</span>
                <WarmTooltip content="Bulleted list" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <button
                    type="button"
                    onClick={() => toggleTextListFormat('bullet')}
                    className="ribbon-icon-btn"
                    aria-label="Bulleted list"
                  >
                    <List className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </WarmTooltip>
                <WarmTooltip content="Numbered list" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <button
                    type="button"
                    onClick={() => toggleTextListFormat('number')}
                    className="ribbon-icon-btn"
                    aria-label="Numbered list"
                  >
                    <ListOrdered className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </WarmTooltip>
                {(['left', 'center', 'right', 'justify'] as const).map(alignVal => {
                  const Icon =
                    alignVal === 'left'
                      ? AlignLeft
                      : alignVal === 'center'
                        ? AlignCenter
                        : alignVal === 'right'
                          ? AlignRight
                          : AlignJustify;
                  const alignLabel = `Align ${alignVal}`;
                  return (
                    <WarmTooltip key={alignVal} content={alignLabel} side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                      <button
                        type="button"
                        onClick={() => applyPropertyChange({ textAlign: alignVal })}
                        className={`ribbon-icon-btn ${effectiveAlign === alignVal ? 'is-active' : ''}`}
                        aria-label={alignLabel}
                        aria-pressed={effectiveAlign === alignVal}
                      >
                        <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </WarmTooltip>
                  );
                })}
                <WarmTooltip content="Line height multiplier" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <div>
                    <ScrubField
                      label="Line"
                      suffix="×"
                      value={Number(effectiveLineHeight.toFixed(1))}
                      min={1}
                      max={2.5}
                      step={0.1}
                      size="sm"
                      accent="#ececed"
                      chipColor="#151615"
                      onChange={v => applyPropertyChange({ lineHeight: Math.max(1, Math.min(2.5, Number(v.toFixed(2)))) })}
                      className="w-[106px] font-mono text-xs"
                    />
                  </div>
                </WarmTooltip>
                <WarmTooltip content="Letter spacing (character tracking)" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <div>
                    <ScrubField
                      label="Tracking"
                      suffix="em"
                      value={Number(effectiveLetterSpacing.toFixed(2))}
                      min={-0.08}
                      max={0.5}
                      step={0.02}
                      size="sm"
                      accent="#ececed"
                      chipColor="#151615"
                      onChange={v => applyPropertyChange({ letterSpacing: Math.max(-0.08, Math.min(0.5, Number(v.toFixed(2)))) })}
                      className="w-[144px] font-mono text-xs"
                    />
                  </div>
                </WarmTooltip>
              </div>

              <span className="ribbon-divider" aria-hidden="true" />

              <div className="ribbon-group">
                <span className="ribbon-group__label">Stroke</span>
                <WarmTooltip content="Border / line stroke color" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <div>
                    <ColorPopoverButton
                      label="Stroke"
                      value={effectiveStroke}
                      allowTransparent
                      ariaLabel="Stroke color"
                      onChange={color => applyPropertyChange({ strokeColor: color })}
                    />
                  </div>
                </WarmTooltip>
                <WarmTooltip content="Stroke thickness in pixels (drag to scrub)" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <div>
                    <ScrubField
                      label="Width"
                      suffix="px"
                      value={effectiveStrokeW}
                      min={0}
                      max={20}
                      step={1}
                      size="sm"
                      accent="#ececed"
                      chipColor="#151615"
                      onChange={v => applyPropertyChange({ strokeWidth: Math.round(v) })}
                      className="w-[104px] font-mono text-xs"
                    />
                  </div>
                </WarmTooltip>
              </div>

              <span className="ribbon-divider" aria-hidden="true" />

              <div className="ribbon-group">
                <span className="ribbon-group__label">Fill</span>
                <WarmTooltip content="Shape or text background fill color" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <div>
                    <ColorPopoverButton
                      label="Fill"
                      value={effectiveFill}
                      allowTransparent
                      ariaLabel="Fill color"
                      onChange={color => applyPropertyChange({ fillColor: color })}
                    />
                  </div>
                </WarmTooltip>
                <WarmTooltip content="Object opacity percentage" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <div>
                    <ScrubField
                      label="Opacity"
                      suffix="%"
                      value={Math.round(effectiveOpacity * 100)}
                      min={10}
                      max={100}
                      step={5}
                      size="sm"
                      accent="#ececed"
                      chipColor="#151615"
                      onChange={v => applyPropertyChange({ opacity: Math.max(0.1, Math.min(1, v / 100)) })}
                      className="w-[120px] font-mono text-xs"
                    />
                  </div>
                </WarmTooltip>
                <WarmTooltip content="Rotation angle in degrees" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <div>
                    <ScrubField
                      label="Angle"
                      suffix="°"
                      value={effectiveRotation}
                      min={0}
                      max={359}
                      step={5}
                      size="sm"
                      accent="#ececed"
                      chipColor="#151615"
                      onChange={v => applyPropertyChange({ rotation: ((Math.round(v) % 360) + 360) % 360 })}
                      className="w-24 font-mono text-xs"
                    />
                  </div>
                </WarmTooltip>
                <WarmTooltip content="Corner radius for rectangle boxes" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <div>
                    <ScrubField
                      label="Radius"
                      suffix="px"
                      value={effectiveRadius}
                      min={0}
                      max={40}
                      step={2}
                      size="sm"
                      accent="#ececed"
                      chipColor="#151615"
                      onChange={v => applyPropertyChange({ borderRadius: Math.round(v) })}
                      className="w-[112px] font-mono text-xs"
                    />
                  </div>
                </WarmTooltip>
              </div>
            </div>
          </div>
        </WarmTooltipGroup>
      ),
    },
    {
      id: 'redact',
      label: 'Redact',
      content: (
        <WarmTooltipGroup delay={200} warmWindow={400}>
          <div className="ribbon-toolbar-strip">
            <div className="ribbon-toolbar-row">
              <div className="ribbon-group">
                <span className="ribbon-group__label">Redact Box</span>
                <WarmTooltip content="Choose redaction box color (blackout, whiteout, or custom hex) and drag across content" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <div>
                    <ColorPopoverButton
                      label="Redact Box"
                      value={redactStyle === 'whiteout' ? '#ffffff' : redactColor}
                      ariaLabel="Redact box color"
                      onChange={color => {
                        setRedactColor(color);
                        setRedactStyle(prev => {
                          if (prev === 'custom-text') return 'custom-text';
                          return color.toLowerCase() === '#ffffff' ? 'whiteout' : 'blackout';
                        });
                        setActiveTool('redact');
                      }}
                    />
                  </div>
                </WarmTooltip>

                <span className="ribbon-divider" aria-hidden="true" />

                <div className="flex items-center gap-1.5">
                  <WarmTooltip content="Stamp custom text inside the redaction bar" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                    <button
                      type="button"
                      onClick={() => {
                        setRedactStyle(prev =>
                          prev === 'custom-text'
                            ? (redactColor.toLowerCase() === '#ffffff' ? 'whiteout' : 'blackout')
                            : 'custom-text',
                        );
                        setActiveTool('redact');
                      }}
                      className={`ribbon-action-btn ${redactStyle === 'custom-text' && activeTool === 'redact' ? 'is-active' : ''}`}
                      aria-pressed={redactStyle === 'custom-text'}
                    >
                      <Shield className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Labeled</span>
                    </button>
                  </WarmTooltip>
                  <WarmTooltip content="Text stamp centered inside labeled redaction box" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                    <input
                      type="text"
                      value={redactText}
                      onChange={e => {
                        setRedactText(e.target.value);
                        if (redactStyle !== 'custom-text') setRedactStyle('custom-text');
                        setActiveTool('redact');
                      }}
                      maxLength={32}
                      placeholder="[REDACTED]"
                      className="h-7 px-2 font-mono text-xs bg-[#151615] border border-[var(--hw-border)] text-white w-32"
                      aria-label="Redaction label"
                    />
                  </WarmTooltip>
                </div>
              </div>

              <span className="ribbon-divider" aria-hidden="true" />

              <span className="font-mono text-[11px] text-zinc-400">
                Drag across document content to permanently burn redaction boxes on export.
              </span>
            </div>
          </div>
        </WarmTooltipGroup>
      ),
    },
    {
      id: 'watermark',
      label: 'Watermark',
      content: (
        <WarmTooltipGroup delay={200} warmWindow={400}>
          <div className="ribbon-toolbar-strip">
            <div className="ribbon-toolbar-row">
              <div className="ribbon-group">
                <span className="ribbon-group__label">Apply</span>
                <WarmTooltip content="Toggle large diagonal watermark across target pages" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <button
                    type="button"
                    onClick={toggleWatermark}
                    className={`ribbon-action-btn ${
                      targetPageIndexes().every(idx => watermarkPages.includes(idx)) ? 'is-active' : ''
                    }`}
                    aria-pressed={targetPageIndexes().every(idx => watermarkPages.includes(idx))}
                  >
                    <span>Center Watermark</span>
                  </button>
                </WarmTooltip>
                <WarmTooltip content="Toggle repeating tiled security watermark" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <button
                    type="button"
                    onClick={togglePatternWatermark}
                    className={`ribbon-action-btn ${
                      targetPageIndexes().every(idx => patternWatermarkPages.includes(idx)) ? 'is-active' : ''
                    }`}
                    aria-pressed={targetPageIndexes().every(idx => patternWatermarkPages.includes(idx))}
                  >
                    <span>Tiled Pattern</span>
                  </button>
                </WarmTooltip>
              </div>

              <span className="ribbon-divider" aria-hidden="true" />

              <div className="ribbon-group">
                <span className="ribbon-group__label">Text</span>
                <WarmTooltip content="Watermark text string" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <input
                    type="text"
                    value={patternWatermarkPages.length > 0 && watermarkPages.length === 0 ? patternWatermarkText : watermarkText}
                    maxLength={48}
                    onChange={e => {
                      setWatermarkText(e.target.value);
                      setPatternWatermarkText(e.target.value);
                    }}
                    aria-label="Watermark text"
                    className="h-7 px-2.5 font-mono text-xs bg-[#151615] border border-[var(--hw-border)] text-white w-44"
                  />
                </WarmTooltip>
                <WarmTooltip content="Watermark ink color" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <div>
                    <ColorPopoverButton
                      label="Watermark"
                      value={watermarkColor}
                      ariaLabel="Watermark color"
                      onChange={c => {
                        setWatermarkColor(c);
                        setPatternWatermarkColor(c);
                      }}
                    />
                  </div>
                </WarmTooltip>
              </div>

              <span className="ribbon-divider" aria-hidden="true" />

              <div className="ribbon-group">
                <WarmTooltip content="Watermark opacity percentage" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <div>
                    <ScrubField
                      label="Opacity"
                      suffix="%"
                      value={watermarkOpacity}
                      min={5}
                      max={60}
                      step={1}
                      size="sm"
                      accent="#ececed"
                      chipColor="#151615"
                      onChange={v => {
                        const rounded = Math.round(v);
                        setWatermarkOpacity(rounded);
                        setPatternWatermarkOpacity(rounded);
                      }}
                      className="w-28 font-mono text-xs"
                    />
                  </div>
                </WarmTooltip>
                <WarmTooltip content="Watermark angle in degrees" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <div>
                    <ScrubField
                      label="Angle"
                      suffix="°"
                      value={watermarkRotation}
                      min={-180}
                      max={180}
                      step={5}
                      size="sm"
                      accent="#ececed"
                      chipColor="#151615"
                      onChange={v => {
                        const rounded = Math.round(v);
                        setWatermarkRotation(rounded);
                        setPatternWatermarkRotation(rounded);
                      }}
                      className="w-24 font-mono text-xs"
                    />
                  </div>
                </WarmTooltip>
                <WarmTooltip content="Watermark font size" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <div>
                    <ScrubField
                      label="Size"
                      suffix="pt"
                      value={watermarkFontSize}
                      min={12}
                      max={144}
                      step={2}
                      size="sm"
                      accent="#ececed"
                      chipColor="#151615"
                      onChange={v => setWatermarkFontSize(Math.round(v))}
                      className="w-24 font-mono text-xs"
                    />
                  </div>
                </WarmTooltip>
                <WarmTooltip content="Grid columns per page row for tiled pattern" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <div>
                    <ScrubField
                      label="Tiles"
                      suffix="x"
                      value={watermarkDensity}
                      min={2}
                      max={6}
                      step={1}
                      size="sm"
                      accent="#ececed"
                      chipColor="#151615"
                      onChange={v => {
                        setWatermarkDensity(Math.round(v));
                        setPatternWatermarkFontSize(Math.max(8, Math.round(v * 3.5)));
                      }}
                      className="w-24 font-mono text-xs"
                    />
                  </div>
                </WarmTooltip>
              </div>
            </div>
          </div>
        </WarmTooltipGroup>
      ),
    },
    {
      id: 'view',
      label: 'View',
      content: (
        <WarmTooltipGroup delay={200} warmWindow={400}>
          <div className="ribbon-toolbar-strip">
            <div className="ribbon-toolbar-row">
              <div className="ribbon-group">
                <span className="ribbon-group__label">Zoom</span>
                <WarmTooltip content="Select canvas magnification preset" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <div>
                    <GlideSelect
                      value={String(zoom)}
                      ariaLabel="Zoom level"
                      options={[40, 60, 75, 85, 100, 125, 150, 200].map(preset => ({
                        value: String(preset),
                        label: `${preset}%`,
                      }))}
                      onChange={v => {
                        const n = Number(v);
                        if (Number.isFinite(n) && n > 0) setZoom(n);
                      }}
                      surfaceColor="#151615"
                      highlightColor="#242624"
                      accentColor="#ececed"
                      textColor="#ececed"
                      size="sm"
                      radius={0}
                      menuWidth={128}
                      className="font-mono text-xs"
                    />
                  </div>
                </WarmTooltip>
              </div>

              <span className="ribbon-divider" aria-hidden="true" />

              <div className="ribbon-group">
                <span className="ribbon-group__label">Shortcuts</span>
                <div className="shortcut-keycap-row">
                  <span className="shortcut-keycap"><kbd>Space</kbd>+<kbd>Drag</kbd><span>Pan</span></span>
                  <span className="shortcut-keycap"><kbd>Ctrl</kbd>+<kbd>Scroll</kbd><span>Zoom</span></span>
                  <span className="shortcut-keycap"><kbd>Shift</kbd>+<kbd>Drag</kbd><span>Constrain</span></span>
                  <span className="shortcut-keycap"><kbd>Dbl-Click</kbd><span>Edit Text</span></span>
                  <span className="shortcut-keycap"><kbd>Ctrl+D</kbd><span>Duplicate</span></span>
                  <span className="shortcut-keycap"><kbd>Esc</kbd><span>Deselect</span></span>
                  <span className="shortcut-keycap"><kbd>Ctrl+Z/Y</kbd><span>Undo/Redo</span></span>
                  <span className="shortcut-keycap"><kbd>Del</kbd><span>Delete</span></span>
                </div>
              </div>
            </div>
          </div>
        </WarmTooltipGroup>
      ),
    },
  ];

  const getLayerTypeIcon = (itemType: PdfObjectType) => {
    switch (itemType) {
      case 'text':
        return <Type className="w-3 h-3 text-zinc-400 shrink-0" aria-hidden="true" />;
      case 'image':
        return <ImagePlus className="w-3 h-3 text-zinc-400 shrink-0" aria-hidden="true" />;
      case 'highlight':
        return <Highlighter className="w-3 h-3 text-yellow-400 shrink-0" aria-hidden="true" />;
      case 'circle':
        return <Circle className="w-3 h-3 text-zinc-400 shrink-0" aria-hidden="true" />;
      case 'line':
        return <Minus className="w-3 h-3 text-zinc-400 shrink-0" aria-hidden="true" />;
      case 'arrow':
        return <ArrowRight className="w-3 h-3 text-zinc-400 shrink-0" aria-hidden="true" />;
      case 'redact':
        return <Shield className="w-3 h-3 text-[#ff4d2e] shrink-0" aria-hidden="true" />;
      case 'stamp':
        return <Stamp className="w-3 h-3 text-[#2ce583] shrink-0" aria-hidden="true" />;
      case 'signature':
        return <Signature className="w-3 h-3 text-blue-400 shrink-0" aria-hidden="true" />;
      case 'group':
        return <Layers className="w-3 h-3 text-emerald-400 shrink-0" aria-hidden="true" />;
      default:
        return <Square className="w-3 h-3 text-zinc-400 shrink-0" aria-hidden="true" />;
    }
  };

  return (
    <WorkspaceShell
      className="workspace-shell--embedded pdf-editor-shell"
      title={activeRibbonTab === 'redact' || mode === 'redact' ? 'PDF Redactor' : 'PDF Editor'}
      fileName={file.name}
      fileMeta={`${numPages} ${numPages === 1 ? 'page' : 'pages'} · ${Math.max(1, Math.round(file.size / 1024))} KB`}
      onExit={onGoHome ?? (() => {})}
      onUndo={() => void handleUndo()}
      onRedo={() => void handleRedo()}
      canUndo={canUndo}
      canRedo={canRedo}
      onQuickSave={handleSaveChanges}
      modeSwitcher={
        onSelectTool ? (
          <ToolModeSwitcher
            label="PDF canvas mode"
            activeId="pdf-edit"
            options={[
              { id: 'pdf-edit', label: 'Edit' },
              { id: 'pdf-organize', label: 'Tools' },
              { id: 'pdf-word-to-pdf', label: 'Markdown' },
            ]}
            onSelect={onSelectTool}
          />
        ) : undefined
      }
      actions={
        <WarmTooltip content={showLayersDrawer ? 'Hide layers panel' : 'Show layers panel'} side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
          <button
            type="button"
            onClick={() => setShowLayersDrawer(prev => !prev)}
            className={`workspace-icon-button ${showLayersDrawer ? 'text-white' : ''}`}
            aria-label="Toggle layers drawer"
          >
            <Layers className="w-3.5 h-3.5 text-white" aria-hidden="true" />
          </button>
        </WarmTooltip>
      }
      ribbonTabs={ribbonTabs}
      activeRibbonTab={activeRibbonTab}
      onRibbonTabChange={tabId => {
        setActiveRibbonTab(tabId);
        if (tabId === 'redact') {
          setActiveTool('redact');
        } else if (activeTool === 'redact') {
          setActiveTool('select');
        }
      }}
    >
      <input
        ref={imageUploadRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml"
        className="hidden"
        onChange={e => void handleImageFileUpload(e)}
      />

      {exportedFileName && <ExportNotice fileName={exportedFileName} onDismiss={() => setExportedFileName(null)} />}
      {errorMessage && (
        <div className="p-3 bg-[#151615] border-b border-[var(--hw-border)]">
          <ErrorBanner message={errorMessage} onDismiss={() => setErrorMessage(null)} />
        </div>
      )}

      {/* Main Editor Area: Locked Viewport Stage + Collapsible Layers Inspector */}
      <div className="pdf-editor__workspace">
        <div className="relative flex-1 min-w-0 min-h-0 flex flex-col">
          <div
            ref={viewportRef}
            onMouseDown={handleViewportPanStart}
            className={`pdf-editor__viewport workbench-scroll-region ${
              isSpaceHeld || isPanning ? (isPanning ? 'cursor-grabbing' : 'cursor-grab') : ''
            }`}
          >
            {loading ? (
              <div className="flex flex-col items-center justify-center my-24 gap-3 text-zinc-400">
                <RefreshCw className="w-7 h-7 animate-spin text-[#ececed]" aria-hidden="true" />
                <span className="font-mono text-xs uppercase tracking-widest">Rendering PDF Pages...</span>
              </div>
            ) : (
              <div className="flex flex-col gap-8 items-center">
                {pageImages.map((imgUrl, pageIdx) => {
                  const dims = pageDimensions[pageIdx] || { width: 600, height: 800 };
                  const isCurrent = pageIdx === currentPage;
                  const zoomScale = zoom / 100;
                  const scaledWidth = Math.round(dims.width * zoomScale);
                  const scaledHeight = Math.round(dims.height * zoomScale);

                  return (
                    <div
                      key={pageIdx}
                      data-pdf-page-index={pageIdx}
                      onMouseDown={() => setCurrentPage(pageIdx)}
                      className="relative bg-white shadow-[0_24px_60px_rgba(0,0,0,0.65)] overflow-hidden"
                      style={{
                        width: scaledWidth,
                        height: scaledHeight,
                        outline: isCurrent ? '1px solid rgba(236, 236, 237, 0.6)' : '1px solid rgba(255, 255, 255, 0.15)',
                        contain: 'layout paint',
                      }}
                    >
                      {imgUrl ? (
                        <img
                          src={imgUrl}
                          alt={`Page ${pageIdx + 1}`}
                          decoding="async"
                          className="w-full h-full object-contain pointer-events-none select-none block"
                          draggable={false}
                        />
                      ) : (
                        <div className="w-full h-full bg-white" aria-label={`Rendering Page ${pageIdx + 1}`} />
                      )}

                      <div
                        className="absolute top-0 left-0 pointer-events-none"
                        style={{
                          width: dims.width,
                          height: dims.height,
                          transform: zoomScale === 1 ? undefined : `scale(${zoomScale})`,
                          transformOrigin: 'top left',
                        }}
                      >
                        {pageTextContents[pageIdx] && pageViewports[pageIdx] && (
                          <div className={activeTool === 'copy-text' ? 'pointer-events-auto' : 'pointer-events-none'}>
                            <SelectablePdfTextLayer
                              textContent={pageTextContents[pageIdx]}
                              viewport={pageViewports[pageIdx]}
                              interactive={activeTool === 'copy-text'}
                            />
                          </div>
                        )}

                        {watermarkPages.includes(pageIdx) && (
                          <div
                            className="pdf-editor__page-watermark-single"
                            style={{
                              color: watermarkColor,
                              fontSize: `${watermarkFontSize * 1.6}px`,
                              opacity: watermarkOpacity / 100,
                              transform: `translate(-50%, -50%) rotate(${watermarkRotation}deg)`,
                            }}
                            aria-label="Watermark applied"
                          >
                            {watermarkText || 'WATERMARK'}
                          </div>
                        )}

                        {patternWatermarkPages.includes(pageIdx) && (
                          <div
                            className="pdf-editor__page-watermark"
                            style={{
                              opacity: patternWatermarkOpacity / 100,
                              color: patternWatermarkColor,
                              fontSize: `${patternWatermarkFontSize * 1.6}px`,
                            }}
                            aria-label="Pattern watermark applied"
                          >
                            {getWatermarkPatternPositions(watermarkDensity).map((pos, idx) => (
                              <span
                                key={idx}
                                style={{
                                  left: `${pos.x}%`,
                                  top: `${pos.y}%`,
                                  transform: `translate(-50%, -50%) rotate(${patternWatermarkRotation}deg)`,
                                }}
                              >
                                {patternWatermarkText || 'WATERMARK'}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <FabricPdfLayer
                        ref={el => {
                          fabricRefs.current[pageIdx] = el;
                        }}
                        pageIndex={pageIdx}
                        width={dims.width}
                        height={dims.height}
                        zoomScale={zoomScale}
                        activeTool={isSpaceHeld ? 'select' : activeTool}
                        defaults={styleDefaults}
                        onToolComplete={() => {
                          if (activeTool === 'text') {
                            setActiveTool('select');
                          }
                        }}
                        onPageActivated={idx => setCurrentPage(idx)}
                        onObjectsChanged={(idx, items) => {
                          setObjectsByPage(prev => ({ ...prev, [idx]: items }));
                        }}
                        onSelectionChanged={(idx, id) => {
                          setSelectedId(id);
                          setSelectedPageIdx(id ? idx : null);
                        }}
                        onHistoryChanged={() => setHistoryTick(t => t + 1)}
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Center-Bottom Target Page Notch above Bottom Strip */}
          {!loading && (
            <div className="pdf-editor__scope-notch" role="group" aria-label="Insert target pages">
              <button
                type="button"
                onClick={() => setElementScope('current')}
                className={`pdf-editor__scope-notch-btn whitespace-nowrap ${
                  elementScope === 'current' ? 'is-active' : ''
                }`}
                aria-pressed={elementScope === 'current'}
              >
                Page {currentPage + 1}
              </button>
              <button
                type="button"
                onClick={() => setElementScope('all')}
                className={`pdf-editor__scope-notch-btn whitespace-nowrap ${
                  elementScope === 'all' ? 'is-active' : ''
                }`}
                aria-pressed={elementScope === 'all'}
              >
                All Pages
              </button>
            </div>
          )}

          {/* Floating Bottom-Right Zoom Pill (locked to viewport frame across scrolling) */}
          {!loading && (
            <div className="workspace-floating-zoom">
              <WorkspaceZoomControls value={zoom} onChange={setZoom} min={40} max={200} step={10} />
            </div>
          )}
        </div>

        {/* Right Collapsible Layers & Objects Inspector */}
        {showLayersDrawer && (
          <aside className="pdf-editor__layers" aria-label="Document layers">
            <div className="pdf-editor__layers-header px-3 py-2 border-b border-[var(--hw-border)] flex items-center justify-between gap-2">
              <h3 className="font-mono text-[11px] font-bold uppercase tracking-widest text-zinc-200 flex items-center gap-2 min-w-0">
                <Layers className="w-3.5 h-3.5 text-white shrink-0" aria-hidden="true" />
                <span>Layers</span>
                <span className="px-1.5 py-0.5 text-[10px] bg-[#141514] border border-[var(--hw-border)] text-zinc-400">
                  {allObjects.length}
                </span>
              </h3>
              {hasDocumentChanges && (
                <HoldButton
                  size="sm"
                  radius={0}
                  holdTime={420}
                  resetAfter={240}
                  backgroundColor="#151615"
                  fillColor="#ff4d2e"
                  textColor="#a1a1aa"
                  fillTextColor="#ffffff"
                  icon={<Trash2 className="w-3 h-3" aria-hidden="true" />}
                  doneIcon={<Trash2 className="w-3 h-3" aria-hidden="true" />}
                  doneLabel="Cleared"
                  onHold={() => setShowRemoveAllConfirm(true)}
                  className="!h-6 !px-2 text-[10px] font-mono border border-[var(--hw-border)]"
                >
                  Clear All
                </HoldButton>
              )}
            </div>

            {numPages > 1 && (
              <div className="px-3 py-1.5 border-b border-[var(--hw-border)] bg-[#151615] flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setLayerFilter('all')}
                  className={`flex-1 h-6 font-mono text-[10px] font-semibold uppercase tracking-wider cursor-pointer border ${
                    layerFilter === 'all'
                      ? 'bg-[#ececed] text-[#151615] border-[#ececed]'
                      : 'bg-transparent text-zinc-400 border-[var(--hw-border)] hover:text-white'
                  }`}
                >
                  All ({allObjects.length})
                </button>
                <button
                  type="button"
                  onClick={() => setLayerFilter('current')}
                  className={`flex-1 h-6 font-mono text-[10px] font-semibold uppercase tracking-wider cursor-pointer border ${
                    layerFilter === 'current'
                      ? 'bg-[#ececed] text-[#151615] border-[#ececed]'
                      : 'bg-transparent text-zinc-400 border-[var(--hw-border)] hover:text-white'
                  }`}
                >
                  Page {currentPage + 1} ({(objectsByPage[currentPage] || []).length})
                </button>
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-2.5 space-y-2.5 min-h-0">
              {watermarkPages.length > 0 && (
                <div className="p-2 bg-[#141514] border border-[var(--hw-border)] flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-mono font-semibold text-zinc-200 truncate">Center Watermark</div>
                    <div className="font-mono text-[10px] text-zinc-500">
                      {watermarkPages.length === numPages ? 'All pages' : `${watermarkPages.length} page(s)`}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setWatermarkPages([])}
                    className="h-6 px-2 font-mono text-[10px] bg-[#202220] hover:bg-[#ff4d2e] hover:text-white text-zinc-300 border border-[var(--hw-border)] cursor-pointer shrink-0"
                  >
                    Remove
                  </button>
                </div>
              )}

              {patternWatermarkPages.length > 0 && (
                <div className="p-2 bg-[#141514] border border-[var(--hw-border)] flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-mono font-semibold text-zinc-200 truncate">Tiled Watermark</div>
                    <div className="font-mono text-[10px] text-zinc-500">
                      {patternWatermarkPages.length === numPages ? 'All pages' : `${patternWatermarkPages.length} page(s)`}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPatternWatermarkPages([])}
                    className="h-6 px-2 font-mono text-[10px] bg-[#202220] hover:bg-[#ff4d2e] hover:text-white text-zinc-300 border border-[var(--hw-border)] cursor-pointer shrink-0"
                  >
                    Remove
                  </button>
                </div>
              )}

              {Array.from({ length: numPages }).map((_, pIdx) => {
                if (layerFilter === 'current' && pIdx !== currentPage) return null;
                const items = (objectsByPage[pIdx] || []).slice().reverse();
                if (items.length === 0) return null;
                return (
                  <div key={pIdx} className="space-y-1.5">
                    <div className="flex items-center justify-between font-mono text-[10px] font-bold uppercase tracking-wider text-zinc-500 px-0.5">
                      <span>Page {pIdx + 1}</span>
                      <span>{items.length}</span>
                    </div>
                    {items.map(item => {
                      const isSelected = selectedId === item.id;
                      const previewColor =
                        item.type === 'text'
                          ? item.textColor || '#111827'
                          : item.fillColor !== 'transparent'
                            ? item.fillColor
                            : item.strokeColor;
                      const isClearChip = !previewColor || previewColor === 'transparent';
                      const detailLabel =
                        item.type === 'text'
                          ? `${item.fontSize ?? 18}pt · ${Math.round((item.opacity ?? 1) * 100)}%`
                          : `${Math.round((item.opacity ?? 1) * 100)}%${item.rotation ? ` · ${item.rotation}°` : ''}`;

                      return (
                        <div
                          key={item.id}
                          onClick={() => {
                            jumpToPage(pIdx);
                            fabricRefs.current[pIdx]?.selectById(item.id);
                          }}
                          className={`pdf-editor__layer-item group p-2 border flex items-center justify-between gap-2 text-xs cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-[#222422] border-[#2ce583] text-white'
                              : 'bg-[#141514] border-[var(--hw-border)] text-zinc-300 hover:bg-[#1c1e1c]'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <div className="flex flex-col gap-0.5 text-zinc-500 shrink-0">
                              <button
                                type="button"
                                onClick={e => {
                                  e.stopPropagation();
                                  fabricRefs.current[pIdx]?.moveLayer(item.id, 'up');
                                }}
                                className="hover:text-white cursor-pointer"
                                title="Bring forward"
                                aria-label={`Bring ${item.name} forward`}
                              >
                                <ArrowUp className="w-2.5 h-2.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={e => {
                                  e.stopPropagation();
                                  fabricRefs.current[pIdx]?.moveLayer(item.id, 'down');
                                }}
                                className="hover:text-white cursor-pointer"
                                title="Send backward"
                                aria-label={`Send ${item.name} backward`}
                              >
                                <ArrowDown className="w-2.5 h-2.5" aria-hidden="true" />
                              </button>
                            </div>
                            <span
                              className={`w-3.5 h-3.5 border border-white/25 shrink-0 ${isClearChip ? 'checker-swatch' : ''}`}
                              style={isClearChip ? undefined : { backgroundColor: previewColor }}
                            />
                            {getLayerTypeIcon(item.type)}
                            <div className="min-w-0">
                              <div className="font-mono text-[11px] font-medium truncate">
                                {item.text ? item.text.slice(0, 22) : item.name}
                              </div>
                              <div className="font-mono text-[9px] text-zinc-500 truncate">
                                {detailLabel}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                fabricRefs.current[pIdx]?.toggleVisibility(item.id);
                              }}
                              className="p-1 text-zinc-400 hover:text-white cursor-pointer"
                              title={item.isVisible ? 'Hide' : 'Show'}
                              aria-label={item.isVisible ? `Hide ${item.name}` : `Show ${item.name}`}
                            >
                              {item.isVisible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3 text-zinc-600" />}
                            </button>
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                fabricRefs.current[pIdx]?.deleteById(item.id);
                              }}
                              className="p-1 text-zinc-400 hover:text-[#ff4d2e] cursor-pointer"
                              title="Delete element"
                              aria-label={`Delete ${item.name}`}
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })}

              {!hasDocumentChanges && (
                <div className="py-6 px-3 flex flex-col items-center gap-2 text-center font-mono text-[11px] text-zinc-500 border border-dashed border-[var(--hw-border)] bg-[#141514]">
                  <Layers className="w-4 h-4 text-white/50" aria-hidden="true" />
                  <span>No elements added yet</span>
                  <span className="text-[10px] text-zinc-600 leading-relaxed">
                    Insert text, images, shapes, or redactions using the ribbon tabs above.
                  </span>
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Bottom Obsidian Status & Export Strip */}
      <footer className="workspace-bottom-strip">
        <WarmTooltipGroup delay={200} warmWindow={400}>
          <div className="flex items-center gap-3 min-w-0 font-mono text-xs text-zinc-300">
            <div className="inline-flex items-center gap-1">
              <WarmTooltip content="Previous page" side="top" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                <button
                  type="button"
                  onClick={() => jumpToPage(currentPage - 1)}
                  disabled={currentPage <= 0}
                  className="w-6 h-6 flex items-center justify-center border border-[var(--hw-border)] bg-[#151615] text-zinc-300 hover:text-white disabled:opacity-30 cursor-pointer"
                  aria-label="Previous page"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
              </WarmTooltip>
              <span className="px-2 font-mono text-xs font-semibold text-white">
                Page {currentPage + 1} of {numPages}
              </span>
              <WarmTooltip content="Next page" side="top" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                <button
                  type="button"
                  onClick={() => jumpToPage(currentPage + 1)}
                  disabled={currentPage >= numPages - 1}
                  className="w-6 h-6 flex items-center justify-center border border-[var(--hw-border)] bg-[#151615] text-zinc-300 hover:text-white disabled:opacity-30 cursor-pointer"
                  aria-label="Next page"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </WarmTooltip>
            </div>
            <span className="hidden md:inline-flex items-center gap-1.5 text-[11px] text-zinc-400">
              <FileText className="w-3 h-3 text-zinc-500" aria-hidden="true" />
              <span>
                {activeTool === 'copy-text'
                  ? 'Copy Text Mode — Drag across text & Ctrl+C'
                  : `${allObjects.length} element${allObjects.length === 1 ? '' : 's'} placed`}
              </span>
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <WarmTooltip content="Export & download PDF" shortcut="Ctrl+S" side="top" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
              <div>
                <SlideCommit
                  label="Slide to Export PDF"
                  doneLabel="Building PDF..."
                  processing={saving}
                  disabled={saving || !hasDocumentChanges}
                  onConfirm={() => handleSaveChanges()}
                  trackColor="#151615"
                  handleColor="#ececed"
                  successColor="#2ce583"
                  radius={0}
                  className="font-mono text-xs"
                />
              </div>
            </WarmTooltip>
          </div>
        </WarmTooltipGroup>
      </footer>

      {/* Signature Mini-Menu Portal */}
      {signatureMenuOpen &&
        createPortal(
          <div
            ref={signaturePopoverRef}
            role="dialog"
            aria-label="Signature menu"
            className="color-popover-panel !w-[260px]"
            style={{ top: signatureMenuCoords.top, left: signatureMenuCoords.left }}
          >
            <div className="space-y-3">
              <div>
                <span className="block font-mono text-[10px] font-bold uppercase tracking-wider text-zinc-400 mb-1">
                  Signer Name
                </span>
                <input
                  type="text"
                  value={signatureName}
                  onChange={e => setSignatureName(e.target.value)}
                  maxLength={40}
                  placeholder="Authorized Signer"
                  aria-label="Signature signer name"
                  className="w-full h-7 px-2 font-mono text-xs bg-[#141514] border border-[var(--hw-border)] text-white focus:border-white/40 focus:outline-none"
                />
              </div>

              <div>
                <span className="block font-mono text-[10px] font-bold uppercase tracking-wider text-zinc-400 mb-1">
                  Signature Style
                </span>
                <div className="grid grid-cols-3 gap-1">
                  {([
                    { id: 'executive', label: 'Executive' },
                    { id: 'minimal', label: 'Minimal' },
                    { id: 'seal', label: 'Seal' },
                  ] as const).map(opt => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setSignatureStyle(opt.id)}
                      aria-pressed={signatureStyle === opt.id}
                      className={`h-7 px-1 font-mono text-[10px] font-semibold border cursor-pointer transition-colors ${
                        signatureStyle === opt.id
                          ? 'bg-[#ececed] text-[#151615] border-[#ececed]'
                          : 'bg-[#141514] text-zinc-300 border-[var(--hw-border)] hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="block font-mono text-[10px] font-bold uppercase tracking-wider text-zinc-400 mb-1">
                  Ink Color
                </span>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {['#0f172a', '#1e3a8a', '#111827', '#991b1b', '#065f46', '#4338ca'].map(hex => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setSignatureColor(hex)}
                      aria-label={`Signature color ${hex}`}
                      className={`w-5 h-5 border cursor-pointer ${
                        signatureColor.toLowerCase() === hex.toLowerCase()
                          ? 'border-white ring-1 ring-white/50'
                          : 'border-white/25'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                  <input
                    type="text"
                    value={signatureColor.toUpperCase()}
                    onChange={e => {
                      const next = e.target.value;
                      if (/^#?[0-9a-f]{0,6}$/i.test(next)) {
                        setSignatureColor(next.startsWith('#') ? next : `#${next}`);
                      }
                    }}
                    maxLength={7}
                    aria-label="Signature hex color"
                    className="ml-auto w-[74px] h-6 px-1.5 font-mono text-[11px] bg-[#141514] border border-[var(--hw-border)] text-white"
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  addSignatureToTargets();
                  setSignatureMenuOpen(false);
                }}
                className="w-full h-8 font-mono text-[11px] font-bold uppercase tracking-wider bg-[#ececed] hover:bg-white text-[#151615] cursor-pointer transition-colors"
              >
                Add Signature
              </button>
            </div>
          </div>,
          document.body,
        )}

      {/* Clear All Confirmation Portal */}
      {showRemoveAllConfirm &&
        createPortal(
          <div
            className="pdf-editor-dialog fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md"
            onMouseDown={() => setShowRemoveAllConfirm(false)}
          >
            <div
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="remove-all-title"
              className="w-full max-w-md bg-[#151615] border border-white/20 shadow-[0_28px_80px_rgba(0,0,0,0.85)]"
              onMouseDown={e => e.stopPropagation()}
            >
              <div className="px-4 py-2.5 bg-[#111211] border-b border-white/10 flex items-center justify-between font-mono text-[10px] font-semibold tracking-widest text-zinc-400">
                <span className="inline-flex items-center gap-2 text-zinc-200">
                  <i className="w-1.5 h-1.5 bg-[#ff4d2e] inline-block" aria-hidden="true" /> 00 // CONFIRMATION
                </span>
                <span>CLEAR WORKSPACE</span>
              </div>
              <div className="p-5 space-y-4">
                <h4 id="remove-all-title" className="text-sm font-semibold text-white">
                  Remove All Elements?
                </h4>
                <p className="text-xs text-zinc-300 leading-relaxed">
                  Are you sure you want to remove all text boxes, images, shapes, redactions, and watermarks?
                </p>
                <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/10">
                  <button
                    type="button"
                    autoFocus
                    onClick={() => setShowRemoveAllConfirm(false)}
                    className="h-9 px-4 font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-300 bg-[#1b1c1b] hover:text-white border border-white/15 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={clearAllWorkspaceObjects}
                    className="h-9 px-4 font-mono text-[11px] font-semibold uppercase tracking-wider text-white bg-[#ff4d2e] hover:bg-[#ff6145] cursor-pointer"
                  >
                    Remove All
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* No Changes Warning Portal */}
      {showNoAnnotsWarning &&
        createPortal(
          <div
            className="pdf-editor-dialog fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md"
            onMouseDown={() => setShowNoAnnotsWarning(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="no-changes-title"
              className="w-full max-w-md bg-[#151615] border border-white/20 shadow-[0_28px_80px_rgba(0,0,0,0.85)]"
              onMouseDown={e => e.stopPropagation()}
            >
              <div className="px-4 py-2.5 bg-[#111211] border-b border-white/10 flex items-center justify-between font-mono text-[10px] font-semibold tracking-widest text-zinc-400">
                <span className="inline-flex items-center gap-2 text-zinc-200">
                  <i className="w-1.5 h-1.5 bg-[#f5b82e] inline-block" aria-hidden="true" /> 00 // NOTICE
                </span>
                <span>EXPORT CHECK</span>
              </div>
              <div className="p-5 space-y-4">
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 bg-[#f5b82e]/10 border border-[#f5b82e]/35 text-[#f5b82e] flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 id="no-changes-title" className="text-sm font-semibold text-white">
                      No Changes Made
                    </h4>
                    <p className="text-xs text-zinc-400 mt-0.5">Add annotations or watermarks before saving.</p>
                  </div>
                </div>
                <div className="flex justify-end pt-3 border-t border-white/10">
                  <button
                    type="button"
                    autoFocus
                    onClick={() => setShowNoAnnotsWarning(false)}
                    className="h-9 px-5 font-mono text-[11px] font-bold uppercase tracking-wider text-[#151615] bg-[#ececed] hover:bg-white cursor-pointer"
                  >
                    Got it
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </WorkspaceShell>
  );
};
