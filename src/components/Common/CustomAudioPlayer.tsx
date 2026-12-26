/* oxlint-disable react-hooks/exhaustive-deps */
import React, { useState, useEffect, useRef } from 'react';
import { PitchShifter } from 'soundtouchjs';
import { MediaTransportControls } from './MediaTransportControls';
import { extractAudioCoverArt } from '../../utils/audioCoverArt';

const VISUALIZER_BAR_WEIGHTS = [
  0.34, 0.56, 0.44, 0.72, 0.92, 0.64, 0.86, 0.76, 0.96, 0.58, 0.80, 0.50, 0.68, 0.38,
];

interface CustomAudioPlayerProps {
  src: string;
  file?: Blob | null;
  title?: string;
  subtitle?: string;
  pitchSemitones?: number;
  speedRatio?: number;
  reverbAmount?: number;
  liveKey?: string | null;
  liveCamelot?: string | null;
  liveBpm?: number | null;
  className?: string;
  onTimeUpdate?: (time: number) => void;
  onDurationChange?: (duration: number) => void;
  onPlayStateChange?: (isPlaying: boolean) => void;
  seekToTime?: number | null;
  playbackRange?: { start: number; end: number } | null;
}

export const CustomAudioPlayer: React.FC<CustomAudioPlayerProps> = ({
  src,
  file,
  title,
  subtitle,
  pitchSemitones = 0,
  speedRatio = 1.0,
  reverbAmount = 0,
  liveKey = null,
  liveCamelot = null,
  liveBpm = null,
  className = '',
  onTimeUpdate,
  onDurationChange,
  onPlayStateChange,
  seekToTime,
  playbackRange = null,
}) => {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const onTimeUpdateRef = useRef(onTimeUpdate);
  onTimeUpdateRef.current = onTimeUpdate;
  const onDurationChangeRef = useRef(onDurationChange);
  onDurationChangeRef.current = onDurationChange;
  const onPlayStateChangeRef = useRef(onPlayStateChange);
  onPlayStateChangeRef.current = onPlayStateChange;
  const playbackRangeRef = useRef(playbackRange);
  playbackRangeRef.current = playbackRange;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;

  useEffect(() => {
    onPlayStateChangeRef.current?.(isPlaying);
  }, [isPlaying]);

  useEffect(() => {
    onTimeUpdateRef.current?.(currentTime);
  }, [currentTime]);

  useEffect(() => {
    if (duration > 0) {
      onDurationChangeRef.current?.(duration);
    }
  }, [duration]);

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
  const reverbGainsRef = useRef<GainNode[]>([]);
  const reverbAmountRef = useRef(reverbAmount);
  reverbAmountRef.current = reverbAmount;
  const analyserRef = useRef<AnalyserNode | null>(null);
  const freqDataRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const visualizerBarRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const visualizerLevelsRef = useRef<number[]>(VISUALIZER_BAR_WEIGHTS.map(w => w * 0.36));
  const visualizerRafRef = useRef<number | null>(null);
  const decodedBufferRef = useRef<AudioBuffer | null>(null);
  const startingSoundTouchRef = useRef(false);
  const latestAdjustmentsRef = useRef({ pitchSemitones, speedRatio });
  latestAdjustmentsRef.current = { pitchSemitones, speedRatio };
  const lastProgressUpdateRef = useRef(0);
  const playbackEndedRef = useRef(false);
  const [coverArtUrl, setCoverArtUrl] = useState<string | null>(null);

  const isPitchOrSpeedActive = pitchSemitones !== 0 || speedRatio !== 1.0 || reverbAmount > 0;

  useEffect(() => {
    let cancelled = false;
    let activeObjectUrl: string | null = null;
    setCoverArtUrl(null);

    if (!file) {
      return () => {
        cancelled = true;
      };
    }

    extractAudioCoverArt(file).then((url) => {
      if (cancelled) {
        if (url) URL.revokeObjectURL(url);
        return;
      }
      activeObjectUrl = url;
      setCoverArtUrl(url);
    });

    return () => {
      cancelled = true;
      if (activeObjectUrl) {
        URL.revokeObjectURL(activeObjectUrl);
      }
    };
  }, [file]);

  useEffect(() => {
    if (coverArtUrl) {
      if (visualizerRafRef.current !== null) {
        cancelAnimationFrame(visualizerRafRef.current);
        visualizerRafRef.current = null;
      }
      return;
    }

    let stopped = false;

    const tickVisualizer = (now: number) => {
      if (stopped) return;

      const analyser = analyserRef.current;
      const freqData = freqDataRef.current;
      let hasLiveSpectrum = false;

      if (isPlaying && analyser && freqData && audioCtxRef.current?.state === 'running') {
        analyser.getByteFrequencyData(freqData);
        let energySum = 0;
        for (let k = 0; k < freqData.length; k++) energySum += freqData[k];
        hasLiveSpectrum = energySum > 0;
      }

      const ampScale = isMuted ? 0.14 : Math.max(0.28, volume);

      for (let i = 0; i < VISUALIZER_BAR_WEIGHTS.length; i++) {
        let target: number;
        if (hasLiveSpectrum && freqData) {
          const binIdx = Math.min(freqData.length - 1, Math.floor((i / VISUALIZER_BAR_WEIGHTS.length) * (freqData.length * 0.72)));
          const raw = freqData[binIdx] / 255;
          target = 0.2 + raw * 0.78;
        } else if (isPlaying) {
          const t = now * 0.0052;
          const waveA = Math.sin(t + i * 0.65) * 0.5 + 0.5;
          const waveB = Math.cos(t * 1.47 - i * 0.92) * 0.5 + 0.5;
          const crest = 0.2 + (0.28 + 0.72 * VISUALIZER_BAR_WEIGHTS[i]) * (0.42 * waveA + 0.58 * waveB);
          target = Math.min(0.96, Math.max(0.18, crest * ampScale));
        } else {
          const t = now * 0.0018;
          const breathe = 0.5 + 0.5 * Math.sin(t + i * 0.52);
          const secondary = 0.5 + 0.5 * Math.cos(t * 0.72 - i * 0.35);
          target = 0.14 + VISUALIZER_BAR_WEIGHTS[i] * (0.14 + 0.22 * (0.65 * breathe + 0.35 * secondary));
        }

        const prev = visualizerLevelsRef.current[i] ?? target;
        const smoothed = prev + (target - prev) * (isPlaying ? 0.28 : 0.12);
        visualizerLevelsRef.current[i] = smoothed;

        const barEl = visualizerBarRefs.current[i];
        if (barEl) {
          barEl.style.transform = `scaleY(${smoothed.toFixed(3)})`;
        }
      }

      visualizerRafRef.current = requestAnimationFrame(tickVisualizer);
    };

    visualizerRafRef.current = requestAnimationFrame(tickVisualizer);

    return () => {
      stopped = true;
      if (visualizerRafRef.current !== null) {
        cancelAnimationFrame(visualizerRafRef.current);
        visualizerRafRef.current = null;
      }
    };
  }, [isPlaying, isMuted, volume, coverArtUrl]);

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
    analyserRef.current = null;
    reverbGainsRef.current = [];
    freqDataRef.current = null;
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
      if (document.visibilityState === 'hidden' && !isPlayingRef.current && !pitchShifterRef.current) {
        decodedBufferRef.current = null;
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      cleanupWebAudio();
    };
  }, []);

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
      const range = playbackRangeRef.current;
      if (isFinite(time) && time >= 0) {
        if (range && time >= range.end - 0.02) {
          void audioCtxRef.current.suspend().catch(() => {});
          if (animationFrameRef.current !== null) {
            cancelAnimationFrame(animationFrameRef.current);
            animationFrameRef.current = null;
          }
          setCurrentTime(range.end);
          setIsPlaying(false);
          return;
        }
        const now = performance.now();
        if (now - lastProgressUpdateRef.current >= 100) {
          lastProgressUpdateRef.current = now;
          setCurrentTime(Math.min(time, duration || time));
        }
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
    if (startingSoundTouchRef.current) return false;
    startingSoundTouchRef.current = true;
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

      shifter.pitchSemitones = latestAdjustmentsRef.current.pitchSemitones;
      shifter.tempo = latestAdjustmentsRef.current.speedRatio;

      if (buffer.duration > 0 && startPosSecs > 0) {
        shifter.percentagePlayed = Math.min(0.99, startPosSecs / buffer.duration);
      }

      const gain = ctx.createGain();
      gain.gain.value = isMuted ? 0 : volume;
      const effectInput = ctx.createGain();
      effectInput.connect(gain);
      reverbGainsRef.current = [];
      for (const [delayTime, level] of [[0.071, 0.42], [0.137, 0.28], [0.223, 0.17]] as const) {
        const delay = ctx.createDelay();
        delay.delayTime.value = delayTime;
        const wetGain = ctx.createGain();
        wetGain.gain.value = reverbAmountRef.current * level;
        effectInput.connect(delay);
        delay.connect(wetGain);
        wetGain.connect(gain);
        reverbGainsRef.current.push(wetGain);
      }

      if (typeof ctx.createAnalyser === 'function') {
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 128;
        analyser.smoothingTimeConstant = 0.78;
        shifter.connect(analyser);
        analyser.connect(effectInput);
        analyserRef.current = analyser;
        freqDataRef.current = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
      } else {
        shifter.connect(effectInput);
      }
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
    } finally {
      startingSoundTouchRef.current = false;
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

  useEffect(() => {
    reverbGainsRef.current.forEach((node, index) => { node.gain.value = reverbAmount * [0.42, 0.28, 0.17][index]; });
    if (reverbAmount > 0 && isPlaying && !pitchShifterRef.current && !startingSoundTouchRef.current) {
      void startSoundTouchPlayback(audioRef.current?.currentTime ?? currentTime);
    }
  }, [reverbAmount]);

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
        const range = playbackRangeRef.current;
        const limitEnd = range ? range.end : duration;
        const limitStart = range ? range.start : 0;
        const outOfRange = range
          ? currentTime < limitStart - 0.02 || currentTime >= limitEnd - 0.05
          : duration > 0 && currentTime >= duration - 0.05;
        const startTime = outOfRange ? limitStart : currentTime;
        if (outOfRange) setCurrentTime(startTime);
        if (audioCtxRef.current && audioCtxRef.current.state === 'suspended' && !outOfRange) {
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
          const range = playbackRangeRef.current;
          const pos = audioRef.current.currentTime;
          if (range && (pos < range.start - 0.02 || pos >= range.end - 0.05)) {
            audioRef.current.currentTime = range.start;
            setCurrentTime(range.start);
          } else if (!range && duration > 0 && pos >= duration - 0.05) {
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
      const range = playbackRangeRef.current;
      const t = audioRef.current.currentTime;
      if (range && !audioRef.current.paused && t >= range.end - 0.02) {
        audioRef.current.pause();
        audioRef.current.currentTime = range.end;
        setCurrentTime(range.end);
        setIsPlaying(false);
        return;
      }
      setCurrentTime(t);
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

  const hasPitchBadge = pitchSemitones !== 0;
  const hasSpeedBadge = speedRatio !== 1.0;

  return (
    <div className={`p-4 bg-[#181918] border border-[var(--hw-border-strong)] flex flex-col sm:flex-row items-stretch gap-4 ${className}`}>
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onPlay={() => setIsPlaying(true)}
        onPause={() => { if (!pitchShifterRef.current && !startingSoundTouchRef.current) setIsPlaying(false); }}
        onEnded={() => finishPlayback(audioRef.current?.duration)}
        onTimeUpdate={handleTimeUpdate}
        onLoadedMetadata={handleLoadedMetadata}
      />

      {/* Left Artwork / Animated Spectrum Visualizer Tile */}
      <div className="w-36 h-36 sm:w-[164px] sm:h-[164px] shrink-0 bg-[#121312] border border-[var(--hw-border)] flex items-center justify-center relative overflow-hidden self-center sm:self-auto">
        {coverArtUrl ? (
          <img
            src={coverArtUrl}
            alt={title ? `${title} artwork` : 'Audio cover artwork'}
            onError={() => setCoverArtUrl(null)}
            className="w-full h-full object-cover block"
          />
        ) : (
          <div
            data-testid="audio-visualizer-bars"
            aria-hidden="true"
            className="w-full h-full px-3.5 py-3.5 flex items-end justify-between gap-[4px] bg-gradient-to-t from-[#0f100f] via-[#131413] to-[#171817]"
          >
            {VISUALIZER_BAR_WEIGHTS.map((weight, i) => (
              <span
                key={i}
                ref={(el) => {
                  visualizerBarRefs.current[i] = el;
                }}
                className={`h-full flex-1 origin-bottom transition-colors duration-200 ${
                  isPlaying ? 'bg-[#f4f4f5]' : 'bg-zinc-400/75'
                }`}
                style={{
                  transform: `scaleY(${(weight * 0.36).toFixed(3)})`,
                  willChange: 'transform',
                }}
              />
            ))}
          </div>
        )}
      </div>

      {/* Right Column: Title, Unified Hardware Seek & Transport Deck */}
      <div className="flex-1 min-w-0 sm:min-h-[164px] flex flex-col justify-between gap-3">
        {/* Track Header & Live Badges */}
        <div className="flex items-start justify-between gap-3 min-w-0 min-h-[2.75rem]">
          <div className="min-w-0 flex-1">
            <h3 className="text-sm sm:text-base font-bold text-white truncate">
              {title || 'Audio Track'}
            </h3>
            <p className="text-xs text-zinc-400 font-mono truncate mt-0.5">
              {subtitle || 'Local audio stream'}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0 flex-nowrap min-h-[1.375rem] tabular-nums">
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
        </div>

        <MediaTransportControls
          isPlaying={isPlaying}
          isLoading={isLoading}
          currentTime={currentTime}
          duration={duration}
          isMuted={isMuted}
          volume={volume}
          onTogglePlay={togglePlay}
          onSeek={handleSeek}
          onToggleMute={toggleMute}
          onVolumeChange={handleVolumeChange}
          skipSeconds={10}
          seekAriaLabel="Seek audio timeline"
          timeMode="remaining"
          variant="stacked"
        />
      </div>
    </div>
  );
};
