import React, { useRef, useState } from 'react';
import {
  FileText,
  Layers,
  PanelRight,
  PanelRightClose,
  Plus,
  Trash2,
} from 'lucide-react';
import HoldButton from '../../../components/HoldButton';
import { FileUploader } from '../../../components/Common/FileUploader';
import { EditorSidebar, EditorSidebarHeader } from '../../../components/Workspace/EditorChrome';
import { formatBytes } from '../../../utils/image';
import type { CompressionPreset } from '../../../utils/batch';
import type { PdfFileInfo } from './LivePdfPreview';
import SlideCommit from '../../../components/SlideCommit';
import GlideSelect from '../../../components/GlideSelect';
import {
  AdaptiveToolbarRow,
  ToolbarButton,
  ToolbarSegmented,
  ToolbarToggle,
  type AdaptiveToolbarSection,
} from '../../../components/toolbar';

export interface PdfCompressPanelProps {
  multipleFiles: PdfFileInfo[];
  compressionPreset: CompressionPreset;
  setCompressionPreset: (preset: CompressionPreset) => void;
  compressionMode?: 'lossless' | 'dpi' | 'target';
  setCompressionMode?: (mode: 'lossless' | 'dpi' | 'target') => void;
  compressionDpi?: number;
  setCompressionDpi?: (dpi: number) => void;
  compressionTargetKB?: number;
  setCompressionTargetKB?: (kb: number) => void;
  removeCompressionMetadata: boolean;
  setRemoveCompressionMetadata: (remove: boolean) => void;
  draggedQueueIndex: number | null;
  setDraggedQueueIndex: (index: number | null) => void;
  onMoveQueueItem: (from: number, to: number) => void;
  onRemoveQueueItem: (index: number) => void;
  onFilesSelected: (files: File[]) => void;
  onClearAll: () => void;
  onRunCompress: () => void;
  toolSelector?: React.ReactNode;
}

export const PdfCompressPanel: React.FC<PdfCompressPanelProps> = ({
  multipleFiles,
  compressionPreset,
  setCompressionPreset,
  compressionMode = 'lossless',
  setCompressionMode,
  compressionDpi = 150,
  setCompressionDpi,
  compressionTargetKB = 200,
  setCompressionTargetKB,
  removeCompressionMetadata,
  setRemoveCompressionMetadata,
  draggedQueueIndex,
  setDraggedQueueIndex,
  onMoveQueueItem,
  onRemoveQueueItem,
  onFilesSelected,
  onClearAll,
  onRunCompress,
}) => {
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [localDraggedIndex, setLocalDraggedIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const draggedIndexRef = useRef<number | null>(null);

  const activeDraggedIndex =
    draggedQueueIndex !== undefined && draggedQueueIndex !== null ? draggedQueueIndex : localDraggedIndex;

  const updateDraggedIndex = (idx: number | null) => {
    draggedIndexRef.current = idx;
    setLocalDraggedIndex(idx);
    setDraggedQueueIndex(idx);
  };

  const totalBytes = multipleFiles.reduce((acc, f) => acc + f.file.size, 0);
  const totalPages = multipleFiles.reduce((acc, f) => acc + (f.pageCount || 1), 0);

  const sequenceTitle =
    multipleFiles.length === 0
      ? 'Select documents to compress'
      : multipleFiles.length === 1
        ? '1 document ready to compress'
        : `${multipleFiles.length} documents ready to compress`;

  return (
    <section
      className={`pdf-organizer ${isSidebarCollapsed ? 'is-page-panel-collapsed' : ''}`}
      aria-label="Compress PDF documents"
    >
      {/* Compression Settings Moved Cleanly to Unified Top Ribbon */}
      <div className="workspace-shell__ribbon-shelf pdf-organizer__ribbon-shelf" role="toolbar" aria-label="PDF compression ribbon">
        <AdaptiveToolbarRow
          overflowTitle="More compression options"
          sections={[
            ...(setCompressionMode
              ? [
                  {
                    id: 'mode',
                    label: 'Mode',
                    priority: 100,
                    overflowEligible: false,
                    minWidth: 255,
                    content: (
                      <ToolbarSegmented
                        ariaLabel="PDF compression mode"
                        value={compressionMode}
                        onChange={setCompressionMode}
                        options={[
                          { value: 'lossless', label: 'Vector' },
                          { value: 'dpi', label: 'DPI' },
                          { value: 'target', label: 'Target KB' },
                        ]}
                      />
                    ),
                  } satisfies AdaptiveToolbarSection,
                ]
              : []),
            ...(compressionMode === 'dpi' && setCompressionDpi
              ? [
                  {
                    id: 'dpi',
                    label: 'DPI',
                    priority: 85,
                    minWidth: 265,
                    content: (
                      <ToolbarSegmented
                        ariaLabel="PDF compression DPI"
                        value={String(compressionDpi)}
                        onChange={val => setCompressionDpi(Number(val))}
                        options={[72, 96, 150, 200, 300].map(dpiVal => ({
                          value: String(dpiVal),
                          label: String(dpiVal),
                        }))}
                      />
                    ),
                  } satisfies AdaptiveToolbarSection,
                ]
              : []),
            ...(compressionMode === 'target' && setCompressionTargetKB
              ? [
                  {
                    id: 'target',
                    label: 'Max Size',
                    priority: 85,
                    minWidth: 365,
                    content: (
                      <>
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            min={10}
                            max={50000}
                            value={compressionTargetKB}
                            onChange={e => {
                              const val = parseInt(e.target.value, 10);
                              if (!Number.isNaN(val) && val > 0) setCompressionTargetKB(val);
                            }}
                            aria-label="Target KB limit"
                            className="w-20 h-8 px-2 bg-[#151615] border border-[var(--hw-border)] text-xs font-mono text-white rounded-[2px]"
                          />
                          <span className="text-[10px] font-mono text-zinc-400">KB</span>
                        </div>
                        {[
                          { label: '100K', kb: 100 },
                          { label: '200K', kb: 200 },
                          { label: '500K', kb: 500 },
                          { label: '1M', kb: 1024 },
                        ].map(preset => (
                          <ToolbarButton
                            key={preset.kb}
                            active={compressionTargetKB === preset.kb}
                            onClick={() => setCompressionTargetKB(preset.kb)}
                          >
                            <span>{preset.label}</span>
                          </ToolbarButton>
                        ))}
                      </>
                    ),
                  } satisfies AdaptiveToolbarSection,
                ]
              : []),
            ...(compressionMode !== 'target'
              ? [
                  {
                    id: 'preset',
                    label: 'Preset',
                    priority: 90,
                    minWidth: 235,
                    content: (
                      <GlideSelect
                        value={compressionPreset}
                        ariaLabel="Compression preset"
                        onChange={val => val && setCompressionPreset(val as CompressionPreset)}
                        options={[
                          { value: 'light', label: 'Light (High Quality)' },
                          { value: 'balanced', label: 'Balanced' },
                          { value: 'aggressive', label: 'Aggressive (Smallest)' },
                        ]}
                        surfaceColor="#151615"
                        highlightColor="#242624"
                        accentColor="#ececed"
                        textColor="#ececed"
                        size="sm"
                        radius={0}
                        menuWidth={184}
                        className="font-mono text-xs"
                      />
                    ),
                  } satisfies AdaptiveToolbarSection,
                ]
              : []),
            {
              id: 'options',
              priority: 60,
              minWidth: 280,
              content: (
                <>
                  <ToolbarToggle
                    checked={removeCompressionMetadata}
                    onChange={setRemoveCompressionMetadata}
                    label="Strip metadata"
                    ariaLabel="Strip metadata"
                  />
                  <label className="ctb-btn cursor-pointer">
                    <input
                      type="file"
                      accept=".pdf,application/pdf"
                      multiple
                      className="sr-only"
                      onChange={(e) => {
                        if (e.target.files?.length) {
                          onFilesSelected(Array.from(e.target.files));
                          e.target.value = '';
                        }
                      }}
                    />
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Add PDFs</span>
                  </label>
                </>
              ),
            },
            ...(multipleFiles.length > 0
              ? [
                  {
                    id: 'clear',
                    priority: 95,
                    overflowEligible: false,
                    alignEnd: true,
                    minWidth: 96,
                    content: (
                      <HoldButton
                        size="sm"
                        radius={0}
                        holdTime={400}
                        resetAfter={240}
                        backgroundColor="#151615"
                        fillColor="#ff4d4d"
                        textColor="#a1a1aa"
                        fillTextColor="#ffffff"
                        icon={<Trash2 className="w-3 h-3" aria-hidden="true" />}
                        doneIcon={<Trash2 className="w-3 h-3" aria-hidden="true" />}
                        doneLabel="Cleared"
                        onHold={onClearAll}
                        aria-label="Clear all queued PDFs"
                        title="Hold to clear all"
                        className="!h-8 !px-2.5 text-[11px] font-mono font-semibold border border-[var(--hw-border)] shrink-0"
                      >
                        Clear all
                      </HoldButton>
                    ),
                  } satisfies AdaptiveToolbarSection,
                ]
              : []),
          ]}
        />
      </div>

      {/* Main Stage (Left) + Right Drag-and-Drop Queue Panel (Right) */}
      <div className="pdf-organizer__workspace">
        <main className="pdf-organizer__stage pdf-organizer__stage--clean">
          <section className="pdf-join-preview">
            <div className="audio-preview-heading pdf-preview-heading">
              <div>
                <span>Optimization sequence</span>
                <h2>{sequenceTitle}</h2>
              </div>
              <Layers aria-hidden="true" />
            </div>

            <div className="audio-join-summary pdf-join-summary">
              <article>
                <span>Documents</span>
                <strong>{multipleFiles.length}</strong>
                <small>In compression queue</small>
              </article>
              <article>
                <span>Source size</span>
                <strong>{formatBytes(totalBytes)}</strong>
                <small>Before compression</small>
              </article>
            </div>

            <FileUploader
              accept=".pdf,application/pdf"
              multiple
              compact
              label={multipleFiles.length ? 'Add another document' : 'Select PDF documents'}
              subLabel="Choose files or drop them here"
              onFilesSelected={onFilesSelected}
              maxSizeMB={500}
            />
          </section>
        </main>

        <EditorSidebar className="pdf-organizer__pages" aria-label="Compression queue">
          <EditorSidebarHeader className="pdf-organizer__pages-heading">
            <div className="pdf-sidebar-heading-row">
              <strong>Queue</strong>
              <small className="pdf-sidebar-page-badge">{multipleFiles.length} ready</small>
            </div>
            <button
              type="button"
              onClick={() => setIsSidebarCollapsed(prev => !prev)}
              title={isSidebarCollapsed ? 'Expand queue panel' : 'Collapse queue panel'}
              aria-label={isSidebarCollapsed ? 'Expand queue panel' : 'Collapse queue panel'}
            >
              {isSidebarCollapsed ? <PanelRight aria-hidden="true" /> : <PanelRightClose aria-hidden="true" />}
            </button>
          </EditorSidebarHeader>

          {!isSidebarCollapsed ? (
            <div className="pdf-organizer__page-list workbench-scroll-region" role="list">
              {multipleFiles.map((item, index) => {
                const isDragging = activeDraggedIndex === index;
                const isDragOver = dragOverIndex === index && activeDraggedIndex !== index;

                return (
                  <article
                    key={`${item.file.name}:${item.file.size}:${index}`}
                    role="listitem"
                    draggable
                    className={`pdf-organizer__thumbnail ${isDragging ? 'is-dragging' : ''} ${isDragOver ? 'is-drag-over' : ''}`}
                    title={`Drag ${item.file.name} to reorder`}
                    aria-label={`Document ${index + 1}: ${item.file.name}. Drag to reorder.`}
                    onDragStart={(event) => {
                      updateDraggedIndex(index);
                      event.dataTransfer.effectAllowed = 'move';
                      event.dataTransfer.setData('text/plain', String(index));
                    }}
                    onDragOver={(event) => {
                      event.preventDefault();
                      event.dataTransfer.dropEffect = 'move';
                      if (dragOverIndex !== index) {
                        setDragOverIndex(index);
                      }
                    }}
                    onDragLeave={(event) => {
                      if (event.currentTarget.contains(event.relatedTarget as Node)) return;
                      if (dragOverIndex === index) {
                        setDragOverIndex(null);
                      }
                    }}
                    onDrop={(event) => {
                      event.preventDefault();
                      const from = draggedIndexRef.current ?? Number(event.dataTransfer.getData('text/plain'));
                      if (typeof from === 'number' && Number.isInteger(from) && from !== index) {
                        onMoveQueueItem(from, index);
                      }
                      updateDraggedIndex(null);
                      setDragOverIndex(null);
                    }}
                    onDragEnd={() => {
                      updateDraggedIndex(null);
                      setDragOverIndex(null);
                    }}
                  >
                    <div className="flex items-center justify-between w-full">
                      <span className="font-mono text-[11px] font-bold text-white">{index + 1}</span>
                      <span onMouseDown={e => e.stopPropagation()} onDragStart={e => e.preventDefault()}>
                        <HoldButton
                          size="sm"
                          radius={0}
                          holdTime={380}
                          resetAfter={250}
                          backgroundColor="#181918"
                          fillColor="#ff4d4d"
                          textColor="#a8aba8"
                          fillTextColor="#ffffff"
                          icon={<Trash2 className="w-3 h-3" aria-hidden="true" />}
                          doneIcon={<Trash2 className="w-3 h-3" aria-hidden="true" />}
                          doneLabel={null}
                          onHold={() => onRemoveQueueItem(index)}
                          title="Hold to remove document"
                          aria-label={`Remove ${item.file.name}`}
                          className="!h-5 !w-5 !px-0 border border-[var(--hw-border)]"
                        >
                          {null}
                        </HoldButton>
                      </span>
                    </div>
                    <div className="pdf-organizer__thumbnail-paper flex-col gap-1 pointer-events-none select-none">
                      <FileText className="w-5 h-5 text-zinc-400" aria-hidden="true" />
                      <span className="font-mono text-[10px] text-zinc-200 text-center truncate w-full px-1">
                        {item.file.name}
                      </span>
                      <span className="font-mono text-[9px] text-zinc-500">
                        {item.pageCount ? `${item.pageCount}p · ` : ''}{formatBytes(item.file.size)}
                      </span>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="pdf-sidebar-rail">
              <div className="flex flex-col items-center gap-1.5 w-full">
                {multipleFiles.map((item, index) => (
                  <button
                    key={`${item.file.name}:${item.file.size}:${index}`}
                    type="button"
                    onClick={() => setIsSidebarCollapsed(false)}
                    title={`${index + 1}. ${item.file.name}`}
                    className="w-8 h-8 bg-[#151615] border border-[var(--hw-border)] flex items-center justify-center font-mono text-[11px] font-bold text-zinc-300 hover:text-white cursor-pointer"
                  >
                    {index + 1}
                  </button>
                ))}
              </div>
            </div>
          )}
        </EditorSidebar>
      </div>

      <footer className="workspace-bottom-strip">
        <div className="flex items-center gap-3 font-mono text-[11px] text-zinc-400">
          <span className="inline-flex items-center gap-2 text-zinc-200">
            <i className={`w-1.5 h-1.5 ${multipleFiles.length > 0 ? 'bg-[#2ce583]' : 'bg-[#f5b82e]'} inline-block`} aria-hidden="true" />
            {multipleFiles.length} {multipleFiles.length === 1 ? 'PDF' : 'PDFs'} · {totalPages} {totalPages === 1 ? 'page' : 'pages'}
          </span>
          <span className="hidden sm:inline text-zinc-600">|</span>
          <span className="hidden sm:inline">{formatBytes(totalBytes)}</span>
          <span className="hidden md:inline text-zinc-500">
            · Mode: {compressionMode === 'target' ? `${compressionTargetKB} KB` : compressionMode === 'dpi' ? `${compressionDpi} DPI` : compressionPreset}
          </span>
        </div>
        <div className="workspace-bottom-strip__actions">
          <button
            type="button"
            className="h-8 px-3 border border-[var(--hw-border)] bg-[#151615] hover:border-[var(--hw-border-strong)] hover:text-white text-zinc-200 font-mono text-[11px] font-semibold inline-flex items-center cursor-pointer transition-colors whitespace-nowrap"
            onClick={onClearAll}
          >
            Change file
          </button>
          <SlideCommit
            label={`Compress ${multipleFiles.length > 1 ? `${multipleFiles.length} PDFs` : 'PDF'}`}
            doneLabel="Compressing..."
            disabled={multipleFiles.length === 0}
            onConfirm={onRunCompress}
            trackColor="#151615"
            handleColor="#ececed"
            successColor="#2ce583"
            radius={0}
            className="font-mono text-xs"
          />
        </div>
      </footer>
    </section>
  );
};
