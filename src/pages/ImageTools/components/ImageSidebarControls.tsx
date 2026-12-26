import React from 'react';
import { Input } from '../../../components/ui/input';
import { CompressionPresetSelector } from '../../../components/Common/CompressionPresetSelector';
import type { CompressionPreset } from '../../../utils/batch';
import { GOVT_ID_PRESETS, type FileSettings, type ImageTabId } from '../imageToolsConfig';
import { detectDocumentContours } from '../../../utils/imageContours';
import { detectFacesInImage, type BlurRegion } from '../../../utils/faceDetection';
import GlideSelect from '../../../components/GlideSelect';
import ScrubField from '../../../components/ScrubField';
import SquishSwitch from '../../../components/SquishSwitch';
import { ColorPopoverButton } from '../../../components/Workspace/ColorPopoverButton';
import WarmTooltip, { WarmTooltipGroup } from '../../../components/WarmTooltip';
import HoldButton from '../../../components/HoldButton';
import { notifyExportSuccess } from '../../../components/Common/ExportToastHost';
import type {
  PdfCanvasObjectSummary,
  PdfCanvasTool,
  PdfStyleDefaults,
} from '../../PdfTools/components/FabricPdfLayer';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Bold,
  Circle,
  FlipHorizontal,
  FlipVertical,
  Highlighter,
  ImagePlus,
  Italic,
  List,
  ListOrdered,
  Minus,
  MousePointer,
  RotateCcw,
  RotateCw,
  Crop,
  Scan,
  Grid,
  Lock,
  Square,
  Strikethrough,
  Trash2,
  Type,
  Underline,
  Unlock,
  ShieldAlert,
  Plus,
} from 'lucide-react';

export interface ImageSidebarControlsProps {
  activeTab: ImageTabId;
  activeFile: File | null;
  activeSettings: FileSettings | null;
  compressionPreset: CompressionPreset;
  applyCompressionPreset: (preset: CompressionPreset) => void;
  removeMetadata: boolean;
  setRemoveMetadata: (val: boolean) => void;
  updateSetting: <K extends keyof FileSettings>(key: K, val: FileSettings[K]) => void;
  handleWidthChange: (val: string) => void;
  handleHeightChange: (val: string) => void;
  imageRef: React.RefObject<HTMLImageElement | null>;
  setCropLeftPct: (val: number) => void;
  setCropTopPct: (val: number) => void;
  setCropWidthPct: (val: number) => void;
  setCropHeightPct: (val: number) => void;
  setCropApplied: (val: boolean) => void;
  setCropAspect: (val: string) => void;
  measureImage: () => void;
  displayGrid: boolean;
  setDisplayGrid: (val: boolean) => void;
  cropMode: boolean;
  setCropMode: (val: boolean) => void;
  applyImmediateCrop: () => void;
  revertImmediateCrop: () => void;
  pdfFilter: 'original' | 'smart-scan' | 'whiteboard' | 'bw' | 'vibrant';
  setPdfFilter: (value: 'original' | 'smart-scan' | 'whiteboard' | 'bw' | 'vibrant') => void;
  pdfOrientation: 'auto' | 'portrait' | 'landscape';
  setPdfOrientation: (value: 'auto' | 'portrait' | 'landscape') => void;
  pdfPageSize: 'fit' | 'a4' | 'letter';
  setPdfPageSize: (value: 'fit' | 'a4' | 'letter') => void;
  pdfMargin: 'none' | 'small' | 'big';
  setPdfMargin: (value: 'none' | 'small' | 'big') => void;
  canvasTool: PdfCanvasTool;
  setCanvasTool: (tool: PdfCanvasTool) => void;
  annotationDefaults: PdfStyleDefaults;
  updateAnnotationProp: (updates: Partial<PdfCanvasObjectSummary> & Partial<PdfStyleDefaults>) => void;
  selectedObject: PdfCanvasObjectSummary | null;
  canvasObjectCount: number;
  onAddText: () => void;
  onRequestOverlayImage: () => void;
  onToggleList: (style: 'bullet' | 'number') => void;
  onMoveSelectedLayer: (dir: 'up' | 'down') => void;
  onDeleteSelectedObject: () => void;
  onClearAllAnnotations: () => void;
}

export const ImageSidebarControls: React.FC<ImageSidebarControlsProps> = ({
  activeTab,
  activeFile: _activeFile,
  activeSettings,
  compressionPreset,
  applyCompressionPreset,
  removeMetadata,
  setRemoveMetadata,
  updateSetting,
  handleWidthChange,
  handleHeightChange,
  imageRef,
  setCropLeftPct,
  setCropTopPct,
  setCropWidthPct,
  setCropHeightPct,
  setCropApplied,
  setCropAspect: _setCropAspect,
  measureImage,
  displayGrid,
  setDisplayGrid,
  cropMode,
  setCropMode,
  applyImmediateCrop,
  revertImmediateCrop,
  pdfFilter, setPdfFilter, pdfOrientation, setPdfOrientation,
  pdfPageSize, setPdfPageSize, pdfMargin, setPdfMargin,
  canvasTool, setCanvasTool, annotationDefaults, updateAnnotationProp,
  selectedObject, canvasObjectCount, onAddText, onRequestOverlayImage,
  onToggleList, onMoveSelectedLayer, onDeleteSelectedObject, onClearAllAnnotations,
}) => {
  const quality = activeSettings?.quality ?? 80;
  const compressMethod = activeSettings?.compressMethod ?? 'auto';
  const dpi = activeSettings?.dpi ?? 150;
  const targetSize = activeSettings?.targetSize ?? '500';
  const targetUnit = activeSettings?.targetUnit ?? 'KB';
  const aspectRatioLocked = activeSettings?.aspectRatioLocked ?? true;
  const maxWidth = activeSettings?.maxWidth ?? '';
  const maxHeight = activeSettings?.maxHeight ?? '';
  const origWidth = activeSettings?.origWidth ?? 0;
  const origHeight = activeSettings?.origHeight ?? 0;
  const cropAspect = activeSettings?.cropAspect ?? 'none';
  const cropApplied = activeSettings?.cropApplied ?? false;
  const flipH = activeSettings?.flipH ?? false;
  const flipV = activeSettings?.flipV ?? false;
  const rotation = activeSettings?.rotation ?? 0;
  const format = activeSettings?.format ?? 'preserve';
  const grayscale = activeSettings?.grayscale ?? false;
  const blurRegions = activeSettings?.blurRegions ?? [];
  const [detectingFaces, setDetectingFaces] = React.useState(false);

  const activeStrokeColor = selectedObject?.strokeColor ?? annotationDefaults.strokeColor;
  const activeFillColor = selectedObject?.fillColor ?? annotationDefaults.fillColor;
  const activeStrokeWidth = selectedObject?.strokeWidth ?? annotationDefaults.strokeWidth;
  const activeOpacity = selectedObject?.opacity ?? annotationDefaults.opacity;
  const activeTextColor = selectedObject?.textColor ?? annotationDefaults.textColor;
  const activeFontSize = selectedObject?.fontSize ?? annotationDefaults.fontSize;
  const activeFontFamily = selectedObject?.fontFamily ?? annotationDefaults.fontFamily;
  const activeTextAlign = selectedObject?.textAlign ?? annotationDefaults.textAlign;
  const activeBold = selectedObject?.isBold ?? annotationDefaults.isBold;
  const activeItalic = selectedObject?.isItalic ?? annotationDefaults.isItalic;
  const activeUnderline = selectedObject?.isUnderline ?? Boolean(annotationDefaults.isUnderline);
  const activeStrikethrough = selectedObject?.isStrikethrough ?? Boolean(annotationDefaults.isStrikethrough);

  return (
    <WarmTooltipGroup delay={120} warmWindow={400}>
      <div className="ribbon-toolbar-strip">
        {/* ── COMPRESS TAB ── */}
        {activeTab === 'compress' && (
          <div className="ribbon-toolbar-row">
            <div className="ribbon-group">
              <span className="ribbon-group__label">Strength</span>
              <CompressionPresetSelector value={compressionPreset} onChange={applyCompressionPreset} compact />
            </div>

            <span className="ribbon-divider" />

            <div className="ribbon-group">
              <span className="ribbon-group__label">Method</span>
              <div className="w-40">
                <GlideSelect
                  value={compressMethod}
                  onChange={(v) => updateSetting('compressMethod', v as 'auto' | 'dpi' | 'target')}
                  options={[
                    { value: 'auto', label: 'Auto Quality', tag: 'Smart' },
                    { value: 'dpi', label: 'DPI Based', tag: 'Print' },
                    { value: 'target', label: 'Target Size', tag: 'KB/MB' },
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

            <span className="ribbon-divider" />

            {compressMethod === 'auto' ? (
              <div className="ribbon-group">
                <ScrubField
                  label="Quality"
                  suffix="%"
                  value={quality}
                  min={10}
                  max={100}
                  step={5}
                  size="sm"
                  accent="#ececed"
                  chipColor="#151615"
                  onChange={v => updateSetting('quality', Math.round(v))}
                  className="font-mono text-xs"
                />
              </div>
            ) : compressMethod === 'dpi' ? (
              <div className="ribbon-group">
                <span className="ribbon-group__label">DPI</span>
                <div className="flex items-center gap-1">
                  {[72, 96, 150, 200, 300].map(presetDpi => (
                    <button
                      key={presetDpi}
                      type="button"
                      onClick={() => updateSetting('dpi', presetDpi)}
                      className={`h-7 px-2 text-[11px] font-mono font-bold border transition-colors cursor-pointer ${
                        dpi === presetDpi
                          ? 'bg-white text-zinc-950 border-white'
                          : 'bg-[#151615] text-zinc-400 border-[var(--hw-border)] hover:text-white'
                      }`}
                    >
                      {presetDpi}
                    </button>
                  ))}
                </div>
                <span className="ribbon-divider" />
                <ScrubField
                  label="Quality"
                  suffix="%"
                  value={quality}
                  min={30}
                  max={100}
                  step={5}
                  size="sm"
                  accent="#ececed"
                  chipColor="#151615"
                  onChange={v => updateSetting('quality', Math.round(v))}
                  className="font-mono text-xs"
                />
              </div>
            ) : (
              <div className="ribbon-group">
                <span className="ribbon-group__label">Target</span>
                <Input
                  type="number"
                  placeholder="150"
                  value={targetSize}
                  onChange={(e) => updateSetting('targetSize', e.target.value)}
                  className="w-16 h-7 text-xs font-mono bg-[#151615] border-[var(--hw-border)] px-2"
                />
                <div className="w-20">
                  <GlideSelect
                    value={targetUnit}
                    onChange={v => updateSetting('targetUnit', (v || 'KB') as 'KB' | 'MB')}
                    options={[
                      { value: 'KB', label: 'KB' },
                      { value: 'MB', label: 'MB' },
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
                <div className="w-44">
                  <GlideSelect
                    placeholder="Govt / ID Preset..."
                    options={GOVT_ID_PRESETS.map(p => ({
                      value: p.id,
                      label: p.label,
                      tag: `${p.targetKB}KB`,
                    }))}
                    onChange={(presetId) => {
                      const preset = GOVT_ID_PRESETS.find(p => p.id === presetId);
                      if (preset) {
                        updateSetting('compressMethod', 'target');
                        updateSetting('targetSize', String(preset.targetKB));
                        updateSetting('targetUnit', 'KB');
                        updateSetting('dpi', preset.dpi);
                        updateSetting('maxWidth', String(preset.width));
                        updateSetting('maxHeight', String(preset.height));
                        updateSetting('format', 'image/jpeg');
                        updateSetting('quality', 90);
                      }
                    }}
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
            )}

            <span className="ribbon-divider" />

            <div className="ribbon-group">
              <span className="ribbon-group__label">Format</span>
              <div className="w-36">
                <GlideSelect
                  value={format}
                  onChange={(v) => updateSetting('format', v ?? 'preserve')}
                  options={[
                    { value: 'preserve', label: 'Original', tag: 'Keep' },
                    { value: 'image/webp', label: 'WebP', tag: 'Compact' },
                    { value: 'image/jpeg', label: 'JPEG', tag: 'Photo' },
                    { value: 'image/jpg', label: 'JPG', tag: 'Legacy' },
                    { value: 'image/png', label: 'PNG', tag: 'Lossless' },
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

            <span className="ribbon-divider" />

            <div className="ribbon-toggle-chip">
              <SquishSwitch
                checked={removeMetadata}
                onChange={setRemoveMetadata}
                ariaLabel="Strip EXIF"
                width={36}
                height={18}
                radius={9}
                trackColor="#27272a"
                trackOnColor="#f5f5f5"
                thumbColor="#71717a"
                thumbOnColor="#151615"
              />
              <span>Strip EXIF</span>
            </div>
          </div>
        )}

        {/* ── TRANSFORM TAB (RESIZE + ROTATE + MIRROR + CROP) ── */}
        {activeTab === 'transform' && (
          <div className="ribbon-toolbar-row">
            <div className="ribbon-group">
              <span className="ribbon-group__label">Size</span>
              <Input
                type="number"
                placeholder="W"
                value={maxWidth}
                onChange={e => handleWidthChange(e.target.value)}
                className="w-16 h-7 text-xs font-mono bg-[#151615] border-[var(--hw-border)] px-1.5"
              />
              <Input
                type="number"
                placeholder="H"
                value={maxHeight}
                onChange={e => handleHeightChange(e.target.value)}
                className="w-16 h-7 text-xs font-mono bg-[#151615] border-[var(--hw-border)] px-1.5"
              />
              <WarmTooltip content={aspectRatioLocked ? 'Aspect ratio locked' : 'Aspect ratio unlocked'} side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                <button
                  type="button"
                  onClick={() => updateSetting('aspectRatioLocked', !aspectRatioLocked)}
                  className={`ribbon-icon-btn ${aspectRatioLocked ? 'is-active' : ''}`}
                  aria-label="Lock aspect ratio"
                >
                  {aspectRatioLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                </button>
              </WarmTooltip>
              {origWidth > 0 && (
                <div className="w-24">
                  <GlideSelect
                    value={String(Math.round(((parseInt(maxWidth || String(origWidth), 10) || origWidth) / origWidth) * 100))}
                    onChange={(val) => {
                      const pct = parseInt(val || '100', 10);
                      updateSetting('maxWidth', String(Math.round((origWidth * pct) / 100)));
                      updateSetting('maxHeight', String(Math.round((origHeight * pct) / 100)));
                    }}
                    options={[
                      { value: '100', label: '100%' },
                      { value: '75', label: '75%' },
                      { value: '50', label: '50%' },
                      { value: '25', label: '25%' },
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
              )}
            </div>

            <span className="ribbon-divider" />

            <div className="ribbon-group">
              <span className="ribbon-group__label">Rotate</span>
              <WarmTooltip content="Rotate 90° Counter-Clockwise" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                <button
                  type="button"
                  onClick={() => updateSetting('rotation', (rotation + 270) % 360)}
                  className="ribbon-icon-btn"
                  aria-label="Rotate 90° left"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </WarmTooltip>
              <WarmTooltip content="Rotate 90° Clockwise" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                <button
                  type="button"
                  onClick={() => updateSetting('rotation', (rotation + 90) % 360)}
                  className="ribbon-icon-btn"
                  aria-label="Rotate 90° right"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                </button>
              </WarmTooltip>
              <div className="w-28">
                <GlideSelect
                  value={rotation.toString()}
                  onChange={(v) => updateSetting('rotation', parseInt(v || '0', 10))}
                  options={[
                    { value: '0', label: '0°' },
                    { value: '90', label: '90° CW' },
                    { value: '180', label: '180°' },
                    { value: '270', label: '270° CCW' },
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

            <span className="ribbon-divider" />

            <div className="ribbon-group">
              <WarmTooltip content="Flip Horizontally" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                <button
                  type="button"
                  onClick={() => updateSetting('flipH', !flipH)}
                  aria-pressed={flipH}
                  className={`ribbon-action-btn ${flipH ? 'is-active' : ''}`}
                >
                  <FlipHorizontal className="w-3.5 h-3.5" />
                  <span>Flip H</span>
                </button>
              </WarmTooltip>
              <WarmTooltip content="Flip Vertically" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                <button
                  type="button"
                  onClick={() => updateSetting('flipV', !flipV)}
                  aria-pressed={flipV}
                  className={`ribbon-action-btn ${flipV ? 'is-active' : ''}`}
                >
                  <FlipVertical className="w-3.5 h-3.5" />
                  <span>Flip V</span>
                </button>
              </WarmTooltip>
            </div>

            <span className="ribbon-divider" />

            {/* 3-State Crop Tool: 1) Crop -> 2) Apply Crop -> 3) Revert Crop */}
            <div className="ribbon-group">
              {cropApplied ? (
                <button
                  type="button"
                  onClick={revertImmediateCrop}
                  className="h-7 px-3 bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 font-mono font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Crop className="w-3.5 h-3.5" />
                  <span>Revert Crop</span>
                </button>
              ) : cropMode ? (
                <>
                  <div className="w-32">
                    <GlideSelect
                      value={cropAspect}
                      onChange={val => {
                        const activeVal = val ?? 'none';
                        updateSetting('cropAspect', activeVal);
                        let ratio = 1;
                        if (activeVal === '1:1') ratio = 1;
                        else if (activeVal === '16:9') ratio = 16 / 9;
                        else if (activeVal === '4:3') ratio = 4 / 3;
                        else if (activeVal === '3:2') ratio = 3 / 2;
                        else if (activeVal === '5:4') ratio = 5 / 4;

                        if (activeVal !== 'none' && activeVal !== 'full') {
                          const currentImgW = activeSettings?.origWidth || origWidth || 100;
                          const currentImgH = activeSettings?.origHeight || origHeight || 100;
                          let newW = 100;
                          let newH = 100;
                          if (currentImgW / currentImgH > ratio) {
                            newH = 80;
                            newW = (ratio * currentImgH * 80) / currentImgW;
                          } else {
                            newW = 80;
                            newH = (currentImgW * 80) / (ratio * currentImgH);
                          }
                          updateSetting('cropWidthPct', newW);
                          updateSetting('cropHeightPct', newH);
                          updateSetting('cropLeftPct', (100 - newW) / 2);
                          updateSetting('cropTopPct', (100 - newH) / 2);
                          setCropWidthPct(newW);
                          setCropHeightPct(newH);
                          setCropLeftPct((100 - newW) / 2);
                          setCropTopPct((100 - newH) / 2);
                        } else if (activeVal === 'full') {
                          updateSetting('cropWidthPct', 100);
                          updateSetting('cropHeightPct', 100);
                          updateSetting('cropLeftPct', 0);
                          updateSetting('cropTopPct', 0);
                          setCropWidthPct(100);
                          setCropHeightPct(100);
                          setCropLeftPct(0);
                          setCropTopPct(0);
                        }
                      }}
                      options={[
                        { value: 'none', label: 'Free' },
                        { value: 'full', label: 'Full' },
                        { value: '1:1', label: '1:1' },
                        { value: '16:9', label: '16:9' },
                        { value: '4:3', label: '4:3' },
                        { value: '3:2', label: '3:2' },
                        { value: '5:4', label: '5:4' },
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
                  <WarmTooltip content="Rule of Thirds Grid" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                    <button
                      type="button"
                      onClick={() => setDisplayGrid(!displayGrid)}
                      className={`ribbon-icon-btn ${displayGrid ? 'is-active' : ''}`}
                      aria-label="Display grid"
                    >
                      <Grid className="w-3.5 h-3.5" />
                    </button>
                  </WarmTooltip>
                  <WarmTooltip content="Auto-Detect Document Borders" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                    <button
                      type="button"
                      onClick={() => {
                        if (imageRef.current) {
                          const bounds = detectDocumentContours(imageRef.current);
                          if (bounds) {
                            updateSetting('cropLeftPct', bounds.left);
                            updateSetting('cropTopPct', bounds.top);
                            updateSetting('cropWidthPct', bounds.width);
                            updateSetting('cropHeightPct', bounds.height);
                            setCropLeftPct(bounds.left);
                            setCropTopPct(bounds.top);
                            setCropWidthPct(bounds.width);
                            setCropHeightPct(bounds.height);
                            updateSetting('cropApplied', true);
                            setCropApplied(true);
                            setCropMode(false);
                            setTimeout(measureImage, 80);
                          }
                        }
                      }}
                      className="ribbon-icon-btn"
                      aria-label="Auto detect document borders"
                    >
                      <Scan className="w-3.5 h-3.5" />
                    </button>
                  </WarmTooltip>
                  <button
                    type="button"
                    onClick={applyImmediateCrop}
                    className="h-7 px-3 bg-white hover:bg-zinc-200 text-zinc-950 font-mono font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <Crop className="w-3.5 h-3.5" />
                    <span>Apply Crop</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCropMode(false)}
                    className="ribbon-action-btn"
                  >
                    <span>Cancel</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setCropMode(true);
                    setTimeout(measureImage, 60);
                  }}
                  className="ribbon-action-btn"
                >
                  <Crop className="w-3.5 h-3.5" />
                  <span>Crop</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* ── FILTERS TAB ── */}
        {activeTab === 'filter' && (
          <div className="ribbon-toolbar-row">
            <div className="ribbon-group">
              <span className="ribbon-group__label">Filter Mode</span>
              <div className="w-52">
                <GlideSelect
                  value={grayscale && (activeSettings?.scanEnhanceMode ?? 'none') === 'none' ? 'grayscale' : (activeSettings?.scanEnhanceMode ?? 'none')}
                  onChange={(val) => {
                    if (val === 'grayscale') {
                      updateSetting('grayscale', true);
                      updateSetting('scanEnhanceMode', 'none');
                    } else {
                      updateSetting('grayscale', false);
                      updateSetting('scanEnhanceMode', (val || 'none') as FileSettings['scanEnhanceMode']);
                    }
                  }}
                  options={[
                    { value: 'none', label: 'Standard', tag: 'Original' },
                    { value: 'grayscale', label: 'Grayscale (B&W)', tag: 'Mono' },
                    { value: 'smart-contrast', label: 'High Contrast', tag: 'Text boost' },
                    { value: 'crisp-bw', label: 'B&W Document', tag: 'Receipts' },
                    { value: 'halftone', label: 'Classic Halftone', tag: 'Dot art' },
                  ]}
                  showTags={true}
                  surfaceColor="#181918"
                  accentColor="#ececed"
                  highlightColor="#242624"
                  textColor="#ececed"
                  size="sm"
                  radius={0}
                  className="w-full font-mono text-xs"
                />
              </div>
            </div>

            {activeSettings?.scanEnhanceMode === 'halftone' && (
              <>
                <span className="ribbon-divider" />
                <div className="ribbon-group">
                  <ScrubField
                    label="Dot Size"
                    suffix="px"
                    value={activeSettings?.halftoneDotSize ?? 10}
                    min={4}
                    max={40}
                    step={1}
                    size="sm"
                    accent="#ececed"
                    chipColor="#151615"
                    onChange={v => updateSetting('halftoneDotSize', Math.round(v))}
                    className="font-mono text-xs"
                  />
                  <div className="ribbon-toggle-chip">
                    <SquishSwitch
                      checked={activeSettings?.halftoneInvert ?? false}
                      onChange={checked => updateSetting('halftoneInvert', checked)}
                      ariaLabel="Invert halftone dots"
                      width={36}
                      height={18}
                      radius={9}
                      trackColor="#27272a"
                      trackOnColor="#f5f5f5"
                      thumbColor="#71717a"
                      thumbOnColor="#151615"
                    />
                    <span>Invert</span>
                  </div>
                </div>
              </>
            )}

            <span className="ribbon-divider" />

            <div className="ribbon-group">
              <span className="ribbon-group__label">Privacy Blur</span>
              <WarmTooltip content="Auto-Detect Faces in Image" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                <button
                  type="button"
                  disabled={detectingFaces || !imageRef.current}
                  onClick={async () => {
                    const img = imageRef.current;
                    if (!img) return;
                    setDetectingFaces(true);
                    try {
                      const detected = await detectFacesInImage(img, {
                        style: blurRegions[0]?.style ?? 'pixelate',
                        strength: blurRegions[0]?.strength ?? 14,
                      });
                      if (detected.length > 0) {
                        updateSetting('blurRegions', detected);
                        notifyExportSuccess(
                          `Detected ${detected.length} face region${detected.length === 1 ? '' : 's'}`,
                          'Drag or resize any blur box on the preview.',
                        );
                      } else {
                        notifyExportSuccess(
                          'No faces detected automatically',
                          'Use + Blur Box to place a movable blur region.',
                        );
                      }
                    } finally {
                      setDetectingFaces(false);
                    }
                  }}
                  className="ribbon-action-btn"
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  <span>{detectingFaces ? 'Scanning...' : 'Detect Faces'}</span>
                </button>
              </WarmTooltip>

              <WarmTooltip content="Add Manual Blur Box" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                <button
                  type="button"
                  onClick={() => {
                    const nextRegion: BlurRegion = {
                      id: `manual-${Date.now().toString(36)}`,
                      leftPct: 35,
                      topPct: 35,
                      widthPct: 30,
                      heightPct: 25,
                      style: blurRegions[0]?.style ?? 'pixelate',
                      strength: blurRegions[0]?.strength ?? 14,
                    };
                    updateSetting('blurRegions', [...blurRegions, nextRegion]);
                  }}
                  className="ribbon-action-btn"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Blur Box</span>
                </button>
              </WarmTooltip>

              {blurRegions.length > 0 && (
                <>
                  <WarmTooltip content="Switch between pixelate and smooth blur" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                    <button
                      type="button"
                      onClick={() => {
                        const nextStyle = (blurRegions[0]?.style ?? 'pixelate') === 'pixelate' ? 'blur' : 'pixelate';
                        updateSetting(
                          'blurRegions',
                          blurRegions.map(r => ({ ...r, style: nextStyle })),
                        );
                      }}
                      className="ribbon-action-btn"
                    >
                      <span>{(blurRegions[0]?.style ?? 'pixelate') === 'pixelate' ? 'Pixelate' : 'Blur'}</span>
                    </button>
                  </WarmTooltip>
                  <ScrubField
                    label="Strength"
                    value={blurRegions[0]?.strength ?? 14}
                    min={4}
                    max={32}
                    step={2}
                    size="sm"
                    accent="#ececed"
                    chipColor="#151615"
                    onChange={v => {
                      const nextStrength = Math.round(v);
                      updateSetting(
                        'blurRegions',
                        blurRegions.map(r => ({ ...r, strength: nextStrength })),
                      );
                    }}
                    className="w-24 font-mono text-xs"
                  />
                  <WarmTooltip content={`Hold to clear ${blurRegions.length} blur box${blurRegions.length === 1 ? '' : 'es'}`} side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                    <span>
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
                        onHold={() => updateSetting('blurRegions', [])}
                        aria-label={`Hold to clear ${blurRegions.length} blur boxes`}
                        className="!h-7 !w-7 !px-0 border border-[var(--hw-border)]"
                      >
                        {null}
                      </HoldButton>
                    </span>
                  </WarmTooltip>
                </>
              )}
            </div>
          </div>
        )}

        {/* ── WATERMARK TAB ── */}
        {activeTab === 'watermark' && (
          <div className="ribbon-toolbar-row">
            <div className="ribbon-group">
              <span className="ribbon-group__label">Text</span>
              <input
                type="text"
                value={activeSettings?.watermarkText ?? ''}
                onChange={e => updateSetting('watermarkText', e.target.value)}
                placeholder="CONFIDENTIAL"
                className="w-40 h-7 px-2 border border-[var(--hw-border)] bg-[#151615] text-xs font-mono text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-zinc-500"
              />
            </div>

            <span className="ribbon-divider" />

            <div className="ribbon-group">
              <span className="ribbon-group__label">Position</span>
              <div className="w-44">
                <GlideSelect
                  value={activeSettings?.watermarkPosition ?? 'center'}
                  onChange={(v) => updateSetting('watermarkPosition', v as FileSettings['watermarkPosition'])}
                  options={[
                    { value: 'center', label: 'Center' },
                    { value: 'pattern', label: 'Tiled Pattern' },
                    { value: 'top-left', label: 'Top Left' },
                    { value: 'top-right', label: 'Top Right' },
                    { value: 'bottom-left', label: 'Bottom Left' },
                    { value: 'bottom-right', label: 'Bottom Right' },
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

            <span className="ribbon-divider" />

            <div className="ribbon-group">
              <ScrubField
                label="Opacity"
                suffix="%"
                value={Math.round((activeSettings?.watermarkOpacity ?? 0.4) * 100)}
                min={5}
                max={100}
                step={5}
                size="sm"
                accent="#ececed"
                chipColor="#151615"
                onChange={v => updateSetting('watermarkOpacity', Math.round(v) / 100)}
                className="font-mono text-xs"
              />
            </div>

            <span className="ribbon-divider" />

            <div className="ribbon-group">
              <ScrubField
                label="Size"
                suffix="px"
                value={activeSettings?.watermarkFontSize ?? 48}
                min={12}
                max={200}
                step={2}
                size="sm"
                accent="#ececed"
                chipColor="#151615"
                onChange={v => updateSetting('watermarkFontSize', Math.round(v))}
                className="font-mono text-xs"
              />
            </div>

            <span className="ribbon-divider" />

            <div className="ribbon-group">
              <WarmTooltip content="Tilt or rotate watermark angle (drag to scrub)" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                <div>
                  <ScrubField
                    label="Angle"
                    suffix="°"
                    value={activeSettings?.watermarkRotation ?? ((activeSettings?.watermarkPosition ?? 'center') === 'pattern' ? -30 : 0)}
                    min={-180}
                    max={180}
                    step={5}
                    size="sm"
                    accent="#ececed"
                    chipColor="#151615"
                    onChange={v => updateSetting('watermarkRotation', Math.round(v))}
                    className="w-24 font-mono text-xs"
                  />
                </div>
              </WarmTooltip>
            </div>

            <span className="ribbon-divider" />

            <div className="ribbon-group">
              <span className="ribbon-group__label">Color</span>
              <input
                type="color"
                value={activeSettings?.watermarkColor ?? '#ffffff'}
                onChange={e => updateSetting('watermarkColor', e.target.value)}
                className="w-7 h-7 border border-[var(--hw-border)] bg-[#151615] cursor-pointer p-0.5"
              />
            </div>
          </div>
        )}

        {/* ── ANNOTATE & SHAPES TAB (Edit Image like Edit PDF) ── */}
        {activeTab === 'annotate' && (
          <>
            <div className="ribbon-toolbar-row">
              <div className="ribbon-group">
                <span className="ribbon-group__label">Insert & Draw</span>
                <WarmTooltip content="Select, move, resize, or double-click text to edit" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <button
                    type="button"
                    aria-label="Select tool"
                    aria-pressed={canvasTool === 'select'}
                    onClick={() => setCanvasTool('select')}
                    className={`ribbon-icon-btn ${canvasTool === 'select' ? 'is-active' : ''}`}
                  >
                    <MousePointer className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </WarmTooltip>
                <WarmTooltip content="Insert editable text box (or drag text frame on canvas)" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <button
                    type="button"
                    aria-label="Add Text"
                    aria-pressed={canvasTool === 'text'}
                    onClick={onAddText}
                    onDoubleClick={() => setCanvasTool('text')}
                    className={`ribbon-icon-btn ${canvasTool === 'text' ? 'is-active' : ''}`}
                  >
                    <Type className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </WarmTooltip>
                <WarmTooltip content="Upload an image or logo overlay onto the canvas" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <button
                    type="button"
                    aria-label="Upload Image"
                    onClick={onRequestOverlayImage}
                    className="ribbon-icon-btn"
                  >
                    <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </WarmTooltip>
                <WarmTooltip content="Draw translucent highlight box" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <button
                    type="button"
                    aria-label="Highlight tool"
                    aria-pressed={canvasTool === 'highlight'}
                    onClick={() => setCanvasTool('highlight')}
                    className={`ribbon-icon-btn ${canvasTool === 'highlight' ? 'is-active' : ''}`}
                  >
                    <Highlighter className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </WarmTooltip>
                <WarmTooltip content="Draw rectangle shape (hold Shift for square)" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <button
                    type="button"
                    aria-label="Rectangle tool"
                    aria-pressed={canvasTool === 'rectangle'}
                    onClick={() => setCanvasTool('rectangle')}
                    className={`ribbon-icon-btn ${canvasTool === 'rectangle' ? 'is-active' : ''}`}
                  >
                    <Square className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </WarmTooltip>
                <WarmTooltip content="Draw circle or ellipse (hold Shift for circle)" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <button
                    type="button"
                    aria-label="Circle tool"
                    aria-pressed={canvasTool === 'circle'}
                    onClick={() => setCanvasTool('circle')}
                    className={`ribbon-icon-btn ${canvasTool === 'circle' ? 'is-active' : ''}`}
                  >
                    <Circle className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </WarmTooltip>
                <WarmTooltip content="Draw straight line (hold Shift to snap 45°)" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <button
                    type="button"
                    aria-label="Line tool"
                    aria-pressed={canvasTool === 'line'}
                    onClick={() => setCanvasTool('line')}
                    className={`ribbon-icon-btn ${canvasTool === 'line' ? 'is-active' : ''}`}
                  >
                    <Minus className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </WarmTooltip>
                <WarmTooltip content="Draw directional arrow (hold Shift to snap 45°)" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <button
                    type="button"
                    aria-label="Arrow tool"
                    aria-pressed={canvasTool === 'arrow'}
                    onClick={() => setCanvasTool('arrow')}
                    className={`ribbon-icon-btn ${canvasTool === 'arrow' ? 'is-active' : ''}`}
                  >
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </WarmTooltip>
              </div>

              <span className="ribbon-divider" aria-hidden="true" />

              <div className="ribbon-group">
                <span className="ribbon-group__label">Style</span>
                <WarmTooltip content="Shape stroke color" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <div>
                    <ColorPopoverButton
                      label="Stroke"
                      value={activeStrokeColor}
                      ariaLabel="Annotation stroke color"
                      onChange={v => updateAnnotationProp({ strokeColor: v })}
                    />
                  </div>
                </WarmTooltip>
                <WarmTooltip content="Stroke thickness in px" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <div>
                    <ScrubField
                      label="Width"
                      suffix="px"
                      value={activeStrokeWidth}
                      min={0}
                      max={24}
                      step={1}
                      size="sm"
                      accent="#ececed"
                      chipColor="#151615"
                      onChange={v => updateAnnotationProp({ strokeWidth: Math.round(v) })}
                      className="font-mono text-xs"
                    />
                  </div>
                </WarmTooltip>
                <WarmTooltip content="Shape or text background fill color" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <div>
                    <ColorPopoverButton
                      label="Fill"
                      value={activeFillColor}
                      allowTransparent
                      ariaLabel="Annotation fill color"
                      onChange={v => updateAnnotationProp({ fillColor: v })}
                    />
                  </div>
                </WarmTooltip>
                <WarmTooltip content="Object opacity percentage" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <div>
                    <ScrubField
                      label="Opacity"
                      suffix="%"
                      value={Math.round(activeOpacity * 100)}
                      min={5}
                      max={100}
                      step={5}
                      size="sm"
                      accent="#ececed"
                      chipColor="#151615"
                      onChange={v => updateAnnotationProp({ opacity: Math.round(v) / 100 })}
                      className="font-mono text-xs"
                    />
                  </div>
                </WarmTooltip>
              </div>

              <span className="ribbon-divider" aria-hidden="true" />

              <div className="ribbon-group">
                <span className="ribbon-group__label">Text</span>
                <div className="w-32">
                  <GlideSelect
                    value={activeFontFamily}
                    ariaLabel="Annotation font family"
                    options={[
                      { value: 'Helvetica', label: 'Helvetica' },
                      { value: 'Arial', label: 'Arial' },
                      { value: 'Times New Roman', label: 'Times Serif' },
                      { value: 'Georgia', label: 'Georgia' },
                      { value: 'Courier New', label: 'Courier Mono' },
                    ]}
                    onChange={v => {
                      if (v) updateAnnotationProp({ fontFamily: v });
                    }}
                    surfaceColor="#151615"
                    highlightColor="#242624"
                    accentColor="#ececed"
                    textColor="#ececed"
                    size="sm"
                    radius={0}
                    className="w-full font-mono text-xs"
                  />
                </div>
                <ScrubField
                  label="Size"
                  suffix="px"
                  value={activeFontSize}
                  min={8}
                  max={140}
                  step={1}
                  size="sm"
                  accent="#ececed"
                  chipColor="#151615"
                  onChange={v => updateAnnotationProp({ fontSize: Math.round(v) })}
                  className="font-mono text-xs"
                />
                <ColorPopoverButton
                  label="Text"
                  value={activeTextColor}
                  ariaLabel="Annotation text color"
                  onChange={v => updateAnnotationProp({ textColor: v })}
                />
                <button
                  type="button"
                  aria-label="Bold text"
                  aria-pressed={activeBold}
                  onClick={() => updateAnnotationProp({ isBold: !activeBold })}
                  className={`ribbon-icon-btn ${activeBold ? 'is-active' : ''}`}
                >
                  <Bold className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="Italic text"
                  aria-pressed={activeItalic}
                  onClick={() => updateAnnotationProp({ isItalic: !activeItalic })}
                  className={`ribbon-icon-btn ${activeItalic ? 'is-active' : ''}`}
                >
                  <Italic className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="Underline text"
                  aria-pressed={activeUnderline}
                  onClick={() => updateAnnotationProp({ isUnderline: !activeUnderline })}
                  className={`ribbon-icon-btn ${activeUnderline ? 'is-active' : ''}`}
                >
                  <Underline className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="Strikethrough text"
                  aria-pressed={activeStrikethrough}
                  onClick={() => updateAnnotationProp({ isStrikethrough: !activeStrikethrough })}
                  className={`ribbon-icon-btn ${activeStrikethrough ? 'is-active' : ''}`}
                >
                  <Strikethrough className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="Align left"
                  aria-pressed={activeTextAlign === 'left'}
                  onClick={() => updateAnnotationProp({ textAlign: 'left' })}
                  className={`ribbon-icon-btn ${activeTextAlign === 'left' ? 'is-active' : ''}`}
                >
                  <AlignLeft className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="Align center"
                  aria-pressed={activeTextAlign === 'center'}
                  onClick={() => updateAnnotationProp({ textAlign: 'center' })}
                  className={`ribbon-icon-btn ${activeTextAlign === 'center' ? 'is-active' : ''}`}
                >
                  <AlignCenter className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="Align right"
                  aria-pressed={activeTextAlign === 'right'}
                  onClick={() => updateAnnotationProp({ textAlign: 'right' })}
                  className={`ribbon-icon-btn ${activeTextAlign === 'right' ? 'is-active' : ''}`}
                >
                  <AlignRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="Bulleted list"
                  onClick={() => onToggleList('bullet')}
                  className="ribbon-icon-btn"
                >
                  <List className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="Numbered list"
                  onClick={() => onToggleList('number')}
                  className="ribbon-icon-btn"
                >
                  <ListOrdered className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>

              {(selectedObject || canvasObjectCount > 0) && (
                <>
                  <span className="ribbon-divider" aria-hidden="true" />
                  <div className="ribbon-group">
                    <span className="ribbon-group__label">Objects ({canvasObjectCount})</span>
                    {selectedObject && (
                      <>
                        <WarmTooltip content="Bring selected object forward" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                          <button
                            type="button"
                            aria-label="Bring forward"
                            onClick={() => onMoveSelectedLayer('up')}
                            className="ribbon-icon-btn"
                          >
                            <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </WarmTooltip>
                        <WarmTooltip content="Send selected object backward" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                          <button
                            type="button"
                            aria-label="Send backward"
                            onClick={() => onMoveSelectedLayer('down')}
                            className="ribbon-icon-btn"
                          >
                            <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </WarmTooltip>
                        <WarmTooltip content="Delete selected annotation" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                          <button
                            type="button"
                            aria-label="Delete selected annotation"
                            onClick={onDeleteSelectedObject}
                            className="ribbon-icon-btn hover:!border-[#ff4d2e] hover:!text-[#ff4d2e]"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </WarmTooltip>
                      </>
                    )}
                    {canvasObjectCount > 0 && (
                      <WarmTooltip content="Hold to clear all annotations" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                        <span>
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
                            onHold={onClearAllAnnotations}
                            aria-label="Hold to clear all annotations"
                            className="!h-7 !w-7 !px-0 border border-[var(--hw-border)]"
                          >
                            {null}
                          </HoldButton>
                        </span>
                      </WarmTooltip>
                    )}
                  </div>
                </>
              )}
            </div>
          </>
        )}

        {/* ── IMAGE TO PDF TAB ── */}
        {activeTab === 'image-to-pdf' && (
          <div className="ribbon-toolbar-row">
            <div className="ribbon-group">
              <span className="ribbon-group__label">Scan Filter</span>
              <div className="w-40">
                <GlideSelect
                  value={pdfFilter}
                  onChange={value => setPdfFilter((value || 'smart-scan') as typeof pdfFilter)}
                  options={[
                    { value: 'smart-scan', label: 'Magic Color' },
                    { value: 'whiteboard', label: 'Whiteboard' },
                    { value: 'bw', label: 'Black & White' },
                    { value: 'vibrant', label: 'Vibrant' },
                    { value: 'original', label: 'Original' },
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

            <span className="ribbon-divider" />

            <div className="ribbon-group">
              <span className="ribbon-group__label">Page Size</span>
              <div className="w-32">
                <GlideSelect
                  value={pdfPageSize}
                  onChange={value => setPdfPageSize((value || 'fit') as typeof pdfPageSize)}
                  options={[
                    { value: 'fit', label: 'Fit Image' },
                    { value: 'a4', label: 'A4' },
                    { value: 'letter', label: 'US Letter' },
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

            <span className="ribbon-divider" />

            <div className="ribbon-group">
              <span className="ribbon-group__label">Orientation</span>
              <div className="w-32">
                <GlideSelect
                  value={pdfOrientation}
                  onChange={value => setPdfOrientation((value || 'auto') as typeof pdfOrientation)}
                  options={[
                    { value: 'auto', label: 'Auto' },
                    { value: 'portrait', label: 'Portrait' },
                    { value: 'landscape', label: 'Landscape' },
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

            <span className="ribbon-divider" />

            <div className="ribbon-group">
              <span className="ribbon-group__label">Margin</span>
              <div className="w-28">
                <GlideSelect
                  value={pdfMargin}
                  onChange={value => setPdfMargin((value || 'none') as typeof pdfMargin)}
                  options={[
                    { value: 'none', label: 'None' },
                    { value: 'small', label: 'Small' },
                    { value: 'big', label: 'Large' },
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

            <span className="ribbon-divider" />

            <div className="ribbon-group">
              <WarmTooltip content="Rotate Selected Page Left" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                <button
                  type="button"
                  onClick={() => updateSetting('rotation', (rotation + 270) % 360)}
                  className="ribbon-icon-btn"
                  aria-label="Rotate left"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </WarmTooltip>
              <WarmTooltip content="Rotate Selected Page Right" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                <button
                  type="button"
                  onClick={() => updateSetting('rotation', (rotation + 90) % 360)}
                  className="ribbon-icon-btn"
                  aria-label="Rotate right"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                </button>
              </WarmTooltip>
            </div>
          </div>
        )}
      </div>
    </WarmTooltipGroup>
  );
};
