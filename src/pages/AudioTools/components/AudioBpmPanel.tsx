import type { ReactNode } from 'react';
import { Disc, RefreshCw } from 'lucide-react';
import { CustomAudioPlayer } from '../../../components/Common/CustomAudioPlayer';
import type { AudioAnalysisResult } from '../../../utils/audioAnalysis';
import { AudioEditorFrame } from './AudioEditorFrame';

interface AudioBpmPanelProps {
  file: File;
  analyzingBpm: boolean;
  analysisResult: AudioAnalysisResult | null;
  previewUrl: string | null;
  onReset: () => void;
  onReanalyze?: () => void;
  errorBanner?: ReactNode;
  activeTool: string;
  onSelectTool: (toolId: string) => void;
}

export function AudioBpmPanel({
  file,
  analyzingBpm,
  analysisResult,
  previewUrl,
  onReset,
  onReanalyze,
  errorBanner,
  activeTool,
  onSelectTool,
}: AudioBpmPanelProps) {
  const statusLabel = analyzingBpm ? 'Analyzing' : analysisResult ? 'Ready' : 'Waiting';
  const ext = file.name.split('.').pop()?.toUpperCase() || 'AUDIO';
  const sampleRateLabel = analysisResult?.sampleRate
    ? `${(analysisResult.sampleRate / 1000).toFixed(1)} kHz`
    : 'Detecting';

  return (
    <AudioEditorFrame
      file={file}
      activeTool={activeTool}
      onSelectTool={onSelectTool}
      onChangeFile={onReset}
      errorBanner={errorBanner}
      metaText={`${ext} · ${sampleRateLabel}`}
      className="audio-analysis-editor"
      controls={
        <section className="ribbon-toolbar-row audio-analysis-controls" aria-label="Harmonic analysis status">
          <div className="ribbon-group">
            <span className="ribbon-group__label">Status</span>
            <span className="inline-flex items-center gap-1.5 font-mono text-xs text-zinc-100">
              <span
                className={`w-2 h-2 inline-block ${
                  analyzingBpm ? 'bg-[#f5b82e] animate-pulse' : analysisResult ? 'bg-[#2ce583]' : 'bg-zinc-500'
                }`}
                aria-hidden="true"
              />
              <strong>{statusLabel}</strong>
            </span>
          </div>

          <span className="ribbon-divider" />

          <div className="ribbon-group">
            <span className="ribbon-group__label">Sample rate</span>
            <span className="font-mono text-xs text-zinc-200 tabular-nums">{sampleRateLabel}</span>
          </div>

          <span className="ribbon-divider" />

          <div className="ribbon-group">
            <span className="ribbon-group__label">Analyzer</span>
            <span className="font-mono text-xs text-zinc-400">Essentia WASM · 36-bin HPCP</span>
          </div>

          {onReanalyze && (
            <div className="ribbon-group ml-auto">
              <button
                type="button"
                onClick={onReanalyze}
                disabled={analyzingBpm}
                className="ribbon-action-btn"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${analyzingBpm ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>{analyzingBpm ? 'Scanning...' : 'Re-analyze'}</span>
              </button>
            </div>
          )}
        </section>
      }
    >
      <section className="audio-analysis-preview space-y-4">
        {analyzingBpm ? (
          <div className="audio-workbench-card border border-[var(--hw-border)] bg-[#181918] px-6 py-10 flex flex-col items-center justify-center gap-3 text-center">
            <div className="audio-analysis-spinner" aria-hidden="true" />
            <strong className="font-mono text-sm text-white">Detecting Key, Camelot &amp; BPM...</strong>
            <p className="font-mono text-xs text-zinc-400">
              Resampling waveform and computing harmonic pitch class profile
            </p>
          </div>
        ) : analysisResult ? (
          <section
            className="audio-analysis-results grid grid-cols-2 sm:grid-cols-4 gap-px bg-[var(--hw-border)] border border-[var(--hw-border)]"
            aria-label="Key and BPM results"
          >
            <article className="bg-[#181918] px-4 py-4">
              <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">Tempo</span>
              <strong className="block mt-1 font-mono text-2xl font-bold text-white tabular-nums">
                {analysisResult.bpm}
              </strong>
              <small className="font-mono text-[11px] text-zinc-400">BPM</small>
            </article>

            <article className="bg-[#181918] px-4 py-4">
              <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">Musical key</span>
              <strong className="block mt-1 font-mono text-xl font-bold text-white truncate">
                {analysisResult.key}
              </strong>
              <small className="font-mono text-[11px] text-zinc-400">Detected key</small>
            </article>

            <article className="bg-[#181918] px-4 py-4">
              <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">Camelot</span>
              <strong className="block mt-1 font-mono text-2xl font-bold text-[#2ce583] tabular-nums">
                {analysisResult.camelot}
              </strong>
              <small className="font-mono text-[11px] text-zinc-400">Wheel notation</small>
            </article>

            <article className="bg-[#181918] px-4 py-4">
              <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">Scale</span>
              <strong className="block mt-1 font-mono text-xl font-bold text-zinc-100">
                {analysisResult.mode}
              </strong>
              <small className="font-mono text-[11px] text-zinc-400">Harmonic mode</small>
            </article>
          </section>
        ) : (
          <div className="audio-workbench-card border border-[var(--hw-border)] bg-[#181918] px-6 py-8 flex flex-col items-center justify-center gap-2 text-center">
            <Disc className="w-6 h-6 text-zinc-400" aria-hidden="true" />
            <strong className="font-mono text-sm text-zinc-100">Ready to analyze harmonic profile</strong>
            <p className="font-mono text-xs text-zinc-400">Click Re-analyze above to scan key, Camelot notation &amp; tempo.</p>
          </div>
        )}

        {/* Reference Monitor Player always accessible regardless of scan status */}
        {previewUrl && (
          <div className="audio-workbench-card border border-[var(--hw-border)] bg-[#141514] p-3">
            <CustomAudioPlayer
              src={previewUrl}
              file={file}
              title={file.name}
              subtitle={
                analysisResult
                  ? `${analysisResult.bpm} BPM · ${analysisResult.key} (${analysisResult.camelot})`
                  : `${ext} Audio Monitor`
              }
            />
          </div>
        )}
      </section>
    </AudioEditorFrame>
  );
}
