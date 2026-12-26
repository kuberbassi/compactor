import { useState, useEffect, useRef } from 'react';
import { FileUploader } from '../../components/Common/FileUploader';
import { ToolHeader } from '../../components/Common/ToolHeader';
import { TrimTimeline } from '../../components/Common/TrimTimeline';
import type { TrimSegment, TrimTimelineHandle, TrimTimelineSnapshot } from '../../components/Common/TrimTimeline';
import { VideoTrimmerSidebar } from './components/VideoTrimmerSidebar';
import type { WorkspaceToolItem } from '../../components/Workspace/WorkspaceControls';
import { compressVideo, getFFmpeg, terminateFFmpeg } from '../../utils/ffmpeg';
import { formatBytes } from '../../utils/image';
import { encodePngWithRust } from '../../utils/rustCore';
import { getFileFormatLabel } from '../../utils/conversionCapabilities';
import { getBrowserVideoProcessingLimitBytes, isGifFile } from '../../utils/mediaFiles';
import { isTauriDesktop } from '../../utils/desktopBridge';
import { downloadResult, isEditableShortcutTarget, loadSetting, saveSetting } from '../../utils/batch';
import { notifyExportSuccess } from '../../components/Common/ExportToastHost';
import type { CompressionPreset } from '../../utils/batch';
import {
  Video as FileVideo,
  AlertTriangle as WarningIcon,
  Zap,
  Scissors,
  Film,
  Music,
  Play,
  Pause,
  Camera,
  X,
} from 'lucide-react';
import { MediaTransportControls } from '../../components/Common/MediaTransportControls';
import { getDesktopCapabilities } from '../../utils/desktopBridge';
import { Button } from '../../components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '../../components/ui/dialog';
import { VideoSettingsPanel, type VideoTabId } from './components/VideoSettingsPanel';
import { VideoResultCard } from './components/VideoResultCard';
import SlideCommit from '../../components/SlideCommit';
import AnimatedContent from '../../components/AnimatedContent';
import HoldButton from '../../components/HoldButton';
import { useActionHistory } from '../../hooks/useActionHistory';

export type VideoMode = 'compress' | 'gif' | 'mute' | 'to-audio' | 'to-text' | 'whatsapp' | 'instagram' | 'tiktok' | 'x' | 'discord' | 'telegram' | 'facebook' | 'youtube' | 'convert';

interface VideoCompressorProps {
  mode: VideoMode;
  initialTab?: VideoTabId;
  onGoHome: () => void;
  onSelectTool: (toolId: string) => void;
  onUploadSuccess: () => void;
}

const VIDEO_TABS: WorkspaceToolItem<VideoTabId>[] = [
  { id: 'compress', label: 'Compress', Icon: Zap },
  { id: 'trim', label: 'Trim', Icon: Scissors },
  { id: 'format', label: 'Format', Icon: Film },
  { id: 'audio', label: 'Audio', Icon: Music },
];

const TARGET_PRESET_MAP: Record<string, { name: string; maxMB?: number; badge: string }> = {
  general: { name: 'General / Custom Compression', maxMB: undefined, badge: 'Standard quality compression' },
  whatsapp: { name: 'WhatsApp Video (≤16 MB)', maxMB: 15.2, badge: 'Guaranteed ≤15.5 MB for WhatsApp attachments' },
  discord: { name: 'Discord Free (≤10 MB)', maxMB: 9.3, badge: 'Guaranteed ≤9.5 MB for Discord free upload limit' },
  tiktok: { name: 'TikTok Upload (≤70 MB)', maxMB: 68.0, badge: 'Optimized for TikTok mobile feed' },
  instagram: { name: 'Instagram Reels & Stories (≤95 MB)', maxMB: 92.0, badge: 'Optimized for Instagram Reels & Stories' },
};

export const VideoCompressor: React.FC<VideoCompressorProps> = ({ mode, initialTab, onGoHome, onUploadSuccess }) => {
  const currentMode = mode;
  
  // File and processing status trackers
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [format, setFormat] = useState<string>(mode === 'gif' ? 'gif' : 'mp4');
  const sourceIsGif = Boolean(file && isGifFile(file));
  const createsGif = format === 'gif' || sourceIsGif;
  const browserMemoryGB = typeof navigator !== 'undefined'
    ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory
    : undefined;
  const browserProcessingLimit = isTauriDesktop()
    ? Number.POSITIVE_INFINITY
    : getBrowserVideoProcessingLimitBytes(browserMemoryGB);
  const exceedsBrowserProcessingLimit = Boolean(file && file.size > browserProcessingLimit);

  const [activeTab, setActiveTab] = useState<VideoTabId>(
    initialTab ?? (currentMode === 'gif' ? 'format' : currentMode === 'to-audio' || currentMode === 'mute' ? 'audio' : 'compress')
  );

  useEffect(() => {
    if (!file) {
      setPreviewUrl('');
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file]);

  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusText, setStatusText] = useState('');
  const [logs, setLogs] = useState<string[]>([]);
  const [showAbortConfirm, setShowAbortConfirm] = useState(false);

  const isCancelledRef = useRef<boolean>(false);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      terminateFFmpeg().catch(() => {});
    };
  }, []);

  const cancelProcessing = () => {
    isCancelledRef.current = true;
    abortControllerRef.current?.abort();
    setShowAbortConfirm(false);
    terminateFFmpeg();
    setProcessing(false);
    setProgress(0);
    setStatusText('Processing cancelled by user.');
    setLogs((prev) => [...prev, 'Process aborted by user.']);
  };

  // Media player sync hooks
  const videoRef = useRef<HTMLVideoElement>(null);
  const [videoDuration, setVideoDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(true);
  const [volume, setVolume] = useState(0.8);
  const [videoRotation, setVideoRotation] = useState<0 | 90 | 180 | 270>(0);
  const [videoFlipH, setVideoFlipH] = useState(false);
  const [videoFlipV, setVideoFlipV] = useState(false);

  const togglePlay = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      const singleCut =
        enableTrim && trimCompileMode === 'keep-selected' && trimSegments.length === 1
          ? trimSegments[0]
          : null;
      if (singleCut && (vid.currentTime < singleCut.start - 0.02 || vid.currentTime >= singleCut.end - 0.05)) {
        vid.currentTime = singleCut.start;
        setCurrentTime(singleCut.start);
      }
      vid.play().then(() => setIsPlaying(true)).catch(() => {});
    } else {
      vid.pause();
      setIsPlaying(false);
    }
  };

  const toggleMute = () => {
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    if (videoRef.current) {
      videoRef.current.muted = nextMuted;
      if (!nextMuted && volume === 0) {
        videoRef.current.volume = 0.8;
        setVolume(0.8);
      }
    }
  };

  const handleVolumeChange = (nextVol: number) => {
    const clamped = Math.max(0, Math.min(1, nextVol));
    setVolume(clamped);
    setIsMuted(clamped === 0);
    if (videoRef.current) {
      videoRef.current.volume = clamped;
      videoRef.current.muted = clamped === 0;
    }
  };

  // Trim segments list and editing state
  const [enableTrim, setEnableTrim] = useState(false);
  const [trimSegments, setTrimSegments] = useState<TrimSegment[]>([]);
  const [trimCompileMode, setTrimCompileMode] = useState<'keep-selected' | 'cut-selected'>('keep-selected');
  const [trimSnapshot, setTrimSnapshot] = useState<TrimTimelineSnapshot | null>(null);
  const [showTrimInspector, setShowTrimInspector] = useState(true);
  const [fastStreamCut, setFastStreamCut] = useState(false);
  const [directSaveToDisk, setDirectSaveToDisk] = useState(false);
  const trimTimelineRef = useRef<TrimTimelineHandle | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [removeAudio, setRemoveAudio] = useState(mode === 'mute');
  const [extractAudio, setExtractAudio] = useState(mode === 'to-audio');

  const reset = () => {
    setFile(null);
    setResult(null);
    setProgress(0);
    setProcessing(false);
    setStatusText('');
    setLogs([]);
    setErrorMessage(null);
    setEnableTrim(false);
    setTrimSegments([]);
    setTrimSnapshot(null);
    setShowTrimInspector(true);
    const startsInAudioMode = mode === 'to-audio';
    const startsInGifMode = mode === 'gif';
    setExtractAudio(startsInAudioMode);
    setRemoveAudio(mode === 'mute');
    setFormat(startsInGifMode ? 'gif' : 'mp4');
    setActiveTab(initialTab ?? (startsInGifMode ? 'format' : startsInAudioMode || mode === 'mute' ? 'audio' : 'compress'));
  };
  
  // Completed compression results metadata
  const [result, setResult] = useState<{
    url: string;
    name: string;
    blob: Blob;
    originalSize: number;
    newSize: number;
    savedFilePath?: string;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (result?.url) {
        URL.revokeObjectURL(result.url);
      }
    };
  }, [result?.url]);

  // WASM Engine Settings
  const [compressionPreset, setCompressionPreset] = useState<CompressionPreset>(() =>
    loadSetting('compactor_video_compression_preset', 'balanced')
  );
  const [removeMetadata, setRemoveMetadata] = useState(() =>
    loadSetting('compactor_video_remove_metadata', true)
  );
  const [crf, setCrf] = useState(28);
  const [scale, setScale] = useState('no-scale');
  const [preset, setPreset] = useState('fast');
  // Audio & GIF Specific Settings
  const [audioFormat, setAudioFormat] = useState<'mp3' | 'aac' | 'wav'>('mp3');
  const [audioBitrate, setAudioBitrate] = useState<'128k' | '192k' | '320k'>('192k');
  const [gifFps, setGifFps] = useState<number>(15);

  // Target Platform Presets (General, WhatsApp, Discord, TikTok, Instagram)
  type TargetPreset = 'general' | 'whatsapp' | 'discord' | 'tiktok' | 'instagram';
  const [targetPreset, setTargetPreset] = useState<TargetPreset>('general');
  const [showAdvanced, setShowAdvanced] = useState<boolean>(false);
  const isRestoringVideoHistoryRef = useRef(false);
  const resetNextVideoHistoryRef = useRef(true);

  const videoHistorySnap = {
    compressionPreset,
    removeMetadata,
    crf,
    scale,
    preset,
    format,
    removeAudio,
    extractAudio,
    targetPreset,
    audioFormat,
    audioBitrate,
    gifFps,
    videoRotation,
    videoFlipH,
    videoFlipV,
    enableTrim,
    trimSegments,
    trimCompileMode,
  };

  const videoHistory = useActionHistory<typeof videoHistorySnap>(videoHistorySnap, {
    maxEntries: 50,
    enableShortcuts: Boolean(file && !result && !processing),
    onRestore: (snap) => {
      isRestoringVideoHistoryRef.current = true;
      setCompressionPreset(snap.compressionPreset);
      setRemoveMetadata(snap.removeMetadata);
      setCrf(snap.crf);
      setScale(snap.scale);
      setPreset(snap.preset);
      setFormat(snap.format);
      setRemoveAudio(snap.removeAudio);
      setExtractAudio(snap.extractAudio);
      setTargetPreset(snap.targetPreset);
      setAudioFormat(snap.audioFormat);
      setAudioBitrate(snap.audioBitrate);
      setGifFps(snap.gifFps);
      setVideoRotation(snap.videoRotation);
      setVideoFlipH(snap.videoFlipH);
      setVideoFlipV(snap.videoFlipV);
      setEnableTrim(snap.enableTrim);
      setTrimSegments(snap.trimSegments);
      setTrimCompileMode(snap.trimCompileMode);
      queueMicrotask(() => {
        isRestoringVideoHistoryRef.current = false;
      });
    },
  });

  useEffect(() => {
    if (!file || result || processing || isRestoringVideoHistoryRef.current) return;
    if (resetNextVideoHistoryRef.current) {
      resetNextVideoHistoryRef.current = false;
      videoHistory.reset(videoHistorySnap);
      return;
    }
    videoHistory.record(videoHistorySnap);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    file,
    result,
    processing,
    compressionPreset,
    removeMetadata,
    crf,
    scale,
    preset,
    format,
    removeAudio,
    extractAudio,
    targetPreset,
    audioFormat,
    audioBitrate,
    gifFps,
    videoRotation,
    videoFlipH,
    videoFlipV,
    enableTrim,
    trimSegments,
    trimCompileMode,
  ]);

  useEffect(() => {
    saveSetting('compactor_video_compression_preset', compressionPreset);
    saveSetting('compactor_video_remove_metadata', removeMetadata);
  }, [compressionPreset, removeMetadata]);

  const applyCompressionPreset = (value: CompressionPreset) => {
    setCompressionPreset(value);
    if (value === 'light') {
      setCrf(22); setPreset('fast');
    } else if (value === 'balanced') {
      setCrf(28); setPreset('medium');
    } else {
      setCrf(32); setPreset('slow');
    }
  };

  useEffect(() => {
    if (currentMode === 'whatsapp' || currentMode === 'discord' || currentMode === 'tiktok' || currentMode === 'instagram') {
      setTargetPreset(currentMode);
    }
  }, [currentMode]);




  const getToolDescription = () => {
    if (sourceIsGif) return 'Preview and recompress animated GIFs locally with adjustable frame rate, scale, and quality.';
    if (createsGif) return 'Trim and convert video into a looping GIF with adjustable size and frame rate.';
    if (extractAudio) return 'Extract an MP3, AAC, or WAV audio track from your video without downloading another video file.';
    switch (currentMode) {
      case 'mute': return 'Strip audio channels from your video files with zero quality loss.';
      default: return 'Trim, resize, and compress videos for the way you want to share them.';
    }
  };

  const getActionButtonText = () => {
    if (sourceIsGif) return 'Compress GIF';
    if (createsGif) return 'Export GIF';
    if (extractAudio) return 'Extract Audio';
    switch (currentMode) {
      case 'mute': return 'Mute Video';
      default: return 'Start Compression';
    }
  };

  const logEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (logEndRef.current) {
      logEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [logs]);

  useEffect(() => {
    setRemoveAudio(mode === 'mute');
    setExtractAudio(mode === 'to-audio');
    setActiveTab(initialTab ?? (mode === 'gif' ? 'format' : mode === 'to-audio' || mode === 'mute' ? 'audio' : 'compress'));
    setFormat(mode === 'gif' ? 'gif' : 'mp4');
    setFile(null);
    setResult(null);
    setLogs([]);
    setProgress(0);
    setProcessing(false);
    setEnableTrim(false);
  }, [initialTab, mode]);

  const handleFilesSelected = (files: File[]) => {
    if (files.length > 0) {
      resetNextVideoHistoryRef.current = true;
      const f = files[0];
      setFile(f);
      setResult(null);
      setVideoDuration(0);
      setCurrentTime(0);
      setEnableTrim(false);
      if (isGifFile(f)) {
        setFormat('gif');
        setRemoveAudio(true);
        setExtractAudio(false);
        return;
      }
      const fileExt = f.name.split('.').pop()?.toLowerCase() || 'mp4';
      if (currentMode !== 'gif') {
        const supported = ['mp4', 'webm', 'mov', 'mkv', 'avi'];
        if (supported.includes(fileExt)) {
          setFormat(fileExt);
        } else {
          setFormat('mp4');
        }
      }
    }
  };

  // Video element meta loaders
  const handleLoadedMetadata = () => {
    if (videoRef.current) {
      setVideoDuration(videoRef.current.duration);
    }
  };

  const handleTimeUpdate = () => {
    const vid = videoRef.current;
    if (!vid) return;
    const singleCut =
      enableTrim && trimCompileMode === 'keep-selected' && trimSegments.length === 1
        ? trimSegments[0]
        : null;
    if (singleCut && !vid.paused && vid.currentTime >= singleCut.end - 0.02) {
      vid.pause();
      vid.currentTime = singleCut.end;
      setCurrentTime(singleCut.end);
      setIsPlaying(false);
      return;
    }
    setCurrentTime(vid.currentTime);
  };

  const handleSeek = (time: number) => {
    if (videoRef.current) {
      videoRef.current.currentTime = time;
      setCurrentTime(time);
    }
  };

  const handleLog = (message: string) => {
    setLogs((prev) => [...prev.slice(-100), message]);
    if (message.includes('Setting')) {
      setStatusText(message);
    } else if (message.includes('frame=')) {
      setStatusText('Processing frames and encoding streams...');
    }
  };

  const executeWasmCompress = async () => {
    if (!file) return;
    const desktopCaps = await getDesktopCapabilities();
    if (desktopCaps.isDesktop && desktopCaps.hasFfmpeg) {
      setStatusText('Streaming to native CPU & GPU hardware pipeline...');
    } else {
      setStatusText('Loading FFmpeg core libraries (approx. 30MB, cached locally)...');
      await getFFmpeg(handleLog, setProgress);
      setStatusText('Encoding video frames client-side using WASM...');
    }

    let targetVideoBitrate: string | undefined;
    let targetAudioBitrate: string | undefined;
    
    const platformInfo = TARGET_PRESET_MAP[targetPreset];
    const targetMB = platformInfo?.maxMB;

    if (targetMB && videoDuration > 0) {
      const totalBytes = targetMB * 1024 * 1024;
      const totalBitrateBps = (totalBytes * 8) / videoDuration;
      const audioBps = 96000;
      const videoBps = Math.max(80000, totalBitrateBps - audioBps);
      
      targetVideoBitrate = `${Math.round(videoBps / 1000)}k`;
      targetAudioBitrate = `${Math.round(audioBps / 1000)}k`;
    }

    const config = {
      crf,
      scale,
      preset,
      removeAudio: createsGif || currentMode === 'mute' ? true : extractAudio ? false : removeAudio,
      format: createsGif ? 'gif' : extractAudio ? audioFormat : format,
      segments: !sourceIsGif && enableTrim ? trimSegments : undefined,
      compileMode: !sourceIsGif && enableTrim ? trimCompileMode : undefined,
      videoBitrate: targetVideoBitrate,
      audioBitrate: extractAudio ? audioBitrate : targetAudioBitrate,
      frameRate: createsGif ? gifFps : undefined,
      duration: sourceIsGif ? undefined : videoDuration,
      targetMaxMB: targetMB,
      removeMetadata,
      rotation: videoRotation,
      flipH: videoFlipH,
      flipV: videoFlipV,
      streamCopy: currentMode === 'mute' || (!sourceIsGif && enableTrim && fastStreamCut),
      directSaveToDisk: isTauriDesktop() ? directSaveToDisk : false,
      signal: abortControllerRef.current?.signal,
    };

    return await compressVideo(file, config, handleLog, setProgress);
  };

  const startCompression = async () => {
    if (!file) return;
    if (file.size > browserProcessingLimit) {
      const message = `${formatBytes(file.size)} is too large for reliable in-browser encoding. This browser can safely process files up to ${formatBytes(browserProcessingLimit)} at a time.`;
      setErrorMessage(message);
      setStatusText('Export blocked before processing to protect browser memory.');
      setLogs((prev) => [...prev, `SAFETY CHECK: ${message}`]);
      return;
    }
    
    isCancelledRef.current = false;
    abortControllerRef.current?.abort();
    abortControllerRef.current = new AbortController();
    setShowAbortConfirm(false);
    setProcessing(true);
    setProgress(0);
    setLogs([]);
    setErrorMessage(null);
    setStatusText('Preparing sandbox pipelines...');

    try {
      const compressResult = await executeWasmCompress();
      
      if (compressResult && !isCancelledRef.current) {
        setResult(compressResult);
        if (compressResult.savedFilePath) {
          notifyExportSuccess(`Saved ${compressResult.name}`, `Written directly to ${compressResult.savedFilePath}`);
        }
        onUploadSuccess();
      }
      setProcessing(false);
    } catch (e: any) {
      console.error(e);
      setProcessing(false);
      setShowAbortConfirm(false);
      const errMsg = e?.message || String(e);
      const isCancelled = isCancelledRef.current || errMsg.includes('terminate') || errMsg.includes('aborted') || errMsg.includes('cancel');

      if (isCancelled) {
        setStatusText('Processing cancelled by user.');
        setLogs((prev) => [...prev, 'Process cancelled by user.']);
        return;
      }

      setLogs((prev) => [...prev, `ERROR: ${errMsg}`]);
      setStatusText('An error occurred during video processing.');
      setErrorMessage(`Compression failed: ${errMsg}`);
    }
  };

  const shortcutStateRef = useRef({ file, processing, result, startCompression });
  shortcutStateRef.current = { file, processing, result, startCompression };

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if (isEditableShortcutTarget(event.target)) return;
      const s = shortcutStateRef.current;
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && s.file && !s.processing && !s.result) {
        event.preventDefault();
        s.startCompression();
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's' && s.result) {
        event.preventDefault();
        if (!s.result.savedFilePath) {
          downloadResult(s.result);
        }
      }
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, []);

  const getToolTitle = () => {
    if (sourceIsGif) return 'GIF Compressor';
    if (mode === 'mute') return 'Mute Video';
    if (mode === 'to-text') return 'Video to Text';
    if (mode === 'whatsapp') return 'Compress for WhatsApp';
    if (mode === 'discord') return 'Compress for Discord';
    if (mode === 'tiktok') return 'Compress for TikTok';
    if (mode === 'instagram') return 'Compress for Instagram';
    if (mode === 'x') return 'Compress for X';
    if (mode === 'telegram') return 'Compress for Telegram';
    if (mode === 'facebook') return 'Compress for Facebook';
    if (mode === 'youtube') return 'Compress for YouTube';
    if (mode === 'convert') return 'Convert Video';
    return 'Video';
  };

  return (
    <div className={`tool-layout video-tool-layout ${file || result || processing ? 'has-active-session' : 'is-empty-session'}`}>
      <ToolHeader 
        title={getToolTitle()} 
        description={getToolDescription()} 
        icon={FileVideo} 
        fileName={file?.name || result?.name}
        fileMeta={file ? formatBytes(file.size) : result ? formatBytes(result.newSize) : undefined}
        onUndo={file && !result && !processing ? () => videoHistory.undo() : undefined}
        onRedo={file && !result && !processing ? () => videoHistory.redo() : undefined}
        canUndo={Boolean(file && !result && !processing && videoHistory.canUndo)}
        canRedo={Boolean(file && !result && !processing && videoHistory.canRedo)}
        actions={
          !sourceIsGif && enableTrim && videoDuration > 0 && !result && !processing ? (
            <button
              type="button"
              onClick={() => setShowTrimInspector(prev => !prev)}
              aria-pressed={showTrimInspector}
              aria-label="Toggle trimmer sidebar"
              title={showTrimInspector ? 'Hide trimmer panel' : 'Show trimmer panel'}
              className={`workspace-icon-button ${showTrimInspector ? 'text-white' : ''}`}
            >
              <Scissors className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          ) : undefined
        }
        onGoHome={() => {
          if (file || result || processing) {
            reset();
          } else {
            onGoHome();
          }
        }}
      />

      {!file && !result && !processing && (
        <div className="tool-upload-frame w-full max-w-2xl mx-auto py-2">
          <FileUploader 
            accept="video/mp4,video/webm,video/quicktime,video/x-matroska,video/avi,video/x-flv,video/x-ms-wmv,video/3gpp,video/mpeg,image/gif,.mp4,.webm,.mov,.mkv,.avi,.flv,.wmv,.3gp,.mpeg,.gif"
            label="Upload video or animated GIF"
            subLabel="Drag & drop MP4, WebM, MOV, MKV, AVI, GIF, and other common media files"
            watermarkLabel="VIDEO"
            toolTitle={getToolTitle() === 'Video' ? 'Video Compressor' : getToolTitle()}
            toolDescription={getToolDescription()}
            toolEngine={isTauriDesktop() ? 'Native FFmpeg' : 'FFmpeg WASM'}
            onFilesSelected={handleFilesSelected}
            maxSizeMB={Math.floor(browserProcessingLimit / (1024 * 1024))}
          />
        </div>
      )}

      {/* Active Video Workbench Workspace */}
      {file && !result && (
        <div className="flex flex-col flex-1 min-h-0 h-full overflow-hidden">
          {!processing && (
            <>
              <div className="workspace-shell__ribbon-tabs-bar" role="tablist" aria-label="Video ribbon tabs">
                {VIDEO_TABS.map(tab => {
                  const isSelected = activeTab === tab.id;
                  const isDisabled = extractAudio
                    ? tab.id === 'compress' || tab.id === 'format'
                    : createsGif && (tab.id === 'compress' || tab.id === 'audio');
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      disabled={isDisabled}
                      aria-selected={isSelected}
                      onClick={() => setActiveTab(tab.id)}
                      className={`workspace-shell__ribbon-tab ${isSelected ? 'is-active' : ''} ${isDisabled ? 'opacity-40 pointer-events-none' : ''}`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {/* MS Word Style Horizontal Ribbon Toolbar Shelf */}
              <div className="workspace-shell__ribbon-shelf" role="toolbar" aria-label="Video ribbon controls">
                <AnimatedContent key={activeTab} distance={8} direction="horizontal" duration={0.18} ease="power2.out" trigger="mount" animateOpacity>
                  <VideoSettingsPanel
                    activeTab={activeTab}
                    file={file}
                    mode={mode}
                    currentMode={currentMode}
                    sourceIsGif={sourceIsGif}
                    createsGif={createsGif}
                    videoDuration={videoDuration}
                    enableTrim={enableTrim}
                    setEnableTrim={setEnableTrim}
                    compressionPreset={compressionPreset}
                    applyCompressionPreset={applyCompressionPreset}
                    removeMetadata={removeMetadata}
                    setRemoveMetadata={setRemoveMetadata}
                    audioFormat={audioFormat}
                    setAudioFormat={setAudioFormat}
                    audioBitrate={audioBitrate}
                    setAudioBitrate={setAudioBitrate}
                    gifFps={gifFps}
                    setGifFps={setGifFps}
                    scale={scale}
                    setScale={setScale}
                    format={format}
                    setFormat={(value) => {
                      setFormat(value);
                      if (value === 'gif') setExtractAudio(false);
                    }}
                    targetPreset={targetPreset}
                    setTargetPreset={setTargetPreset}
                    crf={crf}
                    setCrf={setCrf}
                    showAdvanced={showAdvanced}
                    setShowAdvanced={setShowAdvanced}
                    preset={preset}
                    setPreset={setPreset}
                    removeAudio={removeAudio}
                    setRemoveAudio={(value) => {
                      setRemoveAudio(value);
                      if (value) setExtractAudio(false);
                    }}
                    rotation={videoRotation}
                    setRotation={setVideoRotation}
                    flipH={videoFlipH}
                    setFlipH={setVideoFlipH}
                    flipV={videoFlipV}
                    setFlipV={setVideoFlipV}
                    extractAudio={extractAudio}
                    setExtractAudio={(value) => {
                      setExtractAudio(value);
                      if (value) {
                        setRemoveAudio(false);
                        setActiveTab('audio');
                      } else {
                        setActiveTab('compress');
                      }
                    }}
                    exceedsBrowserProcessingLimit={exceedsBrowserProcessingLimit}
                    browserProcessingLimitLabel={formatBytes(browserProcessingLimit)}
                  />
                </AnimatedContent>
              </div>
            </>
          )}
          <div className={`image-workbench image-workbench--ribbon flex-1 flex flex-col h-full overflow-hidden bg-[#151615] ${processing ? 'is-processing' : ''}`}>
            {/* ═══ FULL-WIDTH MAIN VIDEO STAGE ═════════════════════════════════ */}
            <div className="image-workbench__main flex-1 flex flex-col h-full overflow-hidden bg-[#151615]">
              {/* Error banner if any */}
              {errorMessage && (
                <div className="p-3 bg-rose-500/10 border-b border-rose-500/20 text-rose-300 text-xs flex items-center justify-between gap-2">
                  <span>{errorMessage}</span>
                  <HoldButton
                    size="sm"
                    radius={4}
                    holdTime={350}
                    resetAfter={250}
                    backgroundColor="#261317"
                    fillColor="#e5484d"
                    textColor="#fda4af"
                    fillTextColor="#ffffff"
                    icon={<X className="w-3.5 h-3.5" aria-hidden="true" />}
                    doneIcon={<X className="w-3.5 h-3.5" aria-hidden="true" />}
                    doneLabel={null}
                    onHold={() => setErrorMessage(null)}
                    aria-label="Hold to dismiss error"
                    title="Hold to dismiss"
                    className="!h-7 !w-7 !px-0 border border-rose-500/30 shrink-0"
                  >
                    {null}
                  </HoldButton>
                </div>
              )}

              {/* Video Player Canvas + Sleek Right Trimmer Inspector + Full-Width Docked Timeline */}
                  <>
                    <div className="pdf-editor__workspace flex-1 min-h-0">
                      <div className="video-preview-workspace flex-1 min-h-0">
                        <div className="video-source-preview group">
                          {sourceIsGif ? (
                            <img
                              src={previewUrl || undefined}
                              alt={`Animated GIF preview for ${file.name}`}
                              className="video-source-media"
                            />
                          ) : (
                            <video
                              ref={videoRef}
                              src={previewUrl || undefined}
                              autoPlay
                              loop
                              muted={isMuted}
                              playsInline
                              onClick={togglePlay}
                              onPlay={() => setIsPlaying(true)}
                              onPause={() => setIsPlaying(false)}
                              onLoadedMetadata={handleLoadedMetadata}
                              onTimeUpdate={handleTimeUpdate}
                              className="video-source-media cursor-pointer"
                              style={{
                                transform: [
                                  videoRotation ? `rotate(${videoRotation}deg)` : '',
                                  videoFlipH ? 'scaleX(-1)' : '',
                                  videoFlipV ? 'scaleY(-1)' : '',
                                ].filter(Boolean).join(' ') || undefined,
                              }}
                            />
                          )}
                          {!sourceIsGif && (
                            <button
                              type="button"
                              onClick={togglePlay}
                              className="video-preview-play"
                              title={isPlaying ? 'Pause' : 'Play'}
                              aria-label={isPlaying ? 'Pause preview' : 'Play preview'}
                            >
                              {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 ml-0.5" />}
                            </button>
                          )}
                        </div>
                      </div>

                      {!sourceIsGif && enableTrim && videoDuration > 0 && showTrimInspector && trimSnapshot && (
                        <VideoTrimmerSidebar
                          snapshot={trimSnapshot}
                          duration={videoDuration}
                          currentTime={currentTime}
                          timelineRef={trimTimelineRef}
                          onSeek={handleSeek}
                          fastCut={fastStreamCut}
                          onToggleFastCut={() => setFastStreamCut(prev => !prev)}
                          directSaveToDisk={directSaveToDisk}
                          onToggleDirectSaveToDisk={isTauriDesktop() ? () => setDirectSaveToDisk(prev => !prev) : undefined}
                        />
                      )}
                    </div>

                    {/* Full-Width Unboxed Docked Timeline Strip */}
                    {!sourceIsGif && enableTrim && videoDuration > 0 && (
                      <TrimTimeline
                        ref={trimTimelineRef}
                        className="video-trim-timeline video-trim-timeline--docked"
                        duration={videoDuration}
                        currentTime={currentTime}
                        isPlaying={isPlaying}
                        onTogglePlay={togglePlay}
                        onSeek={handleSeek}
                        inspectorPlacement="external"
                        inspectorOpen={showTrimInspector}
                        onToggleInspector={() => setShowTrimInspector(prev => !prev)}
                        onSnapshotChange={setTrimSnapshot}
                        onChange={(segs, mode) => {
                          setTrimSegments(segs);
                          setTrimCompileMode(mode);
                          setEnableTrim(true);
                        }}
                      />
                    )}

                  {/* Bottom Horizontal Strip with Shared Hardware Media Transport & Extreme-Right SlideCommit */}
                  <footer className="workspace-bottom-strip">
                    <div className="workspace-bottom-strip__queue">
                      <span className="px-2 py-0.5 bg-[#151615] border border-[var(--hw-border)] text-[10px] font-mono font-semibold text-zinc-300 uppercase shrink-0">
                        {getFileFormatLabel(file)}
                      </span>
                      {!sourceIsGif && (
                        <MediaTransportControls
                          isPlaying={isPlaying}
                          currentTime={currentTime}
                          duration={videoDuration}
                          isMuted={isMuted}
                          volume={volume}
                          onTogglePlay={togglePlay}
                          onSeek={handleSeek}
                          onToggleMute={toggleMute}
                          onVolumeChange={handleVolumeChange}
                          skipSeconds={10}
                          seekAriaLabel="Video playback progress"
                          timeMode="duration"
                          variant="inline"
                          extraControls={
                            <button
                              type="button"
                              onClick={async () => {
                                const v = videoRef.current;
                                if (!v || !v.videoWidth || !v.videoHeight) return;
                                const canvas = document.createElement('canvas');
                                canvas.width = v.videoWidth;
                                canvas.height = v.videoHeight;
                                const ctx = canvas.getContext('2d');
                                if (!ctx) {
                                  canvas.width = 0;
                                  canvas.height = 0;
                                  return;
                                }
                                ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
                                let blob: Blob | null = null;
                                try {
                                  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
                                  blob = await encodePngWithRust(imgData.data, canvas.width, canvas.height, { quality: 1.0, effort: 1, dither: false });
                                } catch {
                                  // fallback below
                                }
                                if (!blob) {
                                  blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
                                }
                                canvas.width = 0;
                                canvas.height = 0;
                                if (!blob) return;
                                const base = file.name.replace(/\.[^.]+$/, '');
                                const sec = Math.floor(v.currentTime || 0);
                                downloadResult({
                                  blob,
                                  url: '',
                                  name: `${base}_frame_${sec}s.png`,
                                });
                              }}
                              title="Save current frame as PNG"
                              className="ribbon-action-btn shrink-0"
                            >
                              <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                              <span className="hidden sm:inline">Grab Frame</span>
                            </button>
                          }
                        />
                      )}
                    </div>

                    <div className="workspace-bottom-strip__actions">
                      {processing && (
                        <HoldButton
                          size="sm"
                          radius={0}
                          holdTime={420}
                          resetAfter={250}
                          backgroundColor="#181918"
                          fillColor="#e5484d"
                          textColor="#a1a1aa"
                          fillTextColor="#ffffff"
                          icon={<X className="w-3.5 h-3.5" aria-hidden="true" />}
                          doneIcon={<X className="w-3.5 h-3.5" aria-hidden="true" />}
                          doneLabel="Stopping"
                          onHold={() => setShowAbortConfirm(true)}
                          aria-label="Cancel processing"
                          title="Hold to cancel encoding"
                          className="!h-9 !px-3 border border-white/15 font-mono text-[11px]"
                        >
                          Cancel
                        </HoldButton>
                      )}
                      <SlideCommit
                        label={exceedsBrowserProcessingLimit ? 'File exceeds browser limit' : getActionButtonText()}
                        doneLabel="Processing Started"
                        processing={processing}
                        processingProgress={progress}
                        processingLabel="ffmpeg"
                        processingDetail={statusText || 'Encoding streams...'}
                        onConfirm={() => {
                          if (!processing && !exceedsBrowserProcessingLimit) {
                            startCompression();
                          }
                        }}
                        disabled={processing || exceedsBrowserProcessingLimit}
                        trackColor="#141514"
                        handleColor="#ececed"
                        successColor="#2ce583"
                        width={220}
                        height={36}
                        radius={0}
                        className="font-mono text-xs shrink-0"
                      />
                    </div>
                  </footer>
                </>
            </div>
          </div>
        </div>
      )}

      {/* Custom Styled Abort Confirmation Dialog */}
      <Dialog open={showAbortConfirm} onOpenChange={setShowAbortConfirm}>
        <DialogContent
          showCloseButton={false}
          className="max-w-md bg-[#151615] border border-white/20 text-white rounded-[2px] p-0 shadow-[0_28px_80px_rgba(0,0,0,0.85)] gap-0 overflow-hidden"
        >
          <div className="h-10 px-4 bg-[#111211] border-b border-white/10 flex items-center justify-between gap-3 font-mono text-[10px] font-semibold tracking-widest text-zinc-400">
            <span className="inline-flex items-center gap-2 text-zinc-200">
              <i className="w-1.5 h-1.5 bg-[#ff4d2e] inline-block" aria-hidden="true" />
              00 // ABORT ENCODE
            </span>
            <div className="flex items-center gap-2.5 shrink-0">
              <span className="text-zinc-500">LOCAL FFMPEG</span>
              <button
                type="button"
                onClick={() => setShowAbortConfirm(false)}
                aria-label="Close dialog"
                title="Close (Esc)"
                className="w-6 h-6 inline-flex items-center justify-center border border-white/15 bg-[#181918] text-zinc-400 hover:text-white hover:border-white/30 transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="p-5">
            <DialogHeader className="text-left">
              <div className="flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-[2px] bg-[#ff4d2e]/10 border border-[#ff4d2e]/35 flex items-center justify-center shrink-0 text-[#ff4d2e]">
                  <WarningIcon className="w-4 h-4" />
                </div>
                <div className="space-y-1.5 pt-0.5">
                  <DialogTitle className="text-base font-semibold text-white tracking-tight leading-none">
                    Abort Compression?
                  </DialogTitle>
                  <DialogDescription className="text-xs text-zinc-400 leading-relaxed">
                    Are you sure you want to stop processing? The current encoding progress will be discarded.
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>
          </div>

          <DialogFooter className="px-5 py-3.5 bg-[#111211] border-t border-white/10 flex flex-col-reverse sm:flex-row justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => setShowAbortConfirm(false)}
              className="h-9 px-4 text-[11px] font-mono font-semibold uppercase tracking-wider rounded-[2px] border-white/15 bg-[#181918] text-zinc-300 hover:text-white hover:bg-[#232523] cursor-pointer"
            >
              Continue Processing
            </Button>
            <Button
              onClick={() => {
                setShowAbortConfirm(false);
                cancelProcessing();
              }}
              className="h-9 px-4 text-[11px] font-mono font-semibold uppercase tracking-wider rounded-[2px] bg-[#ececed] hover:bg-white text-[#151615] cursor-pointer transition-colors"
            >
              Yes, Abort Compression
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Result State */}
      {result && (
        <VideoResultCard
          file={file}
          result={result}
          mode={mode}
          createsGif={createsGif}
          extractAudio={extractAudio}
          onReset={reset}
        />
      )}
    </div>
  );
};
