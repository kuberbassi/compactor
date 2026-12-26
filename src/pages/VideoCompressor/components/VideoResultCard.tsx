import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Maximize2, RefreshCw, Share2, ShieldCheck } from 'lucide-react';
import { Button } from '../../../components/ui/button';
import { CustomAudioPlayer } from '../../../components/Common/CustomAudioPlayer';
import { MediaTransportControls } from '../../../components/Common/MediaTransportControls';
import { ResultDownloadButton } from '../../../components/Common/ResultDownloadButton';
import { formatBytes } from '../../../utils/image';
import { shareResult } from '../../../utils/batch';
import CallChip from '../../../components/CallChip';
import AnimatedContent from '../../../components/AnimatedContent';
import { WarmTooltip, WarmTooltipGroup } from '../../../components/WarmTooltip';

export interface VideoResultData { url: string; name: string; originalSize: number; newSize: number; blob: Blob; savedFilePath?: string; }
export interface VideoResultCardProps { file: File | null; result: VideoResultData; mode: string; createsGif: boolean; extractAudio: boolean; onReset: () => void; }

export const VideoResultCard: React.FC<VideoResultCardProps> = ({ file, result, mode, createsGif, extractAudio, onReset }) => {
  const extension = result.name.split('.').pop()?.toLowerCase() || '';
  const isAudio = extractAudio || ['mp3', 'aac', 'wav', 'flac', 'ogg', 'm4a'].includes(extension);
  const isGif = createsGif || extension === 'gif';
  const savings = result.originalSize > 0 ? Math.max(0, Math.round(((result.originalSize - result.newSize) / result.originalSize) * 100)) : 0;
  const downloadLabel = isAudio ? 'Download Audio' : isGif ? 'Download GIF' : mode === 'mute' ? 'Download Muted Video' : 'Download Video';

  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);

  useEffect(() => {
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
  }, [result.url]);

  const togglePlay = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      vid.play().then(() => setPlaying(true)).catch(() => {});
    } else {
      vid.pause();
      setPlaying(false);
    }
  };

  const toggleMute = () => {
    const vid = videoRef.current;
    if (!vid) return;
    const next = !muted;
    vid.muted = next;
    if (!next && volume === 0) {
      vid.volume = 0.75;
      setVolume(0.75);
    }
    setMuted(next);
  };

  const handleVolumeChange = (nextVol: number) => {
    const clamped = Math.max(0, Math.min(1, nextVol));
    setVolume(clamped);
    setMuted(clamped === 0);
    const vid = videoRef.current;
    if (vid) {
      vid.volume = clamped;
      vid.muted = clamped === 0;
    }
  };

  const handleSeek = (value: number) => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.currentTime = value;
    setCurrentTime(value);
  };

  const toggleFullscreen = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      vid.requestFullscreen?.().catch(() => {});
    }
  };

  return (
    <div className="result-workbench-wrap" role="region" aria-label="Video export result">
      <AnimatedContent distance={14} duration={0.28} ease="power2.out" trigger="mount" animateOpacity>
        <section className="result-workbench-card" aria-label="Completed video export">
          <div className="result-workbench-card__topbar">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="result-workbench-card__kicker">00 // EXPORT COMPLETE</span>
              <CallChip
                icon="file"
                name="export"
                argument={`${extension.toUpperCase()} · ${formatBytes(result.newSize)}`}
                status="done"
                size={24}
                radius={0}
                surfaceColor="#151615"
                doneColor="#2ce583"
                className="font-mono text-[11px]"
              />
            </div>
            <span className="result-workbench-card__local">
              <ShieldCheck className="w-3.5 h-3.5 text-[#2ce583]" aria-hidden="true" />
              0 B UPLOADED · LOCAL
            </span>
          </div>

          <header className="result-workbench-card__header">
            <div className="result-workbench-card__badge">
              <CheckCircle2 className="w-5 h-5 text-[#2ce583]" aria-hidden="true" />
            </div>
            <div>
              <h2>{isAudio ? 'Audio ready' : isGif ? 'GIF ready' : 'Video ready'}</h2>
              <p>
                {result.savedFilePath
                  ? 'Exported and saved directly to your chosen disk path with zero RAM buffering.'
                  : `${file?.name || 'Your media'} was processed locally and is ready to download.`}
              </p>
            </div>
          </header>

          <div className="result-workbench-card__preview">
            {result.savedFilePath && !result.url ? (
              <div className="w-full max-w-xl p-5 border border-[#2ce583]/35 bg-[#151615] text-left space-y-2 font-mono">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#2ce583]">
                  Direct-to-Disk Zero-RAM Save Complete
                </div>
                <p className="text-xs text-zinc-200 break-all">{result.savedFilePath}</p>
                <p className="text-[11px] text-zinc-400">
                  Your file is already written on disk ({formatBytes(result.newSize)}).
                </p>
              </div>
            ) : isAudio ? (
              <div className="w-full max-w-2xl">
                <CustomAudioPlayer
                  src={result.url}
                  title={result.name}
                  subtitle={`${extension.toUpperCase()} · ${formatBytes(result.newSize)}`}
                />
              </div>
            ) : isGif ? (
              <img src={result.url} alt="Exported GIF preview" />
            ) : (
              <div className="video-result-player">
                <div className="video-result-player__stage">
                  <video
                    ref={videoRef}
                    src={result.url}
                    preload="metadata"
                    playsInline
                    onClick={togglePlay}
                    onPlay={() => setPlaying(true)}
                    onPause={() => setPlaying(false)}
                    onEnded={() => setPlaying(false)}
                    onLoadedMetadata={() => {
                      if (videoRef.current) setDuration(videoRef.current.duration || 0);
                    }}
                    onTimeUpdate={() => {
                      if (videoRef.current) setCurrentTime(videoRef.current.currentTime || 0);
                    }}
                  />
                </div>
                <div className="video-result-player__controls">
                  <MediaTransportControls
                    isPlaying={playing}
                    currentTime={currentTime}
                    duration={duration}
                    isMuted={muted}
                    volume={volume}
                    onTogglePlay={togglePlay}
                    onSeek={handleSeek}
                    onToggleMute={toggleMute}
                    onVolumeChange={handleVolumeChange}
                    skipSeconds={10}
                    seekAriaLabel="Seek exported video"
                    timeMode="remaining"
                    variant="stacked"
                    className="w-full"
                    extraControls={
                      <button
                        type="button"
                        onClick={toggleFullscreen}
                        className="video-result-player__btn"
                        title="Toggle fullscreen"
                        aria-label="Toggle fullscreen"
                      >
                        <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    }
                  />
                </div>
              </div>
            )}
          </div>

          <dl className="result-workbench-card__metrics" aria-label="Export details">
            <div><dt>ORIGINAL</dt><dd>{formatBytes(result.originalSize)}</dd></div>
            <div><dt>OUTPUT</dt><dd>{formatBytes(result.newSize)}</dd></div>
            <div><dt>SAVINGS</dt><dd className={savings > 0 ? 'is-accent' : ''}>{savings > 0 ? `${savings}% smaller` : 'Ready'}</dd></div>
          </dl>

          <div className="result-workbench-card__filebar">
            <div className="min-w-0">
              <strong title={result.name}>{result.name}</strong>
              <span>{formatBytes(result.newSize)} · {extension.toUpperCase()}</span>
            </div>
            <WarmTooltipGroup delay={220} warmWindow={500}>
              <div className="flex items-center gap-2 flex-wrap">
                {!result.savedFilePath && (
                  <WarmTooltip content="Share exported file" side="top" size="sm" radius={0} surfaceColor="#1b1c1b" inkColor="#ececed">
                    <Button variant="outline" onClick={() => shareResult(result).catch(console.error)} className="result-workbench-card__btn-secondary">
                      <Share2 className="w-3.5 h-3.5" aria-hidden="true" /> Share
                    </Button>
                  </WarmTooltip>
                )}
                <WarmTooltip content="Process another media file" side="top" size="sm" radius={0} surfaceColor="#1b1c1b" inkColor="#ececed">
                  <Button variant="outline" onClick={onReset} className="result-workbench-card__btn-secondary">
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" /> Another
                  </Button>
                </WarmTooltip>
                {result.savedFilePath ? (
                  <span className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#2ce583]/15 border border-[#2ce583]/45 text-[#2ce583] font-mono text-xs font-bold">
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" /> Saved to Disk
                  </span>
                ) : (
                  <ResultDownloadButton result={result} className="result-workbench-card__btn-primary">
                    {downloadLabel}
                  </ResultDownloadButton>
                )}
              </div>
            </WarmTooltipGroup>
          </div>
        </section>
      </AnimatedContent>
    </div>
  );
};
