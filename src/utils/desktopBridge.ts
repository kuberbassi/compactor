export interface DesktopCapabilities {
  isDesktop: boolean;
  engineVersion: string;
  hasFfmpeg: boolean;
  hasLibreOffice: boolean;
}

export interface DesktopImageOptions {
  quality: number;
  maxWidth?: number;
  maxHeight?: number;
  rotation?: number;
  flipH?: boolean;
  flipV?: boolean;
  grayscale?: boolean;
  dpi?: number;
  downsampleByDpi?: boolean;
  format?: string;
}

export interface DesktopImageResult {
  bytes: Uint8Array;
  width: number;
  height: number;
  mime: string;
}

let cachedCapabilities: DesktopCapabilities | null = null;

export function isTauriDesktop(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

async function invokeTauri<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(command, args);
}

export async function getDesktopCapabilities(): Promise<DesktopCapabilities> {
  if (!isTauriDesktop()) {
    return {
      isDesktop: false,
      engineVersion: 'web-wasm',
      hasFfmpeg: false,
      hasLibreOffice: false,
    };
  }
  if (cachedCapabilities) return cachedCapabilities;
  try {
    cachedCapabilities = await invokeTauri<DesktopCapabilities>('get_desktop_capabilities');
    return cachedCapabilities;
  } catch {
    return {
      isDesktop: true,
      engineVersion: 'desktop',
      hasFfmpeg: false,
      hasLibreOffice: false,
    };
  }
}

export async function convertOfficeToPdfWithDesktop(
  file: File,
  extension: string,
): Promise<Blob | null> {
  const caps = await getDesktopCapabilities();
  if (!caps.isDesktop || !caps.hasLibreOffice) return null;

  try {
    const bytes = Array.from(new Uint8Array(await file.arrayBuffer()));
    const pdfBytes = await invokeTauri<number[]>('native_convert_office_to_pdf', {
      bytes,
      extension,
    });
    return new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' });
  } catch {
    return null;
  }
}

export async function convertPdfToDocxWithDesktop(file: File): Promise<Blob | null> {
  const caps = await getDesktopCapabilities();
  if (!caps.isDesktop || !caps.hasLibreOffice) return null;

  try {
    const bytes = Array.from(new Uint8Array(await file.arrayBuffer()));
    const docxBytes = await invokeTauri<number[]>('native_convert_pdf_to_docx', { bytes });
    return new Blob([new Uint8Array(docxBytes)], {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
  } catch {
    return null;
  }
}

export async function compressPdfWithDesktop(
  bytes: Uint8Array,
  removeMetadata: boolean,
): Promise<Uint8Array | null> {
  if (!isTauriDesktop()) return null;
  try {
    const out = await invokeTauri<number[]>('native_compress_pdf', {
      bytes: Array.from(bytes),
      removeMetadata,
    });
    return new Uint8Array(out);
  } catch {
    return null;
  }
}

export async function mergePdfsWithDesktop(files: Uint8Array[]): Promise<Uint8Array | null> {
  if (!isTauriDesktop()) return null;
  try {
    const out = await invokeTauri<number[]>('native_merge_pdfs', {
      files: files.map((file) => Array.from(file)),
    });
    return new Uint8Array(out);
  } catch {
    return null;
  }
}

export async function runFfmpegWithDesktop(
  file: Blob,
  inputName: string,
  outputName: string,
  args: string[],
  outputMime: string,
): Promise<Blob | null> {
  const caps = await getDesktopCapabilities();
  if (!caps.isDesktop || !caps.hasFfmpeg) return null;

  const inputExt = inputName.split('.').pop()?.toLowerCase() || 'bin';
  const outputExt = outputName.split('.').pop()?.toLowerCase() || 'mp4';
  const mappedArgs = args.map((arg) =>
    arg === inputName ? '{INPUT}' : arg === outputName ? '{OUTPUT}' : arg,
  );

  try {
    const bytes = Array.from(new Uint8Array(await file.arrayBuffer()));
    const outBytes = await invokeTauri<number[]>('native_run_ffmpeg', {
      bytes,
      inputExt,
      outputExt,
      args: mappedArgs,
    });
    return new Blob([new Uint8Array(outBytes)], { type: outputMime });
  } catch {
    return null;
  }
}

export async function processImageWithDesktop(
  bytes: Uint8Array,
  options: DesktopImageOptions,
): Promise<DesktopImageResult | null> {
  if (!isTauriDesktop()) return null;
  try {
    const res = await invokeTauri<{
      bytes: number[];
      width: number;
      height: number;
      mime: string;
    }>('native_process_image', {
      bytes: Array.from(bytes),
      options: {
        quality: Math.max(1, Math.min(100, Math.round(options.quality))),
        maxWidth: options.maxWidth ?? null,
        maxHeight: options.maxHeight ?? null,
        rotation: options.rotation ?? 0,
        flipH: Boolean(options.flipH),
        flipV: Boolean(options.flipV),
        grayscale: Boolean(options.grayscale),
        dpi: options.dpi ?? null,
        downsampleByDpi: Boolean(options.downsampleByDpi),
        format: options.format ?? 'preserve',
      },
    });
    return {
      bytes: new Uint8Array(res.bytes),
      width: res.width,
      height: res.height,
      mime: res.mime,
    };
  } catch {
    return null;
  }
}
