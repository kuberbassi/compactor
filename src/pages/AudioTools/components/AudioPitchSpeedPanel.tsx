import type { ReactNode } from 'react';
import { Minus, Plus, RotateCcw, Sliders } from 'lucide-react';
import CometDial from '../../../components/CometDial';
import { CustomAudioPlayer } from '../../../components/Common/CustomAudioPlayer';
import { AudioEditorFrame } from './AudioEditorFrame';
import {
  ToolbarButton,
  ToolbarGroup,
  ToolbarRow,
  ToolbarSeparator,
  ToolbarSliderPopover,
} from '../../../components/toolbar';

const PITCH_PRESETS = [12, 2, 0, -2, -12];
const SPEED_PRESETS = [2.0, 1.5, 1.25, 1.0, 0.75, 0.5];

interface AudioPitchSpeedPanelProps {
  file: File;
  pitchSemitones: number;
  setPitchSemitones: React.Dispatch<React.SetStateAction<number>>;
  speedRatio: number;
  reverbAmount?: number;
  setReverbAmount?: (value: number) => void;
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
  reverbAmount = 0,
  setReverbAmount,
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
  const safePitch = Object.is(pitchSemitones, -0) ? 0 : pitchSemitones;
  const modified = safePitch !== 0 || speedRatio !== 1.0 || reverbAmount > 0;
  const formattedPitch = `${safePitch > 0 ? '+' : ''}${safePitch} st`;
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
        <ToolbarRow className="audio-adjustment-controls w-full" ariaLabel="Pitch and speed controls">
          <ToolbarGroup label="Engine">
            <span className="inline-flex items-center gap-2 font-mono text-xs text-zinc-200 min-w-[11rem]">
              <i
                className={`w-2 h-2 shrink-0 ${modified ? 'bg-[#2ce583] shadow-[0_0_8px_#2ce583]' : 'bg-zinc-600'}`}
                aria-hidden="true"
              />
              <span className="whitespace-nowrap">{modified ? 'Live transform active' : 'Unity bypass'}</span>
            </span>
          </ToolbarGroup>

          <ToolbarSeparator />

          <ToolbarGroup label="Preview">
            <span className="font-mono text-xs text-zinc-400">SoundTouch live · Rubberband export</span>
          </ToolbarGroup>

          <ToolbarSeparator />

          <ToolbarGroup label="FX">
            <ToolbarSliderPopover
              label="Reverb"
              valueLabel={`Reverb ${Math.round(reverbAmount * 100)}%`}
              title="Room Reverb Amount"
              value={Math.round(reverbAmount * 100)}
              min={0}
              max={100}
              step={5}
              suffix="%"
              onChange={v => setReverbAmount?.(Math.max(0, Math.min(1, v / 100)))}
            />
          </ToolbarGroup>

          <ToolbarGroup alignEnd>
            <ToolbarButton
              disabled={!modified || processing}
              aria-label="Reset adjustments"
              icon={<RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />}
              onClick={() => {
                setPitchSemitones(0);
                setSpeedRatio(1);
                setReverbAmount?.(0);
              }}
            >
              Reset
            </ToolbarButton>
          </ToolbarGroup>
        </ToolbarRow>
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
          <article className="bg-[#181918] px-4 py-3 min-h-[5.75rem] flex flex-col justify-between">
            <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">Pitch shift</span>
            <strong className="block mt-1 font-mono text-lg font-bold text-white tabular-nums">{formattedPitch}</strong>
            <small className="block font-mono text-[11px] text-zinc-400 h-[18px] leading-[18px] truncate">
              {safePitch === 0 ? 'Original pitch' : safePitch > 0 ? 'Shifted higher' : 'Shifted lower'}
            </small>
            <small aria-hidden="true" className="block font-mono text-[10px] h-[15px] leading-[15px]">&nbsp;</small>
          </article>

          <article className="bg-[#181918] px-4 py-3 min-h-[5.75rem] flex flex-col justify-between">
            <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">Playback speed</span>
            <strong className="block mt-1 font-mono text-lg font-bold text-white tabular-nums">
              {speedRatio.toFixed(2)}×
            </strong>
            <small className="block font-mono text-[11px] text-zinc-400 h-[18px] leading-[18px] truncate">
              {speedRatio === 1 ? 'Original tempo' : speedRatio > 1 ? 'Accelerated' : 'Half / stretched'}
            </small>
            <small aria-hidden="true" className="block font-mono text-[10px] h-[15px] leading-[15px]">&nbsp;</small>
          </article>

          <article className="bg-[#181918] px-4 py-3 min-h-[5.75rem] flex flex-col justify-between">
            <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">Live key</span>
            <strong className="block mt-1 font-mono text-lg font-bold text-[#2ce583] truncate">
              {liveKeyName ?? (analyzingBpm ? 'Detecting...' : '—')}
            </strong>
            <small className="block font-mono text-[11px] text-zinc-400 h-[18px] leading-[18px] truncate">
              {camelotShift ?? keyMeta}
            </small>
            <small className="block font-mono text-[10px] text-zinc-500 h-[15px] leading-[15px] truncate">
              {baseKey && liveKeyName && safePitch !== 0 ? keyMeta : '\u00A0'}
            </small>
          </article>

          <article className="bg-[#181918] px-4 py-3 min-h-[5.75rem] flex flex-col justify-between">
            <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">Live tempo</span>
            <strong className="block mt-1 font-mono text-lg font-bold text-white tabular-nums">
              {currentBpm ? `${currentBpm} BPM` : analyzingBpm ? 'Detecting...' : '—'}
            </strong>
            <small className="block font-mono text-[11px] text-zinc-400 h-[18px] leading-[18px] truncate">{bpmMeta}</small>
            <small aria-hidden="true" className="block font-mono text-[10px] h-[15px] leading-[15px]">&nbsp;</small>
          </article>
        </div>

        {/* 02 // Real-Time Monitor Player */}
        {previewUrl && (
          <CustomAudioPlayer
            src={previewUrl}
            file={file}
            title={file.name}
            subtitle="Live SoundTouch preview"
            pitchSemitones={pitchSemitones}
            speedRatio={speedRatio}
            reverbAmount={reverbAmount}
            liveKey={liveKeyName}
            liveCamelot={transposedKey?.camelot ?? null}
            liveBpm={currentBpm}
            className="audio-workbench-card"
          />
        )}

        {/* 03 // Dual-Deck DJ Mixer Control Panel directly beneath music player */}
        <section
          className="audio-workbench-card bg-[#181918] border border-[var(--hw-border-strong)]"
          aria-label="DJ mixer pitch and speed console"
        >
          <header className="h-9 px-4 border-b border-[var(--hw-border)] bg-[#141514] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Sliders className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
              <span className="font-mono text-[10px] font-bold tracking-widest uppercase text-zinc-300">
                Mixer Console // Transpose &amp; Tempo
              </span>
            </div>
            <span className="font-mono text-[10px] text-zinc-500 uppercase hidden sm:inline">
              Drag rotary dial or select cue preset
            </span>
          </header>

          <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[var(--hw-border)]">
            {/* Channel 01: Rotary Pitch Dial + Vertical Cue Strip */}
            <div className="flex flex-col">
              <div className="px-4 py-2.5 border-b border-[var(--hw-border)] bg-[#161716] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <i
                    className={`w-1.5 h-1.5 shrink-0 ${pitchSemitones !== 0 ? 'bg-[#2ce583]' : 'bg-zinc-600'}`}
                    aria-hidden="true"
                  />
                  <span className="font-mono text-[10px] tracking-wider uppercase text-zinc-400">
                    CH 01 · Pitch
                  </span>
                  <span className="font-mono text-xs font-bold text-white tabular-nums min-w-[3.4rem]">{formattedPitch}</span>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    aria-label="Lower pitch"
                    disabled={processing || pitchSemitones <= -12}
                    onClick={() => setPitchSemitones(value => Math.max(-12, value - 1))}
                    className="w-6 h-6 flex items-center justify-center border border-[var(--hw-border)] bg-[#141514] text-zinc-300 hover:text-white hover:border-[var(--hw-border-strong)] cursor-pointer disabled:opacity-35"
                  >
                    <Minus className="w-3 h-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label="Raise pitch"
                    disabled={processing || pitchSemitones >= 12}
                    onClick={() => setPitchSemitones(value => Math.min(12, value + 1))}
                    className="w-6 h-6 flex items-center justify-center border border-[var(--hw-border)] bg-[#141514] text-zinc-300 hover:text-white hover:border-[var(--hw-border-strong)] cursor-pointer disabled:opacity-35"
                  >
                    <Plus className="w-3 h-3" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="px-5 py-5 flex items-center justify-between gap-5 flex-1">
                <div className="flex-1 flex flex-col items-center justify-center">
                  <div className="relative p-3 rounded-full bg-[#121312] border border-white/[0.08] shadow-[inset_0_2px_10px_rgba(0,0,0,0.65)]">
                    <span
                      aria-hidden="true"
                      className="absolute top-1.5 left-1/2 -translate-x-1/2 w-1 h-1.5 bg-zinc-500/70 pointer-events-none"
                    />
            <CometDial
                      value={safePitch}
                      min={-12}
                      max={12}
                      step={1}
                      unit=" st"
                      label="Pitch shift in semitones"
                      size={148}
                      sweep={270}
                      thickness={6}
                      accent={safePitch === 0 ? '#ececed' : '#2ce583'}
                      ink="#f4f4f5"
                      disabled={processing}
                      onChange={value => {
                        const rounded = Math.round(value);
                        setPitchSemitones(Object.is(rounded, -0) ? 0 : rounded);
                      }}
                    />
                  </div>
                  <div className="w-36 mt-2.5 flex items-center justify-between font-mono text-[10px] text-zinc-500 tabular-nums">
                    <span>-12 st</span>
                    <span>0</span>
                    <span>+12 st</span>
                  </div>
                </div>

                {/* Vertical Snippet / Cue Strip adjacent to Pitch Dial */}
                <div
                  role="group"
                  aria-label="Pitch presets"
                  className="w-24 shrink-0 self-stretch flex flex-col border border-[var(--hw-border)] bg-[#141514] divide-y divide-[var(--hw-border)]"
                >
                  <span className="px-2.5 py-1 bg-[#111211] font-mono text-[9px] tracking-widest uppercase text-zinc-500 text-center">
                    Semitones
                  </span>
                  {PITCH_PRESETS.map(preset => {
                    const active = pitchSemitones === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        aria-pressed={active}
                        disabled={processing}
                        onClick={() => setPitchSemitones(preset)}
                        className={`flex-1 px-3 py-1.5 flex items-center justify-between font-mono text-xs tabular-nums cursor-pointer transition-colors disabled:opacity-40 ${
                          active
                            ? 'bg-[#ececed] text-[#151615] font-bold'
                            : 'bg-[#181918] text-zinc-300 hover:bg-[#1f211f] hover:text-white'
                        }`}
                      >
                        <span>{preset > 0 ? `+${preset}` : preset}</span>
                        <i
                          aria-hidden="true"
                          className={`w-1.5 ${
                            active ? 'h-3 bg-[#151615]' : 'h-1.5 bg-zinc-700'
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Channel 02: Rotary Speed Dial + Vertical Cue Strip */}
            <div className="flex flex-col">
              <div className="px-4 py-2.5 border-b border-[var(--hw-border)] bg-[#161716] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <i
                    className={`w-1.5 h-1.5 shrink-0 ${Math.abs(speedRatio - 1) >= 0.01 ? 'bg-[#38bdf8]' : 'bg-zinc-600'}`}
                    aria-hidden="true"
                  />
                  <span className="font-mono text-[10px] tracking-wider uppercase text-zinc-400">
                    CH 02 · Tempo
                  </span>
                  <span className="font-mono text-xs font-bold text-white tabular-nums min-w-[3.4rem]">{speedRatio.toFixed(2)}×</span>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    aria-label="Decrease speed"
                    disabled={processing || speedRatio <= 0.5}
                    onClick={() => setSpeedRatio(value => Math.max(0.5, Number((value - 0.05).toFixed(2))))}
                    className="w-6 h-6 flex items-center justify-center border border-[var(--hw-border)] bg-[#141514] text-zinc-300 hover:text-white hover:border-[var(--hw-border-strong)] cursor-pointer disabled:opacity-35"
                  >
                    <Minus className="w-3 h-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label="Increase speed"
                    disabled={processing || speedRatio >= 2}
                    onClick={() => setSpeedRatio(value => Math.min(2, Number((value + 0.05).toFixed(2))))}
                    className="w-6 h-6 flex items-center justify-center border border-[var(--hw-border)] bg-[#141514] text-zinc-300 hover:text-white hover:border-[var(--hw-border-strong)] cursor-pointer disabled:opacity-35"
                  >
                    <Plus className="w-3 h-3" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="px-5 py-5 flex items-center justify-between gap-5 flex-1">
                <div className="flex-1 flex flex-col items-center justify-center">
                  <div className="relative p-3 rounded-full bg-[#121312] border border-white/[0.08] shadow-[inset_0_2px_10px_rgba(0,0,0,0.65)]">
                    <CometDial
                      value={speedRatio}
                      min={0.5}
                      max={2}
                      step={0.05}
                      unit="×"
                      label="Playback speed ratio"
                      size={148}
                      sweep={270}
                      thickness={6}
                      accent={Math.abs(speedRatio - 1) < 0.01 ? '#ececed' : '#38bdf8'}
                      ink="#f4f4f5"
                      disabled={processing}
                      onChange={value => setSpeedRatio(Number(value.toFixed(2)))}
                    />
                  </div>
                  <div className="w-36 mt-2.5 flex items-center justify-between font-mono text-[10px] text-zinc-500 tabular-nums">
                    <span>0.50×</span>
                    <span>1.25×</span>
                    <span>2.00×</span>
                  </div>
                </div>

                {/* Vertical Snippet / Cue Strip adjacent to Speed Dial */}
                <div
                  role="group"
                  aria-label="Speed presets"
                  className="w-24 shrink-0 self-stretch flex flex-col border border-[var(--hw-border)] bg-[#141514] divide-y divide-[var(--hw-border)]"
                >
                  <span className="px-2.5 py-1 bg-[#111211] font-mono text-[9px] tracking-widest uppercase text-zinc-500 text-center">
                    Speed
                  </span>
                  {SPEED_PRESETS.map(preset => {
                    const active = Math.abs(speedRatio - preset) < 0.01;
                    return (
                      <button
                        key={preset}
                        type="button"
                        aria-pressed={active}
                        disabled={processing}
                        onClick={() => setSpeedRatio(preset)}
                        className={`flex-1 px-3 py-1.5 flex items-center justify-between font-mono text-xs tabular-nums cursor-pointer transition-colors disabled:opacity-40 ${
                          active
                            ? 'bg-[#ececed] text-[#151615] font-bold'
                            : 'bg-[#181918] text-zinc-300 hover:bg-[#1f211f] hover:text-white'
                        }`}
                      >
                        <span>{preset}×</span>
                        <i
                          aria-hidden="true"
                          className={`w-1.5 ${
                            active ? 'h-3 bg-[#151615]' : 'h-1.5 bg-zinc-700'
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </section>
      </section>
    </AudioEditorFrame>
  );
}
