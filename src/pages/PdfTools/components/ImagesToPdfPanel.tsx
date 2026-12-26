import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  FileText,
  Images,
  PanelRight,
  PanelRightClose,
  Plus,
  RotateCw,
  Trash2,
} from 'lucide-react';
import { FileUploader } from '../../../components/Common/FileUploader';
import { EditorSidebar, EditorSidebarHeader } from '../../../components/Workspace/EditorChrome';
import { WorkspaceZoomControls } from '../../../components/Workspace/WorkspaceControls';
import { formatBytes } from '../../../utils/image';
import { applyDocumentScanFilter } from '../../../utils/pdf';
import type { PdfFileInfo } from './LivePdfPreview';
import SlideCommit from '../../../components/SlideCommit';
import HoldButton from '../../../components/HoldButton';
import GlideSelect from '../../../components/GlideSelect';
import {
  AdaptiveToolbarRow,
  ToolbarButton,
  type AdaptiveToolbarSection,
} from '../../../components/toolbar';
import { useViewportPan } from '../../../hooks/useViewportPan';

export interface ImagesToPdfPanelProps {
  multipleFiles: PdfFileInfo[];
  imgFilter: 'original' | 'bw' | 'smart-scan' | 'camscanner' | 'whiteboard' | 'vibrant';
  setImgFilter: (filter: 'original' | 'bw' | 'smart-scan' | 'camscanner' | 'whiteboard' | 'vibrant') => void;
  imgOrientation: 'portrait' | 'landscape' | 'auto';
  setImgOrientation: (orientation: 'portrait' | 'landscape' | 'auto') => void;
  imgPageSize: 'fit' | 'a4' | 'letter';
  setImgPageSize: (size: 'fit' | 'a4' | 'letter') => void;
  imgMargin: 'none' | 'small' | 'big';
  setImgMargin: (margin: 'none' | 'small' | 'big') => void;
  onMoveItem: (from: number, to: number) => void;
  onRemoveItem: (index: number) => void;
  onPeekImage?: (index: number) => void;
  onAddFiles: (files: File[]) => void;
  onClearAll: () => void;
  onRunConvert: () => void;
  rotations: number[];
  onRotateItem: (index: number) => void;
  toolSelector?: React.ReactNode;
  onSwitchToExport?: () => void;
}

const useFilteredImageUrl = (file: File | undefined, filter: ImagesToPdfPanelProps['imgFilter'], rotation: number) => {
  const [url, setUrl] = useState('');

  useEffect(() => {
    if (!file) {
      setUrl('');
      return;
    }
    const sourceUrl = URL.createObjectURL(file);
    // Original filter bypasses CPU canvas decoding & JPEG re-encoding; rotation runs on GPU
    if (filter === 'original') {
      setUrl(sourceUrl);
      return () => {
        URL.revokeObjectURL(sourceUrl);
      };
    }

    let active = true;
    const image = new Image();
    image.onload = () => {
      if (!active) return;
      const sourceWidth = image.naturalWidth || image.width || 800;
      const sourceHeight = image.naturalHeight || image.height || 600;
      const isQuarterTurn = rotation % 180 !== 0;
      const maxDimension = 1200;
      const scale = Math.min(1, maxDimension / Math.max(sourceWidth, sourceHeight));
      const drawWidth = Math.max(1, Math.round(sourceWidth * scale));
      const drawHeight = Math.max(1, Math.round(sourceHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = isQuarterTurn ? drawHeight : drawWidth;
      canvas.height = isQuarterTurn ? drawWidth : drawHeight;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        canvas.width = 0;
        canvas.height = 0;
        if (active) setUrl(sourceUrl);
        return;
      }
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate((rotation * Math.PI) / 180);
      ctx.drawImage(image, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);
      applyDocumentScanFilter(ctx, canvas.width, canvas.height, filter);
      const dataUrl = canvas.toDataURL('image/webp', 0.92);
      canvas.width = 0;
      canvas.height = 0;
      if (active) setUrl(dataUrl);
    };
    image.src = sourceUrl;
    return () => {
      active = false;
      URL.revokeObjectURL(sourceUrl);
    };
  }, [file, filter, rotation]);

  return url;
};

const ImageQueueSquareThumb: React.FC<{ file: File; rotation: number }> = ({ file, rotation }) => {
  const [thumbUrl, setThumbUrl] = useState('');

  useEffect(() => {
    const objectUrl = URL.createObjectURL(file);
    setThumbUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);

  return thumbUrl ? (
    <img
      src={thumbUrl}
      alt={file.name}
      draggable={false}
      className="pointer-events-none select-none max-w-full max-h-full object-contain bg-white"
      style={{ transform: rotation ? `rotate(${rotation}deg)` : undefined }}
    />
  ) : null;
};

export const ImagesToPdfPanel: React.FC<ImagesToPdfPanelProps> = ({
  multipleFiles,
  imgFilter,
  setImgFilter,
  imgOrientation,
  setImgOrientation,
  imgPageSize,
  setImgPageSize,
  imgMargin,
  setImgMargin,
  onMoveItem,
  onRemoveItem,
  onAddFiles,
  onClearAll,
  onRunConvert,
  rotations,
  onRotateItem,
  onSwitchToExport,
}) => {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [draggedItemIndex, setDraggedItemIndex] = useState<number | null>(null);
  const [dragOverItemIndex, setDragOverItemIndex] = useState<number | null>(null);
  const [zoom, setZoom] = useState(70);
  const draggedItemIndexRef = useRef<number | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const pendingZoomAnchorRef = useRef<{
    cursorX: number;
    cursorY: number;
    clientX: number;
    clientY: number;
    ratio: number;
  } | null>(null);

  const { panOffset, isPanning, resetPan, handleViewportPanStart } = useViewportPan({
    viewportRef: stageRef,
    disabled: multipleFiles.length === 0,
  });

  useLayoutEffect(() => {
    const anchor = pendingZoomAnchorRef.current;
    const stage = stageRef.current;
    if (!anchor || !stage) return;
    pendingZoomAnchorRef.current = null;
    const rect = stage.getBoundingClientRect();
    stage.scrollLeft = anchor.cursorX * anchor.ratio - (anchor.clientX - rect.left);
    stage.scrollTop = anchor.cursorY * anchor.ratio - (anchor.clientY - rect.top);
  }, [zoom]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const handleWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const rect = stage.getBoundingClientRect();
      const cursorX = event.clientX - rect.left + stage.scrollLeft;
      const cursorY = event.clientY - rect.top + stage.scrollTop;
      const stepDelta = Math.abs(event.deltaY) >= 40
        ? Math.sign(-event.deltaY) * 8
        : Math.round(-event.deltaY * 0.16) || (event.deltaY < 0 ? 4 : -4);
      setZoom(current => {
        const next = Math.max(40, Math.min(200, current + stepDelta));
        if (next === current) return current;
        pendingZoomAnchorRef.current = {
          cursorX,
          cursorY,
          clientX: event.clientX,
          clientY: event.clientY,
          ratio: next / current,
        };
        return next;
      });
    };
    stage.addEventListener('wheel', handleWheel, { passive: false });
    return () => stage.removeEventListener('wheel', handleWheel);
  }, [multipleFiles.length]);

  useEffect(() => {
    setSelectedIndex(prev => Math.max(0, Math.min(prev, Math.max(0, multipleFiles.length - 1))));
  }, [multipleFiles.length]);

  const activeFile = multipleFiles[selectedIndex];
  const activeRotation = rotations[selectedIndex] || 0;
  const activePreviewUrl = useFilteredImageUrl(activeFile?.file, imgFilter, activeRotation);

  const totalBytes = multipleFiles.reduce((sum, item) => sum + item.file.size, 0);
  const addInputFiles = (input: HTMLInputElement) => {
    if (input.files?.length) onAddFiles(Array.from(input.files));
    input.value = '';
  };

  return (
    <section
      className={`pdf-organizer pdf-images-workspace ${
        multipleFiles.length === 0
          ? 'pdf-organizer--single-stage'
          : isSidebarCollapsed
            ? 'is-page-panel-collapsed'
            : ''
      }`}
      aria-label="Images to PDF"
    >
      {/* Top Ribbon Strip (No Left Config Panel) */}
      <div className="workspace-shell__ribbon-shelf pdf-organizer__ribbon-shelf" role="toolbar" aria-label="Images to PDF ribbon">
        <AdaptiveToolbarRow
          overflowTitle="More page options"
          sections={[
            ...(onSwitchToExport
              ? [
                  {
                    id: 'convert',
                    label: 'Convert',
                    priority: 100,
                    overflowEligible: false,
                    minWidth: 250,
                    content: (
                      <>
                        <ToolbarButton onClick={onSwitchToExport} icon={<FileText className="w-3.5 h-3.5" aria-hidden="true" />}>
                          <span>Export PDF</span>
                        </ToolbarButton>
                        <ToolbarButton active icon={<Images className="w-3.5 h-3.5" aria-hidden="true" />}>
                          <span>Img → PDF</span>
                        </ToolbarButton>
                      </>
                    ),
                  } satisfies AdaptiveToolbarSection,
                ]
              : []),
            {
              id: 'filter',
              label: 'Filter',
              priority: 85,
              minWidth: 205,
              content: (
                <GlideSelect
                  value={imgFilter === 'camscanner' ? 'smart-scan' : imgFilter}
                  ariaLabel="Document filter"
                  onChange={value => value && setImgFilter(value as typeof imgFilter)}
                  options={[
                    { value: 'smart-scan', label: 'High contrast' },
                    { value: 'whiteboard', label: 'Whiteboard clean' },
                    { value: 'bw', label: 'Black & white' },
                    { value: 'vibrant', label: 'Vibrant' },
                    { value: 'original', label: 'Original' },
                  ]}
                  surfaceColor="#151615"
                  highlightColor="#242624"
                  accentColor="#ececed"
                  textColor="#ececed"
                  size="sm"
                  radius={0}
                  menuWidth={156}
                  className="font-mono text-xs"
                />
              ),
            },
            {
              id: 'layout',
              label: 'Layout',
              priority: 65,
              minWidth: 380,
              content: (
                <>
                  <GlideSelect
                    value={imgOrientation}
                    ariaLabel="Orientation"
                    onChange={value => value && setImgOrientation(value as typeof imgOrientation)}
                    options={[
                      { value: 'auto', label: 'Auto' },
                      { value: 'portrait', label: 'Portrait' },
                      { value: 'landscape', label: 'Landscape' },
                    ]}
                    surfaceColor="#151615"
                    highlightColor="#242624"
                    accentColor="#ececed"
                    textColor="#ececed"
                    size="sm"
                    radius={0}
                    menuWidth={126}
                    className="font-mono text-xs"
                  />
                  <GlideSelect
                    value={imgPageSize}
                    ariaLabel="Page size"
                    onChange={value => value && setImgPageSize(value as typeof imgPageSize)}
                    options={[
                      { value: 'fit', label: 'Fit Image' },
                      { value: 'a4', label: 'A4' },
                      { value: 'letter', label: 'US Letter' },
                    ]}
                    surfaceColor="#151615"
                    highlightColor="#242624"
                    accentColor="#ececed"
                    textColor="#ececed"
                    size="sm"
                    radius={0}
                    menuWidth={124}
                    className="font-mono text-xs"
                  />
                  <GlideSelect
                    value={imgMargin}
                    ariaLabel="Page margin"
                    onChange={value => value && setImgMargin(value as typeof imgMargin)}
                    options={[
                      { value: 'none', label: 'No Margin' },
                      { value: 'small', label: 'Small' },
                      { value: 'big', label: 'Large' },
                    ]}
                    surfaceColor="#151615"
                    highlightColor="#242624"
                    accentColor="#ececed"
                    textColor="#ececed"
                    size="sm"
                    radius={0}
                    menuWidth={124}
                    className="font-mono text-xs"
                  />
                </>
              ),
            },
            {
              id: 'add',
              priority: 90,
              minWidth: 120,
              content: (
                <label className="ctb-btn cursor-pointer">
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    multiple
                    className="sr-only"
                    onChange={event => addInputFiles(event.currentTarget)}
                  />
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Add images</span>
                </label>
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
                        aria-label="Clear all queued images"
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

      {/* Main Single-Image Preview Stage (Left) + Right Square Sequence Panel (Right) */}
      <div className="pdf-organizer__workspace">
        <main className="pdf-organizer__stage">
          {multipleFiles.length > 0 && activeFile ? (
            <>
              <div className="pdf-organizer__page-toolbar">
                <span>
                  Page {selectedIndex + 1} of {multipleFiles.length}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedIndex(prev => Math.max(0, prev - 1))}
                  disabled={selectedIndex === 0}
                  title="Previous image"
                  aria-label="Previous image"
                >
                  <ArrowLeft aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedIndex(prev => Math.min(multipleFiles.length - 1, prev + 1))}
                  disabled={selectedIndex >= multipleFiles.length - 1}
                  title="Next image"
                  aria-label="Next image"
                >
                  <ArrowRight aria-hidden="true" />
                </button>
                <span className="pdf-organizer__separator" />
                <button
                  type="button"
                  onClick={() => onRotateItem(selectedIndex)}
                  title="Rotate image clockwise"
                  aria-label={`Rotate ${activeFile.file.name} clockwise`}
                >
                  <RotateCw aria-hidden="true" />
                </button>
              </div>

              <div
                ref={stageRef}
                onMouseDown={handleViewportPanStart}
                className={`pdf-organizer__stage-scroll select-none ${isPanning ? 'cursor-grabbing' : 'cursor-grab'}`}
              >
                <div
                  className="pdf-organizer__preview"
                  style={{
                    width: `${zoom * 0.72}%`,
                    maxWidth: `${zoom * 0.46}rem`,
                    transform:
                      panOffset.x !== 0 || panOffset.y !== 0
                        ? `translate3d(${panOffset.x}px, ${panOffset.y}px, 0)`
                        : undefined,
                  }}
                >
                  <span className="pdf-organizer__preview-paper">
                    {activePreviewUrl ? (
                      <img
                        src={activePreviewUrl}
                        alt={activeFile.file.name}
                        decoding="async"
                        draggable={false}
                        style={imgFilter === 'original' && activeRotation ? { transform: `rotate(${activeRotation}deg)` } : undefined}
                      />
                    ) : (
                      <span className="p-8 font-mono text-xs text-zinc-500">Rendering image…</span>
                    )}
                  </span>
                </div>
              </div>

              <div className="workspace-floating-zoom">
                <WorkspaceZoomControls value={zoom} onChange={setZoom} onReset={resetPan} min={40} max={200} step={10} />
              </div>
            </>
          ) : (
            <div className="pdf-image-workspace-empty pdf-join-preview m-auto">
              <div>
                <span>Build a PDF</span>
                <h3>Add your images</h3>
                <p>Choose PNG, JPG, or WebP files, then arrange, rotate, and preview every page.</p>
              </div>
              <FileUploader
                accept="image/png,image/jpeg,image/webp"
                multiple
                compact
                label="Choose images"
                subLabel="Choose files or drop them here"
                onFilesSelected={onAddFiles}
                maxSizeMB={150}
              />
            </div>
          )}
        </main>

        {multipleFiles.length > 0 && (
          <EditorSidebar className="pdf-organizer__pages" aria-label="Image sequence">
            <EditorSidebarHeader className="pdf-organizer__pages-heading">
              <div className="pdf-sidebar-heading-row">
                <strong>Sequence</strong>
                <small className="pdf-sidebar-page-badge">
                  {multipleFiles.length} {multipleFiles.length === 1 ? 'image' : 'images'}
                </small>
              </div>
              <button
                type="button"
                onClick={() => setIsSidebarCollapsed(value => !value)}
                title={isSidebarCollapsed ? 'Expand sequence' : 'Collapse sequence'}
                aria-label={isSidebarCollapsed ? 'Expand sequence' : 'Collapse sequence'}
              >
                {isSidebarCollapsed ? <PanelRight aria-hidden="true" /> : <PanelRightClose aria-hidden="true" />}
              </button>
            </EditorSidebarHeader>

            <div className="pdf-organizer__page-list workbench-scroll-region" role="list">
              {multipleFiles.map((info, index) => {
                const isSelected = index === selectedIndex;
                const isDragging = draggedItemIndex === index;
                const isDragOver = dragOverItemIndex === index && draggedItemIndex !== index;

                return (
                  <article
                    key={`${info.file.name}:${info.file.size}:${info.file.lastModified}:${index}`}
                    role="listitem"
                    draggable
                    onClick={() => setSelectedIndex(index)}
                    className={`pdf-organizer__thumbnail ${isSelected ? 'is-selected' : ''} ${
                      isDragging ? 'is-dragging' : ''
                    } ${isDragOver ? 'is-drag-over' : ''}`}
                    title={`Drag ${info.file.name} to reorder`}
                    aria-label={`Image ${index + 1}: ${info.file.name}. Drag to reorder.`}
                    onDragStart={event => {
                      setDraggedItemIndex(index);
                      draggedItemIndexRef.current = index;
                      event.dataTransfer.effectAllowed = 'move';
                      event.dataTransfer.setData('text/plain', String(index));
                    }}
                    onDragOver={event => {
                      event.preventDefault();
                      event.dataTransfer.dropEffect = 'move';
                      if (dragOverItemIndex !== index) {
                        setDragOverItemIndex(index);
                      }
                    }}
                    onDragLeave={event => {
                      if (event.currentTarget.contains(event.relatedTarget as Node)) return;
                      if (dragOverItemIndex === index) {
                        setDragOverItemIndex(null);
                      }
                    }}
                    onDrop={event => {
                      event.preventDefault();
                      const from = draggedItemIndexRef.current ?? Number(event.dataTransfer.getData('text/plain'));
                      if (typeof from === 'number' && Number.isInteger(from) && from !== index) {
                        onMoveItem(from, index);
                        setSelectedIndex(index);
                      }
                      setDraggedItemIndex(null);
                      setDragOverItemIndex(null);
                      draggedItemIndexRef.current = null;
                    }}
                    onDragEnd={() => {
                      setDraggedItemIndex(null);
                      setDragOverItemIndex(null);
                      draggedItemIndexRef.current = null;
                    }}
                  >
                    <div className="flex items-center justify-between w-full">
                      <span className="font-mono text-[11px] font-bold text-white">{index + 1}</span>
                      <div className="flex items-center gap-1" onMouseDown={e => e.stopPropagation()} onDragStart={e => e.preventDefault()}>
                        <button
                          type="button"
                          onClick={() => onRotateItem(index)}
                          title="Rotate image clockwise"
                          aria-label={`Rotate ${info.file.name} clockwise`}
                          className="w-5 h-5 flex items-center justify-center border border-[var(--hw-border)] bg-[#151615] text-zinc-300 hover:text-white cursor-pointer"
                        >
                          <RotateCw className="w-2.5 h-2.5" aria-hidden="true" />
                        </button>
                        <HoldButton
                          size="sm"
                          radius={0}
                          holdTime={380}
                          resetAfter={250}
                          backgroundColor="#181918"
                          fillColor="#ff4d4d"
                          textColor="#a8aba8"
                          fillTextColor="#ffffff"
                          icon={<Trash2 className="w-2.5 h-2.5" aria-hidden="true" />}
                          doneIcon={<Trash2 className="w-2.5 h-2.5" aria-hidden="true" />}
                          doneLabel={null}
                          onHold={() => onRemoveItem(index)}
                          title="Hold to remove image"
                          aria-label={`Remove ${info.file.name}`}
                          className="!h-5 !w-5 !px-0 border border-[var(--hw-border)]"
                        >
                          {null}
                        </HoldButton>
                      </div>
                    </div>
                    <div className="pdf-organizer__thumbnail-paper pointer-events-none select-none">
                      <ImageQueueSquareThumb file={info.file} rotation={rotations[index] || 0} />
                    </div>
                  </article>
                );
              })}
            </div>
          </EditorSidebar>
        )}
      </div>

      <footer className="workspace-bottom-strip">
        <div className="flex items-center gap-3 font-mono text-[11px] text-zinc-400">
          <span className="inline-flex items-center gap-2 text-zinc-200">
            <i className={`w-1.5 h-1.5 ${multipleFiles.length > 0 ? 'bg-[#2ce583]' : 'bg-[#f5b82e]'} inline-block`} aria-hidden="true" />
            {multipleFiles.length} {multipleFiles.length === 1 ? 'image' : 'images'}
          </span>
          <span className="hidden sm:inline text-zinc-600">|</span>
          <span className="hidden sm:inline">{formatBytes(totalBytes)}</span>
        </div>
        <div className="workspace-bottom-strip__actions">
          {multipleFiles.length > 0 && (
            <HoldButton
              size="sm"
              radius={0}
              holdTime={450}
              resetAfter={250}
              backgroundColor="#151615"
              fillColor="#ff4d4d"
              textColor="#e4e4e7"
              fillTextColor="#ffffff"
              onHold={onClearAll}
              className="!h-8 !px-3 border border-[var(--hw-border)] font-mono text-[11px]"
            >
              Change files
            </HoldButton>
          )}
          <SlideCommit
            label="Convert to PDF"
            doneLabel="Compiling..."
            disabled={!multipleFiles.length}
            onConfirm={onRunConvert}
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
