import React from 'react';
import {
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Scissors,
  Trash2,
} from 'lucide-react';
import HoldButton from '../../../components/HoldButton';
import {
  formatTrimTime,
  type TrimTimelineHandle,
  type TrimTimelineSnapshot,
} from '../../../components/Common/TrimTimeline';

interface VideoTrimmerSidebarProps {
  snapshot: TrimTimelineSnapshot;
  duration: number;
  currentTime: number;
  timelineRef: React.RefObject<TrimTimelineHandle | null>;
  onSeek: (time: number) => void;
  fastCut?: boolean;
  onToggleFastCut?: () => void;
  directSaveToDisk?: boolean;
  onToggleDirectSaveToDisk?: () => void;
}

/**
 * Sleek right-side Trimmer Inspector panel (mirrors PDF Editor's Layers drawer)
 * housing section breaks, precision In/Out bounds, and fade options so the full-width
 * timeline stays minimal and unboxed.
 */
export const VideoTrimmerSidebar: React.FC<VideoTrimmerSidebarProps> = ({
  snapshot,
  duration,
  currentTime,
  timelineRef,
  onSeek,
  fastCut = false,
  onToggleFastCut,
  directSaveToDisk = false,
  onToggleDirectSaveToDisk,
}) => {
  const ctrl = timelineRef.current;
  const {
    editorMode,
    rangeStart,
    rangeEnd,
    fadeIn,
    fadeOut,
    segments,
    compileMode,
    selectedLength,
  } = snapshot;
  const keptLength = editorMode === 'range' || compileMode === 'keep-selected'
    ? selectedLength
    : Math.max(0, duration - selectedLength);
  const removedLength = Math.max(0, duration - keptLength);
  const keptPct = duration > 0 ? Math.round((keptLength / duration) * 100) : 100;

  return (
    <aside className="pdf-editor__layers video-trimmer__inspector" aria-label="Trimmer inspector">
      <div className="pdf-editor__layers-header px-3 py-2 border-b border-[var(--hw-border)] flex items-center justify-between gap-2">
        <h3 className="font-mono text-[11px] font-bold uppercase tracking-widest text-zinc-200 flex items-center gap-2 min-w-0">
          <Scissors className="w-3.5 h-3.5 text-white shrink-0" aria-hidden="true" />
          <span>Trimmer</span>
          <span className="px-1.5 py-0.5 text-[10px] bg-[#141514] border border-[var(--hw-border)] text-zinc-300 tabular-nums">
            {keptLength.toFixed(1)}s kept
          </span>
        </h3>
        <button
          type="button"
          onClick={() => ctrl?.resetAll()}
          title="Reset trimmer bounds"
          aria-label="Reset trimmer bounds"
          className="video-trimmer__control-button px-2 font-mono text-[10px] font-semibold bg-[#141514] hover:bg-[#202220] text-zinc-300 hover:text-white border border-[var(--hw-border)] inline-flex items-center gap-1 cursor-pointer shrink-0"
        >
          <RotateCcw className="w-3 h-3" aria-hidden="true" />
          <span>Reset</span>
        </button>
      </div>

      {/* Mode Switch Strip */}
      <div className="video-trimmer__mode-switch px-2.5 py-1.5 border-b border-[var(--hw-border)] bg-[#151615] flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={() => ctrl?.setEditorMode('range')}
          className={`flex-1 h-6 font-mono text-[10px] font-semibold uppercase tracking-wider cursor-pointer border ${
            editorMode === 'range'
              ? 'bg-[#ececed] text-[#151615] border-[#ececed]'
              : 'bg-transparent text-zinc-400 border-[var(--hw-border)] hover:text-white'
          }`}
        >
          Range
        </button>
        <button
          type="button"
          onClick={() => ctrl?.setEditorMode('multi')}
          className={`flex-1 h-6 font-mono text-[10px] font-semibold uppercase tracking-wider cursor-pointer border ${
            editorMode === 'multi'
              ? 'bg-[#ececed] text-[#151615] border-[#ececed]'
              : 'bg-transparent text-zinc-400 border-[var(--hw-border)] hover:text-white'
          }`}
        >
          Sections ({segments.length})
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-2.5 space-y-2.5 min-h-0">
        {editorMode === 'range' ? (
          <>
            {/* Range Bounds & Fine Steppers */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between font-mono text-[10px] font-bold uppercase tracking-wider text-zinc-500 px-0.5">
                <span>Trim Bounds</span>
                <span className="tabular-nums text-zinc-400">{keptPct}% kept · {removedLength.toFixed(1)}s removed</span>
              </div>

              {/* Start Time Row */}
              <div className="p-2 bg-[#141514] border border-[var(--hw-border)] space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-400">In Point</span>
                  <button
                    type="button"
                    onClick={() => ctrl?.markInAtPlayhead()}
                    className="h-5 px-1.5 bg-[#1b1c1b] hover:bg-[#232523] border border-[var(--hw-border)] font-mono text-[10px] font-semibold text-zinc-200 cursor-pointer"
                    title="Set In point at current playhead"
                  >
                    [ Set In
                  </button>
                </div>
                <div className="flex items-center justify-between gap-1">
                  <button
                    type="button"
                    onClick={() => ctrl?.adjustStart(-0.1)}
                    aria-label="Step start time back 0.1 seconds"
                    className="w-6 h-6 bg-[#181918] hover:bg-[#232523] border border-[var(--hw-border)] text-zinc-200 flex items-center justify-center cursor-pointer"
                  >
                    <ChevronLeft className="w-3 h-3" />
                  </button>
                  <span className="font-mono font-bold text-white text-xs tabular-nums">
                    {formatTrimTime(rangeStart)}
                  </span>
                  <button
                    type="button"
                    onClick={() => ctrl?.adjustStart(0.1)}
                    aria-label="Step start time forward 0.1 seconds"
                    className="w-6 h-6 bg-[#181918] hover:bg-[#232523] border border-[var(--hw-border)] text-zinc-200 flex items-center justify-center cursor-pointer"
                  >
                    <ChevronRight className="w-3 h-3" />
                  </button>
                </div>
              </div>

              {/* End Time Row */}
              <div className="p-2 bg-[#141514] border border-[var(--hw-border)] space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-400">Out Point</span>
                  <button
                    type="button"
                    onClick={() => ctrl?.markOutAtPlayhead()}
                    className="h-5 px-1.5 bg-[#1b1c1b] hover:bg-[#232523] border border-[var(--hw-border)] font-mono text-[10px] font-semibold text-zinc-200 cursor-pointer"
                    title="Set Out point at current playhead"
                  >
                    Set Out ]
                  </button>
                </div>
                <div className="flex items-center justify-between gap-1">
                  <button
                    type="button"
                    onClick={() => ctrl?.adjustEnd(-0.1)}
                    aria-label="Step end time back 0.1 seconds"
                    className="w-6 h-6 bg-[#181918] hover:bg-[#232523] border border-[var(--hw-border)] text-zinc-200 flex items-center justify-center cursor-pointer"
                  >
                    <ChevronLeft className="w-3 h-3" />
                  </button>
                  <span className="font-mono font-bold text-white text-xs tabular-nums">
                    {formatTrimTime(rangeEnd)}
                  </span>
                  <button
                    type="button"
                    onClick={() => ctrl?.adjustEnd(0.1)}
                    aria-label="Step end time forward 0.1 seconds"
                    className="w-6 h-6 bg-[#181918] hover:bg-[#232523] border border-[var(--hw-border)] text-zinc-200 flex items-center justify-center cursor-pointer"
                  >
                    <ChevronRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
            </div>

            {/* Extra Audio Fades & Export Mode */}
            <div className="space-y-1.5 pt-1">
              <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-zinc-500 px-0.5">
                Audio Transitions
              </div>
              <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Audio fade controls">
                <button
                  type="button"
                  onClick={() => ctrl?.toggleFadeIn()}
                  aria-pressed={fadeIn}
                  aria-label="Fade in, 1.5 seconds"
                  className={`h-7 px-2 border font-mono text-[10px] font-bold flex items-center justify-between cursor-pointer transition-colors ${
                    fadeIn
                      ? 'bg-[#ececed] text-[#151615] border-[#ececed]'
                      : 'bg-[#141514] text-zinc-300 border-[var(--hw-border)] hover:text-white'
                  }`}
                >
                  <span>Fade In</span>
                  <span className="opacity-70">1.5s</span>
                </button>
                <button
                  type="button"
                  onClick={() => ctrl?.toggleFadeOut()}
                  aria-pressed={fadeOut}
                  aria-label="Fade out, 1.5 seconds"
                  className={`h-7 px-2 border font-mono text-[10px] font-bold flex items-center justify-between cursor-pointer transition-colors ${
                    fadeOut
                      ? 'bg-[#ececed] text-[#151615] border-[#ececed]'
                      : 'bg-[#141514] text-zinc-300 border-[var(--hw-border)] hover:text-white'
                  }`}
                >
                  <span>Fade Out</span>
                  <span className="opacity-70">1.5s</span>
                </button>
              </div>
              {onToggleFastCut && (
                <button
                  type="button"
                  onClick={onToggleFastCut}
                  aria-pressed={fastCut}
                  className={`w-full h-7 px-2 border font-mono text-[10px] font-bold flex items-center justify-between cursor-pointer transition-colors ${
                    fastCut
                      ? 'bg-[#2ce583]/15 text-[#2ce583] border-[#2ce583]/50'
                      : 'bg-[#141514] text-zinc-300 border-[var(--hw-border)] hover:text-white'
                  }`}
                  title="Copy compressed streams without re-encoding when format & dimensions match"
                >
                  <span>Lossless Fast Cut</span>
                  <span className="opacity-80">{fastCut ? 'ON' : 'OFF'}</span>
                </button>
              )}
              {onToggleDirectSaveToDisk && (
                <button
                  type="button"
                  onClick={onToggleDirectSaveToDisk}
                  aria-pressed={directSaveToDisk}
                  className={`w-full h-7 px-2 border font-mono text-[10px] font-bold flex items-center justify-between cursor-pointer transition-colors ${
                    directSaveToDisk
                      ? 'bg-[#2ce583]/15 text-[#2ce583] border-[#2ce583]/50'
                      : 'bg-[#141514] text-zinc-300 border-[var(--hw-border)] hover:text-white'
                  }`}
                  title="Prompt Save dialog and write export directly to disk without buffering in memory"
                >
                  <span>Direct Save (Zero RAM)</span>
                  <span className="opacity-80">{directSaveToDisk ? 'ON' : 'OFF'}</span>
                </button>
              )}
            </div>
          </>
        ) : (
          /* Multi-Cut Section Breaks List */
          <div className="space-y-2">
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => ctrl?.splitAtPlayhead()}
                className="w-full h-7 px-2.5 bg-[#ececed] hover:bg-white text-[#151615] font-mono text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer tabular-nums"
              >
                <Scissors className="w-3 h-3 stroke-[2.25]" aria-hidden="true" />
                <span>Split · {formatTrimTime(currentTime)}</span>
              </button>
              <button
                type="button"
                onClick={() => ctrl?.toggleCompileMode()}
                className="w-full h-7 px-2.5 bg-[#141514] hover:bg-[#1f211f] text-zinc-200 border border-[var(--hw-border)] font-mono text-[10px] font-semibold flex items-center justify-between cursor-pointer"
              >
                <span className="text-zinc-500 uppercase">Compile</span>
                <span>{compileMode === 'keep-selected' ? 'Keep Zones' : 'Cut Regions'}</span>
              </button>
            </div>

            <div className="flex items-center justify-between font-mono text-[10px] font-bold uppercase tracking-wider text-zinc-500 px-0.5 pt-1">
              <span>Section Breaks</span>
              <span className="tabular-nums">{keptLength.toFixed(1)}s kept · {removedLength.toFixed(1)}s removed</span>
            </div>

            <div className="space-y-1">
              {segments.map((seg, idx) => {
                const isKeep = seg.mode === 'keep';
                const isActive = (compileMode === 'keep-selected' && isKeep) || (compileMode === 'cut-selected' && !isKeep);
                return (
                  <div
                    key={seg.id}
                    onClick={() => onSeek(seg.start)}
                    className={`pdf-editor__layer-item p-2 border flex items-center justify-between gap-2 text-xs cursor-pointer transition-colors ${
                      isActive
                        ? 'bg-[#181918] border-[#2ce583]/45 text-white'
                        : 'bg-[#141514] border-[var(--hw-border)] text-zinc-400 opacity-75'
                    }`}
                    title="Click to jump playhead to section start"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 font-mono text-[11px]">
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${isActive ? 'bg-[#2ce583]' : 'bg-rose-500'}`} />
                        <span className="font-bold text-zinc-200">#{idx + 1}</span>
                        <span className="text-zinc-400 tabular-nums truncate">
                          {formatTrimTime(seg.start)}–{formatTrimTime(seg.end)}
                        </span>
                      </div>
                      <div className="font-mono text-[10px] text-zinc-500 pl-3 tabular-nums">
                        {(seg.end - seg.start).toFixed(1)}s duration
                      </div>
                    </div>

                    <div
                      className="flex items-center gap-1 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => ctrl?.toggleSegmentMode(idx)}
                        className={`h-6 px-1.5 font-mono text-[10px] font-bold uppercase cursor-pointer border ${
                          isKeep
                            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                            : 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                        }`}
                      >
                        {isKeep ? 'Keep' : 'Cut'}
                      </button>
                      {idx < segments.length - 1 && (
                        <HoldButton
                          size="sm"
                          radius={0}
                          holdTime={350}
                          resetAfter={220}
                          backgroundColor="#151615"
                          fillColor="#ff4d2e"
                          textColor="#a1a1aa"
                          fillTextColor="#ffffff"
                          icon={<Trash2 className="w-3 h-3" />}
                          doneIcon={<Trash2 className="w-3 h-3" />}
                          doneLabel={null}
                          onHold={() => ctrl?.mergeWithNext(idx)}
                          title="Hold to merge with next section"
                          aria-label="Merge with next section"
                          className="!h-6 !w-6 !px-0 border border-[var(--hw-border)]"
                        >
                          {null}
                        </HoldButton>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div className="px-3 py-2 border-t border-[var(--hw-border)] bg-[#141514] font-mono text-[10px] text-zinc-400 flex items-center justify-between gap-2 shrink-0 tabular-nums">
        <span>Playhead {formatTrimTime(currentTime)}</span>
        <span>Source {formatTrimTime(duration)}</span>
      </div>
    </aside>
  );
};
