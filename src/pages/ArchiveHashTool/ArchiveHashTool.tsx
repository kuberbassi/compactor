import { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileArchive,
  FolderOpen,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { ToolHeader } from '../../components/Common/ToolHeader';
import { ToolModeSwitcher } from '../../components/Common/ToolModeSwitcher';
import { FileUploader } from '../../components/Common/FileUploader';
import { ErrorBanner } from '../../components/Common/ErrorBanner';
import { ResultDownloadButton } from '../../components/Common/ResultDownloadButton';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { formatBytes } from '../../utils/image';
import HoldButton from '../../components/HoldButton';
import GlideSelect from '../../components/GlideSelect';
import AnimatedContent from '../../components/AnimatedContent';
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
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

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

  // Create ZIP state
  const [createFiles, setCreateFiles] = useState<File[]>([]);
  const [archiveName, setArchiveName] = useState('archive.zip');
  const [compressionLevel, setCompressionLevel] = useState<ZipCompressionLevel>(6);
  const [creatingZip, setCreatingZip] = useState(false);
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
  const [digests, setDigests] = useState<FileHashDigest | null>(null);
  const [expectedHash, setExpectedHash] = useState('');
  const [copiedAlgo, setCopiedAlgo] = useState<string | null>(null);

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
    setExtracting(true);
    try {
      const entries = await inspectZipArchive(selected);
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

  const handleCreateZip = async () => {
    if (createFiles.length === 0) return;
    setErrorMessage(null);
    setCreatingZip(true);
    try {
      const { blob, totalInputBytes, entryCount } = await createZipArchive(
        createFiles,
        compressionLevel,
      );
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
    setComputingHash(true);
    try {
      const computed = await computeFileHashes(selected, selected.name);
      setDigests(computed);
      onUploadSuccess();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to compute file hashes.');
    } finally {
      setComputingHash(false);
    }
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

  const hasSession =
    (activeTab === 'extract' && Boolean(zipFile)) ||
    (activeTab === 'create' && createFiles.length > 0) ||
    (activeTab === 'hash' && Boolean(hashFile));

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
            : createFiles.length > 0
            ? `${createFiles.length} file${createFiles.length === 1 ? '' : 's'} queued`
            : undefined
        }
        fileMeta={
          activeTab === 'extract' && zipFile
            ? `${formatBytes(zipFile.size)} · ${zipEntries.length} items`
            : activeTab === 'hash' && hashFile
            ? formatBytes(hashFile.size)
            : undefined
        }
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
        onGoHome={onGoHome}
      />

      {hasSession && (
        <div className="px-6 pt-5 max-w-5xl w-full mx-auto">
          <div className="mb-4 inline-flex flex-wrap gap-1 rounded-xl border border-white/10 bg-zinc-900/70 p-1">
            {(
              [
                ['extract', 'Extract ZIP', FolderOpen],
                ['create', 'Create ZIP', Archive],
                ['hash', 'Verify Hash (SHA-256)', ShieldCheck],
              ] as const
            ).map(([tabId, label, Icon]) => {
              const isActive = activeTab === tabId;
              return (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => {
                    setActiveTab(tabId);
                    setErrorMessage(null);
                  }}
                  className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-zinc-100 text-zinc-950 shadow-sm'
                      : 'text-zinc-400 hover:bg-white/5 hover:text-zinc-100'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {errorMessage && (
        <div className="mb-4 max-w-5xl w-full mx-auto px-6">
          <ErrorBanner message={errorMessage} />
        </div>
      )}

      {activeTab === 'extract' && (
        <AnimatedContent key="extract" distance={10} duration={0.22} ease="power2.out" trigger="mount" animateOpacity className="w-full">
          <div className={zipFile ? 'max-w-5xl mx-auto w-full px-6 pb-8 space-y-4' : 'tool-upload-frame'}>
          {!zipFile ? (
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
          ) : (
            <Card className="p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold">{zipFile.name}</h3>
                  <p className="text-xs text-muted-foreground">
                    Archive {formatBytes(zipFile.size)} · {zipEntries.length} file
                    {zipEntries.length === 1 ? '' : 's'} ({formatBytes(totalExtractedBytes)} unpacked)
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {filteredEntries.length > 0 && (
                    <Button type="button" size="sm" onClick={handleDownloadAllEntries}>
                      <Download className="mr-1.5 h-4 w-4" />
                      Download {filteredEntries.length === zipEntries.length ? 'All' : 'Filtered'} (
                      {filteredEntries.length})
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setZipFile(null);
                      setZipEntries([]);
                      setZipFilter('');
                    }}
                  >
                    Open Another ZIP
                  </Button>
                </div>
              </div>

              {extracting ? (
                <p className="text-sm text-muted-foreground">Unpacking archive...</p>
              ) : (
                <>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                      value={zipFilter}
                      onChange={(e) => setZipFilter(e.target.value)}
                      placeholder="Filter files inside ZIP..."
                      className="pl-9"
                    />
                  </div>

                  {filteredEntries.length === 0 ? (
                    <p className="py-6 text-center text-sm text-muted-foreground">
                      No matching files found in this archive.
                    </p>
                  ) : (
                    <div className="max-h-96 divide-y overflow-y-auto rounded-md border">
                      {filteredEntries.map((entry) => (
                        <div
                          key={entry.name}
                          className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-mono text-xs">{entry.name}</p>
                            <p className="text-xs text-muted-foreground">
                              {formatBytes(entry.size)}
                            </p>
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => handleDownloadEntry(entry)}
                          >
                            <Download className="mr-1 h-3.5 w-3.5" />
                            Save
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </Card>
          )}
          </div>
        </AnimatedContent>
      )}

      {activeTab === 'create' && (
        <AnimatedContent key="create" distance={10} duration={0.22} ease="power2.out" trigger="mount" animateOpacity className="w-full">
          <div className={createFiles.length > 0 ? 'max-w-5xl mx-auto w-full px-6 pb-8 space-y-4' : 'tool-upload-frame'}>
          {createFiles.length === 0 ? (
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
          ) : (
            <Card className="p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold">
                    {createFiles.length} file{createFiles.length === 1 ? '' : 's'} ready
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Total uncompressed size:{' '}
                    {formatBytes(createFiles.reduce((sum, f) => sum + f.size, 0))}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <label className="inline-flex cursor-pointer items-center rounded-md border px-3 py-1.5 text-xs font-medium hover:bg-muted">
                    <Plus className="mr-1.5 h-3.5 w-3.5" />
                    Add More
                    <input
                      type="file"
                      multiple
                      className="hidden"
                      onChange={(e) => {
                        const selected = e.target.files ? Array.from(e.target.files) : [];
                        handleAddCreateFiles(selected);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  <HoldButton
                    size="sm"
                    radius={0}
                    holdTime={450}
                    resetAfter={250}
                    backgroundColor="#181918"
                    fillColor="#ff4d4d"
                    textColor="#a8aba8"
                    fillTextColor="#ffffff"
                    icon={<Trash2 className="h-3.5 w-3.5" />}
                    doneIcon={<Trash2 className="h-3.5 w-3.5" />}
                    doneLabel="Cleared"
                    onHold={() => {
                      setCreateFiles([]);
                      setZipResult(null);
                    }}
                    className="font-mono text-xs h-8 px-3 border border-[var(--hw-border)]"
                  >
                    Hold to Clear
                  </HoldButton>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium">Archive file name</label>
                  <Input
                    value={archiveName}
                    onChange={(e) => setArchiveName(e.target.value)}
                    placeholder="archive.zip"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">Compression level</label>
                  <GlideSelect
                    value={String(compressionLevel)}
                    onChange={(val) =>
                      setCompressionLevel(Number(val || 6) as ZipCompressionLevel)
                    }
                    options={[
                      { value: '0', label: 'Store (0 - Fastest)' },
                      { value: '1', label: 'Fast (1)' },
                      { value: '6', label: 'Balanced (6 - Recommended)' },
                      { value: '9', label: 'Maximum (9 - Smallest)' },
                    ]}
                    surfaceColor="#181918"
                    highlightColor="#242624"
                    accentColor="#ececed"
                    textColor="#ececed"
                    size="sm"
                    radius={0}
                    className="w-full font-mono text-xs"
                  />
                </div>
              </div>

              <div className="max-h-60 divide-y overflow-y-auto rounded-md border">
                {createFiles.map((item, idx) => (
                  <div
                    key={`${item.name}-${idx}`}
                    className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
                  >
                    <span className="truncate font-mono text-xs">{item.name}</span>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground">
                        {formatBytes(item.size)}
                      </span>
                      <HoldButton
                        size="sm"
                        radius={0}
                        holdTime={400}
                        backgroundColor="#181918"
                        fillColor="#ff4d4d"
                        textColor="#8e908f"
                        fillTextColor="#ffffff"
                        onHold={() => {
                          setCreateFiles((prev) => prev.filter((_, i) => i !== idx));
                          setZipResult(null);
                        }}
                        onTap={() => {
                          setCreateFiles((prev) => prev.filter((_, i) => i !== idx));
                          setZipResult(null);
                        }}
                        className="font-mono text-[10px] h-6 px-2"
                      >
                        Hold to Remove
                      </HoldButton>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Button type="button" onClick={handleCreateZip} disabled={creatingZip}>
                  <Archive className="mr-1.5 h-4 w-4" />
                  {creatingZip ? 'Building ZIP...' : 'Create ZIP Archive'}
                </Button>
                {zipResult && (
                  <ResultDownloadButton result={zipResult}>
                    Download {zipResult.name} ({formatBytes(zipResult.blob.size)})
                  </ResultDownloadButton>
                )}
              </div>
            </Card>
          )}
          </div>
        </AnimatedContent>
      )}

      {activeTab === 'hash' && (
        <AnimatedContent key="hash" distance={10} duration={0.22} ease="power2.out" trigger="mount" animateOpacity className="w-full">
          <div className={hashFile ? 'max-w-5xl mx-auto w-full px-6 pb-8 space-y-4' : 'tool-upload-frame'}>
          {!hashFile ? (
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
          ) : (
            <Card className="p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold">{hashFile.name}</h3>
                  <p className="text-xs text-muted-foreground">{formatBytes(hashFile.size)}</p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setHashFile(null);
                    setDigests(null);
                    setExpectedHash('');
                  }}
                >
                  Check Another File
                </Button>
              </div>

              {computingHash && (
                <p className="text-sm text-muted-foreground">Computing cryptographic hashes...</p>
              )}

              {digests && (
                <div className="space-y-3">
                  {(
                    [
                      ['SHA-256', digests.sha256],
                      ['SHA-1', digests.sha1],
                      ['SHA-512', digests.sha512],
                    ] as const
                  ).map(([label, hex]) => (
                    <div key={label} className="rounded-md border p-3 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          {label}
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-xs"
                          onClick={() => handleCopyDigest(label, hex)}
                        >
                          {copiedAlgo === label ? (
                            <>
                              <Check className="mr-1 h-3.5 w-3.5 text-emerald-500" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="mr-1 h-3.5 w-3.5" />
                              Copy
                            </>
                          )}
                        </Button>
                      </div>
                      <p className="break-all font-mono text-xs select-all">{hex}</p>
                    </div>
                  ))}

                  <div className="rounded-md border p-3 space-y-2">
                    <label className="block text-xs font-semibold">
                      Compare against expected checksum
                    </label>
                    <Input
                      value={expectedHash}
                      onChange={(e) => setExpectedHash(e.target.value)}
                      placeholder="Paste SHA-256, SHA-1, or SHA-512 checksum to verify..."
                      className="font-mono text-xs"
                    />
                    {hashVerification?.status === 'match' && (
                      <div className="flex items-center gap-2 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="h-4 w-4 shrink-0" />
                        Verified match ({hashVerification.algorithm})
                      </div>
                    )}
                    {hashVerification?.status === 'mismatch' && (
                      <div className="flex items-center gap-2 text-xs font-medium text-destructive">
                        <XCircle className="h-4 w-4 shrink-0" />
                        Checksum mismatch — does not match SHA-256, SHA-1, or SHA-512
                      </div>
                    )}
                    {hashVerification?.status === 'empty' && (
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <ShieldAlert className="h-4 w-4 shrink-0" />
                        Paste an official checksum above to verify file integrity.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </Card>
          )}
          </div>
        </AnimatedContent>
      )}
    </div>
  );
}
