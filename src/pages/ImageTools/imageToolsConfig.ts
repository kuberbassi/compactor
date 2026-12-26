import type { BlurRegion } from '../../utils/faceDetection';
import { 
  Sliders,
  PenTool,
  Expand as ResizeIcon, 
  Palette as FilterIcon, 
  FileText as PdfIcon,
  Droplets as WatermarkIcon,
} from 'lucide-react';

export interface FileSettings {
  quality: number;
  format: string;
  maxWidth: string;
  maxHeight: string;
  compressMethod: 'auto' | 'dpi' | 'target';
  dpi: number;
  targetSize: string;
  targetUnit: 'KB' | 'MB';
  aspectRatioLocked: boolean;
  origWidth: number;
  origHeight: number;
  rotation: number;
  flipH: boolean;
  flipV: boolean;
  cropAspect: string;
  grayscale: boolean;
  cropLeftPct: number;
  cropTopPct: number;
  cropWidthPct: number;
  cropHeightPct: number;
  cropApplied: boolean;
  // Watermark fields
  watermarkText: string;
  watermarkPosition: 'center' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'pattern';
  watermarkOpacity: number;
  watermarkFontSize: number;
  watermarkColor: string;
  watermarkRotation?: number;
  // Scan Cleanup & Halftone
  scanEnhanceMode: 'none' | 'smart-contrast' | 'crisp-bw' | 'halftone';
  halftoneDotSize: number;
  halftoneInvert: boolean;
  blurRegions?: BlurRegion[];
}

export const IMAGE_TABS = [
  { id: 'compress',    label: 'Compress & Convert', Icon: Sliders },
  { id: 'transform',   label: 'Transform',          Icon: ResizeIcon },
  { id: 'annotate',    label: 'Annotate',           Icon: PenTool },
  { id: 'filter',      label: 'Filters',            Icon: FilterIcon },
  { id: 'watermark',   label: 'Watermark',          Icon: WatermarkIcon },
  { id: 'image-to-pdf', label: 'To PDF',            Icon: PdfIcon },
] as const;

export type ImageTabId = typeof IMAGE_TABS[number]['id'];
export type LegacyImageTabId = ImageTabId | 'resize' | 'crop' | 'mirror' | 'rotate' | 'format';

export function normalizeImageTab(tab?: LegacyImageTabId): ImageTabId {
  if (tab === 'resize' || tab === 'crop' || tab === 'mirror' || tab === 'rotate') return 'transform';
  if (tab === 'format') return 'compress';
  return tab ?? 'compress';
}

export const DEFAULT_FILE_SETTINGS: FileSettings = {
  quality: 80,
  format: 'preserve',
  maxWidth: '',
  maxHeight: '',
  compressMethod: 'auto',
  dpi: 150,
  targetSize: '500',
  targetUnit: 'KB',
  aspectRatioLocked: true,
  origWidth: 0,
  origHeight: 0,
  rotation: 0,
  flipH: false,
  flipV: false,
  cropAspect: 'free',
  grayscale: false,
  cropLeftPct: 0,
  cropTopPct: 0,
  cropWidthPct: 100,
  cropHeightPct: 100,
  cropApplied: false,
  watermarkText: '',
  watermarkPosition: 'center',
  watermarkOpacity: 0.4,
  watermarkFontSize: 48,
  watermarkColor: '#ffffff',
  scanEnhanceMode: 'none',
  halftoneDotSize: 10,
  halftoneInvert: false,
};

export interface GovtIdPreset {
  id: string;
  label: string;
  spec: string;
  width: number;
  height: number;
  dpi: number;
  targetKB: number;
}

export const GOVT_ID_PRESETS: GovtIdPreset[] = [
  { id: 'india-upsc', label: 'India Passport / UPSC', spec: '3.5×4.5cm · 200 DPI · ≤50 KB', width: 276, height: 354, dpi: 200, targetKB: 50 },
  { id: 'india-sign', label: 'Govt Signature', spec: '3.5×1.5cm · 200 DPI · ≤20 KB', width: 276, height: 118, dpi: 200, targetKB: 20 },
  { id: 'us-visa', label: 'US Passport / Visa', spec: '2×2 in · 300 DPI · ≤240 KB', width: 600, height: 600, dpi: 300, targetKB: 240 },
  { id: 'uk-eu', label: 'UK / Schengen ID', spec: '35×45mm · 300 DPI · ≤200 KB', width: 413, height: 531, dpi: 300, targetKB: 200 },
];
