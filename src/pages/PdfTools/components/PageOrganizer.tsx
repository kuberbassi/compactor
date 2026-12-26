import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Crop,
  FileMinus2,
  FileText,
  Hash,
  LoaderCircle,
  PanelRight,
  PanelRightClose,
  RotateCcw,
  RotateCw,
  Trash2,
} from 'lucide-react';
import { SlideCommit } from '../../../components/SlideCommit';
import HoldButton from '../../../components/HoldButton';
import { EditorSidebar, EditorSidebarHeader } from '../../../components/Workspace/EditorChrome';
import type { PdfFileInfo } from './LivePdfPreview';
import { PdfSinglePageStage } from './PdfSinglePageStage';
import { getDefaultPageZoom } from '../pdfPageDisplay';
import GlideSelect from '../../../components/GlideSelect';
import {
  AdaptiveToolbarRow,
  ToolbarButton,
  ToolbarIconButton,
} from '../../../components/toolbar';

export interface PageItem {
  id: string;
  originalIndex: number;
  rotation: number;
  thumbnailUrl?: string;
  width?: number;
  height?: number;
}

const isPageQuarterTurn = (page: PageItem): boolean => Math.abs(page.rotation) % 180 === 90;

export interface PageOrganizerProps {
  singleFile: PdfFileInfo;
  pagesList: PageItem[];
  onRotatePage: (index: number, deg: number) => void;
  onRotateAll: (deg: number) => void;
  onMovePage: (from: number, to: number) => void;
  onDeletePage: (index: number) => void;
  onPeekPage?: (index: number) => void;
  onReset: () => void;
  onRunOrganize: () => void;
  onRemoveBlankPages: () => void;
  blankPageStatus: 'idle' | 'scanning' | 'ready' | 'none' | 'error';
  blankPageCount: number;
  addPageNumbers: boolean;
  onAddPageNumbersChange: (enabled: boolean) => void;
  pageNumberPosition: 'top' | 'bottom';
  onPageNumberPositionChange: (position: 'top' | 'bottom') => void;
  cropEnabled: boolean;
  onCropEnabledChange: (enabled: boolean) => void;
  cropMarginsPct: number;
  onCropMarginsChange: (value: number) => void;
  toolSelector?: React.ReactNode;
}

export const PageOrganizer: React.FC<PageOrganizerProps> = ({
  singleFile,
  pagesList,
  onRotatePage,
  onRotateAll,
  onMovePage,
  onDeletePage,
  onReset,
  onRunOrganize,
  onRemoveBlankPages,
  blankPageStatus,
  blankPageCount,
  addPageNumbers,
  onAddPageNumbersChange,
  pageNumberPosition,
  onPageNumberPositionChange,
  cropEnabled,
  onCropEnabledChange,
  cropMarginsPct,
  onCropMarginsChange,
}) => {
  const [selectedPageIndex, setSelectedPageIndex] = useState(0);
  const [isPagePanelCollapsed, setIsPagePanelCollapsed] = useState(false);
  const [draggedPageIndex, setDraggedPageIndex] = useState<number | null>(null);
  const [dragOverPageIndex, setDragOverPageIndex] = useState<number | null>(null);
  const draggedPageIndexRef = useRef<number | null>(null);
  const [zoom, setZoom] = useState(85);
  const autoZoomAppliedRef = useRef(false);

  useEffect(() => {
    autoZoomAppliedRef.current = false;
    setZoom(85);
  }, [singleFile.file]);

  useEffect(() => {
    const firstPage = pagesList[0];
    if (autoZoomAppliedRef.current || !firstPage?.width || !firstPage.height) return;
    setZoom(getDefaultPageZoom(firstPage));
    autoZoomAppliedRef.current = true;
  }, [pagesList]);

  useEffect(() => {
    setSelectedPageIndex(previous => Math.max(0, Math.min(previous, pagesList.length - 1)));
  }, [pagesList.length]);

  const selectedPage = pagesList[selectedPageIndex];
  const visibleBlankStatus = blankPageStatus === 'ready' && blankPageCount === 0 ? 'none' : blankPageStatus;

  return (
    <section
      className={`pdf-organizer ${isPagePanelCollapsed ? 'is-page-panel-collapsed' : ''}`}
      aria-label="Organize PDF pages"
    >
      {/* Unified Single Organize Ribbon Shelf */}
      <div className="workspace-shell__ribbon-shelf pdf-organizer__ribbon-shelf" role="toolbar" aria-label="Page organizer ribbon">
        <AdaptiveToolbarRow
          overflowTitle="More page tools"
          sections={[
            {
              id: 'rotate-all',
              label: 'Rotate All',
              priority: 100,
              overflowEligible: false,
              minWidth: 145,
              content: (
                <>
                  <ToolbarIconButton
                    icon={<RotateCcw />}
                    label="Rotate all left 90°"
                    tooltip="Rotate every page left 90°"
                    onClick={() => onRotateAll(-90)}
                  />
                  <ToolbarIconButton
                    icon={<RotateCw />}
                    label="Rotate all right 90°"
                    tooltip="Rotate every page right 90°"
                    onClick={() => onRotateAll(90)}
                  />
                </>
              ),
            },
            {
              id: 'cleanup',
              label: 'Cleanup',
              priority: 80,
              minWidth: 205,
              content: (
                <ToolbarButton
                  active={visibleBlankStatus === 'ready' && blankPageCount > 0}
                  onClick={onRemoveBlankPages}
                  disabled={visibleBlankStatus !== 'ready' || blankPageCount === 0}
                  tooltip={
                    visibleBlankStatus === 'scanning'
                      ? 'Checking pages while previews load'
                      : visibleBlankStatus === 'ready'
                        ? `Remove ${blankPageCount} detected blank ${blankPageCount === 1 ? 'page' : 'pages'}`
                        : visibleBlankStatus === 'error'
                          ? 'Blank-page check could not be completed'
                          : 'No blank pages detected'
                  }
                  icon={
                    visibleBlankStatus === 'scanning' ? (
                      <LoaderCircle className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    ) : visibleBlankStatus === 'none' ? (
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <FileMinus2 className="w-3.5 h-3.5" aria-hidden="true" />
                    )
                  }
                >
                  <span>
                    {visibleBlankStatus === 'scanning'
                      ? 'Scanning…'
                      : visibleBlankStatus === 'ready'
                        ? `Remove Blanks (${blankPageCount})`
                        : visibleBlankStatus === 'error'
                          ? 'Check Unavailable'
                          : 'No Blank Pages'}
                  </span>
                </ToolbarButton>
              ),
            },
            {
              id: 'crop',
              label: 'Crop Margins',
              priority: 65,
              minWidth: cropEnabled ? 255 : 195,
              content: (
                <>
                  <ToolbarButton
                    active={cropEnabled}
                    onClick={() => onCropEnabledChange(!cropEnabled)}
                    tooltip="Crop margins when exporting"
                    icon={cropEnabled ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <Crop className="w-3.5 h-3.5" aria-hidden="true" />}
                  >
                    <span>Enable Crop</span>
                  </ToolbarButton>
                  {cropEnabled && (
                    <label className="pdf-organizer__inline-option">
                      <input
                        type="number"
                        min="0"
                        max="20"
                        value={cropMarginsPct}
                        onChange={event => onCropMarginsChange(Math.min(20, Math.max(0, Number(event.target.value) || 0)))}
                        aria-label="Crop margin percent"
                      />
                      <span>%</span>
                    </label>
                  )}
                </>
              ),
            },
            {
              id: 'numbers',
              label: 'Page Numbers',
              priority: 55,
              minWidth: addPageNumbers ? 315 : 210,
              content: (
                <>
                  <ToolbarButton
                    active={addPageNumbers}
                    onClick={() => onAddPageNumbersChange(!addPageNumbers)}
                    tooltip="Add page numbers when exporting"
                    icon={addPageNumbers ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <Hash className="w-3.5 h-3.5" aria-hidden="true" />}
                  >
                    <span>Number Pages</span>
                  </ToolbarButton>
                  {addPageNumbers && (
                    <GlideSelect
                      value={pageNumberPosition}
                      ariaLabel="Page number position"
                      onChange={value => {
                        if (value === 'top' || value === 'bottom') onPageNumberPositionChange(value);
                      }}
                      options={[
                        { value: 'bottom', label: 'Bottom' },
                        { value: 'top', label: 'Top' },
                      ]}
                      surfaceColor="#151615"
                      highlightColor="#242624"
                      accentColor="#ececed"
                      textColor="#ececed"
                      size="sm"
                      radius={0}
                      menuWidth={112}
                      className="font-mono text-xs"
                    />
                  )}
                </>
              ),
            },
          ]}
        />
      </div>

      {/* Main Single-Page Stage (Left) + Square Ordering Panel (Right) */}
      <div className="pdf-organizer__workspace">
        <PdfSinglePageStage
          file={singleFile.file}
          pageNumber={(selectedPage?.originalIndex ?? selectedPageIndex) + 1}
          displayPageNumber={selectedPageIndex + 1}
          totalPages={pagesList.length}
          thumbnailUrl={selectedPage?.thumbnailUrl}
          rotation={selectedPage?.rotation ?? 0}
          zoom={zoom}
          onZoomChange={setZoom}
          onPreviousPage={() => setSelectedPageIndex(prev => Math.max(0, prev - 1))}
          onNextPage={() => setSelectedPageIndex(prev => Math.min(pagesList.length - 1, prev + 1))}
          canPreviousPage={selectedPageIndex > 0}
          canNextPage={selectedPageIndex < pagesList.length - 1}
          emptyMessage={!selectedPage ? 'No pages remain in this document.' : undefined}
          extraToolbarActions={
            selectedPage ? (
              <>
                <button type="button" onClick={() => onRotatePage(selectedPageIndex, -90)} title="Rotate page left" aria-label="Rotate page left">
                  <RotateCcw aria-hidden="true" />
                </button>
                <button type="button" onClick={() => onRotatePage(selectedPageIndex, 90)} title="Rotate page right" aria-label="Rotate page right">
                  <RotateCw aria-hidden="true" />
                </button>
                <HoldButton
                  size="sm"
                  radius={0}
                  holdTime={400}
                  resetAfter={250}
                  backgroundColor="#181918"
                  fillColor="#ff4d4d"
                  textColor="#a8aba8"
                  fillTextColor="#ffffff"
                  icon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
                  doneIcon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
                  doneLabel={null}
                  onHold={() => onDeletePage(selectedPageIndex)}
                  title="Hold to remove page"
                  aria-label="Remove page"
                  className="pdf-organizer__delete !h-7 !w-7 !px-0"
                >
                  {null}
                </HoldButton>
              </>
            ) : undefined
          }
          overlays={
            <>
              {cropEnabled && cropMarginsPct > 0 && (
                <i className="pdf-organizer__crop-preview" style={{ inset: `${cropMarginsPct}%` }} aria-hidden="true" />
              )}
              {addPageNumbers && (
                <b className={`pdf-organizer__number-preview is-${pageNumberPosition}`}>
                  Page {selectedPageIndex + 1} of {pagesList.length}
                </b>
              )}
            </>
          }
        />

        <EditorSidebar className="pdf-organizer__pages" aria-label="Document pages">
          <EditorSidebarHeader className="pdf-organizer__pages-heading">
            <div className="pdf-sidebar-heading-row">
              <strong>Pages</strong>
              <small className="pdf-sidebar-page-badge">Page {selectedPageIndex + 1} of {pagesList.length}</small>
            </div>
            <button
              type="button"
              onClick={() => setIsPagePanelCollapsed(previous => !previous)}
              title={isPagePanelCollapsed ? 'Expand page panel' : 'Collapse page panel'}
              aria-label={isPagePanelCollapsed ? 'Expand page panel' : 'Collapse page panel'}
            >
              {isPagePanelCollapsed ? <PanelRight aria-hidden="true" /> : <PanelRightClose aria-hidden="true" />}
            </button>
          </EditorSidebarHeader>

          <div className="pdf-organizer__page-list workbench-scroll-region" role="list">
            {pagesList.map((item, index) => {
              const isSelected = index === selectedPageIndex;
              const isDragging = draggedPageIndex === index;
              const isDragOver = dragOverPageIndex === index && draggedPageIndex !== index;

              return (
                <div
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  draggable
                  className={`pdf-organizer__thumbnail ${isSelected ? 'is-selected' : ''} ${isDragging ? 'is-dragging' : ''} ${isDragOver ? 'is-drag-over' : ''}`}
                  aria-current={isSelected ? 'page' : undefined}
                  aria-label={`Page ${index + 1}. Drag to reorder.`}
                  onClick={() => setSelectedPageIndex(index)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedPageIndex(index);
                    }
                  }}
                  onDragStart={(event) => {
                    setDraggedPageIndex(index);
                    draggedPageIndexRef.current = index;
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData('text/plain', String(index));
                  }}
                  onDragOver={(event) => {
                    event.preventDefault();
                    event.dataTransfer.dropEffect = 'move';
                    if (dragOverPageIndex !== index) {
                      setDragOverPageIndex(index);
                    }
                  }}
                  onDragLeave={(event) => {
                    if (event.currentTarget.contains(event.relatedTarget as Node)) return;
                    if (dragOverPageIndex === index) {
                      setDragOverPageIndex(null);
                    }
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    const sourceIndex = draggedPageIndexRef.current ?? Number(event.dataTransfer.getData('text/plain'));
                    if (typeof sourceIndex === 'number' && Number.isInteger(sourceIndex) && sourceIndex !== index) {
                      onMovePage(sourceIndex, index);
                      setSelectedPageIndex(index);
                    }
                    setDraggedPageIndex(null);
                    setDragOverPageIndex(null);
                    draggedPageIndexRef.current = null;
                  }}
                  onDragEnd={() => {
                    setDraggedPageIndex(null);
                    setDragOverPageIndex(null);
                    draggedPageIndexRef.current = null;
                  }}
                >
                  <div className="pdf-organizer__thumbnail-header flex items-center justify-between w-full select-none">
                    <span className="pdf-organizer__thumbnail-number font-mono text-[11px] font-bold">
                      {index + 1}
                    </span>
                    {item.rotation !== 0 && (
                      <span className="font-mono text-[10px] text-zinc-400">{item.rotation}°</span>
                    )}
                  </div>
                  <span className="pdf-organizer__thumbnail-paper pointer-events-none select-none" aria-hidden={isPagePanelCollapsed}>
                    {item.thumbnailUrl ? (
                      <img
                        src={item.thumbnailUrl}
                        alt={`Source page ${item.originalIndex + 1}`}
                        draggable={false}
                        className="pointer-events-none select-none"
                        style={{
                          maxWidth: isPageQuarterTurn(item) ? '86%' : '100%',
                          maxHeight: isPageQuarterTurn(item) ? '86%' : '100%',
                          transform: item.rotation ? `rotate(${item.rotation}deg)` : undefined,
                        }}
                      />
                    ) : (
                      <FileText aria-label={`Rendering page ${index + 1}`} />
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        </EditorSidebar>
      </div>

      <footer className="workspace-bottom-strip">
        <div className="flex items-center gap-3 font-mono text-[11px] text-zinc-400">
          <span className="inline-flex items-center gap-2 text-zinc-200">
            <i className={`w-1.5 h-1.5 ${pagesList.length > 0 ? 'bg-[#2ce583]' : 'bg-[#f5b82e]'} inline-block`} aria-hidden="true" />
            {pagesList.length} {pagesList.length === 1 ? 'page' : 'pages'} ready · Drag square tiles on right to reorder
          </span>
          <span className="hidden sm:inline text-zinc-600">|</span>
          <span className="hidden sm:inline">Selected: Page {selectedPageIndex + 1}</span>
          {cropEnabled && <span className="hidden md:inline text-zinc-500">· Crop {cropMarginsPct}%</span>}
          {addPageNumbers && <span className="hidden md:inline text-zinc-500">· Numbers ({pageNumberPosition})</span>}
        </div>
        <div className="workspace-bottom-strip__actions">
          <button
            type="button"
            className="h-8 px-3 border border-[var(--hw-border)] bg-[#151615] hover:border-[var(--hw-border-strong)] hover:text-white text-zinc-200 font-mono text-[11px] font-semibold inline-flex items-center cursor-pointer transition-colors whitespace-nowrap"
            onClick={onReset}
          >
            Change file
          </button>
          <SlideCommit
            label="Slide to Export PDF"
            doneLabel="Exporting..."
            onConfirm={onRunOrganize}
            disabled={pagesList.length === 0}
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
