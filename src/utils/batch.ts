import { notifyExportSuccess } from '../components/Common/ExportToastHost';

export type CompressionPreset = 'light' | 'balanced' | 'maximum';

export interface DownloadableResult {
  url: string;
  name: string;
  blob?: Blob;
}

export const downloadResult = (
  result: DownloadableResult,
  options?: { silent?: boolean },
): void => {
  if (!result.name || (!result.blob && !result.url)) {
    throw new Error('The exported file is unavailable. Please run the export again.');
  }

  const temporaryUrl = result.blob ? URL.createObjectURL(result.blob) : null;
  const anchor = document.createElement('a');
  anchor.href = temporaryUrl || result.url;
  anchor.download = result.name;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();

  if (!options?.silent) {
    notifyExportSuccess(`Downloaded ${result.name}`, 'Saved locally on your device.');
  }

  if (temporaryUrl) {
    window.setTimeout(() => URL.revokeObjectURL(temporaryUrl), 2000);
  }
};

export const fileIdentity = (file: File): string =>
  `${file.name.toLocaleLowerCase()}:${file.size}:${file.lastModified}`;

export const appendUniqueFiles = (current: File[], incoming: File[]): File[] => {
  const seen = new Set(current.map(fileIdentity));
  return [
    ...current,
    ...incoming.filter(file => {
      const key = fileIdentity(file);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }),
  ];
};

export const makeUniqueNames = (names: string[]): string[] => {
  const used = new Set<string>();
  return names.map(name => {
    const dot = name.lastIndexOf('.');
    const base = dot > 0 ? name.slice(0, dot) : name;
    const extension = dot > 0 ? name.slice(dot) : '';
    let candidate = name;
    let suffix = 1;
    while (used.has(candidate.toLocaleLowerCase())) {
      candidate = `${base} (${suffix++})${extension}`;
    }
    used.add(candidate.toLocaleLowerCase());
    return candidate;
  });
};

export const downloadAll = (results: DownloadableResult[]): void => {
  const names = makeUniqueNames(results.map(result => result.name));
  results.forEach((result, index) => {
    window.setTimeout(() => {
      downloadResult({ ...result, name: names[index] }, { silent: true });
    }, index * 180);
  });
  if (results.length > 0) {
    notifyExportSuccess(
      `Downloading ${results.length} ${results.length === 1 ? 'file' : 'files'}`,
      'Files are saving locally on your device.',
    );
  }
};

export const shareResult = async (result: DownloadableResult): Promise<boolean> => {
  if (!result.blob || !navigator.share) return false;
  const file = new File([result.blob], result.name, { type: result.blob.type });
  if (navigator.canShare && !navigator.canShare({ files: [file] })) return false;
  await navigator.share({ files: [file], title: result.name });
  return true;
};

export const getSizeSummary = (
  items: Array<{ originalSize: number; newSize: number }>
) => {
  const originalSize = items.reduce((total, item) => total + item.originalSize, 0);
  const newSize = items.reduce((total, item) => total + item.newSize, 0);
  const savedSize = Math.max(0, originalSize - newSize);
  const savedPercent = originalSize > 0 ? Math.round((savedSize / originalSize) * 100) : 0;
  return { originalSize, newSize, savedSize, savedPercent };
};

export const loadSetting = <T>(key: string, fallback: T): T => {
  try {
    const saved = localStorage.getItem(key);
    return saved === null ? fallback : JSON.parse(saved) as T;
  } catch {
    return fallback;
  }
};

export const saveSetting = <T>(key: string, value: T): void => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Settings persistence must never block compression.
  }
};

export const isEditableShortcutTarget = (target: EventTarget | null): boolean => {
  const element = target as HTMLElement | null;
  return Boolean(element?.closest('input, textarea, select, [contenteditable="true"]'));
};

/**
 * Packs all provided results into a ZIP file and triggers a download.
 * Uses fflate's streaming Zip/ZipPassThrough so large batches never buffer all entries in RAM at once.
 */
export const downloadAsZip = async (
  results: DownloadableResult[],
  zipName: string = 'compactor-results.zip'
): Promise<void> => {
  const { Zip, ZipPassThrough } = await import('fflate');
  const names = makeUniqueNames(results.map(r => r.name));

  const zipChunks: BlobPart[] = [];
  let finalizeError: unknown = null;
  let resolveDone!: () => void;
  let rejectDone!: (reason?: unknown) => void;
  const finished = new Promise<void>((resolve, reject) => {
    resolveDone = resolve;
    rejectDone = reject;
  });

  const archive = new Zip((err, chunk, final) => {
    if (err) {
      finalizeError = err;
      rejectDone(err);
      return;
    }
    if (chunk && chunk.byteLength > 0) {
      zipChunks.push(new Uint8Array(chunk));
    }
    if (final) {
      resolveDone();
    }
  });

  for (let i = 0; i < results.length; i += 1) {
    if (finalizeError) throw finalizeError;
    const item = results[i];
    const ab = item.blob
      ? await item.blob.arrayBuffer()
      : await (await fetch(item.url)).arrayBuffer();
    const entry = new ZipPassThrough(names[i]);
    archive.add(entry);
    entry.push(new Uint8Array(ab), true);
  }
  archive.end();
  await finished;

  const blob = new Blob(zipChunks, { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = zipName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  notifyExportSuccess(
    `Downloaded ${zipName}`,
    `Packed ${results.length} ${results.length === 1 ? 'file' : 'files'} locally.`,
  );
  setTimeout(() => URL.revokeObjectURL(url), 2000);
};
