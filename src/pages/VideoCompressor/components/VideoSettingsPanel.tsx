import React from 'react';
import {
  FlipHorizontal,
  FlipVertical,
  Gauge,
  RotateCcw,
  RotateCw,
  Scissors,
  Shield,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { CompressionPresetSelector } from '../../../components/Common/CompressionPresetSelector';
import type { CompressionPreset } from '../../../utils/batch';
import GlideSelect from '../../../components/GlideSelect';
import {
  AdaptiveToolbarRow,
  ToolbarButton,
  ToolbarIconButton,
  ToolbarPopover,
  ToolbarSegmented,
  ToolbarSliderPopover,
  ToolbarToggle,
  type AdaptiveToolbarSection,
} from '../../../components/toolbar';
import type { TrimTimelineHandle, TrimTimelineSnapshot } from '../../../components/Common/TrimTimeline';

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
  trimSnapshot?: TrimTimelineSnapshot | null;
  trimTimelineRef?: React.RefObject<TrimTimelineHandle | null>;
  fastCut?: boolean;
  onToggleFastCut?: () => void;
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
  trimSnapshot,
  trimTimelineRef,
  fastCut = false,
  onToggleFastCut,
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
    <div className="w-full flex flex-col gap-1">
      {exceedsBrowserProcessingLimit && (
        <div role="alert" className="px-3 py-1 border border-amber-400/30 bg-amber-400/10 text-[11px] font-mono text-amber-200">
          File exceeds browser limit ({browserProcessingLimitLabel})
        </div>
      )}

        {/* ═══ 1. COMPRESS TAB ══════════════════════════════════════════════ */}
        {activeTab === 'compress' && (
          <AdaptiveToolbarRow
            ariaLabel="Video compress controls"
            overflowTitle="More compress options"
            sections={[
              {
                id: 'target',
                label: 'Target',
                priority: 95,
                minWidth: 215,
                content: (
                  <div className="w-44">
                    <GlideSelect
                      value={targetPreset}
                      ariaLabel="Target platform"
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
                ),
              },
              ...(!createsGif
                ? [
                    {
                      id: 'quality',
                      label: 'Quality',
                      priority: 100,
                      overflowEligible: false,
                      minWidth: 220,
                      content: (
                        <CompressionPresetSelector value={compressionPreset} onChange={applyCompressionPreset} compact />
                      ),
                    } satisfies AdaptiveToolbarSection,
                  ]
                : []),
              ...(!createsGif && currentMode !== 'mute' && currentMode !== 'to-audio'
                ? [
                    {
                      id: 'crf',
                      label: 'Advanced',
                      muted: true,
                      priority: 40,
                      minWidth: 145,
                      content: (
                        <ToolbarSliderPopover
                          label="CRF"
                          valueLabel={`CRF ${crf}`}
                          title="Constant Rate Factor (CRF)"
                          value={crf}
                          min={18}
                          max={38}
                          step={1}
                          icon={<Gauge />}
                          hint="Lower values preserve more detail and produce larger files."
                          tooltip="Constant Rate Factor: lower values mean higher quality and larger files"
                          onChange={(v) => setCrf(Math.round(v))}
                        />
                      ),
                    } satisfies AdaptiveToolbarSection,
                  ]
                : []),
              {
                id: 'encoder',
                label: 'Encoder',
                priority: 55,
                minWidth: 190,
                content: (
                  <div className="w-36">
                    <GlideSelect
                      value={preset}
                      ariaLabel="Encoder speed"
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
                ),
              },
            ]}
          />
        )}

        {/* ═══ 2. TRIM TAB ══════════════════════════════════════════════════ */}
        {activeTab === 'trim' && (
          <AdaptiveToolbarRow
            ariaLabel="Video trim controls"
            overflowTitle="More trim options"
            sections={[
              {
                id: 'trimmer',
                label: 'Trimmer',
                priority: 100,
                overflowEligible: false,
                minWidth: 210,
                content: (
                  <ToolbarToggle
                    checked={enableTrim}
                    onChange={setEnableTrim}
                    label="Enable Video Trimmer"
                    ariaLabel="Enable Video Trimmer"
                    icon={<Scissors className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />}
                  />
                ),
              },
              ...(enableTrim && trimSnapshot && trimTimelineRef?.current
                ? [
                    {
                      id: 'mode',
                      label: 'Mode',
                      priority: 90,
                      minWidth: 195,
                      content: (
                        <ToolbarSegmented
                          ariaLabel="Trim mode"
                          value={trimSnapshot.editorMode}
                          onChange={nextMode => trimTimelineRef.current?.setEditorMode(nextMode)}
                          options={[
                            { value: 'range', label: 'Range' },
                            { value: 'multi', label: `Sections (${trimSnapshot.segments.length})` },
                          ]}
                        />
                      ),
                    } satisfies AdaptiveToolbarSection,
                    {
                      id: 'transitions',
                      label: 'Transitions',
                      priority: 55,
                      minWidth: 145,
                      content: (
                        <ToolbarPopover
                          title="Audio Transitions"
                          triggerLabel={
                            trimSnapshot.fadeIn || trimSnapshot.fadeOut
                              ? `Fades (${[trimSnapshot.fadeIn && 'In', trimSnapshot.fadeOut && 'Out'].filter(Boolean).join('/')})`
                              : 'Fades'
                          }
                          triggerAriaLabel="Video audio fade controls"
                          triggerTooltip="Configure 1.5s audio fade in and fade out"
                          width={240}
                        >
                          <div className="ctb-popover-section">
                            <ToolbarToggle
                              checked={trimSnapshot.fadeIn}
                              onChange={() => trimTimelineRef.current?.toggleFadeIn()}
                              label="Fade In (1.5s)"
                              ariaLabel="Fade in, 1.5 seconds"
                            />
                            <ToolbarToggle
                              checked={trimSnapshot.fadeOut}
                              onChange={() => trimTimelineRef.current?.toggleFadeOut()}
                              label="Fade Out (1.5s)"
                              ariaLabel="Fade out, 1.5 seconds"
                            />
                          </div>
                        </ToolbarPopover>
                      ),
                    } satisfies AdaptiveToolbarSection,
                    ...(onToggleFastCut
                      ? [
                          {
                            id: 'fast-cut',
                            label: 'Cut Mode',
                            priority: 40,
                            minWidth: 195,
                            content: (
                              <ToolbarToggle
                                checked={fastCut}
                                onChange={() => onToggleFastCut()}
                                label="Lossless Fast Cut"
                                ariaLabel="Lossless Fast Cut"
                              />
                            ),
                          } satisfies AdaptiveToolbarSection,
                        ]
                      : []),
                  ]
                : [
                    {
                      id: 'hint',
                      priority: 20,
                      overflowEligible: true,
                      minWidth: 260,
                      content: (
                        <span className="text-[11px] font-mono text-zinc-400 whitespace-nowrap">
                          {enableTrim
                            ? 'Use Range or Multi-Cut Sections in the timeline & side inspector below.'
                            : 'Toggle on to cut, stitch, or trim timestamp ranges.'}
                        </span>
                      ),
                    } satisfies AdaptiveToolbarSection,
                  ]),
            ]}
          />
        )}

        {/* ═══ 3. FORMAT TAB ════════════════════════════════════════════════ */}
        {activeTab === 'format' && (
          <AdaptiveToolbarRow
            ariaLabel="Video format and transform controls"
            overflowTitle="More format options"
            sections={[
              {
                id: 'output',
                label: 'Output',
                priority: 100,
                overflowEligible: false,
                minWidth: 380,
                content: (
                  <>
                    <div className="w-44">
                      <GlideSelect
                        value={createsGif ? 'gif' : format}
                        ariaLabel="Output container"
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
                    <div className="w-44">
                      <GlideSelect
                        value={scale}
                        ariaLabel={createsGif ? 'GIF width' : 'Resolution'}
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
                  </>
                ),
              },
              ...(createsGif
                ? [
                    {
                      id: 'gif-fps',
                      label: 'FPS',
                      priority: 70,
                      minWidth: 165,
                      content: (
                        <ToolbarSegmented
                          ariaLabel="Frame Rate"
                          value={String(gifFps)}
                          onChange={(v) => setGifFps(Number(v))}
                          options={[
                            { value: '10', label: '10' },
                            { value: '15', label: '15' },
                            { value: '24', label: '24' },
                            { value: '30', label: '30' },
                          ]}
                        />
                      ),
                    } satisfies AdaptiveToolbarSection,
                  ]
                : []),
              ...(!createsGif && setRotation && setFlipH && setFlipV
                ? [
                    {
                      id: 'transform',
                      label: 'Transform',
                      priority: 75,
                      minWidth: 200,
                      content: (
                        <>
                          <ToolbarIconButton
                            icon={<RotateCcw />}
                            label="Rotate left"
                            tooltip="Rotate 90° left"
                            onClick={() => setRotation(((rotation + 270) % 360) as 0 | 90 | 180 | 270)}
                          />
                          <ToolbarIconButton
                            icon={<RotateCw />}
                            label="Rotate right"
                            tooltip="Rotate 90° right"
                            onClick={() => setRotation(((rotation + 90) % 360) as 0 | 90 | 180 | 270)}
                          />
                          <ToolbarIconButton
                            icon={<FlipHorizontal />}
                            label="Flip horizontally"
                            tooltip="Flip horizontally"
                            active={flipH}
                            onClick={() => setFlipH(!flipH)}
                          />
                          <ToolbarIconButton
                            icon={<FlipVertical />}
                            label="Flip vertically"
                            tooltip="Flip vertically"
                            active={flipV}
                            onClick={() => setFlipV(!flipV)}
                          />
                          {(rotation !== 0 || flipH || flipV) && (
                            <ToolbarButton
                              onClick={() => {
                                setRotation(0);
                                setFlipH(false);
                                setFlipV(false);
                              }}
                            >
                              {rotation ? `Reset (${rotation}°)` : 'Reset'}
                            </ToolbarButton>
                          )}
                        </>
                      ),
                    } satisfies AdaptiveToolbarSection,
                  ]
                : []),
            ]}
          />
        )}

        {/* ═══ 4. AUDIO TAB ═════════════════════════════════════════════════ */}
        {activeTab === 'audio' && (
          <AdaptiveToolbarRow
            ariaLabel="Video audio and metadata controls"
            overflowTitle="More audio options"
            sections={[
              {
                id: 'audio-actions',
                label: 'Audio Actions',
                priority: 100,
                overflowEligible: false,
                minWidth: 280,
                content: (
                  <>
                    <ToolbarToggle
                      checked={extractAudio}
                      onChange={setExtractAudio}
                      label="Extract Audio"
                      ariaLabel="Extract Audio Only"
                      icon={<Volume2 className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />}
                    />
                    <ToolbarToggle
                      checked={removeAudio}
                      onChange={setRemoveAudio}
                      disabled={extractAudio}
                      label="Mute Audio"
                      ariaLabel="Mute Audio Track"
                      icon={<VolumeX className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />}
                    />
                  </>
                ),
              },
              {
                id: 'privacy',
                label: 'Privacy',
                priority: 65,
                minWidth: 185,
                content: (
                  <ToolbarToggle
                    checked={removeMetadata}
                    onChange={setRemoveMetadata}
                    label="Strip Metadata"
                    ariaLabel="Strip Metadata"
                    icon={<Shield className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />}
                  />
                ),
              },
              ...(extractAudio
                ? [
                    {
                      id: 'audio-format',
                      label: 'Format',
                      priority: 85,
                      minWidth: 170,
                      content: (
                        <div className="w-32">
                          <GlideSelect
                            value={audioFormat}
                            ariaLabel="Audio format"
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
                      ),
                    } satisfies AdaptiveToolbarSection,
                  ]
                : []),
              ...(!removeAudio || extractAudio
                ? [
                    {
                      id: 'bitrate',
                      label: 'Bitrate',
                      priority: 50,
                      minWidth: 180,
                      content: (
                        <div className="w-36">
                          <GlideSelect
                            value={audioBitrate}
                            ariaLabel="Audio bitrate"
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
                      ),
                    } satisfies AdaptiveToolbarSection,
                  ]
                : []),
            ]}
          />
        )}
    </div>
  );
};
