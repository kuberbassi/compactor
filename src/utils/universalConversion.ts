import {
  audioFileToWav,
  canvasToBmp,
  canvasToIco,
  csvToHtmlTable,
  csvToJson,
  jsonToCsv,
  textToHtml,
} from './universalConverters';

export interface UniversalConversionResult {
  blob: Blob;
  name: string;
}

export type ConversionProgress = (percent: number, status: string) => void;

const outputName = (file: File, extension: string): string =>
  `${file.name.replace(/\.[^/.]+$/, '')}.${extension}`;

const canvasBlob = (canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> =>
  new Promise((resolve, reject) => {
    canvas.toBlob(
      blob => blob ? resolve(blob) : reject(new Error(`${type} conversion failed`)),
      type,
      quality,
    );
  });

export const convertUniversalFile = async (
  file: File,
  targetFormat: string,
  onProgress: ConversionProgress,
): Promise<UniversalConversionResult> => {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  const target = targetFormat.toLowerCase();

  onProgress(10, 'Analyzing file format headers...');

  if (['png', 'jpg', 'jpeg', 'webp', 'bmp', 'ico'].includes(target)
    && ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif', 'svg', 'avif', 'heic', 'heif'].includes(ext)) {
    onProgress(30, 'Loading image into the conversion pipeline...');
    const { loadImage } = await import('./image');
    const image = await loadImage(file);
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not create a 2D image context.');

    if (['jpg', 'jpeg', 'bmp'].includes(target)) {
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
    }
    context.drawImage(image, 0, 0);
    onProgress(70, `Encoding ${target.toUpperCase()}...`);

    let blob: Blob;
    if (target === 'png') blob = await canvasBlob(canvas, 'image/png');
    else if (target === 'webp') blob = await canvasBlob(canvas, 'image/webp', 1);
    else if (target === 'jpg' || target === 'jpeg') blob = await canvasBlob(canvas, 'image/jpeg', 0.98);
    else if (target === 'bmp') blob = canvasToBmp(canvas);
    else blob = canvasToIco(canvas, 256);
    return { blob, name: outputName(file, target) };
  }

  if (target === 'svg' && ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'gif'].includes(ext)) {
    onProgress(40, 'Tracing image contours into SVG paths...');
    const { traceImageToSvg } = await import('./svgTracer');
    const svg = await traceImageToSvg(file);
    return { blob: new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), name: outputName(file, 'svg') };
  }

  if (target === 'pdf' && ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'heic', 'heif'].includes(ext)) {
    onProgress(45, 'Compiling image into a PDF page...');
    let sourceImage = file;
    if (ext === 'heic' || ext === 'heif') {
      const { decodeHeicToStandardFile } = await import('./heic');
      sourceImage = await decodeHeicToStandardFile(file);
    }
    const { imagesToPdf } = await import('./pdf');
    return { blob: await imagesToPdf([sourceImage]), name: outputName(file, 'pdf') };
  }

  if (ext === 'docx' && target === 'pdf') {
    onProgress(30, 'Parsing Word content and building a PDF...');
    const { docxToPdf } = await import('./documentConverters');
    return {
      blob: await docxToPdf(file, (percent, status) => onProgress(percent, status)),
      name: outputName(file, 'pdf'),
    };
  }

  if (ext === 'docx' && (target === 'txt' || target === 'html')) {
    onProgress(35, `Parsing Word content into ${target.toUpperCase()}...`);
    const { docxToHtml, docxToText } = await import('./documentConverters');
    const content = target === 'txt' ? await docxToText(file) : await docxToHtml(file);
    return {
      blob: new Blob([content], { type: target === 'txt' ? 'text/plain;charset=utf-8' : 'text/html;charset=utf-8' }),
      name: outputName(file, target),
    };
  }

  if (target === 'docx' && ['txt', 'md'].includes(ext)) {
    onProgress(40, 'Building an editable Word document...');
    const { textToDocx } = await import('./documentConverters');
    return { blob: await textToDocx(await file.text(), file.name), name: outputName(file, 'docx') };
  }

  if (ext === 'pdf' && target === 'txt') {
    const { pdfToText } = await import('./documentConverters');
    const text = await pdfToText(file, (percent, status) => {
      onProgress(20 + Math.round(percent * 0.7), status);
    });
    return { blob: new Blob([text], { type: 'text/plain;charset=utf-8' }), name: outputName(file, 'txt') };
  }

  if (ext === 'pdf' && target === 'docx') {
    const { convertPdfToDocxWithDesktop } = await import('./desktopBridge');
    const nativeDocx = await convertPdfToDocxWithDesktop(file);
    if (nativeDocx) {
      onProgress(100, 'Converted PDF to Word with LibreOffice');
      return { blob: nativeDocx, name: outputName(file, 'docx') };
    }
    const { pdfToText, textToDocx } = await import('./documentConverters');
    const text = await pdfToText(file, (percent, status) => {
      onProgress(15 + Math.round(percent * 0.55), status);
    });
    onProgress(80, 'Building Word (.docx) document...');
    return { blob: await textToDocx(text, file.name), name: outputName(file, 'docx') };
  }

  if (target === 'pdf' && ['txt', 'md', 'html', 'json', 'csv'].includes(ext)) {
    onProgress(40, 'Compiling document content into PDF...');
    const { markdownToPdf, textToPdf } = await import('./pdf');
    const convert = ext === 'md' ? markdownToPdf : textToPdf;
    return { blob: await convert(await file.text(), file.name), name: outputName(file, 'pdf') };
  }

  if (target === 'wav' && ['mp3', 'aac', 'm4a', 'flac', 'ogg', 'opus', 'weba', 'wav', 'aiff', 'aif'].includes(ext)) {
    onProgress(40, 'Decoding audio samples into WAV...');
    return { blob: await audioFileToWav(file), name: outputName(file, 'wav') };
  }

  if (target === 'json' && (ext === 'csv' || ext === 'txt')) {
    onProgress(45, 'Parsing rows into JSON objects...');
    return { blob: new Blob([csvToJson(await file.text())], { type: 'application/json' }), name: outputName(file, 'json') };
  }

  if (target === 'csv' && (ext === 'json' || ext === 'txt')) {
    onProgress(45, 'Structuring data into CSV rows...');
    return { blob: new Blob([jsonToCsv(await file.text())], { type: 'text/csv' }), name: outputName(file, 'csv') };
  }

  if (target === 'html' && (ext === 'csv' || ext === 'txt' || ext === 'md')) {
    onProgress(45, 'Formatting content into a semantic HTML document...');
    const text = await file.text();
    const html = ext === 'csv' ? csvToHtmlTable(text, file.name) : textToHtml(text, file.name);
    return { blob: new Blob([html], { type: 'text/html' }), name: outputName(file, 'html') };
  }

  if (['xlsx', 'xls'].includes(ext) && target === 'pdf') {
    onProgress(30, 'Converting spreadsheet sheets into high-fidelity PDF tables...');
    const { xlsxToPdf } = await import('./officeConverters');
    const blob = await xlsxToPdf(file, (percent, status) => onProgress(percent, status));
    return { blob, name: outputName(file, 'pdf') };
  }

  if (['xlsx', 'xls'].includes(ext) && target === 'html') {
    onProgress(35, 'Converting spreadsheet into HTML tables...');
    const { xlsxToHtml } = await import('./officeConverters');
    const html = await xlsxToHtml(file);
    return { blob: new Blob([html], { type: 'text/html;charset=utf-8' }), name: outputName(file, 'html') };
  }

  if (['pptx', 'ppt'].includes(ext) && target === 'pdf') {
    onProgress(30, 'Rendering presentation slides into PDF...');
    const { pptxToPdf } = await import('./officeConverters');
    const blob = await pptxToPdf(file, (percent, status) => onProgress(percent, status));
    return { blob, name: outputName(file, 'pdf') };
  }

  if ([
    'mp4', 'webm', 'mov', 'avi', 'mkv', 'flv', 'vob', 'mpeg', 'mpg', 'ts', 'm2ts', 'wmv', 'asf', 'ogv', '3gp', '3g2', 'm4v', 'f4v',
    'mp3', 'wav', 'aac', 'ogg', 'flac', 'm4a', 'opus', 'weba', 'wma', 'aiff', 'aif', 'alac', 'mka', 'ac3', 'dts', 'amr', 'gif'
  ].includes(target)
    && [
    'mp4', 'webm', 'mov', 'avi', 'mkv', 'flv', 'vob', 'mpeg', 'mpg', 'ts', 'm2ts', 'wmv', 'asf', 'ogv', '3gp', '3g2', 'm4v', 'f4v',
    'mp3', 'wav', 'aac', 'm4a', 'ogg', 'opus', 'weba', 'flac', 'wma', 'aiff', 'aif', 'alac', 'mka', 'ac3', 'dts', 'amr'
  ].includes(ext)) {
    onProgress(20, 'Initializing the FFmpeg media engine...');
    const { getFFmpeg, transcodeFormatLossless } = await import('./ffmpeg');
    await getFFmpeg(() => {}, percent => onProgress(percent, 'Initializing the FFmpeg media engine...'));
    const result = await transcodeFormatLossless(
      file,
      target,
      () => {},
      percent => onProgress(percent, `Transcoding ${ext.toUpperCase()} to ${target.toUpperCase()}...`),
    );
    URL.revokeObjectURL(result.url);
    return { blob: result.blob, name: result.name };
  }

  throw new Error(`${ext.toUpperCase()} to ${target.toUpperCase()} is not supported by an installed conversion engine.`);
};
