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
import { EditorSidebar, EditorSidebarHeader } from '../../../components/Workspace/EditorChrome';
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
    onSetDraggedQueueIndex?.(idx);
  };

  const totalBytes = multipleFiles.reduce((sum, item) => sum + item.file.size, 0);
  const totalPages = multipleFiles.reduce((sum, item) => sum + (item.pageCount || 1), 0);

  const sequenceTitle =
    multipleFiles.length === 0
      ? 'Select documents to start a sequence'
      : multipleFiles.length === 1
        ? 'Add one more document'
        : `${multipleFiles.length} documents ready to merge`;

  return (
    <section
      className={`pdf-organizer ${isSidebarCollapsed ? 'is-page-panel-collapsed' : ''}`}
      aria-label="Merge PDF documents"
    >
      {/* Unified Ribbon Shelf */}
      <div className="workspace-shell__ribbon-shelf pdf-organizer__ribbon-shelf" role="toolbar" aria-label="Merge PDF ribbon">
        <div className="ribbon-toolbar-strip">
          <div className="ribbon-toolbar-row">
            <div className="ribbon-group">
              <span className="ribbon-group__label">Documents</span>
              <label className="ribbon-action-btn cursor-pointer">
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
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Add PDFs</span>
              </label>
            </div>
            <span className="ribbon-divider" aria-hidden="true" />
            <span className="font-mono text-[11px] text-zinc-400">
              Drag square tiles in the right sequence panel to set final merge order.
            </span>
            {multipleFiles.length > 0 && (
              <div className="ribbon-group ml-auto">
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
                  onHold={onClearQueue}
                  aria-label="Clear all queued PDFs"
                  title="Hold to clear all"
                  className="!h-7 !px-2.5 text-[11px] font-mono font-semibold border border-[var(--hw-border)] shrink-0"
                >
                  Clear all
                </HoldButton>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main Stage (Left) + Right Drag-and-Drop Square Sequence Panel (Right) */}
      <div className="pdf-organizer__workspace">
        <main className="pdf-organizer__stage pdf-organizer__stage--clean">
          <section className="pdf-join-preview">
            <div className="audio-preview-heading pdf-preview-heading">
              <div>
                <span>Merge sequence</span>
                <h2>{sequenceTitle}</h2>
              </div>
              <Layers aria-hidden="true" />
            </div>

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

        <EditorSidebar className="pdf-organizer__pages" aria-label="Document queue">
          <EditorSidebarHeader className="pdf-organizer__pages-heading">
            <div className="pdf-sidebar-heading-row">
              <strong>Merge order</strong>
              <small className="pdf-sidebar-page-badge">{multipleFiles.length} ready</small>
            </div>
            <button
              type="button"
              onClick={() => setIsSidebarCollapsed(prev => !prev)}
              title={isSidebarCollapsed ? 'Expand document panel' : 'Collapse document panel'}
              aria-label={isSidebarCollapsed ? 'Expand document panel' : 'Collapse document panel'}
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
            <i className={`w-1.5 h-1.5 ${multipleFiles.length >= 2 ? 'bg-[#2ce583]' : 'bg-[#f5b82e]'} inline-block`} aria-hidden="true" />
            {multipleFiles.length} {multipleFiles.length === 1 ? 'document' : 'documents'} · {totalPages} {totalPages === 1 ? 'page' : 'pages'}
          </span>
          <span className="hidden sm:inline text-zinc-600">|</span>
          <span className="hidden sm:inline">{formatBytes(totalBytes)} total</span>
        </div>
        <div className="workspace-bottom-strip__actions">
          <button
            type="button"
            className="h-8 px-3 border border-[var(--hw-border)] bg-[#151615] hover:border-[var(--hw-border-strong)] hover:text-white text-zinc-200 font-mono text-[11px] font-semibold inline-flex items-center cursor-pointer transition-colors whitespace-nowrap"
            onClick={onClearQueue}
          >
            Change file
          </button>
          <SlideCommit
            label="Merge PDF"
            doneLabel="Merging..."
            disabled={multipleFiles.length < 2}
            onConfirm={onRunMerge}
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
