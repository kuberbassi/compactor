/* oxlint-disable react-hooks/exhaustive-deps */
import React, { useState, useEffect, useRef } from 'react';
import { Play, Pause, SkipBack, SkipForward, Volume1, Volume2, VolumeX, Disc3 } from 'lucide-react';
import { PitchShifter } from 'soundtouchjs';
import ElasticSlider from '../ElasticSlider';

interface CustomAudioPlayerProps {
  src: string;
  file?: File | null;
  title?: string;
  subtitle?: string;
  pitchSemitones?: number;
  speedRatio?: number;
  liveKey?: string | null;
  liveCamelot?: string | null;
  liveBpm?: number | null;
  className?: string;
  onTimeUpdate?: (time: number) => void;
  onDurationChange?: (duration: number) => void;
  onPlayStateChange?: (isPlaying: boolean) => void;
  seekToTime?: number | null;
}

export const CustomAudioPlayer: React.FC<CustomAudioPlayerProps> = ({
  src,
  file,
  title,
  subtitle,
  pitchSemitones = 0,
  speedRatio = 1.0,
  liveKey = null,
  liveCamelot = null,
  liveBpm = null,
  className = '',
  onTimeUpdate,
  onDurationChange,
  onPlayStateChange,
  seekToTime,
}) => {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    onPlayStateChange?.(isPlaying);
  }, [isPlaying, onPlayStateChange]);

  useEffect(() => {
    onTimeUpdate?.(currentTime);
  }, [currentTime, onTimeUpdate]);

  useEffect(() => {
    if (duration > 0) {
      onDurationChange?.(duration);
    }
  }, [duration, onDurationChange]);

  useEffect(() => {
    if (seekToTime !== undefined && seekToTime !== null && Number.isFinite(seekToTime)) {
      setCurrentTime(seekToTime);
      if (audioRef.current) {
        audioRef.current.currentTime = seekToTime;
      }
    }
  }, [seekToTime]);

  // SoundTouch Web Audio Engine State
  const audioCtxRef = useRef<AudioContext | null>(null);
  const pitchShifterRef = useRef<PitchShifter | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const decodedBufferRef = useRef<AudioBuffer | null>(null);
  const playbackEndedRef = useRef(false);

  const isPitchOrSpeedActive = pitchSemitones !== 0 || speedRatio !== 1.0;

  // Cleanup all Web Audio resources
  const cleanupWebAudio = () => {
    if (animationFrameRef.current !== null) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
    if (pitchShifterRef.current) {
      try {
        pitchShifterRef.current.disconnect();
      } catch (err) {
        console.debug('Error disconnecting pitch shifter:', err);
      }
      pitchShifterRef.current = null;
    }
    if (audioCtxRef.current) {
      try {
        audioCtxRef.current.close();
      } catch (err) {
        console.debug('Error closing audio context:', err);
      }
      audioCtxRef.current = null;
    }
    decodedBufferRef.current = null;
  };

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden' && !isPlaying && !pitchShifterRef.current) {
        decodedBufferRef.current = null;
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      cleanupWebAudio();
    };
  }, [isPlaying]);

  // Update HTML5 audio speed when pitch shifting is not active
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || isPitchOrSpeedActive) return;

    audio.playbackRate = speedRatio;
    (audio as any).preservesPitch = true;
    (audio as any).mozPreservesPitch = true;
    (audio as any).webkitPreservesPitch = true;
  }, [speedRatio, isPitchOrSpeedActive]);

  // Decode array buffer to AudioBuffer
  const loadAudioBuffer = async (): Promise<AudioBuffer | null> => {
    if (decodedBufferRef.current) return decodedBufferRef.current;

    try {
      let arrayBuffer: ArrayBuffer;
      if (file) {
        arrayBuffer = await file.arrayBuffer();
      } else {
        const resp = await fetch(src);
        arrayBuffer = await resp.arrayBuffer();
      }

      const tempCtx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
      const decoded = await tempCtx.decodeAudioData(arrayBuffer);
      await tempCtx.close();

      decodedBufferRef.current = decoded;
      setDuration(decoded.duration);
      return decoded;
    } catch (e) {
      console.warn('Could not decode audio buffer for SoundTouch:', e);
      return null;
    }
  };

  // Synchronize progress bar during SoundTouch playback
  const updateProgressLoop = () => {
    if (!playbackEndedRef.current && pitchShifterRef.current && audioCtxRef.current && audioCtxRef.current.state === 'running') {
      const time = pitchShifterRef.current.timePlayed;
      if (isFinite(time) && time >= 0) {
        setCurrentTime(Math.min(time, duration || time));
      }
      animationFrameRef.current = requestAnimationFrame(updateProgressLoop);
    }
  };

  const finishPlayback = (finalDuration?: number) => {
    playbackEndedRef.current = true;
    if (animationFrameRef.current !== null) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
    setIsPlaying(false);
    setCurrentTime(currentDuration => {
      const endTime = finalDuration ?? duration;
      return Number.isFinite(endTime) && endTime > 0 ? endTime : currentDuration;
    });
  };

  // Start SoundTouch Web Audio playback at given timestamp
  const startSoundTouchPlayback = async (startPosSecs: number): Promise<boolean> => {
    setIsLoading(true);
    try {
      const buffer = await loadAudioBuffer();
      if (!buffer) {
        setIsLoading(false);
        return false;
      }

      // Cleanup existing Web Audio instance before creating new one
      if (pitchShifterRef.current) {
        try { pitchShifterRef.current.disconnect(); } catch (err) { console.debug('Disconnect error:', err); }
        pitchShifterRef.current = null;
      }
      if (audioCtxRef.current) {
        try { await audioCtxRef.current.close(); } catch (err) { console.debug('Close error:', err); }
        audioCtxRef.current = null;
      }

      const ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      const shifter = new PitchShifter(ctx, buffer, 4096, () => {
        finishPlayback(buffer.duration);
      });

      shifter.pitchSemitones = pitchSemitones;
      shifter.tempo = speedRatio;

      if (buffer.duration > 0 && startPosSecs > 0) {
        shifter.percentagePlayed = Math.min(0.99, startPosSecs / buffer.duration);
      }

      const gain = ctx.createGain();
      gain.gain.value = isMuted ? 0 : volume;

      shifter.connect(gain);
      gain.connect(ctx.destination);

      audioCtxRef.current = ctx;
      pitchShifterRef.current = shifter;
      gainNodeRef.current = gain;
      playbackEndedRef.current = false;

      // Pause HTML5 audio if playing
      if (audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
      }

      setIsPlaying(true);
      updateProgressLoop();
      setIsLoading(false);
      return true;
    } catch (err) {
      console.error('Error starting SoundTouch playback:', err);
      setIsLoading(false);
      return false;
    }
  };

  // Dynamically update active SoundTouch node when sliders move
  // oxlint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (pitchShifterRef.current) {
      pitchShifterRef.current.pitchSemitones = pitchSemitones;
      pitchShifterRef.current.tempo = speedRatio;
    } else if (isPlaying && isPitchOrSpeedActive) {
      // Transition seamlessly from HTML5 audio to Web Audio pitch shifter while playing
      const currentPos = audioRef.current ? audioRef.current.currentTime : currentTime;
      startSoundTouchPlayback(currentPos);
    }
  }, [pitchSemitones, speedRatio]);

  // Reset state on src or file change so previous decoded PCM buffers never linger
  useEffect(() => {
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    playbackEndedRef.current = false;
    cleanupWebAudio();
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
  }, [src, file]);

  const togglePlay = async () => {
    const hasActiveSoundTouch = Boolean(pitchShifterRef.current && audioCtxRef.current);
    if (isPitchOrSpeedActive || hasActiveSoundTouch) {
      if (isPlaying) {
        if (audioCtxRef.current && audioCtxRef.current.state === 'running') {
          await audioCtxRef.current.suspend();
        }
        if (animationFrameRef.current !== null) {
          cancelAnimationFrame(animationFrameRef.current);
          animationFrameRef.current = null;
        }
        setIsPlaying(false);
      } else {
        const restartFromBeginning = duration > 0 && currentTime >= duration - 0.05;
        const startTime = restartFromBeginning ? 0 : currentTime;
        if (restartFromBeginning) setCurrentTime(0);
        if (audioCtxRef.current && audioCtxRef.current.state === 'suspended' && !restartFromBeginning) {
          await audioCtxRef.current.resume();
          setIsPlaying(true);
          playbackEndedRef.current = false;
          updateProgressLoop();
        } else {
          await startSoundTouchPlayback(startTime);
        }
      }
    } else {
      // Standard HTML5 Audio fallback
      if (!audioRef.current) return;
      if (isPlaying) {
        audioRef.current.pause();
        setIsPlaying(false);
      } else {
        try {
          if (duration > 0 && audioRef.current.currentTime >= duration - 0.05) {
            audioRef.current.currentTime = 0;
            setCurrentTime(0);
          }
          await audioRef.current.play();
          setIsPlaying(true);
        } catch (e) {
          console.warn('Playback failed:', e);
        }
      }
    }
  };

  const handleTimeUpdate = () => {
    const hasActiveSoundTouch = Boolean(pitchShifterRef.current && audioCtxRef.current);
    if (!isPitchOrSpeedActive && !hasActiveSoundTouch && audioRef.current) {
      setCurrentTime(audioRef.current.currentTime);
    }
  };

  const handleLoadedMetadata = () => {
    if (audioRef.current) setDuration(audioRef.current.duration);
  };

  const handleSeek = (val: number) => {
    playbackEndedRef.current = false;
    setCurrentTime(val);

    if (pitchShifterRef.current && duration > 0) {
      pitchShifterRef.current.percentagePlayed = Math.min(0.99, val / duration);
    }
    if (audioRef.current) {
      audioRef.current.currentTime = val;
    }
  };

  const handleVolumeChange = (vol: number) => {
    setVolume(vol);
    setIsMuted(vol === 0);

    if (gainNodeRef.current && audioCtxRef.current) {
      gainNodeRef.current.gain.setValueAtTime(vol, audioCtxRef.current.currentTime);
    } else if (gainNodeRef.current) {
      gainNodeRef.current.gain.value = vol;
    }
    if (audioRef.current) {
      audioRef.current.volume = vol;
      audioRef.current.muted = vol === 0;
    }
  };

  const toggleMute = () => {
    const newMute = !isMuted;
    setIsMuted(newMute);

    if (gainNodeRef.current) {
      gainNodeRef.current.gain.value = newMute ? 0 : volume;
    }
    if (audioRef.current) {
      audioRef.current.muted = newMute;
    }
  };

  const formatTime = (secs: number) => {
    if (!isFinite(secs) || secs < 0) return '0:00';
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  const hasPitchBadge = pitchSemitones !== 0;
  const hasSpeedBadge = speedRatio !== 1.0;

  const remainingTime = Math.max(0, (duration || 0) - currentTime);

  return (
    <div className={`p-4 sm:p-5 bg-[#181918] border border-[var(--hw-border-strong)] flex flex-col sm:flex-row items-stretch sm:items-center gap-4 sm:gap-5 shadow-2xl ${className}`}>
      <audio
        ref={audioRef}
        src={src}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => finishPlayback(audioRef.current?.duration)}
        onTimeUpdate={handleTimeUpdate}
        onLoadedMetadata={handleLoadedMetadata}
      />

      {/* Left Artwork / Reactive Spectrum Tile */}
      <div className="w-24 h-24 sm:w-28 sm:h-28 shrink-0 bg-[#121312] border border-[var(--hw-border)] flex flex-col items-center justify-center relative overflow-hidden self-center sm:self-auto">
        <div className="flex items-end gap-1 h-10 mb-1" aria-hidden="true">
          {[0.45, 0.85, 0.65, 1.0, 0.55, 0.78].map((h, i) => (
            <span
              key={i}
              className={`w-1.5 bg-[#ececed] transition-all duration-300 ${isPlaying ? 'animate-pulse' : 'opacity-40'}`}
              style={{
                height: isPlaying ? `${Math.round(h * 100)}%` : `${Math.round(h * 45)}%`,
                animationDelay: `${i * 110}ms`,
              }}
            />
          ))}
        </div>
        <Disc3 className={`w-4 h-4 text-zinc-500 ${isPlaying ? 'animate-spin' : ''}`} aria-hidden="true" />
      </div>

      {/* Right Column: Title, Elastic Seek Bar + Times, Transport + Elastic Volume */}
      <div className="flex-1 min-w-0 flex flex-col justify-between gap-3">
        {/* Track Header & Live Badges */}
        <div className="flex items-start justify-between gap-3 min-w-0">
          <div className="min-w-0 flex-1">
            <h3 className="text-sm sm:text-base font-bold text-white truncate">
              {title || 'Audio Track'}
            </h3>
            <p className="text-xs text-zinc-400 font-mono truncate mt-0.5">
              {subtitle || 'Local audio stream'}
            </p>
          </div>

          {(liveKey || (liveBpm !== null && liveBpm > 0) || hasPitchBadge || hasSpeedBadge) && (
            <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
              {liveKey && (
                <span
                  className="text-[10px] font-mono font-bold px-2 py-0.5 bg-[#151615] border border-amber-500/40 text-amber-300 whitespace-nowrap"
                  title="Live musical key and Camelot notation"
                >
                  {liveKey}{liveCamelot ? ` · ${liveCamelot}` : ''}
                </span>
              )}
              {liveBpm !== null && liveBpm > 0 && (
                <span
                  className="text-[10px] font-mono font-bold px-2 py-0.5 bg-[#151615] border border-sky-500/40 text-sky-300 whitespace-nowrap"
                  title="Live tempo at current speed"
                >
                  {liveBpm} BPM
                </span>
              )}
              {hasPitchBadge && (
                <span
                  className="text-[10px] font-mono font-bold px-2 py-0.5 bg-[#151615] border border-indigo-500/40 text-indigo-300 whitespace-nowrap"
                  title="Real-time pitch shift"
                >
                  {pitchSemitones > 0 ? `+${pitchSemitones}` : pitchSemitones} st
                </span>
              )}
              {hasSpeedBadge && (
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 bg-[#151615] border border-emerald-500/40 text-emerald-300 whitespace-nowrap">
                  {speedRatio.toFixed(2)}x
                </span>
              )}
            </div>
          )}
        </div>

        {/* Full-Width Elastic Seek Bar + Elapsed / Remaining Timestamps */}
        <div className="space-y-1">
          <ElasticSlider
            value={currentTime}
            maxValue={duration || 100}
            isStepped={false}
            onChange={handleSeek}
            leftIcon={null}
            rightIcon={null}
            thickness={5}
            activeThickness={9}
            trackColor="#2a2c2a"
            rangeColor="#ececed"
            valuePosition="none"
            thumb={false}
            ariaLabel="Seek audio timeline"
            className="!w-full"
          />
          <div className="flex items-center justify-between text-[11px] font-mono text-zinc-400 tabular-nums">
            <span>{formatTime(currentTime)}</span>
            <span>{duration > 0 ? `-${formatTime(remainingTime)}` : '0:00'}</span>
          </div>
        </div>

        {/* Transport Controls + Volume ElasticSlider */}
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleSeek(Math.max(0, currentTime - 10))}
              className="w-8 h-8 flex items-center justify-center text-zinc-300 hover:text-white hover:bg-white/5 border border-transparent hover:border-[var(--hw-border)] transition-colors cursor-pointer"
              title="Skip back 10s"
              aria-label="Skip back 10 seconds"
            >
              <SkipBack className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={togglePlay}
              disabled={isLoading}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="w-10 h-10 bg-[#272927] hover:bg-[#ececed] text-white hover:text-[#151615] border border-[var(--hw-border-strong)] flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50"
            >
              {isLoading ? (
                <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
              ) : isPlaying ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => handleSeek(Math.min(duration || 0, currentTime + 10))}
              className="w-8 h-8 flex items-center justify-center text-zinc-300 hover:text-white hover:bg-white/5 border border-transparent hover:border-[var(--hw-border)] transition-colors cursor-pointer"
              title="Skip forward 10s"
              aria-label="Skip forward 10 seconds"
            >
              <SkipForward className="w-4 h-4" />
            </button>
          </div>

          {/* Volume ElasticSlider */}
          <div className="flex items-center gap-2 shrink-0">
            <ElasticSlider
              value={isMuted ? 0 : volume * 100}
              maxValue={100}
              isStepped={false}
              onChange={(val) => handleVolumeChange(val / 100)}
              leftIcon={
                <button
                  type="button"
                  onClick={toggleMute}
                  className="text-zinc-400 hover:text-white cursor-pointer flex items-center"
                  title={isMuted ? 'Unmute' : 'Mute'}
                  aria-label={isMuted ? 'Unmute' : 'Mute'}
                >
                  {isMuted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume1 className="w-4 h-4" />}
                </button>
              }
              rightIcon={<Volume2 className="w-4 h-4 text-zinc-400" />}
              thickness={5}
              activeThickness={8}
              trackColor="#2a2c2a"
              rangeColor="#ececed"
              valuePosition="none"
              thumb={false}
              ariaLabel="Volume"
              className="!w-32 sm:!w-40"
            />
          </div>
        </div>
      </div>
    </div>
  );
};
