export function isHeicFile(file: Pick<File, 'name' | 'type'>): boolean {
  const name = file.name.toLowerCase();
  const type = (file.type || '').toLowerCase();
  return (
    name.endsWith('.heic') ||
    name.endsWith('.heif') ||
    type === 'image/heic' ||
    type === 'image/heif' ||
    type === 'image/heic-sequence' ||
    type === 'image/heif-sequence'
  );
}

/**
 * Lazily loads `heic-to` only when a HEIC/HEIF file is provided and decodes it
 * into a lossless PNG File so standard Canvas/Image/PDF pipelines can process it.
 */
export async function decodeHeicToStandardFile(file: File): Promise<File> {
  const { heicTo, isHeic } = await import('heic-to');
  const detectedHeic = await isHeic(file).catch(() => isHeicFile(file));
  if (!detectedHeic && !isHeicFile(file)) {
    return file;
  }

  const decodedBlob = await heicTo({
    blob: file,
    type: 'image/png',
    quality: 1,
  });

  const targetName = file.name.replace(/\.(heic|heif)$/i, '.png');
  return new File([decodedBlob], targetName === file.name ? `${file.name}.png` : targetName, {
    type: 'image/png',
    lastModified: file.lastModified,
  });
}
