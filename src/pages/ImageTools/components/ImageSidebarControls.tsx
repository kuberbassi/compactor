import React from 'react';
import { Input } from '../../../components/ui/input';
import { CompressionPresetSelector } from '../../../components/Common/CompressionPresetSelector';
import type { CompressionPreset } from '../../../utils/batch';
import { GOVT_ID_PRESETS, type FileSettings, type ImageTabId } from '../imageToolsConfig';
import { detectDocumentContours } from '../../../utils/imageContours';
import { detectFacesInImage, type BlurRegion } from '../../../utils/faceDetection';
import GlideSelect from '../../../components/GlideSelect';
import {
  AdaptiveToolbarRow,
  ToolbarButton,
  ToolbarColorPicker,
  ToolbarIconButton,
  ToolbarNumberInput,
  ToolbarPopover,
  ToolbarSegmented,
  ToolbarSliderPopover,
  ToolbarToggle,
  type AdaptiveToolbarSection,
} from '../../../components/toolbar';
import WarmTooltip from '../../../components/WarmTooltip';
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
  SlidersHorizontal,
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
  setCropApplied: _setCropApplied,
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

  const isTextContext = selectedObject?.type === 'text' || canvasTool === 'text';

  const annotationStyleControls = (
    <>
      <ToolbarColorPicker
        label="Stroke"
        value={activeStrokeColor}
        ariaLabel="Annotation stroke color"
        onChange={v => updateAnnotationProp({ strokeColor: v })}
      />
      <ToolbarNumberInput
        label="Width"
        suffix="px"
        value={activeStrokeWidth}
        min={0}
        max={24}
        step={1}
        onChange={v => updateAnnotationProp({ strokeWidth: Math.round(v) })}
        className="w-24"
      />
      <ToolbarColorPicker
        label="Fill"
        value={activeFillColor}
        allowTransparent
        ariaLabel="Annotation fill color"
        onChange={v => updateAnnotationProp({ fillColor: v })}
      />
      <ToolbarSliderPopover
        label="Opacity"
        valueLabel={`${Math.round(activeOpacity * 100)}%`}
        title="Annotation Opacity"
        value={Math.round(activeOpacity * 100)}
        min={5}
        max={100}
        step={5}
        suffix="%"
        onChange={v => updateAnnotationProp({ opacity: Math.round(v) / 100 })}
      />
    </>
  );

  const annotationTextControls = (
    <>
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
      <ToolbarNumberInput
        label="Size"
        suffix="px"
        value={activeFontSize}
        min={8}
        max={140}
        step={1}
        onChange={v => updateAnnotationProp({ fontSize: Math.round(v) })}
        className="w-24"
      />
      <ToolbarColorPicker
        label="Text"
        value={activeTextColor}
        ariaLabel="Annotation text color"
        onChange={v => updateAnnotationProp({ textColor: v })}
      />
      <div className="flex items-center gap-0.5">
        <ToolbarIconButton icon={<Bold />} label="Bold text" active={activeBold} preserveSelection onClick={() => updateAnnotationProp({ isBold: !activeBold })} />
        <ToolbarIconButton icon={<Italic />} label="Italic text" active={activeItalic} preserveSelection onClick={() => updateAnnotationProp({ isItalic: !activeItalic })} />
        <ToolbarIconButton icon={<Underline />} label="Underline text" active={activeUnderline} preserveSelection onClick={() => updateAnnotationProp({ isUnderline: !activeUnderline })} />
        <ToolbarIconButton icon={<Strikethrough />} label="Strikethrough text" active={activeStrikethrough} preserveSelection onClick={() => updateAnnotationProp({ isStrikethrough: !activeStrikethrough })} />
      </div>
      <div className="flex items-center gap-0.5">
        <ToolbarIconButton icon={<AlignLeft />} label="Align left" active={activeTextAlign === 'left'} preserveSelection onClick={() => updateAnnotationProp({ textAlign: 'left' })} />
        <ToolbarIconButton icon={<AlignCenter />} label="Align center" active={activeTextAlign === 'center'} preserveSelection onClick={() => updateAnnotationProp({ textAlign: 'center' })} />
        <ToolbarIconButton icon={<AlignRight />} label="Align right" active={activeTextAlign === 'right'} preserveSelection onClick={() => updateAnnotationProp({ textAlign: 'right' })} />
        <ToolbarIconButton icon={<List />} label="Bulleted list" preserveSelection onClick={() => onToggleList('bullet')} />
        <ToolbarIconButton icon={<ListOrdered />} label="Numbered list" preserveSelection onClick={() => onToggleList('number')} />
      </div>
    </>
  );

  return (
    <div className="w-full">
        {/* ── EDIT (COMPRESS & CONVERT) TAB ── */}
        {activeTab === 'compress' && (
          <AdaptiveToolbarRow
            ariaLabel="Image edit controls"
            overflowTitle="More edit options"
            sections={[
              {
                id: 'strength',
                label: 'Strength',
                priority: 100,
                overflowEligible: false,
                minWidth: 215,
                content: (
                  <CompressionPresetSelector value={compressionPreset} onChange={applyCompressionPreset} compact />
                ),
              },
              {
                id: 'method',
                label: 'Method',
                priority: 90,
                minWidth: 205,
                content: (
                  <div className="w-40">
                    <GlideSelect
                      ariaLabel="Compression method"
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
                ),
              },
              {
                id: 'value',
                label: compressMethod === 'dpi' ? 'DPI' : compressMethod === 'target' ? 'Target' : undefined,
                priority: 80,
                minWidth: compressMethod === 'auto' ? 120 : compressMethod === 'dpi' ? 390 : 350,
                content:
                  compressMethod === 'auto' ? (
                    <ToolbarNumberInput
                      label="Quality"
                      suffix="%"
                      value={quality}
                      min={10}
                      max={100}
                      step={5}
                      onChange={v => updateSetting('quality', Math.round(v))}
                      className="w-28"
                    />
                  ) : compressMethod === 'dpi' ? (
                    <>
                      <ToolbarSegmented
                        ariaLabel="Image DPI preset"
                        value={String(dpi)}
                        onChange={v => updateSetting('dpi', Number(v))}
                        options={[72, 96, 150, 200, 300].map(presetDpi => ({
                          value: String(presetDpi),
                          label: String(presetDpi),
                        }))}
                      />
                      <ToolbarNumberInput
                        label="Quality"
                        suffix="%"
                        value={quality}
                        min={30}
                        max={100}
                        step={5}
                        onChange={v => updateSetting('quality', Math.round(v))}
                        className="w-28"
                      />
                    </>
                  ) : (
                    <>
                      <Input
                        type="number"
                        aria-label="Target file size"
                        placeholder="150"
                        value={targetSize}
                        onChange={(e) => updateSetting('targetSize', e.target.value)}
                        className="w-16 h-8 text-xs font-mono bg-[#151615] border-[var(--hw-border)] px-2 rounded-none"
                      />
                      <div className="w-20">
                        <GlideSelect
                          ariaLabel="Target size unit"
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
                          ariaLabel="Government or ID preset"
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
                    </>
                  ),
              },
              {
                id: 'format',
                label: 'Format',
                priority: 70,
                minWidth: 195,
                content: (
                  <div className="w-36">
                    <GlideSelect
                      ariaLabel="Output image format"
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
                ),
              },
              {
                id: 'exif',
                label: 'Privacy',
                priority: 45,
                minWidth: 145,
                content: (
                  <ToolbarToggle
                    checked={removeMetadata}
                    onChange={setRemoveMetadata}
                    label="Strip EXIF"
                    ariaLabel="Strip EXIF"
                  />
                ),
              },
            ]}
          />
        )}

        {/* ── TRANSFORM TAB ── */}
        {activeTab === 'transform' && (
          <AdaptiveToolbarRow
            ariaLabel="Image transform controls"
            overflowTitle="More transform options"
            sections={[
              {
                id: 'dimensions',
                label: 'Dimensions',
                priority: 95,
                minWidth: 270,
                content: (
                  <>
                    <Input
                      type="text"
                      inputMode="numeric"
                      placeholder="W"
                      aria-label="Width"
                      value={maxWidth}
                      onChange={e => handleWidthChange(e.target.value.replace(/[^\d]/g, ''))}
                      className="w-20 h-8 text-xs font-mono bg-[#151615] border-[var(--hw-border)] px-2 rounded-none tabular-nums text-center"
                    />
                    <ToolbarIconButton
                      icon={aspectRatioLocked ? <Lock /> : <Unlock />}
                      label="Lock aspect ratio"
                      tooltip={aspectRatioLocked ? 'Aspect ratio locked' : 'Aspect ratio unlocked'}
                      active={aspectRatioLocked}
                      onClick={() => updateSetting('aspectRatioLocked', !aspectRatioLocked)}
                    />
                    <Input
                      type="text"
                      inputMode="numeric"
                      placeholder="H"
                      aria-label="Height"
                      value={maxHeight}
                      onChange={e => handleHeightChange(e.target.value.replace(/[^\d]/g, ''))}
                      className="w-20 h-8 text-xs font-mono bg-[#151615] border-[var(--hw-border)] px-2 rounded-none tabular-nums text-center"
                    />
                  </>
                ),
              },
              ...(origWidth > 0
                ? [
                    {
                      id: 'scale',
                      label: 'Scale',
                      priority: 50,
                      minWidth: 140,
                      content: (
                        <div className="w-24">
                          <GlideSelect
                            value={String(Math.round(((parseInt(maxWidth || String(origWidth), 10) || origWidth) / origWidth) * 100))}
                            ariaLabel="Scale percentage"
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
                      ),
                    } satisfies AdaptiveToolbarSection,
                  ]
                : []),
              {
                id: 'rotate',
                label: 'Rotate',
                priority: 100,
                overflowEligible: false,
                minWidth: 120,
                content: (
                  <>
                    <ToolbarIconButton
                      icon={<RotateCcw />}
                      label="Rotate 90° left"
                      tooltip="Rotate 90° counter-clockwise"
                      onClick={() => updateSetting('rotation', (rotation + 270) % 360)}
                    />
                    <ToolbarIconButton
                      icon={<RotateCw />}
                      label="Rotate 90° right"
                      tooltip="Rotate 90° clockwise"
                      onClick={() => updateSetting('rotation', (rotation + 90) % 360)}
                    />
                  </>
                ),
              },
              {
                id: 'flip',
                label: 'Flip',
                priority: 85,
                minWidth: 105,
                content: (
                  <>
                    <ToolbarIconButton
                      icon={<FlipHorizontal />}
                      label="Flip horizontally"
                      tooltip="Flip horizontally"
                      active={flipH}
                      onClick={() => updateSetting('flipH', !flipH)}
                    />
                    <ToolbarIconButton
                      icon={<FlipVertical />}
                      label="Flip vertically"
                      tooltip="Flip vertically"
                      active={flipV}
                      onClick={() => updateSetting('flipV', !flipV)}
                    />
                  </>
                ),
              },
              {
                id: 'crop',
                cacheKey: cropApplied ? 'applied' : cropMode ? 'editing' : 'idle',
                priority: 95,
                overflowEligible: !cropMode,
                minWidth: cropMode ? 430 : 120,
                content: cropApplied ? (
                  <ToolbarButton
                    icon={<Crop />}
                    danger
                    onClick={revertImmediateCrop}
                    className="bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border-rose-500/30"
                  >
                    <span>Revert Crop</span>
                  </ToolbarButton>
                ) : cropMode ? (
                  <>
                    <div className="w-28">
                      <GlideSelect
                        value={cropAspect}
                        ariaLabel="Crop aspect ratio"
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
                    <ToolbarIconButton
                      icon={<Grid />}
                      label="Display grid"
                      tooltip="Rule of thirds grid"
                      active={displayGrid}
                      onClick={() => setDisplayGrid(!displayGrid)}
                    />
                    <ToolbarIconButton
                      icon={<Scan />}
                      label="Auto detect document borders"
                      tooltip="Auto-detect document borders"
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
                          }
                        }
                      }}
                    />
                    <ToolbarButton icon={<Crop />} active onClick={applyImmediateCrop}>
                      <span>Apply Crop</span>
                    </ToolbarButton>
                    <ToolbarButton onClick={() => setCropMode(false)}>
                      <span>Cancel</span>
                    </ToolbarButton>
                  </>
                ) : (
                  <ToolbarButton
                    icon={<Crop />}
                    onClick={() => {
                      setCropMode(true);
                      setTimeout(measureImage, 60);
                    }}
                  >
                    <span>Crop</span>
                  </ToolbarButton>
                ),
              },
            ]}
          />
        )}

        {/* ── EFFECTS (FILTERS & PRIVACY) TAB ── */}
        {activeTab === 'filter' && (
          <AdaptiveToolbarRow
            ariaLabel="Image effects and privacy controls"
            overflowTitle="More effects"
            sections={[
              {
                id: 'filters',
                label: 'Filters',
                priority: 100,
                overflowEligible: false,
                minWidth: 270,
                content: (
                  <>
                    <div className="w-52">
                      <GlideSelect
                        value={grayscale && (activeSettings?.scanEnhanceMode ?? 'none') === 'none' ? 'grayscale' : (activeSettings?.scanEnhanceMode ?? 'none')}
                        ariaLabel="Filter mode"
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
                    {activeSettings?.scanEnhanceMode === 'halftone' && (
                      <ToolbarPopover title="Halftone Options" triggerLabel="Dots" triggerIcon={<SlidersHorizontal />} triggerAriaLabel="Halftone options" width={236}>
                        <ToolbarNumberInput
                          label="Dot Size"
                          suffix="px"
                          value={activeSettings?.halftoneDotSize ?? 10}
                          min={4}
                          max={40}
                          step={1}
                          onChange={v => updateSetting('halftoneDotSize', Math.round(v))}
                        />
                        <ToolbarToggle
                          checked={activeSettings?.halftoneInvert ?? false}
                          onChange={checked => updateSetting('halftoneInvert', checked)}
                          label="Invert dots"
                          ariaLabel="Invert halftone dots"
                        />
                      </ToolbarPopover>
                    )}
                  </>
                ),
              },
              {
                id: 'privacy',
                label: 'Privacy',
                priority: 80,
                minWidth: blurRegions.length > 0 ? 370 : 250,
                content: (
                  <>
                    <ToolbarButton
                      icon={<ShieldAlert />}
                      disabled={detectingFaces || !imageRef.current}
                      tooltip="Auto-detect faces in image"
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
                    >
                      <span>{detectingFaces ? 'Scanning...' : 'Detect Faces'}</span>
                    </ToolbarButton>

                    <ToolbarButton
                      icon={<Plus />}
                      tooltip="Add manual privacy blur box"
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
                    >
                      <span>Blur Box</span>
                    </ToolbarButton>

                    {blurRegions.length > 0 && (
                      <>
                        <ToolbarPopover title="Blur Settings" triggerLabel={`Blur (${blurRegions.length})`} triggerIcon={<SlidersHorizontal />} triggerAriaLabel="Privacy blur settings" width={240}>
                          <ToolbarButton
                            onClick={() => {
                              const nextStyle = (blurRegions[0]?.style ?? 'pixelate') === 'pixelate' ? 'blur' : 'pixelate';
                              updateSetting('blurRegions', blurRegions.map(r => ({ ...r, style: nextStyle })));
                            }}
                          >
                            <span>Mode: {(blurRegions[0]?.style ?? 'pixelate') === 'pixelate' ? 'Pixelate' : 'Smooth Blur'}</span>
                          </ToolbarButton>
                          <ToolbarNumberInput
                            label="Strength"
                            value={blurRegions[0]?.strength ?? 14}
                            min={4}
                            max={32}
                            step={2}
                            onChange={v => {
                              const nextStrength = Math.round(v);
                              updateSetting('blurRegions', blurRegions.map(r => ({ ...r, strength: nextStrength })));
                            }}
                          />
                        </ToolbarPopover>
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
                              className="!h-8 !w-8 !px-0 border border-[var(--hw-border)]"
                            >
                              {null}
                            </HoldButton>
                          </span>
                        </WarmTooltip>
                      </>
                    )}
                  </>
                ),
              },
            ]}
          />
        )}

        {/* ── WATERMARK TAB ── */}
        {activeTab === 'watermark' && (
          <AdaptiveToolbarRow
            ariaLabel="Image watermark controls"
            overflowTitle="More watermark options"
            sections={[
              {
                id: 'wm-text',
                label: 'Text',
                priority: 100,
                overflowEligible: false,
                minWidth: 235,
                content: (
                  <input
                    type="text"
                    aria-label="Watermark text"
                    value={activeSettings?.watermarkText ?? ''}
                    onChange={e => updateSetting('watermarkText', e.target.value)}
                    placeholder="CONFIDENTIAL"
                    className="w-48 h-8 px-2.5 border border-[var(--hw-border)] bg-[#151615] text-xs font-mono text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-zinc-500"
                  />
                ),
              },
              {
                id: 'wm-position',
                label: 'Position',
                priority: 85,
                minWidth: 225,
                content: (
                  <div className="w-44">
                    <GlideSelect
                      value={activeSettings?.watermarkPosition ?? 'center'}
                      ariaLabel="Watermark position"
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
                ),
              },
              {
                id: 'wm-style',
                label: 'Style',
                priority: 75,
                minWidth: 120,
                content: (
                  <ToolbarPopover
                    title="Watermark Style"
                    triggerLabel="Style"
                    triggerIcon={<SlidersHorizontal />}
                    triggerAriaLabel="Watermark style"
                    triggerTooltip="Opacity, size, angle & color"
                    width={260}
                  >
                    <ToolbarNumberInput
                      label="Opacity"
                      suffix="%"
                      value={Math.round((activeSettings?.watermarkOpacity ?? 0.4) * 100)}
                      min={5}
                      max={100}
                      step={5}
                      onChange={v => updateSetting('watermarkOpacity', Math.round(v) / 100)}
                    />
                    <ToolbarNumberInput
                      label="Size"
                      suffix="px"
                      value={activeSettings?.watermarkFontSize ?? 48}
                      min={12}
                      max={200}
                      step={2}
                      onChange={v => updateSetting('watermarkFontSize', Math.round(v))}
                    />
                    <ToolbarNumberInput
                      label="Angle"
                      suffix="°"
                      value={activeSettings?.watermarkRotation ?? ((activeSettings?.watermarkPosition ?? 'center') === 'pattern' ? -30 : 0)}
                      min={-180}
                      max={180}
                      step={5}
                      onChange={v => updateSetting('watermarkRotation', Math.round(v))}
                    />
                    <div className="ctb-popover-row">
                      <span className="ctb-popover-row__label">Color</span>
                      <ToolbarColorPicker
                        label="Watermark"
                        value={activeSettings?.watermarkColor ?? '#ffffff'}
                        ariaLabel="Watermark color"
                        onChange={c => updateSetting('watermarkColor', c)}
                      />
                    </div>
                  </ToolbarPopover>
                ),
              },
            ]}
          />
        )}

        {/* ── ANNOTATE TAB (Contextual Text / Shape controls) ── */}
        {activeTab === 'annotate' && (
          <AdaptiveToolbarRow
            ariaLabel="Image annotation controls"
            overflowTitle="More annotation tools"
            sections={[
              {
                id: 'insert',
                label: 'Insert',
                priority: 100,
                overflowEligible: false,
                minWidth: 185,
                content: (
                  <>
                    <ToolbarIconButton icon={<MousePointer />} label="Select tool" tooltip="Select, move, resize, or double-click text to edit" active={canvasTool === 'select'} onClick={() => setCanvasTool('select')} />
                    <ToolbarIconButton icon={<Type />} label="Add Text" tooltip="Insert editable text box" active={canvasTool === 'text'} onClick={onAddText} onDoubleClick={() => setCanvasTool('text')} />
                    <ToolbarIconButton icon={<ImagePlus />} label="Upload Image" tooltip="Upload an image or logo overlay onto the canvas" onClick={onRequestOverlayImage} />
                    <ToolbarIconButton icon={<Highlighter />} label="Highlight tool" tooltip="Draw translucent highlight box" active={canvasTool === 'highlight'} onClick={() => setCanvasTool('highlight')} />
                  </>
                ),
              },
              {
                id: 'shapes',
                label: 'Shapes',
                priority: 90,
                minWidth: 185,
                content: (
                  <>
                    <ToolbarIconButton icon={<Square />} label="Rectangle tool" tooltip="Rectangle (hold Shift for square)" active={canvasTool === 'rectangle'} onClick={() => setCanvasTool('rectangle')} />
                    <ToolbarIconButton icon={<Circle />} label="Circle tool" tooltip="Circle / ellipse" active={canvasTool === 'circle'} onClick={() => setCanvasTool('circle')} />
                    <ToolbarIconButton icon={<Minus />} label="Line tool" tooltip="Straight line" active={canvasTool === 'line'} onClick={() => setCanvasTool('line')} />
                    <ToolbarIconButton icon={<ArrowRight />} label="Arrow tool" tooltip="Directional arrow" active={canvasTool === 'arrow'} onClick={() => setCanvasTool('arrow')} />
                  </>
                ),
              },
              {
                id: 'context-primary',
                label: isTextContext ? 'Text' : 'Style',
                priority: 80,
                minWidth: isTextContext ? 460 : 385,
                content: isTextContext ? annotationTextControls : annotationStyleControls,
              },
              {
                id: 'context-secondary',
                label: isTextContext ? 'Box' : 'Text',
                priority: 55,
                minWidth: 130,
                content: isTextContext ? (
                  <ToolbarPopover
                    title="Box & Opacity"
                    triggerLabel="Style"
                    triggerIcon={<SlidersHorizontal />}
                    triggerAriaLabel="Annotation box style"
                    triggerTooltip="Stroke, fill & opacity"
                    width={268}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      {annotationStyleControls}
                    </div>
                  </ToolbarPopover>
                ) : (
                  <ToolbarPopover
                    title="Text Formatting"
                    triggerLabel="Text Style"
                    triggerIcon={<Type />}
                    triggerAriaLabel="Annotation text formatting"
                    triggerTooltip="Font, size, color, emphasis, alignment & lists"
                    width={324}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      {annotationTextControls}
                    </div>
                  </ToolbarPopover>
                ),
              },
              ...(selectedObject || canvasObjectCount > 0
                ? [
                    {
                      id: 'objects',
                      label: `Objects (${canvasObjectCount})`,
                      priority: 95,
                      overflowEligible: false,
                      alignEnd: true,
                      minWidth: selectedObject ? 210 : 120,
                      content: (
                        <>
                          {selectedObject && (
                            <>
                              <ToolbarIconButton icon={<ArrowUp />} label="Bring forward" onClick={() => onMoveSelectedLayer('up')} />
                              <ToolbarIconButton icon={<ArrowDown />} label="Send backward" onClick={() => onMoveSelectedLayer('down')} />
                              <ToolbarIconButton icon={<Trash2 />} label="Delete selected annotation" danger onClick={onDeleteSelectedObject} />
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
                                  className="!h-8 !w-8 !px-0 border border-[var(--hw-border)]"
                                >
                                  {null}
                                </HoldButton>
                              </span>
                            </WarmTooltip>
                          )}
                        </>
                      ),
                    } satisfies AdaptiveToolbarSection,
                  ]
                : []),
            ]}
          />
        )}

        {/* ── IMAGE TO PDF TAB ── */}
        {activeTab === 'image-to-pdf' && (
          <AdaptiveToolbarRow
            ariaLabel="Images to PDF controls"
            overflowTitle="More page options"
            sections={[
              {
                id: 'scan',
                label: 'Scan',
                priority: 100,
                overflowEligible: false,
                minWidth: 205,
                content: (
                  <div className="w-40">
                    <GlideSelect
                      value={pdfFilter}
                      ariaLabel="Scan filter"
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
                ),
              },
              {
                id: 'page',
                label: 'Page',
                priority: 75,
                minWidth: 410,
                content: (
                  <>
                    <div className="w-32">
                      <GlideSelect
                        value={pdfPageSize}
                        ariaLabel="Page size"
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
                    <div className="w-32">
                      <GlideSelect
                        value={pdfOrientation}
                        ariaLabel="Orientation"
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
                    <div className="w-28">
                      <GlideSelect
                        value={pdfMargin}
                        ariaLabel="Margin"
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
                  </>
                ),
              },
              {
                id: 'rotation',
                label: 'Rotation',
                priority: 90,
                minWidth: 120,
                content: (
                  <>
                    <ToolbarIconButton
                      icon={<RotateCcw />}
                      label="Rotate left"
                      tooltip="Rotate selected page left"
                      onClick={() => updateSetting('rotation', (rotation + 270) % 360)}
                    />
                    <ToolbarIconButton
                      icon={<RotateCw />}
                      label="Rotate right"
                      tooltip="Rotate selected page right"
                      onClick={() => updateSetting('rotation', (rotation + 90) % 360)}
                    />
                  </>
                ),
              },
            ]}
          />
        )}
    </div>
  );
};
