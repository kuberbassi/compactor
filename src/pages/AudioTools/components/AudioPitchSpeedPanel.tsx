import React from 'react';
import { Minus, Plus, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { CustomAudioPlayer } from '../../../components/Common/CustomAudioPlayer';
import { CAMELOT_MAP } from '../../../utils/audioAnalysis';
import { formatBytes } from '../../../utils/image';
import { AudioEditorFrame } from './AudioEditorFrame';
import SlideCommit from '../../../components/SlideCommit';
import ScrubField from '../../../components/ScrubField';

export interface AudioPitchSpeedPanelProps {
  file: File;
  pitchSemitones: number;
  setPitchSemitones: (st: number | ((prev: number) => number)) => void;
  speedRatio: number;
  setSpeedRatio: (ratio: number | ((prev: number) => number)) => void;
  analyzingBpm: boolean;
  transposedKey: { root: string; mode: string; camelot?: string; baseCamelot?: string | null };
  currentBpm: number | null;
  baseKey?: string | null;
  baseBpm?: number | null;
  previewUrl: string | null;
  onReset: () => void;
  onRunProcess: () => void;
  activeTool: string;
  onSelectTool: (toolId: string) => void;
}

export const AudioPitchSpeedPanel: React.FC<AudioPitchSpeedPanelProps> = ({
  file, pitchSemitones, setPitchSemitones, speedRatio, setSpeedRatio, analyzingBpm,
  transposedKey, currentBpm, baseKey = null, baseBpm = null, previewUrl, onReset, onRunProcess, activeTool, onSelectTool,
}) => {
  const pitchLabel = `${pitchSemitones > 0 ? '+' : ''}${pitchSemitones} st`;
  const speedLabel = `${speedRatio.toFixed(2)}×`;
  const formattedMode = transposedKey.mode.charAt(0).toUpperCase() + transposedKey.mode.slice(1).toLowerCase();
  const liveKeyFull = `${transposedKey.root} ${formattedMode}`;
  const liveCamelot = transposedKey.camelot || CAMELOT_MAP[liveKeyFull] || null;
  const baseCamelot = transposedKey.baseCamelot || (baseKey ? CAMELOT_MAP[baseKey] || null : null);

  const keyTransitionDetail = analyzingBpm
    ? 'Analyzing key…'
    : baseKey && pitchSemitones !== 0
    ? `${baseKey} → ${liveKeyFull}`
    : `${transposedKey.root} ${transposedKey.mode}`;

  const bpmTransitionDetail = currentBpm
    ? baseBpm && Math.abs(speedRatio - 1) >= 0.01
      ? `${baseBpm} → ${currentBpm} BPM`
      : `${currentBpm} BPM`
    : analyzingBpm
    ? 'Analyzing BPM…'
    : 'Tempo preview';

  const camelotTransitionDetail = analyzingBpm
    ? 'Detecting tonality…'
    : baseCamelot && liveCamelot && pitchSemitones !== 0
    ? `Camelot ${baseCamelot} → ${liveCamelot}`
    : liveCamelot
    ? `Camelot ${liveCamelot}`
    : 'Harmonic notation';

  return (
    <AudioEditorFrame
      file={file}
      activeTool={activeTool}
      onSelectTool={onSelectTool}
      onChangeFile={onReset}
      className="audio-pitch-editor"
      controls={
        <div className="ribbon-toolbar-row audio-adjustment-controls">
          <section className="ribbon-group">
            <div className="audio-stepper flex items-center gap-1">
              <button type="button" className="ribbon-icon-btn" onClick={() => setPitchSemitones(value => Math.max(-12, value - 1))} aria-label="Lower pitch"><Minus className="w-3.5 h-3.5" /></button>
              <ScrubField
                label="Pitch"
                suffix="st"
                value={pitchSemitones}
                min={-12}
                max={12}
                step={1}
                size="sm"
                accent="#ececed"
                chipColor="#151615"
                onChange={v => setPitchSemitones(Math.round(v))}
                className="font-mono text-xs"
              />
              <button type="button" className="ribbon-icon-btn" onClick={() => setPitchSemitones(value => Math.min(12, value + 1))} aria-label="Raise pitch"><Plus className="w-3.5 h-3.5" /></button>
            </div>
            <div className="audio-choice-row flex items-center gap-1">
              {[-12, -2, 0, 2, 12].map(value => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setPitchSemitones(value)}
                  aria-pressed={pitchSemitones === value}
                  className={`h-7 px-2 text-[11px] font-mono border cursor-pointer ${
                    pitchSemitones === value ? 'bg-white text-zinc-950 border-white font-bold' : 'bg-[#151615] text-zinc-400 border-[var(--hw-border)] hover:text-white'
                  }`}
                >
                  {value > 0 ? `+${value}` : value}
                </button>
              ))}
            </div>
          </section>

          <span className="ribbon-divider" />

          <section className="ribbon-group">
            <div className="audio-stepper flex items-center gap-1">
              <button type="button" className="ribbon-icon-btn" onClick={() => setSpeedRatio(value => Math.max(0.5, Math.round((value - .05) * 100) / 100))} aria-label="Slow down"><Minus className="w-3.5 h-3.5" /></button>
              <ScrubField
                label="Speed"
                suffix="×"
                value={speedRatio}
                min={0.5}
                max={2}
                step={0.05}
                size="sm"
                accent="#ececed"
                chipColor="#151615"
                onChange={v => setSpeedRatio(Number(v.toFixed(2)))}
                className="font-mono text-xs"
              />
              <button type="button" className="ribbon-icon-btn" onClick={() => setSpeedRatio(value => Math.min(2, Math.round((value + .05) * 100) / 100))} aria-label="Speed up"><Plus className="w-3.5 h-3.5" /></button>
            </div>
            <div className="audio-choice-row flex items-center gap-1">
              {[.5, .75, 1, 1.25, 1.5, 2].map(value => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setSpeedRatio(value)}
                  aria-pressed={Math.abs(speedRatio - value) < .01}
                  className={`h-7 px-2 text-[11px] font-mono border cursor-pointer ${
                    Math.abs(speedRatio - value) < .01 ? 'bg-white text-zinc-950 border-white font-bold' : 'bg-[#151615] text-zinc-400 border-[var(--hw-border)] hover:text-white'
                  }`}
                >
                  {value}×
                </button>
              ))}
            </div>
          </section>

          <span className="ribbon-divider" />

          <button type="button" className="ribbon-action-btn audio-reset-adjustments" onClick={() => { setPitchSemitones(0); setSpeedRatio(1); }}><RotateCcw className="w-3.5 h-3.5" /> Reset adjustments</button>
        </div>
      }
      action={
        <SlideCommit
          label="Apply changes"
          doneLabel="Applying..."
          onConfirm={onRunProcess}
          trackColor="#141514"
          handleColor="#ececed"
          successColor="#2ce583"
          width={210}
          height={36}
          radius={0}
          className="font-mono text-xs shrink-0"
        />
      }
    >
      <section className="audio-pitch-preview">
        <div className="audio-preview-heading">
          <div><span>Live settings</span><h2>Preview the transformed track</h2></div>
          <SlidersHorizontal aria-hidden="true" />
        </div>
        <div className="audio-transform-summary">
          <article><span>Pitch</span><strong>{pitchLabel}</strong><small>{keyTransitionDetail}</small></article>
          <article><span>Speed</span><strong>{speedLabel}</strong><small>{bpmTransitionDetail}</small></article>
          <article><span>Live key</span><strong>{analyzingBpm ? 'Analyzing…' : liveKeyFull}</strong><small>{camelotTransitionDetail}</small></article>
          <article><span>Live tempo</span><strong>{currentBpm ? `${currentBpm} BPM` : analyzingBpm ? 'Analyzing…' : '—'}</strong><small>{baseBpm ? `Source ${baseBpm} BPM` : 'Real-time BPM'}</small></article>
        </div>
        {previewUrl ? (
          <CustomAudioPlayer
            className="audio-preview-player"
            src={previewUrl}
            file={file}
            title={file.name}
            subtitle={`${pitchLabel} · ${speedLabel} speed · ${formatBytes(file.size)}`}
            pitchSemitones={pitchSemitones}
            speedRatio={speedRatio}
            liveKey={analyzingBpm ? null : liveKeyFull}
            liveCamelot={analyzingBpm ? null : liveCamelot}
            liveBpm={currentBpm}
          />
        ) : null}
      </section>
    </AudioEditorFrame>
  );
};

