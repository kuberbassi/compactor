import { useEffect, useMemo, useRef, useState } from 'react';
import { FileUploader } from '../../components/Common/FileUploader';
import { ToolHeader } from '../../components/Common/ToolHeader';
import { ToolModeSwitcher } from '../../components/Common/ToolModeSwitcher';
import { ResultDownloadButton } from '../../components/Common/ResultDownloadButton';
import HoldButton from '../../components/HoldButton';
import { formatBytes } from '../../utils/image';
import { isTauriDesktop } from '../../utils/desktopBridge';
import {
  getCommonSupportedTargets,
  getFileExtension,
  getPreferredTarget,
  isSupportedSourceFormat,
  SUPPORTED_SOURCE_FORMATS,
} from '../../utils/conversionCapabilities';
import { appendUniqueFiles, downloadAll, downloadAsZip, fileIdentity, makeUniqueNames } from '../../utils/batch';
import { createAsyncMutex, getOptimalConcurrency, runParallelPool } from '../../utils/parallelPool';
import { convertUniversalFile } from '../../utils/universalConversion';
import {
  AlertCircle,
  Archive,
  Ban as ProhibitIcon,
  CheckCircle2,
  Download,
  File as FileIcon,
  GripVertical,
  Lightbulb as BulbIcon,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  X,
  Zap as ZapIcon,
} from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import AnimatedContent from '../../components/AnimatedContent';
import SlideCommit from '../../components/SlideCommit';
import CallChip from '../../components/CallChip';
import { moveQueueItem } from '../ImageTools/imagePdfQueue';
import { useActionHistory } from '../../hooks/useActionHistory';

const FORMAT_CATEGORIES = {
  video: [
    'mp4', 'webm', 'mov', 'mkv', 'avi', 'flv',
    'mpeg', 'mpg', 'ts', 'm2ts', 'wmv', 'asf', 'ogv',
    '3gp', '3g2', 'm4v', 'f4v', 'vob', 'gif',
  ],
  audio: [
    'mp3', 'wav', 'aac', 'flac', 'm4a', 'ogg',
    'opus', 'weba', 'wma', 'aiff', 'aif', 'alac',
    'mka', 'ac3', 'dts', 'amr',
  ],
  image: ['jpg', 'jpeg', 'png', 'webp', 'avif', 'bmp', 'ico', 'svg', 'tiff', 'tif', 'tga'],
  document: ['pdf', 'docx', 'doc', 'pptx', 'ppt', 'xlsx', 'xls', 'txt', 'md', 'html', 'rtf'],
  data: ['csv', 'tsv', 'json', 'xml', 'yaml', 'yml'],
};

type QueueStatus = 'pending' | 'processing' | 'completed' | 'error';

interface QueueResult {
  blob: Blob;
  url: string;
  name: string;
}

interface QueueItem {
  id: string;
  file: File;
  extension: string;
  status: QueueStatus;
  progress: number;
  statusText: string;
  error?: string;
  result?: QueueResult;
}

interface UniversalConverterProps {
  onGoHome: () => void;
  onSelectTool?: (toolId: string) => void;
  onUploadSuccess: () => void;
  initialTargetFormat?: string;
  title?: string;
  description?: string;
}

const categoryForFormat = (format: string): string =>
  Object.entries(FORMAT_CATEGORIES).find(([, formats]) => formats.includes(format))?.[0] || 'document';

export const UniversalConverter: React.FC<UniversalConverterProps> = ({
  onGoHome,
  onSelectTool = () => undefined,
  onUploadSuccess,
  initialTargetFormat,
  title = 'Convert Files',
  description = 'Convert files privately in your browser with zero server uploads.',
}) => {
  const [items, setItems] = useState<QueueItem[]>([]);
  const [targetCategory, setTargetCategory] = useState(() => categoryForFormat(initialTargetFormat || 'png'));
  const [targetFormat, setTargetFormat] = useState(initialTargetFormat || 'png');
  const [searchQuery, setSearchQuery] = useState('');
  const [processing, setProcessing] = useState(false);
  const [overallProgress, setOverallProgress] = useState(0);
  const [statusText, setStatusText] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [hasRun, setHasRun] = useState(false);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const draggedIndexRef = useRef<number | null>(null);
  const stopRequestedRef = useRef(false);
  const resultUrlsRef = useRef(new Set<string>());
  const isRestoringHistoryRef = useRef(false);
  const hadSessionRef = useRef(false);

  const converterHistorySnap = {
    items: items.map(item => ({ id: item.id, file: item.file, extension: item.extension })),
    targetCategory,
    targetFormat,
  };

  const converterHistory = useActionHistory<typeof converterHistorySnap>(converterHistorySnap, {
    maxEntries: 50,
    enableShortcuts: Boolean(!hasRun && !processing && items.length > 0),
    isEqual: (a, b) =>
      a.targetCategory === b.targetCategory &&
      a.targetFormat === b.targetFormat &&
      a.items.length === b.items.length &&
      a.items.every((item, idx) => item.id === b.items[idx]?.id),
    onRestore: (snap) => {
      isRestoringHistoryRef.current = true;
      setItems(
        snap.items.map(entry => ({
          id: entry.id,
          file: entry.file,
          extension: entry.extension,
          status: 'pending' as const,
          progress: 0,
          statusText: 'Waiting',
        })),
      );
      setTargetCategory(snap.targetCategory);
      setTargetFormat(snap.targetFormat);
      queueMicrotask(() => {
        isRestoringHistoryRef.current = false;
      });
    },
  });

  useEffect(() => {
    const active = items.length > 0 && !hasRun;
    if (!active) {
      if (items.length === 0) hadSessionRef.current = false;
      return;
    }
    if (processing || isRestoringHistoryRef.current) return;
    if (!hadSessionRef.current) {
      hadSessionRef.current = true;
      converterHistory.reset(converterHistorySnap);
      return;
    }
    converterHistory.record(converterHistorySnap);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, targetCategory, targetFormat, processing, hasRun]);

  const files = useMemo(() => items.map(item => item.file), [items]);
  const totalBytes = useMemo(() => files.reduce((sum, file) => sum + file.size, 0), [files]);
  const supportedTargets = useMemo(() => getCommonSupportedTargets(files), [files]);
  const completedItems = items.filter(item => item.status === 'completed' && item.result);
  const failedItems = items.filter(item => item.status === 'error');

  useEffect(() => () => {
    resultUrlsRef.current.forEach(url => URL.revokeObjectURL(url));
    resultUrlsRef.current.clear();
  }, []);

  useEffect(() => {
    if (!initialTargetFormat || items.length > 0) return;
    setTargetFormat(initialTargetFormat);
    setTargetCategory(categoryForFormat(initialTargetFormat));
  }, [initialTargetFormat, items.length]);

  const updateItem = (id: string, patch: Partial<QueueItem>) => {
    setItems(current => current.map(item => item.id === id ? { ...item, ...patch } : item));
  };

  const handleFilesSelected = (incoming: File[]) => {
    const uniqueFiles = appendUniqueFiles(files, incoming);
    const duplicateCount = files.length + incoming.length - uniqueFiles.length;
    const accepted = [...files];
    const rejected: string[] = [];

    uniqueFiles.slice(files.length).forEach(file => {
      const extension = getFileExtension(file);
      if (!isSupportedSourceFormat(extension)) {
        rejected.push(file.name);
        return;
      }
      const candidate = [...accepted, file];
      if (accepted.length > 0 && getCommonSupportedTargets(candidate).size === 0) {
        rejected.push(file.name);
        return;
      }
      accepted.push(file);
    });

    const acceptedNewFiles = accepted.slice(files.length);
    if (acceptedNewFiles.length > 0) {
      const newItems = acceptedNewFiles.map(file => ({
        id: fileIdentity(file),
        file,
        extension: getFileExtension(file),
        status: 'pending' as const,
        progress: 0,
        statusText: 'Waiting',
      }));
      setItems(current => [...current, ...newItems]);

      const nextTargets = getCommonSupportedTargets(accepted);
      const preferredIntentTarget = initialTargetFormat && nextTargets.has(initialTargetFormat) ? initialTargetFormat : undefined;
      const nextTarget = preferredIntentTarget || (nextTargets.has(targetFormat) ? targetFormat : getPreferredTarget(accepted, nextTargets));
      setTargetFormat(nextTarget);
      setTargetCategory(categoryForFormat(nextTarget));
      setHasRun(false);
    }

    const notices: string[] = [];
    if (duplicateCount > 0) notices.push(`${duplicateCount} duplicate ${duplicateCount === 1 ? 'file was' : 'files were'} skipped.`);
    if (rejected.length > 0) notices.push(`${rejected.length} ${rejected.length === 1 ? 'file does' : 'files do'} not share a conversion target with this queue: ${rejected.join(', ')}`);
    setErrorMessage(notices.join(' '));
  };

  const removeItem = (id: string) => {
    setItems(current => {
      const removed = current.find(item => item.id === id);
      if (removed?.result) {
        URL.revokeObjectURL(removed.result.url);
        resultUrlsRef.current.delete(removed.result.url);
      }
      const next = current.filter(item => item.id !== id);
      const targets = getCommonSupportedTargets(next.map(item => item.file));
      if (next.length > 0 && !targets.has(targetFormat)) {
        const nextTarget = getPreferredTarget(next.map(item => item.file), targets);
        setTargetFormat(nextTarget);
        setTargetCategory(categoryForFormat(nextTarget));
      }
      return next;
    });
    setErrorMessage('');
  };

  const reorderQueue = (from: number, to: number) => {
    setItems(current => moveQueueItem(current, from, to));
  };

  const reset = () => {
    resultUrlsRef.current.forEach(url => URL.revokeObjectURL(url));
    resultUrlsRef.current.clear();
    setItems([]);
    setTargetFormat('png');
    setTargetCategory('image');
    setSearchQuery('');
    setOverallProgress(0);
    setProcessing(false);
    setHasRun(false);
    setErrorMessage('');
    stopRequestedRef.current = false;
  };

  const startConversion = async (onlyIds?: string[]) => {
    const selected = items.filter(item =>
      onlyIds ? onlyIds.includes(item.id) : item.status === 'pending' || item.status === 'error',
    );
    if (selected.length === 0 || !supportedTargets.has(targetFormat)) return;

    setProcessing(true);
    setHasRun(false);
    setErrorMessage('');
    setOverallProgress(0);
    stopRequestedRef.current = false;

    const existingNames = items.flatMap(item => item.result ? [item.result.name] : []);
    const plannedNames = selected.map(item => `${item.file.name.replace(/\.[^/.]+$/, '')}.${targetFormat}`);
    const uniqueBatchNames = makeUniqueNames([...existingNames, ...plannedNames]).slice(existingNames.length);
    const requiresSingleFFmpeg = (FORMAT_CATEGORIES.video as readonly string[]).includes(targetFormat)
      || (['mp3', 'aac', 'ogg', 'flac', 'm4a'] as readonly string[]).includes(targetFormat);
    const ffmpegMutex = createAsyncMutex();
    const itemProgressMap = new Map<string, number>();

    const updateAggregateProgress = () => {
      const sum = selected.reduce((acc, item) => acc + (itemProgressMap.get(item.id) ?? 0), 0);
      setOverallProgress(Math.round(sum / selected.length));
    };

    await runParallelPool(
      selected,
      async (item, index) => {
        if (item.result) {
          URL.revokeObjectURL(item.result.url);
          resultUrlsRef.current.delete(item.result.url);
        }
        itemProgressMap.set(item.id, 0);
        updateItem(item.id, { status: 'processing', progress: 0, statusText: 'Starting...', error: undefined, result: undefined });
        setStatusText(`Converting ${index + 1} of ${selected.length}: ${item.file.name}`);

        const runConvert = () => convertUniversalFile(item.file, targetFormat, (percent, status) => {
          itemProgressMap.set(item.id, percent);
          updateItem(item.id, { progress: percent, statusText: status });
          updateAggregateProgress();
        });

        try {
          const converted = requiresSingleFFmpeg
            ? await ffmpegMutex.withLock(runConvert)
            : await runConvert();
          const finalName = uniqueBatchNames[index] || converted.name;
          const url = URL.createObjectURL(converted.blob);
          resultUrlsRef.current.add(url);
          itemProgressMap.set(item.id, 100);
          updateItem(item.id, {
            status: 'completed',
            progress: 100,
            statusText: 'Completed',
            result: { blob: converted.blob, url, name: finalName },
          });
          updateAggregateProgress();
          onUploadSuccess();
          return converted;
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          itemProgressMap.set(item.id, 100);
          updateItem(item.id, { status: 'error', progress: 100, statusText: 'Failed', error: message });
          updateAggregateProgress();
          throw error;
        }
      },
      {
        concurrency: requiresSingleFFmpeg ? 1 : getOptimalConcurrency(16, true),
        shouldCancel: () => stopRequestedRef.current,
      },
    );

    if (stopRequestedRef.current) {
      setStatusText('Queue stopped. Unprocessed files are still waiting.');
    } else {
      setStatusText('Batch conversion complete.');
    }
    setProcessing(false);
    setHasRun(true);
  };

  const trimmedSearch = searchQuery.trim().toLowerCase();
  const isGlobalSearch = trimmedSearch.length > 0;
  const displayedFormats: Array<{ format: string; category: string }> = useMemo(() => {
    if (isGlobalSearch) {
      const seen = new Set<string>();
      const matches: Array<{ format: string; category: string }> = [];
      Object.entries(FORMAT_CATEGORIES).forEach(([category, formats]) => {
        formats.forEach((format) => {
          if (seen.has(format)) return;
          if (format.includes(trimmedSearch) || category.includes(trimmedSearch)) {
            seen.add(format);
            matches.push({ format, category });
          }
        });
      });
      return matches.sort((a, b) => Number(supportedTargets.has(b.format)) - Number(supportedTargets.has(a.format)));
    }

    const categoryFormats = FORMAT_CATEGORIES[targetCategory as keyof typeof FORMAT_CATEGORIES] || [];
    return categoryFormats
      .map(format => ({ format, category: targetCategory }))
      .sort((a, b) => Number(supportedTargets.has(b.format)) - Number(supportedTargets.has(a.format)));
  }, [isGlobalSearch, trimmedSearch, targetCategory, supportedTargets]);

  const totalCompletedOutputBytes = completedItems.reduce((sum, item) => sum + (item.result?.blob.size || 0), 0);
  const totalCompletedInputBytes = completedItems.reduce((sum, item) => sum + item.file.size, 0);
  const savedBatchBytes = totalCompletedInputBytes - totalCompletedOutputBytes;
  const savedBatchPct = totalCompletedInputBytes > 0
    ? Math.round((Math.abs(savedBatchBytes) / totalCompletedInputBytes) * 100)
    : 0;

  const distinctExtensions = Array.from(new Set(items.map(item => item.extension)));
  const acceptString = SUPPORTED_SOURCE_FORMATS.map(ext => `.${ext}`).join(',');

  const renderAddFilesInput = () => (
    <input
      type="file"
      multiple
      accept={acceptString}
      className="hidden"
      onChange={e => {
        if (e.target.files && e.target.files.length > 0) {
          handleFilesSelected(Array.from(e.target.files));
          e.target.value = '';
        }
      }}
    />
  );

  return (
    <div className={`tool-layout converter-tool-layout ${items.length > 0 || processing || hasRun ? 'has-active-session' : 'is-empty-session'}`}>
      <ToolHeader
        title={title}
        description={description}
        icon={RefreshCw}
        fileName={items.length === 1 ? items[0].file.name : items.length > 1 ? `${items.length} files in queue` : undefined}
        fileMeta={items.length ? formatBytes(totalBytes) : undefined}
        onUndo={!hasRun && !processing && items.length > 0 ? () => converterHistory.undo() : undefined}
        onRedo={!hasRun && !processing && items.length > 0 ? () => converterHistory.redo() : undefined}
        canUndo={Boolean(!hasRun && !processing && items.length > 0 && converterHistory.canUndo)}
        canRedo={Boolean(!hasRun && !processing && items.length > 0 && converterHistory.canRedo)}
        onGoHome={() => (items.length > 0 || processing || hasRun ? reset() : onGoHome())}
        actions={!processing && !hasRun ? <ToolModeSwitcher
          label="File tools"
          activeId="universal-converter"
          options={[
            { id: 'universal-converter', label: 'Convert' },
            { id: 'metadata-editor', label: 'Details' },
            { id: 'archive-hash-tool', label: 'Archive & Hash' },
          ]}
          onSelect={onSelectTool}
        /> : undefined}
      />

      {!hasRun && items.length === 0 && (
        <div className="tool-upload-frame mx-auto w-full max-w-5xl">
          <div className="space-y-6">
            {errorMessage && (
              <Card role="alert" className="border-amber-500/40 bg-amber-950/20 p-4">
                <div className="flex items-start gap-3">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                  <p className="min-w-0 text-xs leading-relaxed text-amber-100">{errorMessage}</p>
                </div>
              </Card>
            )}

            <FileUploader
              accept={acceptString}
              multiple
              label="Select files to convert"
              subLabel="Choose compatible files that share at least one output format"
              watermarkLabel="CONVERT"
              modeSwitcher={
                <ToolModeSwitcher
                  label="File tools"
                  activeId="universal-converter"
                  options={[
                    { id: 'universal-converter', label: 'Convert' },
                    { id: 'metadata-editor', label: 'Details' },
                    { id: 'archive-hash-tool', label: 'Archive & Hash' },
                  ]}
                  onSelect={onSelectTool}
                />
              }
              toolTitle="Universal Converter"
              toolDescription="Batch convert compatible video, audio, image, PDF, Office, Markdown, CSV & JSON files locally."
              toolEngine={isTauriDesktop() ? 'Native + Local Codecs' : 'Browser Codecs + Docs'}
              onFilesSelected={handleFilesSelected}
              maxSizeMB={10240}
            />
          </div>
        </div>
      )}

      {!hasRun && items.length > 0 && (
        <div className="flex flex-col flex-1 min-h-0 h-full overflow-hidden">
          {/* Ribbon Category Tabs Bar */}
          <div className="workspace-shell__ribbon-tabs-bar" role="tablist" aria-label="Converter category ribbon tabs">
            {Object.keys(FORMAT_CATEGORIES).map(category => {
              const categoryFormats = FORMAT_CATEGORIES[category as keyof typeof FORMAT_CATEGORIES];
              const hasSupported = categoryFormats.some(format => supportedTargets.has(format));
              const isSelected = targetCategory === category;
              return (
                <button
                  key={category}
                  type="button"
                  role="tab"
                  disabled={!hasSupported || processing}
                  aria-selected={isSelected}
                  onClick={() => {
                    setTargetCategory(category);
                    const first = categoryFormats?.find(format => supportedTargets.has(format));
                    if (first) setTargetFormat(first);
                  }}
                  className={`workspace-shell__ribbon-tab ${isSelected ? 'is-active' : ''} ${!hasSupported ? 'opacity-40 pointer-events-none' : ''}`}
                >
                  {category.toUpperCase()}
                </button>
              );
            })}
          </div>

          {/* Ribbon Controls Shelf */}
          <div className="workspace-shell__ribbon-shelf" role="toolbar" aria-label="Converter ribbon controls">
            <div className="ribbon-toolbar-strip">
              <div className="ribbon-toolbar-row">
                <div className="ribbon-group">
                  <span className="ribbon-group__label">Output</span>
                  <span className="h-7 px-2.5 inline-flex items-center gap-1.5 border border-[var(--hw-border-strong)] bg-[#ececed] text-[#151615] font-mono text-xs font-bold uppercase">
                    <ZapIcon className="h-3 w-3" aria-hidden="true" />
                    {targetFormat}
                  </span>
                </div>

                <span className="ribbon-divider" />

                <div className="ribbon-group">
                  <BulbIcon className="h-3.5 w-3.5 text-amber-400 shrink-0" aria-hidden="true" />
                  <span className="text-[11px] font-mono text-zinc-400 whitespace-nowrap">
                    <strong className="text-zinc-200">{supportedTargets.size}</strong> verified targets for{' '}
                    <span className="text-zinc-200 uppercase">
                      {distinctExtensions.map(extension => `.${extension}`).join(', ')}
                    </span>
                  </span>
                </div>

                <div className="ribbon-group ml-auto">
                  <label className="ribbon-action-btn cursor-pointer">
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Add Files</span>
                    {renderAddFilesInput()}
                  </label>
                </div>
              </div>
            </div>
          </div>

          {/* Main Stage (Left/Center Format Selector) + Right Queue Rail */}
          <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden bg-[#151615]">
            <main className="flex-1 min-w-0 min-h-0 overflow-y-auto p-5 sm:p-6 bg-[#151615] hw-preview-grid-stage">
              <div className="max-w-4xl mx-auto space-y-4">
                {errorMessage && (
                  <div role="alert" className="border border-amber-500/40 bg-amber-950/20 p-3.5 flex items-start gap-3">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                    <p className="min-w-0 text-xs leading-relaxed text-amber-100">{errorMessage}</p>
                  </div>
                )}

                {/* Wide Full-Access Format Search Directly Above Extension Matrix */}
                <div className="relative w-full">
                  <Search
                    className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <Input
                    aria-label="Search all supported formats"
                    placeholder="Search all supported formats (e.g. MP3, WEBP, PDF, FLAC, JSON)..."
                    value={searchQuery}
                    onChange={event => setSearchQuery(event.target.value)}
                    className="h-11 w-full pl-10 pr-10 bg-[#181918] border-[var(--hw-border-strong)] hover:border-white/30 focus-visible:border-white text-xs sm:text-sm font-mono rounded-none text-white placeholder:text-zinc-500"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      aria-label="Clear format search"
                      onClick={() => setSearchQuery('')}
                      className="w-7 h-7 flex items-center justify-center text-zinc-400 hover:text-white absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>

                <section className="border border-[var(--hw-border-strong)] bg-[#181918]">
                  <header className="h-10 px-4 bg-[#141514] border-b border-[var(--hw-border)] flex items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-2 font-mono text-[10px] font-semibold uppercase tracking-widest text-zinc-300">
                      <i className="w-1.5 h-1.5 bg-[#2ce583] inline-block shrink-0" aria-hidden="true" />
                      {isGlobalSearch
                        ? `ALL SUPPORTED FORMATS · "${trimmedSearch.toUpperCase()}"`
                        : `01 // ${targetCategory.toUpperCase()} TARGET FORMATS`}
                    </span>
                    <span className="font-mono text-[10px] text-zinc-400 tabular-nums">
                      <strong className="text-[#2ce583]">
                        {displayedFormats.filter(entry => supportedTargets.has(entry.format)).length}
                      </strong>{' '}
                      compatible · {displayedFormats.length} shown
                    </span>
                  </header>

                  <div className="p-4 sm:p-5">
                    {displayedFormats.length === 0 ? (
                      <div className="py-10 text-center space-y-2">
                        <p className="text-xs font-mono text-zinc-400">
                          No supported format matches &ldquo;{searchQuery}&rdquo;.
                        </p>
                        <button
                          type="button"
                          onClick={() => setSearchQuery('')}
                          className="text-[11px] font-mono text-zinc-200 underline underline-offset-4 hover:text-white cursor-pointer"
                        >
                          Clear search
                        </button>
                      </div>
                    ) : (
                      <div className="converter-format-grid grid gap-2.5">
                        {displayedFormats.map(({ format, category }) => {
                          const enabled = supportedTargets.has(format);
                          const isSelected = targetFormat === format;
                          return (
                            <button
                              key={format}
                              type="button"
                              disabled={!enabled || processing}
                              aria-pressed={isSelected}
                              onClick={() => {
                                setTargetFormat(format);
                                setTargetCategory(category);
                              }}
                              className={`converter-choice min-h-11 border px-2.5 py-2 font-mono text-xs font-bold uppercase tracking-wide flex flex-col items-center justify-center gap-0.5 transition-colors ${
                                isSelected
                                  ? 'border-[#ececed] bg-[#ececed] text-[#151615]'
                                  : enabled
                                  ? 'border-[var(--hw-border-strong)] bg-[#151615] text-zinc-100 hover:border-white/45 hover:bg-[#232523] hover:text-white cursor-pointer'
                                  : 'border-white/5 bg-[#121312] text-zinc-600 opacity-35 line-through cursor-not-allowed'
                              }`}
                            >
                              {enabled ? (
                                <span>{format}</span>
                              ) : (
                                <span className="inline-flex items-center gap-1">
                                  <ProhibitIcon className="h-2.5 w-2.5" />
                                  {format}
                                </span>
                              )}
                              {isGlobalSearch && (
                                <span className={`text-[9px] font-normal tracking-wider ${isSelected ? 'text-[#151615]/70' : 'text-zinc-500'}`}>
                                  {category}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Pipeline Spec Footer */}
                  <footer className="px-4 py-3 bg-[#141514] border-t border-[var(--hw-border)] grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono text-[11px]">
                    <div className="min-w-0">
                      <span className="block text-[9px] uppercase tracking-wider text-zinc-500">Source Input</span>
                      <strong className="text-zinc-200 truncate block uppercase">
                        {distinctExtensions.map(ext => `.${ext}`).join(', ')} ({items.length})
                      </strong>
                    </div>
                    <div className="min-w-0">
                      <span className="block text-[9px] uppercase tracking-wider text-zinc-500">Selected Target</span>
                      <strong className="text-white truncate block uppercase">
                        .{targetFormat || '—'} · {categoryForFormat(targetFormat)}
                      </strong>
                    </div>
                    <div className="min-w-0">
                      <span className="block text-[9px] uppercase tracking-wider text-zinc-500">Execution</span>
                      <strong className="text-[#2ce583] truncate block">
                        {isTauriDesktop() ? 'Native Hardware Codecs' : '100% Local On Device'}
                      </strong>
                    </div>
                  </footer>
                </section>

                {targetFormat === 'pdf' && distinctExtensions.some(extension => ['pptx', 'xlsx', 'html'].includes(extension)) && (
                  <p className="border border-[var(--hw-border)] bg-[#181918] p-3.5 text-xs text-zinc-300 font-mono">
                    {distinctExtensions.includes('pptx') && 'PPTX exports slide text into readable pages; artwork, charts, and original slide layouts are not reproduced. '}
                    {distinctExtensions.includes('xlsx') && 'XLSX exports cell values as paginated tables; charts and workbook styling are not reproduced. '}
                    {distinctExtensions.includes('html') && 'HTML exports its source text, including tags.'}
                  </p>
                )}
                {distinctExtensions.length === 1 && distinctExtensions[0] === 'docx' && targetFormat === 'pdf' && (
                  <div className="border border-amber-500/30 bg-amber-950/20 p-3.5 text-[11px] leading-relaxed text-amber-100">
                    <strong className="block text-xs text-amber-50">Private browser conversion</strong>
                    Compactor renders the Word layout locally without uploading your file.
                  </div>
                )}
              </div>
            </main>

            {/* Fresh Right-Side Queue Panel */}
            <aside
              className="w-full lg:w-[21.5rem] bg-[#181918] border-t lg:border-t-0 lg:border-l border-[var(--hw-border)] flex flex-col shrink-0 max-h-64 lg:max-h-none lg:h-full overflow-hidden"
              onDragOver={(event) => {
                if (Array.from(event.dataTransfer?.types ?? []).includes('Files')) {
                  event.preventDefault();
                }
              }}
              onDrop={(event) => {
                if (event.dataTransfer?.files && event.dataTransfer.files.length > 0) {
                  event.preventDefault();
                  handleFilesSelected(Array.from(event.dataTransfer.files));
                }
              }}
            >
              <div className="h-10 px-3.5 border-b border-[var(--hw-border)] bg-[#141514] flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <i className="w-1.5 h-1.5 bg-[#2ce583] inline-block shrink-0" aria-hidden="true" />
                  <span className="font-mono text-[11px] font-bold text-white uppercase tracking-wider">Queue</span>
                  <span className="font-mono text-[11px] text-zinc-400 truncate tabular-nums">
                    {items.length} {items.length === 1 ? 'file' : 'files'} · {formatBytes(totalBytes)}
                  </span>
                </div>
                {items.length > 0 && !processing && (
                  <HoldButton
                    size="sm"
                    radius={0}
                    holdTime={380}
                    resetAfter={240}
                    backgroundColor="#181918"
                    fillColor="#ff4d4d"
                    textColor="#a1a1aa"
                    fillTextColor="#ffffff"
                    icon={<Trash2 className="w-3 h-3" aria-hidden="true" />}
                    doneIcon={<Trash2 className="w-3 h-3" aria-hidden="true" />}
                    doneLabel="Cleared"
                    onHold={reset}
                    aria-label="Clear all queued files"
                    title="Hold to clear all"
                    className="!h-6 !px-2 text-[10px] font-mono font-semibold border border-[var(--hw-border)] shrink-0"
                  >
                    Clear all
                  </HoldButton>
                )}
              </div>

              <div className="flex-1 overflow-y-auto p-2.5 space-y-2" aria-label="Files waiting for conversion">
                {items.map((item, index) => {
                  const canDrag = items.length > 1 && !processing;
                  const isDragging = draggedIndex === index;
                  const isDragOver = dragOverIndex === index && draggedIndex !== index;
                  return (
                    <div
                      key={item.id}
                      draggable={canDrag}
                      onDragStart={(event) => {
                        if (!canDrag) return;
                        draggedIndexRef.current = index;
                        setDraggedIndex(index);
                        event.dataTransfer.effectAllowed = 'move';
                        event.dataTransfer.setData('text/plain', String(index));
                      }}
                      onDragEnter={(event) => {
                        if (!canDrag) return;
                        event.preventDefault();
                        if (dragOverIndex !== index) setDragOverIndex(index);
                      }}
                      onDragOver={(event) => {
                        if (!canDrag) return;
                        event.preventDefault();
                        event.dataTransfer.dropEffect = 'move';
                        if (dragOverIndex !== index) setDragOverIndex(index);
                      }}
                      onDragLeave={(event) => {
                        if (event.currentTarget.contains(event.relatedTarget as Node)) return;
                        if (dragOverIndex === index) setDragOverIndex(null);
                      }}
                      onDrop={(event) => {
                        if (!canDrag) return;
                        event.preventDefault();
                        const raw = event.dataTransfer.getData('text/plain');
                        const parsed = raw !== '' ? Number.parseInt(raw, 10) : NaN;
                        const from = draggedIndexRef.current ?? (Number.isInteger(parsed) ? parsed : null);
                        if (from !== null && from !== index) {
                          reorderQueue(from, index);
                        }
                        draggedIndexRef.current = null;
                        setDraggedIndex(null);
                        setDragOverIndex(null);
                      }}
                      onDragEnd={() => {
                        draggedIndexRef.current = null;
                        setDraggedIndex(null);
                        setDragOverIndex(null);
                      }}
                      className={`converter-queue-item relative bg-[#151615] hover:bg-[#1b1c1b] border border-[var(--hw-border)] hover:border-white/30 p-2.5 flex items-center gap-2.5 transition-colors overflow-hidden ${isDragging ? 'is-dragging' : ''} ${isDragOver ? 'is-drag-over' : ''}`}
                    >
                      <span
                        className="text-zinc-500 hover:text-zinc-200 cursor-grab active:cursor-grabbing shrink-0"
                        title="Drag to reorder"
                        aria-hidden="true"
                      >
                        <GripVertical className="w-3.5 h-3.5" />
                      </span>
                      <div className="w-9 h-9 shrink-0 border border-[var(--hw-border)] bg-[#1b1c1b] flex flex-col items-center justify-center leading-none">
                        <span className="text-[8px] font-mono text-zinc-500">{String(index + 1).padStart(2, '0')}</span>
                        <span className="text-[9px] font-mono font-bold uppercase text-white mt-0.5">{item.extension}</span>
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium text-white" title={item.file.name}>
                          {item.file.name}
                        </p>
                        <div className="flex items-center gap-1.5 mt-0.5 font-mono text-[10px]">
                          <span className="text-zinc-400 whitespace-nowrap">{formatBytes(item.file.size)}</span>
                          <span className="text-zinc-600">·</span>
                          <span className={`truncate ${
                            item.status === 'completed'
                              ? 'text-[#2ce583]'
                              : item.status === 'error'
                              ? 'text-rose-400'
                              : item.status === 'processing'
                              ? 'text-[#2ce583]'
                              : 'text-zinc-500'
                          }`}>
                            {item.status === 'processing'
                              ? `${item.progress}%`
                              : item.status === 'pending'
                              ? `→ ${targetFormat.toUpperCase()}`
                              : item.statusText}
                          </span>
                        </div>
                      </div>

                      <div
                        className="flex items-center gap-1 shrink-0"
                        draggable={false}
                        onMouseDown={(e) => e.stopPropagation()}
                      >
                        <HoldButton
                          size="sm"
                          radius={0}
                          holdTime={380}
                          resetAfter={250}
                          backgroundColor="#181918"
                          fillColor="#ff4d4d"
                          textColor="#fb7185"
                          fillTextColor="#ffffff"
                          icon={<X className="h-3 w-3" />}
                          doneIcon={<X className="h-3 w-3" />}
                          doneLabel={null}
                          onHold={() => removeItem(item.id)}
                          aria-label={`Remove ${item.file.name}`}
                          title="Hold to remove"
                          className="!h-6 !w-6 !px-0 border border-[var(--hw-border)]"
                        >
                          {null}
                        </HoldButton>
                      </div>

                      {(item.status === 'processing' || item.status === 'completed') && (
                        <span
                          aria-hidden="true"
                          className="absolute inset-x-0 bottom-0 h-[2px] bg-[#2ce583]/80 transition-all duration-200"
                          style={{ width: `${Math.max(4, item.progress)}%` }}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </aside>
          </div>

          {/* Bottom Thin Strip */}
          <footer className="workspace-bottom-strip">
            <div className="workspace-bottom-strip__queue">
              <span className="px-2 py-0.5 bg-[#151615] border border-[var(--hw-border)] text-[10px] font-mono font-semibold text-zinc-300 uppercase shrink-0">
                {distinctExtensions.map(ext => ext.toUpperCase()).join(' + ')} → {targetFormat ? targetFormat.toUpperCase() : 'FORMAT'}
              </span>
              <span className="font-mono text-xs text-zinc-400 truncate">
                {processing ? (statusText || 'Converting queue...') : `${items.length} queued · ${formatBytes(totalBytes)}`}
              </span>
            </div>

            <div className="workspace-bottom-strip__actions">
              {processing && (
                <HoldButton
                  size="sm"
                  radius={0}
                  holdTime={420}
                  resetAfter={250}
                  backgroundColor="#181918"
                  fillColor="#e5484d"
                  textColor="#a1a1aa"
                  fillTextColor="#ffffff"
                  icon={<X className="w-3.5 h-3.5" aria-hidden="true" />}
                  doneIcon={<X className="w-3.5 h-3.5" aria-hidden="true" />}
                  doneLabel="Stopping"
                  onHold={() => {
                    stopRequestedRef.current = true;
                  }}
                  aria-label="Cancel conversion queue"
                  title="Hold to cancel queue"
                  className="!h-9 !px-3 border border-white/15 font-mono text-[11px]"
                >
                  Cancel
                </HoldButton>
              )}
              <SlideCommit
                label={`Convert to ${targetFormat ? targetFormat.toUpperCase() : 'FORMAT'}`}
                doneLabel="Conversion Started"
                processing={processing}
                processingProgress={overallProgress}
                processingLabel="convert"
                processingDetail={statusText || 'Converting queue...'}
                onConfirm={() => {
                  if (!processing && supportedTargets.has(targetFormat)) {
                    startConversion();
                  }
                }}
                disabled={processing || !supportedTargets.has(targetFormat)}
                trackColor="#141514"
                handleColor="#ececed"
                successColor="#2ce583"
                width={230}
                height={36}
                radius={0}
                className="font-mono text-xs shrink-0"
              />
            </div>
          </footer>
        </div>
      )}

      {!processing && hasRun && (
        <div className="result-workbench-wrap hw-preview-grid-stage" role="region" aria-label="Batch conversion export result">
          <AnimatedContent distance={14} duration={0.28} ease="power2.out" trigger="mount" animateOpacity>
            <section className="result-workbench-card" aria-label="Completed batch conversion">
              <div className="result-workbench-card__topbar">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <span className="result-workbench-card__kicker">00 // EXPORT COMPLETE</span>
                  <CallChip
                    icon="file"
                    name="export"
                    argument={`${completedItems.length} converted to ${targetFormat.toUpperCase()}`}
                    status="done"
                    size={24}
                    radius={0}
                    surfaceColor="#151615"
                    doneColor="#2ce583"
                    className="font-mono text-[11px]"
                  />
                </div>
                <span className="result-workbench-card__local">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#2ce583]" aria-hidden="true" />
                  100% LOCAL · ZERO UPLOADS
                </span>
              </div>

              <header className="result-workbench-card__header">
                <div className="result-workbench-card__badge" aria-hidden="true">
                  <CheckCircle2 className="w-5 h-5 text-[#2ce583]" />
                </div>
                <div className="min-w-0">
                  <h2>Batch conversion complete</h2>
                  <p>
                    {completedItems.length} completed · {failedItems.length} failed ·{' '}
                    {items.filter(item => item.status === 'pending').length} waiting
                  </p>
                </div>
              </header>

              <div className="result-workbench-card__preview !items-stretch !justify-start !min-h-0">
                <div className="w-full space-y-2" aria-live="polite">
                  {items.map(item => {
                    const resultExt = (item.result?.name.split('.').pop() || targetFormat || '').toUpperCase();
                    const sourceExt = (item.extension || getFileExtension(item.file) || '').toUpperCase();
                    return (
                    <div
                      key={item.id}
                      className="flex min-w-0 flex-col gap-3 border border-[var(--hw-border)] bg-[#151615] p-3.5 sm:flex-row sm:items-center"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        {item.status === 'completed' ? (
                          <CheckCircle2 className="h-5 w-5 shrink-0 text-[#2ce583]" aria-hidden="true" />
                        ) : item.status === 'error' ? (
                          <AlertCircle className="h-5 w-5 shrink-0 text-rose-400" aria-hidden="true" />
                        ) : (
                          <FileIcon className="h-5 w-5 shrink-0 text-zinc-500" aria-hidden="true" />
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 min-w-0">
                            <p className="truncate text-xs font-semibold text-white">
                              {item.result?.name || item.file.name}
                            </p>
                            {sourceExt && resultExt && (
                              <span className="px-1.5 py-0.5 bg-[#181918] border border-[var(--hw-border-strong)] font-mono text-[10px] font-bold text-zinc-200 uppercase shrink-0">
                                {sourceExt} → {resultExt}
                              </span>
                            )}
                          </div>
                          <p className={`mt-0.5 text-[10px] font-mono tabular-nums ${item.error ? 'text-rose-300' : 'text-zinc-400'}`}>
                            {item.error
                              || (item.result
                                ? `${item.file.name} · ${formatBytes(item.file.size)} → ${formatBytes(item.result.blob.size)}`
                                : item.statusText)}
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 gap-2">
                        {item.result && (
                          <ResultDownloadButton
                            result={item.result}
                            className="result-workbench-card__btn-primary flex-1 sm:flex-none"
                          >
                            Download
                          </ResultDownloadButton>
                        )}
                        {item.status === 'error' && (
                          <Button
                            variant="outline"
                            onClick={() => startConversion([item.id])}
                            className="result-workbench-card__btn-secondary flex-1 sm:flex-none"
                          >
                            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" /> Retry
                          </Button>
                        )}
                      </div>
                    </div>
                    );
                  })}
                </div>
              </div>

              <dl className="result-workbench-card__metrics" aria-label="Export details">
                <div>
                  <dt>ORIGINAL</dt>
                  <dd>{formatBytes(totalCompletedInputBytes || totalBytes)}</dd>
                </div>
                <div>
                  <dt>OUTPUT</dt>
                  <dd>{formatBytes(totalCompletedOutputBytes)}</dd>
                </div>
                <div>
                  <dt>{savedBatchBytes > 0 ? 'SAVINGS' : 'STATUS'}</dt>
                  <dd className={savedBatchBytes > 0 ? 'is-accent' : ''}>
                    {savedBatchBytes > 0
                      ? `${savedBatchPct}% smaller`
                      : `${completedItems.length}/${items.length} converted`}
                  </dd>
                </div>
              </dl>

              <div className="result-workbench-card__filebar">
                <div className="min-w-0">
                  <strong>
                    {completedItems.length === 1 && completedItems[0].result
                      ? completedItems[0].result.name
                      : `${completedItems.length} files converted to ${targetFormat.toUpperCase()}`}
                  </strong>
                  <span>
                    {formatBytes(totalCompletedOutputBytes)} · {completedItems.length} ready
                  </span>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <Button
                    variant="outline"
                    onClick={reset}
                    className="result-workbench-card__btn-secondary"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" /> New batch
                  </Button>
                  {completedItems.length > 1 && (
                    <Button
                      variant="outline"
                      onClick={() =>
                        downloadAsZip(
                          completedItems.map(item => ({
                            url: item.result!.url,
                            name: item.result!.name,
                            blob: item.result!.blob,
                          })),
                          'compactor-converted-files.zip',
                        ).catch(console.error)
                      }
                      className="result-workbench-card__btn-secondary"
                    >
                      <Archive className="w-3.5 h-3.5" aria-hidden="true" /> Download as ZIP
                    </Button>
                  )}
                  {failedItems.length > 0 && (
                    <Button
                      variant="outline"
                      onClick={() => startConversion(failedItems.map(item => item.id))}
                      className="result-workbench-card__btn-secondary !text-rose-300"
                    >
                      <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" /> Retry failed ({failedItems.length})
                    </Button>
                  )}
                  {items.some(item => item.status === 'pending') && (
                    <Button
                      variant="outline"
                      onClick={() =>
                        startConversion(items.filter(item => item.status === 'pending').map(item => item.id))
                      }
                      className="result-workbench-card__btn-secondary"
                    >
                      Continue queue
                    </Button>
                  )}
                  {completedItems.length > 0 && (
                    <Button
                      onClick={() =>
                        downloadAll(
                          completedItems.map(item => ({
                            url: item.result!.url,
                            name: item.result!.name,
                            blob: item.result!.blob,
                          })),
                        )
                      }
                      className="result-workbench-card__btn-primary"
                    >
                      <Download className="w-4 h-4" aria-hidden="true" /> Download all ({completedItems.length})
                    </Button>
                  )}
                </div>
              </div>
            </section>
          </AnimatedContent>
        </div>
      )}
    </div>
  );
};
