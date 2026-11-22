import { useEffect, useMemo, useRef, useState } from 'react';
import { FileUploader } from '../../components/Common/FileUploader';
import { ToolHeader } from '../../components/Common/ToolHeader';
import { ToolModeSwitcher } from '../../components/Common/ToolModeSwitcher';
import { ResultDownloadButton } from '../../components/Common/ResultDownloadButton';
import { notifyExportSuccess } from '../../components/Common/ExportToastHost';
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
  ArrowDown,
  ArrowUp,
  Ban as ProhibitIcon,
  CheckCircle,
  Download,
  File as FileIcon,
  Lightbulb as BulbIcon,
  Plus,
  RefreshCw,
  Search,
  X,
  Zap as ZapIcon,
} from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Card, CardDescription, CardTitle } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import SlideCommit from '../../components/SlideCommit';
import CallChip from '../../components/CallChip';
import { moveQueueItem } from '../ImageTools/imagePdfQueue';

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

  const files = useMemo(() => items.map(item => item.file), [items]);
  const totalBytes = useMemo(() => files.reduce((sum, file) => sum + file.size, 0), [files]);
  const supportedTargets = useMemo(() => getCommonSupportedTargets(files), [files]);
  const completedItems = items.filter(item => item.status === 'completed' && item.result);
  const failedItems = items.filter(item => item.status === 'error');

  useEffect(() => {
    if (hasRun && completedItems.length > 0) {
      notifyExportSuccess(
        'Conversion complete',
        `${completedItems.length} ${completedItems.length === 1 ? 'file' : 'files'} converted to ${targetFormat.toUpperCase()}`
      );
    }
  }, [completedItems.length, hasRun, targetFormat]);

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

  const moveItem = (index: number, direction: -1 | 1) => {
    const destination = index + direction;
    reorderQueue(index, destination);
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
        concurrency: requiresSingleFFmpeg ? 1 : getOptimalConcurrency(4, true),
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

  const filteredFormats = (FORMAT_CATEGORIES[targetCategory as keyof typeof FORMAT_CATEGORIES] || [])
    .filter(format => !searchQuery || format.includes(searchQuery.toLowerCase()));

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
        onGoHome={() => items.length > 0 || processing ? reset() : onGoHome()}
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
                  <span className="ribbon-group__label">Filter</span>
                  <div className="relative w-48">
                    <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                    <Input
                      placeholder="Search formats..."
                      value={searchQuery}
                      onChange={event => setSearchQuery(event.target.value)}
                      className="h-7 w-full pl-8 bg-[#151615] border-[var(--hw-border)] text-xs font-mono rounded-none text-white placeholder:text-zinc-500"
                    />
                  </div>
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
            <main className="flex-1 min-w-0 min-h-0 overflow-y-auto p-5 sm:p-6 bg-[#151615]">
              <div className="max-w-4xl mx-auto space-y-4">
                {errorMessage && (
                  <div role="alert" className="border border-amber-500/40 bg-amber-950/20 p-3.5 flex items-start gap-3">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                    <p className="min-w-0 text-xs leading-relaxed text-amber-100">{errorMessage}</p>
                  </div>
                )}

                <section className="border border-[var(--hw-border)] bg-[#181918]">
                  <header className="h-9 px-4 bg-[#141514] border-b border-[var(--hw-border)] flex items-center justify-between gap-3">
                    <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-zinc-400">
                      01 // {targetCategory.toUpperCase()} TARGET FORMATS
                    </span>
                    <span className="font-mono text-[10px] text-zinc-500">
                      {filteredFormats.filter(f => supportedTargets.has(f)).length} compatible · {filteredFormats.length} shown
                    </span>
                  </header>

                  <div className="p-4">
                    {filteredFormats.length === 0 ? (
                      <div className="py-10 text-center text-xs font-mono text-zinc-500">
                        No formats in {targetCategory.toUpperCase()} match &ldquo;{searchQuery}&rdquo;.
                      </div>
                    ) : (
                      <div className="converter-format-grid grid gap-2">
                        {filteredFormats.map(format => {
                          const enabled = supportedTargets.has(format);
                          const isSelected = targetFormat === format;
                          return (
                            <button
                              key={format}
                              type="button"
                              disabled={!enabled || processing}
                              aria-pressed={isSelected}
                              onClick={() => setTargetFormat(format)}
                              className={`converter-choice h-10 border px-2.5 font-mono text-xs font-bold uppercase tracking-wide flex items-center justify-center gap-1.5 transition-colors ${
                                isSelected
                                  ? 'border-[#ececed] bg-[#ececed] text-[#151615]'
                                  : enabled
                                  ? 'border-[var(--hw-border)] bg-[#151615] text-zinc-200 hover:border-white/40 hover:bg-[#232523] hover:text-white cursor-pointer'
                                  : 'border-white/5 bg-[#121312] text-zinc-600 opacity-30 line-through cursor-not-allowed'
                              }`}
                            >
                              {enabled ? format : <span className="inline-flex items-center gap-1"><ProhibitIcon className="h-2.5 w-2.5" />{format}</span>}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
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
                if (event.dataTransfer.types.includes('Files')) {
                  event.preventDefault();
                }
              }}
              onDrop={(event) => {
                if (event.dataTransfer.files && event.dataTransfer.files.length > 0) {
                  event.preventDefault();
                  handleFilesSelected(Array.from(event.dataTransfer.files));
                }
              }}
            >
              <div className="h-10 px-3.5 border-b border-[var(--hw-border)] bg-[#141514] flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <i className="w-1.5 h-1.5 bg-[#2ce583] inline-block shrink-0" aria-hidden="true" />
                  <span className="font-mono text-[11px] font-bold text-white uppercase tracking-wider">Queue</span>
                  <span className="font-mono text-[11px] text-zinc-400 truncate">
                    {items.length} {items.length === 1 ? 'file' : 'files'} · {formatBytes(totalBytes)}
                  </span>
                </div>
                <label
                  title="Add compatible files to queue"
                  aria-label="Add compatible files"
                  className="ribbon-icon-btn cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  {renderAddFilesInput()}
                </label>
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
                        <button
                          type="button"
                          disabled={index === 0 || processing}
                          onClick={() => moveItem(index, -1)}
                          aria-label={`Move ${item.file.name} up`}
                          className="flex h-6 w-6 items-center justify-center border border-transparent text-zinc-400 hover:text-white hover:border-[var(--hw-border)] disabled:opacity-20 cursor-pointer"
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          disabled={index === items.length - 1 || processing}
                          onClick={() => moveItem(index, 1)}
                          aria-label={`Move ${item.file.name} down`}
                          className="flex h-6 w-6 items-center justify-center border border-transparent text-zinc-400 hover:text-white hover:border-[var(--hw-border)] disabled:opacity-20 cursor-pointer"
                        >
                          <ArrowDown className="h-3 w-3" />
                        </button>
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
        <div className="converter-result-workbench">
          <Card className="converter-result-panel border-[var(--hw-border-strong)] border-t-2 border-t-[#2ce583] bg-[#181918] p-4 sm:p-6 rounded-none">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <CardTitle className="text-xl font-black">Batch conversion complete</CardTitle>
                  <CallChip
                    icon="file"
                    name="export"
                    argument={`${completedItems.length} converted to ${targetFormat.toUpperCase()}`}
                    status="done"
                    size={28}
                    radius={0}
                    surfaceColor="#151615"
                    doneColor="#2ce583"
                    className="font-mono text-[11px]"
                  />
                </div>
                <CardDescription className="mt-1 text-xs">{completedItems.length} completed · {failedItems.length} failed · {items.filter(item => item.status === 'pending').length} waiting</CardDescription>
              </div>
              <Button variant="outline" onClick={reset} className="min-h-10 rounded-none px-5 text-xs font-mono"><RefreshCw className="mr-1.5 h-3.5 w-3.5" /> New batch</Button>
            </div>

            <div className="space-y-2" aria-live="polite">
              {items.map(item => (
                <div key={item.id} className="flex min-w-0 flex-col gap-3 rounded-none border border-[var(--hw-border)] bg-[#151615] p-3.5 sm:flex-row sm:items-center">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    {item.status === 'completed' ? <CheckCircle className="h-5 w-5 shrink-0 text-[#2ce583]" />
                      : item.status === 'error' ? <AlertCircle className="h-5 w-5 shrink-0 text-rose-400" />
                      : <FileIcon className="h-5 w-5 shrink-0 text-zinc-500" />}
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-[var(--text-primary)]">{item.result?.name || item.file.name}</p>
                      <p className={`mt-0.5 text-[10px] font-mono ${item.error ? 'text-rose-300' : 'text-[var(--text-secondary)]'}`}>{item.error || (item.result ? `${formatBytes(item.file.size)} → ${formatBytes(item.result.blob.size)}` : item.statusText)}</p>
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    {item.result && <ResultDownloadButton result={item.result} className="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 border border-[var(--hw-border)] bg-[#1b1c1b] px-3 text-xs font-mono font-bold text-zinc-200 hover:bg-[#232523] sm:flex-none">Download</ResultDownloadButton>}
                    {item.status === 'error' && <Button variant="outline" onClick={() => startConversion([item.id])} className="min-h-9 flex-1 rounded-none text-xs font-mono sm:flex-none"><RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Retry</Button>}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-col gap-3 border-t border-[var(--hw-border)] pt-4 sm:flex-row sm:justify-center">
              {completedItems.length > 0 && (
                <Button onClick={() => downloadAll(completedItems.map(item => ({ url: item.result!.url, name: item.result!.name, blob: item.result!.blob })))} className="min-h-10 rounded-none px-6 text-xs font-mono font-bold">
                  <Download className="mr-2 h-4 w-4" /> Download all ({completedItems.length})
                </Button>
              )}
              {completedItems.length > 1 && (
                <Button
                  variant="outline"
                  onClick={() => downloadAsZip(
                    completedItems.map(item => ({ url: item.result!.url, name: item.result!.name, blob: item.result!.blob })),
                    'compactor-converted-files.zip'
                  ).catch(console.error)}
                  className="min-h-10 rounded-none px-6 text-xs font-mono font-bold border-[var(--hw-border)] hover:border-white/40"
                >
                  <Archive className="mr-2 h-4 w-4" /> Download as ZIP
                </Button>
              )}
              {failedItems.length > 0 && (
                <Button variant="outline" onClick={() => startConversion(failedItems.map(item => item.id))} className="min-h-10 rounded-none px-6 text-xs font-mono font-bold text-rose-300">
                  <RefreshCw className="mr-2 h-4 w-4" /> Retry failed ({failedItems.length})
                </Button>
              )}
              {items.some(item => item.status === 'pending') && (
                <Button variant="outline" onClick={() => startConversion(items.filter(item => item.status === 'pending').map(item => item.id))} className="min-h-10 rounded-none px-6 text-xs font-mono font-bold">
                  Continue queue
                </Button>
              )}
            </div>
          </Card>
        </div>
      )}
    </div>
  );
};
