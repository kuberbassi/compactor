import React from 'react';
import {
  Sliders,
  Sparkles,
} from 'lucide-react';
import { Switch } from '../../../components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../components/ui/select';
import { CompressionPresetSelector } from '../../../components/Common/CompressionPresetSelector';
import type { CompressionPreset } from '../../../utils/batch';
import GlideSelect from '../../../components/GlideSelect';
import JellyRadio from '../../../components/JellyRadio';
import ScrubField from '../../../components/ScrubField';

export type VideoTabId = 'compress' | 'trim' | 'format' | 'audio';

const PRESET_LABELS: Record<string, string> = {
  ultrafast: 'Ultra Fast (Lowest CPU)',
  superfast: 'Super Fast',
  veryfast: 'Very Fast',
  faster: 'Faster',
  fast: 'Fast (Standard)',
  medium: 'Medium (Best Compression)',
  slow: 'Slow (Max Quality)',
};

const SCALE_LABELS: Record<string, string> = {
  'no-scale': 'Original Resolution (100%)',
  'original': 'Original Resolution (100%)',
  '1920:1080': '1080p Full HD (1920 × 1080)',
  '1280:720': '720p HD (1280 × 720)',
  '854:480': '480p SD (854 × 480)',
  '640:360': '360p Low (640 × 360)',
  'iw/2:ih/2': '50% Half Dimensions',
};

const GIF_SCALE_LABELS: Record<string, string> = {
  'no-scale': '480 px wide (Recommended)',
  'original': '480 px wide (Recommended)',
  '1920:1080': '1920 px wide (Very large file)',
  '1280:720': '1280 px wide',
  '854:480': '854 px wide',
  '640:360': '640 px wide',
  'iw/2:ih/2': '50% width',
};

const AUDIO_BITRATE_LABELS: Record<string, string> = {
  '320k': '320 kbps (High Fidelity)',
  '192k': '192 kbps (Standard)',
  '128k': '128 kbps (Compact)',
};

export interface VideoSettingsPanelProps {
  activeTab: VideoTabId;
  file: File;
  mode: string;
  currentMode: string;
  sourceIsGif: boolean;
  createsGif: boolean;
  videoDuration: number;
  enableTrim: boolean;
  setEnableTrim: (val: boolean) => void;
  compressionPreset: CompressionPreset;
  applyCompressionPreset: (val: CompressionPreset) => void;
  removeMetadata: boolean;
  setRemoveMetadata: (val: boolean) => void;
  audioFormat: 'mp3' | 'aac' | 'wav';
  setAudioFormat: (val: 'mp3' | 'aac' | 'wav') => void;
  audioBitrate: '192k' | '128k' | '320k';
  setAudioBitrate: (val: '192k' | '128k' | '320k') => void;
  gifFps: number;
  setGifFps: (val: number) => void;
  scale: string;
  setScale: (val: string) => void;
  format: string;
  setFormat: (val: string) => void;
  targetPreset: 'general' | 'whatsapp' | 'discord' | 'tiktok' | 'instagram';
  setTargetPreset: (val: 'general' | 'whatsapp' | 'discord' | 'tiktok' | 'instagram') => void;
  crf: number;
  setCrf: (val: number) => void;
  showAdvanced: boolean;
  setShowAdvanced: (val: boolean) => void;
  preset: string;
  setPreset: (val: string) => void;
  removeAudio: boolean;
  setRemoveAudio: (val: boolean) => void;
  extractAudio: boolean;
  setExtractAudio: (val: boolean) => void;
  rotation?: 0 | 90 | 180 | 270;
  setRotation?: (val: 0 | 90 | 180 | 270) => void;
  flipH?: boolean;
  setFlipH?: (val: boolean) => void;
  flipV?: boolean;
  setFlipV?: (val: boolean) => void;
  exceedsBrowserProcessingLimit: boolean;
  browserProcessingLimitLabel: string;
}

export const VideoSettingsPanel: React.FC<VideoSettingsPanelProps> = ({
  activeTab,
  file: _file,
  mode: _mode,
  currentMode: _currentMode,
  sourceIsGif,
  createsGif,
  videoDuration: _videoDuration,
  enableTrim,
  setEnableTrim,
  compressionPreset,
  applyCompressionPreset,
  removeMetadata,
  setRemoveMetadata,
  audioFormat,
  setAudioFormat,
  audioBitrate,
  setAudioBitrate,
  gifFps,
  setGifFps,
  scale,
  setScale,
  format,
  setFormat,
  targetPreset,
  setTargetPreset,
  crf,
  setCrf,
  showAdvanced,
  setShowAdvanced,
  preset,
  setPreset,
  removeAudio,
  setRemoveAudio,
  extractAudio,
  setExtractAudio,
  rotation = 0,
  setRotation,
  flipH = false,
  setFlipH,
  flipV = false,
  setFlipV,
  exceedsBrowserProcessingLimit,
  browserProcessingLimitLabel,
}) => {
  return (
    <div className="space-y-4">
      {exceedsBrowserProcessingLimit && (
        <div role="alert" className="rounded-2xl border border-amber-400/25 bg-amber-400/[0.08] p-3.5 text-xs leading-relaxed text-amber-100">
          <span className="block font-bold">File is too large for safe browser encoding</span>
          <span className="mt-1 block text-amber-100/75">This file can be previewed, but FFmpeg needs several in-memory copies while exporting. Limit for this browser: {browserProcessingLimitLabel}.</span>
        </div>
      )}
      {/* ═══ 1. COMPRESS TAB ══════════════════════════════════════════════ */}
      {activeTab === 'compress' && (
        <div className="space-y-4">
          {/* Target Preset Selector */}
          <div className="space-y-1.5">
            <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider block">
              Target Preset
            </label>
            <GlideSelect
              value={targetPreset}
              onChange={(v) => v && setTargetPreset(v as any)}
              options={[
                { value: 'general', label: 'Standard Quality' },
                { value: 'whatsapp', label: 'WhatsApp (≤16 MB)' },
                { value: 'discord', label: 'Discord (≤10 MB)' },
                { value: 'tiktok', label: 'TikTok (≤70 MB)' },
                { value: 'instagram', label: 'Instagram (≤95 MB)' },
              ]}
              surfaceColor="#181918"
              highlightColor="#242624"
              accentColor="#ececed"
              textColor="#ececed"
              size="md"
              radius={0}
              className="w-full font-mono text-xs"
            />
          </div>

          {/* Quality Preset Selector */}
          {!createsGif && (
            <div className="space-y-1.5">
              <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider block">
                Quality Preset
              </label>
              <CompressionPresetSelector value={compressionPreset} onChange={applyCompressionPreset} compact />
            </div>
          )}

          <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/20 bg-emerald-500/[0.06] px-3 py-2.5">
            <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-300" />
            <div>
              <span className="block text-xs font-bold text-zinc-200">Reliable FFmpeg encoding</span>
              <span className="mt-0.5 block text-[10px] leading-relaxed text-zinc-400">Re-encodes the complete file with synchronized video and audio timestamps.</span>
            </div>
          </div>

          {/* Advanced Encoding Controls Accordion */}
          <div className="border border-white/10 rounded-2xl p-3.5 bg-white/5 space-y-3">
            <button
              type="button"
              onClick={() => setShowAdvanced(!showAdvanced)}
              className="w-full flex items-center justify-between text-xs font-bold text-zinc-300 hover:text-white cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Sliders className="w-3.5 h-3.5 text-zinc-400" />
                <span>Advanced Tuning</span>
              </span>
              <span className="text-[10px] text-zinc-400 font-mono">{showAdvanced ? '▲ Close' : '▼ Open'}</span>
            </button>

            {showAdvanced && (
              <div className="space-y-3.5 pt-3 border-t border-white/10">
                <>
                    <div className="space-y-1.5">
                      <div className="flex justify-between text-xs">
                        <span className="text-zinc-400">CRF Rate Factor:</span>
                        <span className="font-mono text-zinc-200 font-bold">{crf} ({crf <= 23 ? 'HQ' : crf <= 28 ? 'Balanced' : 'Small'})</span>
                      </div>
                      <ScrubField
                        label="CRF"
                        value={crf}
                        min={18}
                        max={38}
                        step={1}
                        size="sm"
                        accent="#2ce583"
                        chipColor="#151615"
                        onChange={(v) => setCrf(Math.round(v))}
                        className="w-full font-mono text-xs"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider block">Encoder Speed Preset</label>
                      <GlideSelect
                        value={preset}
                        onChange={(v) => v && setPreset(v)}
                        options={[
                          { value: 'ultrafast', label: 'Ultra Fast', tag: 'Lowest CPU' },
                          { value: 'superfast', label: 'Super Fast' },
                          { value: 'veryfast', label: 'Very Fast' },
                          { value: 'faster', label: 'Faster' },
                          { value: 'fast', label: 'Fast', tag: 'Standard' },
                          { value: 'medium', label: 'Medium', tag: 'Best ratio' },
                          { value: 'slow', label: 'Slow', tag: 'Max quality' },
                        ]}
                        surfaceColor="#181918"
                        highlightColor="#242624"
                        accentColor="#ececed"
                        textColor="#ececed"
                        size="md"
                        radius={0}
                        className="w-full font-mono text-xs"
                      />
                    </div>
                </>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ═══ 2. TRIM & CUT TAB ═════════════════════════════════════════════ */}
      {activeTab === 'trim' && (
        <div className="space-y-5">
          <div className="video-trim-toggle flex items-center justify-between gap-5 p-4 bg-white/5 border border-white/10 rounded-xl">
            <div className="min-w-0 pr-2">
              <span className="text-xs font-bold text-zinc-200 block">Enable Video Trimmer</span>
              <span className="text-[10px] leading-relaxed text-zinc-400 block mt-1">Show the timeline and choose the exact range to keep.</span>
            </div>
            <Switch className="shrink-0" checked={enableTrim} onCheckedChange={setEnableTrim} />
          </div>

        </div>
      )}

      {/* ═══ 3. FORMAT & RESOLUTION TAB ════════════════════════════════════ */}
      {activeTab === 'format' && (
        <div className="space-y-4">
          {/* Target Container Format */}
          <div className="space-y-1.5">
            <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider block">Output Format</label>
            <GlideSelect
              value={createsGif ? 'gif' : format}
              onChange={(v) => v && setFormat(v)}
              disabled={sourceIsGif}
              options={[
                { value: 'mp4', label: 'MP4 (H.264 Universal)' },
                { value: 'webm', label: 'WebM (VP9 Open)' },
                { value: 'mov', label: 'MOV (QuickTime)' },
                { value: 'mkv', label: 'MKV (Matroska)' },
                { value: 'gif', label: 'Animated GIF' },
              ]}
              surfaceColor="#181918"
              highlightColor="#242624"
              accentColor="#ececed"
              textColor="#ececed"
              size="md"
              radius={0}
              className="w-full font-mono text-xs"
            />
          </div>

          {createsGif && (
            <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/[0.06] px-3 py-2 text-[10px] leading-relaxed text-emerald-200/80">
              GIF export uses the selected trim range, removes audio, and loops continuously.
            </div>
          )}

          {/* Resolution Scaling */}
          <div className="space-y-1.5">
            <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider block">
              {createsGif ? 'GIF Width' : 'Resolution / Scale'}
            </label>
            <GlideSelect
              value={scale}
              onChange={(v) => v && setScale(v)}
              options={
                createsGif
                  ? [
                      { value: 'no-scale', label: '480 px wide', tag: 'Recommended' },
                      { value: '640:360', label: '640 px wide' },
                      { value: '854:480', label: '854 px wide' },
                      { value: '1280:720', label: '1280 px wide' },
                      { value: '1920:1080', label: '1920 px wide', tag: 'Large' },
                      { value: 'iw/2:ih/2', label: '50% width' },
                    ]
                  : [
                      { value: 'no-scale', label: 'Original Resolution (100%)' },
                      { value: '1920:1080', label: '1080p Full HD', tag: '1920×1080' },
                      { value: '1280:720', label: '720p HD', tag: '1280×720' },
                      { value: '854:480', label: '480p SD', tag: '854×480' },
                      { value: '640:360', label: '360p Low', tag: '640×360' },
                      { value: 'iw/2:ih/2', label: '50% Half Dimensions' },
                    ]
              }
              surfaceColor="#181918"
              highlightColor="#242624"
              accentColor="#ececed"
              textColor="#ececed"
              size="md"
              radius={0}
              className="w-full font-mono text-xs"
            />
          </div>

          {/* If GIF is selected */}
          {createsGif && (
            <div className="p-3.5 bg-white/5 border border-white/10 rounded-2xl space-y-2">
              <span className="text-xs font-bold text-zinc-200 block">GIF Frame Rate</span>
              <div className="grid grid-cols-4 gap-1.5">
                {[10, 15, 24, 30].map((fps) => (
                  <button
                    key={fps}
                    type="button"
                    onClick={() => setGifFps(fps)}
                    aria-pressed={gifFps === fps}
                    className={`video-gif-fps h-8 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                      gifFps === fps
                        ? 'bg-white text-zinc-950 border-white font-bold'
                        : 'bg-zinc-900/60 border-white/10 text-zinc-400 hover:text-white'
                    }`}
                  >
                    {fps} FPS
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Rotate & Flip (Video) */}
          {!createsGif && setRotation && setFlipH && setFlipV && (
            <div className="space-y-2.5 pt-2 border-t border-white/10">
              <div className="space-y-1.5">
                <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider block">Rotate</span>
                <JellyRadio
                  items={[
                    { value: '0', label: '0°' },
                    { value: '90', label: '90°' },
                    { value: '180', label: '180°' },
                    { value: '270', label: '270°' },
                  ]}
                  value={String(rotation)}
                  onChange={(val) => setRotation(Number(val) as 0 | 90 | 180 | 270)}
                  chipColor="#151615"
                  activeColor="#ececed"
                  textColor="#8e908f"
                  activeTextColor="#151615"
                  size="sm"
                  radius={0}
                  className="font-mono text-xs w-full"
                />
              </div>
              <div className="space-y-1.5">
                <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider block">Mirror / Flip</span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setFlipH(!flipH)}
                    aria-pressed={flipH}
                    className={`h-8 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                      flipH
                        ? 'bg-white text-zinc-950 border-white font-bold'
                        : 'bg-zinc-900/60 border-white/10 text-zinc-400 hover:text-white'
                    }`}
                  >
                    Flip Horizontal
                  </button>
                  <button
                    type="button"
                    onClick={() => setFlipV(!flipV)}
                    aria-pressed={flipV}
                    className={`h-8 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                      flipV
                        ? 'bg-white text-zinc-950 border-white font-bold'
                        : 'bg-zinc-900/60 border-white/10 text-zinc-400 hover:text-white'
                    }`}
                  >
                    Flip Vertical
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ═══ 4. AUDIO & METADATA TAB ══════════════════════════════════════ */}
      {activeTab === 'audio' && (
        <div className="space-y-4">
          <div className={`flex items-center justify-between gap-4 p-3.5 border rounded-2xl transition-colors ${extractAudio ? 'bg-emerald-500/10 border-emerald-500/35' : 'bg-white/5 border-white/10'}`}>
            <div className="min-w-0">
              <span className="text-xs font-bold text-zinc-200 block">Extract Audio Only</span>
              <span className="text-[10px] text-zinc-400 block mt-0.5">Only audio will download; no video file.</span>
            </div>
            <Switch className="shrink-0" checked={extractAudio} onCheckedChange={setExtractAudio} />
          </div>

          <div className={`flex items-center justify-between p-3.5 border border-white/10 rounded-2xl transition-opacity ${extractAudio ? 'bg-white/[0.025] opacity-40' : 'bg-white/5'}`} aria-disabled={extractAudio}>
            <div>
              <span className="text-xs font-bold text-zinc-200 block">Mute Audio Track</span>
              <span className="text-[10px] text-zinc-400 block">Strip all sound for silent video</span>
            </div>
            <Switch checked={removeAudio} onCheckedChange={setRemoveAudio} disabled={extractAudio} />
          </div>

          <div className="flex items-center justify-between p-3.5 bg-white/5 border border-white/10 rounded-2xl">
            <div>
              <span className="text-xs font-bold text-zinc-200 block">Strip Private Metadata</span>
              <span className="text-[10px] text-zinc-400 block">Remove camera, GPS location, and author tags</span>
            </div>
            <Switch checked={removeMetadata} onCheckedChange={setRemoveMetadata} />
          </div>

          {extractAudio && (
            <div className="space-y-1.5 p-3.5 bg-zinc-950/60 border border-white/10 rounded-2xl">
              <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider block">Audio Format</label>
              <GlideSelect
                value={audioFormat}
                onChange={(value) => value && setAudioFormat(value as 'mp3' | 'aac' | 'wav')}
                options={[
                  { value: 'mp3', label: 'MP3', tag: 'Universal' },
                  { value: 'aac', label: 'AAC', tag: 'Efficient' },
                  { value: 'wav', label: 'WAV', tag: 'Lossless' },
                ]}
                surfaceColor="#181918"
                highlightColor="#242624"
                accentColor="#ececed"
                textColor="#ececed"
                size="md"
                radius={0}
                className="w-full font-mono text-xs"
              />
            </div>
          )}

          {!removeAudio && (
            <div className="space-y-1.5 p-3.5 bg-zinc-950/60 border border-white/10 rounded-2xl">
              <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider block">{extractAudio ? 'Export Bitrate' : 'Video Audio Bitrate'}</label>
              <GlideSelect
                value={audioBitrate}
                onChange={(v) => v && setAudioBitrate(v as any)}
                options={[
                  { value: '320k', label: '320 kbps', tag: 'High Fidelity' },
                  { value: '192k', label: '192 kbps', tag: 'Standard' },
                  { value: '128k', label: '128 kbps', tag: 'Compact' },
                ]}
                surfaceColor="#181918"
                highlightColor="#242624"
                accentColor="#ececed"
                textColor="#ececed"
                size="md"
                radius={0}
                className="w-full font-mono text-xs"
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
};
