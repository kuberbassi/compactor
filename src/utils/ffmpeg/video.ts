import { fetchFile } from '@ffmpeg/util';
import type { TrimSegment } from '../../components/Common/TrimTimeline';
import { getFFmpeg } from './core';

export interface VideoCompressOptions {
  crf: number;        // Constant Rate Factor (18-35). Higher = smaller file size, lower quality.
  scale: string;      // Scale preset e.g. '1280:720', '854:480', '640:360' or 'no-scale'
  preset: string;     // ffmpeg speed preset e.g. 'ultrafast', 'fast', 'medium'
  removeAudio: boolean;
  format: string;     // 'mp4' | 'webm' | 'gif'
  segments?: TrimSegment[];
  compileMode?: 'keep-selected' | 'cut-selected';
  videoBitrate?: string;
  audioBitrate?: string;
  frameRate?: number;
  duration?: number;  // Optional preloaded duration to skip metadata dry-run
  targetMaxMB?: number; // Strict platform size limit e.g. 9.5 for Discord, 15.5 for WhatsApp
  removeMetadata?: boolean;
  watermark?: Blob;
  rotation?: 0 | 90 | 180 | 270;
  flipH?: boolean;
  flipV?: boolean;
  streamCopy?: boolean;
  directSaveToDisk?: boolean;
  signal?: AbortSignal;
}

export const buildVideoTransformFilters = (options: Pick<VideoCompressOptions, 'scale' | 'rotation' | 'flipH' | 'flipV'>): string[] => {
  const filters: string[] = [];
  if (options.rotation === 90) filters.push('transpose=1');
  else if (options.rotation === 180) filters.push('transpose=1', 'transpose=1');
  else if (options.rotation === 270) filters.push('transpose=2');
  if (options.flipH) filters.push('hflip');
  if (options.flipV) filters.push('vflip');
  if (options.scale && options.scale !== 'no-scale') {
    filters.push(`scale=${options.scale}`);
  }
  return filters;
};

export interface VideoCompressResult {
  blob: Blob;
  url: string;
  name: string;
  originalSize: number;
  newSize: number;
  savedFilePath?: string;
}

let videoExportSequence = 0;

const createVideoExportName = (purpose: string, extension?: string) => {
  videoExportSequence += 1;
  const suffix = extension ? `.${extension}` : '';
  return `${purpose}_${Date.now().toString(36)}_${videoExportSequence}${suffix}`;
};

const safeDeleteVideoFile = async (ffmpeg: Awaited<ReturnType<typeof getFFmpeg>>, name: string) => {
  await ffmpeg.deleteFile(name).catch(() => undefined);
};

const readVideoExport = async (
  ffmpeg: Awaited<ReturnType<typeof getFFmpeg>>,
  outputName: string,
  action: string,
) => {
  const data = await ffmpeg.readFile(outputName);
  if (!(data instanceof Uint8Array) || data.byteLength === 0) {
    throw new Error(`${action} finished without producing a valid output file.`);
  }
  return data;
};

export const buildGifPaletteFilter = (inputLabel: string, frameRate: number, scaleFilter: string): string =>
  `${inputLabel}fps=${frameRate},${scaleFilter}:flags=lanczos,split[gif_frames][gif_palette_source];` +
  '[gif_palette_source]palettegen[gif_palette];' +
  '[gif_frames][gif_palette]paletteuse[gif_output]';

const mergeIntervals = (intervals: Array<{ start: number; end: number }>): Array<{ start: number; end: number }> => {
  if (intervals.length <= 1) return intervals;
  
  const merged: Array<{ start: number; end: number }> = [];
  let current = { ...intervals[0] };
  
  for (let i = 1; i < intervals.length; i++) {
    const next = intervals[i];
    if (next.start <= current.end) {
      current.end = Math.max(current.end, next.end);
    } else {
      merged.push(current);
      current = { ...next };
    }
  }
  merged.push(current);
  return merged;
};

export const getActiveIntervals = (
  duration: number,
  segments?: TrimSegment[],
  compileMode?: 'keep-selected' | 'cut-selected'
): Array<{ start: number; end: number }> => {
  if (!segments || segments.length === 0 || !compileMode) {
    return [{ start: 0, end: duration }];
  }
  
  const rawIntervals = segments
    .filter(seg => {
      const isKeep = seg.mode === 'keep';
      return compileMode === 'keep-selected' ? isKeep : !isKeep;
    })
    .map(seg => ({
      start: Math.max(0, Math.min(duration, seg.start)),
      end: Math.max(0, Math.min(duration, seg.end)),
    }))
    .filter(interval => Number.isFinite(interval.start) && Number.isFinite(interval.end) && interval.end > interval.start)
    .sort((a, b) => a.start - b.start);

  return mergeIntervals(rawIntervals);
};

/**
 * Compress, crop or convert a video file using FFmpeg WASM
 */
const probeVideoDurationViaBrowser = (file: File): Promise<number | null> => {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const video = document.createElement('video');
    if (typeof video.load !== 'function') {
      resolve(null);
      return;
    }
    const url = URL.createObjectURL(file);
    let settled = false;
    const finish = (val: number | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.onloadedmetadata = null;
      video.onerror = null;
      video.src = '';
      URL.revokeObjectURL(url);
      resolve(val);
    };
    const timer = window.setTimeout(() => finish(null), 1500);
    video.preload = 'metadata';
    video.onloadedmetadata = () => {
      const d = video.duration;
      finish(Number.isFinite(d) && d > 0 ? d : null);
    };
    video.onerror = () => finish(null);
    video.src = url;
  });
};

export const compressVideo = async (
  file: File,
  options: VideoCompressOptions,
  onLog: (msg: string) => void,
  onProgress: (p: number) => void
): Promise<VideoCompressResult> => {
  const {
    buildHardwareVideoEncoderArgs,
    getDesktopCapabilities,
    getGpuScaleFilterForEncoder,
    runFfmpegDirectOrBlobWithDesktop,
    runFfmpegLosslessMultiCutDirectOrBlobWithDesktop,
    runFfmpegWithDesktop,
  } = await import('../desktopBridge');
  const desktopCaps = await getDesktopCapabilities();

  const WASM_SAFE_BYTES = 1.9 * 1024 * 1024 * 1024;
  if (file.size > WASM_SAFE_BYTES && (!desktopCaps.isDesktop || !desktopCaps.hasFfmpeg)) {
    throw new Error(
      desktopCaps.isDesktop
        ? 'Videos over 2 GB require native FFmpeg on Desktop (WebAssembly cannot read >2 GB buffers into memory). Install FFmpeg on Windows (e.g. "winget install Gyan.FFmpeg") and restart Compactor.'
        : 'Browser WebAssembly cannot load files larger than ~2 GB into memory. Use the Compactor Desktop app with FFmpeg installed for >2 GB videos.'
    );
  }

  const inputExt = file.name.split('.').pop()?.toLowerCase() || 'video';
  const inputName = createVideoExportName('video_input', inputExt);
  const ext = options.format === 'gif' ? 'gif' : options.format;
  const outputName = createVideoExportName('video_output', ext);
  const watermarkName = options.watermark ? createVideoExportName('video_watermark', 'png') : '';
  const intermediateOutputNames: string[] = [];

  // Native desktop streaming fast-path: skips FFmpeg.wasm & fetchFile() completely (supports 3GB+ videos, multi-cuts, & GPU encoding)
  const earlyDuration = options.duration && options.duration > 0 ? options.duration : 600;
  const earlyActiveIntervals = getActiveIntervals(earlyDuration, options.segments, options.compileMode);
  if (
    desktopCaps.isDesktop &&
    desktopCaps.hasFfmpeg &&
    !options.watermark &&
    earlyActiveIntervals.length >= 1
  ) {
    const duration = earlyDuration;
    const activeIntervals = earlyActiveIntervals;
    const effectiveDurationSecs = activeIntervals.reduce((acc, curr) => acc + (curr.end - curr.start), 0);
    const totalBitrateBps = duration > 0 ? (file.size * 8) / duration : 2000000;
    const audioBps = options.removeAudio ? 0 : 96000;
    const originalVideoBitrateKbps = Math.max(100, Math.round((totalBitrateBps - audioBps) / 1000));
    const prefixArgs: string[] = ['-fflags', '+genpts'];

    const isTrimmedSingle =
      activeIntervals.length === 1 &&
      (activeIntervals[0].start > 0.001 || Math.abs(activeIntervals[0].end - duration) > 0.001);

    if (activeIntervals.length === 1) {
      if (isTrimmedSingle) {
        const { start, end } = activeIntervals[0];
        // Input-side seek jumps directly to keyframe without decoding the prior stream
        prefixArgs.push(
          '-ss', start.toString(),
          '-t', Math.max(0.001, end - start).toString(),
          '-i', inputName,
          '-avoid_negative_ts', 'make_zero'
        );
      } else {
        prefixArgs.push('-i', inputName);
      }
    } else {
      prefixArgs.push('-i', inputName);
    }

    const isAudio = ['mp3', 'aac', 'wav', 'm4a', 'flac', 'ogg'].includes(options.format);
    const mimeType = options.format === 'gif'
      ? 'image/gif'
      : isAudio
        ? `audio/${options.format === 'mp3' ? 'mpeg' : options.format}`
        : `video/${options.format}`;

    const args: string[] = [...prefixArgs];
    let fallbackArgs: string[] | undefined;

    const canStreamCopyBase = Boolean(
      options.streamCopy &&
        !isAudio &&
        options.format !== 'gif' &&
        (!options.scale || options.scale === 'no-scale') &&
        !options.rotation &&
        !options.flipH &&
        !options.flipV &&
        !options.targetMaxMB &&
        !options.videoBitrate &&
        (inputExt === options.format || (inputExt === 'm4v' && options.format === 'mp4'))
    );
    const canStreamCopy = canStreamCopyBase && activeIntervals.length === 1;

    const originalNameWithoutExt = file.name.includes('.')
      ? file.name.substring(0, file.name.lastIndexOf('.'))
      : file.name;
    const targetOutputName = `${originalNameWithoutExt}_optimized.${options.format}`;
    const directSaveDefaultName = options.directSaveToDisk ? targetOutputName : undefined;

    if (canStreamCopyBase && activeIntervals.length > 1) {
      onLog(`Running lossless multi-cut stream copy across ${activeIntervals.length} segments on Desktop FFmpeg...`);
      const multiOut = await runFfmpegLosslessMultiCutDirectOrBlobWithDesktop(
        file,
        inputExt,
        options.format,
        activeIntervals,
        mimeType,
        {
          removeAudio: options.removeAudio,
          removeMetadata: options.removeMetadata,
          onProgress,
          signal: options.signal,
          directSaveDefaultName,
        },
      );
      if (multiOut?.savedFilePath) {
        onLog(`Saved directly to disk without buffering in RAM: ${multiOut.savedFilePath}`);
        return {
          blob: new Blob([], { type: mimeType }),
          url: '',
          name: targetOutputName,
          originalSize: file.size,
          newSize: multiOut.outputSize,
          savedFilePath: multiOut.savedFilePath,
        };
      }
      if (multiOut?.blob) {
        return {
          blob: multiOut.blob,
          url: URL.createObjectURL(multiOut.blob),
          name: targetOutputName,
          originalSize: file.size,
          newSize: multiOut.blob.size,
        };
      }
    }

    if (options.format === 'gif') {
      const gifFrameRate = Math.min(30, Math.max(5, options.frameRate || 15));
      const scaleArg = options.scale !== 'no-scale' ? `scale=${options.scale.split(':')[0]}:-1` : 'scale=480:-1';
      if (activeIntervals.length > 1) {
        const filterComplexParts: string[] = [];
        const concatInputs: string[] = [];
        activeIntervals.forEach((interval, idx) => {
          filterComplexParts.push(`[0:v]trim=start=${interval.start}:end=${interval.end},setpts=PTS-STARTPTS[v${idx}]`);
          concatInputs.push(`[v${idx}]`);
        });
        filterComplexParts.push(`${concatInputs.join('')}concat=n=${activeIntervals.length}:v=1:a=0[stitchedv]`);
        filterComplexParts.push(buildGifPaletteFilter('[stitchedv]', gifFrameRate, scaleArg));
        args.push('-filter_complex', filterComplexParts.join('; '), '-map', '[gif_output]', '-loop', '0', '-f', 'gif');
      } else {
        args.push('-filter_complex', buildGifPaletteFilter('[0:v]', gifFrameRate, scaleArg), '-map', '[gif_output]', '-loop', '0', '-f', 'gif');
      }
    } else if (isAudio) {
      args.push('-vn');
      if (options.format === 'mp3') args.push('-acodec', 'libmp3lame', '-b:a', options.audioBitrate || '192k', '-ar', '44100');
      else if (options.format === 'wav') args.push('-acodec', 'pcm_s16le', '-ar', '44100');
      else args.push('-b:a', options.audioBitrate || '192k', '-ar', '44100');
    } else if (canStreamCopy) {
      args.push('-vcodec', 'copy');
      if (options.removeAudio) args.push('-an');
      else args.push('-acodec', 'copy');
      if (options.format === 'mp4') args.push('-movflags', '+faststart');
      if (options.removeMetadata) args.push('-map_metadata', '-1');
      args.push('-y', outputName);
    } else {
      const effectiveCrf = Math.min(42, Math.max(18, options.crf));
      let targetBitrateKbps: number | undefined;
      if (options.videoBitrate) {
        const parsed = parseInt(options.videoBitrate.replace('k', ''), 10);
        if (!Number.isNaN(parsed) && parsed > 0) targetBitrateKbps = parsed;
      }

      const hwPlan = buildHardwareVideoEncoderArgs(desktopCaps, {
        format: options.format,
        crf: effectiveCrf,
        preset: options.preset || 'veryfast',
        videoBitrateKbps: originalVideoBitrateKbps,
        targetVideoBitrateKbps: targetBitrateKbps,
      });

      const cpuFilterArgs: string[] = [];
      const gpuFilterArgs: string[] = [];
      if (activeIntervals.length > 1) {
        const filterComplexParts: string[] = [];
        const concatInputs: string[] = [];
        const hasAudio = !options.removeAudio;
        const tf = buildVideoTransformFilters(options);
        activeIntervals.forEach((interval, idx) => {
          let vf = `[0:v]trim=start=${interval.start}:end=${interval.end},setpts=PTS-STARTPTS`;
          if (tf.length > 0) vf += `,${tf.join(',')}`;
          filterComplexParts.push(`${vf}[v${idx}]`);
          concatInputs.push(`[v${idx}]`);
          if (hasAudio) {
            filterComplexParts.push(`[0:a]atrim=start=${interval.start}:end=${interval.end},asetpts=PTS-STARTPTS[a${idx}]`);
            concatInputs.push(`[a${idx}]`);
          }
        });
        filterComplexParts.push(`${concatInputs.join('')}concat=n=${activeIntervals.length}:v=1:a=${hasAudio ? 1 : 0}[outv]${hasAudio ? '[outa]' : ''}`);
        cpuFilterArgs.push('-filter_complex', filterComplexParts.join('; '), '-map', '[outv]');
        gpuFilterArgs.push(...cpuFilterArgs);
        if (hasAudio) {
          cpuFilterArgs.push('-map', '[outa]');
          gpuFilterArgs.push('-map', '[outa]');
        }
      } else {
        const tf = buildVideoTransformFilters(options);
        if (tf.length > 0) cpuFilterArgs.push('-vf', tf.join(','));
        const noOrientationTransforms = !options.rotation && !options.flipH && !options.flipV;
        const gpuScale = noOrientationTransforms ? getGpuScaleFilterForEncoder(hwPlan.encoderName, options.scale) : null;
        if (gpuScale) {
          gpuFilterArgs.push('-vf', gpuScale);
        } else {
          gpuFilterArgs.push(...cpuFilterArgs);
        }
      }

      const tailArgs: string[] = [];
      if (options.frameRate) tailArgs.push('-r', options.frameRate.toString());
      if (options.removeAudio) tailArgs.push('-an');
      else if (activeIntervals.length === 1) tailArgs.push('-acodec', 'aac', '-b:a', options.audioBitrate || '128k', '-af', 'aresample=async=1:first_pts=0');
      else tailArgs.push('-acodec', 'aac', '-b:a', options.audioBitrate || '128k');
      if (options.removeMetadata) tailArgs.push('-map_metadata', '-1');
      tailArgs.push('-y', outputName);

      if (hwPlan.encoderName !== 'libx264' && hwPlan.encoderName !== 'libvpx-vp9') {
        fallbackArgs = [...args, ...cpuFilterArgs, ...hwPlan.fallbackVideoArgs, ...tailArgs];
      }
      args.push(...gpuFilterArgs, ...hwPlan.videoArgs, ...tailArgs);
    }

    if (options.format === 'gif' || isAudio) {
      if (options.removeMetadata) args.push('-map_metadata', '-1');
      args.push('-y', outputName);
    }

    onLog(`Streaming ${file.size >= 1024 * 1024 * 1024 ? `${(file.size / (1024 * 1024 * 1024)).toFixed(2)} GB` : `${Math.round(file.size / (1024 * 1024))} MB`} media to native desktop FFmpeg...`);
    const nativeOut = await runFfmpegDirectOrBlobWithDesktop(file, inputName, outputName, args, mimeType, onProgress, {
      fallbackArgs,
      durationSecs: effectiveDurationSecs > 0 ? effectiveDurationSecs : undefined,
      signal: options.signal,
      directSaveDefaultName,
    });
    if (nativeOut?.savedFilePath) {
      onLog(`Saved directly to disk without buffering in RAM: ${nativeOut.savedFilePath}`);
      return {
        blob: new Blob([], { type: mimeType }),
        url: '',
        name: targetOutputName,
        originalSize: file.size,
        newSize: nativeOut.outputSize,
        savedFilePath: nativeOut.savedFilePath,
      };
    }
    if (nativeOut?.blob) {
      return {
        blob: nativeOut.blob,
        url: URL.createObjectURL(nativeOut.blob),
        name: targetOutputName,
        originalSize: file.size,
        newSize: nativeOut.blob.size,
      };
    }
  }

  const ffmpeg = await getFFmpeg(onLog, onProgress);

  try {
    await ffmpeg.writeFile(inputName, await fetchFile(file));
    if (options.watermark && watermarkName) await ffmpeg.writeFile(watermarkName, await fetchFile(options.watermark));

  // Determine Duration (try fast browser metadata before FFmpeg dry-run)
  let duration = options.duration;
  if (duration === undefined || duration <= 0) {
    const quickDuration = await probeVideoDurationViaBrowser(file);
    if (quickDuration && quickDuration > 0) {
      duration = quickDuration;
      onLog(`Detected video duration via metadata: ${duration.toFixed(2)}s`);
    } else {
      onLog("Reading video duration from stream metadata...");
      let accumulatedLogs = '';
      const tempLogListener = ({ message }: { message: string }) => {
        accumulatedLogs += message + '\n';
      };
      ffmpeg.on('log', tempLogListener);
      try {
        await ffmpeg.exec(['-i', inputName]);
      } catch {
        // ffmpeg -i returns non-zero code, which is normal
      }
      ffmpeg.off('log', tempLogListener);

      const durationMatch = /Duration:\s*(\d+):(\d+):(\d+\.\d+)/.exec(accumulatedLogs);
      if (durationMatch) {
        const hours = parseInt(durationMatch[1], 10);
        const mins = parseInt(durationMatch[2], 10);
        const secs = parseFloat(durationMatch[3]);
        duration = hours * 3600 + mins * 60 + secs;
        onLog(`Parsed video duration: ${duration.toFixed(2)}s`);
      } else {
        duration = 600; // Fallback
        onLog("Could not parse video duration, using default fallback (600s)");
      }
    }
  } else {
    onLog(`Using pre-calculated video duration: ${duration.toFixed(2)}s`);
  }

  const activeIntervals = getActiveIntervals(duration, options.segments, options.compileMode);
  if (activeIntervals.length === 0) {
    throw new Error("No portions selected to keep. Adjust your trim settings.");
  }

  const isAudioOut = ['mp3', 'aac', 'wav', 'm4a', 'flac', 'ogg'].includes(options.format);
  const canWebStreamCopy = Boolean(
    options.streamCopy &&
      !isAudioOut &&
      options.format !== 'gif' &&
      !watermarkName &&
      (!options.scale || options.scale === 'no-scale') &&
      !options.rotation &&
      !options.flipH &&
      !options.flipV &&
      !options.targetMaxMB &&
      !options.videoBitrate &&
      (inputExt === options.format || (inputExt === 'm4v' && options.format === 'mp4')),
  );

  // Fast Web stream-copy path (single cut or multi-cut concat demuxer inside sandboxed WASM MEMFS)
  if (canWebStreamCopy) {
    const webMime = `video/${options.format}`;
    if (activeIntervals.length === 1) {
      const { start, end } = activeIntervals[0];
      const copyArgs: string[] = ['-fflags', '+genpts'];
      const isTrimmed = start > 0.001 || Math.abs(end - duration) > 0.001;
      if (isTrimmed) {
        copyArgs.push('-ss', start.toString(), '-t', Math.max(0.001, end - start).toString());
      }
      copyArgs.push('-i', inputName);
      if (isTrimmed) copyArgs.push('-avoid_negative_ts', 'make_zero');
      copyArgs.push('-vcodec', 'copy');
      if (options.removeAudio) copyArgs.push('-an');
      else copyArgs.push('-acodec', 'copy');
      if (options.format === 'mp4') copyArgs.push('-movflags', '+faststart');
      if (options.removeMetadata) copyArgs.push('-map_metadata', '-1');
      copyArgs.push('-y', outputName);
      const code = await ffmpeg.exec(copyArgs);
      if (code === 0) {
        const data = await readVideoExport(ffmpeg, outputName, 'Lossless cut export');
        const blob = new Blob([data as any], { type: webMime });
        const originalNameWithoutExt = file.name.substring(0, file.name.lastIndexOf('.'));
        return {
          blob,
          url: URL.createObjectURL(blob),
          name: `${originalNameWithoutExt}_optimized.${options.format}`,
          originalSize: file.size,
          newSize: blob.size,
        };
      }
    } else {
      const listName = createVideoExportName('concat_list', 'txt');
      intermediateOutputNames.push(listName);
      const lines: string[] = [];
      let allSegsOk = true;
      for (let idx = 0; idx < activeIntervals.length; idx += 1) {
        const { start, end } = activeIntervals[idx];
        const segName = createVideoExportName(`seg_${idx}`, options.format);
        intermediateOutputNames.push(segName);
        const segCode = await ffmpeg.exec([
          '-fflags', '+genpts',
          '-ss', start.toString(),
          '-t', Math.max(0.001, end - start).toString(),
          '-i', inputName,
          '-avoid_negative_ts', 'make_zero',
          '-c', 'copy',
          '-y', segName,
        ]);
        if (segCode !== 0) {
          allSegsOk = false;
          break;
        }
        lines.push(`file '${segName}'`);
      }
      if (allSegsOk) {
        await ffmpeg.writeFile(listName, new TextEncoder().encode(lines.join('\n')));
        const concatArgs = ['-f', 'concat', '-safe', '0', '-i', listName, '-vcodec', 'copy'];
        if (options.removeAudio) concatArgs.push('-an');
        else concatArgs.push('-acodec', 'copy');
        if (options.format === 'mp4') concatArgs.push('-movflags', '+faststart');
        if (options.removeMetadata) concatArgs.push('-map_metadata', '-1');
        concatArgs.push('-y', outputName);
        const catCode = await ffmpeg.exec(concatArgs);
        if (catCode === 0) {
          const data = await readVideoExport(ffmpeg, outputName, 'Lossless multi-cut export');
          const blob = new Blob([data as any], { type: webMime });
          const originalNameWithoutExt = file.name.substring(0, file.name.lastIndexOf('.'));
          return {
            blob,
            url: URL.createObjectURL(blob),
            name: `${originalNameWithoutExt}_optimized.${options.format}`,
            originalSize: file.size,
            newSize: blob.size,
          };
        }
      }
    }
  }

  // Calculate source stream bitrate to prevent file size expansion
  const totalBitrateBps = duration > 0 ? (file.size * 8) / duration : 2000000;
  const audioBps = options.removeAudio ? 0 : 96000;
  const originalVideoBitrateKbps = Math.max(100, Math.round((totalBitrateBps - audioBps) / 1000));

  // Build command arguments
  const args: string[] = ['-fflags', '+genpts'];

  // If there is exactly one segment, place -ss before -i for fast keyframe seeking (skips decoding prior frames)
  if (activeIntervals.length === 1) {
    const { start, end } = activeIntervals[0];
    const isTrimmed = start > 0.001 || Math.abs(end - duration) > 0.001;
    if (isTrimmed) {
      args.push(
        '-ss', start.toString(),
        '-t', Math.max(0.001, end - start).toString(),
        '-i', inputName,
      );
      if (watermarkName) args.push('-loop', '1', '-i', watermarkName);
      args.push('-avoid_negative_ts', 'make_zero');
    } else {
      args.push('-i', inputName);
      if (watermarkName) args.push('-loop', '1', '-i', watermarkName);
    }
  } else {
    // Multi-segment concat using filter_complex
    args.push('-i', inputName);
    if (watermarkName) args.push('-loop', '1', '-i', watermarkName);
  }

  if (options.format === 'gif') {
    const gifFrameRate = Math.min(30, Math.max(5, options.frameRate || 15));
    if (activeIntervals.length > 1) {
      // Build complex filter for multi-cut stitching + high quality GIF rendering
      const filterComplexParts: string[] = [];
      const concatInputs: string[] = [];
      
      activeIntervals.forEach((interval, idx) => {
        filterComplexParts.push(`[0:v]trim=start=${interval.start}:end=${interval.end},setpts=PTS-STARTPTS[v${idx}]`);
        concatInputs.push(`[v${idx}]`);
      });
      
      const scaleArg = options.scale !== 'no-scale' ? `scale=${options.scale.split(':')[0]}:-1` : 'scale=480:-1';
      filterComplexParts.push(`${concatInputs.join('')}concat=n=${activeIntervals.length}:v=1:a=0[stitchedv]`);
      filterComplexParts.push(buildGifPaletteFilter('[stitchedv]', gifFrameRate, scaleArg));
      
      args.push('-filter_complex', filterComplexParts.join('; '), '-map', '[gif_output]', '-loop', '0', '-f', 'gif');
    } else {
      // Single segment GIF
      const scaleArg = options.scale !== 'no-scale' ? `scale=${options.scale.split(':')[0]}:-1` : 'scale=480:-1';
      args.push(
        '-filter_complex',
        buildGifPaletteFilter('[0:v]', gifFrameRate, scaleArg),
        '-map', '[gif_output]',
        '-loop', '0',
        '-f', 'gif'
      );
    }
  } else if (['mp3', 'aac', 'wav', 'm4a', 'flac', 'ogg'].includes(options.format)) {
    // Audio extraction mode (Video to Audio)
    args.push('-vn'); // Disable video stream
    if (options.format === 'mp3') {
      args.push('-acodec', 'libmp3lame', '-b:a', options.audioBitrate || '192k', '-ar', '44100', '-af', 'aresample=async=1:first_pts=0');
    } else if (options.format === 'aac' || options.format === 'm4a') {
      args.push('-acodec', 'aac', '-b:a', options.audioBitrate || '192k', '-ar', '44100', '-af', 'aresample=async=1:first_pts=0');
    } else if (options.format === 'wav') {
      args.push('-acodec', 'pcm_s16le', '-ar', '44100');
    } else {
      args.push('-b:a', options.audioBitrate || '192k', '-ar', '44100');
    }
  } else {
    // Video standard encoding configurations
    if (activeIntervals.length > 1) {
      const filterComplexParts: string[] = [];
      const concatInputs: string[] = [];
      const hasAudio = !options.removeAudio;

      activeIntervals.forEach((interval, idx) => {
        // Video trim
        let videoFilter = `[0:v]trim=start=${interval.start}:end=${interval.end},setpts=PTS-STARTPTS`;
        const tf = buildVideoTransformFilters(options);
        if (tf.length > 0) {
          videoFilter += `,${tf.join(',')}`;
        }
        filterComplexParts.push(`${videoFilter}[v${idx}]`);
        concatInputs.push(`[v${idx}]`);

        // Audio trim
        if (hasAudio) {
          filterComplexParts.push(`[0:a]atrim=start=${interval.start}:end=${interval.end},asetpts=PTS-STARTPTS[a${idx}]`);
          concatInputs.push(`[a${idx}]`);
        }
      });

      // Concat filter
      const concatFilter = `${concatInputs.join('')}concat=n=${activeIntervals.length}:v=1:a=${hasAudio ? 1 : 0}[outv]${hasAudio ? '[outa]' : ''}`;
      filterComplexParts.push(concatFilter);

      if (watermarkName) {
        filterComplexParts.push('[1:v]format=rgba[wm]');
        filterComplexParts.push('[outv][wm]overlay=W-w-16:H-h-16[watermarkedv]');
      }
      args.push('-filter_complex', filterComplexParts.join('; '));
      args.push('-map', watermarkName ? '[watermarkedv]' : '[outv]');
      if (hasAudio) {
        args.push('-map', '[outa]');
      }
    } else {
      // Single segment filters
      const tf = buildVideoTransformFilters(options);
      if (watermarkName) {
        const base = tf.length > 0 ? `${tf.join(',')},` : '';
        args.push('-filter_complex', `[0:v]${base}setsar=1[base];[1:v]format=rgba[wm];[base][wm]overlay=W-w-16:H-h-16[outv]`, '-map', '[outv]');
        if (!options.removeAudio) args.push('-map', '0:a?');
      } else if (tf.length > 0) {
        args.push('-vf', tf.join(','));
      }
    }

    // Standard codecs parameters & bitrate optimization
    if (options.frameRate) {
      args.push('-r', options.frameRate.toString());
    }

    // Determine target bitrate ratio based on quality profile
    let crfRatio = 0.55; // Balanced default (CRF ~28)
    if (options.crf <= 22) crfRatio = 0.80; // High Quality
    else if (options.crf >= 32) crfRatio = 0.35; // Eco Mode

    let targetBitrateKbps = Math.round(originalVideoBitrateKbps * crfRatio);

    if (options.videoBitrate) {
      const parsedBitrateKbps = parseInt(options.videoBitrate.replace('k', ''), 10);
      if (!isNaN(parsedBitrateKbps)) {
        targetBitrateKbps = Math.min(parsedBitrateKbps, Math.round(originalVideoBitrateKbps * 0.85));
      }
    }

    // Bound target bitrate between 150 Kbps and source bitrate
    targetBitrateKbps = Math.max(150, Math.min(targetBitrateKbps, Math.round(originalVideoBitrateKbps * 0.85)));

    onLog(`Smart Bitrate Configured: Original ~${originalVideoBitrateKbps} Kbps -> Target Max ~${targetBitrateKbps} Kbps.`);

    if (options.format === 'webm') {
      args.push(
        '-vcodec', 'libvpx-vp9',
        '-crf', options.crf.toString(),
        '-b:v', `${targetBitrateKbps}k`,
        '-deadline', 'realtime',
        '-cpu-used', '4',
        '-row-mt', '1',
        '-tile-columns', '2',
        '-pix_fmt', 'yuv420p'
      );
    } else {
      // Standard universally compatible H.264 MP4 / MOV / MKV / AVI with rate-ceiling to prevent 2nd pass
      args.push(
        '-vcodec', 'libx264',
        '-crf', options.crf.toString(),
        '-maxrate', `${targetBitrateKbps}k`,
        '-bufsize', `${targetBitrateKbps * 2}k`,
        '-preset', options.preset || 'veryfast',
        '-pix_fmt', 'yuv420p',
        '-profile:v', 'high'
      );
      if (options.format === 'mp4') {
        args.push('-movflags', '+faststart');
      }
    }
    
    if (options.removeAudio) {
      args.push('-an');
    } else {
      args.push(
        '-acodec', 'aac',
        '-b:a', options.audioBitrate || '128k',
        '-af', 'aresample=async=1:first_pts=0'
      );
    }
  }

  if (options.removeMetadata) args.push('-map_metadata', '-1');
  args.push('-y', outputName);
  
  const isAudio = ['mp3', 'aac', 'wav', 'm4a', 'flac', 'ogg'].includes(options.format);
  const mimeType = options.format === 'gif'
    ? 'image/gif'
    : isAudio
      ? `audio/${options.format === 'mp3' ? 'mpeg' : options.format}`
      : `video/${options.format}`;

  if (!watermarkName && desktopCaps.isDesktop && desktopCaps.hasFfmpeg) {
    const effectiveDurationSecs = activeIntervals.reduce((acc, curr) => acc + (curr.end - curr.start), 0);
    const nativeBlob = await runFfmpegWithDesktop(file, inputName, outputName, args, mimeType, onProgress, {
      durationSecs: effectiveDurationSecs > 0 ? effectiveDurationSecs : duration,
    });
    if (nativeBlob) {
      onLog('Processed with native desktop FFmpeg');
      const originalNameWithoutExt = file.name.substring(0, file.name.lastIndexOf('.'));
      const newName = `${originalNameWithoutExt}_optimized.${options.format}`;
      return {
        blob: nativeBlob,
        url: URL.createObjectURL(nativeBlob),
        name: newName,
        originalSize: file.size,
        newSize: nativeBlob.size,
      };
    }
  }

  onLog(`Executing FFmpeg: ffmpeg ${args.join(' ')}`);
  const exitCode = await ffmpeg.exec(args);
  if (exitCode !== 0) {
    throw new Error(`FFmpeg export failed with exit code ${exitCode}. No output file was created.`);
  }

  let data = await readVideoExport(ffmpeg, outputName, 'Video export');
  let blob = new Blob([data as any], { type: mimeType });
  let currentOutputName = outputName;

  // Safeguard against file inflation: If full video (no trim) was processed and output size is >= original size
  const totalIntervalDuration = activeIntervals.reduce((acc, curr) => acc + (curr.end - curr.start), 0);
  const isFullVideo = Math.abs(totalIntervalDuration - duration) < 1.0;
  if (isFullVideo && options.format !== 'gif' && blob.size >= file.size * 0.98) {
    onLog(`Notice: Compressed result (${(blob.size / 1024 / 1024).toFixed(2)} MB) exceeds target reduction threshold. Triggering strict bitrate fallback pass...`);

    const strictBitrateKbps = Math.max(100, Math.round(originalVideoBitrateKbps * 0.50));
    const fallbackName = createVideoExportName('video_fallback', ext);
    intermediateOutputNames.push(fallbackName);
    const fallbackArgs: string[] = ['-i', currentOutputName];
    fallbackArgs.push(
      '-vcodec', 'libx264',
      '-b:v', `${strictBitrateKbps}k`,
      '-maxrate', `${strictBitrateKbps}k`,
      '-bufsize', `${strictBitrateKbps * 2}k`,
      '-preset', 'fast',
      '-pix_fmt', 'yuv420p'
    );
    if (options.format === 'mp4') {
      fallbackArgs.push('-movflags', '+faststart');
    }
    if (options.removeAudio) {
      fallbackArgs.push('-an');
    } else {
      fallbackArgs.push('-acodec', 'aac', '-b:a', '96k');
    }
    fallbackArgs.push('-y', fallbackName);

    onLog(`Executing Fallback FFmpeg: ffmpeg ${fallbackArgs.join(' ')}`);
    const fallbackExitCode = await ffmpeg.exec(fallbackArgs);
    if (fallbackExitCode !== 0) throw new Error(`Fallback video export failed with exit code ${fallbackExitCode}.`);

    data = await readVideoExport(ffmpeg, fallbackName, 'Fallback video export');
    blob = new Blob([data as any], { type: mimeType });
    currentOutputName = fallbackName;
  }

  // Platform Target Size Enforcement (e.g. Discord ≤10MB, WhatsApp ≤16MB)
  if (options.targetMaxMB && options.format !== 'gif' && blob.size > options.targetMaxMB * 1024 * 1024) {
    const targetBytes = options.targetMaxMB * 1024 * 1024;
    onLog(`Platform limit target (${options.targetMaxMB} MB) exceeded (current: ${(blob.size / 1024 / 1024).toFixed(2)} MB). Executing strict size-clamping pass...`);

    const audioBytes = options.removeAudio ? 0 : Math.round((96000 * totalIntervalDuration) / 8);
    const availableVideoBytes = Math.max(100000, targetBytes - audioBytes);
    const targetVideoBps = Math.max(50000, Math.floor(((availableVideoBytes * 8) / totalIntervalDuration) * 0.93));
    const targetBitrateKbps = Math.floor(targetVideoBps / 1000);

    const clampName = createVideoExportName('video_clamped', ext);
    intermediateOutputNames.push(clampName);
    const clampArgs: string[] = ['-i', currentOutputName];
    clampArgs.push(
      '-vcodec', 'libx264',
      '-b:v', `${targetBitrateKbps}k`,
      '-maxrate', `${targetBitrateKbps}k`,
      '-bufsize', `${targetBitrateKbps * 2}k`,
      '-preset', 'fast',
      '-pix_fmt', 'yuv420p'
    );
    if (options.format === 'mp4') {
      clampArgs.push('-movflags', '+faststart');
    }
    if (options.removeAudio) {
      clampArgs.push('-an');
    } else {
      clampArgs.push('-acodec', 'aac', '-b:a', '96k');
    }
    clampArgs.push('-y', clampName);

    onLog(`Executing Size Clamping Pass (${targetBitrateKbps} Kbps): ffmpeg ${clampArgs.join(' ')}`);
    const clampExitCode = await ffmpeg.exec(clampArgs);
    if (clampExitCode !== 0) throw new Error(`Size-limited video export failed with exit code ${clampExitCode}.`);

    data = await readVideoExport(ffmpeg, clampName, 'Size-limited video export');
    blob = new Blob([data as any], { type: mimeType });
  }

  // Rare Special Case: If after all compression passes the output is still >= original input file (and no trimming was requested)
  if (isFullVideo && options.format !== 'gif' && !options.targetMaxMB && blob.size >= file.size) {
    onLog("Special rare case: Video is already maximally compressed by source codec. Serving original file to prevent quality loss or size expansion.");
    blob = file;
  }

  const url = URL.createObjectURL(blob);
  const originalNameWithoutExt = file.name.substring(0, file.name.lastIndexOf('.'));
  const outExt = blob === file ? (file.name.split('.').pop() || options.format) : options.format;
  const newName = `${originalNameWithoutExt}_optimized.${outExt}`;

    return {
    blob,
    url,
    name: newName,
    originalSize: file.size,
    newSize: blob.size
    };
  } finally {
    await safeDeleteVideoFile(ffmpeg, inputName);
    await safeDeleteVideoFile(ffmpeg, outputName);
    if (watermarkName) await safeDeleteVideoFile(ffmpeg, watermarkName);
    for (const intermediateName of intermediateOutputNames) await safeDeleteVideoFile(ffmpeg, intermediateName);
  }
};

/**
 * Remuxes a WebM video blob generated by native recorder to MP4 or other target formats
 */
export const remuxVideoBlob = async (
  webmBlob: Blob,
  fileName: string,
  targetFormat: string,
  onLog: (msg: string) => void,
  onProgress: (p: number) => void
): Promise<{ blob: Blob; url: string; name: string }> => {
  const ffmpeg = await getFFmpeg(onLog, onProgress);
  
  const inputName = 'input_native.webm';
  const outputName = `output_native.${targetFormat}`;
  
  await ffmpeg.writeFile(inputName, await fetchFile(webmBlob));
  
  // Build arguments: encode to universally supported H.264 with AAC audio and zero timestamp alignment
  const args = ['-i', inputName];
  
  if (targetFormat === 'mp4') {
    args.push(
      '-vcodec', 'libx264',
      '-crf', '22',
      '-preset', 'veryfast',
      '-pix_fmt', 'yuv420p',
      '-profile:v', 'high',
      '-level:v', '4.1',
      '-movflags', '+faststart',
      '-acodec', 'aac',
      '-b:a', '128k',
      '-ar', '44100',
      '-ac', '2',
      '-af', 'aresample=async=1:first_pts=0',
      '-avoid_negative_ts', 'make_zero'
    );
  } else {
    // Standard encoding for other target formats (like mkv, mov, avi)
    args.push(
      '-vcodec', 'libx264',
      '-crf', '22',
      '-preset', 'veryfast',
      '-pix_fmt', 'yuv420p',
      '-avoid_negative_ts', 'make_zero'
    );
  }
  
  args.push(outputName);
  
  onLog(`Remuxing native WebM stream to ${targetFormat.toUpperCase()}: ffmpeg ${args.join(' ')}`);
  await ffmpeg.exec(args);
  
  const data = await ffmpeg.readFile(outputName);
  await ffmpeg.deleteFile(inputName);
  await ffmpeg.deleteFile(outputName);
  
  let mimeType = `video/${targetFormat}`;
  if (targetFormat === 'mov') mimeType = 'video/quicktime';
  if (targetFormat === 'mkv') mimeType = 'video/x-matroska';
  
  const blob = new Blob([data as any], { type: mimeType });
  const url = URL.createObjectURL(blob);
  
  const originalNameWithoutExt = fileName.substring(0, fileName.lastIndexOf('.'));
  const newName = `${originalNameWithoutExt}_optimized.${targetFormat}`;
  
  return {
    blob,
    url,
    name: newName
  };
};

/**
 * Transcodes a video/audio file with strict quality preservation rules (no loss / best quality).
 * Attempts fast remuxing (copying streams) first, and falls back to visually lossless encoding.
 */
export const transcodeFormatLossless = async (
  file: File,
  targetFormat: string,
  onLog: (msg: string) => void,
  onProgress: (p: number) => void
): Promise<{ blob: Blob; url: string; name: string }> => {
  const inputExt = file.name.split('.').pop()?.toLowerCase() || 'mp4';
  const inputName = `input_transcode.${inputExt}`;
  const outputName = `output_transcode.${targetFormat}`;

  let mimeType = `video/${targetFormat}`;
  if (targetFormat === 'mp3') mimeType = 'audio/mpeg';
  else if (['wav', 'aac', 'ogg', 'flac', 'opus', 'm4a'].includes(targetFormat)) mimeType = `audio/${targetFormat}`;
  else if (targetFormat === 'mov') mimeType = 'video/quicktime';
  else if (targetFormat === 'mkv') mimeType = 'video/x-matroska';

  const copyArgs = ['-i', inputName];
  if (targetFormat === 'mp4') {
    copyArgs.push('-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k');
  } else if (targetFormat === 'mp3') {
    copyArgs.push('-vn', '-c:a', 'libmp3lame', '-q:a', '0', '-ar', '44100');
  } else if (targetFormat === 'wav') {
    copyArgs.push('-vn', '-c:a', 'pcm_s16le', '-ar', '44100');
  } else {
    copyArgs.push('-c', 'copy');
  }
  copyArgs.push(outputName);

  const buildFallbackArgs = (videoArgsOverride?: string[]) => {
    const fb = ['-i', inputName];
    if (['mp4', 'mov', 'mkv', 'avi'].includes(targetFormat)) {
      if (videoArgsOverride) {
        fb.push(...videoArgsOverride, '-c:a', 'aac', '-b:a', '192k');
      } else {
        fb.push('-c:v', 'libx264', '-crf', '18', '-preset', 'fast', '-c:a', 'aac', '-b:a', '192k');
      }
    } else if (['mpeg', 'mpg', 'vob', 'ts', 'm2ts'].includes(targetFormat)) {
      fb.push('-c:v', 'mpeg2video', '-q:v', '2', '-c:a', 'mp2', '-b:a', '192k');
    } else if (targetFormat === 'gif') {
      fb.push('-vf', 'fps=15,scale=480:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse');
    } else if (targetFormat === 'webm') {
      fb.push('-threads', '0', '-c:v', 'libvpx-vp9', '-crf', '20', '-b:v', '0', '-row-mt', '1', '-c:a', 'libopus');
    } else if (targetFormat === 'mp3') {
      fb.push('-vn', '-c:a', 'libmp3lame', '-q:a', '0', '-ar', '44100', '-af', 'aresample=async=1:first_pts=0');
    } else if (targetFormat === 'wav') {
      fb.push('-vn', '-c:a', 'pcm_s16le', '-ar', '44100');
    } else if (targetFormat === 'aac') {
      fb.push('-vn', '-c:a', 'aac', '-b:a', '256k', '-ar', '44100');
    } else if (targetFormat === 'flac') {
      fb.push('-vn', '-c:a', 'flac');
    } else if (targetFormat === 'ogg' || targetFormat === 'opus') {
      fb.push('-vn', '-c:a', 'libopus', '-b:a', '160k');
    } else {
      fb.push('-c', 'copy');
    }
    fb.push('-y', outputName);
    return fb;
  };

  const {
    buildHardwareVideoEncoderArgs,
    getDesktopCapabilities,
    runFfmpegWithDesktop,
  } = await import('../desktopBridge');
  const desktopCaps = await getDesktopCapabilities();
  if (desktopCaps.isDesktop && desktopCaps.hasFfmpeg) {
    const hwPlan = buildHardwareVideoEncoderArgs(desktopCaps, {
      format: targetFormat,
      crf: 18,
      preset: 'fast',
    });
    const desktopCopyArgs = [...copyArgs.slice(0, -1), '-y', outputName];
    const desktopFallback = buildFallbackArgs(
      ['mp4', 'mov', 'mkv', 'avi'].includes(targetFormat) ? hwPlan.videoArgs : undefined,
    );
    onLog(`Running native desktop transcode to ${targetFormat.toUpperCase()}...`);
    const nativeBlob = await runFfmpegWithDesktop(
      file,
      inputName,
      outputName,
      desktopCopyArgs,
      mimeType,
      onProgress,
      { fallbackArgs: desktopFallback },
    );
    if (nativeBlob) {
      const originalNameWithoutExt = file.name.substring(0, file.name.lastIndexOf('.'));
      return {
        blob: nativeBlob,
        url: URL.createObjectURL(nativeBlob),
        name: `${originalNameWithoutExt}_converted.${targetFormat}`,
      };
    }
  }

  const ffmpeg = await getFFmpeg(onLog, onProgress);
  await ffmpeg.writeFile(inputName, await fetchFile(file));

  // Try fast copy remux first (no quality loss, <1 second execution)
  let success = false;
  try {
    onLog(`Attempting lossless copy-transcode to ${targetFormat.toUpperCase()}...`);
    await ffmpeg.exec(copyArgs);
    success = true;
  } catch {
    onLog("Remux failed or container incompatible. Falling back to visually lossless re-encoding...");
  }

  if (!success) {
    const fallbackArgs = buildFallbackArgs();
    await ffmpeg.exec(fallbackArgs.filter((a) => a !== '-y'));
  }

  const data = await ffmpeg.readFile(outputName);
  await ffmpeg.deleteFile(inputName);
  await ffmpeg.deleteFile(outputName);

  const blob = new Blob([data as any], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const originalNameWithoutExt = file.name.substring(0, file.name.lastIndexOf('.'));
  const newName = `${originalNameWithoutExt}_converted.${targetFormat}`;

  return { blob, url, name: newName };
};
