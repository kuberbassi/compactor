import { Suspense, lazy, useState, useEffect, useRef } from 'react';
import { FileUploader } from '../../components/Common/FileUploader';
import { ProgressBar } from '../../components/Common/ProgressBar';
import { ToolHeader } from '../../components/Common/ToolHeader';
import { ToolModeSwitcher } from '../../components/Common/ToolModeSwitcher';
import { ErrorBanner } from '../../components/Common/ErrorBanner';
import { Skeleton } from '../../components/ui/skeleton';
import AnimatedContent from '../../components/AnimatedContent';

const PdfEditor = lazy(() => import('./PdfEditor').then(m => ({ default: m.PdfEditor })));
const MarkdownEditor = lazy(() => import('./MarkdownEditor').then(m => ({ default: m.MarkdownEditor })));
import {
  mergePdfs,
  extractPdfPages,
  imagesToPdf,
  getPdfPageCount,
  compressPdf,
  watermarkPdfAdvanced,
  addPageNumbersToPdf,
  cropPdfMargins,
  signPdfDocumentAdvanced,
  protectPdfWithPassword,
  unlockPdfWithPassword,
  checkPdfEncryptionStatus,
  extractPdfMarkdown,
  reorganizePdfPages,
  flattenPdfForm,
  flattenPdfCompletely,
  addVectorStampToPdf,
  annotateOrRedactPdf,
  removePdfMetadata
} from '../../utils/pdf';
import { hasSelectablePdfText, renderPdfThumbnails, renderPdfPagesToImages } from '../../utils/pdfRenderer';
import { createSearchableOcrPdf } from '../../utils/pdfOcr';
import type { PageOrganizeSpec } from '../../utils/pdf';
import { downloadAll, isEditableShortcutTarget, loadSetting, saveSetting } from '../../utils/batch';
import type { CompressionPreset } from '../../utils/batch';
import { formatBytes } from '../../utils/image';
import { getOptimalConcurrency, runParallelPool } from '../../utils/parallelPool';
import { FileText } from 'lucide-react';
import { pathForTool } from '../../config/toolRoutes';

interface PdfToolsProps {
  toolId: string;
  onGoHome: () => void;
  onUploadSuccess: (amount?: number) => void;
}

interface PdfFileInfo {
  file: File;
  pageCount: number;
}

interface PageItem {
  id: string;
  originalIndex: number;
  rotation: number; // 0, 90, 180, 270
  thumbnailUrl?: string;
  width?: number;
  height?: number;
}

import { TOOL_GROUPS, PDF_MODE_TABS, PDF_TOOLS_RIBBON_TABS, CANVAS_PDF_TOOLS, formatPageRanges, parsePageRanges } from './pdfToolsConfig';
import type { CompressionResult } from './pdfToolsConfig';
export type { CompressionResult };
import { PageOrganizer } from './components/PageOrganizer';
import { PdfSingleConfigurator } from './components/PdfSingleConfigurator';
import { MergePanel } from './components/MergePanel';
import { ImagesToPdfPanel } from './components/ImagesToPdfPanel';
import { PdfCompressPanel } from './components/PdfCompressPanel';
import { PdfResultViews } from './components/PdfResultViews';
import { createObjectUrlOwner } from '../../utils/objectUrl';
import { errorMessage as normalizePdfError } from './pdfResultTask';
import type { PdfResultTask } from './pdfResultTask';
import { useActionHistory } from '../../hooks/useActionHistory';

export const PdfTools: React.FC<PdfToolsProps> = ({ toolId, onGoHome, onUploadSuccess }) => {
  const [activeTool, setActiveTool] = useState<string>(toolId || 'pdf-organize');

  // Global execution states
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusText, setStatusText] = useState('');
  const [resultUrl, setResultUrlState] = useState<string | null>(null);
  const [resultName, setResultName] = useState('');
  const [resultSize, setResultSize] = useState<number>(0);
  const [compressionResults, setCompressionResultsState] = useState<CompressionResult[]>([]);
  const resultUrlOwnerRef = useRef(createObjectUrlOwner<string | null>(null, url => url ? [url] : []));
  const compressionResultsOwnerRef = useRef(createObjectUrlOwner<CompressionResult[]>([], results =>
    results.flatMap(result => result.url ? [result.url] : [])
  ));
  const [compressionPreset, setCompressionPreset] = useState<CompressionPreset>(() => loadSetting('compactor_pdf_compression_preset', 'balanced'));
  const [compressionMode, setCompressionMode] = useState<'lossless' | 'dpi' | 'target'>(() => loadSetting('compactor_pdf_compression_mode', 'lossless'));
  const [compressionDpi, setCompressionDpi] = useState<number>(() => loadSetting('compactor_pdf_compression_dpi', 150));
  const [compressionTargetKB, setCompressionTargetKB] = useState<number>(() => loadSetting('compactor_pdf_compression_target_kb', 200));
  const [removeCompressionMetadata, setRemoveCompressionMetadata] = useState(() =>
    loadSetting('compactor_pdf_remove_metadata', true)
  );

  // File states
  const [multipleFiles, setMultipleFiles] = useState<PdfFileInfo[]>([]);
  const [imageFiles, setImageFiles] = useState<PdfFileInfo[]>([]);
  const [singleFile, setSingleFile] = useState<PdfFileInfo | null>(null);
  const [draggedQueueIndex, setDraggedQueueIndex] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    saveSetting('compactor_pdf_compression_preset', compressionPreset);
    saveSetting('compactor_pdf_compression_mode', compressionMode);
    saveSetting('compactor_pdf_compression_dpi', compressionDpi);
    saveSetting('compactor_pdf_compression_target_kb', compressionTargetKB);
    saveSetting('compactor_pdf_remove_metadata', removeCompressionMetadata);
  }, [compressionPreset, compressionMode, compressionDpi, compressionTargetKB, removeCompressionMetadata]);

  // Page Organizer state
  const [pagesList, setPagesList] = useState<PageItem[]>([]);
  const [blankPageScan, setBlankPageScan] = useState<{ status: 'idle' | 'scanning' | 'ready' | 'none' | 'error'; indexes: number[]; inspected: number; total: number }>({ status: 'idle', indexes: [], inspected: 0, total: 0 });
  const fileLoadTokenRef = useRef(0);

  // Tool list stays available but yields space once a file is active.
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(false);

  useEffect(() => {
    if (singleFile) {
      setIsSidebarCollapsed(false);
    } else if (multipleFiles.length > 0) {
      setIsSidebarCollapsed(true);
    }
  }, [singleFile, multipleFiles.length]);

  // Tool specific configuration states
  const [pageRangeText, setPageRangeText] = useState('1-2');
  const [watermarkText, setWatermarkText] = useState('CONFIDENTIAL');
  const [watermarkPos, setWatermarkPos] = useState<'diagonal' | 'header' | 'footer' | 'pattern'>('diagonal');
  const [watermarkColor, setWatermarkColor] = useState<'red' | 'blue' | 'black' | 'gray'>('red');
  const [watermarkOpacity, setWatermarkOpacity] = useState<number>(0.35);

  const [pageNumberPosition, setPageNumberPosition] = useState<'top' | 'bottom'>('bottom');
  const [cropMarginsPct, setCropMarginsPct] = useState<number>(10);
  const [organizerAddPageNumbers, setOrganizerAddPageNumbers] = useState(false);
  const [organizerCropEnabled, setOrganizerCropEnabled] = useState(false);

  const [signatureText, setSignatureText] = useState('Authorized Signatory');
  const [signaturePos, setSignaturePos] = useState<'bottom-right' | 'bottom-left' | 'top-right' | 'center'>('bottom-right');
  const [signatureColor, setSignatureColor] = useState<'blue' | 'black' | 'red'>('blue');
  const [signatureTargetPages, setSignatureTargetPages] = useState<'last-page' | 'first-page' | 'all-pages'>('last-page');

  // Stamp Presets
  const [stampPreset, setStampPreset] = useState<'APPROVED' | 'CONFIDENTIAL' | 'FINAL DRAFT' | 'EXPIRED' | 'PAID' | 'CANCELLED'>('APPROVED');
  const [stampTargetPages, setStampTargetPages] = useState<'last-page' | 'first-page' | 'all-pages'>('last-page');
  const [stampPosition, setStampPosition] = useState<'bottom-right' | 'bottom-left' | 'top-right' | 'center'>('bottom-right');

  // Redaction / Annotator
  const [redactMode, setRedactMode] = useState<'redact' | 'text' | 'image'>('redact');
  const [redactTextContent, setRedactTextContent] = useState('CONFIDENTIAL REDACTION');

  const [securityPassword, setSecurityPassword] = useState('');
  const [pdfIsEncrypted, setPdfIsEncrypted] = useState<boolean>(false);
  const [showPassword, setShowPassword] = useState(false);

  // Image to PDF option states
  const [imgOrientation, setImgOrientation] = useState<'auto' | 'portrait' | 'landscape'>('auto');
  const [imgPageSize, setImgPageSize] = useState<'fit' | 'a4' | 'letter'>('fit');
  const [imgMargin, setImgMargin] = useState<'none' | 'small' | 'big'>('none');
  const [imgFilter, setImgFilter] = useState<'original' | 'smart-scan' | 'camscanner' | 'whiteboard' | 'bw' | 'vibrant'>('smart-scan');
  const [imageRotations, setImageRotations] = useState<number[]>([]);

  // PDF to Images Extracted Output List
  const [pdfExportImgFormat, setPdfExportImgFormat] = useState<'png' | 'jpg'>('png');
  const [pdfExportMode, setPdfExportMode] = useState<'png' | 'jpg' | 'markdown'>('png');
  const [pdfTextLayerStatus, setPdfTextLayerStatus] = useState<'checking' | 'available' | 'unavailable'>('unavailable');
  const [flattenMode, setFlattenMode] = useState<'forms' | 'complete'>('complete');
  const [flattenQuality, setFlattenQuality] = useState<'standard' | 'high' | 'print'>('high');
  const [extractedImages, setExtractedImages] = useState<{ pageNumber: number; blob: Blob; url: string }[]>([]);
  const isRestoringPdfHistoryRef = useRef(false);
  const hadPdfSessionRef = useRef(false);
  const prevPagesCountRef = useRef(0);

  const pdfHistorySnap = {
    pagesList,
    multipleFiles,
    imageFiles,
    compressionPreset,
    compressionMode,
    compressionDpi,
    compressionTargetKB,
    removeCompressionMetadata,
    pageRangeText,
    watermarkText,
    watermarkPos,
    watermarkColor,
    watermarkOpacity,
    pageNumberPosition,
    cropMarginsPct,
    organizerAddPageNumbers,
    organizerCropEnabled,
    signatureText,
    signaturePos,
    signatureColor,
    signatureTargetPages,
    stampPreset,
    stampTargetPages,
    stampPosition,
    redactMode,
    redactTextContent,
    securityPassword,
    imgOrientation,
    imgPageSize,
    imgMargin,
    imgFilter,
    imageRotations,
    pdfExportImgFormat,
    pdfExportMode,
    flattenMode,
    flattenQuality,
  };

  const pdfHistory = useActionHistory<typeof pdfHistorySnap>(pdfHistorySnap, {
    maxEntries: 50,
    enableShortcuts: Boolean(
      (singleFile || multipleFiles.length > 0 || imageFiles.length > 0) &&
        !processing &&
        !resultUrl &&
        compressionResults.length === 0 &&
        extractedImages.length === 0 &&
        !['pdf-edit', 'pdf-redact', 'pdf-word-to-pdf'].includes(activeTool),
    ),
    isEqual: (a, b) => {
      if (
        a.pagesList.length !== b.pagesList.length ||
        a.multipleFiles.length !== b.multipleFiles.length ||
        a.imageFiles.length !== b.imageFiles.length
      ) {
        return false;
      }
      if (
        a.pagesList.some((p, i) => p.id !== b.pagesList[i]?.id || p.rotation !== b.pagesList[i]?.rotation) ||
        a.multipleFiles.some((f, i) => f.file !== b.multipleFiles[i]?.file || f.pageCount !== b.multipleFiles[i]?.pageCount) ||
        a.imageFiles.some((f, i) => f.file !== b.imageFiles[i]?.file || f.pageCount !== b.imageFiles[i]?.pageCount)
      ) {
        return false;
      }
      const { pagesList: _ap, multipleFiles: _am, imageFiles: _ai, ...restA } = a;
      const { pagesList: _bp, multipleFiles: _bm, imageFiles: _bi, ...restB } = b;
      return JSON.stringify(restA) === JSON.stringify(restB);
    },
    onRestore: (snap) => {
      isRestoringPdfHistoryRef.current = true;
      setPagesList(snap.pagesList);
      setMultipleFiles(snap.multipleFiles);
      setImageFiles(snap.imageFiles);
      setCompressionPreset(snap.compressionPreset);
      setCompressionMode(snap.compressionMode);
      setCompressionDpi(snap.compressionDpi);
      setCompressionTargetKB(snap.compressionTargetKB);
      setRemoveCompressionMetadata(snap.removeCompressionMetadata);
      setPageRangeText(snap.pageRangeText);
      setWatermarkText(snap.watermarkText);
      setWatermarkPos(snap.watermarkPos);
      setWatermarkColor(snap.watermarkColor);
      setWatermarkOpacity(snap.watermarkOpacity);
      setPageNumberPosition(snap.pageNumberPosition);
      setCropMarginsPct(snap.cropMarginsPct);
      setOrganizerAddPageNumbers(snap.organizerAddPageNumbers);
      setOrganizerCropEnabled(snap.organizerCropEnabled);
      setSignatureText(snap.signatureText);
      setSignaturePos(snap.signaturePos);
      setSignatureColor(snap.signatureColor);
      setSignatureTargetPages(snap.signatureTargetPages);
      setStampPreset(snap.stampPreset);
      setStampTargetPages(snap.stampTargetPages);
      setStampPosition(snap.stampPosition);
      setRedactMode(snap.redactMode);
      setRedactTextContent(snap.redactTextContent);
      setSecurityPassword(snap.securityPassword);
      setImgOrientation(snap.imgOrientation);
      setImgPageSize(snap.imgPageSize);
      setImgMargin(snap.imgMargin);
      setImgFilter(snap.imgFilter);
      setImageRotations(snap.imageRotations);
      setPdfExportImgFormat(snap.pdfExportImgFormat);
      setPdfExportMode(snap.pdfExportMode);
      setFlattenMode(snap.flattenMode);
      setFlattenQuality(snap.flattenQuality);
      queueMicrotask(() => {
        isRestoringPdfHistoryRef.current = false;
      });
    },
  });

  useEffect(() => {
    const active = Boolean(singleFile || multipleFiles.length > 0 || imageFiles.length > 0);
    if (!active) {
      hadPdfSessionRef.current = false;
      prevPagesCountRef.current = 0;
      return;
    }
    if (processing || resultUrl || compressionResults.length > 0 || extractedImages.length > 0 || isRestoringPdfHistoryRef.current) {
      return;
    }
    if (!hadPdfSessionRef.current) {
      hadPdfSessionRef.current = true;
      prevPagesCountRef.current = pagesList.length;
      pdfHistory.reset(pdfHistorySnap);
      return;
    }
    if (prevPagesCountRef.current === 0 && pagesList.length > 0 && !pdfHistory.canUndo) {
      prevPagesCountRef.current = pagesList.length;
      pdfHistory.reset(pdfHistorySnap);
      return;
    }
    prevPagesCountRef.current = pagesList.length;
    pdfHistory.record(pdfHistorySnap);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    singleFile,
    pagesList,
    multipleFiles,
    imageFiles,
    compressionPreset,
    compressionMode,
    compressionDpi,
    compressionTargetKB,
    removeCompressionMetadata,
    pageRangeText,
    watermarkText,
    watermarkPos,
    watermarkColor,
    watermarkOpacity,
    pageNumberPosition,
    cropMarginsPct,
    organizerAddPageNumbers,
    organizerCropEnabled,
    signatureText,
    signaturePos,
    signatureColor,
    signatureTargetPages,
    stampPreset,
    stampTargetPages,
    stampPosition,
    redactMode,
    redactTextContent,
    securityPassword,
    imgOrientation,
    imgPageSize,
    imgMargin,
    imgFilter,
    imageRotations,
    pdfExportImgFormat,
    pdfExportMode,
    flattenMode,
    flattenQuality,
    processing,
    resultUrl,
    compressionResults.length,
    extractedImages.length,
  ]);

  const replaceResultUrl = (next: string | null) => {
    resultUrlOwnerRef.current.replace(next);
    setResultUrlState(next);
  };

  const replaceCompressionResults = (
    nextOrUpdater: CompressionResult[] | ((previous: CompressionResult[]) => CompressionResult[]),
  ) => {
    const previous = compressionResultsOwnerRef.current.current();
    const next = typeof nextOrUpdater === 'function' ? nextOrUpdater(previous) : nextOrUpdater;
    compressionResultsOwnerRef.current.replace(next);
    setCompressionResultsState(next);
  };

  useEffect(() => {
    const resultUrlOwner = resultUrlOwnerRef.current;
    const compressionResultsOwner = compressionResultsOwnerRef.current;
    return () => {
      resultUrlOwner.cleanup();
      compressionResultsOwner.cleanup();
    };
  }, []);

  const reset = () => {
    replaceResultUrl(null);
    setResultName('');
    setResultSize(0);
    setExtractedImages([]);
    setMultipleFiles([]);
    setImageFiles([]);
    setSingleFile(null);
    setPdfTextLayerStatus('unavailable');
    setPagesList([]);
    fileLoadTokenRef.current += 1;
    setBlankPageScan({ status: 'idle', indexes: [], inspected: 0, total: 0 });
    setDraggedQueueIndex(null);
    setShowPassword(false);
    setPdfIsEncrypted(false);
    setSecurityPassword('');
    setProgress(0);
    setProcessing(false);
    replaceCompressionResults([]);
    setOrganizerAddPageNumbers(false);
    setOrganizerCropEnabled(false);
    setImageRotations([]);
  };

  useEffect(() => {
    if (toolId) setActiveTool(toolId);
  }, [toolId]);

  const handleMultipleFilesSelected = async (selectedFiles: File[]) => {
    const pdfFiles = selectedFiles.filter(file => file.type === 'application/pdf' || /\.pdf$/i.test(file.name));
    if (pdfFiles.length === 0) {
      setErrorMessage('Choose PDF documents for this tool.');
      return;
    }
    setProcessing(true);
    setStatusText('Analyzing document structures...');
    const loaded: PdfFileInfo[] = [];
    const known = new Set(multipleFiles.map(({ file }) => `${file.name}:${file.size}:${file.lastModified}`));
    for (const f of pdfFiles) {
      const key = `${f.name}:${f.size}:${f.lastModified}`;
      if (known.has(key)) continue;
      try {
        loaded.push({ file: f, pageCount: await getPdfPageCount(f) });
        known.add(key);
      } catch {
        setErrorMessage(`${f.name} could not be read as a PDF.`);
      }
    }
    setMultipleFiles((prev) => [...prev, ...loaded]);
    setProcessing(false);
  };

  const handleImageFilesSelected = (selectedFiles: File[]) => {
    const images = selectedFiles.filter(file =>
      ['image/png', 'image/jpeg', 'image/webp'].includes(file.type)
      || /\.(png|jpe?g|webp)$/i.test(file.name)
    );
    if (images.length === 0) {
      setErrorMessage('Choose PNG, JPG, or WebP images for Images to PDF.');
      return;
    }
    const known = new Set(imageFiles.map(({ file }) => `${file.name}:${file.size}:${file.lastModified}`));
    const additions = images.filter(file => !known.has(`${file.name}:${file.size}:${file.lastModified}`));
    if (additions.length === 0) {
      setErrorMessage('Those images are already in the sequence.');
      return;
    }
    setErrorMessage(null);
    setImageFiles(previous => [...previous, ...additions.map(file => ({ file, pageCount: 1 }))]);
    setImageRotations(previous => [...previous, ...additions.map(() => 0)]);
  };

  const handleCompressionFilesSelected = async (selectedFiles: File[]) => {
    setProcessing(true);
    setStatusText('Validating PDF documents...');
    const existing = new Set(
      multipleFiles.map(({ file }) => `${file.name}:${file.size}:${file.lastModified}`)
    );
    const loaded: PdfFileInfo[] = [];

    for (const file of selectedFiles) {
      const key = `${file.name}:${file.size}:${file.lastModified}`;
      if (existing.has(key)) continue;
      try {
        const pageCount = await getPdfPageCount(file);
        loaded.push({ file, pageCount });
        existing.add(key);
      } catch (error) {
        console.error(`Could not read ${file.name}`, error);
      }
    }

    setMultipleFiles(prev => [...prev, ...loaded]);
    setProcessing(false);
    setProgress(0);
  };

  const handleSingleFileSelected = async (selectedFiles: File[]) => {
    if (selectedFiles.length === 0) return;
    setProcessing(true);
    setStatusText('Analyzing PDF security & page structure...');
    const f = selectedFiles[0];
    const loadToken = ++fileLoadTokenRef.current;

    const secStatus = await checkPdfEncryptionStatus(f);
    setPdfIsEncrypted(secStatus.isEncrypted);
    setSecurityPassword('');

    const count = secStatus.pageCount;
    setSingleFile({ file: f, pageCount: count });
    setPdfTextLayerStatus(secStatus.isEncrypted ? 'unavailable' : 'checking');
    if (secStatus.isEncrypted) setActiveTool('pdf-unlock');
    else if (activeTool === 'pdf-protect' || activeTool === 'pdf-unlock') setActiveTool('pdf-protect');
    setPageRangeText(`1-${Math.min(count, 3)}`);

    const items: PageItem[] = [];
    for (let i = 0; i < count; i++) {
      items.push({ id: `page-${i}-${Date.now()}`, originalIndex: i, rotation: 0 });
    }
    setPagesList(items);
    if (secStatus.isEncrypted) {
      setBlankPageScan({ status: 'idle', indexes: [], inspected: 0, total: count });
      setProcessing(false);
      return;
    }

    void hasSelectablePdfText(f).then(hasText => {
      if (fileLoadTokenRef.current !== loadToken) return;
      setPdfTextLayerStatus(hasText ? 'available' : 'unavailable');
      if (!hasText) setPdfExportMode(previous => previous === 'markdown' ? 'png' : previous);
    });
    setBlankPageScan({ status: 'scanning', indexes: [], inspected: 0, total: count });
    setProcessing(false);

    const thumbnailScale = count > 150 ? 0.5 : count > 75 ? 0.75 : 1.25;
    const detectedBlankIndexes: number[] = [];
    let assessmentFailed = false;
    renderPdfThumbnails(f, count, thumbnailScale, undefined, (pageIndex, thumbnailUrl, width, height) => {
      if (fileLoadTokenRef.current !== loadToken) return;
      if (!thumbnailUrl) return;
      const pageId = items[pageIndex]?.id;
      setPagesList(previous => previous.map(item => item.id === pageId ? { ...item, thumbnailUrl, width, height } : item));
    }, (pageIndex, isBlank) => {
      if (fileLoadTokenRef.current !== loadToken) return;
      if (isBlank === null) assessmentFailed = true;
      if (isBlank) detectedBlankIndexes.push(pageIndex);
      setBlankPageScan({ status: 'scanning', indexes: [...detectedBlankIndexes], inspected: pageIndex + 1, total: count });
    }).then(thumbs => {
      if (fileLoadTokenRef.current !== loadToken) return;
      if (!thumbs || thumbs.length !== count) assessmentFailed = true;
      if (thumbs && thumbs.length > 0) {
        setPagesList(previous => previous.map(item => {
          const pageIndex = items.findIndex(source => source.id === item.id);
          return pageIndex >= 0 ? { ...item, thumbnailUrl: thumbs[pageIndex] || item.thumbnailUrl } : item;
        }));
      }
      setBlankPageScan({
        status: assessmentFailed ? 'error' : detectedBlankIndexes.length > 0 ? 'ready' : 'none',
        indexes: [...detectedBlankIndexes],
        inspected: count,
        total: count,
      });
    });
  };

  const moveQueueItem = (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= multipleFiles.length) return;
    setMultipleFiles(prev => {
      const copy = [...prev];
      const [moved] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, moved);
      return copy;
    });
  };

  const moveImageQueueItem = (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= imageFiles.length) return;
    setImageFiles(previous => {
      const next = [...previous];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
    setImageRotations(previous => {
      const next = [...previous];
      const [rotation] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, rotation ?? 0);
      return next;
    });
  };

  const selectedPagesInSplit = singleFile ? parsePageRanges(pageRangeText, singleFile.pageCount) : [];
  const isImmersivePdfEditor = Boolean(singleFile || multipleFiles.length > 0 || activeTool === 'pdf-word-to-pdf');

  const togglePageInSplitRange = (pNum: number) => {
    let current = new Set(selectedPagesInSplit);
    if (current.has(pNum)) {
      current.delete(pNum);
    } else {
      current.add(pNum);
    }
    setPageRangeText(formatPageRanges(Array.from(current)));
  };

  const setSplitPreset = (preset: 'all' | 'none' | 'odd' | 'even') => {
    if (!singleFile) return;
    const total = singleFile.pageCount;
    if (preset === 'all') {
      setPageRangeText(`1-${total}`);
    } else if (preset === 'none') {
      setPageRangeText('');
    } else if (preset === 'odd') {
      const odds: number[] = [];
      for (let i = 1; i <= total; i += 2) odds.push(i);
      setPageRangeText(odds.join(', '));
    } else if (preset === 'even') {
      const evens: number[] = [];
      for (let i = 2; i <= total; i += 2) evens.push(i);
      setPageRangeText(evens.join(', '));
    }
  };

  // --- PAGE ORGANIZER ACTIONS ---
  const rotatePage = (idx: number, degreesDelta: number) => {
    setPagesList(prev => prev.map((item, i) => {
      if (i === idx) {
        const nextRot = (item.rotation + degreesDelta + 360) % 360;
        return { ...item, rotation: nextRot };
      }
      return item;
    }));
  };

  const movePage = (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= pagesList.length) return;
    setPagesList(prev => {
      const copy = [...prev];
      const [moved] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, moved);
      return copy;
    });
  };

  const deletePage = (idx: number) => {
    setPagesList(prev => prev.filter((_, i) => i !== idx));
  };

  const rotateAllPages = (degreesDelta: number) => {
    setPagesList(prev => prev.map(item => ({
      ...item,
      rotation: (item.rotation + degreesDelta + 360) % 360
    })));
  };



  const removeBlankPagesFromOrganizer = () => {
    if (!singleFile || blankPageScan.status !== 'ready') return;
    setErrorMessage(null);
    try {
      const blankOriginalIndexes = new Set(blankPageScan.indexes);
      const removableCount = pagesList.filter(page => blankOriginalIndexes.has(page.originalIndex)).length;
      if (removableCount === pagesList.length && removableCount > 0) {
        throw new Error('Every remaining page appears blank. No pages were removed; review the document manually.');
      }
      setPagesList(previous => previous.filter(page => !blankOriginalIndexes.has(page.originalIndex)));
      setBlankPageScan(previous => ({ ...previous, status: 'none', indexes: [] }));
      setProgress(100);
      setStatusText(removableCount === 0 ? 'No blank pages found' : `Removed ${removableCount} blank ${removableCount === 1 ? 'page' : 'pages'}`);
    } catch (error) {
      setErrorMessage(`Blank-page detection failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  // --- RUN ACTIONS ---
  const runResultTask = async ({
    initialProgress,
    status,
    failurePrefix,
    failureFallback,
    task,
  }: {
    initialProgress: number;
    status: string;
    failurePrefix: string;
    failureFallback?: string;
    task: () => Promise<PdfResultTask>;
  }) => {
    setProcessing(true);
    setProgress(initialProgress);
    setErrorMessage(null);
    setStatusText(status);
    try {
      const result = await task();
      setProgress(90);
      setResultSize(result.blob.size);
      replaceResultUrl(URL.createObjectURL(result.blob));
      setResultName(result.name);
      onUploadSuccess();
    } catch (error: unknown) {
      console.error(error);
      setErrorMessage(`${failurePrefix}: ${normalizePdfError(error, failureFallback)}`);
    } finally {
      setProgress(100);
      setProcessing(false);
    }
  };

  const runOrganize = async () => {
    if (!singleFile || pagesList.length === 0) return;
    setProcessing(true); setProgress(30);
    setErrorMessage(null);
    setStatusText('Reorganizing & compiling PDF pages...');
    try {
      const specs: PageOrganizeSpec[] = pagesList.map(item => ({
        originalIndex: item.originalIndex,
        rotation: item.rotation
      }));
      let blob = await reorganizePdfPages(singleFile.file, specs);
      if (organizerCropEnabled) {
        setStatusText('Cropping margins...');
        blob = await cropPdfMargins(new File([blob], singleFile.file.name, { type: 'application/pdf' }), cropMarginsPct);
      }
      if (organizerAddPageNumbers) {
        setStatusText('Adding page numbers...');
        blob = await addPageNumbersToPdf(new File([blob], singleFile.file.name, { type: 'application/pdf' }), pageNumberPosition);
      }
      setProgress(90);
      setResultSize(blob.size);
      replaceResultUrl(URL.createObjectURL(blob));
      setResultName(`${singleFile.file.name.replace('.pdf', '')}_organized.pdf`);
      onUploadSuccess();
    } catch (e: any) {
      console.error(e);
      setErrorMessage(`Page organization failed: ${e?.message || e}`);
    }
    setProgress(100); setProcessing(false);
  };

  const runMerge = async () => {
    if (multipleFiles.length < 2) return;
    await runResultTask({ initialProgress: 30, status: 'Merging PDF files into single document stream...', failurePrefix: 'Merge failed', task: async () => ({
      blob: await mergePdfs(multipleFiles.map(info => info.file)), name: 'merged_document.pdf',
    }) });
  };

  const runSplit = async () => {
    if (!singleFile) return;
    const indices = parsePageRanges(pageRangeText, singleFile.pageCount).map(p => p - 1);
    if (indices.length === 0) {
      setErrorMessage('Invalid page selection: please specify valid page numbers or ranges (e.g. 1-3, 5).');
      return;
    }
    await runResultTask({ initialProgress: 40, status: 'Extracting selected page range...', failurePrefix: 'Extraction failed', task: async () => ({
      blob: await extractPdfPages(singleFile.file, indices), name: `${singleFile.file.name.replace('.pdf', '')}_extracted.pdf`,
    }) });
  };

  const runCompress = async () => {
    if (multipleFiles.length === 0) return;
    replaceCompressionResults([]);
    setProcessing(true);

    const results = new Array<CompressionResult>(multipleFiles.length);
    setStatusText(`Optimizing ${multipleFiles.length} PDF file${multipleFiles.length === 1 ? '' : 's'} across CPU threads...`);

    await runParallelPool(
      multipleFiles,
      async ({ file }, index) => {
        const outputName = `${file.name.replace(/\.pdf$/i, '')}_compressed.pdf`;
        try {
          const blob = await compressPdf(file, {
            preset: compressionPreset,
            mode: compressionMode,
            dpi: compressionDpi,
            targetSizeKB: compressionTargetKB,
            removeMetadata: removeCompressionMetadata,
          });
          results[index] = {
            sourceName: file.name,
            sourceSize: file.size,
            outputName,
            outputSize: blob.size,
            url: URL.createObjectURL(blob),
          };
          return results[index];
        } catch (error) {
          console.error(`Compression failed for ${file.name}`, error);
          results[index] = {
            sourceName: file.name,
            sourceSize: file.size,
            outputName,
            outputSize: 0,
            error: error instanceof Error ? error.message : 'Unable to optimize this PDF',
          };
          return results[index];
        }
      },
      {
        concurrency: getOptimalConcurrency(8, true),
        onProgress: ({ completed, total, index }) => {
          setProgress(Math.round((completed / total) * 100));
          const finishedName = multipleFiles[index]?.file.name ?? '';
          setStatusText(`Optimized ${completed} of ${total}${finishedName ? `: ${finishedName}` : ''}`);
        },
      },
    );
    replaceCompressionResults(results);
    setProgress(100);
    setProcessing(false);
    const successfulCount = results.filter(result => result.url).length;
    if (successfulCount > 0) onUploadSuccess(successfulCount);
  };

  const retryCompressionResult = async (resultIndex: number) => {
    const failed = compressionResults[resultIndex];
    const source = multipleFiles.find(item =>
      item.file.name === failed.sourceName && item.file.size === failed.sourceSize
    )?.file;
    if (!source) return;
    setProcessing(true);
    setProgress(35);
    setStatusText(`Retrying ${source.name}...`);
    try {
      const blob = await compressPdf(source, {
        preset: compressionPreset,
        mode: compressionMode,
        dpi: compressionDpi,
        targetSizeKB: compressionTargetKB,
        removeMetadata: removeCompressionMetadata,
      });
      const replacement: CompressionResult = {
        ...failed,
        outputSize: blob.size,
        url: URL.createObjectURL(blob),
        error: undefined,
      };
      replaceCompressionResults(prev => prev.map((item, index) => index === resultIndex ? replacement : item));
      setProgress(100);
      onUploadSuccess();
    } catch (error) {
      replaceCompressionResults(prev => prev.map((item, index) => index === resultIndex ? {
        ...item,
        error: error instanceof Error ? error.message : 'Unable to optimize this PDF',
      } : item));
    } finally {
      setProcessing(false);
    }
  };

  const runImagesToPdf = async () => {
    if (imageFiles.length === 0) return;
    setProcessing(true); setProgress(40);
    setStatusText('Compiling raster images into vector PDF pages...');
    try {
      const files = imageFiles.map(info => info.file);
      const blob = await imagesToPdf(files, {
        orientation: imgOrientation,
        pageSize: imgPageSize,
        margin: imgMargin,
        filter: imgFilter,
        rotations: imageRotations,
      });
      setProgress(90);
      setResultSize(blob.size);
      replaceResultUrl(URL.createObjectURL(blob));
      setResultName('images_compiled.pdf');
      onUploadSuccess();
    } catch (e: any) {
      console.error(e);
      setErrorMessage(`Conversion failed: ${e?.message || e}`);
    }
    setProgress(100); setProcessing(false);
  };

  const runStamps = async () => {
    if (!singleFile) return;
    await runResultTask({ initialProgress: 45, status: `Stamping ${stampPreset} preset badge onto pages...`, failurePrefix: 'Stamping document failed', task: async () => ({
      blob: await addVectorStampToPdf(singleFile.file, {
        preset: stampPreset,
        targetPages: stampTargetPages,
        position: stampPosition
      }), name: `${singleFile.file.name.replace('.pdf', '')}_stamped.pdf`,
    }) });
  };

  const runFlattenForms = async () => {
    if (!singleFile) return;
    setProcessing(true); setProgress(45);
    setErrorMessage(null);
    setStatusText('Flattening interactive form fields into static vector elements...');
    try {
      const blob = await flattenPdfForm(singleFile.file);
      setProgress(90);
      setResultSize(blob.size);
      replaceResultUrl(URL.createObjectURL(blob));
      setResultName(`${singleFile.file.name.replace(/\.pdf$/i, '')}_forms_flattened.pdf`);
      onUploadSuccess();
    } catch (e: any) {
      console.error(e);
      setErrorMessage(`Form flattening failed: ${e?.message || e}`);
    }
    setProgress(100); setProcessing(false);
  };

  const runFlattenEntire = async () => {
    if (!singleFile) return;
    setProcessing(true); setProgress(45);
    setErrorMessage(null);
    setStatusText('Rendering non-selectable PDF pages at high resolution...');
    try {
      const blob = await flattenPdfCompletely(singleFile.file, flattenQuality);
      setProgress(90);
      setResultSize(blob.size);
      replaceResultUrl(URL.createObjectURL(blob));
      setResultName(`${singleFile.file.name.replace(/\.pdf$/i, '')}_fully_flattened.pdf`);
      onUploadSuccess();
    } catch (e: any) {
      console.error(e);
      setErrorMessage(`PDF rasterization failed: ${e?.message || e}`);
    }
    setProgress(100); setProcessing(false);
  };

  const runOcr = async () => {
    if (!singleFile) return;
    setProcessing(true); setProgress(10);
    setErrorMessage(null);
    setStatusText('Initializing OCR recognition engine...');
    try {
      const blob = await createSearchableOcrPdf(singleFile.file, 'eng', (status, pct) => {
        setStatusText(status);
        setProgress(Math.round(pct));
      });
      setProgress(95);
      setResultSize(blob.size);
      replaceResultUrl(URL.createObjectURL(blob));
      setResultName(`${singleFile.file.name.replace(/\.pdf$/i, '')}_searchable_ocr.pdf`);
      onUploadSuccess();
    } catch (e: any) {
      console.error(e);
      setErrorMessage(`Searchable OCR creation failed: ${e?.message || e}`);
    }
    setProgress(100); setProcessing(false);
  };

  const runFlatten = async () => {
    if (activeTool === 'pdf-flatten-forms') {
      await runFlattenForms();
    } else if (activeTool === 'pdf-flatten-entire') {
      await runFlattenEntire();
    } else if (flattenMode === 'complete') {
      await runFlattenEntire();
    } else {
      await runFlattenForms();
    }
  };

  const runRemoveMetadata = async () => {
    if (!singleFile) return;
    await runResultTask({ initialProgress: 30, status: 'Stripping identifying PDF metadata...', failurePrefix: 'Metadata removal failed', task: async () => ({
      blob: await removePdfMetadata(singleFile.file), name: `${singleFile.file.name.replace(/\.pdf$/i, '')}_cleaned.pdf`,
    }) });
  };

  const runRedact = async () => {
    if (!singleFile) return;
    setProcessing(true); setProgress(45);
    setErrorMessage(null);
    setStatusText('Applying redaction blackout & overlays...');
    try {
      const blob = await annotateOrRedactPdf(singleFile.file, {
        mode: redactMode,
        textOverlay: redactMode === 'text' ? { content: redactTextContent, xPct: 10, yPct: 50 } : undefined,
        redactBox: redactMode === 'redact' ? { xPct: 20, yPct: 20, widthPct: 60, heightPct: 20 } : undefined
      });
      setProgress(90);
      setResultSize(blob.size);
      replaceResultUrl(URL.createObjectURL(blob));
      setResultName(`${singleFile.file.name.replace('.pdf', '')}_redacted.pdf`);
      onUploadSuccess();
    } catch (e: any) {
      console.error(e);
      setErrorMessage(`Redaction failed: ${e?.message || e}`);
    }
    setProgress(100); setProcessing(false);
  };

  const runPdfToImages = async () => {
    if (!singleFile) return;
    if (pdfExportMode === 'markdown') {
      if (pdfTextLayerStatus !== 'available') {
        setErrorMessage('Markdown export is available only when this PDF has selectable text. Use OCR first for scanned documents.');
        return;
      }
      await runPdfToMd();
      return;
    }
    setProcessing(true); setProgress(40);
    setErrorMessage(null);
    setStatusText(`Rendering ${singleFile.pageCount} pages at 300 DPI high-resolution...`);
    try {
      const images = await renderPdfPagesToImages(singleFile.file, pdfExportMode, 2.5);
      setProgress(95);
      setExtractedImages(images);
      onUploadSuccess();
    } catch (e: any) {
      console.error(e);
      setErrorMessage(`PDF to Image rendering failed: ${e?.message || e}`);
    }
    setProgress(100); setProcessing(false);
  };

  const runWatermark = async () => {
    if (!singleFile) return;
    await runResultTask({ initialProgress: 45, status: 'Applying watermark overlay onto document pages...', failurePrefix: 'Watermark addition failed', task: async () => ({
      blob: await watermarkPdfAdvanced(singleFile.file, {
        text: watermarkText,
        color: watermarkColor,
        position: watermarkPos,
        opacity: watermarkOpacity
      }), name: `${singleFile.file.name.replace('.pdf', '')}_watermarked.pdf`,
    }) });
  };

  const runPageNumbers = async () => {
    if (!singleFile) return;
    await runResultTask({ initialProgress: 45, status: 'Injecting page numbers into document footer/header...', failurePrefix: 'Page numbering failed', task: async () => ({
      blob: await addPageNumbersToPdf(singleFile.file, pageNumberPosition), name: `${singleFile.file.name.replace('.pdf', '')}_numbered.pdf`,
    }) });
  };

  const runCrop = async () => {
    if (!singleFile) return;
    await runResultTask({ initialProgress: 45, status: 'Cropping page margins...', failurePrefix: 'Cropping margins failed', task: async () => ({
      blob: await cropPdfMargins(singleFile.file, cropMarginsPct), name: `${singleFile.file.name.replace('.pdf', '')}_cropped.pdf`,
    }) });
  };

  const runSign = async () => {
    if (!singleFile) return;
    await runResultTask({ initialProgress: 45, status: 'Applying digital signature stamp...', failurePrefix: 'Sign document failed', task: async () => ({
      blob: await signPdfDocumentAdvanced(
        singleFile.file,
        signatureText,
        signaturePos,
        signatureColor,
        signatureTargetPages
      ), name: `${singleFile.file.name.replace('.pdf', '')}_signed.pdf`,
    }) });
  };

  const runProtect = async () => {
    if (!singleFile) return;
    await runResultTask({ initialProgress: 45, status: 'Encrypting PDF stream dictionary...', failurePrefix: 'Protection failed', task: async () => ({
      blob: await protectPdfWithPassword(singleFile.file, securityPassword), name: `${singleFile.file.name.replace('.pdf', '')}_protected.pdf`,
    }) });
  };

  const runUnlock = async () => {
    if (!singleFile) return;
    if (!pdfIsEncrypted) {
      setErrorMessage('This PDF is already unlocked.');
      return;
    }
    await runResultTask({ initialProgress: 45, status: 'Decrypting PDF stream & removing password...', failurePrefix: 'Unlock PDF failed', failureFallback: 'Please verify the current password.', task: async () => ({
      blob: await unlockPdfWithPassword(singleFile.file, securityPassword), name: `${singleFile.file.name.replace('.pdf', '')}_unlocked.pdf`,
    }) });
  };

  const runPdfToMd = async () => {
    if (!singleFile) return;
    if (pdfTextLayerStatus !== 'available') {
      setErrorMessage('Markdown export is available only when this PDF has selectable text. Use OCR first for scanned documents.');
      return;
    }
    await runResultTask({ initialProgress: 40, status: 'Extracting PDF text layer & formatting Markdown structure...', failurePrefix: 'PDF to Markdown conversion failed', task: async () => {
      const mdText = await extractPdfMarkdown(singleFile.file);
      const mdBlob = new Blob([mdText], { type: 'text/markdown;charset=utf-8' });
      return { blob: mdBlob, name: `${singleFile.file.name.replace('.pdf', '')}_extracted.md` };
    } });
  };



  const getToolDesc = () => {
    if (!singleFile && multipleFiles.length === 0 && activeTool === 'pdf-organize') {
      return 'Choose a document once, then organize, optimize, secure, or convert it in one workspace';
    }
    if (activeTool === 'pdf-unlock') return 'Remove password protection from an encrypted PDF';
    if (activeTool === 'pdf-to-word') return 'Extract the structured text layer as Markdown';
    for (const group of TOOL_GROUPS) {
      const match = group.items.find(i => i.id === activeTool);
      if (match) return match.desc;
    }
    return 'Choose a PDF tool to edit, organize, protect, or convert a document locally.';
  };

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if (isEditableShortcutTarget(event.target)) return;
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && activeTool === 'pdf-compress' && multipleFiles.length > 0 && !processing) {
        event.preventDefault();
        runCompress();
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's' && compressionResults.some(result => result.url)) {
        event.preventDefault();
        downloadAll(compressionResults.flatMap(result => result.url ? [{ url: result.url, name: result.outputName }] : []));
      }
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  });

  const hasPdfSession = Boolean(singleFile || multipleFiles.length > 0 || imageFiles.length > 0 || resultUrl || compressionResults.length > 0 || extractedImages.length > 0 || processing || activeTool === 'pdf-word-to-pdf' || activeTool === 'pdf-jpg-to-pdf');
  const activePdfSection = activeTool === 'pdf-word-to-pdf'
    ? 'pdf-word-to-pdf'
    : CANVAS_PDF_TOOLS.has(activeTool) ? 'pdf-edit' : 'pdf-organize';

  const selectPdfMode = (tool: string) => {
    setErrorMessage(null);
    setActiveTool(tool);
    window.history.pushState(null, '', pathForTool(tool));
  };

  const pdfEmptyModeSwitcher = (
    <ToolModeSwitcher
      label="PDF sections"
      activeId={activePdfSection}
      options={PDF_MODE_TABS}
      onSelect={selectPdfMode}
    />
  );

  const selectWorkflowTool = (tool: string) => {
    setErrorMessage(null);
    replaceResultUrl(null);
    setResultName('');
    setResultSize(0);
    setExtractedImages([]);
    replaceCompressionResults([]);

    if ((tool === 'pdf-merge' || tool === 'pdf-compress') && singleFile) {
      setMultipleFiles(previous => previous.some(item => item.file === singleFile.file)
        ? previous
        : [{ ...singleFile }, ...previous]);
    } else if (tool !== 'pdf-jpg-to-pdf' && !singleFile && multipleFiles[0]?.file.type.includes('pdf')) {
      void handleSingleFileSelected([multipleFiles[0].file]);
    }

    const resolvedTool = pdfIsEncrypted && tool === 'pdf-protect' ? 'pdf-unlock' : tool;
    setActiveTool(resolvedTool);
    window.history.pushState(null, '', pathForTool(resolvedTool));
  };

  const workflowSelectionValue = ['pdf-unlock', 'pdf-flatten', 'pdf-flatten-forms', 'pdf-flatten-entire', 'pdf-remove-metadata', 'pdf-ocr'].includes(activeTool)
    ? 'pdf-protect'
    : ['pdf-sign', 'pdf-stamps'].includes(activeTool)
      ? 'pdf-watermark'
      : ['pdf-to-word', 'pdf-jpg-to-pdf'].includes(activeTool)
        ? 'pdf-to-image'
        : activeTool;
  const activeWorkflowTool = TOOL_GROUPS.flatMap(group => group.items).find(item => item.id === workflowSelectionValue);

  const { headerFileName, headerFileMeta } = (() => {
    if (activeTool === 'pdf-jpg-to-pdf' && imageFiles.length > 0) {
      const totalBytes = imageFiles.reduce((sum, item) => sum + item.file.size, 0);
      return {
        headerFileName: imageFiles[0].file.name,
        headerFileMeta: `${imageFiles.length} ${imageFiles.length === 1 ? 'image' : 'images'} · ${formatBytes(totalBytes)}`,
      };
    }
    if ((activeTool === 'pdf-merge' || activeTool === 'pdf-compress') && multipleFiles.length > 0) {
      const totalBytes = multipleFiles.reduce((sum, item) => sum + item.file.size, 0);
      const totalPages = multipleFiles.reduce((sum, item) => sum + (item.pageCount || 1), 0);
      return {
        headerFileName: multipleFiles[0].file.name,
        headerFileMeta: `${multipleFiles.length} ${multipleFiles.length === 1 ? 'file' : 'files'} · ${totalPages} ${totalPages === 1 ? 'page' : 'pages'} · ${formatBytes(totalBytes)}`,
      };
    }
    if (singleFile) {
      const pageCount = pagesList.length || singleFile.pageCount;
      return {
        headerFileName: singleFile.file.name,
        headerFileMeta: `${pageCount} ${pageCount === 1 ? 'page' : 'pages'} · ${formatBytes(singleFile.file.size)}`,
      };
    }
    return { headerFileName: undefined, headerFileMeta: undefined };
  })();

  return (
    <div className={`tool-layout pdf-tool-layout ${hasPdfSession ? 'has-active-session' : 'is-empty-session'} ${isImmersivePdfEditor ? 'pdf-tool-layout--immersive' : ''} ${(!['pdf-edit', 'pdf-redact', 'pdf-word-to-pdf'].includes(activeTool) && (singleFile || activeTool === 'pdf-jpg-to-pdf' || (['pdf-merge', 'pdf-compress'].includes(activeTool) && multipleFiles.length > 0))) ? 'pdf-tool-layout--organizer' : ''}`}>
      <ToolHeader
        title="PDF"
        description={getToolDesc()}
        icon={FileText}
        fileName={headerFileName}
        fileMeta={headerFileMeta}
        onUndo={
          !processing && !resultUrl && compressionResults.length === 0 && extractedImages.length === 0 && hasPdfSession
            ? () => pdfHistory.undo()
            : undefined
        }
        onRedo={
          !processing && !resultUrl && compressionResults.length === 0 && extractedImages.length === 0 && hasPdfSession
            ? () => pdfHistory.redo()
            : undefined
        }
        canUndo={Boolean(
          !processing && !resultUrl && compressionResults.length === 0 && extractedImages.length === 0 && hasPdfSession && pdfHistory.canUndo,
        )}
        canRedo={Boolean(
          !processing && !resultUrl && compressionResults.length === 0 && extractedImages.length === 0 && hasPdfSession && pdfHistory.canRedo,
        )}
        onGoHome={() => {
          if (singleFile || multipleFiles.length > 0 || imageFiles.length > 0 || resultUrl || compressionResults.length > 0 || extractedImages.length > 0 || processing) {
            reset();
          } else {
            onGoHome();
          }
        }}
        actions={!processing && !resultUrl && compressionResults.length === 0 && extractedImages.length === 0 ? (
          <div className="pdf-header-actions">
            <ToolModeSwitcher label="PDF sections" activeId={activePdfSection} options={PDF_MODE_TABS} onSelect={selectPdfMode} />
          </div>
        ) : undefined}
      />

      {processing && (
        <div className="tool-processing-stage">
          <ProgressBar progress={progress} statusText={statusText} subText="High-precision client-side PDF document engine" />
        </div>
      )}

      {!processing && !resultUrl && compressionResults.length === 0 && extractedImages.length === 0 && (
        <div className={`tool-upload-frame pdf-tool-workspace grid grid-cols-1 gap-6 items-start ${isSidebarCollapsed ? 'is-collapsed' : ''}`}>
          <div className={`pdf-tool-main ${hasPdfSession && activePdfSection === 'pdf-organize' ? 'space-y-0' : 'space-y-6'} min-w-0 w-full`}>
            {hasPdfSession && activePdfSection === 'pdf-organize' && (singleFile || multipleFiles.length > 0 || imageFiles.length > 0 || activeTool === 'pdf-jpg-to-pdf') && (
              <div className="workspace-shell__ribbon-tabs-bar pdf-tools__mode-ribbon" role="tablist" aria-label="PDF tools ribbon">
                {PDF_TOOLS_RIBBON_TABS.map(tab => {
                  const isTabActive = (tab.matches as readonly string[]).includes(activeTool);
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={isTabActive}
                      onClick={() => selectWorkflowTool(tab.id)}
                      className={`workspace-shell__ribbon-tab ${isTabActive ? 'is-active' : ''}`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            )}
            {errorMessage && (
              <ErrorBanner
                message={errorMessage}
                onDismiss={() => setErrorMessage(null)}
              />
            )}

            {/* 0. EDIT PDF & REDACT WORKSPACE */}
            {(activeTool === 'pdf-edit' || activeTool === 'pdf-redact') && (
              <div className="space-y-6">
                {!singleFile ? (
                  <FileUploader
                    accept=".pdf"
                    label={activeTool === 'pdf-redact' ? "Select PDF file to redact sensitive content" : "Select PDF file to edit"}
                    subLabel={activeTool === 'pdf-redact' ? "Draw visual blackout boxes, text censorship overlays & redact sensitive areas with 100% precision" : "Add shapes, annotations, text, lines, border & fill colors, opacity, rotation & side element layers"}
                    watermarkLabel="PDF"
                    modeSwitcher={pdfEmptyModeSwitcher}
                    toolTitle={activeTool === 'pdf-redact' ? 'PDF Redactor' : 'PDF Editor'}
                    toolDescription={
                      activeTool === 'pdf-redact'
                        ? 'Permanently cover sensitive passages with blackout boxes, whiteouts & flattened export.'
                        : 'Annotate pages with text, shapes, highlights, stamps, digital signatures & watermarks.'
                    }
                    toolEngine="PDF.js + pdf-lib"
                    onFilesSelected={handleSingleFileSelected}
                    maxSizeMB={200}
                  />
                ) : (
                  <Suspense fallback={
                    <div className="hw-loading-workbench !min-h-[60vh]" role="status" aria-label="Loading PDF editor">
                      <div className="hw-loading-workbench__status"><span className="hw-loading-workbench__dot" aria-hidden="true" /><span>INITIALIZING PDF CANVAS</span></div>
                      <Skeleton className="h-11 w-full" />
                      <div className="grid grid-cols-1 lg:grid-cols-[16rem_1fr] gap-4">
                        <Skeleton className="h-96 w-full" />
                        <Skeleton className="h-96 w-full" />
                      </div>
                    </div>
                  }>
                    <AnimatedContent distance={10} duration={0.24} trigger="mount" animateOpacity className="w-full h-full flex-1 flex flex-col min-h-0">
                      <PdfEditor
                        file={singleFile.file}
                        mode={activeTool === 'pdf-redact' ? 'redact' : 'edit'}
                        onGoHome={reset}
                        onSelectTool={tool => {
                          selectPdfMode(tool);
                        }}
                        onSaveSuccess={() => onUploadSuccess(1)}
                      />
                    </AnimatedContent>
                  </Suspense>
                )}
              </div>
            )}

            {/* MARKDOWN EDITOR WORKSPACE */}
            {activeTool === 'pdf-word-to-pdf' && (
              <Suspense fallback={
                <div className="hw-loading-workbench !min-h-[60vh]" role="status" aria-label="Loading Markdown editor">
                  <div className="hw-loading-workbench__status"><span className="hw-loading-workbench__dot" aria-hidden="true" /><span>LOADING MARKDOWN STUDIO</span></div>
                  <Skeleton className="h-11 w-full" />
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <Skeleton className="h-96 w-full" />
                    <Skeleton className="h-96 w-full" />
                  </div>
                </div>
              }>
                <AnimatedContent distance={10} duration={0.24} trigger="mount" animateOpacity className="w-full h-full flex-1 flex flex-col min-h-0">
                  <MarkdownEditor
                    onGoHome={() => {
                      reset();
                      onGoHome();
                    }}
                    onSelectTool={selectPdfMode}
                    onExportSuccess={() => onUploadSuccess(1)}
                  />
                </AnimatedContent>
              </Suspense>
            )}

            {/* 1. VISUAL PAGE ORGANIZER WORKSPACE */}
            {activeTool === 'pdf-organize' && (
              <div className="space-y-6">
                {!singleFile ? (
                  <FileUploader
                    accept=".pdf"
                    label="Choose a PDF to open the tools workspace"
                    subLabel="Upload once, then organize pages or switch to optimization, security, and conversion tools"
                    watermarkLabel="PDF"
                    modeSwitcher={pdfEmptyModeSwitcher}
                    toolTitle="PDF Tools Workbench"
                    toolDescription={getToolDesc()}
                    toolEngine="PDF.js + pdf-lib"
                    onFilesSelected={handleSingleFileSelected}
                    maxSizeMB={200}
                  />
                ) : (
                  <PageOrganizer
                    singleFile={singleFile}
                    pagesList={pagesList}
                    onRotatePage={rotatePage}
                    onRotateAll={rotateAllPages}
                    onMovePage={movePage}
                    onDeletePage={deletePage}
                    onReset={reset}
                    onRunOrganize={runOrganize}
                    onRemoveBlankPages={removeBlankPagesFromOrganizer}
                    blankPageStatus={blankPageScan.status}
                    blankPageCount={pagesList.filter(page => blankPageScan.indexes.includes(page.originalIndex)).length}
                    addPageNumbers={organizerAddPageNumbers}
                    onAddPageNumbersChange={setOrganizerAddPageNumbers}
                    pageNumberPosition={pageNumberPosition}
                    onPageNumberPositionChange={setPageNumberPosition}
                    cropEnabled={organizerCropEnabled}
                    onCropEnabledChange={setOrganizerCropEnabled}
                    cropMarginsPct={cropMarginsPct}
                    onCropMarginsChange={setCropMarginsPct}
                  />
                )}
              </div>
            )}

            {/* 2. MERGE PDF WORKSPACE */}
            {activeTool === 'pdf-merge' && (
              <div className="space-y-6">
                {multipleFiles.length === 0 ? (
                  <FileUploader
                    accept=".pdf"
                    multiple={true}
                    label="Upload PDF files to merge"
                    subLabel="Choose multiple PDF documents to compile sequentially in order"
                    watermarkLabel="PDF"
                    modeSwitcher={pdfEmptyModeSwitcher}
                    toolTitle="Merge PDFs"
                    toolDescription="Combine multiple PDF documents in drag-and-drop sequence into one merged PDF."
                    toolEngine="pdf-lib Combiner"
                    onFilesSelected={handleMultipleFilesSelected}
                    maxSizeMB={150}
                  />
                ) : (
                  <MergePanel
                    multipleFiles={multipleFiles}
                    draggedQueueIndex={draggedQueueIndex}
                    onMoveQueueItem={moveQueueItem}
                    onRemoveQueueItem={(idx) => setMultipleFiles(prev => prev.filter((_, i) => i !== idx))}
                    onSetDraggedQueueIndex={setDraggedQueueIndex}
                    onAddFiles={handleMultipleFilesSelected}
                    onClearQueue={reset}
                    onRunMerge={runMerge}
                  />
                )}
              </div>
            )}

            {/* 3. IMAGES TO PDF WORKSPACE */}
            {activeTool === 'pdf-jpg-to-pdf' && (
              <div className="space-y-6">
                <ImagesToPdfPanel
                  multipleFiles={imageFiles}
                  imgFilter={imgFilter}
                  setImgFilter={setImgFilter}
                  imgOrientation={imgOrientation}
                  setImgOrientation={setImgOrientation}
                  imgPageSize={imgPageSize}
                  setImgPageSize={setImgPageSize}
                  imgMargin={imgMargin}
                  setImgMargin={setImgMargin}
                  onMoveItem={moveImageQueueItem}
                  onRemoveItem={(idx) => {
                    setImageFiles(prev => prev.filter((_, i) => i !== idx));
                    setImageRotations(prev => prev.filter((_, i) => i !== idx));
                  }}
                  onAddFiles={handleImageFilesSelected}
                  onClearAll={() => {
                    setImageFiles([]);
                    setImageRotations([]);
                  }}
                  onRunConvert={runImagesToPdf}
                  rotations={imageRotations}
                  onRotateItem={(idx) => setImageRotations(previous => previous.map((rotation, index) => index === idx ? (rotation + 90) % 360 : rotation))}
                  onSwitchToExport={() => selectWorkflowTool('pdf-to-image')}
                />
              </div>
            )}

            {/* BULK PDF COMPRESSION WORKSPACE */}
            {activeTool === 'pdf-compress' && (
              <div className="space-y-6">
                {multipleFiles.length === 0 ? (
                  <FileUploader
                    accept=".pdf,application/pdf"
                    multiple={true}
                    label="Upload PDF files to compress"
                    subLabel="Reduce file size with custom compression presets"
                    watermarkLabel="PDF"
                    modeSwitcher={pdfEmptyModeSwitcher}
                    toolTitle="Compress PDFs"
                    toolDescription="Optimize streams losslessly, downsample DPI, or target a custom file size in batches."
                    toolEngine="Lossless + DPI Engine"
                    onFilesSelected={handleCompressionFilesSelected}
                    maxSizeMB={500}
                  />
                ) : (
                  <PdfCompressPanel
                    multipleFiles={multipleFiles}
                    compressionPreset={compressionPreset}
                    setCompressionPreset={setCompressionPreset}
                    compressionMode={compressionMode}
                    setCompressionMode={setCompressionMode}
                    compressionDpi={compressionDpi}
                    setCompressionDpi={setCompressionDpi}
                    compressionTargetKB={compressionTargetKB}
                    setCompressionTargetKB={setCompressionTargetKB}
                    removeCompressionMetadata={removeCompressionMetadata}
                    setRemoveCompressionMetadata={setRemoveCompressionMetadata}
                    draggedQueueIndex={draggedQueueIndex}
                    setDraggedQueueIndex={setDraggedQueueIndex}
                    onMoveQueueItem={moveQueueItem}
                    onRemoveQueueItem={(idx) => setMultipleFiles(prev => prev.filter((_, i) => i !== idx))}
                    onFilesSelected={handleCompressionFilesSelected}
                    onClearAll={reset}
                    onRunCompress={runCompress}
                  />
                )}
              </div>
            )}

            {/* 4. SINGLE FILE TOOL CONFIGURATOR WORKSPACE WITH REAL-TIME PREVIEW */}
            {['pdf-split', 'pdf-watermark', 'pdf-page-numbers', 'pdf-protect', 'pdf-unlock', 'pdf-remove-metadata', 'pdf-remove-blank-pages', 'pdf-rotate', 'pdf-extract-text', 'pdf-sign', 'pdf-to-word', 'pdf-crop-tool', 'pdf-stamps', 'pdf-flatten', 'pdf-flatten-forms', 'pdf-flatten-entire', 'pdf-ocr', 'pdf-to-image'].includes(activeTool) && (
              <div className="space-y-6">
                {!singleFile ? (
                  <FileUploader
                    accept=".pdf"
                    label="Upload PDF document to configure"
                    subLabel="Supports stamps, form flattening, redaction & 300 DPI exports"
                    watermarkLabel="PDF"
                    modeSwitcher={pdfEmptyModeSwitcher}
                    toolTitle={activeWorkflowTool?.label || 'PDF Configurator'}
                    toolDescription={getToolDesc()}
                    toolEngine="PDF.js + pdf-lib"
                    onFilesSelected={handleSingleFileSelected}
                    maxSizeMB={200}
                  />
                ) : (
                  <PdfSingleConfigurator
                    singleFile={singleFile}
                    activeTool={activeTool}
                    onSelectTool={selectWorkflowTool}
                    pagesList={pagesList}
                    onReset={reset}
                    onRunAction={() => {
                      if (activeTool === 'pdf-split') runSplit();
                      else if (activeTool === 'pdf-watermark') runWatermark();
                      else if (activeTool === 'pdf-page-numbers') runPageNumbers();
                      else if (activeTool === 'pdf-protect') runProtect();
                      else if (activeTool === 'pdf-unlock') runUnlock();
                      else if (activeTool === 'pdf-remove-metadata') runRemoveMetadata();
                      else if (activeTool === 'pdf-sign') runSign();
                      else if (activeTool === 'pdf-to-word') runPdfToMd();
                      else if (activeTool === 'pdf-crop-tool') runCrop();
                      else if (activeTool === 'pdf-stamps') runStamps();
                      else if (activeTool === 'pdf-flatten' || activeTool === 'pdf-flatten-forms' || activeTool === 'pdf-flatten-entire') runFlatten();
                      else if (activeTool === 'pdf-ocr') runOcr();
                      else if (activeTool === 'pdf-redact') runRedact();
                      else if (activeTool === 'pdf-to-image') runPdfToImages();
                    }}
                    stampPreset={stampPreset}
                    setStampPreset={setStampPreset}
                    stampPosition={stampPosition}
                    setStampPosition={setStampPosition}
                    stampTargetPages={stampTargetPages}
                    setStampTargetPages={setStampTargetPages}
                    pageNumberPosition={pageNumberPosition}
                    setPageNumberPosition={setPageNumberPosition}
                    cropMarginsPct={cropMarginsPct}
                    setCropMarginsPct={setCropMarginsPct}
                    signatureText={signatureText}
                    setSignatureText={setSignatureText}
                    signaturePos={signaturePos}
                    setSignaturePos={setSignaturePos}
                    signatureColor={signatureColor}
                    setSignatureColor={setSignatureColor}
                    signatureTargetPages={signatureTargetPages}
                    setSignatureTargetPages={setSignatureTargetPages}
                    pdfExportMode={pdfExportMode}
                    pdfTextLayerStatus={pdfTextLayerStatus}
                    setPdfExportMode={mode => {
                      setPdfExportMode(mode);
                      if (mode !== 'markdown') setPdfExportImgFormat(mode);
                    }}
                    flattenMode={flattenMode}
                    setFlattenMode={setFlattenMode}
                    flattenQuality={flattenQuality}
                    setFlattenQuality={setFlattenQuality}
                    redactMode={redactMode}
                    setRedactMode={setRedactMode}
                    redactTextContent={redactTextContent}
                    setRedactTextContent={setRedactTextContent}
                    pageRangeText={pageRangeText}
                    setPageRangeText={setPageRangeText}
                    selectedPagesInSplit={selectedPagesInSplit}
                    togglePageInSplitRange={togglePageInSplitRange}
                    setSplitPreset={setSplitPreset}
                    watermarkText={watermarkText}
                    setWatermarkText={setWatermarkText}
                    watermarkPos={watermarkPos}
                    setWatermarkPos={setWatermarkPos}
                    watermarkColor={watermarkColor}
                    setWatermarkColor={setWatermarkColor}
                    watermarkOpacity={watermarkOpacity}
                    setWatermarkOpacity={setWatermarkOpacity}
                    securityPassword={securityPassword}
                    setSecurityPassword={setSecurityPassword}
                    showPassword={showPassword}
                    setShowPassword={setShowPassword}
                    pdfIsEncrypted={pdfIsEncrypted}
                  />
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* RESULT VIEWS */}
      {!processing && (
        <PdfResultViews
          resultUrl={resultUrl}
          resultName={resultName}
          resultSize={resultSize}
          extractedImages={extractedImages}
          pdfExportImgFormat={pdfExportImgFormat}
          compressionResults={compressionResults}
          multipleFiles={multipleFiles}
          onRetryCompression={retryCompressionResult}
          onReset={reset}
        />
      )}
    </div>
  );
};
