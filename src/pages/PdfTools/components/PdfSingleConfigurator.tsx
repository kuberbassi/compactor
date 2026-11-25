import React, { useEffect, useState } from 'react';
import {
  Check,
  Crop,
  Droplets,
  Eye as EyeIcon,
  EyeOff as EyeSlashIcon,
  FileText,
  Hash,
  Images,
  Lock as LockIcon,
  PanelRight,
  PanelRightClose,
  PenTool,
  ShieldCheck as ShieldIcon,
  Stamp,
  Unlock as UnlockIcon,
} from 'lucide-react';
import { formatBytes } from '../../../utils/image';
import { EditorSidebar, EditorSidebarHeader } from '../../../components/Workspace/EditorChrome';
import type { PageItem } from './PageOrganizer';
import { getDefaultPageZoom } from '../pdfPageDisplay';
import type { PdfFileInfo } from './LivePdfPreview';
import { PdfSinglePageStage } from './PdfSinglePageStage';
import SlideCommit from '../../../components/SlideCommit';
import ScrubField from '../../../components/ScrubField';
import GlideSelect from '../../../components/GlideSelect';

export interface PdfSingleConfiguratorProps {
  singleFile: PdfFileInfo;
  activeTool: string;
  onSelectTool: (tool: string) => void;
  pagesList: PageItem[];
  onPeekPage?: (index: number) => void;
  onReset: () => void;
  onRunAction: () => void;
  actionLabel?: string;
  toolSelector?: React.ReactNode;

  stampPreset: string;
  setStampPreset: (preset: any) => void;
  stampPosition: 'bottom-right' | 'bottom-left' | 'top-right' | 'center';
  setStampPosition: (pos: 'bottom-right' | 'bottom-left' | 'top-right' | 'center') => void;
  stampTargetPages: 'last-page' | 'first-page' | 'all-pages';
  setStampTargetPages: (target: 'last-page' | 'first-page' | 'all-pages') => void;
  pageNumberPosition: 'top' | 'bottom';
  setPageNumberPosition: (pos: 'top' | 'bottom') => void;
  cropMarginsPct: number;
  setCropMarginsPct: (pct: number) => void;
  signatureText: string;
  setSignatureText: (text: string) => void;
  signaturePos: 'bottom-right' | 'bottom-left' | 'top-right' | 'center';
  setSignaturePos: (pos: 'bottom-right' | 'bottom-left' | 'top-right' | 'center') => void;
  signatureColor: 'blue' | 'black' | 'red';
  setSignatureColor: (color: 'blue' | 'black' | 'red') => void;
  signatureTargetPages: 'last-page' | 'first-page' | 'all-pages';
  setSignatureTargetPages: (target: 'last-page' | 'first-page' | 'all-pages') => void;
  pdfExportMode: 'png' | 'jpg' | 'markdown';
  pdfTextLayerStatus: 'checking' | 'available' | 'unavailable';
  setPdfExportMode: (mode: 'png' | 'jpg' | 'markdown') => void;
  flattenMode: 'complete' | 'forms';
  setFlattenMode: (mode: 'complete' | 'forms') => void;
  flattenQuality: 'standard' | 'high' | 'print';
  setFlattenQuality: (q: 'standard' | 'high' | 'print') => void;
  redactMode: 'redact' | 'text' | 'image';
  setRedactMode: (mode: 'redact' | 'text' | 'image') => void;
  redactTextContent: string;
  setRedactTextContent: (text: string) => void;
  pageRangeText: string;
  setPageRangeText: (range: string) => void;
  selectedPagesInSplit: number[];
  togglePageInSplitRange: (pNum: number) => void;
  setSplitPreset: (preset: 'all' | 'none' | 'odd' | 'even') => void;
  watermarkText: string;
  setWatermarkText: (text: string) => void;
  watermarkPos: 'diagonal' | 'header' | 'footer' | 'pattern';
  setWatermarkPos: (pos: 'diagonal' | 'header' | 'footer' | 'pattern') => void;
  watermarkColor: 'red' | 'blue' | 'black' | 'gray';
  setWatermarkColor: (color: 'red' | 'blue' | 'black' | 'gray') => void;
  watermarkOpacity: number;
  setWatermarkOpacity: (opacity: number) => void;
  securityPassword: string;
  setSecurityPassword: (password: string) => void;
  showPassword: boolean;
  setShowPassword: (show: boolean) => void;
  pdfIsEncrypted: boolean;
}

export const PdfSingleConfigurator: React.FC<PdfSingleConfiguratorProps> = ({
  singleFile,
  activeTool,
  onSelectTool,
  pagesList,
  onReset,
  onRunAction,
  actionLabel,
  stampPreset,
  setStampPreset,
  stampPosition,
  setStampPosition,
  stampTargetPages,
  setStampTargetPages,
  pageNumberPosition,
  setPageNumberPosition,
  cropMarginsPct,
  setCropMarginsPct,
  signatureText,
  setSignatureText,
  signaturePos,
  setSignaturePos,
  signatureColor,
  setSignatureColor,
  signatureTargetPages,
  setSignatureTargetPages,
  pdfExportMode,
  pdfTextLayerStatus,
  setPdfExportMode,
  flattenQuality,
  setFlattenQuality,
  redactMode,
  setRedactMode,
  redactTextContent,
  setRedactTextContent,
  pageRangeText,
  setPageRangeText,
  selectedPagesInSplit,
  togglePageInSplitRange,
  setSplitPreset,
  watermarkText,
  setWatermarkText,
  watermarkPos,
  setWatermarkPos,
  watermarkColor,
  setWatermarkColor,
  watermarkOpacity,
  setWatermarkOpacity,
  securityPassword,
  setSecurityPassword,
  showPassword,
  setShowPassword,
  pdfIsEncrypted,
}) => {
  const [currentPageIndex, setCurrentPageIndex] = useState(0);
  const [isRightPanelCollapsed, setIsRightPanelCollapsed] = useState(false);
  const [zoom, setZoom] = useState(50);

  useEffect(() => {
    setZoom(50);
  }, [singleFile.file]);

  useEffect(() => {
    const firstPage = pagesList[0];
    if (!firstPage?.width || !firstPage.height) return;
    setZoom(getDefaultPageZoom(firstPage));
  }, [pagesList]);

  useEffect(() => {
    setCurrentPageIndex(prev => Math.max(0, Math.min(prev, Math.max(0, singleFile.pageCount - 1))));
  }, [singleFile.pageCount]);

  const activePage = pagesList[currentPageIndex] ?? pagesList[0];
  const currentPageThumbnail = activePage?.thumbnailUrl;
  const isUnlockUnavailable = activeTool === 'pdf-unlock' && !pdfIsEncrypted;
  const isProtectUnavailable = activeTool === 'pdf-protect' && !securityPassword.trim();
  const showRightPagesPanel = activeTool === 'pdf-split';

  const getActionLabel = () => {
    if (actionLabel) return actionLabel;
    if (activeTool === 'pdf-protect') return 'Lock PDF';
    if (activeTool === 'pdf-unlock') return 'Unlock PDF';
    if (activeTool.startsWith('pdf-flatten')) return 'Flatten PDF';
    if (activeTool === 'pdf-ocr') return 'Make Searchable';
    if (activeTool === 'pdf-split') return 'Split PDF';
    if (activeTool === 'pdf-watermark') return 'Apply Watermark';
    if (activeTool === 'pdf-page-numbers') return 'Add Numbers';
    if (activeTool === 'pdf-crop-tool') return 'Crop PDF';
    if (activeTool === 'pdf-stamps') return 'Apply Stamp';
    if (activeTool === 'pdf-sign') return 'Sign PDF';
    if (activeTool === 'pdf-to-image') return 'Export Pages';
    return 'Export PDF';
  };

  return (
    <section
      className={`pdf-organizer ${
        !showRightPagesPanel
          ? 'pdf-organizer--single-stage'
          : isRightPanelCollapsed
            ? 'is-page-panel-collapsed'
            : ''
      }`}
      aria-label="PDF tool configuration workspace"
    >
      {/* Unified Top Ribbon Toolbar Strip (No Left Settings Sidebar) */}
      <div className="workspace-shell__ribbon-shelf pdf-organizer__ribbon-shelf" role="toolbar" aria-label="PDF tool options ribbon">
        <div className="ribbon-toolbar-strip">
          <div className="ribbon-toolbar-row">
            {/* ── SPLIT PDF CONTROLS ── */}
            {activeTool === 'pdf-split' && (
              <>
                <div className="ribbon-group">
                  <span className="ribbon-group__label">Select</span>
                  {(['all', 'none', 'odd', 'even'] as const).map(preset => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setSplitPreset(preset)}
                      className="ribbon-action-btn capitalize"
                    >
                      <span>{preset}</span>
                    </button>
                  ))}
                </div>
                <span className="ribbon-divider" aria-hidden="true" />
                <div className="ribbon-group">
                  <span className="ribbon-group__label">Page Range</span>
                  <input
                    type="text"
                    value={pageRangeText}
                    onChange={e => setPageRangeText(e.target.value)}
                    placeholder="e.g. 1-2, 5, 8-10"
                    aria-label="Pages to split"
                    className="h-7 px-2.5 w-44 font-mono text-xs bg-[#151615] border border-[var(--hw-border)] text-white"
                  />
                  <span className="font-mono text-[11px] text-zinc-400">
                    {selectedPagesInSplit.length} of {pagesList.length} selected
                  </span>
                </div>
              </>
            )}

            {/* ── STAMP & SIGN CONTROLS ── */}
            {['pdf-watermark', 'pdf-sign', 'pdf-stamps'].includes(activeTool) && (
              <>
                <div className="ribbon-group" role="navigation" aria-label="PDF stamp and signature tools">
                  <span className="ribbon-group__label">Mode</span>
                  <button
                    type="button"
                    onClick={() => onSelectTool('pdf-watermark')}
                    aria-pressed={activeTool === 'pdf-watermark'}
                    className={`ribbon-action-btn ${activeTool === 'pdf-watermark' ? 'is-active' : ''}`}
                  >
                    <Droplets className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Watermark</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectTool('pdf-sign')}
                    aria-pressed={activeTool === 'pdf-sign'}
                    className={`ribbon-action-btn ${activeTool === 'pdf-sign' ? 'is-active' : ''}`}
                  >
                    <PenTool className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Sign</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectTool('pdf-stamps')}
                    aria-pressed={activeTool === 'pdf-stamps'}
                    className={`ribbon-action-btn ${activeTool === 'pdf-stamps' ? 'is-active' : ''}`}
                  >
                    <Stamp className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Stamp</span>
                  </button>
                </div>

                <span className="ribbon-divider" aria-hidden="true" />

                {activeTool === 'pdf-watermark' && (
                  <div className="ribbon-group">
                    <span className="ribbon-group__label">Watermark</span>
                    <input
                      type="text"
                      value={watermarkText}
                      onChange={e => setWatermarkText(e.target.value)}
                      placeholder="CONFIDENTIAL"
                      aria-label="Watermark text"
                      className="h-7 px-2 w-36 font-mono text-xs bg-[#151615] border border-[var(--hw-border)] text-white"
                    />
                    <GlideSelect
                      value={watermarkPos}
                      ariaLabel="Watermark position"
                      onChange={val => val && setWatermarkPos(val as typeof watermarkPos)}
                      options={[
                        { value: 'diagonal', label: 'Diagonal 45°' },
                        { value: 'pattern', label: 'Tiled Pattern' },
                        { value: 'header', label: 'Top Header' },
                        { value: 'footer', label: 'Bottom Footer' },
                      ]}
                      surfaceColor="#151615"
                      highlightColor="#242624"
                      accentColor="#ececed"
                      textColor="#ececed"
                      size="sm"
                      radius={0}
                      menuWidth={148}
                      className="font-mono text-xs"
                    />
                    <GlideSelect
                      value={watermarkColor}
                      ariaLabel="Watermark color"
                      onChange={val => val && setWatermarkColor(val as typeof watermarkColor)}
                      options={[
                        { value: 'red', label: 'Crimson Red' },
                        { value: 'blue', label: 'Royal Blue' },
                        { value: 'black', label: 'Deep Charcoal' },
                        { value: 'gray', label: 'Neutral Gray' },
                      ]}
                      surfaceColor="#151615"
                      highlightColor="#242624"
                      accentColor="#ececed"
                      textColor="#ececed"
                      size="sm"
                      radius={0}
                      menuWidth={142}
                      className="font-mono text-xs"
                    />
                    <ScrubField
                      label="Opacity"
                      value={Math.round(watermarkOpacity * 100)}
                      min={10}
                      max={90}
                      step={5}
                      suffix="%"
                      size="sm"
                      accent="#ececed"
                      chipColor="#151615"
                      onChange={v => setWatermarkOpacity(Math.round(v) / 100)}
                      className="font-mono text-xs"
                    />
                  </div>
                )}

                {activeTool === 'pdf-sign' && (
                  <div className="ribbon-group">
                    <span className="ribbon-group__label">Signature</span>
                    <input
                      type="text"
                      value={signatureText}
                      onChange={e => setSignatureText(e.target.value)}
                      placeholder="Authorized Signature"
                      aria-label="Signature text"
                      className="h-7 px-2 w-40 font-mono text-xs bg-[#151615] border border-[var(--hw-border)] text-white"
                    />
                    <GlideSelect
                      value={signaturePos}
                      ariaLabel="Signature position"
                      onChange={val => val && setSignaturePos(val as typeof signaturePos)}
                      options={[
                        { value: 'bottom-right', label: 'Bottom Right' },
                        { value: 'bottom-left', label: 'Bottom Left' },
                        { value: 'top-right', label: 'Top Right' },
                        { value: 'center', label: 'Center' },
                      ]}
                      surfaceColor="#151615"
                      highlightColor="#242624"
                      accentColor="#ececed"
                      textColor="#ececed"
                      size="sm"
                      radius={0}
                      menuWidth={136}
                      className="font-mono text-xs"
                    />
                    <GlideSelect
                      value={signatureColor}
                      ariaLabel="Signature ink color"
                      onChange={val => val && setSignatureColor(val as typeof signatureColor)}
                      options={[
                        { value: 'blue', label: 'Ink Blue' },
                        { value: 'black', label: 'Deep Black' },
                        { value: 'red', label: 'Red' },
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
                      value={signatureTargetPages}
                      ariaLabel="Signature target pages"
                      onChange={val => val && setSignatureTargetPages(val as typeof signatureTargetPages)}
                      options={[
                        { value: 'last-page', label: 'Last Page' },
                        { value: 'first-page', label: 'First Page' },
                        { value: 'all-pages', label: 'All Pages' },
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
                  </div>
                )}

                {activeTool === 'pdf-stamps' && (
                  <div className="ribbon-group">
                    <span className="ribbon-group__label">Stamp</span>
                    <GlideSelect
                      value={stampPreset}
                      ariaLabel="Stamp preset"
                      onChange={val => val && setStampPreset(val)}
                      options={[
                        { value: 'APPROVED', label: 'APPROVED' },
                        { value: 'CONFIDENTIAL', label: 'CONFIDENTIAL' },
                        { value: 'FINAL DRAFT', label: 'FINAL DRAFT' },
                        { value: 'EXPIRED', label: 'EXPIRED' },
                        { value: 'PAID', label: 'PAID' },
                        { value: 'CANCELLED', label: 'CANCELLED' },
                      ]}
                      surfaceColor="#151615"
                      highlightColor="#242624"
                      accentColor="#ececed"
                      textColor="#ececed"
                      size="sm"
                      radius={0}
                      menuWidth={146}
                      className="font-mono text-xs"
                    />
                    <GlideSelect
                      value={stampPosition}
                      ariaLabel="Stamp position"
                      onChange={val => val && setStampPosition(val as typeof stampPosition)}
                      options={[
                        { value: 'bottom-right', label: 'Bottom Right' },
                        { value: 'bottom-left', label: 'Bottom Left' },
                        { value: 'top-right', label: 'Top Right' },
                        { value: 'center', label: 'Center' },
                      ]}
                      surfaceColor="#151615"
                      highlightColor="#242624"
                      accentColor="#ececed"
                      textColor="#ececed"
                      size="sm"
                      radius={0}
                      menuWidth={136}
                      className="font-mono text-xs"
                    />
                    <GlideSelect
                      value={stampTargetPages}
                      ariaLabel="Stamp target pages"
                      onChange={val => val && setStampTargetPages(val as typeof stampTargetPages)}
                      options={[
                        { value: 'last-page', label: 'Last Page' },
                        { value: 'first-page', label: 'First Page' },
                        { value: 'all-pages', label: 'All Pages' },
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
                  </div>
                )}
              </>
            )}

            {/* ── SECURITY CONTROLS (Lock / Unlock / Flatten / OCR) ── */}
            {['pdf-protect', 'pdf-unlock', 'pdf-flatten', 'pdf-flatten-forms', 'pdf-flatten-entire', 'pdf-ocr'].includes(activeTool) && (
              <>
                <div className="ribbon-group" role="navigation" aria-label="PDF security actions">
                  <span className="ribbon-group__label">Security</span>
                  <button
                    type="button"
                    onClick={() => onSelectTool('pdf-protect')}
                    aria-pressed={activeTool === 'pdf-protect'}
                    className={`ribbon-action-btn ${activeTool === 'pdf-protect' ? 'is-active' : ''}`}
                  >
                    <LockIcon className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Lock</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectTool('pdf-unlock')}
                    disabled={!pdfIsEncrypted}
                    aria-pressed={activeTool === 'pdf-unlock'}
                    title={pdfIsEncrypted ? 'Remove password protection' : 'This PDF is already unlocked'}
                    className={`ribbon-action-btn ${activeTool === 'pdf-unlock' ? 'is-active' : ''}`}
                  >
                    <UnlockIcon className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Unlock</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectTool('pdf-flatten-entire')}
                    aria-pressed={activeTool.startsWith('pdf-flatten')}
                    className={`ribbon-action-btn ${activeTool.startsWith('pdf-flatten') ? 'is-active' : ''}`}
                  >
                    <ShieldIcon className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Flatten</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectTool('pdf-ocr')}
                    aria-pressed={activeTool === 'pdf-ocr'}
                    className={`ribbon-action-btn ${activeTool === 'pdf-ocr' ? 'is-active' : ''}`}
                  >
                    <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>OCR</span>
                  </button>
                </div>

                <span className="ribbon-divider" aria-hidden="true" />

                {activeTool === 'pdf-protect' && (
                  <div className="ribbon-group">
                    <span className="ribbon-group__label">Password</span>
                    <div className="relative flex items-center">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={securityPassword}
                        onChange={e => setSecurityPassword(e.target.value)}
                        placeholder="Enter password to encrypt"
                        aria-label="Set PDF password"
                        className="h-7 px-2.5 pr-8 w-52 font-mono text-xs bg-[#151615] border border-[var(--hw-border)] text-white"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-1.5 text-zinc-400 hover:text-white cursor-pointer p-0.5"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeSlashIcon className="w-3.5 h-3.5" /> : <EyeIcon className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                )}

                {activeTool.startsWith('pdf-flatten') && (
                  <div className="ribbon-group">
                    <span className="ribbon-group__label">Quality</span>
                    <GlideSelect
                      value={flattenQuality}
                      ariaLabel="Flatten quality"
                      onChange={value => value && setFlattenQuality(value as typeof flattenQuality)}
                      options={[
                        { value: 'standard', label: 'Standard · 150 DPI' },
                        { value: 'high', label: 'High · 300 DPI' },
                        { value: 'print', label: 'Print · 600 DPI' },
                      ]}
                      surfaceColor="#151615"
                      highlightColor="#242624"
                      accentColor="#ececed"
                      textColor="#ececed"
                      size="sm"
                      radius={0}
                      menuWidth={172}
                      className="font-mono text-xs"
                    />
                  </div>
                )}

                {activeTool === 'pdf-ocr' && (
                  <span className="font-mono text-[11px] text-zinc-400">
                    Adds searchable English text layer locally while keeping each page visually unchanged.
                  </span>
                )}

                {activeTool === 'pdf-unlock' && (
                  <span className="font-mono text-[11px] text-zinc-400">
                    {pdfIsEncrypted ? 'Strips encryption and exports an unlocked PDF copy.' : 'This PDF is already unlocked.'}
                  </span>
                )}
              </>
            )}

            {/* ── CONVERT -> EXPORT PDF CONTROLS ── */}
            {activeTool === 'pdf-to-image' && (
              <>
                <div className="ribbon-group" role="navigation" aria-label="PDF conversion mode">
                  <span className="ribbon-group__label">Convert</span>
                  <button
                    type="button"
                    className="ribbon-action-btn is-active"
                    onClick={() => onSelectTool('pdf-to-image')}
                  >
                    <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Export PDF</span>
                  </button>
                  <button
                    type="button"
                    className="ribbon-action-btn"
                    onClick={() => onSelectTool('pdf-jpg-to-pdf')}
                  >
                    <Images className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Img → PDF</span>
                  </button>
                </div>

                <span className="ribbon-divider" aria-hidden="true" />

                <div className="ribbon-group">
                  <span className="ribbon-group__label">Format</span>
                  <button
                    type="button"
                    onClick={() => setPdfExportMode('png')}
                    aria-pressed={pdfExportMode === 'png'}
                    className={`ribbon-action-btn ${pdfExportMode === 'png' ? 'is-active' : ''}`}
                  >
                    <span>PNG (300 DPI)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPdfExportMode('jpg')}
                    aria-pressed={pdfExportMode === 'jpg'}
                    className={`ribbon-action-btn ${pdfExportMode === 'jpg' ? 'is-active' : ''}`}
                  >
                    <span>JPG (300 DPI)</span>
                  </button>
                  <button
                    type="button"
                    disabled={pdfTextLayerStatus !== 'available'}
                    onClick={() => setPdfExportMode('markdown')}
                    aria-pressed={pdfExportMode === 'markdown'}
                    title={
                      pdfTextLayerStatus === 'checking'
                        ? 'Checking for selectable text…'
                        : pdfTextLayerStatus === 'unavailable'
                          ? 'No selectable text detected. Run OCR first.'
                          : 'Export structured text as Markdown'
                    }
                    className={`ribbon-action-btn ${pdfExportMode === 'markdown' ? 'is-active' : ''}`}
                  >
                    <span>{pdfTextLayerStatus === 'checking' ? 'Markdown…' : 'Markdown'}</span>
                  </button>
                </div>
              </>
            )}

            {/* ── PAGE NUMBERS / CROP / REDACT STANDALONE FALLBACKS ── */}
            {activeTool === 'pdf-page-numbers' && (
              <div className="ribbon-group">
                <span className="ribbon-group__label">Position</span>
                <button
                  type="button"
                  onClick={() => setPageNumberPosition('bottom')}
                  aria-pressed={pageNumberPosition === 'bottom'}
                  className={`ribbon-action-btn ${pageNumberPosition === 'bottom' ? 'is-active' : ''}`}
                >
                  <Hash className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Bottom Footer</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPageNumberPosition('top')}
                  aria-pressed={pageNumberPosition === 'top'}
                  className={`ribbon-action-btn ${pageNumberPosition === 'top' ? 'is-active' : ''}`}
                >
                  <Hash className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Top Header</span>
                </button>
              </div>
            )}

            {activeTool === 'pdf-crop-tool' && (
              <div className="ribbon-group">
                <span className="ribbon-group__label">Crop</span>
                <Crop className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
                <ScrubField
                  label="Margin"
                  value={cropMarginsPct}
                  min={5}
                  max={30}
                  step={1}
                  suffix="%"
                  size="sm"
                  accent="#ececed"
                  chipColor="#151615"
                  onChange={v => setCropMarginsPct(Math.round(v))}
                />
              </div>
            )}

            {activeTool === 'pdf-redact' && (
              <div className="ribbon-group">
                <span className="ribbon-group__label">Mode</span>
                <button
                  type="button"
                  onClick={() => setRedactMode('redact')}
                  aria-pressed={redactMode === 'redact'}
                  className={`ribbon-action-btn ${redactMode === 'redact' ? 'is-active' : ''}`}
                >
                  <span>Blackout</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRedactMode('text')}
                  aria-pressed={redactMode === 'text'}
                  className={`ribbon-action-btn ${redactMode === 'text' ? 'is-active' : ''}`}
                >
                  <span>Text Overlay</span>
                </button>
                {redactMode === 'text' && (
                  <input
                    type="text"
                    value={redactTextContent}
                    onChange={e => setRedactTextContent(e.target.value)}
                    aria-label="Redaction overlay text"
                    className="h-7 px-2 w-36 font-mono text-xs bg-[#151615] border border-[var(--hw-border)] text-white"
                  />
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main Single-Page Stage + Optional Right-Side Split Square Sequence */}
      <div className="pdf-organizer__workspace">
        <PdfSinglePageStage
          file={singleFile.file}
          pageNumber={(activePage?.originalIndex ?? currentPageIndex) + 1}
          displayPageNumber={currentPageIndex + 1}
          totalPages={singleFile.pageCount}
          thumbnailUrl={currentPageThumbnail}
          rotation={activePage?.rotation ?? 0}
          zoom={zoom}
          onZoomChange={setZoom}
          onPreviousPage={() => setCurrentPageIndex(prev => Math.max(0, prev - 1))}
          onNextPage={() => setCurrentPageIndex(prev => Math.min(singleFile.pageCount - 1, prev + 1))}
          canPreviousPage={currentPageIndex > 0}
          canNextPage={currentPageIndex < singleFile.pageCount - 1}
          lockedTitle={pdfIsEncrypted ? 'Preview locked' : undefined}
          lockedDescription="This PDF is password-encrypted. Click Export after confirming unlock."
          overlays={
            <>
              {activeTool === 'pdf-crop-tool' && cropMarginsPct > 0 && (
                <i className="pdf-organizer__crop-preview" style={{ inset: `${cropMarginsPct}%` }} aria-hidden="true" />
              )}

              {activeTool === 'pdf-page-numbers' && (
                <b className={`pdf-organizer__number-preview is-${pageNumberPosition}`}>
                  Page {currentPageIndex + 1} of {singleFile.pageCount}
                </b>
              )}

              {activeTool === 'pdf-watermark' && watermarkPos === 'pattern' && (
                <div className="absolute inset-0 grid grid-cols-2 gap-3 p-3 pointer-events-none items-center justify-center overflow-hidden">
                  {Array.from({ length: 6 }).map((_, i) => (
                    <span
                      key={i}
                      className="font-black tracking-widest text-center truncate max-w-[90%] drop-shadow-sm select-none"
                      style={{
                        transform: 'rotate(-30deg)',
                        opacity: watermarkOpacity * 0.7,
                        fontSize: 'clamp(0.6rem, 1.5vw, 1.2rem)',
                        color:
                          watermarkColor === 'red'
                            ? '#ef4444'
                            : watermarkColor === 'blue'
                              ? '#3b82f6'
                              : watermarkColor === 'black'
                                ? '#000000'
                                : '#4b5563',
                      }}
                    >
                      {watermarkText || 'WATERMARK'}
                    </span>
                  ))}
                </div>
              )}

              {activeTool === 'pdf-watermark' && watermarkPos !== 'pattern' && (
                <div
                  className={`absolute inset-0 flex items-center justify-center pointer-events-none p-4 ${
                    watermarkPos === 'header' ? '!items-start pt-6' : watermarkPos === 'footer' ? '!items-end pb-6' : ''
                  }`}
                >
                  <span
                    className="font-black tracking-widest text-center truncate max-w-[95%] drop-shadow-md transition-all duration-200"
                    style={{
                      transform: watermarkPos === 'diagonal' ? 'rotate(-30deg)' : 'none',
                      opacity: watermarkOpacity,
                      fontSize: watermarkPos === 'diagonal' ? 'clamp(1rem, 2.8vw, 2.5rem)' : 'clamp(0.75rem, 1.8vw, 1.5rem)',
                      color:
                        watermarkColor === 'red'
                          ? '#ef4444'
                          : watermarkColor === 'blue'
                            ? '#3b82f6'
                            : watermarkColor === 'black'
                              ? '#000000'
                              : '#4b5563',
                    }}
                  >
                    {watermarkText || 'WATERMARK'}
                  </span>
                </div>
              )}

              {activeTool === 'pdf-stamps' && (
                <div
                  className={`absolute z-10 transition-all duration-300 pointer-events-none ${
                    stampPosition === 'bottom-left'
                      ? 'bottom-4 left-4'
                      : stampPosition === 'top-right'
                        ? 'top-4 right-4'
                        : stampPosition === 'center'
                          ? 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2'
                          : 'bottom-4 right-4'
                  }`}
                >
                  <div
                    className={`px-3 py-1.5 border-2 font-mono font-black text-xs tracking-wider bg-white/95 shadow-xl ${
                      stampPreset === 'CONFIDENTIAL' || stampPreset === 'CANCELLED'
                        ? 'border-rose-600 text-rose-600'
                        : stampPreset === 'EXPIRED'
                          ? 'border-amber-600 text-amber-600'
                          : 'border-zinc-900 text-zinc-900'
                    }`}
                  >
                    {stampPreset || 'APPROVED'}
                  </div>
                </div>
              )}

              {activeTool === 'pdf-sign' && (
                <div
                  className={`absolute p-3 flex flex-col pointer-events-none z-10 ${
                    signaturePos === 'bottom-right'
                      ? 'bottom-3 right-3 items-end'
                      : signaturePos === 'bottom-left'
                        ? 'bottom-3 left-3 items-start'
                        : signaturePos === 'top-right'
                          ? 'top-3 right-3 items-end'
                          : 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 items-center'
                  }`}
                >
                  <div className="bg-white/95 border border-zinc-300 px-3 py-2 shadow-lg flex flex-col items-center">
                    <span
                      className="font-serif italic font-bold text-sm tracking-wide"
                      style={{
                        color: signatureColor === 'blue' ? '#1e3a8a' : signatureColor === 'red' ? '#991b1b' : '#000000',
                      }}
                    >
                      {signatureText || 'Authorized Signature'}
                    </span>
                    <span className="text-[8px] text-zinc-600 font-mono mt-0.5">
                      Verified: {new Date().toLocaleDateString()}
                    </span>
                  </div>
                </div>
              )}

              {activeTool === 'pdf-redact' &&
                (redactMode === 'redact' ? (
                  <div className="absolute inset-x-8 top-1/3 h-10 bg-black text-white font-mono text-xs font-bold flex items-center justify-center border border-zinc-800 shadow-2xl z-10 pointer-events-none">
                    [REDACTED]
                  </div>
                ) : (
                  <div className="absolute inset-x-8 top-1/2 -translate-y-1/2 p-2 bg-white/90 border border-zinc-400 text-zinc-900 font-mono text-xs font-bold text-center z-10 shadow-lg pointer-events-none">
                    {redactTextContent || 'Sample Overlay'}
                  </div>
                ))}
            </>
          }
        />

        {/* Right-Side Square Sequence Picker for Split PDF */}
        {showRightPagesPanel && (
          <EditorSidebar className="pdf-organizer__pages" aria-label="Split pages panel">
            <EditorSidebarHeader className="pdf-organizer__pages-heading">
              <div className="pdf-sidebar-heading-row">
                <strong>Split pages</strong>
                <small className="pdf-sidebar-page-badge">
                  {selectedPagesInSplit.length} of {pagesList.length}
                </small>
              </div>
              <button
                type="button"
                onClick={() => setIsRightPanelCollapsed(prev => !prev)}
                title={isRightPanelCollapsed ? 'Expand page panel' : 'Collapse page panel'}
                aria-label={isRightPanelCollapsed ? 'Expand page panel' : 'Collapse page panel'}
              >
                {isRightPanelCollapsed ? <PanelRight aria-hidden="true" /> : <PanelRightClose aria-hidden="true" />}
              </button>
            </EditorSidebarHeader>

            <div className="pdf-split-page-grid workbench-scroll-region" role="list">
              {pagesList.map((item, idx) => {
                const pNum = idx + 1;
                const isSelected = selectedPagesInSplit.includes(pNum);
                const isFocused = currentPageIndex === idx;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      togglePageInSplitRange(pNum);
                      setCurrentPageIndex(idx);
                    }}
                    aria-pressed={isSelected}
                    aria-label={`${isSelected ? 'Remove' : 'Add'} page ${pNum} ${isSelected ? 'from' : 'to'} the split PDF`}
                    className={`pdf-split-page-tile ${isSelected ? 'is-selected' : ''} ${
                      isFocused ? 'ring-1 ring-white/40' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <span className="font-mono text-[11px] font-bold">{pNum}</span>
                      <span
                        className={`w-4 h-4 flex items-center justify-center border ${
                          isSelected ? 'bg-[#2ce583] border-[#2ce583] text-[#151615]' : 'border-[var(--hw-border)] text-transparent'
                        }`}
                      >
                        <Check className="w-2.5 h-2.5" aria-hidden="true" />
                      </span>
                    </div>
                    <div className="pdf-split-page-tile__paper pointer-events-none select-none">
                      {item.thumbnailUrl ? (
                        <img
                          src={item.thumbnailUrl}
                          alt={`Page ${pNum}`}
                          draggable={false}
                          style={{ transform: item.rotation ? `rotate(${item.rotation}deg)` : undefined }}
                        />
                      ) : (
                        <FileText className="w-4 h-4 text-zinc-500" aria-hidden="true" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </EditorSidebar>
        )}
      </div>

      <footer className="workspace-bottom-strip">
        <div className="flex items-center gap-3 font-mono text-[11px] text-zinc-400">
          <span className="inline-flex items-center gap-2 text-zinc-200">
            <i
              className={`w-1.5 h-1.5 ${
                isUnlockUnavailable || isProtectUnavailable || (pdfIsEncrypted && activeTool !== 'pdf-unlock')
                  ? 'bg-[#f5b82e]'
                  : 'bg-[#2ce583]'
              } inline-block`}
              aria-hidden="true"
            />
            Page {currentPageIndex + 1} of {singleFile.pageCount}
          </span>
          <span className="hidden sm:inline text-zinc-600">|</span>
          <span className="hidden sm:inline truncate max-w-[20rem]">{singleFile.file.name}</span>
          <span className="hidden md:inline text-zinc-500">· {formatBytes(singleFile.file.size)}</span>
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
            label={getActionLabel()}
            doneLabel="Exporting..."
            disabled={isUnlockUnavailable || isProtectUnavailable || (pdfIsEncrypted && activeTool !== 'pdf-unlock')}
            onConfirm={onRunAction}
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
