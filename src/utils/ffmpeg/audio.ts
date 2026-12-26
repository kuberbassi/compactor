import { fetchFile } from '@ffmpeg/util';
import type { TrimSegment } from '../../components/Common/TrimTimeline';
import { getFFmpeg } from './core';
import { getActiveIntervals, type VideoCompressResult } from './video';

export interface AudioCompressOptions {
  bitrate: string;    // e.g. '64k', '128k', '192k', '256k'
  format: string;     // 'mp3' | 'wav' | 'ogg' | 'm4a'
  segments?: TrimSegment[];
  compileMode?: 'keep-selected' | 'cut-selected';
  duration?: number;  // Optional preloaded duration to skip metadata dry-run
  removeMetadata?: boolean;
  normalizeAudio?: boolean;
  fadeInDuration?: number;  // Fade-in duration in seconds
  fadeOutDuration?: number; // Fade-out duration in seconds
  channels?: 'original' | 'mono' | 'stereo';
  removeSilence?: boolean;
  noiseReduction?: boolean;
  bassBoost?: boolean;
  bassBoostDb?: number;
}

export interface MetadataTags {
  title?: string;
  artist?: string;
  album?: string;
  year?: string;
  genre?: string;
  comment?: string;
}

let metadataJobSequence = 0;

const createMetadataJobName = (purpose: string, extension: string) => {
  metadataJobSequence += 1;
  return `${purpose}_${Date.now().toString(36)}_${metadataJobSequence}.${extension}`;
};

const safeDeleteFile = async (ffmpeg: Awaited<ReturnType<typeof getFFmpeg>>, name: string) => {
  if (!name) return;
  await ffmpeg.deleteFile(name).catch(() => undefined);
};

const requireSuccessfulExec = (exitCode: number, action: string) => {
  if (exitCode !== 0) {
    throw new Error(`${action} failed (FFmpeg exited with code ${exitCode}).`);
  }
};

export const parseMediaTagsFromFFmpegLog = (log: string): MetadataTags => {
  // Extract container metadata section before duration or stream headers
  const inputSection = log.match(/Input #0[\s\S]*?(?=Duration:|Stream #0:)/i)?.[0] || log;
  const metadataSection = inputSection.match(/Metadata:\s*([\s\S]*)/i)?.[1] || '';

  const parseTag = (keys: string[]): string | undefined => {
    for (const key of keys) {
      const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const match = metadataSection.match(new RegExp(`^\\s*${escapedKey}\\s*:\\s*(.+)$`, 'im'));
      if (match) {
        // Collect multiline lines if any
        const remaining = metadataSection.slice((match.index ?? 0) + match[0].length);
        const continuation = remaining.match(/^(?:\r?\n\s{10,24}:\s*(.*))+/);
        if (continuation) {
          const extra = continuation[0]
            .split(/\r?\n/)
            .map(l => l.replace(/^\s+:\s*/, '').trim())
            .filter(Boolean)
            .join('\n');
          return `${match[1].trim()}\n${extra}`;
        }
        return match[1].trim();
      }
    }
    return undefined;
  };

  const year = parseTag(['date', 'year', 'creation_time']);
  return {
    title: parseTag(['title']),
    artist: parseTag(['artist', 'author', 'composer']),
    album: parseTag(['album']),
    year: year?.includes('T') ? year.split('T')[0] : year,
    genre: parseTag(['genre']),
    comment: parseTag(['comment', 'description']),
  };
};

export const buildAudioFilters = (
  options: AudioCompressOptions,
  effectiveDuration: number,
): string[] => {
  const filters: string[] = [];
  if (options.removeSilence) {
    filters.push('silenceremove=start_periods=1:start_duration=0.2:start_threshold=-40dB:stop_periods=-1:stop_duration=0.8:stop_threshold=-40dB');
  }
  if (options.noiseReduction) {
    filters.push('highpass=f=75', 'afftdn=nr=10:nf=-35', 'lowpass=f=12000');
  }
  if (options.bassBoost) filters.push(`bass=g=${Math.max(0, Math.min(12, options.bassBoostDb ?? 5))}:f=110:w=0.6`);
  if (options.normalizeAudio) filters.push('loudnorm=I=-16:TP=-1.5:LRA=11');
  if (options.bassBoost) filters.push('alimiter=limit=0.95');

  const fadeIn = Math.min(Math.max(options.fadeInDuration ?? 0, 0), effectiveDuration);
  const fadeOut = Math.min(Math.max(options.fadeOutDuration ?? 0, 0), effectiveDuration);
  if (fadeIn > 0) filters.push(`afade=t=in:ss=0:d=${fadeIn}`);
  if (fadeOut > 0) {
    if (!options.removeSilence && effectiveDuration > fadeOut) {
      // Streaming O(1)-RAM fade-out when total duration is fixed (avoids buffering entire PCM track via areverse)
      const fadeStart = Math.max(0, Number((effectiveDuration - fadeOut).toFixed(3)));
      filters.push(`afade=t=out:st=${fadeStart}:d=${fadeOut}`);
    } else {
      // Only reverse when silence removal alters output duration dynamically
      filters.push('areverse', `afade=t=in:ss=0:d=${fadeOut}`, 'areverse');
    }
  }

  if (options.channels === 'mono') filters.push('aformat=channel_layouts=mono');
  if (options.channels === 'stereo') filters.push('aformat=channel_layouts=stereo');
  return filters;
};

const probeAudioDurationViaBrowser = (file: File): Promise<number | null> => {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const audio = document.createElement('audio');
    if (typeof audio.load !== 'function') {
      resolve(null);
      return;
    }
    const url = URL.createObjectURL(file);
    let settled = false;
    const finish = (val: number | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      audio.onloadedmetadata = null;
      audio.onerror = null;
      audio.src = '';
      URL.revokeObjectURL(url);
      resolve(val);
    };
    const timer = window.setTimeout(() => finish(null), 1500);
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => {
      const d = audio.duration;
      finish(Number.isFinite(d) && d > 0 ? d : null);
    };
    audio.onerror = () => finish(null);
    audio.src = url;
  });
};

/**
 * Compress, trim or convert an audio file using FFmpeg WASM
 */
export const compressAudio = async (
  file: File,
  options: AudioCompressOptions,
  onLog: (msg: string) => void,
  onProgress: (p: number) => void
): Promise<VideoCompressResult> => {
  const { getDesktopCapabilities, runFfmpegWithDesktop } = await import('../desktopBridge');
  const desktopCaps = await getDesktopCapabilities();
  const inputExt = file.name.split('.').pop()?.toLowerCase() || 'audio';
  const inputName = `input_audio.${inputExt}`;
  const outputName = `output_audio.${options.format}`;

  // Determine Duration without bootstrapping FFmpeg.wasm when Desktop FFmpeg or browser audio metadata is available
  let ffmpeg: Awaited<ReturnType<typeof getFFmpeg>> | null = null;
  let duration = options.duration;
  if (duration === undefined || duration <= 0) {
    if (desktopCaps.isDesktop && desktopCaps.hasFfmpeg) {
      duration = 3600;
      onLog('Streaming audio to native desktop FFmpeg pipeline...');
    } else {
      const quickDuration = await probeAudioDurationViaBrowser(file);
      if (quickDuration && quickDuration > 0) {
        duration = quickDuration;
        onLog(`Detected audio duration via metadata: ${duration.toFixed(2)}s`);
      } else {
        ffmpeg = await getFFmpeg(onLog, onProgress);
        await ffmpeg.writeFile(inputName, await fetchFile(file));
        onLog("Reading audio duration from stream metadata...");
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
          onLog(`Parsed audio duration: ${duration.toFixed(2)}s`);
        } else {
          throw new Error('Could not read the audio duration. Try a supported audio file.');
        }
      }
    }
  } else {
    onLog(`Using pre-calculated audio duration: ${duration.toFixed(2)}s`);
  }

  const activeIntervals = getActiveIntervals(duration, options.segments, options.compileMode);
  if (activeIntervals.length === 0) {
    throw new Error("No portions selected to keep. Adjust your trim settings.");
  }

  const effectiveDuration = activeIntervals.reduce((acc, curr) => acc + (curr.end - curr.start), 0);
  const audioFilters = buildAudioFilters(options, effectiveDuration);

  const args: string[] = [];

  if (activeIntervals.length === 1) {
    const { start, end } = activeIntervals[0];
    args.push('-i', inputName, '-vn');
    const filters: string[] = [];
    const isTrimmed = start > 0.001 || Math.abs(end - duration) > 0.001;
    if (isTrimmed) {
      filters.push(`atrim=start=${start}:end=${end}`, 'asetpts=PTS-STARTPTS');
    }
    filters.push(...audioFilters);
    if (filters.length > 0) {
      args.push('-af', filters.join(','));
    }
  } else {
    args.push('-i', inputName, '-vn');
    
    // Multi-segment audio trim concat
    const filterComplexParts: string[] = [];
    const concatInputs: string[] = [];

    activeIntervals.forEach((interval, idx) => {
      filterComplexParts.push(`[0:a]atrim=start=${interval.start}:end=${interval.end},asetpts=PTS-STARTPTS[a${idx}]`);
      concatInputs.push(`[a${idx}]`);
    });

    if (audioFilters.length > 0) {
      const chained = `${concatInputs.join('')}concat=n=${activeIntervals.length}:v=0:a=1[c_out];[c_out]${audioFilters.join(',')}[outa]`;
      filterComplexParts.push(chained);
    } else {
      const concatFilter = `${concatInputs.join('')}concat=n=${activeIntervals.length}:v=0:a=1[outa]`;
      filterComplexParts.push(concatFilter);
    }

    args.push('-filter_complex', filterComplexParts.join('; '), '-map', '[outa]');
  }

  // Set encoder based on format
  if (options.format === 'mp3') {
    args.push('-acodec', 'libmp3lame', '-ar', '44100');
  } else if (options.format === 'ogg') {
    args.push('-acodec', 'libvorbis', '-ar', '44100');
  } else if (options.format === 'm4a') {
    args.push('-acodec', 'aac', '-ar', '44100');
  } else if (options.format === 'flac') {
    args.push('-acodec', 'flac');
  } else {
    // wav - uncompressed pcm
    args.push('-acodec', 'pcm_s16le', '-ar', '44100');
  }

  if (options.format !== 'wav' && options.format !== 'flac') {
    args.push('-ab', options.bitrate);
  }
  if (options.channels === 'mono') {
    args.push('-ac', '1');
  } else if (options.channels === 'stereo') {
    args.push('-ac', '2');
  }
  if (options.removeMetadata) args.push('-map_metadata', '-1');

  args.push(outputName);

  let mimeType = 'audio/mpeg';
  if (options.format === 'wav') mimeType = 'audio/wav';
  if (options.format === 'flac') mimeType = 'audio/flac';
  if (options.format === 'ogg') mimeType = 'audio/ogg';
  if (options.format === 'm4a') mimeType = 'audio/x-m4a';

  if (desktopCaps.isDesktop && desktopCaps.hasFfmpeg) {
    const nativeArgs = options.channels ? args : ['-threads', '0', ...args];
    const nativeBlob = await runFfmpegWithDesktop(
      file,
      inputName,
      outputName,
      nativeArgs.includes('-y') ? nativeArgs : [...nativeArgs.slice(0, -1), '-y', outputName],
      mimeType,
      onProgress,
      { durationSecs: effectiveDuration },
    );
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

  if (!ffmpeg) {
    ffmpeg = await getFFmpeg(onLog, onProgress);
    await ffmpeg.writeFile(inputName, await fetchFile(file));
  }

  onLog(`Starting Audio FFmpeg: ffmpeg ${args.join(' ')}`);
  await ffmpeg.exec(args);

  const data = await ffmpeg.readFile(outputName);
  await ffmpeg.deleteFile(inputName);
  await ffmpeg.deleteFile(outputName);

  const blob = new Blob([data as any], { type: mimeType });
  const url = URL.createObjectURL(blob);

  const originalNameWithoutExt = file.name.substring(0, file.name.lastIndexOf('.'));
  const newName = `${originalNameWithoutExt}_optimized.${options.format}`;

  return {
    blob,
    url,
    name: newName,
    originalSize: file.size,
    newSize: blob.size
  };
};

/**
 * Reads metadata tags and extracts album cover art from a media file
 */
export const readMediaMetadata = async (
  file: File,
  onLog: (msg: string) => void
): Promise<{ tags: MetadataTags; coverUrl: string | null; coverBlob: Blob | null }> => {
  const ffmpeg = await getFFmpeg(onLog);
  
  const inputExt = file.name.split('.').pop()?.toLowerCase() || 'mp3';
  const inputName = createMetadataJobName('metadata_read_input', inputExt);
  const coverName = createMetadataJobName('metadata_cover', 'jpg');

  try {
    await ffmpeg.writeFile(inputName, await fetchFile(file));

    // FFmpeg reports container metadata to its log. A non-zero exit is expected
    // because this probe deliberately has no output file.
    let accumulatedLogs = '';
    const logListener = ({ message }: { message: string }) => {
      accumulatedLogs += message + '\n';
    };

    ffmpeg.on('log', logListener);
    try {
      await ffmpeg.exec(['-i', inputName]);
    } finally {
      ffmpeg.off('log', logListener);
    }

    const tags = parseMediaTagsFromFFmpegLog(accumulatedLogs);
    let coverUrl: string | null = null;
    let coverBlob: Blob | null = null;

    try {
      onLog('Checking for embedded cover art stream...');
      const exitCode = await ffmpeg.exec(['-i', inputName, '-an', '-vcodec', 'mjpeg', '-frames:v', '1', '-f', 'image2', '-y', coverName]);
      requireSuccessfulExec(exitCode, 'Cover art extraction');
      const coverData = await ffmpeg.readFile(coverName);
      if (!(coverData instanceof Uint8Array) || coverData.byteLength === 0) {
        throw new Error('The embedded cover art was empty.');
      }
      coverBlob = new Blob([coverData as BlobPart], { type: 'image/jpeg' });
      coverUrl = URL.createObjectURL(coverBlob);
      onLog('Embedded cover art extracted successfully.');
    } catch {
      onLog('No embedded cover art stream found or format unsupported.');
    }

    return { tags, coverUrl, coverBlob };
  } finally {
    await safeDeleteFile(ffmpeg, inputName);
    await safeDeleteFile(ffmpeg, coverName);
  }
};

/**
 * Writes metadata tags and inserts/replaces cover art in a media file
 */
export const writeMediaMetadata = async (
  file: File,
  tags: MetadataTags,
  newCoverBlob: Blob | null,
  onLog: (msg: string) => void,
  onProgress: (p: number) => void
): Promise<{ blob: Blob; url: string; name: string }> => {
  const ffmpeg = await getFFmpeg(onLog, onProgress);
  
  const inputExt = file.name.split('.').pop()?.toLowerCase() || 'mp3';
  const inputName = createMetadataJobName('metadata_write_input', inputExt);
  const outputName = createMetadataJobName('metadata_write_output', inputExt);
  let coverName = '';

  try {
    await ffmpeg.writeFile(inputName, await fetchFile(file));
  
  const isAudio = file.type.startsWith('audio/') || ['.mp3', '.m4a', '.flac', '.wav', '.ogg', '.opus'].some(e => file.name.toLowerCase().endsWith(e));

  const args = ['-i', inputName];
  
  if (newCoverBlob && isAudio) {
    coverName = createMetadataJobName('metadata_new_cover', 'jpg');
    await ffmpeg.writeFile(coverName, await fetchFile(newCoverBlob));
    args.push('-i', coverName);
    args.push('-map', '0:a', '-map', '1:0', '-c', 'copy', '-disposition:v:0', 'attached_pic');
    if (inputExt === 'mp3') {
      args.push('-metadata:s:v', 'title=Album cover', '-metadata:s:v', 'comment=Cover (front)');
    }
  } else if (newCoverBlob === null && isAudio) {
    args.push('-map', '0:a', '-c', 'copy');
  } else {
    args.push('-map', '0', '-c', 'copy');
  }

  // The editor form is authoritative. Do not retain stale or duplicate source tags.
  args.push('-map_metadata', '-1');
  
  const addMeta = (field: string, val?: string) => {
    if (val !== undefined) {
      args.push('-metadata', `${field}=${val}`);
    }
  };
  
  addMeta('title', tags.title);
  addMeta('artist', tags.artist);
  addMeta('album', tags.album);
  addMeta('date', tags.year);
  addMeta('genre', tags.genre);
  addMeta('comment', tags.comment);

  if (inputExt === 'mp3') {
    args.push('-id3v2_version', '3', '-write_id3v1', '1');
  }
  
  args.push('-y', outputName);
  
  onLog(`Writing metadata tags: ffmpeg ${args.join(' ')}`);
  const exitCode = await ffmpeg.exec(args);
  requireSuccessfulExec(exitCode, 'Metadata update');

  const data = await ffmpeg.readFile(outputName);
  if (!(data instanceof Uint8Array) || data.byteLength === 0) {
    throw new Error('Metadata update produced an empty file.');
  }
  
  const mimeType = file.type;
  const blob = new Blob([data as any], { type: mimeType });
  const url = URL.createObjectURL(blob);
  
  const originalNameWithoutExt = file.name.substring(0, file.name.lastIndexOf('.'));
  const newName = `${originalNameWithoutExt}_tagged.${inputExt}`;
  
    return { blob, url, name: newName };
  } finally {
    await safeDeleteFile(ffmpeg, inputName);
    await safeDeleteFile(ffmpeg, outputName);
    await safeDeleteFile(ffmpeg, coverName);
  }
};

/**
 * Strips all metadata tags and embedded artwork from a media file for privacy protection
 */
export const stripMediaMetadata = async (
  file: File,
  onLog: (msg: string) => void,
  onProgress: (p: number) => void
): Promise<{ blob: Blob; url: string; name: string }> => {
  const ffmpeg = await getFFmpeg(onLog, onProgress);
  
  const inputExt = file.name.split('.').pop()?.toLowerCase() || 'mp3';
  const inputName = createMetadataJobName('metadata_strip_input', inputExt);
  const outputName = createMetadataJobName('metadata_strip_output', inputExt);

  try {
    await ffmpeg.writeFile(inputName, await fetchFile(file));

    const args = ['-i', inputName, '-map_metadata', '-1', '-c', 'copy', '-y', outputName];

    onLog(`Stripping all metadata tags: ffmpeg ${args.join(' ')}`);
    const exitCode = await ffmpeg.exec(args);
    requireSuccessfulExec(exitCode, 'Metadata removal');

    const data = await ffmpeg.readFile(outputName);
    if (!(data instanceof Uint8Array) || data.byteLength === 0) {
      throw new Error('Metadata removal produced an empty file.');
    }
  
  const mimeType = file.type;
  const blob = new Blob([data as any], { type: mimeType });
  const url = URL.createObjectURL(blob);
  
  const originalNameWithoutExt = file.name.substring(0, file.name.lastIndexOf('.'));
  const newName = `${originalNameWithoutExt}_clean.${inputExt}`;
  
    return { blob, url, name: newName };
  } finally {
    await safeDeleteFile(ffmpeg, inputName);
    await safeDeleteFile(ffmpeg, outputName);
  }
};
