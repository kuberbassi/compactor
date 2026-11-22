import type { ToolItem } from './types';
import { TOOL_ROUTES } from '../../config/toolRouteData';

const TOOL_OVERRIDES: ToolItem[] = [
  // VIDEO
  {
    id: 'video-compressor',
    title: 'Compress a video',
    subtitle: 'MP4 · WebM · MOV',
    description: 'Make videos smaller for chat or web.',
    category: 'VIDEO',
    tags: ['Discord ≤10MB', 'WhatsApp ≤16MB', 'TikTok & Insta'],
    illustrationType: 'video-compress'
  },
  {
    id: 'video-to-audio',
    title: 'Video to audio',
    subtitle: 'MP3 · AAC · WAV',
    description: 'Pull audio track out of a video.',
    category: 'VIDEO',
    tags: ['MP3 / AAC Output', 'Strip Video Track', 'High Quality'],
    illustrationType: 'video-audio'
  },
  {
    id: 'video-to-gif',
    title: 'Video to GIF',
    subtitle: 'Animated GIF',
    description: 'Turn video clips into looping GIFs.',
    category: 'VIDEO',
    tags: ['Animated GIF', 'High Quality Palette', 'Fps Control'],
    illustrationType: 'video-gif'
  },
  {
    id: 'video-mute',
    title: 'Mute video',
    subtitle: 'Strip audio',
    description: 'Remove sound from video files fast.',
    category: 'VIDEO',
    tags: ['Strip Audio', 'Zero Loss', 'Fast Save'],
    illustrationType: 'video-mute'
  },
  {
    id: 'video-trim',
    title: 'Trim video',
    subtitle: 'Clip cutter',
    description: 'Cut and join segments from a video.',
    category: 'VIDEO',
    tags: ['Cut Clip', 'Join Segments', 'Timeline'],
    illustrationType: 'video-compress'
  },
  {
    id: 'video-convert',
    title: 'Convert video',
    subtitle: 'MP4 · MKV · AVI',
    description: 'Switch video file formats locally.',
    category: 'VIDEO',
    tags: ['MP4', 'WebM', 'MOV', 'MKV'],
    illustrationType: 'video-compress'
  },

  // PDF
  {
    id: 'pdf-edit',
    title: 'Edit PDF',
    subtitle: 'Canvas editor',
    description: 'Add text, shapes, stamps, and redactions.',
    category: 'PDF',
    tags: ['Text & Shapes', 'Redaction', 'Stamps & Watermarks', 'Private Export'],
    illustrationType: 'pdf-edit'
  },
  {
    id: 'pdf-organize',
    title: 'Organize Pages',
    subtitle: 'Page grid',
    description: 'Reorder, rotate, or delete PDF pages.',
    category: 'PDF',
    tags: ['Visual Page Grid', 'Rotate Pages', 'Extract Selection'],
    illustrationType: 'pdf-organize'
  },
  {
    id: 'pdf-merge',
    title: 'Merge PDF',
    subtitle: 'Multi-file join',
    description: 'Combine multiple PDFs into one file.',
    category: 'PDF',
    tags: ['Combine Files', 'Drag Reorder', 'Fast Merge'],
    illustrationType: 'pdf-merge'
  },
  {
    id: 'pdf-split',
    title: 'Split PDF',
    subtitle: 'Page ranges',
    description: 'Pull selected pages into new PDFs.',
    category: 'PDF',
    tags: ['Extract Ranges', 'Split by Pages', 'Instant Export'],
    illustrationType: 'pdf-split'
  },
  {
    id: 'pdf-crop-tool',
    title: 'Crop Margins',
    subtitle: 'Edge trim',
    description: 'Trim extra white margins off pages.',
    category: 'PDF',
    tags: ['Crop Margins', 'Custom Bounding', 'All Pages'],
    illustrationType: 'pdf-crop'
  },
  {
    id: 'pdf-compress',
    title: 'Compress PDF',
    subtitle: 'DPI · lossless',
    description: 'Shrink PDF size while staying sharp.',
    category: 'PDF',
    tags: ['DPI Control', 'Shrink MB Size', 'Vector Quality'],
    illustrationType: 'pdf-compress'
  },
  {
    id: 'pdf-stamps',
    title: 'Stamp PDF',
    subtitle: 'Page stamps',
    description: 'Stamp Approved, Draft, or Confidential.',
    category: 'PDF',
    tags: ['Approved', 'Confidential', 'Draft'],
    illustrationType: 'pdf-edit'
  },
  {
    id: 'pdf-redact',
    title: 'Redact PDF',
    subtitle: 'Permanent hide',
    description: 'Black out sensitive text for good.',
    category: 'PDF',
    tags: ['Redact', 'Blackout', 'Hide'],
    illustrationType: 'pdf-edit'
  },
  {
    id: 'pdf-flatten-forms',
    title: 'Flatten Forms',
    subtitle: 'Lock inputs',
    description: 'Lock interactive form fields in place.',
    category: 'PDF',
    tags: ['Form Fields', 'Static Vector'],
    illustrationType: 'pdf-protect'
  },
  {
    id: 'pdf-flatten-entire',
    title: 'Flatten Entire PDF',
    subtitle: 'Raster pages',
    description: 'Convert pages to flat uneditable images.',
    category: 'PDF',
    tags: ['Flatten', 'Rasterize'],
    illustrationType: 'pdf-protect'
  },
  {
    id: 'pdf-flatten',
    title: 'Flatten PDF',
    subtitle: 'Forms · pages',
    description: 'Make PDF forms or pages non-editable.',
    category: 'PDF',
    tags: ['Flatten', 'Non-editable'],
    illustrationType: 'pdf-protect'
  },
  {
    id: 'pdf-ocr',
    title: 'OCR PDF',
    subtitle: 'Text recognition',
    description: 'Turn scanned pages into searchable text.',
    category: 'PDF',
    tags: ['OCR', 'Searchable PDF'],
    illustrationType: 'pdf-text'
  },
  {
    id: 'pdf-sign',
    title: 'Sign PDF',
    subtitle: 'Quick signature',
    description: 'Add your signature onto any page.',
    category: 'PDF',
    tags: ['Signature', 'Sign Document'],
    illustrationType: 'pdf-edit'
  },
  {
    id: 'pdf-watermark',
    title: 'Watermark PDF',
    subtitle: 'Page overlay',
    description: 'Overlay angled watermark text on pages.',
    category: 'PDF',
    tags: ['Watermark', 'Pattern'],
    illustrationType: 'pdf-edit'
  },
  {
    id: 'pdf-protect',
    title: 'PDF Security',
    subtitle: 'Security suite',
    description: 'Lock, unlock, flatten, OCR & clean info.',
    category: 'PDF',
    tags: ['Password Protection', 'Unlock PDF', 'Flatten PDF', 'OCR', 'Remove Metadata', 'Make uneditable'],
    illustrationType: 'pdf-protect'
  },
  {
    id: 'pdf-unlock',
    title: 'Unlock PDF',
    subtitle: 'Password clear',
    description: 'Remove known password from a PDF.',
    category: 'PDF',
    tags: ['Unlock', 'Decrypt'],
    illustrationType: 'pdf-protect'
  },
  {
    id: 'pdf-extract-text',
    title: 'Extract PDF Text',
    subtitle: 'Plain .txt',
    description: 'Pull raw text out of a PDF.',
    category: 'PDF',
    tags: ['Extract Text', 'TXT'],
    illustrationType: 'pdf-text'
  },
  {
    id: 'pdf-remove-blank-pages',
    title: 'Remove Blank Pages',
    subtitle: 'Auto cleanup',
    description: 'Detect and delete empty white pages.',
    category: 'PDF',
    tags: ['Blank Pages', 'Clean'],
    illustrationType: 'pdf-organize'
  },
  {
    id: 'pdf-remove-metadata',
    title: 'Strip PDF Info',
    subtitle: 'Privacy clean',
    description: 'Wipe author, dates & hidden tags.',
    category: 'PDF',
    tags: ['Metadata', 'Privacy', 'XMP'],
    illustrationType: 'pdf-protect'
  },
  {
    id: 'pdf-page-numbers',
    title: 'Page Numbers',
    subtitle: 'Header · footer',
    description: 'Add automatic numbering to pages.',
    category: 'PDF',
    tags: ['Header/Footer', 'Custom Start', 'Page Count'],
    illustrationType: 'pdf-numbers'
  },
  {
    id: 'pdf-to-image',
    title: 'PDF to Images',
    subtitle: 'PNG · JPG',
    description: 'Export PDF pages as sharp images.',
    category: 'PDF',
    tags: ['300 DPI Export', 'PNG & JPG', 'High Quality'],
    illustrationType: 'pdf-images'
  },
  {
    id: 'pdf-jpg-to-pdf',
    title: 'Images to PDF',
    subtitle: 'Photo binder',
    description: 'Turn JPG or PNG photos into a PDF.',
    category: 'IMAGE',
    tags: ['Scan Filter', 'Image to PDF', 'Layout Control'],
    illustrationType: 'pdf-images'
  },
  {
    id: 'pdf-word-to-pdf',
    title: 'Markdown to PDF',
    subtitle: 'Live .md editor',
    description: 'Write Markdown and export clean PDF.',
    category: 'PDF',
    tags: ['Markdown Editor', 'Rich Toolbar', 'Split Preview', 'PDF Compile'],
    illustrationType: 'pdf-text'
  },
  {
    id: 'pdf-to-word',
    title: 'PDF to Markdown',
    subtitle: 'Markdown .md',
    description: 'Extract PDF text into a .md file.',
    category: 'PDF',
    tags: ['Markdown Text', 'Extract Text Layer', 'Real Text'],
    illustrationType: 'pdf-text'
  },

  // IMAGE
  {
    id: 'image-optimizer',
    title: 'Image Compressor',
    subtitle: 'JPG · PNG · WebP · HEIC',
    description: 'Compress, resize, crop, or blur photos.',
    category: 'IMAGE',
    tags: ['AVIF / WebP / PNG', 'Split Comparison', 'Pixelating Brush'],
    illustrationType: 'image-edit'
  },
  {
    id: 'image-resize',
    title: 'Resize Images',
    subtitle: 'Width · height',
    description: 'Scale photos to exact pixel dimensions.',
    category: 'IMAGE',
    tags: ['Resize', 'Scale'],
    illustrationType: 'image-edit'
  },
  {
    id: 'image-crop',
    title: 'Crop Images',
    subtitle: 'Ratio · box',
    description: 'Trim images to any frame or ratio.',
    category: 'IMAGE',
    tags: ['Crop', 'Aspect Ratio'],
    illustrationType: 'image-edit'
  },
  {
    id: 'image-convert',
    title: 'Convert Images',
    subtitle: 'Format batch',
    description: 'Convert between JPG, PNG, WebP, HEIC.',
    category: 'IMAGE',
    tags: ['HEIC', 'WebP', 'PNG', 'JPG'],
    illustrationType: 'image-edit'
  },
  {
    id: 'image-watermark',
    title: 'Watermark Images',
    subtitle: 'Batch overlay',
    description: 'Add text or tile watermarks to photos.',
    category: 'IMAGE',
    tags: ['Watermark', 'Overlay'],
    illustrationType: 'image-edit'
  },
  {
    id: 'rasterbator',
    title: 'Make a Poster',
    subtitle: 'A4 / A3 wall tiles',
    description: 'Split big photos into printable poster sheets.',
    category: 'IMAGE',
    tags: ['Multi-Page Grid', 'A4 / A3 Tiles', 'Print Crop Guides'],
    illustrationType: 'poster'
  },

  // AUDIO & CONVERT
  {
    id: 'audio-optimizer',
    title: 'Compress audio',
    subtitle: 'MP3 · WAV · FLAC',
    description: 'Trim or compress tracks cleanly.',
    category: 'AUDIO & CONVERT',
    tags: ['MP3 / WAV / FLAC', 'Bitrate Control', 'Lossless Compression', 'Audio Trimming'],
    illustrationType: 'audio-compress'
  },
  {
    id: 'audio-joiner',
    title: 'Join Audio',
    subtitle: 'Track combiner',
    description: 'Merge multiple audio tracks in order.',
    category: 'AUDIO & CONVERT',
    tags: ['Merge Audio Tracks', 'Reorder Queue', 'WAV / MP3 Output'],
    illustrationType: 'audio-joiner'
  },
  {
    id: 'audio-bpm-finder',
    title: 'Find Key & BPM',
    subtitle: 'Camelot · tempo',
    description: 'Detect musical key and track BPM.',
    category: 'AUDIO & CONVERT',
    tags: ['BPM Detector', 'Key Identification', 'Camelot Wheel'],
    illustrationType: 'audio-bpm-finder'
  },
  {
    id: 'audio-pitch-speed',
    title: 'Pitch & Speed',
    subtitle: '-12 to +12 st',
    description: 'Shift musical key and playback speed.',
    category: 'AUDIO & CONVERT',
    tags: ['Pitch Shift', 'Speed 0.5x-2.0x', 'Semitone Transpose'],
    illustrationType: 'audio-pitch-speed'
  },
  {
    id: 'universal-converter',
    title: 'Convert a file',
    subtitle: 'Multi-format',
    description: 'Convert docs, video, audio & data files.',
    category: 'AUDIO & CONVERT',
    tags: ['Layout-Preserved Word', 'Scanned PDF OCR', 'Zero Uploads'],
    illustrationType: 'convert'
  },
  {
    id: 'convert-word-to-pdf',
    title: 'Word to PDF Converter',
    subtitle: 'DOCX -> PDF',
    description: 'Turn Word .docx documents into PDFs.',
    category: 'AUDIO & CONVERT',
    tags: ['DOCX', 'Word to PDF'],
    illustrationType: 'convert'
  },
  {
    id: 'metadata-editor',
    title: 'Edit metadata',
    subtitle: 'EXIF · ID3 tags',
    description: 'View, edit, or strip GPS & file tags.',
    category: 'AUDIO & CONVERT',
    tags: ['Album Artwork', 'Music ID3 Tags', 'Privacy Stripper'],
    illustrationType: 'metadata'
  },
  {
    id: 'archive-hash-tool',
    title: 'Archive & Hash',
    subtitle: 'ZIP · SHA-256',
    description: 'Create/extract ZIPs or verify file hashes.',
    category: 'AUDIO & CONVERT',
    tags: ['ZIP', 'SHA-256', 'Checksum'],
    illustrationType: 'metadata'
  }
];

const categoryForTool = (id: string): ToolItem['category'] => {
  if (id.startsWith('video-')) return 'VIDEO';
  if (id.startsWith('image-') || id === 'rasterbator' || id === 'pdf-jpg-to-pdf') return 'IMAGE';
  if (id.startsWith('audio-') || id.startsWith('convert-') || id === 'universal-converter' || id === 'metadata-editor' || id === 'archive-hash-tool') return 'AUDIO & CONVERT';
  return 'PDF';
};

const overridesById = new Map(TOOL_OVERRIDES.map(tool => [tool.id, tool]));

/**
 * The public route registry is the source of truth for the homepage library.
 * Hand-authored entries retain richer copy while new routes automatically get
 * a functional card instead of silently disappearing from "All tools".
 */
export const TOOLS: ToolItem[] = TOOL_ROUTES.map(route => overridesById.get(route.id) || ({
  id: route.id,
  title: route.title,
  subtitle: route.description,
  description: route.description,
  category: categoryForTool(route.id),
  tags: route.title.split(/\s+/).filter(word => word.length > 2),
  illustrationType: route.id,
}));
