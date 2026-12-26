import React, { useState, useEffect, useRef } from 'react';
import { FileUploader } from '../../components/Common/FileUploader';
import { CompressionPresetSelector } from '../../components/Common/CompressionPresetSelector';
import { TrimTimeline } from '../../components/Common/TrimTimeline';
import type { TrimSegment } from '../../components/Common/TrimTimeline';
import { CustomAudioPlayer } from '../../components/Common/CustomAudioPlayer';
import { ResultDownloadButton } from '../../components/Common/ResultDownloadButton';
import CallChip from '../../components/CallChip';
import { ToolHeader } from '../../components/Common/ToolHeader';
import { ToolModeSwitcher } from '../../components/Common/ToolModeSwitcher';
import { WorkspaceShell } from '../../components/Workspace/WorkspaceShell';
import { ErrorBanner } from '../../components/Common/ErrorBanner';
import AnimatedContent from '../../components/AnimatedContent';
import { getDesktopCapabilities, isTauriDesktop } from '../../platform/runtime';

import { compressAudio, getFFmpeg, terminateFFmpeg, beginFFmpegJob, endFFmpegJob } from '../../utils/ffmpeg';
import { formatBytes } from '../../utils/image';
import { downloadResult, isEditableShortcutTarget, loadSetting, saveSetting, shareResult } from '../../utils/batch';
import type { CompressionPreset } from '../../utils/batch';
import { analyzeAudioBPMAndKey, transposeKeyAndBpm } from '../../utils/audioAnalysis';
import type { AudioAnalysisResult } from '../../utils/audioAnalysis';
import { joinAudioFiles } from '../../utils/audioJoiner';
import { processPitchAndSpeed } from '../../utils/audioPitchSpeed';
import { WarmTooltip, WarmTooltipGroup } from '../../components/WarmTooltip';

import {
  CheckCircle2, Music, RefreshCw,
  Disc, Share2, ShieldCheck, Sliders, Layers
} from 'lucide-react';
import { Button } from '../../components/ui/button';
import GlideSelect from '../../components/GlideSelect';
import {
  AdaptiveToolbarRow,
  ToolbarPopover,
  ToolbarToggle,
} from '../../components/toolbar';
import { AudioEditorFrame } from './components/AudioEditorFrame';
import { AudioJoinerPanel } from './components/AudioJoinerPanel';
import { AudioBpmPanel } from './components/AudioBpmPanel';
import { AudioPitchSpeedPanel } from './components/AudioPitchSpeedPanel';
import { useActionHistory } from '../../hooks/useActionHistory';

interface AudioToolsProps {
  mode?: string;
  onGoHome: () => void;
  onSelectTool: (toolId: string) => void;
  onUploadSuccess: () => void;
}

const AUDIO_TOOLS_CONFIG = [
  { id: 'audio-optimizer', label: 'Compress Audio', shortLabel: 'Compress', desc: 'Trim a track, reduce file size & transcode audio formats', icon: Music },
  { id: 'audio-joiner', label: 'Join Audio', shortLabel: 'Join', desc: 'Merge multiple audio files together into a single track', icon: Layers },
  { id: 'audio-bpm-finder', label: 'Find Key & BPM', shortLabel: 'Key & BPM', desc: 'Detect musical key, tempo (BPM) & Camelot wheel code', icon: Disc },
  { id: 'audio-pitch-speed', label: 'Pitch & Speed', shortLabel: 'Pitch & Speed', desc: 'Transpose key pitch (-12 to +12) and adjust tempo (0.5x to 2.0x)', icon: Sliders },
];

const AUDIO_FORMAT_LABELS: Record<string, string> = {
  mp3: 'MP3 Audio',
  aac: 'AAC Audio',
  wav: 'WAV Uncompressed',
  ogg: 'OGG Vorbis',
  flac: 'FLAC Lossless',
  m4a: 'M4A Audio',
};

function transposeKeyDisplay(baseKey: string | null, semitones: number): { root: string; mode: string } {
  if (!baseKey) {
    const pitchNames = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
    const idx = ((0 + semitones) % 12 + 12) % 12;
    return { root: pitchNames[idx], mode: 'major' };
  }

  const parts = baseKey.trim().split(/\s+/);
  const rawRoot = parts[0] || 'C';
  const modeStr = parts[1] || 'Major';
  const isMinor = modeStr.toLowerCase() === 'minor';

  const pitchNamesMajor = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
  const pitchNamesMinor = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'B♭', 'B'];

  const flatToIdx: Record<string, number> = {
    'C': 0, 'C#': 1, 'C♯': 1, 'Db': 1, 'D♭': 1,
    'D': 2, 'D#': 3, 'D♯': 3, 'Eb': 3, 'E♭': 3,
    'E': 4,
    'F': 5, 'F#': 6, 'F♯': 6, 'Gb': 6, 'G♭': 6,
    'G': 7, 'G#': 8, 'G♯': 8, 'Ab': 8, 'A♭': 8,
    'A': 9, 'A#': 10, 'A♯': 10, 'Bb': 10, 'B♭': 10,
    'B': 11
  };

  const baseIdx = flatToIdx[rawRoot] !== undefined ? flatToIdx[rawRoot] : 0;
  const targetIdx = ((baseIdx + semitones) % 12 + 12) % 12;
  const pitchNames = isMinor ? pitchNamesMinor : pitchNamesMajor;
  const rootDisplay = pitchNames[targetIdx];

  return {
    root: rootDisplay,
    mode: isMinor ? 'minor' : 'major',
  };
}

export const AudioTools: React.FC<AudioToolsProps> = ({ mode = 'audio-optimizer', onGoHome, onUploadSuccess }) => {
  const [activeTool, setActiveTool] = useState<string>(mode);

  useEffect(() => {
    if (mode) setActiveTool(mode);
  }, [mode]);

  // Single File State
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>('');

  // Multi-File Joiner State
  const [joinFiles, setJoinFiles] = useState<File[]>([]);

  // Execution & Processing State
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusText, setStatusText] = useState('');
  const [logs, setLogs] = useState<string[]>([]);

  // Trim State (for audio-optimizer)
  const [enableTrim, setEnableTrim] = useState(false);
  const [trimSegments, setTrimSegments] = useState<TrimSegment[]>([]);
  const [trimCompileMode, setTrimCompileMode] = useState<'keep-selected' | 'cut-selected'>('keep-selected');
  const [bitrate, setBitrate] = useState('128k');
  const [format, setFormat] = useState('mp3');
  const [compressionPreset, setCompressionPreset] = useState<CompressionPreset>(() =>
    loadSetting('compactor_audio_compression_preset', 'balanced')
  );
  const [removeMetadata, setRemoveMetadata] = useState(() =>
    loadSetting('compactor_audio_remove_metadata', true)
  );
  const [normalizeAudio, setNormalizeAudio] = useState(false);
  const [fadeInDuration, setFadeInDuration] = useState(0);
  const [fadeOutDuration, setFadeOutDuration] = useState(0);
  const [audioChannels, setAudioChannels] = useState<'original' | 'mono' | 'stereo'>('original');
  const [removeSilence, setRemoveSilence] = useState(false);
  const [noiseReduction, setNoiseReduction] = useState(false);
  const [bassBoost, setBassBoost] = useState(false);
  const [bassBoostDb, setBassBoostDb] = useState(5);
  const [processedPreview, setProcessedPreview] = useState<string | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewBypass, setPreviewBypass] = useState(false);
  const previewUrlRef = useRef<string | null>(null);
  const previewGenerationRef = useRef(0);
  useEffect(() => () => { if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current); }, []);
  useEffect(() => {
    previewGenerationRef.current += 1;
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    previewUrlRef.current = null;
    setProcessedPreview(null);
  }, [file, normalizeAudio, removeSilence, noiseReduction, bassBoost, bassBoostDb, fadeInDuration, fadeOutDuration, audioChannels]);
  const [joinCrossfade, setJoinCrossfade] = useState(0);
  const [joinVolumes, setJoinVolumes] = useState<Map<File, number>>(new Map());
  const [audioDuration, setAudioDuration] = useState(0);
  const [audioCurrentTime, setAudioCurrentTime] = useState(0);
  const [seekToTime, setSeekToTime] = useState<number | null>(null);
  const [isAudioPlaying, setIsAudioPlaying] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Key & BPM Finder State
  const [analysisResult, setAnalysisResult] = useState<AudioAnalysisResult | null>(null);
  const [analyzingBpm, setAnalyzingBpm] = useState(false);

  // Pitch & Speed State
  const [pitchSemitones, setPitchSemitones] = useState<number>(0);
  const [speedRatio, setSpeedRatio] = useState<number>(1.0);
  const [reverbAmount, setReverbAmount] = useState(0);
  const isRestoringAudioHistoryRef = useRef(false);
  const hadAudioSessionRef = useRef(false);

  const audioHistorySnap = {
    enableTrim,
    trimSegments,
    trimCompileMode,
    bitrate,
    format,
    compressionPreset,
    removeMetadata,
    normalizeAudio,
    fadeInDuration,
    fadeOutDuration,
    audioChannels,
    removeSilence,
    noiseReduction,
    bassBoost,
    pitchSemitones,
    speedRatio,
    joinFiles,
  };

  const audioHistory = useActionHistory<typeof audioHistorySnap>(audioHistorySnap, {
    maxEntries: 50,
    enableShortcuts: Boolean((file || joinFiles.length > 0) && !processing),
    isEqual: (a, b) => {
      if (a.joinFiles.length !== b.joinFiles.length) return false;
      for (let i = 0; i < a.joinFiles.length; i++) {
        if (a.joinFiles[i] !== b.joinFiles[i]) return false;
      }
      const { joinFiles: _ja, ...restA } = a;
      const { joinFiles: _jb, ...restB } = b;
      return JSON.stringify(restA) === JSON.stringify(restB);
    },
    onRestore: (snap) => {
      isRestoringAudioHistoryRef.current = true;
      setEnableTrim(snap.enableTrim);
      setTrimSegments(snap.trimSegments);
      setTrimCompileMode(snap.trimCompileMode);
      setBitrate(snap.bitrate);
      setFormat(snap.format);
      setCompressionPreset(snap.compressionPreset);
      setRemoveMetadata(snap.removeMetadata);
      setNormalizeAudio(snap.normalizeAudio);
      setFadeInDuration(snap.fadeInDuration);
      setFadeOutDuration(snap.fadeOutDuration);
      setAudioChannels(snap.audioChannels);
      setRemoveSilence(snap.removeSilence);
      setNoiseReduction(snap.noiseReduction);
      setBassBoost(snap.bassBoost);
      setPitchSemitones(snap.pitchSemitones);
      setSpeedRatio(snap.speedRatio);
      setJoinFiles(snap.joinFiles);
      queueMicrotask(() => {
        isRestoringAudioHistoryRef.current = false;
      });
    },
  });

  useEffect(() => {
    const active = Boolean(file || joinFiles.length > 0);
    if (!active) {
      hadAudioSessionRef.current = false;
      return;
    }
    if (processing || isRestoringAudioHistoryRef.current) return;
    if (!hadAudioSessionRef.current) {
      hadAudioSessionRef.current = true;
      audioHistory.reset(audioHistorySnap);
      return;
    }
    audioHistory.record(audioHistorySnap);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    file,
    joinFiles,
    processing,
    enableTrim,
    trimSegments,
    trimCompileMode,
    bitrate,
    format,
    compressionPreset,
    removeMetadata,
    normalizeAudio,
    fadeInDuration,
    fadeOutDuration,
    audioChannels,
    removeSilence,
    noiseReduction,
    bassBoost,
    pitchSemitones,
    speedRatio,
  ]);

  // Result State
  const [result, setResult] = useState<{
    url: string;
    name: string;
    blob: Blob;
    originalSize: number;
    newSize: number;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (result?.url) {
        URL.revokeObjectURL(result.url);
      }
    };
  }, [result?.url]);

  const logEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    saveSetting('compactor_audio_compression_preset', compressionPreset);
    saveSetting('compactor_audio_remove_metadata', removeMetadata);
  }, [compressionPreset, removeMetadata]);

  const applyCompressionPreset = (value: CompressionPreset) => {
    setCompressionPreset(value);
    setBitrate(value === 'light' ? '192k' : value === 'balanced' ? '128k' : '64k');
    if (format === 'wav' || format === 'flac') setFormat('mp3');
  };

  // Set Preview URL for loaded track
  useEffect(() => {
    if (!file) {
      setPreviewUrl('');
      setAudioDuration(0);
      return;
    }

    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    const tempAudio = new Audio(url);
    tempAudio.preload = 'metadata';
    const releaseProbe = () => {
      tempAudio.onloadedmetadata = null;
      tempAudio.onerror = null;
      tempAudio.src = '';
      tempAudio.load();
    };
    tempAudio.onloadedmetadata = () => {
      if (Number.isFinite(tempAudio.duration)) {
        setAudioDuration(tempAudio.duration);
      }
      releaseProbe();
    };
    tempAudio.onerror = releaseProbe;

    return () => {
      releaseProbe();
      URL.revokeObjectURL(url);
    };
  }, [file]);

  useEffect(() => {
    return () => {
      terminateFFmpeg().catch(() => {});
    };
  }, []);

  useEffect(() => {
    if (logEndRef.current) {
      logEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [logs]);

  const handleLog = (message: string) => {
    setLogs((prev) => [...prev.slice(-100), message]);
    if (message.includes('Setting')) {
      setStatusText(message);
    }
  };

  const reset = () => {
    setFile(null);
    setJoinFiles([]);
    setResult(null);
    setProgress(0);
    setLogs([]);
    setAudioDuration(0);
    setEnableTrim(false);
    setAnalysisResult(null);
    setPitchSemitones(0);
    setSpeedRatio(1.0);
    setReverbAmount(0);
    setBassBoostDb(5);
    setJoinCrossfade(0);
    setJoinVolumes(new Map());
  };

  // Mode Handlers
  const handleFilesSelected = (files: File[]) => {
    if (files.length === 0) return;
    if (activeTool === 'audio-joiner') {
      setFile(current => current ?? files[0]);
      setJoinFiles(prev => {
        const seen = new Set(prev.map(item => `${item.name}:${item.size}:${item.lastModified}`));
        return [...prev, ...files.filter(item => {
          const key = `${item.name}:${item.size}:${item.lastModified}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        })];
      });
    } else {
      setFile(files[0]);
      setResult(null);
      setAnalysisResult(null);

      // Auto-analyze key & BPM for Pitch & Speed and Key Finder
      if (activeTool === 'audio-bpm-finder' || activeTool === 'audio-pitch-speed') {
        runBPMAnalysis(files[0]);
      }
    }
  };

  // Run BPM & Key Analysis
  const runBPMAnalysis = async (targetFile: File) => {
    setAnalyzingBpm(true);
    setErrorMessage(null);
    setStatusText('Analyzing waveform, BPM & pitch profile...');
    try {
      const res = await analyzeAudioBPMAndKey(targetFile);
      setAnalysisResult(res);
      onUploadSuccess();
    } catch (e: unknown) {
      console.error(e);
      setErrorMessage(
        e instanceof Error
          ? `Audio analysis failed: ${e.message}`
          : 'Could not analyze audio track for Key & BPM.'
      );
    } finally {
      setAnalyzingBpm(false);
    }
  };

  // Keep the four operations in one editor session. External routes can still
  // choose an initial operation through `mode`; editor navigation stays local.
  const selectAudioMode = (toolId: string) => {
    if (toolId === 'audio-joiner' && file) {
      setJoinFiles(current => {
        const sourceKey = `${file.name}:${file.size}:${file.lastModified}`;
        return current.some(item => `${item.name}:${item.size}:${item.lastModified}` === sourceKey)
          ? current
          : [file, ...current];
      });
    }
    setActiveTool(toolId);
    if ((toolId === 'audio-bpm-finder' || toolId === 'audio-pitch-speed') && file && !analysisResult) {
      void runBPMAnalysis(file);
    }
  };

  // Run Audio Processing
  const startAudioProcessing = async () => {
    setErrorMessage(null);
    if (activeTool === 'audio-joiner') {
      if (joinFiles.length < 2) {
        setErrorMessage('Please upload at least 2 audio files to join.');
        return;
      }
      setProcessing(true);
      setProgress(10);
      setStatusText('Joining audio tracks 100% client-side...');
      beginFFmpegJob();
      try {
        const joined = await joinAudioFiles(joinFiles, (pct) => setProgress(pct), { crossfadeSeconds: joinCrossfade, volumes: joinFiles.map(track => joinVolumes.get(track) ?? 1) });
        const totalOrig = joinFiles.reduce((acc, f) => acc + f.size, 0);
        setResult({
          url: joined.url,
          name: `joined_audio_${Date.now()}.wav`,
          blob: joined.blob,
          originalSize: totalOrig,
          newSize: joined.totalSize,
        });
        onUploadSuccess();
      } catch (e: any) {
        console.error(e);
        setErrorMessage(`Joining failed: ${e.message || e}`);
      } finally {
        endFFmpegJob();
        setProcessing(false);
      }
      return;
    }

    if (activeTool === 'audio-pitch-speed') {
      if (!file) return;
      if (pitchSemitones === 0 && speedRatio === 1.0 && reverbAmount === 0) {
        setErrorMessage('No changes applied - adjust pitch or speed before exporting.');
        return;
      }
      setProcessing(true);
      setProgress(5);
      const pitchLabel = pitchSemitones !== 0 ? `${pitchSemitones > 0 ? '+' : ''}${pitchSemitones}st` : null;
      const speedLabel = speedRatio !== 1.0 ? `${speedRatio.toFixed(2)}x` : null;
      const changeDesc = [pitchLabel, speedLabel].filter(Boolean).join(' ');
      setStatusText(`Applying ${changeDesc} via Rubber Band WASM - processing offline...`);
      try {
        const processed = await processPitchAndSpeed(
          file,
          { pitchSemitones, speedRatio, reverbAmount },
          (pct) => setProgress(pct)
        );
        const pitchSuffix = pitchSemitones !== 0 ? `_pitch${pitchSemitones > 0 ? '+' : ''}${pitchSemitones}` : '';
        const speedSuffix = speedRatio !== 1.0 ? `_${speedRatio.toFixed(2)}x` : '';
        setResult({
          url: processed.url,
          name: `${file.name.replace(/\.[^/.]+$/, '')}${pitchSuffix}${speedSuffix}.wav`,
          blob: processed.blob,
          originalSize: file.size,
          newSize: processed.blob.size,
        });
        onUploadSuccess();
      } catch (e: any) {
        console.error(e);
        setErrorMessage(`Pitch/Speed change failed: ${e.message || e}`);
      } finally {
        setProcessing(false);
      }
      return;
    }

    // Default: audio-optimizer (Compress Audio)
    if (!file) return;

    setProcessing(true);
    setProgress(0);
    setLogs([]);
    const desktopCaps = await getDesktopCapabilities();
    const usesNativeFfmpeg = desktopCaps.isDesktop && desktopCaps.hasFfmpeg;
    setStatusText(
      usesNativeFfmpeg
        ? 'Streaming audio to native FFmpeg pipeline...'
        : 'Warming up WebAssembly pipeline...'
    );
    if (!usesNativeFfmpeg) {
      beginFFmpegJob();
    }

    try {
      if (!usesNativeFfmpeg) {
        await getFFmpeg(handleLog, setProgress);
      }
      const config = {
        bitrate,
        format,
        segments: enableTrim ? trimSegments : undefined,
        compileMode: enableTrim ? trimCompileMode : undefined,
        duration: audioDuration,
        removeMetadata,
        normalizeAudio,
        fadeInDuration: fadeInDuration > 0 ? fadeInDuration : undefined,
        fadeOutDuration: fadeOutDuration > 0 ? fadeOutDuration : undefined,
        channels: audioChannels !== 'original' ? audioChannels : undefined,
        removeSilence,
        noiseReduction,
        bassBoost,
        bassBoostDb,
      };

      const compressResult = await compressAudio(file, config, handleLog, setProgress);
      setResult(compressResult);
      onUploadSuccess();
    } catch (e: any) {
      console.error(e);
      setLogs((prev) => [...prev, `ERROR: ${e.message || e}`]);
      setErrorMessage(`Processing failed: ${e.message || 'Make sure your browser supports SharedArrayBuffer.'}`);
    } finally {
      endFFmpegJob();
      setProcessing(false);
    }
  };

  const getToolInfo = () => {
    return AUDIO_TOOLS_CONFIG.find(t => t.id === activeTool) || AUDIO_TOOLS_CONFIG[0];
  };

  const currentToolInfo = getToolInfo();
  const transposedInfo = transposeKeyAndBpm(
    analysisResult?.key || null,
    analysisResult?.bpm || null,
    pitchSemitones,
    speedRatio,
  );
  const transposedKey = transposedInfo.hasDetectedKey
    ? {
        root: transposedInfo.root,
        mode: transposedInfo.mode,
        camelot: transposedInfo.camelot,
        baseCamelot: transposedInfo.baseCamelot,
      }
    : transposeKeyDisplay(analysisResult?.key || null, pitchSemitones);
  const currentBpm = transposedInfo.currentBpm;

  const shortcutStateRef = useRef({ file, result, processing, startAudioProcessing });
  shortcutStateRef.current = { file, result, processing, startAudioProcessing };

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if (isEditableShortcutTarget(event.target)) return;
      const s = shortcutStateRef.current;
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && s.file && !s.processing && !s.result) {
        event.preventDefault();
        s.startAudioProcessing();
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's' && s.result) {
        event.preventDefault();
        downloadResult(s.result);
      }
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, []);

  const hasActiveSession = Boolean(file || joinFiles.length > 0 || result || processing);
  const sourceFormat = file?.name.split('.').pop()?.toUpperCase() || 'AUDIO';

  const triggerResultDownload = () => {
    if (!result) return;
    downloadResult(result);
  };

  const activeErrorBanner = errorMessage && !result ? (
    <ErrorBanner
      message={errorMessage}
      onDismiss={() => setErrorMessage(null)}
      onRetry={activeTool === 'audio-bpm-finder' && file ? () => runBPMAnalysis(file) : startAudioProcessing}
    />
  ) : undefined;

  return (
    <div className={`w-full tool-layout audio-tool-layout ${hasActiveSession ? 'has-active-session' : 'is-empty-session'}`}>
      {!hasActiveSession && (
        <ToolHeader
          title="Audio"
          description={currentToolInfo.desc}
          icon={Music}
          onGoHome={onGoHome}
          backLabel="Back to all tools"
        />
      )}
      {/* ── EMPTY UPLOAD STATE ── */}
      {!hasActiveSession && (
        <div className="tool-upload-frame w-full max-w-2xl mx-auto py-2">
          <FileUploader 
            accept="audio/*,video/*,.mp3,.wav,.ogg,.m4a,.aac,.flac,.opus,.webm,.mp4,.mov,.mkv,.avi"
            label={activeTool === 'audio-joiner' ? "Upload Audio Tracks to Merge" : `Upload Audio or Video for ${currentToolInfo.label}`}
            subLabel={activeTool === 'audio-joiner' ? "Drag & drop multiple audio tracks (MP3, WAV, AAC, M4A, FLAC, OPUS)" : "Drag & drop audio (MP3, WAV, OGG, M4A, FLAC, OPUS) or video files (MP4, MOV, MKV, WebM) to extract & process audio"}
            watermarkLabel="AUDIO"
            modeSwitcher={
              <ToolModeSwitcher
                label="Audio tools"
                activeId={activeTool}
                options={AUDIO_TOOLS_CONFIG.map(tool => ({ id: tool.id, label: tool.shortLabel }))}
                onSelect={selectAudioMode}
              />
            }
            toolTitle={currentToolInfo.label}
            toolDescription={currentToolInfo.desc}
            toolEngine={
              activeTool === 'audio-bpm-finder'
                ? 'WebAudio DSP'
                : activeTool === 'audio-pitch-speed'
                ? 'RubberBand WASM'
                : isTauriDesktop()
                ? 'Native FFmpeg'
                : 'FFmpeg WASM'
            }
            onFilesSelected={handleFilesSelected}
            multiple={activeTool === 'audio-joiner'}
            maxSizeMB={Infinity}
          />
        </div>
      )}

      {/* ── ACTIVE WORKSPACE SESSION (Unified Obsidian WorkspaceShell) ── */}
      {hasActiveSession && (
        <WorkspaceShell
          className="workspace-shell--embedded audio-workspace-shell"
          title="Audio"
          fileName={file?.name || (joinFiles.length > 0 ? `${joinFiles.length} tracks` : 'Audio Studio')}
          fileMeta={
            file
              ? `${sourceFormat} · ${formatBytes(file.size)}`
              : `${joinFiles.length} track${joinFiles.length === 1 ? '' : 's'} queued`
          }
          onExit={reset}
          exitLabel="Back to Audio upload"
          ribbonTabs={
            !result
              ? AUDIO_TOOLS_CONFIG.map(tool => {
                  const IconComp = tool.icon;
                  return {
                    id: tool.id,
                    label: tool.shortLabel,
                    icon: <IconComp className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
                  };
                })
              : undefined
          }
          activeRibbonTab={activeTool}
          onRibbonTabChange={selectAudioMode}
          onUndo={!result && !processing ? () => audioHistory.undo() : undefined}
          onRedo={!result && !processing ? () => audioHistory.redo() : undefined}
          canUndo={!result && !processing && audioHistory.canUndo}
          canRedo={!result && !processing && audioHistory.canRedo}
          onQuickSave={result ? triggerResultDownload : undefined}
        >

          {/* ── MODE 2: AUDIO JOINER SETUP ── */}
          {activeTool === 'audio-joiner' && (joinFiles.length > 0 || file) && !result && (
            <AudioJoinerPanel
              file={joinFiles[0] ?? file!}
              joinFiles={joinFiles}
              setJoinFiles={setJoinFiles}
              crossfade={joinCrossfade}
              setCrossfade={setJoinCrossfade}
              volumes={joinVolumes}
              setVolumes={setJoinVolumes}
              onFilesSelected={handleFilesSelected}
              onRunJoin={startAudioProcessing}
              onReset={reset}
              errorBanner={activeErrorBanner}
              activeTool={activeTool}
              onSelectTool={selectAudioMode}
              processing={processing}
              progress={progress}
              statusText={statusText}
            />
          )}

          {/* ── MODE 3: KEY & BPM FINDER RESULT VIEW ── */}
          {activeTool === 'audio-bpm-finder' && file && !result && (
            <AudioBpmPanel
              file={file}
              analyzingBpm={analyzingBpm}
              analysisResult={analysisResult}
              previewUrl={previewUrl}
              onReset={reset}
              onReanalyze={() => runBPMAnalysis(file)}
              onCorrection={(bpm, key) => setAnalysisResult(previous => previous ? { ...previous, bpm, key, mode: key.endsWith('Minor') ? 'Minor' : 'Major', camelot: transposeKeyAndBpm(key, bpm, 0, 1).camelot } : previous)}
              errorBanner={activeErrorBanner}
              activeTool={activeTool}
              onSelectTool={selectAudioMode}
            />
          )}

          {/* ── MODE 4: PITCH & SPEED CONTROLS WITH LIVE KEY/BPM DISPLAY ── */}
          {activeTool === 'audio-pitch-speed' && file && !result && (
            <AudioPitchSpeedPanel
              file={file}
              pitchSemitones={pitchSemitones}
              setPitchSemitones={setPitchSemitones}
              speedRatio={speedRatio}
              reverbAmount={reverbAmount}
              setReverbAmount={setReverbAmount}
              setSpeedRatio={setSpeedRatio}
              analyzingBpm={analyzingBpm}
              transposedKey={transposedKey}
              currentBpm={currentBpm}
              baseKey={analysisResult?.key ?? null}
              baseBpm={analysisResult?.bpm ?? null}
              previewUrl={previewUrl}
              onReset={reset}
              onRunProcess={startAudioProcessing}
              errorBanner={activeErrorBanner}
              activeTool={activeTool}
              onSelectTool={selectAudioMode}
              processing={processing}
              progress={progress}
              statusText={statusText}
            />
          )}

          {/* ── MODE 1: COMPRESS AUDIO SETTINGS (Shared AudioEditorFrame) ── */}
          {activeTool === 'audio-optimizer' && file && !result && (
            <AudioEditorFrame
              file={file}
              activeTool={activeTool}
              onSelectTool={selectAudioMode}
              onChangeFile={reset}
              errorBanner={activeErrorBanner}
              metaText={`${sourceFormat} · ${formatBytes(file.size)} → ${AUDIO_FORMAT_LABELS[format]} (${bitrate})`}
              className="audio-optimizer-editor"
              dock={enableTrim && audioDuration > 0 ? (
                <TrimTimeline
                  className="video-trim-timeline video-trim-timeline--docked"
                  duration={audioDuration}
                  currentTime={audioCurrentTime}
                  isPlaying={isAudioPlaying}
                  onSeek={(time) => { setAudioCurrentTime(time); setSeekToTime(time); }}
                  onChange={(segs, mode) => { setTrimSegments(segs); setTrimCompileMode(mode); }}
                  showFadeControls={false}
                />
              ) : null}
              controls={
                <AdaptiveToolbarRow
                  ariaLabel="Audio compression controls"
                  overflowTitle="More audio options"
                  sections={[
                    {
                      id: 'preset',
                      label: 'Preset',
                      priority: 100,
                      overflowEligible: false,
                      minWidth: 215,
                      content: (
                        <CompressionPresetSelector value={compressionPreset} onChange={applyCompressionPreset} compact />
                      ),
                    },
                    {
                      id: 'output',
                      label: 'Output',
                      priority: 90,
                      minWidth: 365,
                      content: (
                        <>
                          <div className="w-32">
                            <GlideSelect
                              value={format}
                              ariaLabel="Output audio format"
                              onChange={(val) => val && setFormat(val)}
                              options={[
                                { value: 'mp3', label: 'MP3 Audio' },
                                { value: 'aac', label: 'AAC Audio' },
                                { value: 'wav', label: 'WAV Lossless' },
                                { value: 'ogg', label: 'OGG Vorbis' },
                                { value: 'flac', label: 'FLAC Lossless' },
                                { value: 'm4a', label: 'M4A Audio' },
                              ]}
                              surfaceColor="#181918"
                              highlightColor="#242624"
                              accentColor="#ececed"
                              textColor="#ececed"
                              size="sm"
                              radius={0}
                              className="w-full font-mono text-xs"
                            />
                          </div>
                          <div className="w-28">
                            <GlideSelect
                              value={bitrate}
                              ariaLabel="Audio bitrate"
                              onChange={(val) => val && setBitrate(val)}
                              options={[
                                { value: '64k', label: '64 kbps', tag: 'Low' },
                                { value: '96k', label: '96 kbps', tag: 'Med' },
                                { value: '128k', label: '128 kbps', tag: 'Std' },
                                { value: '192k', label: '192 kbps', tag: 'HQ' },
                                { value: '320k', label: '320 kbps', tag: 'Max' },
                              ]}
                              surfaceColor="#181918"
                              highlightColor="#242624"
                              accentColor="#ececed"
                              textColor="#ececed"
                              size="sm"
                              radius={0}
                              className="w-full font-mono text-xs"
                            />
                          </div>
                          <div className="w-24">
                            <GlideSelect
                              value={audioChannels}
                              ariaLabel="Audio channels"
                              onChange={(v) => v && setAudioChannels(v as 'original' | 'mono' | 'stereo')}
                              options={[
                                { value: 'original', label: 'Original' },
                                { value: 'stereo', label: 'Stereo' },
                                { value: 'mono', label: 'Mono' },
                              ]}
                              surfaceColor="#181918"
                              highlightColor="#242624"
                              accentColor="#ececed"
                              textColor="#ececed"
                              size="sm"
                              radius={0}
                              className="w-full font-mono text-xs"
                            />
                          </div>
                        </>
                      ),
                    },
                    {
                      id: 'options',
                      label: 'Options',
                      priority: 60,
                      minWidth: 235,
                      content: (
                        <>
                          <ToolbarPopover
                            title="Audio Transitions"
                            triggerLabel={
                              fadeInDuration > 0 || fadeOutDuration > 0
                                ? `Fades (${fadeInDuration}/${fadeOutDuration}s)`
                                : 'Fades'
                            }
                            triggerAriaLabel="Audio fade controls"
                            width={256}
                          >
                            <div className="ctb-popover-section">
                              <div className="ctb-popover-row">
                                <span className="ctb-popover-row__label">Fade In</span>
                                <div className="w-28">
                                  <GlideSelect
                                    value={String(fadeInDuration)}
                                    ariaLabel="Fade in duration"
                                    onChange={(v) => v && setFadeInDuration(Number(v))}
                                    options={[
                                      { value: '0', label: 'None' },
                                      { value: '0.5', label: '0.5s' },
                                      { value: '1', label: '1s' },
                                      { value: '2', label: '2s' },
                                      { value: '3', label: '3s' },
                                      { value: '5', label: '5s' },
                                    ]}
                                    surfaceColor="#151615"
                                    highlightColor="#242624"
                                    accentColor="#ececed"
                                    textColor="#ececed"
                                    size="sm"
                                    radius={0}
                                    className="w-full font-mono text-xs"
                                  />
                                </div>
                              </div>
                              <div className="ctb-popover-row">
                                <span className="ctb-popover-row__label">Fade Out</span>
                                <div className="w-28">
                                  <GlideSelect
                                    value={String(fadeOutDuration)}
                                    ariaLabel="Fade out duration"
                                    onChange={(v) => v && setFadeOutDuration(Number(v))}
                                    options={[
                                      { value: '0', label: 'None' },
                                      { value: '0.5', label: '0.5s' },
                                      { value: '1', label: '1s' },
                                      { value: '2', label: '2s' },
                                      { value: '3', label: '3s' },
                                      { value: '5', label: '5s' },
                                    ]}
                                    surfaceColor="#151615"
                                    highlightColor="#242624"
                                    accentColor="#ececed"
                                    textColor="#ececed"
                                    size="sm"
                                    radius={0}
                                    className="w-full font-mono text-xs"
                                  />
                                </div>
                              </div>
                            </div>
                          </ToolbarPopover>

                          <ToolbarPopover
                            title="Audio Enhancements"
                            triggerLabel={(() => {
                              const count = [removeMetadata, normalizeAudio, removeSilence, noiseReduction, bassBoost].filter(Boolean).length;
                              return count > 0 ? `Effects (${count})` : 'Effects';
                            })()}
                            triggerAriaLabel="Audio processing effects"
                            triggerIcon={<Sliders className="w-3.5 h-3.5" aria-hidden="true" />}
                            width={268}
                          >
                            <div className="ctb-popover-section">
                              <ToolbarToggle checked={removeMetadata} onChange={setRemoveMetadata} label="Strip Tags" ariaLabel="Strip Tags" />
                              <ToolbarToggle checked={normalizeAudio} onChange={setNormalizeAudio} label="Normalize Loudness" ariaLabel="Normalize" />
                              <ToolbarToggle checked={removeSilence} onChange={setRemoveSilence} label="Trim Silence" ariaLabel="Trim Silence" />
                              <ToolbarToggle checked={noiseReduction} onChange={setNoiseReduction} label="Denoise Hiss & Rumble" ariaLabel="Denoise" />
                              <ToolbarToggle checked={bassBoost} onChange={setBassBoost} label="Bass Boost" ariaLabel="Bass Boost" />
                              {bassBoost && (
                                <div className="ctb-popover-row pl-2">
                                  <span className="ctb-popover-row__label">Boost Gain</span>
                                  <label className="font-mono text-xs text-zinc-200 inline-flex items-center gap-1">
                                    <input
                                      aria-label="Bass boost amount in dB"
                                      type="number"
                                      min="0"
                                      max="12"
                                      step="1"
                                      value={bassBoostDb}
                                      onChange={event => setBassBoostDb(Math.max(0, Math.min(12, Number(event.target.value))))}
                                      className="h-7 w-14 bg-[#151615] border border-[var(--hw-border)] px-2 text-white rounded-[2px]"
                                    />
                                    dB
                                  </label>
                                </div>
                              )}
                            </div>
                          </ToolbarPopover>
                        </>
                      ),
                    },
                    {
                      id: 'trim',
                      label: 'Trim',
                      priority: 45,
                      minWidth: 165,
                      content: (
                        <ToolbarToggle
                          checked={enableTrim}
                          onChange={setEnableTrim}
                          label="Trim Timeline"
                          ariaLabel="Trim Timeline"
                        />
                      ),
                    },
                  ]}
                />
              }
              action={{
                label: 'Process audio',
                disabled: previewBusy,
                onClick: startAudioProcessing,
                processing,
                progress,
                processingLabel: 'ffmpeg',
                processingDetail: statusText || 'Encoding audio...',
              }}
            >
              {/* 01 // Pipeline Telemetry Ledger */}
              <div className="audio-ledger-grid grid grid-cols-2 sm:grid-cols-4 gap-px bg-[var(--hw-border)] border border-[var(--hw-border)]">
                <div className="bg-[#181918] px-3.5 py-2.5">
                  <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">Target Format</span>
                  <strong className="font-mono text-sm text-zinc-100 uppercase">{format}</strong>
                </div>
                <div className="bg-[#181918] px-3.5 py-2.5">
                  <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">Bitrate</span>
                  <strong className="font-mono text-sm text-zinc-100 tabular-nums">{bitrate}</strong>
                </div>
                <div className="bg-[#181918] px-3.5 py-2.5">
                  <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">Channels</span>
                  <strong className="font-mono text-sm text-zinc-100 capitalize">{audioChannels}</strong>
                </div>
                <div className="bg-[#181918] px-3.5 py-2.5">
                  <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">Active DSP</span>
                  <strong className="font-mono text-sm text-zinc-100 truncate block">
                    {[removeMetadata && 'Strip', normalizeAudio && 'Norm', removeSilence && 'Trim', noiseReduction && 'Denoise', bassBoost && 'Bass'].filter(Boolean).join(' · ') || 'None'}
                  </strong>
                </div>
              </div>

              {/* 02 // Audio Monitor Deck */}
              <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
                <button type="button" className="ctb-btn" disabled={previewBusy || processing} onClick={async () => {
                  const generation = previewGenerationRef.current;
                  setPreviewBusy(true);
                  try {
                    const rendered = await compressAudio(file, { bitrate: '192k', format: 'wav', duration: audioDuration, normalizeAudio, fadeInDuration, fadeOutDuration, channels: audioChannels === 'original' ? undefined : audioChannels, removeSilence, noiseReduction, bassBoost, bassBoostDb }, () => {}, () => {});
                    if (generation !== previewGenerationRef.current) { URL.revokeObjectURL(rendered.url); return; }
                    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
                    previewUrlRef.current = rendered.url;
                    setProcessedPreview(rendered.url);
                    setPreviewBypass(false);
                  } catch (error) { setErrorMessage(`Preview failed: ${error instanceof Error ? error.message : String(error)}`); }
                  finally { setPreviewBusy(false); }
                }}>{previewBusy ? 'Preparing preview…' : 'Prepare effects preview'}</button>
                {processedPreview && <button type="button" className="ctb-btn" aria-pressed={previewBypass} onClick={() => setPreviewBypass(value => !value)}>{previewBypass ? 'Original' : 'Effects'} · A/B</button>}
              </div>
              {previewUrl && (
                <CustomAudioPlayer
                  src={processedPreview && !previewBypass ? processedPreview : previewUrl}
                  file={processedPreview && !previewBypass ? undefined : file}
                  title={file.name}
                  subtitle={`${sourceFormat} Audio Track · ${formatBytes(file.size)}`}
                  onTimeUpdate={(t: number) => setAudioCurrentTime(t)}
                  onPlayStateChange={(p: boolean) => setIsAudioPlaying(p)}
                  seekToTime={seekToTime}
                  playbackRange={
                    enableTrim && trimCompileMode === 'keep-selected' && trimSegments.length === 1
                      ? { start: trimSegments[0].start, end: trimSegments[0].end }
                      : null
                  }
                  className="audio-workbench-card"
                />
              )}

            </AudioEditorFrame>
          )}

          {/* ── RESULT DOWNLOAD VIEW ── */}
          {result && (() => {
            const resultExt = result.name.split('.').pop()?.toUpperCase() || (AUDIO_FORMAT_LABELS[format] ?? format.toUpperCase());
            const savedBytes = result.originalSize - result.newSize;
            const deltaPct = result.originalSize > 0
              ? Math.round((Math.abs(savedBytes) / result.originalSize) * 100)
              : 0;
            const isSmaller = savedBytes > 0;
            const engineTag = activeTool === 'audio-pitch-speed' ? 'rubberband' : 'ffmpeg';

            return (
              <div className="result-workbench-wrap flex-1 min-h-0 overflow-y-auto p-5 sm:p-7" role="region" aria-label="Audio export result">
            <AnimatedContent distance={14} duration={0.28} ease="power2.out" trigger="mount" animateOpacity>
              <section className="result-workbench-card" aria-label="Completed audio export">
                <div className="result-workbench-card__topbar">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="result-workbench-card__kicker">00 // EXPORT COMPLETE</span>
                    <CallChip
                      icon="terminal"
                      name={engineTag}
                      argument={`${engineTag} export 0 error`}
                      status="done"
                      size={24}
                      radius={0}
                      surfaceColor="#151615"
                      doneColor="#2ce583"
                      className="font-mono text-xs"
                    />
                  </div>
                  <span className="result-workbench-card__local">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#2ce583]" aria-hidden="true" />
                    100% LOCAL · ZERO UPLOADS
                  </span>
                </div>

                <header className="result-workbench-card__header">
                  <div className="result-workbench-card__badge" aria-hidden="true">
                    <CheckCircle2 className="w-5 h-5 text-[#2ce583]" />
                  </div>
                  <div className="min-w-0">
                    <h2>
                      {activeTool === 'audio-joiner'
                        ? 'Merged audio track ready'
                        : activeTool === 'audio-pitch-speed'
                        ? 'Pitch & speed render complete'
                        : isSmaller
                        ? `Saved ${formatBytes(savedBytes)}`
                        : 'Audio export complete'}
                    </h2>
                    <p>
                      {activeTool === 'audio-joiner'
                        ? `${joinFiles.length} tracks stitched locally to ${resultExt}`
                        : `Processed cleanly on device to ${resultExt}`}
                    </p>
                  </div>
                </header>

                <div className="result-workbench-card__preview">
                  <div className="w-full max-w-2xl">
                    <CustomAudioPlayer
                      src={result.url}
                      file={result.blob}
                      title={result.name}
                      subtitle={`${resultExt} · ${formatBytes(result.newSize)}`}
                    />
                  </div>
                </div>

                <dl className="result-workbench-card__metrics" aria-label="Export details">
                  <div><dt>ORIGINAL</dt><dd>{formatBytes(result.originalSize)}</dd></div>
                  <div><dt>OUTPUT</dt><dd>{formatBytes(result.newSize)}</dd></div>
                  <div>
                    <dt>{isSmaller ? 'SAVINGS' : 'DELTA'}</dt>
                    <dd className={isSmaller ? 'is-accent' : ''}>
                      {isSmaller
                        ? `${deltaPct}% smaller`
                        : savedBytes === 0
                        ? 'Unchanged'
                        : `${formatBytes(Math.abs(savedBytes))} (${deltaPct}%)`}
                    </dd>
                  </div>
                </dl>

                <div className="result-workbench-card__filebar">
                  <div className="min-w-0">
                    <strong title={result.name}>{result.name}</strong>
                    <span>{formatBytes(result.newSize)} · {resultExt}</span>
                  </div>
                  <WarmTooltipGroup delay={220} warmWindow={500}>
                    <div className="flex items-center gap-2 flex-wrap">
                      <WarmTooltip content="Share exported audio" side="top" size="sm" radius={0} surfaceColor="#1b1c1b" inkColor="#ececed">
                        <Button variant="outline" onClick={() => shareResult(result).catch(console.error)} className="result-workbench-card__btn-secondary">
                          <Share2 className="w-3.5 h-3.5" aria-hidden="true" /> Share
                        </Button>
                      </WarmTooltip>
                      <WarmTooltip content="Open another audio file" side="top" size="sm" radius={0} surfaceColor="#1b1c1b" inkColor="#ececed">
                        <Button variant="outline" onClick={reset} className="result-workbench-card__btn-secondary">
                          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" /> Process another track
                        </Button>
                      </WarmTooltip>
                      <ResultDownloadButton result={result} className="result-workbench-card__btn-primary">
                        Download
                      </ResultDownloadButton>
                    </div>
                  </WarmTooltipGroup>
                </div>
              </section>
            </AnimatedContent>
          </div>
            );
          })()}
        </WorkspaceShell>
      )}
    </div>
  );
};
