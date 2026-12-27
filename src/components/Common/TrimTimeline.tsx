import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Play as PlayIcon,
  Pause as PauseIcon,
  RotateCcw,
  Scissors,
  ChevronLeft,
  ChevronRight,
  Trash2,
  Layers,
  PanelRight,
} from 'lucide-react';
import { Button } from '../ui/button';
import HoldButton from '../HoldButton';

export interface TrimSegment {
  id: string;
  start: number;
  end: number;
  mode: 'keep' | 'cut';
  fadeIn?: boolean;
  fadeOut?: boolean;
}

export interface TrimTimelineSnapshot {
  editorMode: 'range' | 'multi';
  rangeStart: number;
  rangeEnd: number;
  fadeIn: boolean;
  fadeOut: boolean;
  segments: TrimSegment[];
  compileMode: 'keep-selected' | 'cut-selected';
  selectedLength: number;
  selectedPct: number;
}

export interface TrimTimelineHandle {
  setEditorMode: (mode: 'range' | 'multi') => void;
  adjustStart: (delta: number) => void;
  adjustEnd: (delta: number) => void;
  markInAtPlayhead: () => void;
  markOutAtPlayhead: () => void;
  toggleFadeIn: () => void;
  toggleFadeOut: () => void;
  splitAtPlayhead: () => void;
  toggleCompileMode: () => void;
  toggleSegmentMode: (index: number) => void;
  mergeWithNext: (index: number) => void;
  resetAll: () => void;
}

export function formatTrimTime(secs: number): string {
  if (!Number.isFinite(secs) || secs < 0) return '00:00.0';
  const totalTenths = Math.round(secs * 10);
  const hours = Math.floor(totalTenths / 36000);
  const remAfterHours = totalTenths % 36000;
  const mins = Math.floor(remAfterHours / 600);
  const remTenths = remAfterHours % 600;
  const wholeSecs = Math.floor(remTenths / 10);
  const frac = remTenths % 10;
  if (hours > 0) {
    return `${hours}:${mins.toString().padStart(2, '0')}:${wholeSecs.toString().padStart(2, '0')}.${frac}`;
  }
  return `${mins.toString().padStart(2, '0')}:${wholeSecs.toString().padStart(2, '0')}.${frac}`;
}

interface TrimTimelineProps {
  duration: number;
  currentTime: number;
  isPlaying?: boolean;
  onTogglePlay?: () => void;
  onSeek: (time: number) => void;
  onChange: (segments: TrimSegment[], mode: 'keep-selected' | 'cut-selected') => void;
  onSnapshotChange?: (snapshot: TrimTimelineSnapshot) => void;
  className?: string;
  showFadeControls?: boolean;
  inspectorPlacement?: 'inline' | 'external';
  inspectorOpen?: boolean;
  onToggleInspector?: () => void;
}

export const TrimTimeline = forwardRef<TrimTimelineHandle, TrimTimelineProps>(({
  duration,
  currentTime,
  isPlaying = false,
  onTogglePlay,
  onSeek,
  onChange,
  onSnapshotChange,
  className = '',
  showFadeControls = true,
  inspectorPlacement = 'inline',
  inspectorOpen = false,
  onToggleInspector,
}, ref) => {
  const [editorMode, setEditorMode] = useState<'range' | 'multi'>('range');
  
  // Single Range Mode State
  const [rangeStart, setRangeStart] = useState(0);
  const [rangeEnd, setRangeEnd] = useState(duration || 1);
  const [fadeIn, setFadeIn] = useState(false);
  const [fadeOut, setFadeOut] = useState(false);

  // Multi-Cut Segment Mode State
  const [segments, setSegments] = useState<TrimSegment[]>([]);
  const [compileMode, setCompileMode] = useState<'keep-selected' | 'cut-selected'>('keep-selected');

  // Drag States
  const [activeDrag, setActiveDrag] = useState<'start' | 'end' | 'pan' | 'playhead' | { type: 'boundary'; index: number } | null>(null);
  const [dragStartX, setDragStartX] = useState(0);
  const [initialRange, setInitialRange] = useState<{ start: number; end: number }>({ start: 0, end: duration });

  const trackRef = useRef<HTMLDivElement>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onSnapshotChangeRef = useRef(onSnapshotChange);
  onSnapshotChangeRef.current = onSnapshotChange;
  const onSeekRef = useRef(onSeek);
  onSeekRef.current = onSeek;
  const onTogglePlayRef = useRef(onTogglePlay);
  onTogglePlayRef.current = onTogglePlay;

  // Generate high-density waveform bars for Premiere-style timeline track
  const waveformBars = useMemo(() => {
    const bars: number[] = [];
    const count = 96;
    for (let i = 0; i < count; i++) {
      const freq = Math.sin(i * 0.28) * 0.32 + Math.cos(i * 0.63) * 0.24 + Math.sin(i * 1.15) * 0.12 + 0.44;
      bars.push(Math.max(14, Math.min(94, Math.round(freq * 100))));
    }
    return bars;
  }, []);

  // Initialize bounds & segments when duration is loaded
  useEffect(() => {
    if (duration > 0) {
      setRangeStart(0);
      setRangeEnd(duration);
      setSegments([
        {
          id: 'seg-init',
          start: 0,
          end: duration,
          mode: 'keep'
        }
      ]);
    }
  }, [duration]);

  // Enforce single-cut limit: stop playback cleanly when head crosses rangeEnd
  const stoppedAtEndRef = useRef(false);
  useEffect(() => {
    if (duration <= 0 || editorMode !== 'range' || !isPlaying) {
      stoppedAtEndRef.current = false;
      return;
    }
    if (currentTime >= rangeEnd - 0.02) {
      if (!stoppedAtEndRef.current) {
        stoppedAtEndRef.current = true;
        onSeekRef.current(rangeEnd);
        onTogglePlayRef.current?.();
      }
    } else {
      stoppedAtEndRef.current = false;
    }
  }, [currentTime, duration, editorMode, isPlaying, rangeEnd]);

  const handlePlayButtonClick = useCallback(() => {
    if (!onTogglePlayRef.current) return;
    if (!isPlaying && editorMode === 'range') {
      if (currentTime < rangeStart - 0.02 || currentTime >= rangeEnd - 0.05) {
        onSeekRef.current(rangeStart);
      }
    }
    onTogglePlayRef.current();
  }, [currentTime, editorMode, isPlaying, rangeEnd, rangeStart]);

  // Sync up to parent (using onChangeRef to completely prevent infinite loops)
  useEffect(() => {
    if (duration <= 0) return;

    if (editorMode === 'range') {
      const activeSeg: TrimSegment = {
        id: 'seg-range',
        start: Math.max(0, rangeStart),
        end: Math.min(duration, rangeEnd),
        mode: 'keep',
        ...(showFadeControls ? { fadeIn, fadeOut } : {}),
      };
      onChangeRef.current([activeSeg], 'keep-selected');
    } else {
      if (segments.length > 0) {
        onChangeRef.current(segments, compileMode);
      }
    }
  }, [editorMode, rangeStart, rangeEnd, fadeIn, fadeOut, segments, compileMode, duration, showFadeControls]);

  const formatTime = formatTrimTime;

  const getTimeFromClientX = useCallback((clientX: number) => {
    if (!trackRef.current || duration <= 0) return 0;
    const rect = trackRef.current.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return parseFloat((ratio * duration).toFixed(2));
  }, [duration]);

  // Mouse & Touch Unified Drag Handler
  useEffect(() => {
    if (!activeDrag) return;

    const handleMove = (clientX: number) => {
      if (duration <= 0 || !trackRef.current) return;
      const targetTime = getTimeFromClientX(clientX);

      if (activeDrag === 'playhead') {
        onSeekRef.current(targetTime);
      } else if (activeDrag === 'start') {
        const clamped = Math.max(0, Math.min(targetTime, rangeEnd - 0.2));
        setRangeStart(clamped);
        onSeekRef.current(clamped);
      } else if (activeDrag === 'end') {
        const clamped = Math.min(duration, Math.max(targetTime, rangeStart + 0.2));
        setRangeEnd(clamped);
        onSeekRef.current(clamped);
      } else if (activeDrag === 'pan') {
        const rect = trackRef.current.getBoundingClientRect();
        const deltaRatio = (clientX - dragStartX) / rect.width;
        const deltaTime = deltaRatio * duration;
        const segLength = initialRange.end - initialRange.start;

        let newStart = initialRange.start + deltaTime;
        let newEnd = initialRange.end + deltaTime;

        if (newStart < 0) {
          newStart = 0;
          newEnd = segLength;
        } else if (newEnd > duration) {
          newEnd = duration;
          newStart = duration - segLength;
        }

        const cleanStart = parseFloat(newStart.toFixed(2));
        const cleanEnd = parseFloat(newEnd.toFixed(2));
        setRangeStart(cleanStart);
        setRangeEnd(cleanEnd);
        onSeekRef.current(cleanStart);
      } else if (typeof activeDrag === 'object' && activeDrag.type === 'boundary') {
        const idx = activeDrag.index;
        setSegments(prev => {
          if (idx < 0 || idx >= prev.length - 1) return prev;
          const current = prev[idx];
          const next = prev[idx + 1];
          const minTime = current.start + 0.2;
          const maxTime = next.end - 0.2;
          if (minTime > maxTime) return prev;
          const clampedTime = Math.max(minTime, Math.min(targetTime, maxTime));

          const updated = [...prev];
          updated[idx] = { ...updated[idx], end: parseFloat(clampedTime.toFixed(2)) };
          updated[idx + 1] = { ...updated[idx + 1], start: parseFloat(clampedTime.toFixed(2)) };
          return updated;
        });
        onSeekRef.current(targetTime);
      }
    };

    const onMouseMove = (e: MouseEvent) => {
      e.preventDefault();
      handleMove(e.clientX);
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length > 0) {
        handleMove(e.touches[0].clientX);
      }
    };

    const onEnd = () => {
      setActiveDrag(null);
    };

    window.addEventListener('mousemove', onMouseMove, { passive: false });
    window.addEventListener('mouseup', onEnd);
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onEnd);

    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onEnd);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onEnd);
    };
  }, [activeDrag, dragStartX, duration, getTimeFromClientX, initialRange, rangeEnd, rangeStart]);

  const handleStartDrag = (e: React.MouseEvent | React.TouchEvent | React.PointerEvent, type: 'start' | 'end' | 'pan' | 'playhead' | { type: 'boundary'; index: number }) => {
    e.stopPropagation();
    if ('touches' in e && e.touches.length === 0) return;
    setActiveDrag(type);
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    setDragStartX(clientX);
    setInitialRange({ start: rangeStart, end: rangeEnd });
    if (type === 'playhead') {
      onSeekRef.current(getTimeFromClientX(clientX));
    }
  };

  const handleMarkInAtPlayhead = useCallback(() => {
    if (duration <= 0) return;
    const clamped = Math.max(0, Math.min(currentTime, rangeEnd - 0.2));
    setRangeStart(parseFloat(clamped.toFixed(2)));
  }, [currentTime, duration, rangeEnd]);

  const handleMarkOutAtPlayhead = useCallback(() => {
    if (duration <= 0) return;
    const clamped = Math.min(duration, Math.max(currentTime, rangeStart + 0.2));
    setRangeEnd(parseFloat(clamped.toFixed(2)));
  }, [currentTime, duration, rangeStart]);

  const handleTrackClick = (e: React.MouseEvent) => {
    if (activeDrag || !trackRef.current || duration <= 0) return;
    const seekTime = getTimeFromClientX(e.clientX);
    onSeekRef.current(seekTime);
  };

  // Split segment at playhead
  const handleSplitAtPlayhead = () => {
    if (duration <= 0) return;
    const targetTime = Math.max(0.1, Math.min(currentTime, duration - 0.1));
    const idx = segments.findIndex(seg => targetTime > seg.start && targetTime < seg.end);
    if (idx === -1) return;

    const parent = segments[idx];
    const leftSeg: TrimSegment = {
      id: `seg-${Date.now()}-l`,
      start: parent.start,
      end: parseFloat(targetTime.toFixed(2)),
      mode: parent.mode
    };
    const rightSeg: TrimSegment = {
      id: `seg-${Date.now()}-r`,
      start: parseFloat(targetTime.toFixed(2)),
      end: parent.end,
      mode: parent.mode === 'keep' ? 'cut' : 'keep'
    };

    const newSegments = [...segments];
    newSegments.splice(idx, 1, leftSeg, rightSeg);
    setSegments(newSegments);
  };

  const toggleSegmentMode = (index: number) => {
    setSegments(prev => {
      const updated = [...prev];
      updated[index] = {
        ...updated[index],
        mode: updated[index].mode === 'keep' ? 'cut' : 'keep'
      };
      return updated;
    });
  };

  const mergeWithNext = (index: number) => {
    if (index < 0 || index >= segments.length - 1) return;
    const current = segments[index];
    const next = segments[index + 1];

    const mergedSeg: TrimSegment = {
      id: `seg-merged-${Date.now()}`,
      start: current.start,
      end: next.end,
      mode: current.mode
    };

    const newSegments = [...segments];
    newSegments.splice(index, 2, mergedSeg);
    setSegments(newSegments);
  };

  const adjustStart = useCallback((delta: number) => {
    const next = Math.max(0, Math.min(rangeEnd - 0.2, parseFloat((rangeStart + delta).toFixed(2))));
    setRangeStart(next);
    onSeekRef.current(next);
  }, [rangeEnd, rangeStart]);

  const adjustEnd = useCallback((delta: number) => {
    const next = Math.min(duration, Math.max(rangeStart + 0.2, parseFloat((rangeEnd + delta).toFixed(2))));
    setRangeEnd(next);
    onSeekRef.current(next);
  }, [duration, rangeEnd, rangeStart]);

  const resetAll = useCallback(() => {
    setRangeStart(0);
    setRangeEnd(duration);
    setFadeIn(false);
    setFadeOut(false);
    setSegments([
      {
        id: `seg-init-${Date.now()}`,
        start: 0,
        end: duration,
        mode: 'keep'
      }
    ]);
    onSeekRef.current(0);
  }, [duration]);

  const selectedLength = editorMode === 'range'
    ? Math.max(0, rangeEnd - rangeStart)
    : segments
        .filter(s => (compileMode === 'keep-selected' ? s.mode === 'keep' : s.mode === 'cut'))
        .reduce((acc, curr) => acc + (curr.end - curr.start), 0);

  const selectedPct = duration > 0 ? Math.round((selectedLength / duration) * 100) : 100;

  useEffect(() => {
    onSnapshotChangeRef.current?.({
      editorMode,
      rangeStart,
      rangeEnd,
      fadeIn,
      fadeOut,
      segments,
      compileMode,
      selectedLength,
      selectedPct,
    });
  }, [editorMode, rangeStart, rangeEnd, fadeIn, fadeOut, segments, compileMode, selectedLength, selectedPct]);

  useImperativeHandle(ref, () => ({
    setEditorMode,
    adjustStart,
    adjustEnd,
    markInAtPlayhead: handleMarkInAtPlayhead,
    markOutAtPlayhead: handleMarkOutAtPlayhead,
    toggleFadeIn: () => setFadeIn(prev => !prev),
    toggleFadeOut: () => setFadeOut(prev => !prev),
    splitAtPlayhead: handleSplitAtPlayhead,
    toggleCompileMode: () => setCompileMode(prev => (prev === 'keep-selected' ? 'cut-selected' : 'keep-selected')),
    toggleSegmentMode,
    mergeWithNext,
    resetAll,
  }));

  const startPct = duration > 0 ? (rangeStart / duration) * 100 : 0;
  const endPct = duration > 0 ? (rangeEnd / duration) * 100 : 100;
  const widthPct = Math.max(0, endPct - startPct);
  const playheadPct = duration > 0 ? Math.max(0, Math.min(100, (currentTime / duration) * 100)) : 0;

  return (
    <div
      role="region"
      aria-label="Video trim timeline"
      tabIndex={0}
      onKeyDown={(e) => {
        if (duration <= 0) return;
        const k = e.key.toLowerCase();
        if (k === 'i' && editorMode === 'range') {
          e.preventDefault();
          handleMarkInAtPlayhead();
        } else if (k === 'o' && editorMode === 'range') {
          e.preventDefault();
          handleMarkOutAtPlayhead();
        } else if (k === 'c' && editorMode === 'multi') {
          e.preventDefault();
          handleSplitAtPlayhead();
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          const step = e.shiftKey ? 1 : 0.1;
          const next = Math.max(0, Math.min(duration, currentTime + (e.key === 'ArrowRight' ? step : -step)));
          onSeekRef.current(parseFloat(next.toFixed(2)));
        }
      }}
      className={`trim-gallery-container trim-timeline-editor w-full rounded-none bg-[#141514] border-t border-[var(--hw-border)] px-3 py-2 space-y-1.5 select-none focus-visible:outline-2 focus-visible:outline-[#ececed] focus-visible:outline-offset-[-2px] ${className}`}
    >

      {/* Header: Mode Selector & Compact Transport */}
      <div className="trim-timeline-toolbar flex flex-wrap items-center justify-between gap-2 text-xs">

        {/* Left: Sharp Hardware Mode Tabs (hidden when external ribbon owns Mode switching) */}
        {inspectorPlacement !== 'external' && (
          <div className="trim-timeline-modes inline-flex items-center bg-[#181918] border border-[var(--hw-border)] p-0.5 rounded-none">
            <button
              type="button"
              onClick={() => setEditorMode('range')}
              className={`h-7 px-2.5 rounded-none text-[11px] font-mono font-bold transition-colors flex items-center gap-1.5 cursor-pointer ${
                editorMode === 'range'
                  ? 'bg-[#ececed] text-[#151615]'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Scissors className="w-3 h-3" />
              <span>Range Trimmer</span>
            </button>

            <button
              type="button"
              onClick={() => setEditorMode('multi')}
              className={`h-7 px-2.5 rounded-none text-[11px] font-mono font-bold transition-colors flex items-center gap-1.5 cursor-pointer ${
                editorMode === 'multi'
                  ? 'bg-[#ececed] text-[#151615]'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Layers className="w-3 h-3" />
              <span>Multi-Cut Splitter</span>
            </button>
          </div>
        )}

        {/* Right: Mark In/Out, Split, Duration Readout, Play, Reset */}
        <div className="trim-timeline-transport flex items-center flex-wrap gap-1.5 ml-auto">
          {editorMode === 'range' ? (
            <>
              <button
                type="button"
                onClick={handleMarkInAtPlayhead}
                className="h-7 px-2 bg-[#181918] border border-[var(--hw-border)] hover:border-white/30 text-zinc-300 hover:text-white font-mono text-[11px] font-semibold cursor-pointer transition-colors"
                title="Set In point at playhead (I)"
              >
                [ In
              </button>
              <button
                type="button"
                onClick={handleMarkOutAtPlayhead}
                className="h-7 px-2 bg-[#181918] border border-[var(--hw-border)] hover:border-white/30 text-zinc-300 hover:text-white font-mono text-[11px] font-semibold cursor-pointer transition-colors"
                title="Set Out point at playhead (O)"
              >
                Out ]
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={handleSplitAtPlayhead}
              aria-label={`Split at playhead (${formatTime(currentTime)})`}
              className="h-7 px-2.5 bg-[#ececed] hover:bg-white text-[#151615] font-mono text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors tabular-nums"
              title="Split segment at playhead (C)"
            >
              <Scissors className="w-3 h-3 stroke-[2.25]" aria-hidden="true" />
              <span>Split · {formatTime(currentTime)}</span>
            </button>
          )}
          <span className="h-7 inline-flex items-center text-[11px] font-mono font-bold px-2.5 bg-[#181918] border border-[var(--hw-border)] text-white tabular-nums min-w-[6.5rem] justify-center">
            {selectedLength.toFixed(1)}s ({selectedPct}%)
          </span>

          {onTogglePlay && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handlePlayButtonClick}
              className="h-7 px-2.5 bg-[#181918] border-[var(--hw-border)] text-white hover:bg-[#232523] text-[11px] font-mono font-semibold rounded-none flex items-center gap-1.5 cursor-pointer"
              title={isPlaying ? "Pause playback" : "Play trimmed segment"}
            >
              {isPlaying ? (
                <>
                  <PauseIcon className="w-3 h-3 text-white fill-current" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <PlayIcon className="w-3 h-3 text-white fill-current" />
                  <span>Play</span>
                </>
              )}
            </Button>
          )}

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={resetAll}
            className="h-7 px-2 text-zinc-400 hover:text-white text-[11px] font-mono font-semibold cursor-pointer rounded-none border border-transparent hover:border-[var(--hw-border)] hover:bg-[#181918]"
            title="Reset full timeline"
          >
            <RotateCcw className="w-3 h-3 mr-1" />
            <span>Reset</span>
          </Button>

          {onToggleInspector && (
            <button
              type="button"
              onClick={onToggleInspector}
              aria-pressed={inspectorOpen}
              aria-label="Toggle trimmer inspector"
              title={inspectorOpen ? 'Hide trimmer panel' : 'Show trimmer panel'}
              className={`h-7 px-2 border font-mono text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                inspectorOpen
                  ? 'bg-[#ececed] border-[#ececed] text-[#151615]'
                  : 'bg-[#181918] border-[var(--hw-border)] text-zinc-300 hover:text-white'
              }`}
            >
              <PanelRight className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Inspector</span>
            </button>
          )}
        </div>
      </div>

      {/* Minimal Full-Width Timeline Track & Two-Band Timecode Ruler */}
      <div className="trim-timeline-lane relative">
        {/* Top Two-Band Ruler: Clean non-clipped timestamps above crisp tick hairlines */}
        <div
          onMouseDown={(e) => handleStartDrag(e, 'playhead')}
          onTouchStart={(e) => handleStartDrag(e, 'playhead')}
          className="trim-timeline-ruler relative h-6 bg-[#111211] border-t border-x border-[var(--hw-border)] cursor-ew-resize select-none"
          style={{ pointerEvents: 'auto', touchAction: 'none' }}
          title="Click or drag ruler to scrub playhead"
        >
          {Array.from({ length: 21 }).map((_, tickIdx) => {
            const pct = tickIdx * 5;
            const isMajor = tickIdx % 5 === 0;
            const isFirst = tickIdx === 0;
            const isLast = tickIdx === 20;
            return (
              <div
                key={tickIdx}
                className="trim-timeline-tick absolute inset-y-0 pointer-events-none"
                style={{ left: `${pct}%` }}
              >
                {isMajor && (
                  <div
                    className={`absolute top-1 text-[10px] font-mono text-zinc-400 leading-none whitespace-nowrap tabular-nums ${
                      isFirst ? 'left-1.5' : isLast ? 'right-1.5' : '-translate-x-1/2'
                    }`}
                  >
                    {formatTime((duration * pct) / 100)}
                  </div>
                )}
                <div
                  className={`absolute bottom-0 w-px ${isMajor ? 'h-2 bg-zinc-400/80' : 'h-1 bg-zinc-700/75'}`}
                  style={{ left: isLast ? '-1px' : '0px' }}
                />
              </div>
            );
          })}
          {duration > 0 && (
            <div
              className="absolute bottom-0 w-2 h-2 -ml-[4px] bg-[#ff4d2e] pointer-events-none z-50"
              style={{
                left: `${playheadPct}%`,
                clipPath: 'polygon(0 0, 100% 0, 50% 100%)',
              }}
            />
          )}
        </div>
        <div
          ref={trackRef}
          onClick={handleTrackClick}
          className="trim-timeline-track relative h-11 w-full bg-[#121312] border border-[var(--hw-border)] overflow-visible cursor-pointer"
        >
          {/* Quiet Single-Layer Background Waveform Bars */}
          <div className="absolute inset-0 flex items-center justify-between px-1.5 opacity-[0.18] pointer-events-none">
            {waveformBars.map((height, i) => (
              <div
                key={i}
                className="w-[1.5px] bg-zinc-300"
                style={{ height: `${Math.round(height * 0.72)}%` }}
              />
            ))}
          </div>

          {/* Mode 1: Minimal Clean Single Range Trimmer */}
          {editorMode === 'range' ? (
            <>
              {/* Left Cut Region */}
              <div
                className="absolute left-0 top-0 bottom-0 z-10 pointer-events-none"
                style={{
                  width: `${startPct}%`,
                  backgroundColor: 'rgba(10, 11, 10, 0.76)',
                  backgroundImage: 'repeating-linear-gradient(-45deg, rgba(255,255,255,0.035) 0 3px, transparent 3px 6px)',
                }}
              />

              {/* Active Keep Window (Clean Highlight + Sleek Edge Brackets) */}
              <div
                onMouseDown={(e) => handleStartDrag(e, 'pan')}
                onTouchStart={(e) => handleStartDrag(e, 'pan')}
                className={`absolute top-0 bottom-0 z-20 cursor-grab active:cursor-grabbing border-y transition-colors ${
                  activeDrag === 'pan'
                    ? 'border-[#2ce583] bg-[#2ce583]/12'
                    : 'border-[#ececed]/70 bg-white/[0.06] hover:bg-white/[0.09]'
                }`}
                style={{
                  left: `${startPct}%`,
                  width: `${widthPct}%`,
                  touchAction: 'none'
                }}
                title="Drag selection window to shift trimmed range"
              >
                {/* Minimal Fade Visual Edge Gradients */}
                {showFadeControls && fadeIn && (
                  <div className="absolute left-0 top-0 bottom-0 w-7 bg-gradient-to-r from-emerald-500/30 to-transparent pointer-events-none" />
                )}
                {showFadeControls && fadeOut && (
                  <div className="absolute right-0 top-0 bottom-0 w-7 bg-gradient-to-l from-emerald-500/30 to-transparent pointer-events-none" />
                )}

                {/* Minimal Sleek Left In Handle */}
                <div
                  onMouseDown={(e) => handleStartDrag(e, 'start')}
                  onTouchStart={(e) => handleStartDrag(e, 'start')}
                  className="absolute left-0 top-0 bottom-0 w-4 -ml-2 flex items-center justify-center cursor-ew-resize z-30 touch-none group"
                  style={{ touchAction: 'none' }}
                  title="Drag In handle (Start Time)"
                >
                  <div
                    className={`w-[3px] h-full transition-colors ${
                      activeDrag === 'start' ? 'bg-[#2ce583]' : 'bg-[#ececed] group-hover:bg-white'
                    }`}
                  />
                  {activeDrag === 'start' && (
                    <div className="absolute -top-6 left-1/2 -translate-x-1/2 px-1.5 py-0.5 bg-[#2ce583] text-[#151615] font-mono font-bold text-[10px] whitespace-nowrap shadow-xl pointer-events-none tabular-nums">
                      {formatTime(rangeStart)}
                    </div>
                  )}
                </div>

                {/* Minimal Sleek Right Out Handle */}
                <div
                  onMouseDown={(e) => handleStartDrag(e, 'end')}
                  onTouchStart={(e) => handleStartDrag(e, 'end')}
                  className="absolute right-0 top-0 bottom-0 w-4 -mr-2 flex items-center justify-center cursor-ew-resize z-30 touch-none group"
                  style={{ touchAction: 'none' }}
                  title="Drag Out handle (End Time)"
                >
                  <div
                    className={`w-[3px] h-full transition-colors ${
                      activeDrag === 'end' ? 'bg-[#2ce583]' : 'bg-[#ececed] group-hover:bg-white'
                    }`}
                  />
                  {activeDrag === 'end' && (
                    <div className="absolute -top-6 left-1/2 -translate-x-1/2 px-1.5 py-0.5 bg-[#2ce583] text-[#151615] font-mono font-bold text-[10px] whitespace-nowrap shadow-xl pointer-events-none tabular-nums">
                      {formatTime(rangeEnd)}
                    </div>
                  )}
                </div>
              </div>

              {/* Right Cut Region */}
              <div
                className="absolute right-0 top-0 bottom-0 z-10 pointer-events-none"
                style={{
                  width: `${100 - endPct}%`,
                  backgroundColor: 'rgba(10, 11, 10, 0.76)',
                  backgroundImage: 'repeating-linear-gradient(-45deg, rgba(255,255,255,0.035) 0 3px, transparent 3px 6px)',
                }}
              />
            </>
          ) : (
            /* Mode 2: Minimal Clean Multi-Cut Segment Slices */
            segments.map((seg, idx) => {
              const segStartPct = duration > 0 ? (seg.start / duration) * 100 : 0;
              const segEndPct = duration > 0 ? (seg.end / duration) * 100 : 100;
              const segWidthPct = Math.max(0, segEndPct - segStartPct);
              const isKeep = seg.mode === 'keep';
              const isActive = (compileMode === 'keep-selected' && isKeep) || (compileMode === 'cut-selected' && !isKeep);

              return (
                <div
                  key={seg.id}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleSegmentMode(idx);
                  }}
                  className={`absolute top-0 bottom-0 flex items-center justify-center transition-colors cursor-pointer border-y select-none group ${
                    isActive
                      ? 'bg-[#2ce583]/[0.14] border-[#2ce583]/75 text-emerald-200'
                      : 'bg-black/75 border-rose-500/40 text-rose-400/80'
                  }`}
                  style={{
                    left: `${segStartPct}%`,
                    width: `${segWidthPct}%`,
                  }}
                  title={`Click to toggle Keep/Cut: Segment ${idx + 1} (${formatTime(seg.start)} - ${formatTime(seg.end)})`}
                >
                  {segWidthPct >= 10 && (
                    <span className="font-mono text-[10px] font-semibold tracking-tight px-1.5 py-0.5 bg-[#121312]/80 border border-white/10 text-zinc-200 pointer-events-none whitespace-nowrap">
                      #{idx + 1} · {isActive ? 'Keep' : 'Cut'}
                    </span>
                  )}

                  {/* Minimal Boundary Razor Divider */}
                  {idx < segments.length - 1 && (
                    <div
                      onMouseDown={(e) => handleStartDrag(e, { type: 'boundary', index: idx })}
                      onTouchStart={(e) => handleStartDrag(e, { type: 'boundary', index: idx })}
                      className="absolute right-0 top-0 bottom-0 w-4 -mr-2 flex items-center justify-center cursor-ew-resize z-40 touch-none group"
                      style={{ touchAction: 'none' }}
                      title="Drag cut boundary"
                    >
                      <div className="w-[2px] h-full bg-white/90 group-hover:bg-[#2ce583] transition-colors" />
                    </div>
                  )}
                </div>
              );
            })
          )}

          {/* Crisp Single Playhead Hairline */}
          {duration > 0 && (
            <div
              className="absolute top-0 bottom-0 w-[1.5px] bg-[#ff4d2e] z-40 pointer-events-none"
              style={{ left: `${playheadPct}%` }}
            >
              {activeDrag === 'playhead' && (
                <div className="absolute -bottom-6 left-1/2 -translate-x-1/2 px-1.5 py-0.5 bg-[#ff4d2e] text-white font-mono font-bold text-[10px] whitespace-nowrap shadow-lg tabular-nums">
                  {formatTime(currentTime)}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Inline Inspector Bar (shown only when inspectorPlacement === 'inline', e.g., Audio / Standalone) */}
      {inspectorPlacement === 'inline' && (editorMode === 'range' ? (
        <div className="trim-timeline-properties flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--hw-border)]">
          {/* Compact Start & End Steppers */}
          <div className="trim-timeline-time-fields flex flex-wrap items-center gap-2 text-xs flex-1">
            {/* Start Stepper */}
            <div className="h-8 px-2.5 bg-[#181918] border border-[var(--hw-border)] flex items-center justify-between gap-2 flex-1 min-w-[12.5rem]">
              <span className="text-[10px] font-mono font-bold text-zinc-400 uppercase tracking-wider whitespace-nowrap">Start Time</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => adjustStart(-0.1)}
                  className="w-6 h-6 bg-[#141514] hover:bg-[#232523] border border-[var(--hw-border)] text-zinc-200 flex items-center justify-center cursor-pointer transition-colors"
                  title="Step back 0.1s"
                >
                  <ChevronLeft className="w-3 h-3" />
                </button>
                <span className="font-mono font-bold text-white text-xs px-1 min-w-[3.9rem] text-center tabular-nums">
                  {formatTime(rangeStart)}
                </span>
                <button
                  type="button"
                  onClick={() => adjustStart(0.1)}
                  className="w-6 h-6 bg-[#141514] hover:bg-[#232523] border border-[var(--hw-border)] text-zinc-200 flex items-center justify-center cursor-pointer transition-colors"
                  title="Step forward 0.1s"
                >
                  <ChevronRight className="w-3 h-3" />
                </button>
              </div>
            </div>

            {/* End Stepper */}
            <div className="h-8 px-2.5 bg-[#181918] border border-[var(--hw-border)] flex items-center justify-between gap-2 flex-1 min-w-[12.5rem]">
              <span className="text-[10px] font-mono font-bold text-zinc-400 uppercase tracking-wider whitespace-nowrap">End Time</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => adjustEnd(-0.1)}
                  className="w-6 h-6 bg-[#141514] hover:bg-[#232523] border border-[var(--hw-border)] text-zinc-200 flex items-center justify-center cursor-pointer transition-colors"
                  title="Step back 0.1s"
                >
                  <ChevronLeft className="w-3 h-3" />
                </button>
                <span className="font-mono font-bold text-white text-xs px-1 min-w-[3.9rem] text-center tabular-nums">
                  {formatTime(rangeEnd)}
                </span>
                <button
                  type="button"
                  onClick={() => adjustEnd(0.1)}
                  className="w-6 h-6 bg-[#141514] hover:bg-[#232523] border border-[var(--hw-border)] text-zinc-200 flex items-center justify-center cursor-pointer transition-colors"
                  title="Step forward 0.1s"
                >
                  <ChevronRight className="w-3 h-3" />
                </button>
              </div>
            </div>
          </div>

          {showFadeControls && <div className="trim-timeline-fades !min-w-0 !h-8 !px-2.5 !py-0 !rounded-none bg-[#181918] border border-[var(--hw-border)]">
            <span className="trim-timeline-fades__label">Fade</span>
            <div className="trim-timeline-fades__actions flex items-center gap-1" role="group" aria-label="Audio fade controls">
              <button
                type="button"
                onClick={() => setFadeIn(prev => !prev)}
                aria-pressed={fadeIn}
                aria-label="Fade in, 1.5 seconds"
                className={fadeIn ? 'is-active' : ''}
              >
                <span>In</span>
                <small>1.5s</small>
              </button>
              <button
                type="button"
                onClick={() => setFadeOut(prev => !prev)}
                aria-pressed={fadeOut}
                aria-label="Fade out, 1.5 seconds"
                className={fadeOut ? 'is-active' : ''}
              >
                <span>Out</span>
                <small>1.5s</small>
              </button>
            </div>
          </div>}
        </div>
      ) : (
        /* Multi-Cut Splitter: Single Compact Strip (Mode + Inline Segment Chips) */
        <div className="trim-timeline-properties trim-timeline-properties--multi flex items-center justify-between gap-2 pt-2 border-t border-[var(--hw-border)]">
          <div className="flex items-center gap-1.5 overflow-x-auto min-w-0 py-0.5 flex-1">
            {segments.map((seg, idx) => {
              const isKeep = seg.mode === 'keep';
              const isActive = (compileMode === 'keep-selected' && isKeep) || (compileMode === 'cut-selected' && !isKeep);
              return (
                <div
                  key={seg.id}
                  className={`inline-flex items-center gap-1.5 h-7 px-2 border text-[11px] font-mono shrink-0 transition-colors ${
                    isActive
                      ? 'bg-[#181918] border-emerald-500/45 text-white'
                      : 'bg-[#141514] border-[var(--hw-border)] text-zinc-400 opacity-75'
                  }`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${isActive ? 'bg-emerald-400' : 'bg-rose-500'}`} />
                  <span className="font-bold text-zinc-200">#{idx + 1}</span>
                  <span className="text-zinc-300 tabular-nums">
                    {formatTime(seg.start)}–{formatTime(seg.end)}
                  </span>
                  <button
                    type="button"
                    onClick={() => toggleSegmentMode(idx)}
                    className={`px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer transition-colors ${
                      isActive
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                        : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                    }`}
                  >
                    {isActive ? 'Keep' : 'Cut'}
                  </button>
                  {idx < segments.length - 1 && (
                    <HoldButton
                      size="sm"
                      radius={4}
                      holdTime={400}
                      resetAfter={250}
                      backgroundColor="#1b1c1b"
                      fillColor="#ff4d4d"
                      textColor="#a1a1aa"
                      fillTextColor="#ffffff"
                      icon={<Trash2 className="w-3 h-3" />}
                      doneIcon={<Trash2 className="w-3 h-3" />}
                      doneLabel={null}
                      onHold={() => mergeWithNext(idx)}
                      title="Hold to merge with next segment"
                      aria-label="Merge with next segment"
                      className="!h-5 !w-5 !px-0"
                    >
                      {null}
                    </HoldButton>
                  )}
                </div>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setCompileMode(prev => prev === 'keep-selected' ? 'cut-selected' : 'keep-selected')}
            className="h-7 shrink-0 text-[11px] font-mono font-bold text-zinc-200 hover:text-white cursor-pointer bg-[#181918] hover:bg-[#232523] px-2.5 border border-[var(--hw-border)] transition-colors whitespace-nowrap"
          >
            Mode: {compileMode === 'keep-selected' ? 'Stitch Keep Zones' : 'Stitch Cut Regions'}
          </button>
        </div>
      ))}

    </div>
  );
});

TrimTimeline.displayName = 'TrimTimeline';
