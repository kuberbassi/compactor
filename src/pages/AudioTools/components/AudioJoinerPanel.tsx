import React from 'react';
import { ArrowDown, ArrowUp, Layers, Trash2 } from 'lucide-react';
import { FileUploader } from '../../../components/Common/FileUploader';
import { formatBytes } from '../../../utils/image';
import { AudioEditorFrame } from './AudioEditorFrame';
import SlideCommit from '../../../components/SlideCommit';

export interface AudioJoinerPanelProps {
  file: File;
  joinFiles: File[];
  setJoinFiles: React.Dispatch<React.SetStateAction<File[]>>;
  onFilesSelected: (files: File[]) => void;
  onRunJoin: () => void;
  onReset: () => void;
  activeTool: string;
  onSelectTool: (toolId: string) => void;
}

export const AudioJoinerPanel: React.FC<AudioJoinerPanelProps> = ({
  file, joinFiles, setJoinFiles, onFilesSelected, onRunJoin, onReset, activeTool, onSelectTool,
}) => {
  const totalSize = joinFiles.reduce((total, track) => total + track.size, 0);
  const sequenceTitle = joinFiles.length === 0
    ? 'Select tracks to start a sequence'
    : joinFiles.length === 1
      ? 'Add one more track'
      : `${joinFiles.length} tracks ready to join`;
  const moveTrack = (index: number, direction: -1 | 1) => {
    const next = [...joinFiles];
    [next[index], next[index + direction]] = [next[index + direction], next[index]];
    setJoinFiles(next);
  };

  return (
    <AudioEditorFrame
      file={file}
      activeTool={activeTool}
      onSelectTool={onSelectTool}
      onChangeFile={onReset}
      className="audio-join-editor"
      controls={
        <section className="ribbon-toolbar-row audio-join-controls">
          <div className="ribbon-group audio-join-controls__heading">
            <span className="ribbon-group__label audio-section-label">Track queue</span>
            <strong className="text-xs font-mono text-white">{joinFiles.length}</strong>
          </div>
          <span className="ribbon-divider" />
          <div className="audio-join-controls__list flex items-center gap-2 overflow-x-auto py-0.5">
            {joinFiles.map((track, index) => (
              <article key={`${track.name}:${track.size}:${track.lastModified}:${index}`} className="flex items-center gap-2 px-2.5 py-1 bg-[#151615] border border-[var(--hw-border)] text-xs font-mono shrink-0">
                <span className="audio-queue-index text-[10px] font-bold px-1.5 py-0.5 bg-white/10 text-white">{index + 1}</span>
                <div className="flex items-center gap-1.5"><strong className="truncate max-w-[140px] text-zinc-200" title={track.name}>{track.name}</strong><small className="text-zinc-500">{formatBytes(track.size)}</small></div>
                <nav className="flex items-center gap-0.5" aria-label={`Reorder ${track.name}`}>
                  <button type="button" className="p-1 text-zinc-400 hover:text-white disabled:opacity-30 cursor-pointer" disabled={index === 0} onClick={() => moveTrack(index, -1)} aria-label="Move up"><ArrowUp className="w-3 h-3" /></button>
                  <button type="button" className="p-1 text-zinc-400 hover:text-white disabled:opacity-30 cursor-pointer" disabled={index === joinFiles.length - 1} onClick={() => moveTrack(index, 1)} aria-label="Move down"><ArrowDown className="w-3 h-3" /></button>
                  <button type="button" className="p-1 text-zinc-400 hover:text-rose-400 cursor-pointer" onClick={() => setJoinFiles(current => current.filter((_, itemIndex) => itemIndex !== index))} aria-label="Remove track"><Trash2 className="w-3 h-3" /></button>
                </nav>
              </article>
            ))}
          </div>
        </section>
      }
      action={
        <SlideCommit
          label={joinFiles.length < 2 ? 'Join tracks' : `Join ${joinFiles.length} tracks`}
          doneLabel="Merging..."
          disabled={joinFiles.length < 2}
          onConfirm={onRunJoin}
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
      <section className="audio-join-preview">
        <div className="audio-preview-heading">
          <div><span>Merge sequence</span><h2>{sequenceTitle}</h2></div>
          <Layers aria-hidden="true" />
        </div>
        <div className="audio-join-summary">
          <article><span>Tracks</span><strong>{joinFiles.length}</strong><small>In playback order</small></article>
          <article><span>Source size</span><strong>{formatBytes(totalSize)}</strong><small>Before joining</small></article>
        </div>
        <FileUploader
          accept="audio/*,.mp3,.wav,.ogg,.m4a,.aac,.flac,.opus"
          multiple
          compact
          label={joinFiles.length ? 'Add another track' : 'Select audio tracks'}
          subLabel="Choose files or drop them here"
          onFilesSelected={onFilesSelected}
          maxSizeMB={150}
        />
      </section>
    </AudioEditorFrame>
  );
};
