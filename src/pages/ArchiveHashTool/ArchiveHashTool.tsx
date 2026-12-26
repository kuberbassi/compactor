import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  Download,
  FileArchive,
  FolderOpen,
  GripVertical,
  Layers,
  Lock,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { ToolHeader } from '../../components/Common/ToolHeader';
import { ToolModeSwitcher } from '../../components/Common/ToolModeSwitcher';
import { FileUploader } from '../../components/Common/FileUploader';
import { ErrorBanner } from '../../components/Common/ErrorBanner';
import { ResultDownloadButton } from '../../components/Common/ResultDownloadButton';
import { downloadResult } from '../../utils/batch';
import { Card } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { formatBytes } from '../../utils/image';
import HoldButton from '../../components/HoldButton';
import GlideSelect from '../../components/GlideSelect';
import SlideCommit from '../../components/SlideCommit';
import CallChip from '../../components/CallChip';
import { WarmTooltip, WarmTooltipGroup } from '../../components/WarmTooltip';
import { useActionHistory } from '../../hooks/useActionHistory';
import {
  computeFileHashes,
  createZipArchive,
  inspectZipArchive,
  verifyHashMatch,
  type FileHashDigest,
  type ZipCompressionLevel,
  type ZipEntryInfo,
} from '../../utils/archiveAndHash';

type ArchiveHashTab = 'extract' | 'create' | 'hash';

function triggerBlobDownload(blob: Blob, filename: string) {
  downloadResult({ blob, url: '', name: filename });
}

const ARCHIVE_TABS: ReadonlyArray<{ id: ArchiveHashTab; label: string; icon: typeof FolderOpen }> = [
  { id: 'extract', label: 'Extract ZIP', icon: FolderOpen },
  { id: 'create', label: 'Create ZIP', icon: Archive },
  { id: 'hash', label: 'Verify Hash (SHA-256)', icon: ShieldCheck },
];

export function ArchiveHashTool({
  onGoHome,
  onSelectTool = () => undefined,
  onUploadSuccess,
}: {
  onGoHome: () => void;
  onSelectTool?: (toolId: string) => void;
  onUploadSuccess: () => void;
}) {
  const [activeTab, setActiveTab] = useState<ArchiveHashTab>('extract');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Extract ZIP state
  const [zipFile, setZipFile] = useState<File | null>(null);
  const [zipEntries, setZipEntries] = useState<ZipEntryInfo[]>([]);
  const [zipFilter, setZipFilter] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [extractProgress, setExtractProgress] = useState(0);
  const [extractDetail, setExtractDetail] = useState('Unpacking ZIP central directory & entry table');

  // Create ZIP state
  const [createFiles, setCreateFiles] = useState<File[]>([]);
  const [archiveName, setArchiveName] = useState('archive.zip');
  const [compressionLevel, setCompressionLevel] = useState<ZipCompressionLevel>(6);
  const [creatingZip, setCreatingZip] = useState(false);
  const [createProgress, setCreateProgress] = useState(0);
  const [createDetail, setCreateDetail] = useState('Deflating entries...');
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropTargetIndex, setDropTargetIndex] = useState<number | null>(null);
  const [isAppendDragOver, setIsAppendDragOver] = useState(false);
  const appendInputRef = useRef<HTMLInputElement>(null);
  const [zipResult, setZipResult] = useState<{
    url: string;
    name: string;
    blob: Blob;
    totalInputBytes: number;
    entryCount: number;
  } | null>(null);

  // Hash Verifier state
  const [hashFile, setHashFile] = useState<File | null>(null);
  const [computingHash, setComputingHash] = useState(false);
  const [hashProgress, setHashProgress] = useState(0);
  const [hashProcessedBytes, setHashProcessedBytes] = useState(0);
  const [hashDetail, setHashDetail] = useState('Computing SHA-256 · SHA-1 · SHA-512...');
  const [digests, setDigests] = useState<FileHashDigest | null>(null);
  const [expectedHash, setExpectedHash] = useState('');
  const [copiedAlgo, setCopiedAlgo] = useState<string | null>(null);
  const isRestoringHistoryRef = useRef(false);
  const hadSessionRef = useRef(false);

  const archiveHistorySnap = {
    activeTab,
    zipFilter,
    createFiles,
    archiveName,
    compressionLevel,
    expectedHash,
  };

  const archiveHistory = useActionHistory<typeof archiveHistorySnap>(archiveHistorySnap, {
    maxEntries: 50,
    enableShortcuts: Boolean((zipFile || createFiles.length > 0 || hashFile) && !extracting && !creatingZip && !computingHash && !zipResult),
    isEqual: (a, b) =>
      a.activeTab === b.activeTab &&
      a.zipFilter === b.zipFilter &&
      a.archiveName === b.archiveName &&
      a.compressionLevel === b.compressionLevel &&
      a.expectedHash === b.expectedHash &&
      a.createFiles.length === b.createFiles.length &&
      a.createFiles.every((f, idx) => f === b.createFiles[idx]),
    onRestore: (snap) => {
      isRestoringHistoryRef.current = true;
      setActiveTab(snap.activeTab);
      setZipFilter(snap.zipFilter);
      setCreateFiles(snap.createFiles);
      setArchiveName(snap.archiveName);
      setCompressionLevel(snap.compressionLevel);
      setExpectedHash(snap.expectedHash);
      queueMicrotask(() => {
        isRestoringHistoryRef.current = false;
      });
    },
  });

  useEffect(() => {
    const active = Boolean(zipFile || createFiles.length > 0 || hashFile) && !zipResult;
    if (!active) {
      hadSessionRef.current = false;
      return;
    }
    if (extracting || creatingZip || computingHash || isRestoringHistoryRef.current) return;
    if (!hadSessionRef.current) {
      hadSessionRef.current = true;
      archiveHistory.reset(archiveHistorySnap);
      return;
    }
    archiveHistory.record(archiveHistorySnap);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    zipFile,
    createFiles,
    hashFile,
    zipResult,
    extracting,
    creatingZip,
    computingHash,
    activeTab,
    zipFilter,
    archiveName,
    compressionLevel,
    expectedHash,
  ]);

  useEffect(() => {
    return () => {
      if (zipResult?.url) {
        URL.revokeObjectURL(zipResult.url);
      }
    };
  }, [zipResult?.url]);

  const handleExtractSelect = async (files: File[]) => {
    const selected = files[0];
    if (!selected) return;
    setErrorMessage(null);
    setZipFile(selected);
    setZipEntries([]);
    setZipFilter('');
    setExtractProgress(5);
    setExtractDetail('Reading ZIP archive...');
    setExtracting(true);
    try {
      const entries = await inspectZipArchive(selected, (p) => {
        setExtractProgress(p.percent);
        if (p.detail) setExtractDetail(p.detail);
      });
      setExtractProgress(100);
      setZipEntries(entries);
      onUploadSuccess();
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? `Could not read ZIP archive: ${err.message}`
          : 'Could not read ZIP archive.',
      );
      setZipFile(null);
    } finally {
      setExtracting(false);
    }
  };

  const filteredEntries = useMemo(() => {
    const query = zipFilter.trim().toLowerCase();
    if (!query) return zipEntries;
    return zipEntries.filter((entry) => entry.name.toLowerCase().includes(query));
  }, [zipEntries, zipFilter]);

  const totalExtractedBytes = useMemo(
    () => zipEntries.reduce((sum, entry) => sum + entry.size, 0),
    [zipEntries],
  );

  const totalCreateBytes = useMemo(
    () => createFiles.reduce((sum, file) => sum + file.size, 0),
    [createFiles],
  );

  const handleDownloadEntry = (entry: ZipEntryInfo) => {
    const copy = new Uint8Array(entry.data.byteLength);
    copy.set(entry.data);
    const baseName = entry.name.split('/').pop() || 'file';
    triggerBlobDownload(new Blob([copy.buffer]), baseName);
  };

  const handleDownloadAllEntries = async () => {
    for (let i = 0; i < filteredEntries.length; i += 1) {
      handleDownloadEntry(filteredEntries[i]);
      if (i + 1 < filteredEntries.length) {
        await new Promise((r) => setTimeout(r, 120));
      }
    }
  };

  const handleAddCreateFiles = (files: File[]) => {
    if (files.length === 0) return;
    setErrorMessage(null);
    setZipResult(null);
    setCreateFiles((prev) => [...prev, ...files]);
    onUploadSuccess();
  };

  const reorderCreateFile = (fromIndex: number, toIndex: number) => {
    if (
      fromIndex === toIndex
      || fromIndex < 0
      || toIndex < 0
      || fromIndex >= createFiles.length
      || toIndex >= createFiles.length
    ) {
      return;
    }
    setCreateFiles((prev) => {
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
    setZipResult(null);
  };

  const handleCreateZip = async () => {
    if (createFiles.length === 0 || creatingZip) return;
    setErrorMessage(null);
    setCreatingZip(true);
    setCreateProgress(5);
    setCreateDetail(`Preparing ${createFiles.length} ${createFiles.length === 1 ? 'entry' : 'entries'}...`);
    try {
      const { blob, totalInputBytes, entryCount } = await createZipArchive(
        createFiles,
        compressionLevel,
        (p) => {
          setCreateProgress(p.percent);
          if (p.detail) setCreateDetail(p.detail);
        },
      );
      setCreateProgress(100);
      const cleanName = (archiveName.trim() || 'archive').replace(/\.zip$/i, '') + '.zip';
      const url = URL.createObjectURL(blob);
      setZipResult({ url, name: cleanName, blob, totalInputBytes, entryCount });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to create ZIP archive.');
    } finally {
      setCreatingZip(false);
    }
  };

  const handleHashFileSelect = async (files: File[]) => {
    const selected = files[0];
    if (!selected) return;
    setErrorMessage(null);
    setHashFile(selected);
    setDigests(null);
    setHashProgress(4);
    setHashProcessedBytes(0);
    setHashDetail('Initializing hash engine...');
    setComputingHash(true);
    try {
      const computed = await computeFileHashes(selected, selected.name, (p) => {
        setHashProgress(p.percent);
        if (typeof p.processedBytes === 'number') {
          setHashProcessedBytes(p.processedBytes);
        }
        if (p.detail) {
          setHashDetail(p.detail);
        }
      });
      setHashProgress(100);
      setHashProcessedBytes(selected.size);
      setDigests(computed);
      onUploadSuccess();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to compute file hashes.');
    } finally {
      setComputingHash(false);
    }
  };

  const handlePasteExpectedHash = async () => {
    try {
      const text = await navigator.clipboard?.readText?.();
      if (text) setExpectedHash(text.trim());
    } catch {
      setErrorMessage('Clipboard read was denied — paste directly with Ctrl+V into the field.');
    }
  };

  const handleDownloadSha256File = () => {
    if (!digests || !hashFile) return;
    const manifest = `${digests.sha256}  ${hashFile.name}\n`;
    triggerBlobDownload(new Blob([manifest], { type: 'text/plain;charset=utf-8' }), `${hashFile.name}.sha256`);
  };

  const handleCopyDigest = async (algo: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedAlgo(algo);
      setTimeout(() => setCopiedAlgo((prev) => (prev === algo ? null : prev)), 1500);
    } catch {
      setErrorMessage('Clipboard access was denied by the browser.');
    }
  };

  const hashVerification = useMemo(() => {
    if (!digests) return null;
    return verifyHashMatch(digests, expectedHash);
  }, [digests, expectedHash]);

  const resetExtractTab = () => {
    setZipFile(null);
    setZipEntries([]);
    setZipFilter('');
    setExtracting(false);
    setExtractProgress(0);
  };

  const resetCreateTab = () => {
    setCreateFiles([]);
    setCreatingZip(false);
    setCreateProgress(0);
    setZipResult(null);
  };

  const resetHashTab = () => {
    setHashFile(null);
    setComputingHash(false);
    setHashProgress(0);
    setHashProcessedBytes(0);
    setDigests(null);
    setExpectedHash('');
  };

  const resetActiveTabSession = () => {
    setErrorMessage(null);
    if (activeTab === 'extract') resetExtractTab();
    else if (activeTab === 'create') resetCreateTab();
    else resetHashTab();
  };

  const resetAllSessions = () => {
    setErrorMessage(null);
    resetExtractTab();
    resetCreateTab();
    resetHashTab();
  };

  const hasSession = Boolean(zipFile || createFiles.length > 0 || hashFile);

  const utilityModeSwitcher = (
    <div className="upload-workbench__mode-stack">
      <ToolModeSwitcher
        label="File utilities"
        activeId="archive-hash-tool"
        options={[
          { id: 'universal-converter', label: 'Convert' },
          { id: 'metadata-editor', label: 'Details' },
          { id: 'archive-hash-tool', label: 'Archive & Hash' },
        ]}
        onSelect={onSelectTool}
      />
      <ToolModeSwitcher
        label="Archive operations"
        activeId={activeTab}
        options={[
          { id: 'extract', label: 'Extract ZIP' },
          { id: 'create', label: 'Create ZIP' },
          { id: 'hash', label: 'Verify Hash' },
        ]}
        onSelect={(tabId) => {
          setActiveTab(tabId as ArchiveHashTab);
          setErrorMessage(null);
        }}
      />
    </div>
  );

  return (
    <div className={`tool-layout archive-tool-layout ${hasSession ? 'has-active-session' : 'is-empty-session'}`}>
      <ToolHeader
        title="Archive & File Hash"
        description="Extract or create ZIP archives and verify SHA-256, SHA-1, and SHA-512 checksums locally in your browser."
        icon={FileArchive}
        fileName={
          activeTab === 'extract'
            ? zipFile?.name
            : activeTab === 'hash'
            ? hashFile?.name
            : createFiles.length === 1
            ? createFiles[0]?.name
            : createFiles.length > 1
            ? `${createFiles.length} files queued`
            : undefined
        }
        fileMeta={
          activeTab === 'extract' && zipFile
            ? `${formatBytes(zipFile.size)} · ${zipEntries.length} items`
            : activeTab === 'hash' && hashFile
            ? formatBytes(hashFile.size)
            : activeTab === 'create' && createFiles.length > 0
            ? formatBytes(totalCreateBytes)
            : undefined
        }
        onUndo={hasSession && !extracting && !creatingZip && !computingHash && !zipResult ? () => archiveHistory.undo() : undefined}
        onRedo={hasSession && !extracting && !creatingZip && !computingHash && !zipResult ? () => archiveHistory.redo() : undefined}
        canUndo={Boolean(hasSession && !extracting && !creatingZip && !computingHash && !zipResult && archiveHistory.canUndo)}
        canRedo={Boolean(hasSession && !extracting && !creatingZip && !computingHash && !zipResult && archiveHistory.canRedo)}
        actions={
          <ToolModeSwitcher
            label="File utilities"
            activeId="archive-hash-tool"
            options={[
              { id: 'universal-converter', label: 'Convert' },
              { id: 'metadata-editor', label: 'Details' },
              { id: 'archive-hash-tool', label: 'Archive & Hash' },
            ]}
            onSelect={onSelectTool}
          />
        }
        onGoHome={() => {
          resetAllSessions();
          onGoHome();
        }}
      />

      {/* Empty Upload Zone */}
      {!hasSession && (
        <div className="tool-upload-frame mx-auto w-full max-w-5xl">
          <div className="space-y-6">
            {errorMessage && <ErrorBanner message={errorMessage} onDismiss={() => setErrorMessage(null)} />}

            {activeTab === 'extract' && (
              <FileUploader
                onFilesSelected={handleExtractSelect}
                accept=".zip,application/zip,application/x-zip-compressed"
                watermarkLabel="ARCHIVE"
                modeSwitcher={utilityModeSwitcher}
                toolTitle="Extract ZIP Archive"
                toolDescription="Inspect folder hierarchies, filter entries, and extract files from ZIP archives safely in memory."
                toolEngine="JSZip Memory Reader"
                label="Drop a ZIP archive to inspect and extract"
                subLabel="Files are unpacked directly in memory with zero uploads"
              />
            )}

            {activeTab === 'create' && (
              <FileUploader
                onFilesSelected={handleAddCreateFiles}
                accept="*/*"
                multiple
                watermarkLabel="ARCHIVE"
                modeSwitcher={utilityModeSwitcher}
                toolTitle="Create ZIP Archive"
                toolDescription="Bundle multiple local files with custom archive filenames and balanced to maximum compression."
                toolEngine="JSZip Deflate Archiver"
                label="Drop files to bundle into a ZIP archive"
                subLabel="Select multiple files of any type — compressed locally"
              />
            )}

            {activeTab === 'hash' && (
              <FileUploader
                onFilesSelected={handleHashFileSelect}
                accept="*/*"
                watermarkLabel="ARCHIVE"
                modeSwitcher={utilityModeSwitcher}
                toolTitle="Verify File Checksum"
                toolDescription="Compute SHA-256, SHA-1, and SHA-512 cryptographic digests locally and verify installer hashes."
                toolEngine="Web Crypto SHA Engine"
                label="Drop any file to compute SHA-256, SHA-1 & SHA-512"
                subLabel="Verify downloads and installers locally using Web Crypto"
              />
            )}
          </div>
        </div>
      )}

      {/* Active Unified Hardware Workbench (Ribbon Tabs + Ribbon Shelf + Main Grid Stage + Right Inspector Rail + Bottom Strip) */}
      {hasSession && (
        <div className="flex flex-col flex-1 min-h-0 h-full overflow-hidden">
          {/* Level 2: Ribbon Operation Tabs */}
          <div className="workspace-shell__ribbon-tabs-bar" role="tablist" aria-label="Archive and hash workflow tabs">
            {ARCHIVE_TABS.map((tab) => {
              const Icon = tab.icon;
              const isSelected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => {
                    setActiveTab(tab.id);
                    setErrorMessage(null);
                  }}
                  className={`workspace-shell__ribbon-tab inline-flex items-center gap-1.5 ${isSelected ? 'is-active' : ''}`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Level 3: Ribbon Controls Shelf */}
          <div className="workspace-shell__ribbon-shelf" role="toolbar" aria-label="Archive and hash ribbon controls">
            <WarmTooltipGroup delay={200} warmWindow={400}>
              <div className="ribbon-toolbar-strip">
                <div className="ribbon-toolbar-row">
                  {activeTab === 'extract' && (
                    <>
                      <div className="ribbon-group">
                        <span className="ribbon-group__label">Status</span>
                        <span className="h-7 px-2.5 inline-flex items-center gap-1.5 border border-[var(--hw-border)] bg-[#151615] font-mono text-[11px] text-zinc-200 tabular-nums">
                          <i
                            className={`w-1.5 h-1.5 inline-block ${
                              extracting ? 'bg-[#2ce583] animate-pulse' : zipFile ? 'bg-[#2ce583]' : 'bg-zinc-500'
                            }`}
                            aria-hidden="true"
                          />
                          {extracting
                            ? `Unpacking ZIP (${Math.round(extractProgress)}%)`
                            : zipFile
                            ? `${zipEntries.length} ${zipEntries.length === 1 ? 'entry' : 'entries'}`
                            : 'Ready for ZIP archive'}
                        </span>
                      </div>
                      {zipFile && (
                        <>
                          <span className="ribbon-divider" aria-hidden="true" />
                          <div className="ribbon-group">
                            <span className="ribbon-group__label">Filter</span>
                            <div className="relative w-56">
                              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                              <Input
                                value={zipFilter}
                                onChange={(e) => setZipFilter(e.target.value)}
                                placeholder="Filter files inside ZIP..."
                                className="h-7 w-full pl-8 bg-[#151615] border-[var(--hw-border)] text-xs font-mono rounded-none text-white placeholder:text-zinc-500"
                              />
                            </div>
                          </div>
                          <div className="ribbon-group ml-auto">
                            <WarmTooltip content="Close current archive and pick another" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                              <button type="button" onClick={resetActiveTabSession} className="ribbon-action-btn">
                                <span>Open Another ZIP</span>
                              </button>
                            </WarmTooltip>
                          </div>
                        </>
                      )}
                    </>
                  )}

                  {activeTab === 'create' && (
                    <>
                      <div className="ribbon-group">
                        <span className="ribbon-group__label">Archive</span>
                        <WarmTooltip content="Output .zip file name" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                          <Input
                            aria-label="Archive file name"
                            value={archiveName}
                            onChange={(e) => setArchiveName(e.target.value)}
                            placeholder="archive.zip"
                            className="h-7 w-44 px-2.5 bg-[#151615] border-[var(--hw-border)] text-xs font-mono rounded-none text-white placeholder:text-zinc-500"
                          />
                        </WarmTooltip>
                      </div>
                      <span className="ribbon-divider" aria-hidden="true" />
                      <div className="ribbon-group">
                        <span className="ribbon-group__label">Deflate</span>
                        <WarmTooltip content="ZIP compression ratio vs speed" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                          <div>
                            <GlideSelect
                              value={String(compressionLevel)}
                              ariaLabel="Compression level"
                              onChange={(val) =>
                                setCompressionLevel(Number(val || 6) as ZipCompressionLevel)
                              }
                              options={[
                                { value: '0', label: 'Store (0 - Fastest)' },
                                { value: '1', label: 'Fast (1)' },
                                { value: '6', label: 'Balanced (6 - Recommended)' },
                                { value: '9', label: 'Maximum (9 - Smallest)' },
                              ]}
                              surfaceColor="#151615"
                              highlightColor="#242624"
                              accentColor="#ececed"
                              textColor="#ececed"
                              size="sm"
                              radius={0}
                              className="font-mono text-xs min-w-[13rem]"
                            />
                          </div>
                        </WarmTooltip>
                      </div>
                      <div className="ribbon-group ml-auto">
                        {createFiles.length > 0 && (
                          <HoldButton
                            size="sm"
                            radius={0}
                            holdTime={450}
                            resetAfter={250}
                            backgroundColor="#151615"
                            fillColor="#ff4d4d"
                            textColor="#a1a1aa"
                            fillTextColor="#ffffff"
                            icon={<Trash2 className="w-3 h-3" />}
                            doneIcon={<Trash2 className="w-3 h-3" />}
                            doneLabel="Cleared"
                            onHold={resetActiveTabSession}
                            className="!h-7 !px-2.5 text-[11px] font-mono font-semibold border border-[var(--hw-border)]"
                          >
                            Hold to Clear
                          </HoldButton>
                        )}
                      </div>
                    </>
                  )}

                  {activeTab === 'hash' && (
                    <>
                      <div className="ribbon-group">
                        <span className="ribbon-group__label">Engine</span>
                        <span className="h-7 px-2.5 inline-flex items-center gap-1.5 border border-[var(--hw-border)] bg-[#151615] font-mono text-[11px] text-zinc-200 tabular-nums">
                          <i
                            className={`w-1.5 h-1.5 inline-block ${
                              computingHash
                                ? 'bg-[#2ce583] animate-pulse'
                                : hashVerification?.status === 'match'
                                ? 'bg-[#2ce583]'
                                : hashVerification?.status === 'mismatch'
                                ? 'bg-[#ff4d2e]'
                                : digests
                                ? 'bg-[#2ce583]'
                                : 'bg-zinc-500'
                            }`}
                            aria-hidden="true"
                          />
                          {computingHash
                            ? `Hashing (${Math.round(hashProgress)}%)`
                            : hashVerification?.status === 'match'
                            ? `Verified (${hashVerification.algorithm})`
                            : hashVerification?.status === 'mismatch'
                            ? 'Checksum Mismatch'
                            : digests
                            ? 'SHA-256 · SHA-1 · SHA-512 Ready'
                            : 'SHA-256 · SHA-1 · SHA-512'}
                        </span>
                      </div>
                      {(hashFile || expectedHash) && (
                        <div className="ribbon-group ml-auto">
                          {expectedHash && (
                            <button
                              type="button"
                              onClick={() => setExpectedHash('')}
                              className="ribbon-reset-btn"
                            >
                              Clear Expected Hash
                            </button>
                          )}
                          {digests && hashFile && (
                            <WarmTooltip content="Export GNU standard .sha256 verification file" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                              <button type="button" onClick={handleDownloadSha256File} className="ribbon-action-btn inline-flex items-center gap-1.5">
                                <Download className="h-3 w-3" aria-hidden="true" />
                                <span>Save .sha256</span>
                              </button>
                            </WarmTooltip>
                          )}
                          {hashFile && (
                            <WarmTooltip content="Load another file to hash and verify" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                              <button type="button" onClick={resetActiveTabSession} className="ribbon-action-btn">
                                <span>Check Another File</span>
                              </button>
                            </WarmTooltip>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            </WarmTooltipGroup>
          </div>

          {/* Single-Stage Centered Hardware Canvas (matching Audio Joiner layout) */}
          <main className="flex-1 min-w-0 min-h-0 overflow-y-auto p-5 sm:p-6 bg-[#151615] hw-preview-grid-stage">
            <div className="max-w-4xl mx-auto space-y-4">
              {errorMessage && (
                <ErrorBanner message={errorMessage} onDismiss={() => setErrorMessage(null)} />
              )}

              {/* EXTRACT ZIP MAIN STAGE */}
              {activeTab === 'extract' && (
                !zipFile ? (
                  <>
                    <div className="audio-ledger-grid grid grid-cols-1 sm:grid-cols-3 gap-px bg-[var(--hw-border)] border border-[var(--hw-border)]">
                      <div className="bg-[#181918] px-3.5 py-2.5">
                        <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">Reader Engine</span>
                        <strong className="font-mono text-sm text-zinc-100">JSZip / Rust WASM</strong>
                      </div>
                      <div className="bg-[#181918] px-3.5 py-2.5">
                        <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">Path Protection</span>
                        <strong className="font-mono text-sm text-[#2ce583]">Sanitized Entries</strong>
                      </div>
                      <div className="bg-[#181918] px-3.5 py-2.5">
                        <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">Privacy</span>
                        <strong className="font-mono text-sm text-zinc-100">100% In-Device</strong>
                      </div>
                    </div>
                    <FileUploader
                      onFilesSelected={handleExtractSelect}
                      accept=".zip,application/zip,application/x-zip-compressed"
                      compact
                      label="Select a ZIP archive to inspect"
                      subLabel="Unpack entries locally in memory with zero uploads"
                    />
                  </>
                ) : extracting ? (
                  <div className="bg-[#181918] border border-[var(--hw-border)] p-5 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="min-w-0">
                        <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-zinc-500 block">
                          00 // ARCHIVE INSPECTION · {Math.round(extractProgress)}%
                        </span>
                        <h3 className="text-sm font-bold text-white mt-0.5">
                          {extractDetail}
                        </h3>
                      </div>
                      <CallChip
                        icon="terminal"
                        name="unzip"
                        argument={zipFile.name}
                        status="running"
                        progress={extractProgress}
                        size={28}
                        radius={0}
                        surfaceColor="#151615"
                        color="#ececed"
                        progressColor="#2ce583"
                        className="font-mono text-xs border border-[#2ce583]/35 max-w-full sm:w-[320px]"
                      />
                    </div>
                    <div className="h-1.5 w-full bg-[#141514] border border-[var(--hw-border)] overflow-hidden" aria-hidden="true">
                      <div
                        className="h-full bg-[#2ce583] transition-[width] duration-150 ease-out"
                        style={{ width: `${Math.max(4, Math.round(extractProgress))}%` }}
                      />
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="audio-ledger-grid grid grid-cols-2 sm:grid-cols-4 gap-px bg-[var(--hw-border)] border border-[var(--hw-border)]">
                      <div className="bg-[#181918] px-3.5 py-2.5">
                        <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">Compressed</span>
                        <strong className="font-mono text-sm text-zinc-100 tabular-nums">{formatBytes(zipFile.size)}</strong>
                      </div>
                      <div className="bg-[#181918] px-3.5 py-2.5">
                        <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">Unpacked</span>
                        <strong className="font-mono text-sm text-zinc-100 tabular-nums">{formatBytes(totalExtractedBytes)}</strong>
                      </div>
                      <div className="bg-[#181918] px-3.5 py-2.5">
                        <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">Entries</span>
                        <strong className="font-mono text-sm text-zinc-100 tabular-nums">{zipEntries.length}</strong>
                      </div>
                      <div className="bg-[#181918] px-3.5 py-2.5">
                        <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">Safety</span>
                        <strong className="font-mono text-xs text-[#2ce583] inline-flex items-center gap-1.5 mt-0.5">
                          <Lock className="w-3 h-3 shrink-0" aria-hidden="true" /> Path Sanitized
                        </strong>
                      </div>
                    </div>

                    <section className="border border-[var(--hw-border)] bg-[#181918]">
                      <header className="h-9 px-4 bg-[#141514] border-b border-[var(--hw-border)] flex items-center justify-between gap-3">
                        <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-zinc-400">
                          01 // ARCHIVE ENTRIES
                        </span>
                        <span className="font-mono text-[10px] text-zinc-500">
                          {filteredEntries.length} of {zipEntries.length} files shown
                        </span>
                      </header>
                      {filteredEntries.length === 0 ? (
                        <div className="py-12 text-center font-mono text-xs text-zinc-500">
                          No matching files found in this archive.
                        </div>
                      ) : (
                        <div className="divide-y divide-[var(--hw-border)] max-h-[calc(100vh-22rem)] overflow-y-auto">
                          {filteredEntries.map((entry) => {
                            const entryExt = (entry.name.split('.').pop() || 'FILE').slice(0, 5).toUpperCase();
                            return (
                              <div
                                key={entry.name}
                                className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-[#1e201e] transition-colors"
                              >
                                <div className="flex items-center gap-3 min-w-0">
                                  <span className="px-1.5 py-0.5 bg-[#141514] border border-[var(--hw-border)] font-mono text-[10px] font-bold text-zinc-300 shrink-0">
                                    {entryExt}
                                  </span>
                                  <div className="min-w-0">
                                    <p className="truncate font-mono text-xs text-white" title={entry.name}>{entry.name}</p>
                                    <p className="font-mono text-[10px] text-zinc-500 mt-0.5">
                                      {formatBytes(entry.size)}
                                    </p>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleDownloadEntry(entry)}
                                  className="h-7 px-2.5 border border-[var(--hw-border)] bg-[#151615] hover:border-[var(--hw-border-strong)] hover:text-white text-zinc-300 font-mono text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
                                >
                                  <Download className="h-3 w-3" aria-hidden="true" />
                                  <span>Save</span>
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  </>
                )
              )}

              {/* CREATE ZIP MAIN STAGE (Audio Joiner Single-Stage Sequence Layout) */}
              {activeTab === 'create' && (
                createFiles.length === 0 ? (
                  <>
                    <div className="audio-ledger-grid grid grid-cols-1 sm:grid-cols-3 gap-px bg-[var(--hw-border)] border border-[var(--hw-border)]">
                      <div className="bg-[#181918] px-3.5 py-2.5">
                        <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">Target Archive</span>
                        <strong className="font-mono text-sm text-zinc-100 truncate block">
                          {(archiveName.trim() || 'archive').replace(/\.zip$/i, '') + '.zip'}
                        </strong>
                      </div>
                      <div className="bg-[#181918] px-3.5 py-2.5">
                        <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">Compression</span>
                        <strong className="font-mono text-sm text-[#2ce583]">Deflate L{compressionLevel}</strong>
                      </div>
                      <div className="bg-[#181918] px-3.5 py-2.5">
                        <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">Queue Ordering</span>
                        <strong className="font-mono text-sm text-zinc-100">Drag &amp; Drop</strong>
                      </div>
                    </div>
                    <FileUploader
                      onFilesSelected={handleAddCreateFiles}
                      accept="*/*"
                      multiple
                      compact
                      label="Select files to compress into a ZIP archive"
                      subLabel="Add any combination of local documents, audio, or assets"
                    />
                  </>
                ) : (
                  <>
                    {creatingZip && (
                      <div className="bg-[#181918] border border-[#2ce583]/35 p-5 space-y-4">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="min-w-0">
                            <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#2ce583] block">
                              00 // BUILDING ZIP ARCHIVE · {Math.round(createProgress)}%
                            </span>
                            <h3 className="text-sm font-bold text-white mt-0.5 truncate">
                              {createDetail || 'Compressing entries...'}
                            </h3>
                          </div>
                          <CallChip
                            icon="terminal"
                            name="zip"
                            argument={(archiveName.trim() || 'archive').replace(/\.zip$/i, '') + '.zip'}
                            status="running"
                            progress={createProgress}
                            size={28}
                            radius={0}
                            surfaceColor="#151615"
                            color="#ececed"
                            progressColor="#2ce583"
                            className="font-mono text-xs border border-[#2ce583]/35 max-w-full sm:w-[320px]"
                          />
                        </div>
                        <div className="h-1.5 w-full bg-[#141514] border border-[var(--hw-border)] overflow-hidden" aria-hidden="true">
                          <div
                            className="h-full bg-[#2ce583] transition-[width] duration-150 ease-out"
                            style={{ width: `${Math.max(4, Math.round(createProgress))}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {zipResult && !creatingZip && (
                      <Card className="border-[var(--hw-border-strong)] border-t-2 border-t-[#2ce583] bg-[#181918] p-5 rounded-none space-y-4">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="space-y-1">
                            <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#2ce583] block">
                              ARCHIVE READY
                            </span>
                            <h3 className="text-sm font-bold text-white font-mono">
                              {zipResult.name}
                            </h3>
                            <p className="font-mono text-[11px] text-zinc-400">
                              {zipResult.entryCount} {zipResult.entryCount === 1 ? 'entry' : 'entries'} · {formatBytes(zipResult.totalInputBytes)} → {formatBytes(zipResult.blob.size)}
                            </p>
                          </div>
                          <ResultDownloadButton result={zipResult} className="result-workbench-card__btn-primary shrink-0" />
                        </div>
                      </Card>
                    )}

                    {/* 01 // Bundle Overview Telemetry Ledger */}
                    <div className="audio-ledger-grid grid grid-cols-2 sm:grid-cols-4 gap-px bg-[var(--hw-border)] border border-[var(--hw-border)]">
                      <div className="bg-[#181918] px-3.5 py-2.5">
                        <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">Target archive</span>
                        <strong className="font-mono text-sm text-zinc-100 truncate block">
                          {(archiveName.trim() || 'archive').replace(/\.zip$/i, '') + '.zip'}
                        </strong>
                      </div>
                      <div className="bg-[#181918] px-3.5 py-2.5">
                        <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">Files queued</span>
                        <strong className="font-mono text-sm text-zinc-100 tabular-nums">{createFiles.length}</strong>
                      </div>
                      <div className="bg-[#181918] px-3.5 py-2.5">
                        <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">Uncompressed</span>
                        <strong className="font-mono text-sm text-zinc-100 tabular-nums">{formatBytes(totalCreateBytes)}</strong>
                      </div>
                      <div className="bg-[#181918] px-3.5 py-2.5">
                        <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">Compression</span>
                        <strong className="font-mono text-sm text-[#2ce583]">Deflate L{compressionLevel}</strong>
                      </div>
                    </div>

                    {/* 02 // Queued Files Card */}
                    <section className="audio-workbench-card border border-[var(--hw-border)] bg-[#181918]" aria-label="Queued files for ZIP archive">
                      <header className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-[var(--hw-border)] bg-[#141514]">
                        <div className="flex items-center gap-2">
                          <Layers className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
                          <span className="font-mono text-[11px] font-semibold tracking-wider text-zinc-300 uppercase">
                            Archive Bundle Queue
                          </span>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="hidden sm:inline font-mono text-[11px] text-zinc-500">
                            Drag rows to reorder archive entries
                          </span>
                          <HoldButton
                            size="sm"
                            radius={0}
                            holdTime={400}
                            resetAfter={240}
                            backgroundColor="#181918"
                            fillColor="#ff4d4d"
                            textColor="#a1a1aa"
                            fillTextColor="#ffffff"
                            icon={<Trash2 className="w-3 h-3" aria-hidden="true" />}
                            doneIcon={<Trash2 className="w-3 h-3" aria-hidden="true" />}
                            doneLabel="Cleared"
                            disabled={creatingZip}
                            onHold={resetActiveTabSession}
                            aria-label="Clear all queued files"
                            title="Hold to clear all"
                            className="!h-7 !px-2.5 text-[11px] font-mono font-semibold border border-[var(--hw-border)] shrink-0"
                          >
                            Clear all
                          </HoldButton>
                        </div>
                      </header>

                      <div className="divide-y divide-[var(--hw-border)] max-h-[300px] overflow-y-auto">
                        {createFiles.map((item, idx) => {
                          const ext = (item.name.split('.').pop() || 'FILE').slice(0, 5).toUpperCase();
                          const isDraggingThis = dragIndex === idx;
                          const isDropTarget = dropTargetIndex === idx && dragIndex !== null && dragIndex !== idx;
                          return (
                            <article
                              key={`${item.name}-${item.size}-${item.lastModified}-${idx}`}
                              draggable={!creatingZip}
                              onDragStart={(e) => {
                                setDragIndex(idx);
                                e.dataTransfer.effectAllowed = 'move';
                                e.dataTransfer.setData('text/plain', String(idx));
                              }}
                              onDragOver={(e) => {
                                if (dragIndex === null) return;
                                e.preventDefault();
                                e.dataTransfer.dropEffect = 'move';
                                if (dropTargetIndex !== idx) setDropTargetIndex(idx);
                              }}
                              onDragLeave={() => {
                                if (dropTargetIndex === idx) setDropTargetIndex(null);
                              }}
                              onDrop={(e) => {
                                e.preventDefault();
                                const raw = e.dataTransfer.getData('text/plain');
                                const sourceIdx = dragIndex ?? (raw ? Number(raw) : -1);
                                if (Number.isInteger(sourceIdx) && sourceIdx >= 0) {
                                  reorderCreateFile(sourceIdx, idx);
                                }
                                setDragIndex(null);
                                setDropTargetIndex(null);
                              }}
                              onDragEnd={() => {
                                setDragIndex(null);
                                setDropTargetIndex(null);
                              }}
                              className={`flex items-center justify-between gap-3 px-4 py-2.5 bg-[#181918] hover:bg-[#1e201e] transition-colors ${
                                isDraggingThis ? 'opacity-50' : ''
                              } ${isDropTarget ? 'outline-1 outline-dashed outline-[#ececed]' : ''}`}
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <span
                                  className="text-zinc-500 hover:text-zinc-200 cursor-grab active:cursor-grabbing shrink-0"
                                  title="Drag to reorder entry"
                                  aria-hidden="true"
                                >
                                  <GripVertical className="w-3.5 h-3.5" />
                                </span>
                                <span className="inline-flex items-center justify-center w-6 h-6 bg-[#141514] border border-[var(--hw-border)] font-mono text-[11px] text-zinc-300 tabular-nums shrink-0">
                                  {String(idx + 1).padStart(2, '0')}
                                </span>
                                <span className="px-1.5 py-0.5 bg-[#141514] border border-[var(--hw-border)] font-mono text-[10px] font-bold text-zinc-300 shrink-0">
                                  {ext}
                                </span>
                                <div className="min-w-0">
                                  <strong className="block text-xs font-mono text-zinc-100 truncate" title={item.name}>
                                    {item.name}
                                  </strong>
                                  <small className="block font-mono text-[11px] text-zinc-400">
                                    {formatBytes(item.size)}
                                  </small>
                                </div>
                              </div>

                              <HoldButton
                                size="sm"
                                radius={0}
                                holdTime={360}
                                resetAfter={240}
                                backgroundColor="#1a1416"
                                fillColor="#7f1d1d"
                                textColor="#fda4af"
                                fillTextColor="#ffffff"
                                doneLabel="Removed"
                                onHold={() => {
                                  setCreateFiles((prev) => prev.filter((_, i) => i !== idx));
                                  setZipResult(null);
                                }}
                                onTap={() => {
                                  setCreateFiles((prev) => prev.filter((_, i) => i !== idx));
                                  setZipResult(null);
                                }}
                                aria-label={`Remove ${item.name}`}
                                title="Remove file"
                                className="!h-7 !px-2 border border-rose-500/30 cursor-pointer shrink-0"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </HoldButton>
                            </article>
                          );
                        })}
                      </div>
                    </section>

                    {/* 03 // Compact Studio File Adder (matching Audio Joiner bottom adder bar) */}
                    <section
                      onDragOver={(e) => {
                        e.preventDefault();
                        setIsAppendDragOver(true);
                      }}
                      onDragLeave={() => setIsAppendDragOver(false)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setIsAppendDragOver(false);
                        const dropped = Array.from(e.dataTransfer.files || []);
                        if (dropped.length > 0) handleAddCreateFiles(dropped);
                      }}
                      className={`audio-append-box border border-dashed px-5 py-4 flex flex-col sm:flex-row items-center justify-between gap-4 transition-colors ${
                        isAppendDragOver
                          ? 'border-[#ececed] bg-[#1e201e]'
                          : 'border-[var(--hw-border-strong)] bg-[#141514] hover:border-zinc-500'
                      }`}
                    >
                      <input
                        ref={appendInputRef}
                        type="file"
                        multiple
                        className="hidden"
                        onChange={(e) => {
                          const picked = e.target.files ? Array.from(e.target.files) : [];
                          handleAddCreateFiles(picked);
                          e.target.value = '';
                        }}
                      />
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div className="w-9 h-9 border border-[var(--hw-border)] bg-[#181918] flex items-center justify-center text-zinc-300 shrink-0">
                          <Upload className="w-4 h-4" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                          <strong className="block font-mono text-xs sm:text-sm font-semibold text-white">
                            Append more files to ZIP bundle
                          </strong>
                          <span className="block font-mono text-[11px] text-zinc-400">
                            Drag &amp; drop additional files of any format into the archive queue
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => appendInputRef.current?.click()}
                        disabled={creatingZip}
                        className="h-8 px-4 bg-[#ececed] hover:bg-white text-[#151615] font-mono text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-40"
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Choose files</span>
                      </button>
                    </section>
                  </>
                )
              )}

              {/* VERIFY HASH MAIN STAGE */}
              {activeTab === 'hash' && (
                !hashFile ? (
                  <>
                    <div className="audio-ledger-grid grid grid-cols-1 sm:grid-cols-3 gap-px bg-[var(--hw-border)] border border-[var(--hw-border)]">
                      <div className="bg-[#181918] px-3.5 py-2.5">
                        <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">Algorithms</span>
                        <strong className="font-mono text-sm text-zinc-100">SHA-256 · SHA-1 · SHA-512</strong>
                      </div>
                      <div className="bg-[#181918] px-3.5 py-2.5">
                        <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">Pipeline</span>
                        <strong className="font-mono text-sm text-[#2ce583]">Streamed 4 MB Chunks</strong>
                      </div>
                      <div className="bg-[#181918] px-3.5 py-2.5">
                        <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">Execution</span>
                        <strong className="font-mono text-sm text-zinc-100">Rust WASM / Web Crypto</strong>
                      </div>
                    </div>

                    <FileUploader
                      onFilesSelected={handleHashFileSelect}
                      accept="*/*"
                      compact
                      label="Drop any file to compute SHA-256, SHA-1 & SHA-512"
                      subLabel="Digests are hashed directly inside your device memory"
                    />

                    <section className="border border-[var(--hw-border)] bg-[#181918] p-4 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label htmlFor="expected-checksum-input" className="font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-300">
                          Optional · Pre-load expected checksum
                        </label>
                        <button
                          type="button"
                          onClick={handlePasteExpectedHash}
                          className="h-6 px-2 border border-[var(--hw-border)] bg-[#151615] hover:border-[var(--hw-border-strong)] hover:text-white text-zinc-300 font-mono text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
                        >
                          <ClipboardPaste className="h-3 w-3" aria-hidden="true" />
                          <span>Paste</span>
                        </button>
                      </div>
                      <Input
                        id="expected-checksum-input"
                        value={expectedHash}
                        onChange={(e) => setExpectedHash(e.target.value)}
                        placeholder="Paste official SHA-256, SHA-1, or SHA-512 before or after dropping file..."
                        className="h-8 px-3 bg-[#151615] border-[var(--hw-border)] text-xs font-mono rounded-none text-white placeholder:text-zinc-500 focus-visible:border-white/50"
                      />
                    </section>
                  </>
                ) : computingHash ? (
                  <div className="bg-[#181918] border border-[var(--hw-border)] p-5 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="min-w-0">
                        <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#2ce583] block tabular-nums">
                          00 // CRYPTOGRAPHIC HASHING · {Math.round(hashProgress)}%
                        </span>
                        <h3 className="text-sm font-bold text-white mt-0.5">
                          Computing SHA-256, SHA-1, and SHA-512 cryptographic digests
                        </h3>
                        <p className="font-mono text-[11px] text-zinc-400 mt-1 tabular-nums">
                          {formatBytes(hashProcessedBytes)} / {formatBytes(hashFile.size)} · {hashDetail}
                        </p>
                      </div>
                      <CallChip
                        icon="terminal"
                        name="sha"
                        argument={hashFile.name}
                        status="running"
                        progress={hashProgress}
                        size={28}
                        radius={0}
                        surfaceColor="#151615"
                        color="#ececed"
                        progressColor="#2ce583"
                        className="font-mono text-xs border border-[#2ce583]/35 max-w-full sm:w-[340px]"
                      />
                    </div>
                    <div className="h-1.5 w-full bg-[#141514] border border-[var(--hw-border)] overflow-hidden" aria-hidden="true">
                      <div
                        className="h-full bg-[#2ce583] transition-[width] duration-150 ease-out"
                        style={{ width: `${Math.max(4, Math.round(hashProgress))}%` }}
                      />
                    </div>
                  </div>
                ) : digests ? (
                  <>
                    <div className="audio-ledger-grid grid grid-cols-1 sm:grid-cols-3 gap-px bg-[var(--hw-border)] border border-[var(--hw-border)]">
                      <div className="bg-[#181918] px-3.5 py-2.5">
                        <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">Target file</span>
                        <strong className="font-mono text-sm text-zinc-100 truncate block" title={hashFile.name}>
                          {hashFile.name}
                        </strong>
                      </div>
                      <div className="bg-[#181918] px-3.5 py-2.5">
                        <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">File size</span>
                        <strong className="font-mono text-sm text-zinc-100 tabular-nums">{formatBytes(hashFile.size)}</strong>
                      </div>
                      <div className="bg-[#181918] px-3.5 py-2.5">
                        <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">Verification</span>
                        <strong
                          className={`font-mono text-sm ${
                            hashVerification?.status === 'match'
                              ? 'text-[#2ce583]'
                              : hashVerification?.status === 'mismatch'
                              ? 'text-rose-400'
                              : 'text-zinc-300'
                          }`}
                        >
                          {hashVerification?.status === 'match'
                            ? `MATCH (${hashVerification.algorithm})`
                            : hashVerification?.status === 'mismatch'
                            ? 'MISMATCH'
                            : 'Awaiting checksum'}
                        </strong>
                      </div>
                    </div>

                    <section className="border border-[var(--hw-border)] bg-[#181918]">
                      <header className="h-9 px-4 bg-[#141514] border-b border-[var(--hw-border)] flex items-center justify-between gap-3">
                        <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-zinc-400">
                          01 // CRYPTOGRAPHIC DIGESTS
                        </span>
                        <span className="font-mono text-[10px] text-zinc-500">
                          Local Device Digest
                        </span>
                      </header>
                      <div className="p-4 space-y-3">
                        {(
                          [
                            ['SHA-256', digests.sha256],
                            ['SHA-1', digests.sha1],
                            ['SHA-512', digests.sha512],
                          ] as const
                        ).map(([label, hex]) => (
                          <div key={label} className="border border-[var(--hw-border)] bg-[#151615] p-3 space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-zinc-400">
                                {label}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleCopyDigest(label, hex)}
                                className="h-7 px-2.5 border border-[var(--hw-border)] bg-[#181918] hover:border-[var(--hw-border-strong)] hover:text-white text-zinc-300 font-mono text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                              >
                                {copiedAlgo === label ? (
                                  <>
                                    <Check className="h-3 w-3 text-[#2ce583]" aria-hidden="true" />
                                    <span>Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-3 w-3" aria-hidden="true" />
                                    <span>Copy</span>
                                  </>
                                )}
                              </button>
                            </div>
                            <p className="break-all font-mono text-xs text-zinc-100 select-all leading-relaxed">{hex}</p>
                          </div>
                        ))}
                      </div>
                    </section>

                    <section className="border border-[var(--hw-border)] bg-[#181918]">
                      <header className="h-9 px-4 bg-[#141514] border-b border-[var(--hw-border)] flex items-center justify-between gap-3">
                        <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-zinc-400">
                          02 // CHECKSUM VERIFICATION
                        </span>
                        <span className="font-mono text-[10px] text-zinc-500">
                          Auto-detects SHA-256 · SHA-1 · SHA-512
                        </span>
                      </header>
                      <div className="p-4 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <label htmlFor="expected-checksum-input" className="block font-mono text-[11px] font-semibold text-zinc-300">
                            Compare against expected checksum
                          </label>
                          <button
                            type="button"
                            onClick={handlePasteExpectedHash}
                            className="h-6 px-2 border border-[var(--hw-border)] bg-[#151615] hover:border-[var(--hw-border-strong)] hover:text-white text-zinc-300 font-mono text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <ClipboardPaste className="h-3 w-3" aria-hidden="true" />
                            <span>Paste</span>
                          </button>
                        </div>
                        <Input
                          id="expected-checksum-input"
                          value={expectedHash}
                          onChange={(e) => setExpectedHash(e.target.value)}
                          placeholder="Paste SHA-256, SHA-1, or SHA-512 checksum to verify..."
                          className="h-9 px-3 bg-[#151615] border-[var(--hw-border)] text-xs font-mono rounded-none text-white placeholder:text-zinc-500 focus-visible:border-white/50"
                        />
                        {hashVerification?.status === 'match' && (
                          <div className="p-2.5 bg-[#2ce583]/10 border border-[#2ce583]/35 flex items-center gap-2 font-mono text-xs font-medium text-[#2ce583]">
                            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                            <span>Verified match ({hashVerification.algorithm})</span>
                          </div>
                        )}
                        {hashVerification?.status === 'mismatch' && (
                          <div className="p-2.5 bg-rose-950/40 border border-rose-500/40 flex items-center gap-2 font-mono text-xs font-medium text-rose-300">
                            <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                            <span>Checksum mismatch — does not match SHA-256, SHA-1, or SHA-512</span>
                          </div>
                        )}
                        {hashVerification?.status === 'empty' && (
                          <div className="flex items-center gap-2 font-mono text-[11px] text-zinc-500">
                            <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>Paste an official checksum above to verify file integrity.</span>
                          </div>
                        )}
                      </div>
                    </section>
                  </>
                ) : null
              )}
            </div>
          </main>

          {/* Bottom Thin Hardware Strip */}
          <footer className="workspace-bottom-strip">
            <div className="workspace-bottom-strip__queue">
              <span className="px-2 py-0.5 bg-[#151615] border border-[var(--hw-border)] text-[10px] font-mono font-semibold text-zinc-300 uppercase shrink-0">
                {activeTab === 'extract' ? 'ZIP EXTRACT' : activeTab === 'create' ? 'ZIP CREATE' : 'SHA VERIFY'}
              </span>
              <span className="font-mono text-xs text-zinc-400 truncate">
                {activeTab === 'extract'
                  ? zipFile
                    ? `${zipFile.name} · ${zipEntries.length} ${zipEntries.length === 1 ? 'file' : 'files'} (${formatBytes(totalExtractedBytes)} unpacked)`
                    : 'No archive loaded'
                  : activeTab === 'create'
                  ? createFiles.length > 0
                    ? `${createFiles.length} ${createFiles.length === 1 ? 'file' : 'files'} queued · ${formatBytes(totalCreateBytes)}`
                    : 'No files queued'
                  : hashFile
                  ? `${hashFile.name} · ${formatBytes(hashFile.size)}`
                  : 'No file loaded'}
              </span>
            </div>

            <div className="workspace-bottom-strip__actions">
              {activeTab === 'extract' && zipFile && (
                <button
                  type="button"
                  disabled={extracting || filteredEntries.length === 0}
                  onClick={handleDownloadAllEntries}
                  className="h-9 px-4 bg-[#ececed] hover:bg-white text-[#151615] font-mono text-xs font-bold uppercase tracking-wider inline-flex items-center gap-2 cursor-pointer transition-colors disabled:opacity-40"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    Download {filteredEntries.length === zipEntries.length ? 'All' : 'Filtered'} ({filteredEntries.length})
                  </span>
                </button>
              )}

              {activeTab === 'create' && createFiles.length > 0 && (
                <SlideCommit
                  label={creatingZip ? 'Building ZIP...' : zipResult ? 'Rebuild ZIP Archive' : 'Create ZIP Archive'}
                  doneLabel="Archive Built"
                  processing={creatingZip}
                  processingProgress={createProgress}
                  processingLabel="zip"
                  processingDetail={createDetail || 'Deflating entries...'}
                  onConfirm={handleCreateZip}
                  disabled={creatingZip || createFiles.length === 0}
                  trackColor="#141514"
                  handleColor="#ececed"
                  successColor="#2ce583"
                  width={220}
                  height={36}
                  radius={0}
                  className="font-mono text-xs shrink-0"
                />
              )}

              {activeTab === 'hash' && digests && (
                <button
                  type="button"
                  onClick={() => handleCopyDigest('SHA-256', digests.sha256)}
                  className="h-9 px-4 bg-[#ececed] hover:bg-white text-[#151615] font-mono text-xs font-bold uppercase tracking-wider inline-flex items-center gap-2 cursor-pointer transition-colors"
                >
                  {copiedAlgo === 'SHA-256' ? (
                    <>
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Copied SHA-256</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Copy SHA-256</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </footer>
        </div>
      )}
    </div>
  );
}
