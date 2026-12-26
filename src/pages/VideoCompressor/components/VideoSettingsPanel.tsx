import React from 'react';
import {
  FlipHorizontal,
  FlipVertical,
  RotateCcw,
  RotateCw,
} from 'lucide-react';
import { CompressionPresetSelector } from '../../../components/Common/CompressionPresetSelector';
import type { CompressionPreset } from '../../../utils/batch';
import GlideSelect from '../../../components/GlideSelect';
import ScrubField from '../../../components/ScrubField';
import SquishSwitch from '../../../components/SquishSwitch';
import WarmTooltip, { WarmTooltipGroup } from '../../../components/WarmTooltip';

export type VideoTabId = 'compress' | 'trim' | 'format' | 'audio';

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
  currentMode,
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
  showAdvanced: _showAdvanced,
  setShowAdvanced: _setShowAdvanced,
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
    <WarmTooltipGroup delay={120} warmWindow={400}>
      <div className="ribbon-toolbar-strip">
        {exceedsBrowserProcessingLimit && (
          <div role="alert" className="px-3 py-1 border border-amber-400/30 bg-amber-400/10 text-[11px] font-mono text-amber-200">
            File exceeds browser limit ({browserProcessingLimitLabel})
          </div>
        )}

        {/* ═══ 1. COMPRESS TAB ══════════════════════════════════════════════ */}
        {activeTab === 'compress' && (
          <div className="ribbon-toolbar-row">
            <div className="ribbon-group">
              <span className="ribbon-group__label">Target Platform</span>
              <div className="w-48">
                <GlideSelect
                  value={targetPreset}
                  onChange={(v) => v && setTargetPreset(v as VideoSettingsPanelProps['targetPreset'])}
                  options={[
                    { value: 'general', label: 'General' },
                    { value: 'whatsapp', label: 'WhatsApp (≤16 MB)' },
                    { value: 'discord', label: 'Discord (≤10 MB)' },
                    { value: 'tiktok', label: 'TikTok (≤70 MB)' },
                    { value: 'instagram', label: 'Instagram (≤95 MB)' },
                  ]}
                  surfaceColor="#181918"
                  highlightColor="#242624"
                  accentColor="#ececed"
                  textColor="#ececed"
                  size="sm"
                  radius={0}
                  className="w-full font-mono text-xs"
                />
              </div>
            </div>

            {!createsGif && (
              <>
                <span className="ribbon-divider" />
                <div className="ribbon-group">
                  <span className="ribbon-group__label">Quality Preset</span>
                  <CompressionPresetSelector value={compressionPreset} onChange={applyCompressionPreset} compact />
                </div>
              </>
            )}

            {!createsGif && currentMode !== 'mute' && currentMode !== 'to-audio' && (
              <>
                <span className="ribbon-divider" />
                <WarmTooltip content="Constant Rate Factor controls video quality. Lower values preserve more detail and create larger files." side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                  <div className="ribbon-group ribbon-group--advanced" title="Constant Rate Factor: lower values mean higher quality and larger files">
                    <span className="ribbon-group__label">CRF</span>
                    <div className="w-28">
                      <ScrubField
                        label="CRF"
                        value={crf}
                        min={18}
                        max={38}
                        step={1}
                        size="sm"
                        accent="#b8bcb8"
                        chipColor="#151615"
                        onChange={(v) => setCrf(Math.round(v))}
                        className="w-full font-mono text-xs"
                      />
                    </div>
                  </div>
                </WarmTooltip>
              </>
            )}

            <span className="ribbon-divider" />

            <div className="ribbon-group">
              <span className="ribbon-group__label">Encoder Speed</span>
              <div className="w-36">
                <GlideSelect
                  value={preset}
                  onChange={(v) => v && setPreset(v)}
                  options={[
                    { value: 'ultrafast', label: 'Ultra Fast' },
                    { value: 'superfast', label: 'Super Fast' },
                    { value: 'veryfast', label: 'Very Fast' },
                    { value: 'faster', label: 'Faster' },
                    { value: 'fast', label: 'Fast', tag: 'Std' },
                    { value: 'medium', label: 'Medium', tag: 'Best' },
                    { value: 'slow', label: 'Slow', tag: 'HQ' },
                  ]}
                  surfaceColor="#181918"
                  highlightColor="#242624"
                  accentColor="#ececed"
                  textColor="#ececed"
                  size="sm"
                  radius={0}
                  className="w-full font-mono text-xs"
                />
              </div>
            </div>
          </div>
        )}

        {/* ═══ 2. TRIM & CUT TAB ═════════════════════════════════════════════ */}
        {activeTab === 'trim' && (
          <div className="ribbon-toolbar-row">
            <div className="ribbon-group">
              <span className="ribbon-group__label">Timeline Cutter</span>
              <div className="ribbon-toggle-chip">
                <SquishSwitch
                  checked={enableTrim}
                  onChange={setEnableTrim}
                  ariaLabel="Enable Video Trimmer"
                  width={36}
                  height={18}
                  radius={9}
                  trackColor="#27272a"
                  trackOnColor="#f5f5f5"
                  thumbColor="#71717a"
                  thumbOnColor="#151615"
                />
                <span>Enable Video Trimmer</span>
              </div>
              <span className="text-[11px] font-mono text-zinc-500">
                {enableTrim ? 'Drag handles below video to keep or cut segments' : 'Toggle on to cut or keep timestamp ranges'}
              </span>
            </div>
          </div>
        )}

        {/* ═══ 3. FORMAT & RESOLUTION TAB ════════════════════════════════════ */}
        {activeTab === 'format' && (
          <div className="ribbon-toolbar-row">
            <div className="ribbon-group">
              <span className="ribbon-group__label">Container</span>
              <div className="w-48">
                <GlideSelect
                  value={createsGif ? 'gif' : format}
                  onChange={(v) => v && setFormat(v)}
                  disabled={sourceIsGif}
                  options={[
                    { value: 'mp4', label: 'MP4 (H.264)' },
                    { value: 'webm', label: 'WebM (VP9)' },
                    { value: 'mov', label: 'MOV (QuickTime)' },
                    { value: 'mkv', label: 'MKV (Matroska)' },
                    { value: 'gif', label: 'Animated GIF' },
                  ]}
                  surfaceColor="#181918"
                  highlightColor="#242624"
                  accentColor="#ececed"
                  textColor="#ececed"
                  size="sm"
                  radius={0}
                  className="w-full font-mono text-xs"
                />
              </div>
            </div>

            <span className="ribbon-divider" />

            <div className="ribbon-group">
              <span className="ribbon-group__label">{createsGif ? 'GIF Width' : 'Resolution'}</span>
              <div className="w-48">
                <GlideSelect
                  value={scale}
                  onChange={(v) => v && setScale(v)}
                  options={
                    createsGif
                      ? [
                          { value: 'no-scale', label: '480 px wide', tag: 'Std' },
                          { value: '640:360', label: '640 px wide' },
                          { value: '854:480', label: '854 px wide' },
                          { value: '1280:720', label: '1280 px wide' },
                          { value: '1920:1080', label: '1920 px wide' },
                          { value: 'iw/2:ih/2', label: '50% width' },
                        ]
                      : [
                          { value: 'no-scale', label: 'Original (100%)' },
                          { value: '1920:1080', label: '1080p Full HD' },
                          { value: '1280:720', label: '720p HD' },
                          { value: '854:480', label: '480p SD' },
                          { value: '640:360', label: '360p Low' },
                          { value: 'iw/2:ih/2', label: '50% Half Size' },
                        ]
                  }
                  surfaceColor="#181918"
                  highlightColor="#242624"
                  accentColor="#ececed"
                  textColor="#ececed"
                  size="sm"
                  radius={0}
                  className="w-full font-mono text-xs"
                />
              </div>
            </div>

            {createsGif && (
              <>
                <span className="ribbon-divider" />
                <div className="ribbon-group">
                  <span className="ribbon-group__label">Frame Rate</span>
                  <div className="ribbon-segmented" role="group" aria-label="Frame Rate">
                    {[10, 15, 24, 30].map((fps) => (
                      <button
                        key={fps}
                        type="button"
                        onClick={() => setGifFps(fps)}
                        aria-pressed={gifFps === fps}
                        className={`ribbon-segmented__item ${gifFps === fps ? 'is-active' : ''}`}
                      >
                        {fps} FPS
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {!createsGif && setRotation && setFlipH && setFlipV && (
              <>
                <span className="ribbon-divider" />
                <div className="ribbon-group">
                  <span className="ribbon-group__label">Transform</span>
                  <WarmTooltip content="Rotate 90° Left" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                    <button
                      type="button"
                      onClick={() => setRotation(((rotation + 270) % 360) as 0 | 90 | 180 | 270)}
                      className="ribbon-action-btn"
                      aria-label="Rotate left"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Rotate L</span>
                    </button>
                  </WarmTooltip>
                  <WarmTooltip content="Rotate 90° Right" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                    <button
                      type="button"
                      onClick={() => setRotation(((rotation + 90) % 360) as 0 | 90 | 180 | 270)}
                      className="ribbon-action-btn"
                      aria-label="Rotate right"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                      <span>Rotate R</span>
                    </button>
                  </WarmTooltip>
                  <WarmTooltip content="Flip Horizontally" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                    <button
                      type="button"
                      onClick={() => setFlipH(!flipH)}
                      aria-pressed={flipH}
                      aria-label="Flip horizontally"
                      className={`ribbon-action-btn ${flipH ? 'is-active' : ''}`}
                    >
                      <FlipHorizontal className="w-3.5 h-3.5" />
                      <span>Flip H</span>
                    </button>
                  </WarmTooltip>
                  <WarmTooltip content="Flip Vertically" side="bottom" surfaceColor="#1b1c1b" inkColor="#ececed" size="sm" radius={0}>
                    <button
                      type="button"
                      onClick={() => setFlipV(!flipV)}
                      aria-pressed={flipV}
                      aria-label="Flip vertically"
                      className={`ribbon-action-btn ${flipV ? 'is-active' : ''}`}
                    >
                      <FlipVertical className="w-3.5 h-3.5" />
                      <span>Flip V</span>
                    </button>
                  </WarmTooltip>
                  {(rotation !== 0 || flipH || flipV) && (
                    <button
                      type="button"
                      onClick={() => {
                        setRotation(0);
                        setFlipH(false);
                        setFlipV(false);
                      }}
                      className="ribbon-reset-btn"
                    >
                      {rotation ? `Reset (${rotation}°)` : 'Reset'}
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {/* ═══ 4. AUDIO & METADATA TAB ══════════════════════════════════════ */}
        {activeTab === 'audio' && (
          <div className="ribbon-toolbar-row">
            <div className="ribbon-group">
              <span className="ribbon-group__label">Audio Processing</span>
              <div className="ribbon-toggle-chip">
                <SquishSwitch
                  checked={extractAudio}
                  onChange={setExtractAudio}
                  ariaLabel="Extract Audio Only"
                  width={36}
                  height={18}
                  radius={9}
                  trackColor="#27272a"
                  trackOnColor="#f5f5f5"
                  thumbColor="#71717a"
                  thumbOnColor="#151615"
                />
                <span>Extract Audio Only</span>
              </div>

              <div className={`ribbon-toggle-chip ${extractAudio ? 'opacity-40 pointer-events-none' : ''}`}>
                <SquishSwitch
                  checked={removeAudio}
                  onChange={setRemoveAudio}
                  disabled={extractAudio}
                  ariaLabel="Mute Audio Track"
                  width={36}
                  height={18}
                  radius={9}
                  trackColor="#27272a"
                  trackOnColor="#f5f5f5"
                  thumbColor="#71717a"
                  thumbOnColor="#151615"
                />
                <span>Mute Audio Track</span>
              </div>
            </div>

            <span className="ribbon-divider" />

            <div className="ribbon-group">
              <span className="ribbon-group__label">Privacy</span>
              <div className="ribbon-toggle-chip">
                <SquishSwitch
                  checked={removeMetadata}
                  onChange={setRemoveMetadata}
                  ariaLabel="Strip Metadata"
                  width={36}
                  height={18}
                  radius={9}
                  trackColor="#27272a"
                  trackOnColor="#f5f5f5"
                  thumbColor="#71717a"
                  thumbOnColor="#151615"
                />
                <span>Strip Metadata</span>
              </div>
            </div>

            {extractAudio && (
              <>
                <span className="ribbon-divider" />
                <div className="ribbon-group">
                  <span className="ribbon-group__label">Audio Format</span>
                  <div className="w-36">
                    <GlideSelect
                      value={audioFormat}
                      onChange={(value) => value && setAudioFormat(value as 'mp3' | 'aac' | 'wav')}
                      options={[
                        { value: 'mp3', label: 'MP3', tag: 'Universal' },
                        { value: 'aac', label: 'AAC', tag: 'Fast' },
                        { value: 'wav', label: 'WAV', tag: 'Lossless' },
                      ]}
                      surfaceColor="#181918"
                      highlightColor="#242624"
                      accentColor="#ececed"
                      textColor="#ececed"
                      size="sm"
                      radius={0}
                      className="w-full font-mono text-xs"
                    />
                  </div>
                </div>
              </>
            )}

            {(!removeAudio || extractAudio) && (
              <>
                <span className="ribbon-divider" />
                <div className="ribbon-group">
                  <span className="ribbon-group__label">Bitrate</span>
                  <div className="w-40">
                    <GlideSelect
                      value={audioBitrate}
                      onChange={(v) => v && setAudioBitrate(v as VideoSettingsPanelProps['audioBitrate'])}
                      options={[
                        { value: '320k', label: '320 kbps', tag: 'HQ' },
                        { value: '192k', label: '192 kbps', tag: 'Std' },
                        { value: '128k', label: '128 kbps', tag: 'Small' },
                      ]}
                      surfaceColor="#181918"
                      highlightColor="#242624"
                      accentColor="#ececed"
                      textColor="#ececed"
                      size="sm"
                      radius={0}
                      className="w-full font-mono text-xs"
                    />
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </WarmTooltipGroup>
  );
};
