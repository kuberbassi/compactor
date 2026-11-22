import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Maximize2, Pause, Play, RefreshCw, Share2, ShieldCheck, Volume2, VolumeX } from 'lucide-react';
import { Button } from '../../../components/ui/button';
import { ResultDownloadButton } from '../../../components/Common/ResultDownloadButton';
import { notifyExportSuccess } from '../../../components/Common/ExportToastHost';
import { formatBytes } from '../../../utils/image';
import { shareResult } from '../../../utils/batch';
import CallChip from '../../../components/CallChip';
import AnimatedContent from '../../../components/AnimatedContent';
import { WarmTooltip, WarmTooltipGroup } from '../../../components/WarmTooltip';

export interface VideoResultData { url: string; name: string; originalSize: number; newSize: number; blob: Blob; }
export interface VideoResultCardProps { file: File | null; result: VideoResultData; mode: string; createsGif: boolean; extractAudio: boolean; onReset: () => void; }

function formatClockTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export const VideoResultCard: React.FC<VideoResultCardProps> = ({ file, result, mode, createsGif, extractAudio, onReset }) => {
  const extension = result.name.split('.').pop()?.toLowerCase() || '';
  const isAudio = extractAudio || ['mp3', 'aac', 'wav', 'flac', 'ogg', 'm4a'].includes(extension);
  const isGif = createsGif || extension === 'gif';
  const savings = result.originalSize > 0 ? Math.max(0, Math.round(((result.originalSize - result.newSize) / result.originalSize) * 100)) : 0;
  const downloadLabel = isAudio ? 'Download Audio' : isGif ? 'Download GIF' : mode === 'mute' ? 'Download Muted Video' : 'Download Video';

  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);

  useEffect(() => {
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
  }, [result.url]);

  useEffect(() => {
    notifyExportSuccess(
      isAudio ? 'Audio exported' : isGif ? 'GIF exported' : 'Video exported',
      `${result.name} (${formatBytes(result.newSize)})`
    );
  }, [isAudio, isGif, result.name, result.newSize]);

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
    const next = !vid.muted;
    vid.muted = next;
    setMuted(next);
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

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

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
              <p>{file?.name || 'Your media'} was processed locally and is ready to download.</p>
            </div>
          </header>

          <div className="result-workbench-card__preview">
            {isAudio ? (
              <audio src={result.url} controls preload="metadata" />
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
                <div className="video-result-player__controls" role="group" aria-label="Video playback controls">
                  <button
                    type="button"
                    onClick={togglePlay}
                    className="video-result-player__btn"
                    aria-label={playing ? 'Pause exported video' : 'Play exported video'}
                  >
                    {playing ? <Pause className="w-3.5 h-3.5" aria-hidden="true" /> : <Play className="w-3.5 h-3.5 ml-0.5" aria-hidden="true" />}
                  </button>
                  <span className="video-result-player__time">
                    <b>{formatClockTime(currentTime)}</b>
                    <span>/</span>
                    <span>{formatClockTime(duration)}</span>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={duration || 0}
                    step={0.05}
                    value={Math.min(currentTime, duration || 0)}
                    onChange={e => handleSeek(Number(e.target.value))}
                    aria-label="Seek exported video"
                    className="video-result-player__scrub"
                    style={{ '--seek-pct': `${progressPct}%` } as React.CSSProperties}
                  />
                  <button
                    type="button"
                    onClick={toggleMute}
                    className="video-result-player__btn"
                    aria-label={muted ? 'Unmute video' : 'Mute video'}
                  >
                    {muted ? <VolumeX className="w-3.5 h-3.5" aria-hidden="true" /> : <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />}
                  </button>
                  <button
                    type="button"
                    onClick={toggleFullscreen}
                    className="video-result-player__btn"
                    aria-label="Toggle fullscreen"
                  >
                    <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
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
                <WarmTooltip content="Share exported file" side="top" size="sm" radius={0} surfaceColor="#1b1c1b" inkColor="#ececed">
                  <Button variant="outline" onClick={() => shareResult(result).catch(console.error)} className="result-workbench-card__btn-secondary">
                    <Share2 className="w-3.5 h-3.5" aria-hidden="true" /> Share
                  </Button>
                </WarmTooltip>
                <WarmTooltip content="Process another media file" side="top" size="sm" radius={0} surfaceColor="#1b1c1b" inkColor="#ececed">
                  <Button variant="outline" onClick={onReset} className="result-workbench-card__btn-secondary">
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" /> Another
                  </Button>
                </WarmTooltip>
                <ResultDownloadButton result={result} className="result-workbench-card__btn-primary">
                  {downloadLabel}
                </ResultDownloadButton>
              </div>
            </WarmTooltipGroup>
          </div>
        </section>
      </AnimatedContent>
    </div>
  );
};
