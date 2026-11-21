import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  FileText,
  Layers,
  PanelLeft,
  PanelLeftClose,
  Plus,
  Trash2,
} from 'lucide-react';
import { EditorCommandBar, EditorSidebar, EditorSidebarHeader } from '../../../components/Workspace/EditorChrome';
import { FileUploader } from '../../../components/Common/FileUploader';
import { formatBytes } from '../../../utils/image';
import type { PdfFileInfo } from './LivePdfPreview';
import SlideCommit from '../../../components/SlideCommit';

export interface MergePanelProps {
  multipleFiles: PdfFileInfo[];
  draggedQueueIndex?: number | null;
  onMoveQueueItem: (from: number, to: number) => void;
  onRemoveQueueItem: (index: number) => void;
  onSetDraggedQueueIndex?: (index: number | null) => void;
  onAddFiles: (files: File[]) => void;
  onClearQueue: () => void;
  onRunMerge: () => void;
  toolSelector?: React.ReactNode;
}

export const MergePanel: React.FC<MergePanelProps> = ({
  multipleFiles,
  draggedQueueIndex,
  onMoveQueueItem,
  onRemoveQueueItem,
  onSetDraggedQueueIndex,
  onAddFiles,
  onClearQueue,
  onRunMerge,
  toolSelector,
}) => {
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [localDraggedIndex, setLocalDraggedIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const draggedIndexRef = useRef<number | null>(null);

  const activeDraggedIndex = draggedQueueIndex !== undefined && draggedQueueIndex !== null
    ? draggedQueueIndex
    : localDraggedIndex;

  const updateDraggedIndex = (idx: number | null) => {
    draggedIndexRef.current = idx;
    setLocalDraggedIndex(idx);
    onSetDraggedQueueIndex?.(idx);
  };

  const totalBytes = multipleFiles.reduce((sum, item) => sum + item.file.size, 0);
  const totalPages = multipleFiles.reduce((sum, item) => sum + (item.pageCount || 1), 0);
  const firstFile = multipleFiles[0]?.file;

  const sequenceTitle = multipleFiles.length === 0
    ? 'Select documents to start a sequence'
    : multipleFiles.length === 1
      ? 'Add one more document'
      : `${multipleFiles.length} documents ready to merge`;

  return (
    <section
      className={`pdf-organizer ${isSidebarCollapsed ? 'is-page-panel-collapsed' : ''}`}
      aria-label="Merge PDF documents"
    >
      {/* ── TOP COMMAND BAR (HEADER STRIP) ── */}
      <EditorCommandBar className="pdf-organizer__commandbar">
        <div className="pdf-organizer__file">
          <FileText aria-hidden="true" />
          <div>
            <strong title={firstFile ? firstFile.name : 'Merge PDF'}>
              {firstFile ? firstFile.name : 'Merge PDF'}
            </strong>
            <span>
              {multipleFiles.length} {multipleFiles.length === 1 ? 'file' : 'files'} · {totalPages} {totalPages === 1 ? 'page' : 'pages'} · {formatBytes(totalBytes)}
            </span>
          </div>
        </div>

        <div className="pdf-organizer__header-actions">
          {toolSelector}
          <div className="pdf-organizer__commands" aria-label="Merge commands">
            <span className="pdf-organizer__separator" />
            <button
              type="button"
              className="pdf-organizer__change"
              onClick={onClearQueue}
            >
              Change file
            </button>
          </div>
        </div>
      </EditorCommandBar>

      {/* ── WORKSPACE (SIDEBAR + MAIN STAGE) ── */}
      <div className="pdf-organizer__workspace">
        {/* ── LEFT SIDEBAR (DOCUMENTS) ── */}
        <EditorSidebar className="pdf-organizer__pages" aria-label="Document queue">
          <EditorSidebarHeader className="pdf-organizer__pages-heading">
            <div>
              <strong>Merge order</strong>
              <small>{multipleFiles.length} ready</small>
            </div>
            <button
              type="button"
              onClick={() => setIsSidebarCollapsed(prev => !prev)}
              title={isSidebarCollapsed ? 'Expand document panel' : 'Collapse document panel'}
            >
              {isSidebarCollapsed ? <PanelLeft aria-hidden="true" /> : <PanelLeftClose aria-hidden="true" />}
            </button>
          </EditorSidebarHeader>

          {!isSidebarCollapsed ? (
            <div className="pdf-join-controls flex-1 overflow-y-auto min-h-0">
              <div className="pdf-join-controls__list" role="list">
                {multipleFiles.map((item, index) => {
                  const isDragging = activeDraggedIndex === index;
                  const isDragOver = dragOverIndex === index && activeDraggedIndex !== index;

                  return (
                    <article
                      key={`${item.file.name}:${item.file.size}:${index}`}
                      role="listitem"
                      draggable
                      className={`pdf-queue-item ${isDragging ? 'is-dragging' : ''} ${isDragOver ? 'is-drag-over' : ''}`}
                      title="Drag to reorder document"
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
                      <span className="pdf-queue-index" title="Drag to reorder">
                        {index + 1}
                      </span>
                      <div className="select-none pointer-events-none">
                        <strong title={item.file.name}>
                          {item.file.name}
                        </strong>
                        <small className="truncate whitespace-nowrap">
                          {item.pageCount ? `${item.pageCount} ${item.pageCount === 1 ? 'page' : 'pages'} · ` : ''}
                          {formatBytes(item.file.size)}
                        </small>
                      </div>
                      <nav aria-label={`Reorder ${item.file.name}`} onMouseDown={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          disabled={index === 0}
                          onClick={() => onMoveQueueItem(index, index - 1)}
                          title="Move up"
                          draggable={false}
                        >
                          <ArrowUp aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={index === multipleFiles.length - 1}
                          onClick={() => onMoveQueueItem(index, index + 1)}
                          title="Move down"
                          draggable={false}
                        >
                          <ArrowDown aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveQueueItem(index)}
                          title="Remove document"
                          draggable={false}
                        >
                          <Trash2 aria-hidden="true" />
                        </button>
                      </nav>
                    </article>
                  );
                })}
              </div>

              <div>
                <label className="flex items-center justify-center gap-2 p-2.5 rounded-xl border border-dashed border-zinc-800 hover:border-zinc-700 bg-zinc-950/40 hover:bg-zinc-900/40 text-xs font-semibold text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer select-none">
                  <input
                    type="file"
                    accept=".pdf"
                    multiple
                    className="sr-only"
                    onChange={(e) => {
                      if (e.target.files?.length) {
                        onAddFiles(Array.from(e.target.files));
                        e.target.value = '';
                      }
                    }}
                  />
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add more PDFs</span>
                </label>
              </div>
              <div className="pt-2 border-t border-[var(--hw-border)] mt-auto">
                <SlideCommit
                  label="Merge PDF"
                  doneLabel="Merging..."
                  disabled={multipleFiles.length < 2}
                  onConfirm={onRunMerge}
                  trackColor="#151615"
                  handleColor="#ececed"
                  successColor="#2ce583"
                  radius={0}
                  className="w-full font-mono text-xs"
                />
              </div>
            </div>
          ) : (
            <div className="pdf-sidebar-rail">
              <div className="flex flex-col items-center gap-1.5 w-full">
                {multipleFiles.map((item, index) => (
                  <button
                    key={`${item.file.name}:${item.file.size}:${index}`}
                    type="button"
                    onClick={() => setIsSidebarCollapsed(false)}
                    title={`${index + 1}. ${item.file.name} (${item.pageCount ? `${item.pageCount} ${item.pageCount === 1 ? 'page' : 'pages'} · ` : ''}${formatBytes(item.file.size)})`}
                    className="w-8 h-8 rounded-full bg-zinc-900 border border-zinc-800 flex items-center justify-center text-[11px] font-bold text-zinc-300 hover:text-white hover:border-zinc-600 hover:bg-zinc-800 transition-all cursor-pointer"
                  >
                    {index + 1}
                  </button>
                ))}
                <div className="w-6 h-px bg-white/10 my-1" />
                <label
                  className="w-8 h-8 rounded-lg border border-dashed border-zinc-800 hover:border-zinc-600 hover:bg-white/10 flex items-center justify-center text-zinc-400 hover:text-white transition-all cursor-pointer"
                  title="Add more PDFs"
                >
                  <input
                    type="file"
                    accept=".pdf"
                    multiple
                    className="sr-only"
                    onChange={(e) => {
                      if (e.target.files?.length) {
                        onAddFiles(Array.from(e.target.files));
                        e.target.value = '';
                      }
                    }}
                  />
                  <Plus className="w-4 h-4" />
                </label>
              </div>
            </div>
          )}
        </EditorSidebar>

        {/* ── MAIN STAGE ── */}
        <main className="pdf-organizer__stage pdf-organizer__stage--clean">
          <section className="pdf-join-preview">
            {/* Header */}
            <div className="audio-preview-heading pdf-preview-heading">
              <div>
                <span>Merge sequence</span>
                <h2>{sequenceTitle}</h2>
              </div>
              <Layers aria-hidden="true" />
            </div>

            {/* Stats cards */}
            <div className="audio-join-summary pdf-join-summary">
              <article>
                <span>Documents</span>
                <strong>{multipleFiles.length}</strong>
                <small>In compile order</small>
              </article>
              <article>
                <span>Source size</span>
                <strong>{formatBytes(totalBytes)}</strong>
                <small>Before merging</small>
              </article>
            </div>

            {/* Compact Dropzone */}
            <FileUploader
              accept=".pdf"
              multiple
              compact
              label={multipleFiles.length ? 'Add another document' : 'Select PDF documents'}
              subLabel="Choose files or drop them here"
              onFilesSelected={onAddFiles}
              maxSizeMB={150}
            />
          </section>
        </main>
      </div>
    </section>
  );
};
