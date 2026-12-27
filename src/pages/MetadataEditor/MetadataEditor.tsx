import React, { useState, useRef, useEffect, useMemo } from 'react';
import ReactCrop, { type PercentCrop } from 'react-image-crop';
import 'react-image-crop/dist/ReactCrop.css';
import { FileUploader } from '../../components/Common/FileUploader';
import AnimatedContent from '../../components/AnimatedContent';
import HoldButton from '../../components/HoldButton';
import { formatBytes } from '../../utils/image';
import { getFileFormatLabel } from '../../utils/conversionCapabilities';
import { getBrowserVideoProcessingLimitBytes } from '../../utils/mediaFiles';
import { isTauriDesktop } from '../../platform/runtime';
import {
  readAnyMetadata,
  writeAnyMetadata,
  stripAnyMetadata,
  verifySavedMetadata,
} from '../../utils/metadata';
import type {
  MetadataTagEntry,
  FriendlyMetadataValues,
  FormatMetadataCapabilities,
  MetadataVerificationResult,
} from '../../utils/metadata';
import {
  RefreshCw,
  CheckCircle,
  Tag as TagIcon,
  Image as ImageIcon,
  Trash2,
  FileText,
  Music,
  ShieldCheck,
  Search,
  Lock,
  AlertTriangle,
  Sparkles,
} from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { ToolHeader } from '../../components/Common/ToolHeader';
import { ToolModeSwitcher } from '../../components/Common/ToolModeSwitcher';
import { ErrorBanner } from '../../components/Common/ErrorBanner';
import { ResultDownloadButton } from '../../components/Common/ResultDownloadButton';
import CallChip from '../../components/CallChip';
import SlideCommit from '../../components/SlideCommit';
import {
  RibbonTabs,
  ToolbarButton,
  ToolbarGroup,
  ToolbarRow,
  ToolbarSeparator,
} from '../../components/toolbar';
import { useActionHistory } from '../../hooks/useActionHistory';

const INPUT_FIELD_CLASS =
  'bg-[#151615] border-[var(--hw-border)] text-xs h-9 rounded-none text-white focus-visible:ring-1 focus-visible:ring-white/25 disabled:opacity-50';

export function MetadataEditor({
  onGoHome,
  onSelectTool = () => undefined,
  onUploadSuccess,
}: {
  onGoHome: () => void;
  onSelectTool?: (toolId: string) => void;
  onUploadSuccess: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [reading, setReading] = useState(false);
  const [readProgress, setReadProgress] = useState(0);
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusText, setStatusText] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [result, setResult] = useState<{
    blob: Blob;
    url: string;
    name: string;
    action: 'save' | 'strip';
    verification?: MetadataVerificationResult;
  } | null>(null);

  const [entries, setEntries] = useState<MetadataTagEntry[]>([]);
  const [capabilities, setCapabilities] = useState<FormatMetadataCapabilities | null>(null);
  const [initialFriendly, setInitialFriendly] = useState<FriendlyMetadataValues>({});
  const [friendly, setFriendly] = useState<FriendlyMetadataValues>({});

  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [coverBlob, setCoverBlob] = useState<Blob | null>(null);
  const [newCoverFile, setNewCoverFile] = useState<File | null>(null);
  const [newCoverPreview, setNewCoverPreview] = useState<string | null>(null);
  const [removeCover, setRemoveCover] = useState<boolean>(false);

  const [activeTab, setActiveTab] = useState<'edit' | 'inventory'>('edit');
  const [searchQuery, setSearchQuery] = useState('');
  const [showRemovalModal, setShowRemovalModal] = useState(false);
  const [pendingCoverCrop, setPendingCoverCrop] = useState<{
    url: string;
    name: string;
    type: string;
    file: File;
  } | null>(null);
  const [coverCrop, setCoverCrop] = useState<PercentCrop>({
    unit: '%',
    x: 10,
    y: 10,
    width: 80,
    height: 80,
  });
  const [applyingCoverCrop, setApplyingCoverCrop] = useState(false);

  const coverInputRef = useRef<HTMLInputElement>(null);
  const coverCropImgRef = useRef<HTMLImageElement>(null);
  const activeReadJobIdRef = useRef(0);
  const readAbortRef = useRef<AbortController | null>(null);
  const [readFailed, setReadFailed] = useState(false);
  const isRestoringHistoryRef = useRef(false);
  const hadSessionRef = useRef(false);

  const metadataHistorySnap = {
    friendly,
    removeCover,
    newCoverFile,
    newCoverPreview,
  };

  const metadataHistory = useActionHistory<typeof metadataHistorySnap>(metadataHistorySnap, {
    maxEntries: 50,
    enableShortcuts: Boolean(file && !reading && !processing && !result),
    isEqual: (a, b) =>
      a.removeCover === b.removeCover &&
      a.newCoverFile === b.newCoverFile &&
      a.newCoverPreview === b.newCoverPreview &&
      JSON.stringify(a.friendly) === JSON.stringify(b.friendly),
    onRestore: (snap) => {
      isRestoringHistoryRef.current = true;
      setFriendly(snap.friendly);
      setRemoveCover(snap.removeCover);
      setNewCoverFile(snap.newCoverFile);
      setNewCoverPreview(snap.newCoverPreview);
      queueMicrotask(() => {
        isRestoringHistoryRef.current = false;
      });
    },
  });

  useEffect(() => {
    const ready = Boolean(file && !reading && !processing && !result);
    if (!ready) {
      if (!file) hadSessionRef.current = false;
      return;
    }
    if (isRestoringHistoryRef.current) return;
    if (!hadSessionRef.current) {
      hadSessionRef.current = true;
      metadataHistory.reset(metadataHistorySnap);
      return;
    }
    metadataHistory.record(metadataHistorySnap);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file, reading, processing, result, friendly, removeCover, newCoverFile, newCoverPreview]);

  useEffect(() => {
    return () => {
      if (coverUrl) URL.revokeObjectURL(coverUrl);
    };
  }, [coverUrl]);

  useEffect(() => {
    return () => {
      if (newCoverPreview) URL.revokeObjectURL(newCoverPreview);
    };
  }, [newCoverPreview]);

  useEffect(() => {
    const url = pendingCoverCrop?.url;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [pendingCoverCrop?.url]);

  useEffect(() => {
    const url = result?.url;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [result?.url]);

  const handleFileSelected = async (files: File[]) => {
    if (files.length === 0) return;
    const selectedFile = files[0];

    if (coverUrl) URL.revokeObjectURL(coverUrl);
    if (newCoverPreview) URL.revokeObjectURL(newCoverPreview);
    if (result?.url) URL.revokeObjectURL(result.url);

    readAbortRef.current?.abort();
    const controller = new AbortController();
    readAbortRef.current = controller;
    const jobId = ++activeReadJobIdRef.current;

    setFile(selectedFile);
    setResult(null);
    setErrorMessage(null);
    setReadFailed(false);
    setNewCoverFile(null);
    setNewCoverPreview(null);
    setCoverUrl(null);
    setCoverBlob(null);
    setRemoveCover(false);
    setEntries([]);
    setCapabilities(null);
    setFriendly({});
    setInitialFriendly({});
    setSearchQuery('');
    setReading(true);
    setReadProgress(10);
    setStatusText('Inspecting media headers...');

    try {
      const readResult = await readAnyMetadata(
        selectedFile,
        (msg) => {
          if (activeReadJobIdRef.current === jobId) {
            setStatusText(msg);
          }
        },
        (pct) => {
          if (activeReadJobIdRef.current === jobId) {
            setReadProgress(pct);
          }
        },
        controller.signal,
      );

      if (activeReadJobIdRef.current !== jobId) return;

      setCapabilities(readResult.capabilities);
      setEntries(readResult.entries);

      const baseName = selectedFile.name.replace(/\.[^/.]+$/, '');
      const initValues: FriendlyMetadataValues = {
        title: readResult.friendlyValues.title || (readResult.formatCategory === 'audio' ? baseName : ''),
        artist: readResult.friendlyValues.artist || '',
        album: readResult.friendlyValues.album || '',
        year: readResult.friendlyValues.year || '',
        genre: readResult.friendlyValues.genre || '',
        comment: readResult.friendlyValues.comment || '',
        copyright: readResult.friendlyValues.copyright || '',
        track: readResult.friendlyValues.track || '',
        imageDescription: readResult.friendlyValues.imageDescription || '',
        make: readResult.friendlyValues.make || '',
        model: readResult.friendlyValues.model || '',
        software: readResult.friendlyValues.software || '',
        dateTime: readResult.friendlyValues.dateTime || '',
        artistCreator: readResult.friendlyValues.artistCreator || '',
        copyrightNotice: readResult.friendlyValues.copyrightNotice || '',
      };

      setInitialFriendly(initValues);
      setFriendly(initValues);

      if (readResult.coverUrl) {
        setCoverUrl(readResult.coverUrl);
        setCoverBlob(readResult.coverBlob);
      }
    } catch (e: unknown) {
      if (activeReadJobIdRef.current !== jobId) return;
      if (e instanceof DOMException && e.name === 'AbortError') return;
      console.error(e);
      setReadFailed(true);
      setErrorMessage(`Failed to read file metadata: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      if (activeReadJobIdRef.current === jobId) {
        if (readAbortRef.current === controller) readAbortRef.current = null;
        setReading(false);
      }
    }
  };

  const handleCoverClick = () => {
    coverInputRef.current?.click();
  };

  const handleCoverFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const selected = e.target.files[0];
      if (pendingCoverCrop?.url) URL.revokeObjectURL(pendingCoverCrop.url);
      setCoverCrop({ unit: '%', x: 10, y: 10, width: 80, height: 80 });
      setPendingCoverCrop({
        url: URL.createObjectURL(selected),
        name: selected.name,
        type: selected.type || 'image/jpeg',
        file: selected,
      });
      e.target.value = '';
    }
  };

  const computeCenteredSquareCrop = (natW: number, natH: number): PercentCrop => {
    const side = Math.min(natW, natH) * 0.88;
    const width = Number(((side / natW) * 100).toFixed(4));
    const height = Number(((side / natH) * 100).toFixed(4));
    return {
      unit: '%',
      x: Number(((100 - width) / 2).toFixed(4)),
      y: Number(((100 - height) / 2).toFixed(4)),
      width,
      height,
    };
  };

  const resetSquareCoverCrop = (natW: number, natH: number) => {
    if (!natW || !natH) return;
    setCoverCrop(computeCenteredSquareCrop(natW, natH));
  };

  const handleCancelCoverCrop = () => {
    if (pendingCoverCrop?.url) URL.revokeObjectURL(pendingCoverCrop.url);
    setPendingCoverCrop(null);
  };

  const handleConfirmCoverCrop = async () => {
    if (!pendingCoverCrop) return;
    setApplyingCoverCrop(true);
    try {
      const img = coverCropImgRef.current;
      const natW = img?.naturalWidth || 0;
      const natH = img?.naturalHeight || 0;
      let croppedFile: File = pendingCoverCrop.file;

      if (img && natW > 0 && natH > 0) {
        if (typeof img.decode === 'function') {
          await img.decode().catch(() => undefined);
        }
        const sx = Math.max(0, Math.min(natW - 1, Math.round((coverCrop.x / 100) * natW)));
        const sy = Math.max(0, Math.min(natH - 1, Math.round((coverCrop.y / 100) * natH)));
        const rawSw = Math.max(1, Math.round((coverCrop.width / 100) * natW));
        const rawSh = Math.max(1, Math.round((coverCrop.height / 100) * natH));
        // Lock source rectangle to exact 1:1 pixels so non-square containers never stretch cover artwork
        const squareSpan = Math.max(1, Math.min(rawSw, rawSh, natW - sx, natH - sy));
        const side = Math.min(1200, squareSpan);

        const canvas = document.createElement('canvas');
        canvas.width = side;
        canvas.height = side;
        const ctx = canvas.getContext('2d');
        let drew = false;
        if (ctx && img.complete) {
          try {
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(img, sx, sy, squareSpan, squareSpan, 0, 0, side, side);
            drew = true;
          } catch {
            drew = false;
          }
        }
        if (drew) {
          const isPng = pendingCoverCrop.type === 'image/png';
          const outMime = isPng ? 'image/png' : 'image/jpeg';
          const outExt = isPng ? 'png' : 'jpg';
          const blob = await new Promise<Blob | null>((resolve) => {
            if (typeof canvas.toBlob !== 'function') {
              resolve(null);
              return;
            }
            const timer = window.setTimeout(() => resolve(null), 1200);
            try {
              canvas.toBlob(
                (b) => {
                  window.clearTimeout(timer);
                  resolve(b);
                },
                outMime,
                0.92,
              );
            } catch {
              window.clearTimeout(timer);
              resolve(null);
            }
          });
          if (blob) {
            const base = pendingCoverCrop.name.replace(/\.[^/.]+$/, '') || 'cover';
            croppedFile = new File([blob], `${base}_square.${outExt}`, { type: outMime });
          }
        }
        canvas.width = 0;
        canvas.height = 0;
      }

      if (newCoverPreview) URL.revokeObjectURL(newCoverPreview);
      setNewCoverFile(croppedFile);
      setNewCoverPreview(URL.createObjectURL(croppedFile));
      setRemoveCover(false);
      URL.revokeObjectURL(pendingCoverCrop.url);
      setPendingCoverCrop(null);
    } finally {
      setApplyingCoverCrop(false);
    }
  };

  const handleRemoveCoverToggle = () => {
    setRemoveCover(!removeCover);
    if (!removeCover) {
      if (newCoverPreview) URL.revokeObjectURL(newCoverPreview);
      setNewCoverFile(null);
      setNewCoverPreview(null);
    }
  };

  const hasChanges = useMemo(() => {
    if (!capabilities?.canWrite) return false;
    if (removeCover || newCoverFile !== null) return true;

    const keys: (keyof FriendlyMetadataValues)[] = [
      'title',
      'artist',
      'album',
      'year',
      'genre',
      'comment',
      'copyright',
      'track',
      'imageDescription',
      'make',
      'model',
      'software',
      'dateTime',
      'artistCreator',
      'copyrightNotice',
    ];

    return keys.some((k) => (friendly[k] || '') !== (initialFriendly[k] || ''));
  }, [friendly, initialFriendly, removeCover, newCoverFile, capabilities]);

  const validationError = useMemo(() => {
    if (friendly.year && friendly.year.trim()) {
      const val = friendly.year.trim();
      if (!/^\d{4}(-\d{2}-\d{2})?$/.test(val)) {
        return 'Release Date / Year should be a 4-digit year (e.g. 2026) or YYYY-MM-DD.';
      }
    }
    return null;
  }, [friendly.year]);

  const browserWriteLimit = useMemo(() => getBrowserVideoProcessingLimitBytes(), []);
  const exceedsBrowserWriteLimit = Boolean(
    file && !isTauriDesktop() && capabilities?.writeEngine === 'ffmpeg' && file.size > browserWriteLimit,
  );

  const saveMetadata = async () => {
    if (!file || !capabilities?.canWrite || validationError || reading) return;
    setProcessing(true);
    setProgress(0);
    setStatusText('Applying metadata changes locally...');
    setErrorMessage(null);

    try {
      const coverToUse = removeCover
        ? null
        : newCoverFile || (coverBlob ? coverBlob : undefined);

      const writeRes = await writeAnyMetadata(
        file,
        friendly,
        coverToUse,
        (msg) => setStatusText(msg),
        (p) => setProgress(p),
      );

      setStatusText('Verifying metadata persistence...');
      const verification =
        writeRes.blob.size <= browserWriteLimit
          ? await verifySavedMetadata(
              new File([writeRes.blob], writeRes.name, { type: writeRes.blob.type }),
              friendly,
            )
          : undefined;

      setResult({
        blob: writeRes.blob,
        url: writeRes.url,
        name: writeRes.name,
        action: 'save',
        verification,
      });

      onUploadSuccess();
    } catch (e: unknown) {
      console.error(e);
      setErrorMessage(`Error updating metadata: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setProcessing(false);
    }
  };

  const handleStripMetadata = async () => {
    if (!file || !capabilities?.canStrip || reading) return;
    setShowRemovalModal(false);
    setProcessing(true);
    setProgress(0);
    setStatusText('Stripping identifying metadata tags...');
    setErrorMessage(null);

    try {
      const strippedRes = await stripAnyMetadata(
        file,
        (msg) => setStatusText(msg),
        (p) => setProgress(p),
      );

      setResult({
        blob: strippedRes.blob,
        url: strippedRes.url,
        name: strippedRes.name,
        action: 'strip',
      });

      onUploadSuccess();
    } catch (e: unknown) {
      console.error(e);
      setErrorMessage(`Error removing metadata: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setProcessing(false);
    }
  };

  const clearAllFields = () => {
    setFriendly({
      title: '',
      artist: '',
      album: '',
      year: '',
      genre: '',
      comment: '',
      copyright: '',
      track: '',
      imageDescription: '',
      make: '',
      model: '',
      software: '',
      dateTime: '',
      artistCreator: '',
      copyrightNotice: '',
    });
  };

  const reset = () => {
    if (coverUrl) URL.revokeObjectURL(coverUrl);
    if (newCoverPreview) URL.revokeObjectURL(newCoverPreview);
    if (pendingCoverCrop?.url) URL.revokeObjectURL(pendingCoverCrop.url);
    if (result?.url) URL.revokeObjectURL(result.url);

    readAbortRef.current?.abort();
    readAbortRef.current = null;
    activeReadJobIdRef.current += 1;
    setFile(null);
    setReading(false);
    setReadFailed(false);
    setProcessing(false);
    setResult(null);
    setEntries([]);
    setCapabilities(null);
    setFriendly({});
    setInitialFriendly({});
    setCoverUrl(null);
    setCoverBlob(null);
    setNewCoverFile(null);
    setNewCoverPreview(null);
    setPendingCoverCrop(null);
    setRemoveCover(false);
    setErrorMessage(null);
    setShowRemovalModal(false);
  };

  const fileFormat = file ? getFileFormatLabel(file) : '';
  const isAudioFile = capabilities?.canEditCoverArt;
  const isImageFile =
    file &&
    (file.type.startsWith('image/') ||
      ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'heic', 'tiff'].some((ext) =>
        file.name.toLowerCase().endsWith(ext),
      ));

  const filteredEntries = useMemo(() => {
    if (!searchQuery.trim()) return entries;
    const q = searchQuery.toLowerCase();
    return entries.filter(
      (e) =>
        e.label.toLowerCase().includes(q) ||
        e.rawKey.toLowerCase().includes(q) ||
        e.value.toLowerCase().includes(q) ||
        e.source.toLowerCase().includes(q),
    );
  }, [entries, searchQuery]);

  const footerStatusText = reading
    ? statusText || 'Inspecting media headers...'
    : processing
    ? statusText || 'Processing metadata locally...'
    : !capabilities?.canWrite
    ? 'Save disabled (read-only format)'
    : exceedsBrowserWriteLimit
    ? `Inspection active · browser editing capped at ${Math.round(browserWriteLimit / (1024 * 1024))} MB`
    : !hasChanges
    ? 'No changes to save'
    : validationError
    ? 'Fix validation error to save'
    : 'Unsaved tag edits ready to write';

  return (
    <div
      className={`tool-layout metadata-tool-layout ${
        file || result || processing || reading ? 'has-active-session' : 'is-empty-session'
      }`}
    >
      <ToolHeader
        title="File Details"
        description="Inspect, edit, or strip file metadata and camera tags directly in your browser with zero server uploads."
        icon={TagIcon}
        fileName={file?.name || result?.name}
        fileMeta={
          file
            ? `${formatBytes(file.size)} · ${fileFormat}`
            : result
            ? formatBytes(result.blob.size)
            : undefined
        }
        onUndo={file && !reading && !processing && !result ? () => metadataHistory.undo() : undefined}
        onRedo={file && !reading && !processing && !result ? () => metadataHistory.redo() : undefined}
        canUndo={Boolean(file && !reading && !processing && !result && metadataHistory.canUndo)}
        canRedo={Boolean(file && !reading && !processing && !result && metadataHistory.canRedo)}
        actions={
          !processing && !result ? (
            <ToolModeSwitcher
              label="File tools"
              activeId="metadata-editor"
              options={[
                { id: 'universal-converter', label: 'Convert' },
                { id: 'metadata-editor', label: 'Details' },
                { id: 'archive-hash-tool', label: 'Archive & Hash' },
              ]}
              onSelect={onSelectTool}
            />
          ) : undefined
        }
        onGoHome={() => {
          if (file || result || processing || reading) {
            reset();
          } else {
            onGoHome();
          }
        }}
      />

      {/* Upload Zone */}
      {!file && !result && (
        <div className="tool-upload-frame max-w-2xl mx-auto py-6">
          <FileUploader
            accept="audio/*,video/*,image/*"
            watermarkLabel="METADATA"
            modeSwitcher={
              <ToolModeSwitcher
                label="File tools"
                activeId="metadata-editor"
                options={[
                  { id: 'universal-converter', label: 'Convert' },
                  { id: 'metadata-editor', label: 'Details' },
                  { id: 'archive-hash-tool', label: 'Archive & Hash' },
                ]}
                onSelect={onSelectTool}
              />
            }
            toolTitle="Metadata Inspector"
            toolDescription="Inspect camera EXIF, audio ID3, and container headers on any file size, edit tags safely, or strip identifying data."
            toolEngine={isTauriDesktop() ? 'Native ffprobe / WASM + EXIF' : 'Header Probe + EXIF'}
            onFilesSelected={handleFileSelected}
            label="Upload media or image file to inspect & edit metadata"
            subLabel="Drag & drop MP3, M4A, FLAC, WAV, OGG, OPUS, MP4, MOV, MKV, JPG, PNG, WEBP"
            maxSizeMB={10240}
          />
        </div>
      )}

      {/* Active Ribbon Workbench (stays mounted seamlessly while reading headers or saving) */}
      {file && !result && (
        <div className="flex flex-col flex-1 min-h-0 h-full overflow-hidden">
          <RibbonTabs
            ariaLabel="Metadata view tabs"
            activeId={activeTab}
            onChange={id => setActiveTab(id as 'edit' | 'inventory')}
            tabs={[
              { id: 'edit', label: 'Common Fields' },
              { id: 'inventory', label: `All Tags Inventory (${entries.length})` },
            ]}
          />

          <div className="workspace-shell__ribbon-shelf" role="toolbar" aria-label="Metadata ribbon controls">
            <ToolbarRow>
              <ToolbarGroup label="Status">
                <span className="ctb-status-chip">
                  <i
                    className={`w-1.5 h-1.5 inline-block ${
                      reading
                        ? 'bg-[#2ce583] animate-pulse'
                        : capabilities?.canWrite
                        ? 'bg-[#2ce583]'
                        : 'bg-amber-400'
                    }`}
                    aria-hidden="true"
                  />
                  {reading ? 'Reading headers...' : capabilities?.canWrite ? 'Editable' : 'Read-Only Format'}
                </span>
              </ToolbarGroup>

              {activeTab === 'inventory' && (
                <>
                  <ToolbarSeparator />
                  <ToolbarGroup label="Search">
                    <div className="relative w-56">
                      <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                      <Input
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search tags, keys, values..."
                        className="h-8 w-full pl-8 bg-[#151615] border-[var(--hw-border)] text-xs font-mono rounded-none text-white placeholder:text-zinc-500"
                      />
                    </div>
                  </ToolbarGroup>
                </>
              )}

              {activeTab === 'edit' && isAudioFile && !reading && (
                <>
                  <ToolbarSeparator />
                  <ToolbarGroup label="Artwork">
                    <ToolbarButton
                      icon={<ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />}
                      onClick={handleCoverClick}
                    >
                      <span>Change Cover</span>
                    </ToolbarButton>
                    {(coverUrl || newCoverPreview) && !removeCover && (
                      <ToolbarButton danger onClick={handleRemoveCoverToggle}>
                        Remove Cover
                      </ToolbarButton>
                    )}
                  </ToolbarGroup>
                </>
              )}

              <ToolbarGroup alignEnd>
                {activeTab === 'edit' && capabilities?.canWrite && !reading && (
                  <HoldButton
                    size="sm"
                    radius={0}
                    holdTime={450}
                    resetAfter={300}
                    backgroundColor="#151615"
                    fillColor="#ff4d4d"
                    textColor="#a1a1aa"
                    fillTextColor="#ffffff"
                    icon={<Trash2 className="w-3 h-3" />}
                    doneIcon={<Trash2 className="w-3 h-3" />}
                    doneLabel="Cleared"
                    onHold={clearAllFields}
                    className="!h-8 !px-2.5 text-[11px] font-mono font-semibold border border-[var(--hw-border)]"
                  >
                    Hold to Clear
                  </HoldButton>
                )}

                {capabilities?.canStrip && !reading && (
                  <ToolbarButton
                    danger
                    disabled={processing}
                    icon={<ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />}
                    onClick={() => setShowRemovalModal(true)}
                    className="!border-rose-500/35 !text-rose-300 hover:!bg-rose-500/15"
                  >
                    <span>Strip Identifying Metadata</span>
                  </ToolbarButton>
                )}
              </ToolbarGroup>
            </ToolbarRow>
          </div>

          <input
            ref={coverInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            aria-label="Upload cover art image"
            className="hidden"
            onChange={handleCoverFileChange}
          />

          {/* Main Inspector Area + Right Capabilities Rail */}
          <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden bg-[#151615]">
            <main className="flex-1 min-w-0 min-h-0 overflow-y-auto p-5 sm:p-6 bg-[#151615] hw-preview-grid-stage">
              <div className="max-w-3xl mx-auto space-y-4">
                {errorMessage && (
                  <ErrorBanner
                    message={errorMessage}
                    onDismiss={() => {
                      setErrorMessage(null);
                      setReadFailed(false);
                    }}
                    onRetry={readFailed && file ? () => void handleFileSelected([file]) : saveMetadata}
                  />
                )}

                {validationError && (
                  <div className="p-3 bg-amber-950/70 border border-amber-800 text-amber-200 text-xs flex items-center gap-2 font-mono">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>{validationError}</span>
                  </div>
                )}

                {reading ? (
                  <div className="bg-[#181918] border border-[var(--hw-border)] p-5 space-y-4">
                    <div className="flex items-center justify-between gap-3 flex-wrap border-b border-[var(--hw-border)] pb-3.5">
                      <div>
                        <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-zinc-500 block">
                          00 // HEADER INSPECTION · {Math.round(readProgress)}%
                        </span>
                        <h3 className="text-sm font-bold text-white mt-0.5">
                          Scanning container atoms & metadata dictionary
                        </h3>
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <CallChip
                          icon="terminal"
                          name="probe"
                          argument={statusText || 'Reading file headers...'}
                          status="running"
                          progress={readProgress}
                          size={28}
                          radius={0}
                          surfaceColor="#151615"
                          color="#ececed"
                          progressColor="#2ce583"
                          className="font-mono text-xs border border-[#2ce583]/35"
                          style={{ width: 320, minWidth: 260, maxWidth: '100%' }}
                        />
                        <ToolbarButton
                          tooltip="Cancel header inspection"
                          aria-label="Cancel metadata probe"
                          onClick={() => {
                            readAbortRef.current?.abort();
                            readAbortRef.current = null;
                            activeReadJobIdRef.current += 1;
                            setReading(false);
                            setReadFailed(true);
                            setStatusText('Probe cancelled');
                            setErrorMessage('Metadata inspection was cancelled. Retry when ready.');
                          }}
                        >
                          Cancel
                        </ToolbarButton>
                      </div>
                    </div>
                    <div
                      className="h-1 w-full bg-[#141514] border border-[var(--hw-border)] overflow-hidden"
                      role="progressbar"
                      aria-label="Header inspection progress"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(readProgress)}
                    >
                      <div
                        className="h-full bg-[#2ce583] transition-[width] duration-150 ease-out"
                        style={{ width: `${Math.max(4, Math.round(readProgress))}%` }}
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div className="hw-skeleton h-12" />
                      <div className="hw-skeleton h-12" />
                      <div className="hw-skeleton h-12" />
                      <div className="hw-skeleton h-12" />
                      <div className="hw-skeleton h-12 sm:col-span-2" />
                    </div>
                  </div>
                ) : (
                  <AnimatedContent
                    key={activeTab}
                    distance={8}
                    direction="vertical"
                    duration={0.18}
                    ease="power2.out"
                    trigger="mount"
                    animateOpacity
                  >
                    {activeTab === 'edit' && (
                      <div className="bg-[#181918] border border-[var(--hw-border)] p-5 space-y-5">
                        <div className="border-b border-[var(--hw-border)] pb-3 flex items-center justify-between gap-3">
                          <div>
                            <h3 className="text-sm font-bold text-white flex items-center gap-2">
                              {isImageFile ? (
                                <ImageIcon className="w-4 h-4 text-zinc-400" />
                              ) : (
                                <Music className="w-4 h-4 text-zinc-400" />
                              )}
                              {isImageFile ? 'Image & EXIF Attributes' : 'Container & Media Properties'}
                            </h3>
                            <p className="text-xs text-zinc-400 mt-0.5">
                              {capabilities?.canWrite
                                ? 'Edit properties below before saving your lossless updated copy.'
                                : 'Fields are displayed read-only as client-side writing is unavailable for this format.'}
                            </p>
                          </div>
                        </div>

                        {isImageFile ? (
                          <div className="space-y-4">
                            <div className="space-y-1.5">
                              <label className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400">
                                Image Description / Title
                              </label>
                              <Input
                                disabled={!capabilities?.canWrite}
                                value={friendly.imageDescription || ''}
                                onChange={(e) => setFriendly({ ...friendly, imageDescription: e.target.value })}
                                placeholder="e.g. Mountain sunset"
                                className={INPUT_FIELD_CLASS}
                              />
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                              <div className="space-y-1.5">
                                <label className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400">
                                  Camera Make
                                </label>
                                <Input
                                  disabled={!capabilities?.canWrite}
                                  value={friendly.make || ''}
                                  onChange={(e) => setFriendly({ ...friendly, make: e.target.value })}
                                  placeholder="e.g. Sony, Canon, Apple"
                                  className={INPUT_FIELD_CLASS}
                                />
                              </div>

                              <div className="space-y-1.5">
                                <label className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400">
                                  Camera Model
                                </label>
                                <Input
                                  disabled={!capabilities?.canWrite}
                                  value={friendly.model || ''}
                                  onChange={(e) => setFriendly({ ...friendly, model: e.target.value })}
                                  placeholder="e.g. ILCE-7RM4"
                                  className={INPUT_FIELD_CLASS}
                                />
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                              <div className="space-y-1.5">
                                <label className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400">
                                  Artist / Photographer
                                </label>
                                <Input
                                  disabled={!capabilities?.canWrite}
                                  value={friendly.artistCreator || ''}
                                  onChange={(e) => setFriendly({ ...friendly, artistCreator: e.target.value })}
                                  placeholder="e.g. Ansel Adams"
                                  className={INPUT_FIELD_CLASS}
                                />
                              </div>

                              <div className="space-y-1.5">
                                <label className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400">
                                  Software / Processing
                                </label>
                                <Input
                                  disabled={!capabilities?.canWrite}
                                  value={friendly.software || ''}
                                  onChange={(e) => setFriendly({ ...friendly, software: e.target.value })}
                                  placeholder="e.g. Compactor Studio"
                                  className={INPUT_FIELD_CLASS}
                                />
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                              <div className="space-y-1.5">
                                <label className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400">
                                  Date / Time
                                </label>
                                <Input
                                  disabled={!capabilities?.canWrite}
                                  value={friendly.dateTime || ''}
                                  onChange={(e) => setFriendly({ ...friendly, dateTime: e.target.value })}
                                  placeholder="e.g. 2026:10:10 12:00:00"
                                  className={INPUT_FIELD_CLASS}
                                />
                              </div>

                              <div className="space-y-1.5">
                                <label className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400">
                                  Copyright Notice
                                </label>
                                <Input
                                  disabled={!capabilities?.canWrite}
                                  value={friendly.copyrightNotice || ''}
                                  onChange={(e) => setFriendly({ ...friendly, copyrightNotice: e.target.value })}
                                  placeholder="e.g. © 2026 All Rights Reserved"
                                  className={INPUT_FIELD_CLASS}
                                />
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-4">
                            <div className="space-y-1.5">
                              <label className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400">
                                Track / Media Title
                              </label>
                              <Input
                                disabled={!capabilities?.canWrite}
                                value={friendly.title || ''}
                                onChange={(e) => setFriendly({ ...friendly, title: e.target.value })}
                                placeholder="e.g. Symphony No. 5"
                                className={INPUT_FIELD_CLASS}
                              />
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                              <div className="space-y-1.5">
                                <label className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400">
                                  Artist / Creator
                                </label>
                                <Input
                                  disabled={!capabilities?.canWrite}
                                  value={friendly.artist || ''}
                                  onChange={(e) => setFriendly({ ...friendly, artist: e.target.value })}
                                  placeholder="e.g. Ludwig van Beethoven"
                                  className={INPUT_FIELD_CLASS}
                                />
                              </div>

                              <div className="space-y-1.5">
                                <label className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400">
                                  Album / Collection
                                </label>
                                <Input
                                  disabled={!capabilities?.canWrite}
                                  value={friendly.album || ''}
                                  onChange={(e) => setFriendly({ ...friendly, album: e.target.value })}
                                  placeholder="e.g. Classical Masterpieces"
                                  className={INPUT_FIELD_CLASS}
                                />
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                              <div className="space-y-1.5">
                                <label className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400">
                                  Release Year / Date
                                </label>
                                <Input
                                  disabled={!capabilities?.canWrite}
                                  value={friendly.year || ''}
                                  onChange={(e) => setFriendly({ ...friendly, year: e.target.value })}
                                  placeholder="e.g. 1808 or 2026"
                                  className={INPUT_FIELD_CLASS}
                                />
                              </div>

                              <div className="space-y-1.5">
                                <label className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400">
                                  Genre
                                </label>
                                <Input
                                  disabled={!capabilities?.canWrite}
                                  value={friendly.genre || ''}
                                  onChange={(e) => setFriendly({ ...friendly, genre: e.target.value })}
                                  placeholder="e.g. Classical"
                                  className={INPUT_FIELD_CLASS}
                                />
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                              <div className="space-y-1.5">
                                <label className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400">
                                  Track Number
                                </label>
                                <Input
                                  disabled={!capabilities?.canWrite}
                                  value={friendly.track || ''}
                                  onChange={(e) => setFriendly({ ...friendly, track: e.target.value })}
                                  placeholder="e.g. 1/12"
                                  className={INPUT_FIELD_CLASS}
                                />
                              </div>

                              <div className="space-y-1.5">
                                <label className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400">
                                  Copyright
                                </label>
                                <Input
                                  disabled={!capabilities?.canWrite}
                                  value={friendly.copyright || ''}
                                  onChange={(e) => setFriendly({ ...friendly, copyright: e.target.value })}
                                  placeholder="e.g. © 2026 Label Records"
                                  className={INPUT_FIELD_CLASS}
                                />
                              </div>
                            </div>

                            <div className="space-y-1.5">
                              <label className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400">
                                Comment / Notes
                              </label>
                              <Input
                                disabled={!capabilities?.canWrite}
                                value={friendly.comment || ''}
                                onChange={(e) => setFriendly({ ...friendly, comment: e.target.value })}
                                placeholder="e.g. Remastered 2026"
                                className={INPUT_FIELD_CLASS}
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {activeTab === 'inventory' && (
                      <div className="bg-[#181918] border border-[var(--hw-border)] p-5 space-y-4">
                        <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between border-b border-[var(--hw-border)] pb-3.5">
                          <div>
                            <h3 className="text-sm font-bold text-white flex items-center gap-2">
                              <Search className="w-4 h-4 text-zinc-400" />
                              Discovered Tag Inventory
                            </h3>
                            <p className="text-xs text-zinc-400 mt-0.5">
                              Raw file headers, EXIF/ID3 keys, and container properties extracted locally.
                            </p>
                          </div>
                          <span className="font-mono text-[11px] text-zinc-400">
                            {filteredEntries.length} / {entries.length} tags
                          </span>
                        </div>

                        {filteredEntries.length === 0 ? (
                          <div className="text-center py-8 text-zinc-500 text-xs font-mono">
                            {entries.length === 0
                              ? 'No metadata tags found in this file.'
                              : 'No tags match your search query.'}
                          </div>
                        ) : (
                          <div className="space-y-4">
                            {Array.from(
                              filteredEntries.reduce((acc, entry) => {
                                const grp = entry.group || 'GENERAL METADATA';
                                if (!acc.has(grp)) acc.set(grp, []);
                                acc.get(grp)!.push(entry);
                                return acc;
                              }, new Map<string, MetadataTagEntry[]>()),
                            ).map(([groupTitle, groupItems]) => (
                              <div key={groupTitle} className="space-y-2">
                                <div className="flex items-center justify-between px-0.5">
                                  <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400">
                                    {groupTitle}
                                  </span>
                                  <span className="text-[10px] font-mono text-zinc-500">
                                    {groupItems.length} {groupItems.length === 1 ? 'tag' : 'tags'}
                                  </span>
                                </div>
                                {groupItems.map((entry) => (
                                  <div
                                    key={entry.id}
                                    className="p-3 bg-[#151615] border border-[var(--hw-border)] flex flex-col gap-1.5 text-xs hover:border-white/25 transition-colors"
                                  >
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <span className="font-semibold text-white">{entry.label}</span>
                                      <span className="font-mono text-[10px] text-zinc-400 bg-[#1b1c1b] px-1.5 py-0.5 border border-[var(--hw-border)]">
                                        {entry.rawKey}
                                      </span>
                                      <span className="text-[9px] font-mono uppercase tracking-wider text-zinc-500 bg-[#111211] px-1.5 py-0.5 border border-[var(--hw-border)]">
                                        {entry.source}
                                      </span>
                                      {entry.isEditable ? (
                                        <span className="text-[9px] font-mono text-[#2ce583] bg-[#2ce583]/10 px-1.5 py-0.5 border border-[#2ce583]/25">
                                          Editable
                                        </span>
                                      ) : (
                                        <span
                                          title={entry.readOnlyReason}
                                          className="text-[9px] font-mono text-zinc-500 bg-[#1b1c1b] px-1.5 py-0.5 border border-[var(--hw-border)]"
                                        >
                                          Read-only
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-zinc-300 font-mono text-[11px] whitespace-pre-wrap break-words bg-[#111211] p-2 border border-[var(--hw-border)]">
                                      {entry.value}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </AnimatedContent>
                )}
              </div>
            </main>

            {/* Right Capabilities & Artwork Inspector Panel */}
            <aside className="w-full lg:w-[19.5rem] bg-[#181918] border-t lg:border-t-0 lg:border-l border-[var(--hw-border)] flex flex-col shrink-0 max-h-64 lg:max-h-none lg:h-full overflow-y-auto">
              <div className="h-10 px-4 border-b border-[var(--hw-border)] bg-[#141514] flex items-center justify-between shrink-0">
                <span className="text-[11px] font-mono font-bold text-white uppercase tracking-wider">
                  File & Capabilities
                </span>
                <span className="text-[10px] px-2 py-0.5 border border-[var(--hw-border)] bg-[#151615] text-zinc-300 font-mono">
                  {fileFormat}
                </span>
              </div>

              <div className="p-4 flex flex-col items-center space-y-4">
                {isAudioFile && (
                  <div className="flex flex-col items-center space-y-2.5 w-full">
                    <div
                      onClick={handleCoverClick}
                      title="Click to upload and crop square cover art"
                      aria-label="Upload and crop square cover art"
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleCoverClick();
                        }
                      }}
                      className="w-32 h-32 border border-dashed border-[var(--hw-border-strong)] bg-[#151615] overflow-hidden flex flex-col items-center justify-center cursor-pointer hover:border-white/50 group transition-colors"
                    >
                      {!removeCover && newCoverPreview ? (
                        <img src={newCoverPreview} alt="New cover" className="w-full h-full object-cover" />
                      ) : !removeCover && coverUrl ? (
                        <img src={coverUrl} alt="Cover" className="w-full h-full object-cover" />
                      ) : (
                        <div className="text-center p-2 text-zinc-500">
                          <ImageIcon className="w-6 h-6 mx-auto mb-1 text-zinc-400" />
                          <span className="text-[10px] font-mono block text-zinc-400">Cover Art</span>
                          <span className="text-[9px] font-mono text-zinc-600 block">JPG / PNG</span>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                <div className="w-full bg-[#151615] border border-[var(--hw-border)] p-3.5 space-y-2 text-xs font-mono">
                  <div className="flex justify-between gap-2 text-zinc-400 text-[11px]">
                    <span className="shrink-0">File Name</span>
                    <span className="text-white font-medium truncate max-w-[155px]">{file.name}</span>
                  </div>
                  <div className="flex justify-between text-zinc-400 text-[11px]">
                    <span>Size</span>
                    <span className="text-white font-medium">{formatBytes(file.size)}</span>
                  </div>
                  <div className="flex justify-between text-zinc-400 text-[11px]">
                    <span>Discovered Tags</span>
                    <span className="text-white font-medium">{entries.length} fields</span>
                  </div>
                  <div className="flex justify-between text-zinc-400 text-[11px]">
                    <span>Writing Support</span>
                    <span className={`font-semibold ${capabilities?.canWrite ? 'text-[#2ce583]' : 'text-amber-400'}`}>
                      {reading ? 'Probing...' : capabilities?.canWrite ? 'Supported (Lossless)' : 'Read-Only'}
                    </span>
                  </div>
                </div>

                {capabilities && !capabilities.canWrite && !reading && (
                  <div className="w-full p-3 bg-amber-950/30 border border-amber-800/40 text-[11px] text-amber-200/90 leading-relaxed space-y-1">
                    <div className="font-mono font-bold flex items-center gap-1.5 text-amber-300">
                      <Lock className="w-3.5 h-3.5" /> Read-Only Format
                    </div>
                    <p>{capabilities.writeLimitations || 'Writing is not safely supported client-side without re-encoding.'}</p>
                  </div>
                )}
              </div>
            </aside>
          </div>

          {/* Bottom Thin Strip */}
          <footer className="workspace-bottom-strip">
            <div className="workspace-bottom-strip__queue">
              <span className="px-2 py-0.5 bg-[#151615] border border-[var(--hw-border)] text-[10px] font-mono font-semibold text-zinc-300 uppercase shrink-0">
                {fileFormat || 'FILE'}
              </span>
              <span className="font-mono text-xs text-zinc-400 truncate">
                {footerStatusText}
              </span>
            </div>

            <div className="workspace-bottom-strip__actions">
              <SlideCommit
                label="Save File"
                doneLabel="Metadata Saved"
                processing={processing}
                processingProgress={progress}
                processingLabel="metadata"
                processingDetail={statusText || 'Updating metadata...'}
                onConfirm={() => {
                  if (!reading && !processing && capabilities?.canWrite && hasChanges && !validationError) {
                    saveMetadata();
                  }
                }}
                disabled={reading || processing || !capabilities?.canWrite || !hasChanges || Boolean(validationError)}
                trackColor="#141514"
                handleColor="#ececed"
                successColor="#2ce583"
                width={210}
                height={36}
                radius={0}
                className="font-mono text-xs shrink-0"
              />
            </div>
          </footer>
        </div>
      )}

      {/* Square Cover Art Crop Modal */}
      {pendingCoverCrop && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Crop cover artwork to square"
          onKeyDown={(e) => {
            if (e.key === 'Escape' && !applyingCoverCrop) {
              handleCancelCoverCrop();
            }
          }}
        >
          <div className="hw-dialog-box bg-[#151615] border border-white/20 max-w-lg w-full rounded-[2px] overflow-hidden shadow-[0_28px_80px_rgba(0,0,0,0.85)]">
            <div className="h-10 px-4 bg-[#111211] border-b border-white/10 flex items-center justify-between gap-3 font-mono text-[10px] font-semibold tracking-widest text-zinc-400">
              <span className="inline-flex items-center gap-2 text-zinc-200">
                <i className="w-1.5 h-1.5 bg-[#2ce583] inline-block" aria-hidden="true" />
                00 // CROP COVER ART (1:1 SQUARE)
              </span>
              <span className="text-zinc-500 truncate max-w-[12rem]">{pendingCoverCrop.name}</span>
            </div>

            <div className="p-5 space-y-4">
              <div className="bg-[#111211] border border-white/10 p-5 flex items-center justify-center min-h-[240px] max-h-[56vh] overflow-hidden hw-preview-grid-stage">
                <ReactCrop
                  crop={coverCrop}
                  aspect={1}
                  keepSelection
                  ruleOfThirds
                  minWidth={24}
                  minHeight={24}
                  onChange={(_pixelCrop, percentCrop) => {
                    if (percentCrop.width > 0 && percentCrop.height > 0) {
                      setCoverCrop(percentCrop);
                    }
                  }}
                  onComplete={(_pixelCrop, percentCrop) => {
                    if (percentCrop.width > 0 && percentCrop.height > 0) {
                      setCoverCrop(percentCrop);
                    }
                  }}
                  className="obsidian-react-crop"
                >
                  <img
                    ref={coverCropImgRef}
                    src={pendingCoverCrop.url}
                    alt="Crop uploaded cover art"
                    onLoad={(e) => {
                      resetSquareCoverCrop(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight);
                    }}
                    className="max-h-[44vh] max-w-full w-auto h-auto block select-none"
                  />
                </ReactCrop>
              </div>

              <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-zinc-400">
                <span>Drag box edges to frame 1:1 square artwork.</span>
                <button
                  type="button"
                  onClick={() => {
                    const img = coverCropImgRef.current;
                    if (img) resetSquareCoverCrop(img.naturalWidth, img.naturalHeight);
                  }}
                  className="px-2.5 py-1 border border-[var(--hw-border)] bg-[#181918] hover:border-[var(--hw-border-strong)] hover:text-white text-zinc-300 cursor-pointer shrink-0"
                >
                  Reset Square
                </button>
              </div>
            </div>

            <div className="px-5 py-3.5 bg-[#111211] border-t border-white/10 flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleCancelCoverCrop}
                className="h-9 px-4 text-[11px] font-mono font-semibold uppercase tracking-wider rounded-[2px] border-white/15 bg-[#181918] text-zinc-300 hover:bg-[#232523] hover:text-white cursor-pointer"
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={applyingCoverCrop}
                onClick={() => void handleConfirmCoverCrop()}
                className="h-9 px-4 text-[11px] font-mono font-semibold uppercase tracking-wider rounded-[2px] bg-[#ececed] hover:bg-white text-[#151615] cursor-pointer"
              >
                {applyingCoverCrop ? 'Applying...' : 'Confirm Crop'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal for Metadata Removal */}
      {showRemovalModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="hw-dialog-box bg-[#151615] border border-white/20 max-w-lg w-full rounded-[2px] overflow-hidden shadow-[0_28px_80px_rgba(0,0,0,0.85)]">
            <div className="h-10 px-4 bg-[#111211] border-b border-white/10 flex items-center justify-between gap-3 font-mono text-[10px] font-semibold tracking-widest text-zinc-400">
              <span className="inline-flex items-center gap-2 text-zinc-200">
                <i className="w-1.5 h-1.5 bg-[#ff4d2e] inline-block" aria-hidden="true" />
                00 // STRIP METADATA
              </span>
              <span className="text-zinc-500">LOSSLESS STREAM COPY</span>
            </div>
            <div className="p-5 space-y-4">
              <div className="flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-[2px] bg-[#ff4d2e]/10 border border-[#ff4d2e]/35 flex items-center justify-center shrink-0 text-[#ff4d2e]">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div className="space-y-1 pt-0.5">
                  <h3 className="text-base font-semibold text-white tracking-tight leading-none">Strip Identifying Metadata</h3>
                  <p className="text-xs text-zinc-400">
                    Define and verify the exact scope of metadata removal for this file.
                  </p>
                </div>
              </div>

              <div className="p-3.5 bg-[#111211] border border-white/10 rounded-[2px] space-y-2 text-xs">
                <span className="font-mono text-[10px] font-semibold text-zinc-400 uppercase tracking-wider block">
                  Verified Removal Scope for {fileFormat}
                </span>
                <p className="text-zinc-300 leading-relaxed">
                  {capabilities?.stripScope || 'Removes container tags and identifying header information.'}
                </p>
                <div className="pt-1 text-[11px] font-mono text-[#2ce583] flex items-center gap-1.5">
                  <CheckCircle className="w-3.5 h-3.5" />
                  <span>Lossless stream copy (zero re-encoding loss)</span>
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 bg-[#111211] border-t border-white/10 flex justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowRemovalModal(false)}
                className="h-9 px-4 text-[11px] font-mono font-semibold uppercase tracking-wider rounded-[2px] border-white/15 bg-[#181918] text-zinc-300 hover:bg-[#232523] hover:text-white cursor-pointer"
              >
                Cancel
              </Button>
              <Button
                size="sm"
                onClick={handleStripMetadata}
                className="h-9 px-4 text-[11px] font-mono font-semibold uppercase tracking-wider rounded-[2px] bg-[#ff4d2e] hover:bg-[#ff6247] text-white cursor-pointer"
              >
                Confirm & Strip
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Result Screen */}
      {result && !reading && !processing && (
        <div className="pdf-export-result-wrap">
          <Card className="pdf-export-result w-full max-w-xl mx-auto border border-[var(--hw-border-strong)] border-t-2 border-t-[#2ce583] bg-[#181918] shadow-2xl text-center p-8 space-y-6 rounded-none">
            <div className="flex justify-center">
              <CallChip
                icon="terminal"
                name="metadata"
                argument={result.action === 'strip' ? 'tags stripped lossless' : 'tags updated lossless'}
                status="done"
                size={28}
                radius={0}
                surfaceColor="#151615"
                doneColor="#2ce583"
                className="font-mono text-xs"
              />
            </div>
            <div className="w-14 h-14 bg-[#2ce583]/10 text-[#2ce583] flex items-center justify-center mx-auto border border-[#2ce583]/25">
              <CheckCircle className="w-7 h-7" />
            </div>

            <div className="space-y-1.5">
              <h3 className="text-xl font-bold text-white">
                {result.action === 'strip' ? 'Metadata Stripped!' : 'Metadata Processed!'}
              </h3>
              <p className="text-xs text-zinc-400">
                {result.action === 'strip'
                  ? 'All identifying tags and artwork have been removed cleanly.'
                  : 'Your updated file has been compiled cleanly without quality loss.'}
              </p>
            </div>

            {result.verification && (
              <div className="p-4 bg-[#151615] border border-[var(--hw-border)] text-left space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-white flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-[#2ce583]" />
                    Round-Trip Verification Report
                  </span>
                  <span
                    className={`text-[10px] font-mono font-bold px-2 py-0.5 border ${
                      result.verification.verified
                        ? 'bg-[#2ce583]/10 text-[#2ce583] border-[#2ce583]/25'
                        : 'bg-amber-500/10 text-amber-400 border-amber-500/25'
                    }`}
                  >
                    {result.verification.verified ? 'All Changes Verified' : 'Partial Retention'}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center pt-1">
                  <div className="p-2 border border-[var(--hw-border)] bg-[#181918]">
                    <span className="block text-xs font-mono font-bold text-[#2ce583]">
                      {result.verification.persistedCount}
                    </span>
                    <span className="text-[10px] text-zinc-500">Persisted</span>
                  </div>
                  <div className="p-2 border border-[var(--hw-border)] bg-[#181918]">
                    <span className="block text-xs font-mono font-bold text-amber-400">
                      {result.verification.normalizedCount}
                    </span>
                    <span className="text-[10px] text-zinc-500">Normalized</span>
                  </div>
                  <div className="p-2 border border-[var(--hw-border)] bg-[#181918]">
                    <span className="block text-xs font-mono font-bold text-rose-400">
                      {result.verification.droppedCount}
                    </span>
                    <span className="text-[10px] text-zinc-500">Dropped</span>
                  </div>
                </div>

                {result.verification.details.retained.length > 0 && (
                  <p className="text-[11px] font-mono text-zinc-400">
                    Retained tags: {result.verification.details.retained.join(', ')}
                  </p>
                )}
              </div>
            )}

            <div className="p-4 bg-[#151615] border border-[var(--hw-border)] text-left truncate flex items-center gap-3.5">
              <div className="w-11 h-11 bg-[#181918] border border-[var(--hw-border)] flex items-center justify-center shrink-0 overflow-hidden text-zinc-400">
                {!removeCover && (newCoverPreview || coverUrl) ? (
                  <img
                    src={newCoverPreview || coverUrl || ''}
                    alt="Cover"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <FileText className="w-5 h-5 text-zinc-400" />
                )}
              </div>
              <div className="truncate flex-1 min-w-0">
                <span className="block text-xs font-bold truncate text-white">{result.name}</span>
                <span className="text-[11px] font-mono text-zinc-400 truncate block mt-0.5">
                  {formatBytes(result.blob.size)} · {friendly.title || friendly.imageDescription || 'Cleaned File'}
                </span>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row justify-center gap-3 pt-2">
              <ResultDownloadButton
                result={result}
                className="inline-flex items-center justify-center gap-2 bg-[#ececed] hover:bg-white text-[#151615] font-mono font-bold px-6 py-3 text-xs cursor-pointer transition-colors"
              >
                Download File
              </ResultDownloadButton>
              <Button
                onClick={reset}
                variant="outline"
                className="rounded-none h-11 text-xs font-mono font-bold border-[var(--hw-border)] hover:bg-[#232523] text-zinc-300 hover:text-white cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5 mr-1.5" /> Edit Another File
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
