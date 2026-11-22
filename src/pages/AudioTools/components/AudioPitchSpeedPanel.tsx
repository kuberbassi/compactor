import type { ReactNode } from 'react';
import { Minus, Plus, RotateCcw } from 'lucide-react';
import { CustomAudioPlayer } from '../../../components/Common/CustomAudioPlayer';
import { AudioEditorFrame } from './AudioEditorFrame';

const PITCH_PRESETS = [-12, -2, 0, 2, 12];
const SPEED_PRESETS = [0.5, 0.75, 1.0, 1.25, 1.5, 2.0];

interface AudioPitchSpeedPanelProps {
  file: File;
  pitchSemitones: number;
  setPitchSemitones: React.Dispatch<React.SetStateAction<number>>;
  speedRatio: number;
  setSpeedRatio: React.Dispatch<React.SetStateAction<number>>;
  analyzingBpm: boolean;
  transposedKey: { root: string; mode: string; camelot?: string; baseCamelot?: string | null } | null;
  currentBpm: number | null;
  baseKey: string | null;
  baseBpm: number | null;
  previewUrl: string | null;
  onReset: () => void;
  onRunProcess: () => void;
  errorBanner?: ReactNode;
  activeTool: string;
  onSelectTool: (toolId: string) => void;
  processing?: boolean;
  progress?: number;
  statusText?: string;
}

export function AudioPitchSpeedPanel({
  file,
  pitchSemitones,
  setPitchSemitones,
  speedRatio,
  setSpeedRatio,
  analyzingBpm,
  transposedKey,
  currentBpm,
  baseKey,
  baseBpm,
  previewUrl,
  onReset,
  onRunProcess,
  errorBanner,
  activeTool,
  onSelectTool,
  processing = false,
  progress = 0,
  statusText = '',
}: AudioPitchSpeedPanelProps) {
  const modified = pitchSemitones !== 0 || speedRatio !== 1.0;
  const formattedPitch = `${pitchSemitones > 0 ? '+' : ''}${pitchSemitones} st`;
  const formatScaleMode = (mode: string) => (mode ? `${mode.charAt(0).toUpperCase()}${mode.slice(1).toLowerCase()}` : '');
  const liveKeyName = transposedKey ? `${transposedKey.root} ${formatScaleMode(transposedKey.mode)}` : null;
  const camelotShift =
    transposedKey?.baseCamelot && transposedKey.camelot && transposedKey.baseCamelot !== transposedKey.camelot
      ? `Camelot ${transposedKey.baseCamelot} → ${transposedKey.camelot}`
      : transposedKey?.camelot
        ? `Camelot ${transposedKey.camelot}`
        : null;
  const keyMeta =
    baseKey && liveKeyName && pitchSemitones !== 0
      ? `${baseKey} → ${liveKeyName}`
      : camelotShift ?? 'Detected from file';
  const bpmMeta =
    baseBpm && currentBpm && baseBpm !== currentBpm
      ? `${baseBpm} → ${currentBpm} BPM`
      : baseBpm
        ? 'Original tempo'
        : 'Scanning tempo';

  const summaryMeta = [
    pitchSemitones !== 0 ? formattedPitch : null,
    speedRatio !== 1.0 ? `${speedRatio.toFixed(2)}×` : null,
  ]
    .filter(Boolean)
    .join(' · ') || 'Original key & speed';

  return (
    <AudioEditorFrame
      file={file}
      activeTool={activeTool}
      onSelectTool={onSelectTool}
      onChangeFile={onReset}
      errorBanner={errorBanner}
      metaText={`${summaryMeta} → WAV`}
      className="audio-pitch-editor"
      controls={
        <section className="ribbon-toolbar-row audio-adjustment-controls" aria-label="Pitch and speed controls">
          {/* Pitch Control Group */}
          <div className="ribbon-group">
            <span className="ribbon-group__label">Pitch ({formattedPitch})</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Lower pitch"
                disabled={processing}
                onClick={() => setPitchSemitones(value => Math.max(-12, value - 1))}
                className="w-7 h-7 flex items-center justify-center border border-[var(--hw-border)] bg-[#181918] text-zinc-200 hover:text-white hover:border-[var(--hw-border-strong)] cursor-pointer disabled:opacity-40"
              >
                <Minus className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <input
                aria-label="Pitch shift in semitones"
                type="range"
                min={-12}
                max={12}
                step={1}
                disabled={processing}
                value={pitchSemitones}
                onChange={event => setPitchSemitones(parseInt(event.target.value, 10))}
                className="w-20 sm:w-24 accent-[#ececed] cursor-pointer"
              />
              <button
                type="button"
                aria-label="Raise pitch"
                disabled={processing}
                onClick={() => setPitchSemitones(value => Math.min(12, value + 1))}
                className="w-7 h-7 flex items-center justify-center border border-[var(--hw-border)] bg-[#181918] text-zinc-200 hover:text-white hover:border-[var(--hw-border-strong)] cursor-pointer disabled:opacity-40"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <div className="hidden lg:flex items-center gap-px bg-[var(--hw-border)] border border-[var(--hw-border)] ml-1">
                {PITCH_PRESETS.map(preset => (
                  <button
                    key={preset}
                    type="button"
                    aria-pressed={pitchSemitones === preset}
                    disabled={processing}
                    onClick={() => setPitchSemitones(preset)}
                    className={`px-2 h-7 font-mono text-[11px] cursor-pointer transition-colors ${
                      pitchSemitones === preset
                        ? 'bg-[#ececed] text-[#151615] font-bold'
                        : 'bg-[#181918] text-zinc-400 hover:text-white'
                    }`}
                  >
                    {preset > 0 ? `+${preset}` : preset}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <span className="ribbon-divider" />

          {/* Speed Control Group */}
          <div className="ribbon-group">
            <span className="ribbon-group__label">Speed ({speedRatio.toFixed(2)}×)</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Decrease speed"
                disabled={processing}
                onClick={() => setSpeedRatio(value => Math.max(0.5, Number((value - 0.05).toFixed(2))))}
                className="w-7 h-7 flex items-center justify-center border border-[var(--hw-border)] bg-[#181918] text-zinc-200 hover:text-white hover:border-[var(--hw-border-strong)] cursor-pointer disabled:opacity-40"
              >
                <Minus className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <input
                aria-label="Playback speed ratio"
                type="range"
                min={0.5}
                max={2}
                step={0.05}
                disabled={processing}
                value={speedRatio}
                onChange={event => setSpeedRatio(parseFloat(event.target.value))}
                className="w-20 sm:w-24 accent-[#ececed] cursor-pointer"
              />
              <button
                type="button"
                aria-label="Increase speed"
                disabled={processing}
                onClick={() => setSpeedRatio(value => Math.min(2, Number((value + 0.05).toFixed(2))))}
                className="w-7 h-7 flex items-center justify-center border border-[var(--hw-border)] bg-[#181918] text-zinc-200 hover:text-white hover:border-[var(--hw-border-strong)] cursor-pointer disabled:opacity-40"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <div className="flex items-center gap-px bg-[var(--hw-border)] border border-[var(--hw-border)] ml-1">
                {SPEED_PRESETS.map(preset => (
                  <button
                    key={preset}
                    type="button"
                    aria-pressed={Math.abs(speedRatio - preset) < 0.01}
                    disabled={processing}
                    onClick={() => setSpeedRatio(preset)}
                    className={`px-1.5 h-7 font-mono text-[11px] cursor-pointer transition-colors ${
                      Math.abs(speedRatio - preset) < 0.01
                        ? 'bg-[#ececed] text-[#151615] font-bold'
                        : 'bg-[#181918] text-zinc-400 hover:text-white'
                    }`}
                  >
                    {preset}×
                  </button>
                ))}
              </div>
            </div>
          </div>

          <span className="ribbon-divider" />

          {/* Reset Action */}
          <div className="ribbon-group">
            <button
              type="button"
              disabled={!modified || processing}
              aria-label="Reset adjustments"
              onClick={() => {
                setPitchSemitones(0);
                setSpeedRatio(1);
              }}
              className="ribbon-action-btn"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" /> Reset
            </button>
          </div>
        </section>
      }
      action={{
        label: 'Apply changes',
        onClick: onRunProcess,
        processing,
        progress,
        processingLabel: 'rubberband',
        processingDetail: statusText || 'Rendering shift...',
      }}
    >
      {/* 01 // Real-Time Transposition & Tempo Telemetry Ledger */}
      <section className="audio-pitch-preview space-y-4">
        <div
          className="audio-transform-summary grid grid-cols-2 sm:grid-cols-4 gap-px bg-[var(--hw-border)] border border-[var(--hw-border)]"
          aria-label="Live audio transformation summary"
        >
          <article className="bg-[#181918] px-4 py-3.5">
            <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">Pitch shift</span>
            <strong className="block mt-1 font-mono text-lg font-bold text-white tabular-nums">{formattedPitch}</strong>
            <small className="font-mono text-[11px] text-zinc-400">
              {pitchSemitones === 0 ? 'Original pitch' : pitchSemitones > 0 ? 'Shifted higher' : 'Shifted lower'}
            </small>
          </article>

          <article className="bg-[#181918] px-4 py-3.5">
            <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">Playback speed</span>
            <strong className="block mt-1 font-mono text-lg font-bold text-white tabular-nums">
              {speedRatio.toFixed(2)}×
            </strong>
            <small className="font-mono text-[11px] text-zinc-400">
              {speedRatio === 1 ? 'Original tempo' : speedRatio > 1 ? 'Accelerated' : 'Half / stretched'}
            </small>
          </article>

          <article className="bg-[#181918] px-4 py-3.5">
            <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">Live key</span>
            <strong className="block mt-1 font-mono text-lg font-bold text-[#2ce583] truncate">
              {liveKeyName ?? (analyzingBpm ? 'Detecting...' : '—')}
            </strong>
            <small className="block font-mono text-[11px] text-zinc-400 truncate">
              {camelotShift ?? keyMeta}
            </small>
            {baseKey && liveKeyName && pitchSemitones !== 0 && (
              <small className="block font-mono text-[10px] text-zinc-500 truncate">{keyMeta}</small>
            )}
          </article>

          <article className="bg-[#181918] px-4 py-3.5">
            <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">Live tempo</span>
            <strong className="block mt-1 font-mono text-lg font-bold text-white tabular-nums">
              {currentBpm ? `${currentBpm} BPM` : analyzingBpm ? 'Detecting...' : '—'}
            </strong>
            <small className="font-mono text-[11px] text-zinc-400">{bpmMeta}</small>
          </article>
        </div>

        {/* 02 // Real-Time Monitor Player */}
        {previewUrl && (
          <div className="audio-workbench-card border border-[var(--hw-border)] bg-[#141514] p-3">
            <CustomAudioPlayer
              src={previewUrl}
              file={file}
              title={file.name}
              subtitle="Live SoundTouch preview"
              pitchSemitones={pitchSemitones}
              speedRatio={speedRatio}
              liveKey={liveKeyName}
              liveCamelot={transposedKey?.camelot ?? null}
              liveBpm={currentBpm}
            />
          </div>
        )}
      </section>
    </AudioEditorFrame>
  );
}
