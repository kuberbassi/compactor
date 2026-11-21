import React from 'react';
import { Slider } from '../../../components/ui/slider';
import { Input } from '../../../components/ui/input';
import { Switch } from '../../../components/ui/switch';
import { CompressionPresetSelector } from '../../../components/Common/CompressionPresetSelector';
import type { CompressionPreset } from '../../../utils/batch';
import { GOVT_ID_PRESETS, type FileSettings, type ImageTabId } from '../imageToolsConfig';
import { detectDocumentContours } from '../../../utils/imageContours';
import { detectFacesInImage, type BlurRegion } from '../../../utils/faceDetection';
import GlideSelect from '../../../components/GlideSelect';
import WarmTooltip, { WarmTooltipGroup } from '../../../components/WarmTooltip';
import {
  FlipHorizontal,
  FlipVertical,
  RotateCcw,
  RotateCw,
  Crop,
  Scan,
  Grid,
  Lock,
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
  applyImmediateCrop,
  revertImmediateCrop,
  pdfFilter, setPdfFilter, pdfOrientation, setPdfOrientation,
  pdfPageSize, setPdfPageSize, pdfMargin, setPdfMargin,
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
  const cropWidthPct = activeSettings?.cropWidthPct ?? 100;
  const cropHeightPct = activeSettings?.cropHeightPct ?? 100;
  const cropLeftPct = activeSettings?.cropLeftPct ?? 0;
  const cropTopPct = activeSettings?.cropTopPct ?? 0;
  const cropAspect = activeSettings?.cropAspect ?? 'none';
  const cropApplied = activeSettings?.cropApplied ?? false;
  const flipH = activeSettings?.flipH ?? false;
  const flipV = activeSettings?.flipV ?? false;
  const rotation = activeSettings?.rotation ?? 0;
  const format = activeSettings?.format ?? 'preserve';
  const grayscale = activeSettings?.grayscale ?? false;
  const blurRegions = activeSettings?.blurRegions ?? [];
  const [detectingFaces, setDetectingFaces] = React.useState(false);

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
                <span className="ribbon-group__label">Quality</span>
                <div className="w-28">
                  <Slider
                    min={10}
                    max={100}
                    step={5}
                    value={[quality]}
                    onValueChange={v => updateSetting('quality', Array.isArray(v) ? v[0] : v)}
                  />
                </div>
                <Input
                  type="number"
                  min={10}
                  max={100}
                  value={quality}
                  onChange={e => {
                    const v = parseInt(e.target.value, 10);
                    if (!isNaN(v) && v >= 10 && v <= 100) updateSetting('quality', v);
                  }}
                  className="w-12 h-7 text-center text-xs p-1 font-mono font-bold bg-[#151615] border-[var(--hw-border)]"
                />
                <span className="text-[11px] font-mono text-zinc-500">%</span>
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
                <span className="ribbon-group__label">Quality</span>
                <div className="w-24">
                  <Slider
                    min={30}
                    max={100}
                    step={5}
                    value={[quality]}
                    onValueChange={v => updateSetting('quality', Array.isArray(v) ? v[0] : v)}
                  />
                </div>
                <span className="text-xs font-mono font-bold text-zinc-300">{quality}%</span>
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

            <label className="ribbon-toggle-chip">
              <input
                type="checkbox"
                checked={removeMetadata}
                onChange={event => setRemoveMetadata(event.target.checked)}
                className="w-3.5 h-3.5 accent-white cursor-pointer"
              />
              <span>Strip EXIF</span>
            </label>
          </div>
        )}

        {/* ── RESIZE TAB ── */}
        {activeTab === 'resize' && (
          <div className="ribbon-toolbar-row">
            <div className="ribbon-group">
              <span className="ribbon-group__label">Width</span>
              <Input
                type="number"
                placeholder="1920"
                value={maxWidth}
                onChange={e => handleWidthChange(e.target.value)}
                className="w-20 h-7 text-xs font-mono bg-[#151615] border-[var(--hw-border)] px-2"
              />
              <span className="text-[11px] font-mono text-zinc-500">px</span>
            </div>

            <WarmTooltip content={aspectRatioLocked ? 'Lock aspect ratio (On)' : 'Unlock aspect ratio'} side="bottom" surfaceColor="#1e1f1e" inkColor="#ffffff" size="sm" radius={0}>
              <button
                type="button"
                onClick={() => updateSetting('aspectRatioLocked', !aspectRatioLocked)}
                className={`ribbon-icon-btn ${aspectRatioLocked ? 'is-active' : ''}`}
                aria-label="Lock aspect ratio"
              >
                {aspectRatioLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
              </button>
            </WarmTooltip>

            <div className="ribbon-group">
              <span className="ribbon-group__label">Height</span>
              <Input
                type="number"
                placeholder="1080"
                value={maxHeight}
                onChange={e => handleHeightChange(e.target.value)}
                className="w-20 h-7 text-xs font-mono bg-[#151615] border-[var(--hw-border)] px-2"
              />
              <span className="text-[11px] font-mono text-zinc-500">px</span>
            </div>

            {origWidth > 0 && (
              <>
                <span className="ribbon-divider" />
                <div className="ribbon-group">
                  <span className="ribbon-group__label">Scale</span>
                  {[25, 50, 75, 100].map(pct => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => {
                        updateSetting('maxWidth', String(Math.round((origWidth * pct) / 100)));
                        updateSetting('maxHeight', String(Math.round((origHeight * pct) / 100)));
                      }}
                      className="h-7 px-2 text-[11px] font-mono border border-[var(--hw-border)] bg-[#151615] text-zinc-300 hover:text-white hover:border-zinc-500 cursor-pointer"
                    >
                      {pct}%
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {/* ── CROP TAB ── */}
        {activeTab === 'crop' && (
          <div className="ribbon-toolbar-row">
            <div className="ribbon-group">
              <span className="ribbon-group__label">Aspect Ratio</span>
              <div className="w-40">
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
                    { value: 'none', label: 'Custom (Free)' },
                    { value: 'full', label: 'Full (Original)' },
                    { value: '1:1', label: 'Square (1:1)' },
                    { value: '16:9', label: '16:9 Widescreen' },
                    { value: '4:3', label: '4:3 Standard' },
                    { value: '3:2', label: '3:2 Photo' },
                    { value: '5:4', label: '5:4 Print' },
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
              <span className="ribbon-group__label">W</span>
              <Input
                type="number"
                value={Math.round((cropWidthPct / 100) * (activeSettings?.origWidth || origWidth))}
                onChange={(e) => {
                  const val = parseInt(e.target.value, 10);
                  const maxW = activeSettings?.origWidth || origWidth;
                  if (!isNaN(val) && val > 0 && maxW > 0) {
                    const pct = Math.min(100 - cropLeftPct, (val / maxW) * 100);
                    updateSetting('cropWidthPct', pct);
                  }
                }}
                className="w-20 h-7 text-xs font-mono bg-[#151615] border-[var(--hw-border)] px-2"
              />
              <span className="ribbon-group__label">H</span>
              <Input
                type="number"
                value={Math.round((cropHeightPct / 100) * (activeSettings?.origHeight || origHeight))}
                onChange={(e) => {
                  const val = parseInt(e.target.value, 10);
                  const maxH = activeSettings?.origHeight || origHeight;
                  if (!isNaN(val) && val > 0 && maxH > 0) {
                    const pct = Math.min(100 - cropTopPct, (val / maxH) * 100);
                    updateSetting('cropHeightPct', pct);
                  }
                }}
                className="w-20 h-7 text-xs font-mono bg-[#151615] border-[var(--hw-border)] px-2"
              />
            </div>

            <span className="ribbon-divider" />

            <WarmTooltip content="Rule of Thirds Grid" side="bottom" surfaceColor="#1e1f1e" inkColor="#ffffff" size="sm" radius={0}>
              <button
                type="button"
                onClick={() => setDisplayGrid(!displayGrid)}
                className={`ribbon-icon-btn ${displayGrid ? 'is-active' : ''}`}
                aria-label="Display grid"
              >
                <Grid className="w-3.5 h-3.5" />
              </button>
            </WarmTooltip>

            <WarmTooltip content="Auto-Detect Document Borders" side="bottom" surfaceColor="#1e1f1e" inkColor="#ffffff" size="sm" radius={0}>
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
                      setTimeout(measureImage, 80);
                    }
                  }
                }}
                className="ribbon-action-btn"
              >
                <Scan className="w-3.5 h-3.5" />
                <span>Auto Detect</span>
              </button>
            </WarmTooltip>

            {cropApplied ? (
              <button
                type="button"
                onClick={revertImmediateCrop}
                className="h-7 px-3 bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 font-mono font-bold text-xs cursor-pointer"
              >
                Revert Crop
              </button>
            ) : (
              <button
                type="button"
                onClick={applyImmediateCrop}
                className="h-7 px-3 bg-white hover:bg-zinc-200 text-zinc-950 font-mono font-bold text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Crop className="w-3.5 h-3.5" />
                <span>Apply Crop</span>
              </button>
            )}
          </div>
        )}

        {/* ── MIRROR TAB ── */}
        {activeTab === 'mirror' && (
          <div className="ribbon-toolbar-row">
            <span className="ribbon-group__label">Flip Axis</span>
            <WarmTooltip content="Flip Horizontally" side="bottom" surfaceColor="#1e1f1e" inkColor="#ffffff" size="sm" radius={0}>
              <button
                type="button"
                onClick={() => updateSetting('flipH', !flipH)}
                aria-pressed={flipH}
                className={`ribbon-action-btn ${flipH ? 'is-active' : ''}`}
              >
                <FlipHorizontal className="w-3.5 h-3.5" />
                <span>Flip Horizontal</span>
              </button>
            </WarmTooltip>

            <WarmTooltip content="Flip Vertically" side="bottom" surfaceColor="#1e1f1e" inkColor="#ffffff" size="sm" radius={0}>
              <button
                type="button"
                onClick={() => updateSetting('flipV', !flipV)}
                aria-pressed={flipV}
                className={`ribbon-action-btn ${flipV ? 'is-active' : ''}`}
              >
                <FlipVertical className="w-3.5 h-3.5" />
                <span>Flip Vertical</span>
              </button>
            </WarmTooltip>
          </div>
        )}

        {/* ── ROTATE TAB ── */}
        {activeTab === 'rotate' && (
          <div className="ribbon-toolbar-row">
            <div className="ribbon-group">
              <span className="ribbon-group__label">Quick Turn</span>
              <WarmTooltip content="Rotate 90° Counter-Clockwise" side="bottom" surfaceColor="#1e1f1e" inkColor="#ffffff" size="sm" radius={0}>
                <button
                  type="button"
                  onClick={() => updateSetting('rotation', (rotation + 270) % 360)}
                  className="ribbon-action-btn"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>90° Left</span>
                </button>
              </WarmTooltip>
              <WarmTooltip content="Rotate 90° Clockwise" side="bottom" surfaceColor="#1e1f1e" inkColor="#ffffff" size="sm" radius={0}>
                <button
                  type="button"
                  onClick={() => updateSetting('rotation', (rotation + 90) % 360)}
                  className="ribbon-action-btn"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  <span>90° Right</span>
                </button>
              </WarmTooltip>
            </div>

            <span className="ribbon-divider" />

            <div className="ribbon-group">
              <span className="ribbon-group__label">Angle</span>
              <div className="w-44">
                <GlideSelect
                  value={rotation.toString()}
                  onChange={(v) => updateSetting('rotation', parseInt(v || '0', 10))}
                  options={[
                    { value: '0', label: '0° - None' },
                    { value: '90', label: '90° Clockwise' },
                    { value: '180', label: '180° Half Turn' },
                    { value: '270', label: '270° Counter-CW' },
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
          </div>
        )}

        {/* ── CONVERT / FORMAT TAB ── */}
        {activeTab === 'format' && (
          <div className="ribbon-toolbar-row">
            <div className="ribbon-group">
              <span className="ribbon-group__label">Output Format</span>
              <div className="w-56">
                <GlideSelect
                  value={format}
                  onChange={(v) => updateSetting('format', v ?? 'preserve')}
                  options={[
                    { value: 'preserve', label: 'Original Format', tag: 'Keep' },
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
          </div>
        )}

        {/* ── FILTERS TAB ── */}
        {activeTab === 'filter' && (
          <div className="ribbon-toolbar-row">
            <div className="ribbon-group">
              <span className="ribbon-group__label">Filter Mode</span>
              <div className="w-52">
                <GlideSelect
                  value={activeSettings?.scanEnhanceMode ?? 'none'}
                  onChange={(val) => updateSetting('scanEnhanceMode', val as FileSettings['scanEnhanceMode'])}
                  options={[
                    { value: 'none', label: 'Standard', tag: 'Original' },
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

            <label className="ribbon-toggle-chip">
              <input
                type="checkbox"
                checked={grayscale}
                onChange={e => updateSetting('grayscale', e.target.checked)}
                className="w-3.5 h-3.5 accent-white cursor-pointer"
              />
              <span>Grayscale (B&amp;W)</span>
            </label>

            {activeSettings?.scanEnhanceMode === 'halftone' && (
              <>
                <span className="ribbon-divider" />
                <div className="ribbon-group">
                  <span className="ribbon-group__label">Dot Size ({activeSettings?.halftoneDotSize ?? 10}px)</span>
                  <div className="w-24">
                    <Slider
                      min={4}
                      max={40}
                      step={1}
                      value={[activeSettings?.halftoneDotSize ?? 10]}
                      onValueChange={(v) => {
                        const n = Array.isArray(v) ? (v as number[])[0] : (v as number);
                        updateSetting('halftoneDotSize', n ?? 10);
                      }}
                    />
                  </div>
                  <label className="ribbon-toggle-chip">
                    <Switch
                      checked={activeSettings?.halftoneInvert ?? false}
                      onCheckedChange={checked => updateSetting('halftoneInvert', checked)}
                    />
                    <span>Invert</span>
                  </label>
                </div>
              </>
            )}

            <span className="ribbon-divider" />

            <div className="ribbon-group">
              <span className="ribbon-group__label">Privacy Blur</span>
              <WarmTooltip content="Auto-Detect Faces in Image" side="bottom" surfaceColor="#1e1f1e" inkColor="#ffffff" size="sm" radius={0}>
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

              <WarmTooltip content="Add Manual Blur Box" side="bottom" surfaceColor="#1e1f1e" inkColor="#ffffff" size="sm" radius={0}>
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
                  <button
                    type="button"
                    onClick={() => updateSetting('blurRegions', [])}
                    className="h-7 px-2 text-[11px] font-mono text-rose-300 border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 cursor-pointer"
                  >
                    Clear ({blurRegions.length})
                  </button>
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
              <span className="ribbon-group__label">Opacity ({Math.round((activeSettings?.watermarkOpacity ?? 0.4) * 100)}%)</span>
              <div className="w-24">
                <Slider
                  min={5}
                  max={100}
                  value={[Math.round((activeSettings?.watermarkOpacity ?? 0.4) * 100)]}
                  onValueChange={(v) => {
                    const n = Array.isArray(v) ? (v as number[])[0] : (v as number);
                    updateSetting('watermarkOpacity', (n ?? 40) / 100);
                  }}
                />
              </div>
            </div>

            <span className="ribbon-divider" />

            <div className="ribbon-group">
              <span className="ribbon-group__label">Size ({activeSettings?.watermarkFontSize ?? 48}px)</span>
              <div className="w-24">
                <Slider
                  min={12}
                  max={200}
                  value={[activeSettings?.watermarkFontSize ?? 48]}
                  onValueChange={(v) => {
                    const n = Array.isArray(v) ? (v as number[])[0] : (v as number);
                    updateSetting('watermarkFontSize', n ?? 48);
                  }}
                />
              </div>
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
              <WarmTooltip content="Rotate Selected Page Left" side="bottom" surfaceColor="#1e1f1e" inkColor="#ffffff" size="sm" radius={0}>
                <button
                  type="button"
                  onClick={() => updateSetting('rotation', (rotation + 270) % 360)}
                  className="ribbon-icon-btn"
                  aria-label="Rotate left"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </WarmTooltip>
              <WarmTooltip content="Rotate Selected Page Right" side="bottom" surfaceColor="#1e1f1e" inkColor="#ffffff" size="sm" radius={0}>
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
