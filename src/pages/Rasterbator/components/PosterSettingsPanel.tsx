import React from 'react';
import {
  RotateCcw,
  RotateCw,
  FlipHorizontal,
  FlipVertical,
  ArrowLeftRight,
} from 'lucide-react';
import { PAGE_SIZES, HALFTONE_CELL_SIZE } from '../../../utils/posterEngine';
import ScrubField from '../../../components/ScrubField';
import JellyRadio from '../../../components/JellyRadio';
import GlideSelect from '../../../components/GlideSelect';
import SquishSwitch from '../../../components/SquishSwitch';
import WarmTooltip, { WarmTooltipGroup } from '../../../components/WarmTooltip';

export type PosterTabId = 'grid' | 'style';

export interface PosterSettingsPanelProps {
  activeTab: PosterTabId;
  pageSize: keyof typeof PAGE_SIZES;
  orientation: 'Portrait' | 'Landscape';
  columns: number;
  rows: number;
  styleMode: 'color' | 'bw' | 'halftone';
  lockAspect: boolean;
  showCropMarks: boolean;
  showSheetNumbers: boolean;
  rotation: number;
  flipH: boolean;
  flipV: boolean;
  dotSize: number;
  invertHalftone: boolean;
  onPageSizeChange: (size: keyof typeof PAGE_SIZES) => void;
  onOrientationChange: (orient: 'Portrait' | 'Landscape') => void;
  onColumnsChange: (cols: number) => void;
  onRowsChange: (rows: number) => void;
  onSwapGrid: () => void;
  onApplyPhysicalWidthPreset?: (widthMeters: number) => void;
  setStyleMode: (mode: 'color' | 'bw' | 'halftone') => void;
  setLockAspect: (val: boolean) => void;
  setShowCropMarks: (val: boolean) => void;
  setShowSheetNumbers: (val: boolean) => void;
  onRotateCW: () => void;
  onRotateCCW: () => void;
  onRotate180?: () => void;
  onToggleFlipH: () => void;
  onToggleFlipV: () => void;
  onResetTransforms: () => void;
  setDotSize: (size: number) => void;
  setInvertHalftone: (inv: boolean) => void;
}

export const PosterSettingsPanel: React.FC<PosterSettingsPanelProps> = ({
  activeTab,
  pageSize,
  orientation,
  columns,
  rows,
  styleMode,
  lockAspect,
  showCropMarks,
  showSheetNumbers,
  rotation,
  flipH,
  flipV,
  dotSize = HALFTONE_CELL_SIZE,
  invertHalftone = false,
  onPageSizeChange,
  onOrientationChange,
  onColumnsChange,
  onRowsChange,
  onSwapGrid,
  setStyleMode,
  setLockAspect,
  setShowCropMarks,
  setShowSheetNumbers,
  onRotateCW,
  onRotateCCW,
  onRotate180: _onRotate180,
  onToggleFlipH,
  onToggleFlipV,
  onResetTransforms,
  setDotSize,
  setInvertHalftone,
}) => {
  const getPaperLabel = (key: keyof typeof PAGE_SIZES, orient: 'Portrait' | 'Landscape') => {
    const p = PAGE_SIZES[key];
    const mmW = orient === 'Portrait' ? p.mmW : p.mmH;
    const mmH = orient === 'Portrait' ? p.mmH : p.mmW;
    return `${key} (${mmW}×${mmH}mm)`;
  };

  return (
    <WarmTooltipGroup delay={120} warmWindow={400}>
      <div className="ribbon-toolbar-strip">
        {/* ═══ 1. PAGE SETUP TAB ═══════════════════════════════════════════════ */}
        {activeTab === 'grid' && (
          <div className="ribbon-toolbar-row">
            <div className="ribbon-group">
              <span className="ribbon-group__label">Page Size</span>
              <div className="w-44">
                <GlideSelect
                  value={pageSize}
                  onChange={(v) => { if (v) onPageSizeChange(v as keyof typeof PAGE_SIZES); }}
                  options={Object.keys(PAGE_SIZES).map((key) => ({
                    value: key,
                    label: getPaperLabel(key as keyof typeof PAGE_SIZES, orientation),
                  }))}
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
              <JellyRadio
                items={[
                  { value: 'Portrait', label: 'Portrait' },
                  { value: 'Landscape', label: 'Landscape' },
                ]}
                value={orientation}
                onChange={(val) => onOrientationChange(val as 'Portrait' | 'Landscape')}
                chipColor="#151615"
                activeColor="#ececed"
                textColor="#8e908f"
                activeTextColor="#151615"
                size="sm"
                radius={0}
                className="font-mono text-xs"
              />
            </div>

            <span className="ribbon-divider" />

            <div className="ribbon-group">
              <span className="ribbon-group__label">Grid</span>
              <div className="w-28">
                <ScrubField
                  label="Cols"
                  value={columns}
                  min={1}
                  max={25}
                  step={1}
                  size="sm"
                  accent="#ececed"
                  chipColor="#151615"
                  onChange={(v) => onColumnsChange(Math.round(v))}
                  className="w-full font-mono text-xs"
                />
              </div>
              <div className="w-28">
                <ScrubField
                  label="Rows"
                  value={rows}
                  min={1}
                  max={25}
                  step={1}
                  disabled={lockAspect}
                  size="sm"
                  accent="#ececed"
                  chipColor="#151615"
                  onChange={(v) => onRowsChange(Math.round(v))}
                  className="w-full font-mono text-xs"
                />
              </div>

              <WarmTooltip content="Swap Columns & Rows" side="bottom" surfaceColor="#1e1f1e" inkColor="#ffffff" size="sm" radius={0}>
                <button
                  type="button"
                  onClick={onSwapGrid}
                  className="ribbon-icon-btn"
                  aria-label="Swap grid"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                </button>
              </WarmTooltip>

              <div className="ribbon-toggle-chip">
                <SquishSwitch
                  checked={lockAspect}
                  onChange={setLockAspect}
                  ariaLabel="Auto Ratio"
                  width={36}
                  height={18}
                  radius={9}
                  trackColor="#27272a"
                  trackOnColor="#f5f5f5"
                  thumbColor="#71717a"
                  thumbOnColor="#151615"
                />
                <span>Auto Ratio</span>
              </div>
            </div>

            <span className="ribbon-divider" />

            <div className="ribbon-group">
              <span className="ribbon-group__label">Print Guides</span>
              <div className="ribbon-toggle-chip">
                <SquishSwitch
                  checked={showCropMarks}
                  onChange={setShowCropMarks}
                  ariaLabel="Crop Marks"
                  width={36}
                  height={18}
                  radius={9}
                  trackColor="#27272a"
                  trackOnColor="#f5f5f5"
                  thumbColor="#71717a"
                  thumbOnColor="#151615"
                />
                <span>Crop Marks</span>
              </div>
              <div className="ribbon-toggle-chip">
                <SquishSwitch
                  checked={showSheetNumbers}
                  onChange={setShowSheetNumbers}
                  ariaLabel="Sheet Numbers"
                  width={36}
                  height={18}
                  radius={9}
                  trackColor="#27272a"
                  trackOnColor="#f5f5f5"
                  thumbColor="#71717a"
                  thumbOnColor="#151615"
                />
                <span>Sheet Numbers</span>
              </div>
            </div>
          </div>
        )}

        {/* ═══ 2. STYLE & ROTATE TAB ════════════════════════════════════════════ */}
        {activeTab === 'style' && (
          <div className="ribbon-toolbar-row">
            <div className="ribbon-group">
              <span className="ribbon-group__label">Raster Style</span>
              <div className="w-48">
                <GlideSelect
                  value={styleMode}
                  onChange={(v) => setStyleMode(v as 'color' | 'bw' | 'halftone')}
                  options={[
                    { value: 'color', label: 'Full Color Photo', tag: 'Original' },
                    { value: 'bw', label: 'Monochrome B&W', tag: 'Grayscale' },
                    { value: 'halftone', label: 'Classic Halftone', tag: 'Dot-matrix' },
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

            {styleMode === 'halftone' && (
              <>
                <span className="ribbon-divider" />
                <div className="ribbon-group">
                  <ScrubField
                    label="Dot Size"
                    suffix="px"
                    value={dotSize}
                    min={6}
                    max={32}
                    step={2}
                    size="sm"
                    accent="#ececed"
                    chipColor="#151615"
                    onChange={setDotSize}
                    className="font-mono text-xs"
                  />
                  <div className="ribbon-toggle-chip">
                    <SquishSwitch
                      checked={invertHalftone}
                      onChange={setInvertHalftone}
                      ariaLabel="Invert Dots"
                      width={36}
                      height={18}
                      radius={9}
                      trackColor="#27272a"
                      trackOnColor="#f5f5f5"
                      thumbColor="#71717a"
                      thumbOnColor="#151615"
                    />
                    <span>Invert Dots</span>
                  </div>
                </div>
              </>
            )}

            <span className="ribbon-divider" />

            <div className="ribbon-group">
              <span className="ribbon-group__label">Transform</span>
              <WarmTooltip content="Rotate 90° Left" side="bottom" surfaceColor="#1e1f1e" inkColor="#ffffff" size="sm" radius={0}>
                <button
                  type="button"
                  onClick={onRotateCCW}
                  className="ribbon-action-btn"
                  aria-label="Rotate left"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Rotate Left</span>
                </button>
              </WarmTooltip>

              <WarmTooltip content="Rotate 90° Right" side="bottom" surfaceColor="#1e1f1e" inkColor="#ffffff" size="sm" radius={0}>
                <button
                  type="button"
                  onClick={onRotateCW}
                  className="ribbon-action-btn"
                  aria-label="Rotate right"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  <span>Rotate Right</span>
                </button>
              </WarmTooltip>

              <WarmTooltip content="Flip Horizontally" side="bottom" surfaceColor="#1e1f1e" inkColor="#ffffff" size="sm" radius={0}>
                <button
                  type="button"
                  onClick={onToggleFlipH}
                  className={`ribbon-action-btn ${flipH ? 'is-active' : ''}`}
                  aria-label="Flip horizontally"
                >
                  <FlipHorizontal className="w-3.5 h-3.5" />
                  <span>Flip Horiz</span>
                </button>
              </WarmTooltip>

              <WarmTooltip content="Flip Vertically" side="bottom" surfaceColor="#1e1f1e" inkColor="#ffffff" size="sm" radius={0}>
                <button
                  type="button"
                  onClick={onToggleFlipV}
                  className={`ribbon-action-btn ${flipV ? 'is-active' : ''}`}
                  aria-label="Flip vertically"
                >
                  <FlipVertical className="w-3.5 h-3.5" />
                  <span>Flip Vert</span>
                </button>
              </WarmTooltip>

              {(rotation !== 0 || flipH || flipV) && (
                <button
                  type="button"
                  onClick={onResetTransforms}
                  className="h-7 px-2.5 bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 text-xs font-mono font-semibold cursor-pointer"
                >
                  Reset ({rotation}°)
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </WarmTooltipGroup>
  );
};
