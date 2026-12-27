import React from 'react';
import {
  RotateCcw,
  RotateCw,
  FlipHorizontal,
  FlipVertical,
  ArrowLeftRight,
} from 'lucide-react';
import { PAGE_SIZES, HALFTONE_CELL_SIZE } from '../../../utils/posterEngine';
import GlideSelect from '../../../components/GlideSelect';
import {
  AdaptiveToolbarRow,
  ToolbarButton,
  ToolbarIconButton,
  ToolbarNumberInput,
  ToolbarSegmented,
  ToolbarToggle,
  type AdaptiveToolbarSection,
} from '../../../components/toolbar';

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
    <>
      {/* ═══ 1. PAGE SETUP TAB ═══════════════════════════════════════════════ */}
      {activeTab === 'grid' && (
        <AdaptiveToolbarRow
          ariaLabel="Poster page setup controls"
          overflowTitle="More page setup options"
          sections={[
            {
              id: 'page-size',
              label: 'Page Size',
              priority: 100,
              overflowEligible: false,
              minWidth: 235,
              content: (
                <div className="w-44">
                  <GlideSelect
                    ariaLabel="Poster page size"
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
              ),
            },
            {
              id: 'orientation',
              label: 'Orientation',
              priority: 90,
              minWidth: 225,
              content: (
                <ToolbarSegmented
                  ariaLabel="Orientation"
                  value={orientation}
                  onChange={onOrientationChange}
                  options={[
                    { value: 'Portrait', label: 'Portrait' },
                    { value: 'Landscape', label: 'Landscape' },
                  ]}
                />
              ),
            },
            {
              id: 'grid',
              label: 'Grid',
              priority: 80,
              minWidth: 440,
              content: (
                <>
                  <ToolbarNumberInput
                    label="Cols"
                    value={columns}
                    min={1}
                    max={20}
                    step={1}
                    onChange={(v) => onColumnsChange(Math.max(1, Math.min(20, Math.round(v))))}
                    className="w-28"
                  />
                  <span className="text-zinc-500 font-mono text-xs select-none" aria-hidden="true">×</span>
                  <ToolbarNumberInput
                    label="Rows"
                    value={rows}
                    min={1}
                    max={20}
                    step={1}
                    disabled={lockAspect}
                    onChange={(v) => onRowsChange(Math.max(1, Math.min(20, Math.round(v))))}
                    className="w-28"
                  />
                  <ToolbarIconButton
                    icon={<ArrowLeftRight />}
                    label="Swap grid"
                    tooltip="Swap Columns & Rows"
                    onClick={onSwapGrid}
                  />
                  <ToolbarToggle
                    checked={lockAspect}
                    onChange={setLockAspect}
                    label="Auto Ratio"
                    ariaLabel="Auto Ratio"
                  />
                </>
              ),
            },
            {
              id: 'guides',
              label: 'Print Guides',
              priority: 45,
              minWidth: 300,
              content: (
                <>
                  <ToolbarToggle
                    checked={showCropMarks}
                    onChange={setShowCropMarks}
                    label="Crop Marks"
                    ariaLabel="Crop Marks"
                  />
                  <ToolbarToggle
                    checked={showSheetNumbers}
                    onChange={setShowSheetNumbers}
                    label="Sheet Numbers"
                    ariaLabel="Sheet Numbers"
                  />
                </>
              ),
            },
          ]}
        />
      )}

      {/* ═══ 2. STYLE & ROTATE TAB ════════════════════════════════════════════ */}
      {activeTab === 'style' && (
        <AdaptiveToolbarRow
          ariaLabel="Poster style and transform controls"
          overflowTitle="More style options"
          sections={[
            {
              id: 'raster-style',
              label: 'Raster Style',
              priority: 100,
              overflowEligible: false,
              minWidth: 265,
              content: (
                <div className="w-48">
                  <GlideSelect
                    ariaLabel="Raster style"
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
              ),
            },
            ...(styleMode === 'halftone'
              ? [
                  {
                    id: 'halftone',
                    label: 'Halftone',
                    priority: 70,
                    minWidth: 245,
                    content: (
                      <>
                        <ToolbarNumberInput
                          label="Dot Size"
                          suffix="px"
                          value={dotSize}
                          min={6}
                          max={32}
                          step={2}
                          onChange={setDotSize}
                        />
                        <ToolbarToggle
                          checked={invertHalftone}
                          onChange={setInvertHalftone}
                          label="Invert Dots"
                          ariaLabel="Invert Dots"
                        />
                      </>
                    ),
                  } satisfies AdaptiveToolbarSection,
                ]
              : []),
            {
              id: 'transform',
              label: 'Transform',
              priority: 85,
              minWidth: 215,
              content: (
                <>
                  <ToolbarIconButton
                    icon={<RotateCcw />}
                    label="Rotate left"
                    tooltip="Rotate 90° left"
                    onClick={onRotateCCW}
                  />
                  <ToolbarIconButton
                    icon={<RotateCw />}
                    label="Rotate right"
                    tooltip="Rotate 90° right"
                    onClick={onRotateCW}
                  />
                  <ToolbarIconButton
                    icon={<FlipHorizontal />}
                    label="Flip horizontally"
                    tooltip="Flip horizontally"
                    active={flipH}
                    onClick={onToggleFlipH}
                  />
                  <ToolbarIconButton
                    icon={<FlipVertical />}
                    label="Flip vertically"
                    tooltip="Flip vertically"
                    active={flipV}
                    onClick={onToggleFlipV}
                  />
                  {(rotation !== 0 || flipH || flipV) && (
                    <ToolbarButton onClick={onResetTransforms}>
                      {rotation ? `Reset (${rotation}°)` : 'Reset'}
                    </ToolbarButton>
                  )}
                </>
              ),
            },
          ]}
        />
      )}
    </>
  );
};
