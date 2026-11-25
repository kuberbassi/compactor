import type { ReactNode } from 'react';
import {
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import ElasticSlider from '../ElasticSlider';

export interface MediaTransportControlsProps {
  isPlaying: boolean;
  isLoading?: boolean;
  currentTime: number;
  duration: number;
  isMuted: boolean;
  volume: number;
  onTogglePlay: () => void;
  onSeek: (timeSeconds: number) => void;
  onToggleMute: () => void;
  onVolumeChange: (volumeZeroToOne: number) => void;
  skipSeconds?: number;
  seekAriaLabel?: string;
  timeMode?: 'remaining' | 'duration';
  variant?: 'stacked' | 'inline';
  extraControls?: ReactNode;
  className?: string;
}

function formatTransportClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

/**
 * Shared obsidian hardware media transport bar used across Audio Tools,
 * Video Editor bottom strip, and Result preview cards.
 */
export function MediaTransportControls({
  isPlaying,
  isLoading = false,
  currentTime,
  duration,
  isMuted,
  volume,
  onTogglePlay,
  onSeek,
  onToggleMute,
  onVolumeChange,
  skipSeconds = 10,
  seekAriaLabel = 'Seek media timeline',
  timeMode = 'duration',
  variant = 'stacked',
  extraControls,
  className = '',
}: MediaTransportControlsProps) {
  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const clampedCurrent = safeDuration > 0 ? Math.min(safeDuration, Math.max(0, currentTime)) : Math.max(0, currentTime);
  const remainingTime = Math.max(0, safeDuration - clampedCurrent);
  const rightClockLabel =
    timeMode === 'remaining'
      ? safeDuration > 0
        ? `-${formatTransportClock(remainingTime)}`
        : '0:00'
      : formatTransportClock(safeDuration);

  const handleSkipBack = () => onSeek(Math.max(0, clampedCurrent - skipSeconds));
  const handleSkipForward = () =>
    onSeek(safeDuration > 0 ? Math.min(safeDuration, clampedCurrent + skipSeconds) : clampedCurrent + skipSeconds);

  const playButton = (
    <button
      type="button"
      onClick={onTogglePlay}
      disabled={isLoading}
      aria-label={isPlaying ? 'Pause' : 'Play'}
      title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
      className={`${
        variant === 'inline' ? 'w-8 h-8' : 'w-10 h-10'
      } bg-[#272927] hover:bg-[#ececed] text-white hover:text-[#151615] border border-[var(--hw-border-strong)] flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50 shrink-0`}
    >
      {isLoading ? (
        <div className="w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full animate-spin" />
      ) : isPlaying ? (
        <Pause className="w-4 h-4 fill-current" aria-hidden="true" />
      ) : (
        <Play className="w-4 h-4 fill-current ml-0.5" aria-hidden="true" />
      )}
    </button>
  );

  const skipBackButton = (
    <button
      type="button"
      onClick={handleSkipBack}
      className={`${
        variant === 'inline' ? 'w-7 h-7' : 'w-8 h-8'
      } flex items-center justify-center text-zinc-300 hover:text-white hover:bg-white/5 border border-transparent hover:border-[var(--hw-border)] transition-colors cursor-pointer shrink-0`}
      title={`Skip back ${skipSeconds}s`}
      aria-label={`Skip back ${skipSeconds} seconds`}
    >
      <SkipBack className="w-3.5 h-3.5" aria-hidden="true" />
    </button>
  );

  const skipForwardButton = (
    <button
      type="button"
      onClick={handleSkipForward}
      className={`${
        variant === 'inline' ? 'w-7 h-7' : 'w-8 h-8'
      } flex items-center justify-center text-zinc-300 hover:text-white hover:bg-white/5 border border-transparent hover:border-[var(--hw-border)] transition-colors cursor-pointer shrink-0`}
      title={`Skip forward ${skipSeconds}s`}
      aria-label={`Skip forward ${skipSeconds} seconds`}
    >
      <SkipForward className="w-3.5 h-3.5" aria-hidden="true" />
    </button>
  );

  const seekSlider = (
    <ElasticSlider
      value={clampedCurrent}
      maxValue={safeDuration > 0 ? safeDuration : 100}
      isStepped={false}
      onChange={onSeek}
      leftIcon={null}
      rightIcon={null}
      thickness={5}
      activeThickness={9}
      trackColor="#2a2c2a"
      rangeColor="#ececed"
      valuePosition="none"
      thumb={false}
      ariaLabel={seekAriaLabel}
      className="!w-full"
    />
  );

  const volumeControl = (
    <div className="flex items-center gap-1.5 shrink-0">
      <ElasticSlider
        value={isMuted ? 0 : Math.round(volume * 100)}
        maxValue={100}
        isStepped={false}
        onChange={(val) => onVolumeChange(Math.max(0, Math.min(1, val / 100)))}
        leftIcon={
          <button
            type="button"
            onClick={onToggleMute}
            className="text-zinc-400 hover:text-white cursor-pointer flex items-center"
            title={isMuted ? 'Unmute' : 'Mute'}
            aria-label={isMuted ? 'Unmute' : 'Mute'}
          >
            {isMuted ? (
              <VolumeX className="w-4 h-4 text-rose-400" aria-hidden="true" />
            ) : (
              <Volume1 className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        }
        rightIcon={<Volume2 className="w-4 h-4 text-zinc-400 hidden sm:block" aria-hidden="true" />}
        thickness={5}
        activeThickness={8}
        trackColor="#2a2c2a"
        rangeColor="#ececed"
        valuePosition="none"
        thumb={false}
        ariaLabel="Volume"
        className={variant === 'inline' ? '!w-24 sm:!w-32' : '!w-32 sm:!w-40'}
      />
    </div>
  );

  if (variant === 'inline') {
    return (
      <div
        className={`flex items-center gap-2 min-w-0 flex-1 ${className}`}
        role="group"
        aria-label="Media playback controls"
      >
        <div className="flex items-center gap-1 shrink-0">
          {skipBackButton}
          {playButton}
          {skipForwardButton}
        </div>
        <span className="video-bottom-transport__time" aria-label="Playback timestamp">
          <b>{formatTransportClock(clampedCurrent)}</b>
          <span>/</span>
          <span>{rightClockLabel}</span>
        </span>
        <div className="min-w-[80px] flex-1 flex items-center px-1">
          {seekSlider}
        </div>
        {volumeControl}
        {extraControls}
      </div>
    );
  }

  return (
    <div className={`space-y-3 ${className}`} role="group" aria-label="Media playback controls">
      <div className="space-y-1">
        {seekSlider}
        <div className="flex items-center justify-between text-[11px] font-mono text-zinc-400 tabular-nums">
          <span>{formatTransportClock(clampedCurrent)}</span>
          <span>{rightClockLabel}</span>
        </div>
      </div>

      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          {skipBackButton}
          {playButton}
          {skipForwardButton}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {volumeControl}
          {extraControls}
        </div>
      </div>
    </div>
  );
}
