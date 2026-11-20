import type { ToolItem } from './types';
import { TOOL_ROUTES } from '../../config/toolRouteData';

const TOOL_OVERRIDES: ToolItem[] = [
  // VIDEO
  {
    id: 'video-compressor',
    title: 'Compress a video',
    subtitle: 'Smaller file size for sharing',
    description: 'Make video files lighter for WhatsApp (≤16MB), Discord (≤10MB), TikTok, or Instagram.',
    category: 'VIDEO',
    tags: ['Discord ≤10MB', 'WhatsApp ≤16MB', 'TikTok & Insta'],
    illustrationType: 'video-compress'
  },
  {
    id: 'video-to-audio',
    title: 'Video to audio',
    subtitle: 'Extract sound from video',
    description: 'Convert any video file into a standalone MP3 or AAC sound track.',
    category: 'VIDEO',
    tags: ['MP3 / AAC Output', 'Strip Video Track', 'High Quality'],
    illustrationType: 'video-audio'
  },
  {
    id: 'video-to-gif',
    title: 'Video to GIF',
    subtitle: 'Convert clips to animated GIFs',
    description: 'Turn video clips or segments into smooth, lightweight animated GIFs.',
    category: 'VIDEO',
    tags: ['Animated GIF', 'High Quality Palette', 'Fps Control'],
    illustrationType: 'video-gif'
  },
  {
    id: 'video-mute',
    title: 'Mute video',
    subtitle: 'Strip audio channel',
    description: 'Remove background audio from video files with zero re-encoding loss.',
    category: 'VIDEO',
    tags: ['Strip Audio', 'Zero Loss', 'Fast Save'],
    illustrationType: 'video-mute'
  },

  // PDF
  {
    id: 'pdf-edit',
    title: 'Edit PDF',
    subtitle: 'Text, shapes, redaction & watermarks',
    description: 'Add styled text, shapes, highlights, stamps, signatures, watermarks, and permanent redactions locally.',
    category: 'PDF',
    tags: ['Text & Shapes', 'Redaction', 'Stamps & Watermarks', 'Private Export'],
    illustrationType: 'pdf-edit'
  },
  {
    id: 'pdf-organize',
    title: 'Organize Pages',
    subtitle: 'Reorder & rotate pages',
    description: 'Rearrange, rotate, or delete PDF pages visually with clear thumbnails.',
    category: 'PDF',
    tags: ['Visual Page Grid', 'Rotate Pages', 'Extract Selection'],
    illustrationType: 'pdf-organize'
  },
  {
    id: 'pdf-merge',
    title: 'Merge PDF',
    subtitle: 'Combine multiple PDF files',
    description: 'Stitch multiple PDF documents together into a single organized file.',
    category: 'PDF',
    tags: ['Combine Files', 'Drag Reorder', 'Fast Merge'],
    illustrationType: 'pdf-merge'
  },
  {
    id: 'pdf-split',
    title: 'Split PDF',
    subtitle: 'Extract page ranges',
    description: 'Extract specific page ranges or split a large PDF into individual documents.',
    category: 'PDF',
    tags: ['Extract Ranges', 'Split by Pages', 'Instant Export'],
    illustrationType: 'pdf-split'
  },
  {
    id: 'pdf-crop-tool',
    title: 'Crop Margins',
    subtitle: 'Trim white margins',
    description: 'Crop unnecessary white borders off PDF pages for cleaner viewing.',
    category: 'PDF',
    tags: ['Crop Margins', 'Custom Bounding', 'All Pages'],
    illustrationType: 'pdf-crop'
  },
  {
    id: 'pdf-compress',
    title: 'Compress PDF',
    subtitle: 'Reduce document file size',
    description: 'Shrink PDF file sizes while keeping embedded image & text quality sharp.',
    category: 'PDF',
    tags: ['DPI Control', 'Shrink MB Size', 'Vector Quality'],
    illustrationType: 'pdf-compress'
  },
  {
    id: 'pdf-protect',
    title: 'PDF Security',
    subtitle: 'Protect, unlock, flatten & OCR',
    description: 'Protect or unlock a PDF, flatten forms or pages, make scans searchable, and remove private metadata.',
    category: 'PDF',
    tags: ['Password Protection', 'Unlock PDF', 'Flatten PDF', 'OCR', 'Remove Metadata'],
    illustrationType: 'pdf-protect'
  },
  {
    id: 'pdf-page-numbers',
    title: 'Page Numbers',
    subtitle: 'Add header or footer numbering',
    description: 'Number PDF pages automatically with customizable position and font style.',
    category: 'PDF',
    tags: ['Header/Footer', 'Custom Start', 'Page Count'],
    illustrationType: 'pdf-numbers'
  },
  {
    id: 'pdf-to-image',
    title: 'PDF to Images',
    subtitle: 'Export to PNG / JPG',
    description: 'Convert PDF pages into high-resolution 300 DPI PNG or JPEG image files.',
    category: 'PDF',
    tags: ['300 DPI Export', 'PNG & JPG', 'High Quality'],
    illustrationType: 'pdf-images'
  },
  {
    id: 'pdf-jpg-to-pdf',
    title: 'Images to PDF',
    subtitle: 'Convert images to PDF',
    description: 'Combine multiple image files (JPG, PNG) into a single polished PDF document.',
    category: 'IMAGE',
    tags: ['Scan Filter', 'Image to PDF', 'Layout Control'],
    illustrationType: 'pdf-images'
  },
  {
    id: 'pdf-word-to-pdf',
    title: 'Markdown to PDF',
    subtitle: 'Write Markdown & export PDF',
    description: 'Write Markdown with a formatting toolbar, live split preview, templates, and local PDF export.',
    category: 'PDF',
    tags: ['Markdown Editor', 'Rich Toolbar', 'Split Preview', 'PDF Compile'],
    illustrationType: 'pdf-text'
  },
  {
    id: 'pdf-to-word',
    title: 'PDF to Markdown',
    subtitle: 'Extract real text layer',
    description: 'Extract text layer from PDF documents directly to Markdown (.md).',
    category: 'PDF',
    tags: ['Markdown Text', 'Extract Text Layer', 'Real Text'],
    illustrationType: 'pdf-text'
  },

  // IMAGE
  {
    id: 'image-optimizer',
    title: 'Image Compressor',
    subtitle: 'Compress, resize & edit images',
    description: 'Compress photos, resize dimensions, or blur private details with split-screen preview.',
    category: 'IMAGE',
    tags: ['AVIF / WebP / PNG', 'Split Comparison', 'Pixelating Brush'],
    illustrationType: 'image-edit'
  },
  {
    id: 'rasterbator',
    title: 'Make a Poster',
    subtitle: 'Print big wall posters',
    description: 'Split one photo across multiple printable A4 or A3 grid pages.',
    category: 'IMAGE',
    tags: ['Multi-Page Grid', 'A4 / A3 Tiles', 'Print Crop Guides'],
    illustrationType: 'poster'
  },

  // AUDIO & CONVERT
  {
    id: 'audio-optimizer',
    title: 'Compress audio',
    subtitle: 'Reduce audio file size',
    description: 'Compress MP3, WAV, or FLAC audio files without losing sound quality.',
    category: 'AUDIO & CONVERT',
    tags: ['MP3 / WAV / FLAC', 'Bitrate Control', 'Lossless Compression', 'Audio Trimming'],
    illustrationType: 'audio-compress'
  },
  {
    id: 'audio-joiner',
    title: 'Join Audio',
    subtitle: 'Merge multiple audio files',
    description: 'Combine and merge multiple audio tracks sequentially into a single track.',
    category: 'AUDIO & CONVERT',
    tags: ['Merge Audio Tracks', 'Reorder Queue', 'WAV / MP3 Output'],
    illustrationType: 'audio-joiner'
  },
  {
    id: 'audio-bpm-finder',
    title: 'Find Key & BPM',
    subtitle: 'Detect Musical Key & Tempo',
    description: 'Analyze tempo (BPM), musical key and Camelot wheel code 100% client-side.',
    category: 'AUDIO & CONVERT',
    tags: ['BPM Detector', 'Key Identification', 'Camelot Wheel'],
    illustrationType: 'audio-bpm-finder'
  },
  {
    id: 'audio-pitch-speed',
    title: 'Pitch & Speed',
    subtitle: 'Transpose Pitch & Tempo',
    description: 'Adjust pitch (-12 to +12 semitones) and playback speed (0.5x to 2.0x).',
    category: 'AUDIO & CONVERT',
    tags: ['Pitch Shift', 'Speed 0.5x-2.0x', 'Semitone Transpose'],
    illustrationType: 'audio-pitch-speed'
  },
  {
    id: 'universal-converter',
    title: 'Convert a file',
    subtitle: 'Verified private file converter',
    description: 'Convert supported documents, images, audio, video, and data with real browser-based engines.',
    category: 'AUDIO & CONVERT',
    tags: ['Layout-Preserved Word', 'Scanned PDF OCR', 'Zero Uploads'],
    illustrationType: 'convert'
  },
  {
    id: 'metadata-editor',
    title: 'Edit metadata',
    subtitle: 'Camera EXIF & music tags',
    description: 'Edit camera details, artist info, or strip private location metadata.',
    category: 'AUDIO & CONVERT',
    tags: ['Album Artwork', 'Music ID3 Tags', 'Privacy Stripper'],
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
