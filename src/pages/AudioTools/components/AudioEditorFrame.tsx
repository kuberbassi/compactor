import type { ReactNode } from 'react';
import SlideCommit from '../../../components/SlideCommit';
import { AudioModeNav } from './AudioModeNav';

interface AudioEditorFrameProps {
  file: File;
  activeTool: string;
  onSelectTool: (toolId: string) => void;
  onChangeFile: () => void;
  children: ReactNode;
  controls: ReactNode;
  dock?: ReactNode;
  errorBanner?: ReactNode;
  metaText?: string;
  action?: {
    label: string;
    onClick: () => void;
    disabled?: boolean;
    processing?: boolean;
    progress?: number;
    processingLabel?: string;
    processingDetail?: string;
  };
  className?: string;
}

/**
 * Shared architectural shell across Audio ribbon tabs (`Compress`, `Join`,
 * `Key & BPM`, `Pitch & Speed`): top horizontal ribbon toolbar shelf,
 * full-height obsidian center stage, and pinned bottom action strip.
 */
export function AudioEditorFrame({
  file,
  activeTool,
  onSelectTool,
  onChangeFile,
  children,
  controls,
  dock,
  errorBanner,
  metaText,
  action,
  className = '',
}: AudioEditorFrameProps) {
  return (
    <div className={`audio-editor-frame flex flex-col flex-1 min-h-0 h-full overflow-hidden ${className}`}>
      <div className="sr-only">
        <AudioModeNav activeId={activeTool} onChange={onSelectTool} />
      </div>

      {/* Horizontal Ribbon Control Shelf (flush beneath active tab bar) */}
      <div className="workspace-shell__ribbon-shelf shrink-0" role="toolbar" aria-label="Audio tool ribbon controls">
        <div className="ribbon-toolbar-strip">{controls}</div>
      </div>

      {/* Full-Height Obsidian Hardware Workbench Stage */}
      <main className="audio-editor-frame__main flex-1 min-h-0 overflow-y-auto p-5 sm:p-7 flex flex-col">
        <div className="audio-workbench-stage w-full max-w-4xl mx-auto my-auto space-y-4">
          {errorBanner}
          {children}
        </div>
      </main>

      {dock}

      {/* Pinned Bottom Status & Export Strip */}
      <footer className="workspace-bottom-strip shrink-0">
        <div className="workspace-bottom-strip__queue">
          <button
            type="button"
            onClick={onChangeFile}
            className="ribbon-action-btn shrink-0"
            disabled={Boolean(action?.processing)}
          >
            Change file
          </button>
          <span className="text-xs font-mono font-bold text-white truncate max-w-[220px]" title={file.name}>
            {file.name}
          </span>
          {metaText && (
            <span className="text-[11px] font-mono text-zinc-400 truncate max-w-[280px]">
              {metaText}
            </span>
          )}
        </div>

        {action && (
          <div className="workspace-bottom-strip__actions">
            <SlideCommit
              label={action.label}
              doneLabel="Working..."
              processing={Boolean(action.processing)}
              processingProgress={action.progress}
              processingLabel={action.processingLabel ?? 'ffmpeg'}
              processingDetail={action.processingDetail ?? 'Processing...'}
              onConfirm={() => {
                if (!action.disabled && !action.processing) {
                  action.onClick();
                }
              }}
              disabled={Boolean(action.disabled)}
              trackColor="#141514"
              handleColor="#ececed"
              successColor="#2ce583"
              width={216}
              height={36}
              radius={0}
              className="font-mono text-xs shrink-0"
            />
          </div>
        )}
      </footer>
    </div>
  );
}
