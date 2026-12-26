import { useEffect, useRef, useState, type ReactNode } from 'react';
import { GripVertical, Layers, Pause, Play, Plus, Trash2, Upload } from 'lucide-react';
import HoldButton from '../../../components/HoldButton';
import { formatBytes } from '../../../utils/image';
import { AudioEditorFrame } from './AudioEditorFrame';
import {
  ToolbarButton,
  ToolbarGroup,
  ToolbarRow,
  ToolbarSeparator,
} from '../../../components/toolbar';

interface AudioJoinerPanelProps {
  file: File;
  joinFiles: File[];
  setJoinFiles: React.Dispatch<React.SetStateAction<File[]>>;
  crossfade?: number;
  setCrossfade?: (value: number) => void;
  volumes?: Map<File, number>;
  setVolumes?: React.Dispatch<React.SetStateAction<Map<File, number>>>;
  onFilesSelected: (files: File[]) => void;
  onRunJoin: () => void;
  onReset: () => void;
  errorBanner?: ReactNode;
  activeTool: string;
  onSelectTool: (toolId: string) => void;
  processing?: boolean;
  progress?: number;
  statusText?: string;
}

export function AudioJoinerPanel({
  file,
  joinFiles,
  setJoinFiles,
  crossfade = 0,
  setCrossfade,
  volumes,
  setVolumes,
  onFilesSelected,
  onRunJoin,
  onReset,
  errorBanner,
  activeTool,
  onSelectTool,
  processing = false,
  progress = 0,
  statusText = '',
}: AudioJoinerPanelProps) {
  const totalBytes = joinFiles.reduce((sum, item) => sum + item.size, 0);
  const canJoin = joinFiles.length >= 2;
  const addInputRef = useRef<HTMLInputElement>(null);
  const auditionAudioRef = useRef<HTMLAudioElement | null>(null);
  const auditionUrlRef = useRef<string | null>(null);
  const [playingTrack, setPlayingTrack] = useState<File | null>(null);
  const [isDragOver, setIsDragOver] = useState<boolean>(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropTargetIndex, setDropTargetIndex] = useState<number | null>(null);
  const [totalDuration, setTotalDuration] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    const loadDuration = (track: File) => new Promise<number>(resolve => {
      const url = URL.createObjectURL(track);
      const audio = document.createElement('audio');
      const finish = (value: number) => { audio.removeAttribute('src'); URL.revokeObjectURL(url); resolve(value); };
      audio.onloadedmetadata = () => finish(Number.isFinite(audio.duration) ? audio.duration : 0);
      audio.onerror = () => finish(0);
      audio.preload = 'metadata';
      audio.src = url;
    });
    setTotalDuration(null);
    void Promise.all(joinFiles.map(loadDuration)).then(durations => {
      if (!cancelled) setTotalDuration(Math.max(0, durations.reduce((sum, value) => sum + value, 0) - crossfade * Math.max(0, durations.length - 1)));
    });
    return () => { cancelled = true; };
  }, [joinFiles, crossfade]);

  const stopAudition = () => {
    if (auditionAudioRef.current) {
      auditionAudioRef.current.onended = null;
      auditionAudioRef.current.pause();
      auditionAudioRef.current.src = '';
      auditionAudioRef.current.load();
      auditionAudioRef.current = null;
    }
    if (auditionUrlRef.current) {
      URL.revokeObjectURL(auditionUrlRef.current);
      auditionUrlRef.current = null;
    }
    setPlayingTrack(null);
  };

  useEffect(() => () => stopAudition(), []);

  const toggleAuditionTrack = (track: File) => {
    if (playingTrack === track) {
      stopAudition();
      return;
    }
    stopAudition();
    const url = URL.createObjectURL(track);
    auditionUrlRef.current = url;
    const audio = new Audio(url);
    audio.volume = Math.min(1, volumes?.get(track) ?? 1);
    audio.onended = () => stopAudition();
    audio.play().catch(() => stopAudition());
    auditionAudioRef.current = audio;
    setPlayingTrack(track);
  };

  const reorderTrack = (fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0 || fromIndex >= joinFiles.length || toIndex >= joinFiles.length) {
      return;
    }
    setJoinFiles(prev => {
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
  };

  const reverseOrder = () => {
    setJoinFiles(prev => [...prev].reverse());
  };

  const removeTrack = (index: number) => {
    stopAudition();
    setJoinFiles(prev => prev.filter((_, itemIndex) => itemIndex !== index));
  };

  return (
    <AudioEditorFrame
      file={joinFiles[0] ?? file}
      activeTool={activeTool}
      onSelectTool={onSelectTool}
      onChangeFile={onReset}
      errorBanner={errorBanner}
      metaText={`${joinFiles.length} track${joinFiles.length === 1 ? '' : 's'} · ${formatBytes(totalBytes)} · ${totalDuration === null ? 'Calculating duration' : `${Math.floor(totalDuration / 60)}:${String(Math.floor(totalDuration % 60)).padStart(2, '0')}`} → WAV`}
      className="audio-join-editor"
      controls={
        <ToolbarRow className="audio-join-controls" ariaLabel="Track sequence controls">
          <ToolbarGroup label="Crossfade">
            <input
              type="number"
              aria-label="Crossfade seconds"
              min={0}
              max={10}
              step={0.5}
              value={crossfade}
              onChange={event => setCrossfade?.(Math.max(0, Math.min(10, Number(event.target.value))))}
              className="h-8 w-14 bg-[#151615] border border-[var(--hw-border)] px-2 font-mono text-xs text-zinc-100 rounded-[2px]"
            />
            <span className="font-mono text-[11px] text-zinc-400">s</span>
          </ToolbarGroup>

          <ToolbarSeparator />

          <ToolbarGroup label="Queue">
            <span className="font-mono text-xs text-zinc-100 tabular-nums">
              {joinFiles.length} {joinFiles.length === 1 ? 'track' : 'tracks'}
            </span>
          </ToolbarGroup>

          <ToolbarSeparator />

          <ToolbarGroup label="Output">
            <span className="font-mono text-xs text-zinc-200">Seamless PCM WAV</span>
          </ToolbarGroup>

          <ToolbarSeparator />

          <ToolbarGroup label="Sequence">
            <ToolbarButton
              onClick={reverseOrder}
              disabled={joinFiles.length < 2 || processing}
              tooltip="Reverse merge track order"
            >
              Reverse order
            </ToolbarButton>
          </ToolbarGroup>

          <ToolbarGroup alignEnd>
            <ToolbarButton
              onClick={() => addInputRef.current?.click()}
              disabled={processing}
              icon={<Plus className="w-3.5 h-3.5" aria-hidden="true" />}
            >
              <span>Add tracks</span>
            </ToolbarButton>
          </ToolbarGroup>
        </ToolbarRow>
      }
      action={{
        label: joinFiles.length < 2 ? 'Join tracks' : `Join ${joinFiles.length} tracks`,
        onClick: onRunJoin,
        processing,
        progress,
        processingLabel: 'ffmpeg',
        processingDetail: statusText || 'Stitching audio...',
      }}
    >
      {/* 01 // Telemetry Ledger */}
      <div className="audio-ledger-grid grid grid-cols-2 sm:grid-cols-4 gap-px bg-[var(--hw-border)] border border-[var(--hw-border)]">
        <div className="bg-[#181918] px-3.5 py-2.5">
          <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">Tracks queued</span>
          <strong className="font-mono text-sm text-zinc-100 tabular-nums">{joinFiles.length}</strong>
        </div>
        <div className="bg-[#181918] px-3.5 py-2.5">
          <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">Combined size</span>
          <strong className="font-mono text-sm text-zinc-100 tabular-nums">{formatBytes(totalBytes)}</strong>
        </div>
        <div className="bg-[#181918] px-3.5 py-2.5">
          <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">Export format</span>
          <strong className="font-mono text-sm text-zinc-100">WAV Stitch</strong>
        </div>
        <div className="bg-[#181918] px-3.5 py-2.5">
          <span className="block font-mono text-[10px] tracking-wider text-zinc-500 uppercase">Pipeline state</span>
          <strong className={`font-mono text-sm ${canJoin ? 'text-[#2ce583]' : 'text-[#f5b82e]'}`}>
            {canJoin ? 'Ready to merge' : 'Need 2+ tracks'}
          </strong>
        </div>
      </div>

      {/* 02 // Ordered Hardware Sequence List */}
      <section className="audio-workbench-card border border-[var(--hw-border)] bg-[#181918]" aria-label="Queued audio tracks">
        <header className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-[var(--hw-border)] bg-[#141514]">
          <div className="flex items-center gap-2">
            <Layers className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
            <span className="font-mono text-[11px] font-semibold tracking-wider text-zinc-300 uppercase">
              Playback &amp; stitch sequence
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden sm:inline font-mono text-[11px] text-zinc-500">Top-to-bottom sequential join</span>
            <HoldButton
              size="sm"
              radius={0}
              holdTime={400}
              resetAfter={240}
              backgroundColor="#181918"
              fillColor="#ff4d4d"
              textColor="#a1a1aa"
              fillTextColor="#ffffff"
              icon={<Trash2 className="w-3 h-3" aria-hidden="true" />}
              doneIcon={<Trash2 className="w-3 h-3" aria-hidden="true" />}
              doneLabel="Cleared"
              disabled={processing}
              onHold={() => {
                stopAudition();
                setJoinFiles([]);
                onReset();
              }}
              aria-label="Clear all audio tracks"
              title="Hold to clear all"
              className="!h-6 !px-2 text-[10px] font-mono font-semibold border border-[var(--hw-border)] shrink-0"
            >
              Clear all
            </HoldButton>
          </div>
        </header>

        <div className="divide-y divide-[var(--hw-border)] max-h-[300px] overflow-y-auto">
          {joinFiles.map((track, index) => {
            const ext = track.name.split('.').pop()?.toUpperCase() || 'AUDIO';
            const trackKey = `${track.name}-${track.size}-${track.lastModified}`;
            const isPlaying = playingTrack === track;
            const isDraggingThis = dragIndex === index;
            const isDropTarget = dropTargetIndex === index && dragIndex !== null && dragIndex !== index;
            return (
              <article
                key={trackKey}
                draggable={!processing}
                onDragStart={(e) => {
                  setDragIndex(index);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', String(index));
                }}
                onDragOver={(e) => {
                  if (dragIndex === null) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (dropTargetIndex !== index) setDropTargetIndex(index);
                }}
                onDragLeave={() => {
                  if (dropTargetIndex === index) setDropTargetIndex(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const raw = e.dataTransfer.getData('text/plain');
                  const sourceIdx = dragIndex ?? (raw ? Number(raw) : -1);
                  if (Number.isInteger(sourceIdx) && sourceIdx >= 0) {
                    reorderTrack(sourceIdx, index);
                  }
                  setDragIndex(null);
                  setDropTargetIndex(null);
                }}
                onDragEnd={() => {
                  setDragIndex(null);
                  setDropTargetIndex(null);
                }}
                className={`audio-join-row flex items-center justify-between gap-3 px-4 py-2.5 bg-[#181918] hover:bg-[#1e201e] transition-colors ${
                  isDraggingThis ? 'opacity-50' : ''
                } ${isDropTarget ? 'outline-1 outline-dashed outline-[#ececed]' : ''}`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className="text-zinc-500 hover:text-zinc-200 cursor-grab active:cursor-grabbing shrink-0"
                    title="Drag to reorder track"
                    aria-hidden="true"
                  >
                    <GripVertical className="w-3.5 h-3.5" />
                  </span>
                  <span className="inline-flex items-center justify-center w-6 h-6 bg-[#141514] border border-[var(--hw-border)] font-mono text-[11px] text-zinc-300 tabular-nums shrink-0">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <button
                    type="button"
                    onClick={() => toggleAuditionTrack(track)}
                    aria-label={isPlaying ? `Pause ${track.name}` : `Preview ${track.name}`}
                    className={`w-7 h-7 flex items-center justify-center border shrink-0 cursor-pointer transition-colors ${
                      isPlaying
                        ? 'bg-[#ececed] text-[#151615] border-[#ececed]'
                        : 'bg-[#141514] text-zinc-300 hover:text-white border-[var(--hw-border)]'
                    }`}
                  >
                    {isPlaying ? <Pause className="w-3 h-3 fill-current" /> : <Play className="w-3 h-3 fill-current ml-0.5" />}
                  </button>
                  <div className="min-w-0">
                    <strong className="block text-xs font-mono text-zinc-100 truncate" title={track.name}>
                      {track.name}
                    </strong>
                    <small className="block font-mono text-[11px] text-zinc-400">
                      {ext} · {formatBytes(track.size)}
                    </small>
                  </div>
                </div>

                <nav className="flex items-center gap-1.5 shrink-0" aria-label={`Remove ${track.name}`}>
                  <label className="font-mono text-xs text-zinc-300">Volume <input aria-label={`Volume for ${track.name}`} type="range" min="0" max="100" value={Math.round((volumes?.get(track) ?? 1) * 100)} onChange={event => { const value = Number(event.target.value) / 100; setVolumes?.(previous => new Map(previous).set(track, value)); if (playingTrack === track && auditionAudioRef.current) auditionAudioRef.current.volume = value; }} /></label>
                  <HoldButton
                    holdTime={550}
                    onHold={() => removeTrack(index)}
                    size="sm"
                    radius={0}
                    backgroundColor="#1a1416"
                    fillColor="#7f1d1d"
                    textColor="#fda4af"
                    fillTextColor="#ffffff"
                    doneLabel="Removed"
                    aria-label={`Hold to remove ${track.name}`}
                    className="!h-7 !px-2 border border-rose-500/30 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </HoldButton>
                </nav>
              </article>
            );
          })}
        </div>
      </section>

      {/* 03 // Compact Full-Width Studio Track Adder */}
      <section
        onDragOver={e => {
          e.preventDefault();
          setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={e => {
          e.preventDefault();
          setIsDragOver(false);
          const dropped = Array.from(e.dataTransfer.files || []);
          if (dropped.length > 0) onFilesSelected(dropped);
        }}
        className={`audio-append-box border border-dashed px-5 py-4 flex flex-col sm:flex-row items-center justify-between gap-4 transition-colors ${
          isDragOver
            ? 'border-[#ececed] bg-[#1e201e]'
            : 'border-[var(--hw-border-strong)] bg-[#141514] hover:border-zinc-500'
        }`}
      >
        <input
          ref={addInputRef}
          type="file"
          accept="audio/*,.mp3,.wav,.ogg,.m4a,.aac,.flac,.opus"
          multiple
          className="hidden"
          onChange={e => {
            const picked = Array.from(e.target.files || []);
            if (picked.length > 0) onFilesSelected(picked);
            e.target.value = '';
          }}
        />
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-9 h-9 border border-[var(--hw-border)] bg-[#181918] flex items-center justify-center text-zinc-300 shrink-0">
            <Upload className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <strong className="block font-mono text-xs sm:text-sm font-semibold text-white">
              Append more tracks to stitch order
            </strong>
            <span className="block font-mono text-[11px] text-zinc-400">
              Drag &amp; drop MP3, WAV, AAC, FLAC, M4A, or OPUS files
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => addInputRef.current?.click()}
          disabled={processing}
          className="h-8 px-4 bg-[#ececed] hover:bg-white text-[#151615] font-mono text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-40"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Choose files</span>
        </button>
      </section>
    </AudioEditorFrame>
  );
}
