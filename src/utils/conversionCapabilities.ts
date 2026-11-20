export const SUPPORTED_SOURCE_FORMATS = [
  'pdf', 'docx', 'pptx', 'xlsx', 'txt', 'md', 'csv', 'json', 'html',
  'png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif', 'svg', 'avif', 'heic', 'heif',
  'mp3', 'wav', 'aac', 'flac', 'm4a', 'ogg', 'opus', 'weba', 'wma', 'aiff', 'aif', 'alac', 'mka', 'ac3', 'dts', 'amr',
  'mp4', 'webm', 'mov', 'avi', 'mkv', 'flv', 'vob', 'mpeg', 'mpg', 'ts', 'm2ts', 'wmv', 'asf', 'ogv', '3gp', '3g2', 'm4v', 'f4v',
] as const;

export const isSupportedSourceFormat = (extension: string): boolean =>
  (SUPPORTED_SOURCE_FORMATS as readonly string[]).includes(extension.toLowerCase());

/** Engine-backed conversion pairs. */
export const getSupportedTargets = (extension: string): Set<string> => {
  const source = extension.toLowerCase();
  const targets = new Set<string>();

  const VIDEO_SOURCES = ['mp4', 'webm', 'mov', 'avi', 'mkv', 'flv', 'vob', 'mpeg', 'mpg', 'ts', 'm2ts', 'wmv', 'asf', 'ogv', '3gp', '3g2', 'm4v', 'f4v'];
  const AUDIO_SOURCES = ['mp3', 'wav', 'aac', 'flac', 'm4a', 'ogg', 'opus', 'weba', 'wma', 'aiff', 'aif', 'alac', 'mka', 'ac3', 'dts', 'amr'];

  if (['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif', 'svg', 'avif', 'heic', 'heif'].includes(source)) {
    ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'ico', 'svg'].forEach(target => targets.add(target));
    if (['avif', 'svg', 'heic', 'heif'].includes(source)) targets.delete('svg');
    if (['png', 'jpg', 'jpeg', 'webp', 'bmp', 'heic', 'heif'].includes(source)) targets.add('pdf');
  } else if (source === 'pdf') {
    targets.add('txt');
    targets.add('docx');
  } else if (source === 'docx') {
    ['pdf', 'txt', 'html'].forEach(target => targets.add(target));
  } else if (source === 'xlsx') {
    ['pdf', 'html'].forEach(target => targets.add(target));
  } else if (source === 'pptx') {
    targets.add('pdf');
  } else if (['txt', 'md'].includes(source)) {
    ['pdf', 'docx', 'html'].forEach(target => targets.add(target));
  } else if (source === 'html') {
    targets.add('pdf');
  } else if (source === 'csv') {
    ['json', 'html', 'pdf'].forEach(target => targets.add(target));
  } else if (source === 'json') {
    ['csv', 'pdf'].forEach(target => targets.add(target));
  } else if (VIDEO_SOURCES.includes(source)) {
    // Video → all video containers + audio extraction
    ['mp4', 'webm', 'mov', 'mkv', 'avi', 'flv', 'mpeg', 'mpg', 'ts', 'm2ts', 'wmv', 'ogv', '3gp', 'm4v', 'gif',
     'mp3', 'wav', 'aac', 'flac', 'm4a', 'ogg', 'opus', 'weba', 'wma', 'aiff', 'alac', 'ac3'].forEach(target => targets.add(target));
  } else if (AUDIO_SOURCES.includes(source)) {
    // Audio → audio codecs only (no video synthesis)
    ['mp3', 'wav', 'aac', 'flac', 'm4a', 'ogg', 'opus', 'weba', 'wma', 'aiff', 'alac', 'ac3'].forEach(target => targets.add(target));
  }

  if (targets.size > 1) targets.delete(source);
  return targets;
};

export const getFileExtension = (file: Pick<File, 'name'>): string =>
  file.name.split('.').pop()?.toLowerCase() || '';

const MIME_FORMAT_LABELS: Record<string, string> = {
  'audio/mpeg': 'MP3',
  'audio/mp4': 'M4A',
  'audio/x-m4a': 'M4A',
  'video/quicktime': 'MOV',
  'video/x-matroska': 'MKV',
  'image/jpeg': 'JPG',
  'image/heic': 'HEIC',
  'image/heif': 'HEIF',
};

/** User-facing format label. Extensions are more specific than MIME families. */
export const getFileFormatLabel = (file: Pick<File, 'name' | 'type'>): string => {
  const extension = getFileExtension(file);
  if (extension && extension !== file.name.toLowerCase()) return extension.toUpperCase();

  const mime = file.type.toLowerCase();
  return MIME_FORMAT_LABELS[mime] || mime.split('/')[1]?.replace(/^x-/, '').toUpperCase() || 'MEDIA';
};

export const getCommonSupportedTargets = (files: Array<Pick<File, 'name'>>): Set<string> => {
  if (files.length === 0) return new Set();
  const [first, ...rest] = files;
  const common = getSupportedTargets(getFileExtension(first));
  rest.forEach(file => {
    const targets = getSupportedTargets(getFileExtension(file));
    Array.from(common).forEach(target => {
      if (!targets.has(target)) common.delete(target);
    });
  });
  return common;
};

export const getPreferredTarget = (files: Array<Pick<File, 'name'>>, targets: Set<string>): string => {
  if (files.length === 1) {
    const preferred: Record<string, string> = {
      png: 'webp', jpg: 'png', jpeg: 'png', heic: 'jpg', heif: 'jpg', mp4: 'mp3', mov: 'mp3', webm: 'mp3', csv: 'json', json: 'csv',
    };
    const preferredFormat = preferred[getFileExtension(files[0])];
    if (preferredFormat && targets.has(preferredFormat)) return preferredFormat;
  }
  return Array.from(targets)[0] || '';
};

export const getConversionLimitation = (extension: string): string => {
  const source = extension.toLowerCase();
  if (['pdf', 'docx', 'pptx', 'xlsx'].includes(source)) return 'Complex layouts, fonts, and embedded objects may not reproduce exactly.';
  if (['mp4', 'webm', 'mov', 'avi', 'mkv'].includes(source)) return 'Media conversion can use significant memory. Keep this tab open while processing.';
  if (['mp3', 'wav', 'aac', 'flac', 'm4a', 'ogg'].includes(source)) return 'Audio conversion may change codec-specific metadata.';
  if (['svg', 'gif', 'avif'].includes(source)) return 'Animation or vector detail may be flattened for raster outputs.';
  return 'Conversion runs locally. Review the downloaded result before replacing the original.';
};
