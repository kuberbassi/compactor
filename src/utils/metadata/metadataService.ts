import { fetchFile } from '@ffmpeg/util';
import { beginFFmpegJob, endFFmpegJob, getFFmpeg, terminateFFmpeg } from '../ffmpeg/core';
import {
  getDesktopCapabilities,
  probeMediaMetadataWithDesktop,
  runFfmpegWithDesktop,
} from '../desktopBridge';
import { getBrowserVideoProcessingLimitBytes } from '../mediaFiles';
import { extractBoundedMediaProbeBytes } from './largeFileProbe';
import type {
  MetadataReadResult,
  FriendlyMetadataValues,
  MetadataVerificationResult,
} from './types';
import {
  getCapabilitiesForFile,
  getMetadataFormatCategory,
  getFormatKey,
} from './types';
import { parseAllFFmpegTags, buildMediaTagEntries, type RawParsedTag } from './parser';
import {
  readImageMetadata,
  writeJpegMetadata,
  stripJpegMetadata,
} from './imageMetadata';
import {
  writePngMetadata,
  stripPngMetadata,
} from './pngMetadata';

let metadataJobSequence = 0;
const createJobName = (prefix: string, ext: string) => {
  metadataJobSequence += 1;
  return `${prefix}_${Date.now().toString(36)}_${metadataJobSequence}.${ext}`;
};

const safeDelete = async (ffmpeg: any, name: string) => {
  if (!name) return;
  await ffmpeg.deleteFile(name).catch(() => undefined);
};

const METADATA_PROBE_TIMEOUT_MS = 15_000;

export function parseFfprobeJsonToRawTags(jsonText: string): RawParsedTag[] {
  const parsed = JSON.parse(jsonText) as {
    format?: {
      duration?: string;
      bit_rate?: string;
      format_name?: string;
      tags?: Record<string, unknown>;
    };
    streams?: Array<{
      index?: number;
      codec_type?: string;
      codec_name?: string;
      tags?: Record<string, unknown>;
    }>;
  };
  const tags: RawParsedTag[] = [];
  if (parsed.format?.tags) {
    for (const [key, val] of Object.entries(parsed.format.tags)) {
      if (val !== undefined && val !== null) {
        tags.push({ key, value: String(val), isStreamLevel: false });
      }
    }
  }
  if (parsed.format?.duration) {
    const secs = Number(parsed.format.duration);
    if (Number.isFinite(secs) && secs >= 0) {
      tags.push({ key: 'duration', value: `${secs.toFixed(2)}s`, isStreamLevel: false });
    }
  }
  if (parsed.format?.bit_rate) {
    const kbps = Math.round(Number(parsed.format.bit_rate) / 1000);
    if (Number.isFinite(kbps) && kbps > 0) {
      tags.push({ key: 'bitrate', value: `${kbps} kbps`, isStreamLevel: false });
    }
  }
  for (const stream of parsed.streams ?? []) {
    const streamIndex = typeof stream.index === 'number' ? stream.index : undefined;
    const streamType = stream.codec_type?.toLowerCase();
    if (stream.tags) {
      for (const [key, val] of Object.entries(stream.tags)) {
        if (val !== undefined && val !== null) {
          tags.push({
            key,
            value: String(val),
            streamIndex,
            streamType,
            isStreamLevel: true,
          });
        }
      }
    }
  }
  return tags;
}

const throwIfAborted = (signal?: AbortSignal) => {
  if (signal?.aborted) {
    throw new DOMException('Metadata probe cancelled.', 'AbortError');
  }
};

/**
 * Universal client-side metadata reader for Audio, Video, and Image files.
 */
export const readAnyMetadata = async (
  file: File,
  onLog: (msg: string) => void = () => {},
  onProgress: (percent: number) => void = () => {},
  signal?: AbortSignal,
): Promise<MetadataReadResult> => {
  const category = getMetadataFormatCategory(file);
  const capabilities = getCapabilitiesForFile(file.name);
  const containerFormat = getFormatKey(file.name);

  throwIfAborted(signal);
  onProgress(12);

  // If it's an image file handled by exifr
  if (category === 'image' && capabilities.readEngine === 'exifr') {
    onLog('Reading image metadata client-side via exifr...');
    onProgress(42);
    const { entries, friendlyValues } = await readImageMetadata(file);
    throwIfAborted(signal);
    onProgress(100);
    return {
      formatCategory: 'image',
      containerFormat,
      entries,
      friendlyValues,
      coverUrl: null,
      coverBlob: null,
      capabilities,
      hasMetadata: entries.length > 0,
    };
  }

  // Audio / Video media probed via native Desktop ffprobe first, then lightweight single-threaded WASM FFmpeg.
  if (capabilities.readEngine === 'ffmpeg') {
    const inputExt = containerFormat || 'mp3';
    const desktopCaps = await getDesktopCapabilities();
    throwIfAborted(signal);

    if (desktopCaps.isDesktop && desktopCaps.hasFfprobe) {
      onLog('Probing media headers natively via ffprobe...');
      onProgress(25);
      const ffprobeJson = await probeMediaMetadataWithDesktop(file, inputExt, {
        signal,
        onProgress,
      });
      throwIfAborted(signal);
      if (ffprobeJson) {
        onProgress(80);
        try {
          const rawTags = parseFfprobeJsonToRawTags(ffprobeJson);
          const { entries, friendlyValues } = buildMediaTagEntries(
            rawTags,
            containerFormat,
            capabilities.canWrite,
          );
          onProgress(100);
          return {
            formatCategory: category,
            containerFormat,
            entries,
            friendlyValues,
            coverUrl: null,
            coverBlob: null,
            capabilities,
            hasMetadata: entries.length > 0,
            rawLog: ffprobeJson,
          };
        } catch (parseErr) {
          onLog(
            `Native ffprobe JSON could not be parsed, falling back to WASM probe (${parseErr instanceof Error ? parseErr.message : String(parseErr)})...`,
          );
        }
      }
    }

    onLog(
      file.size > 64 * 1024 * 1024
        ? 'Probing large media headers without loading payload...'
        : 'Initializing media container probe...',
    );
    onProgress(20);
    const { bytes: probeBytes, isBoundedSlice } = await extractBoundedMediaProbeBytes(file, containerFormat);
    throwIfAborted(signal);
    onProgress(40);

    beginFFmpegJob();
    const onAbortTerminate = () => {
      void terminateFFmpeg();
    };
    if (signal) {
      if (signal.aborted) {
        endFFmpegJob();
        throw new DOMException('Metadata probe cancelled.', 'AbortError');
      }
      signal.addEventListener('abort', onAbortTerminate, { once: true });
    }
    try {
      // Use lightweight single-threaded core for header inspection to avoid spawning 32 pthread workers.
      const ffmpeg = await getFFmpeg(onLog, undefined, { preferSingleThreaded: true });
      throwIfAborted(signal);
      onProgress(60);
      const inputName = createJobName('meta_probe_in', inputExt);
      const coverName = createJobName('meta_cover_extract', 'jpg');

      let accumulatedLogs = '';
      const logListener = ({ message }: { message: string }) => {
        accumulatedLogs += message + '\n';
      };

      ffmpeg.on('log', logListener);

      try {
        await ffmpeg.writeFile(inputName, probeBytes);
        throwIfAborted(signal);

        try {
          await ffmpeg.exec(['-i', inputName], METADATA_PROBE_TIMEOUT_MS);
        } catch {
          // -i exit code is non-zero when no output is specified; this is normal
        }
        throwIfAborted(signal);

        const rawTags = parseAllFFmpegTags(accumulatedLogs);
        onProgress(80);
        const { entries, friendlyValues } = buildMediaTagEntries(
          rawTags,
          containerFormat,
          capabilities.canWrite,
        );

        let coverUrl: string | null = null;
        let coverBlob: Blob | null = null;

        // Optional secondary probe: cover art extraction must never block or fail primary metadata.
        if (capabilities.canEditCoverArt && !isBoundedSlice && !signal?.aborted) {
          try {
            onLog('Inspecting file for embedded album artwork...');
            onProgress(90);
            const exitCode = await ffmpeg.exec(
              [
                '-i',
                inputName,
                '-an',
                '-vcodec',
                'mjpeg',
                '-frames:v',
                '1',
                '-f',
                'image2',
                '-y',
                coverName,
              ],
              METADATA_PROBE_TIMEOUT_MS,
            );
            if (exitCode === 0 && !signal?.aborted) {
              const data = await ffmpeg.readFile(coverName);
              if (data instanceof Uint8Array && data.byteLength > 0) {
                coverBlob = new Blob([data as BlobPart], { type: 'image/jpeg' });
                coverUrl = URL.createObjectURL(coverBlob);
                onLog('Cover art detected and loaded.');
              }
            }
          } catch {
            // No attached picture or optional artwork probe timed out
          }
        }

        onProgress(100);
        return {
          formatCategory: category,
          containerFormat,
          entries,
          friendlyValues,
          coverUrl,
          coverBlob,
          capabilities,
          hasMetadata: entries.length > 0,
          rawLog: accumulatedLogs,
        };
      } finally {
        ffmpeg.off('log', logListener);
        await safeDelete(ffmpeg, inputName);
        await safeDelete(ffmpeg, coverName);
      }
    } finally {
      if (signal) {
        signal.removeEventListener('abort', onAbortTerminate);
      }
      endFFmpegJob();
    }
  }

  onProgress(100);
  // Fallback for unsupported formats
  return {
    formatCategory: 'unsupported',
    containerFormat,
    entries: [],
    friendlyValues: {},
    coverUrl: null,
    coverBlob: null,
    capabilities,
    hasMetadata: false,
  };
};

/**
 * Universal client-side metadata writer.
 */
export const writeAnyMetadata = async (
  file: File,
  updates: FriendlyMetadataValues,
  newCoverBlob: Blob | null | undefined, // undefined = unchanged, null = remove, Blob = set
  onLog: (msg: string) => void = () => {},
  onProgress: (p: number) => void = () => {}
): Promise<{ blob: Blob; url: string; name: string }> => {
  const capabilities = getCapabilitiesForFile(file.name);
  if (!capabilities.canWrite) {
    throw new Error(
      `Writing metadata for ${file.name} is not supported client-side.`
    );
  }

  // JPEG via piexif
  if (capabilities.writeEngine === 'piexif') {
    onLog('Writing JPEG EXIF metadata losslessly...');
    return await writeJpegMetadata(file, updates);
  }

  // PNG via lossless chunk framing + CRC-32 recalculation
  if (capabilities.writeEngine === 'png') {
    onLog('Writing PNG metadata chunks losslessly...');
    return await writePngMetadata(file, updates);
  }

  // Audio / Video via FFmpeg (desktop chunked native pipeline for multi-GB support, WASM fallback)
  if (capabilities.writeEngine === 'ffmpeg') {
    const containerFormat = getFormatKey(file.name);
    const inputName = createJobName('meta_write_in', containerFormat);
    const outputName = createJobName('meta_write_out', containerFormat);
    const originalNameWithoutExt = file.name.lastIndexOf('.') >= 0
      ? file.name.substring(0, file.name.lastIndexOf('.'))
      : file.name;
    const newName = `${originalNameWithoutExt}_tagged.${containerFormat}`;

    const buildMetadataArgs = (coverFileName?: string): string[] => {
      const metaArgs: string[] = ['-i', inputName];
      if (coverFileName) {
        metaArgs.push('-i', coverFileName, '-map', '0:a', '-map', '1:0', '-c', 'copy', '-disposition:v:0', 'attached_pic');
        if (containerFormat === 'mp3') {
          metaArgs.push('-metadata:s:v', 'title=Album cover', '-metadata:s:v', 'comment=Cover (front)');
        }
      } else if (capabilities.canEditCoverArt && newCoverBlob === null) {
        metaArgs.push('-map', '0:a', '-c', 'copy');
      } else {
        metaArgs.push('-map', '0', '-c', 'copy');
      }

      const addMeta = (field: string, val?: string) => {
        if (val !== undefined) {
          metaArgs.push('-metadata', `${field}=${val}`);
          if (['ogg', 'opus'].includes(containerFormat)) {
            metaArgs.push('-metadata:s:a:0', `${field}=${val}`);
          }
        }
      };

      if (updates.title !== undefined) addMeta('title', updates.title);
      if (updates.artist !== undefined) {
        addMeta('artist', updates.artist);
        addMeta('author', updates.artist);
      }
      if (updates.album !== undefined) addMeta('album', updates.album);
      if (updates.year !== undefined) {
        addMeta('date', updates.year);
        addMeta('year', updates.year);
      }
      if (updates.genre !== undefined) addMeta('genre', updates.genre);
      if (updates.comment !== undefined) {
        addMeta('comment', updates.comment);
        addMeta('description', updates.comment);
      }
      if (updates.copyright !== undefined) addMeta('copyright', updates.copyright);
      if (updates.track !== undefined) addMeta('track', updates.track);
      if (containerFormat === 'mp3') {
        metaArgs.push('-id3v2_version', '3', '-write_id3v1', '1');
      }
      metaArgs.push('-y', outputName);
      return metaArgs;
    };

    const canUseDesktopDirect = !(capabilities.canEditCoverArt && newCoverBlob instanceof Blob);
    if (canUseDesktopDirect) {
      const desktopCaps = await getDesktopCapabilities();
      if (desktopCaps.isDesktop && desktopCaps.hasFfmpeg) {
        onLog('Writing metadata tags via native desktop FFmpeg stream copy...');
        const desktopBlob = await runFfmpegWithDesktop(
          file,
          inputName,
          outputName,
          buildMetadataArgs(),
          file.type || 'application/octet-stream',
          onProgress,
        );
        if (desktopBlob) {
          return { blob: desktopBlob, url: URL.createObjectURL(desktopBlob), name: newName };
        }
      }
    }

    const browserLimit = getBrowserVideoProcessingLimitBytes();
    if (file.size > browserLimit) {
      throw new Error(
        `Saving metadata changes in-browser supports files up to ${Math.round(browserLimit / (1024 * 1024))} MB; metadata inspection works for any file size.`,
      );
    }

    const ffmpeg = await getFFmpeg(onLog, onProgress);
    let coverName = '';

    try {
      await ffmpeg.writeFile(inputName, await fetchFile(file));

      if (capabilities.canEditCoverArt && newCoverBlob instanceof Blob) {
        coverName = createJobName('meta_write_cover', 'jpg');
        await ffmpeg.writeFile(coverName, await fetchFile(newCoverBlob));
      }

      const args = buildMetadataArgs(coverName || undefined);

      onLog(`Writing metadata tags via FFmpeg stream copy...`);
      const exitCode = await ffmpeg.exec(args);
      if (exitCode !== 0) {
        throw new Error(`FFmpeg metadata write failed (exit code ${exitCode})`);
      }

      const data = await ffmpeg.readFile(outputName);
      if (!(data instanceof Uint8Array) || data.byteLength === 0) {
        throw new Error('Metadata update produced an empty output file.');
      }

      const blob = new Blob([data as any], { type: file.type });
      const url = URL.createObjectURL(blob);
      const originalNameWithoutExt = file.name.substring(
        0,
        file.name.lastIndexOf('.')
      );
      const newName = `${originalNameWithoutExt}_tagged.${containerFormat}`;

      return { blob, url, name: newName };
    } finally {
      await safeDelete(ffmpeg, inputName);
      await safeDelete(ffmpeg, outputName);
      if (coverName) await safeDelete(ffmpeg, coverName);
    }
  }

  throw new Error(`No metadata engine found for ${file.name}`);
};

/**
 * Universal metadata stripper with explicit format-verified removal scopes.
 */
export const stripAnyMetadata = async (
  file: File,
  onLog: (msg: string) => void = () => {},
  onProgress: (p: number) => void = () => {}
): Promise<{ blob: Blob; url: string; name: string }> => {
  const capabilities = getCapabilitiesForFile(file.name);
  if (!capabilities.canStrip) {
    throw new Error(
      `Metadata removal is not supported for ${file.name}.`
    );
  }

  // JPEG via piexif
  if (capabilities.writeEngine === 'piexif') {
    onLog('Losslessly stripping EXIF/GPS metadata from JPEG...');
    return await stripJpegMetadata(file);
  }

  // PNG via lossless chunk filtering + CRC-32 recalculation
  if (capabilities.writeEngine === 'png') {
    onLog('Losslessly stripping PNG metadata chunks...');
    return await stripPngMetadata(file);
  }

  // Audio / Video via FFmpeg (desktop chunked native pipeline for multi-GB support, WASM fallback)
  if (capabilities.writeEngine === 'ffmpeg') {
    const containerFormat = getFormatKey(file.name);
    const inputName = createJobName('meta_strip_in', containerFormat);
    const outputName = createJobName('meta_strip_out', containerFormat);
    const originalNameWithoutExt = file.name.lastIndexOf('.') >= 0
      ? file.name.substring(0, file.name.lastIndexOf('.'))
      : file.name;
    const newName = `${originalNameWithoutExt}_clean.${containerFormat}`;

    const args = ['-i', inputName];
    if (capabilities.canEditCoverArt) {
      args.push('-map', '0:a');
    } else {
      args.push('-map', '0');
    }
    args.push(
      '-map_metadata',
      '-1',
      '-map_metadata:s',
      '-1',
      '-map_chapters',
      '-1',
      '-fflags',
      '+bitexact',
      '-c',
      'copy',
      '-y',
      outputName,
    );

    const desktopCaps = await getDesktopCapabilities();
    if (desktopCaps.isDesktop && desktopCaps.hasFfmpeg) {
      onLog('Stripping metadata tags via native desktop FFmpeg stream copy...');
      const desktopBlob = await runFfmpegWithDesktop(
        file,
        inputName,
        outputName,
        args,
        file.type || 'application/octet-stream',
        onProgress,
      );
      if (desktopBlob) {
        return { blob: desktopBlob, url: URL.createObjectURL(desktopBlob), name: newName };
      }
    }

    const browserLimit = getBrowserVideoProcessingLimitBytes();
    if (file.size > browserLimit) {
      throw new Error(
        `Stripping metadata in-browser supports files up to ${Math.round(browserLimit / (1024 * 1024))} MB; metadata inspection works for any file size.`,
      );
    }

    const ffmpeg = await getFFmpeg(onLog, onProgress);

    try {
      await ffmpeg.writeFile(inputName, await fetchFile(file));

      onLog(`Stripping all container & stream metadata tags...`);
      const exitCode = await ffmpeg.exec(args);
      if (exitCode !== 0) {
        throw new Error(`FFmpeg metadata strip failed (exit code ${exitCode})`);
      }

      const data = await ffmpeg.readFile(outputName);
      if (!(data instanceof Uint8Array) || data.byteLength === 0) {
        throw new Error('Metadata removal produced an empty file.');
      }

      const blob = new Blob([data as any], { type: file.type });
      const url = URL.createObjectURL(blob);
      const originalNameWithoutExt = file.name.substring(
        0,
        file.name.lastIndexOf('.')
      );
      const newName = `${originalNameWithoutExt}_clean.${containerFormat}`;

      return { blob, url, name: newName };
    } finally {
      await safeDelete(ffmpeg, inputName);
      await safeDelete(ffmpeg, outputName);
    }
  }

  throw new Error(`No metadata engine found for ${file.name}`);
};

/**
 * Re-reads the generated file to verify whether the requested metadata changes
 * were actually retained, dropped, or normalized by the container.
 */
export const verifySavedMetadata = async (
  savedFile: File,
  requestedTags: FriendlyMetadataValues
): Promise<MetadataVerificationResult> => {
  const readBack = await readAnyMetadata(savedFile);
  const retained: string[] = [];
  const dropped: string[] = [];
  const normalized: { id: string; requested: string; actual: string }[] = [];

  const checkField = (
    fieldId: string,
    reqVal: string | undefined,
    actualVal: string | undefined
  ) => {
    if (reqVal === undefined || reqVal.trim() === '') return;

    if (!actualVal || actualVal.trim() === '') {
      dropped.push(fieldId);
    } else if (actualVal.trim() === reqVal.trim()) {
      retained.push(fieldId);
    } else {
      // Value might have been normalized (e.g. date format or whitespace)
      normalized.push({
        id: fieldId,
        requested: reqVal.trim(),
        actual: actualVal.trim(),
      });
    }
  };

  checkField('title', requestedTags.title, readBack.friendlyValues.title);
  checkField('artist', requestedTags.artist, readBack.friendlyValues.artist);
  checkField('album', requestedTags.album, readBack.friendlyValues.album);
  checkField('year', requestedTags.year, readBack.friendlyValues.year);
  checkField('genre', requestedTags.genre, readBack.friendlyValues.genre);
  checkField('comment', requestedTags.comment, readBack.friendlyValues.comment);
  checkField('copyright', requestedTags.copyright, readBack.friendlyValues.copyright);
  checkField('track', requestedTags.track, readBack.friendlyValues.track);

  // Check image fields
  checkField(
    'imageDescription',
    requestedTags.imageDescription,
    readBack.friendlyValues.imageDescription
  );
  checkField('make', requestedTags.make, readBack.friendlyValues.make);
  checkField('model', requestedTags.model, readBack.friendlyValues.model);
  checkField('software', requestedTags.software, readBack.friendlyValues.software);
  checkField(
    'artistCreator',
    requestedTags.artistCreator,
    readBack.friendlyValues.artistCreator
  );
  checkField(
    'copyrightNotice',
    requestedTags.copyrightNotice,
    readBack.friendlyValues.copyrightNotice
  );

  return {
    verified: dropped.length === 0,
    persistedCount: retained.length,
    droppedCount: dropped.length,
    normalizedCount: normalized.length,
    details: {
      retained,
      dropped,
      normalized,
    },
  };
};
