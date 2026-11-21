import React from 'react';
import { formatBytes } from '../../../utils/image';
import { AudioModeNav } from './AudioModeNav';

interface AudioEditorFrameProps {
  file: File;
  activeTool: string;
  onSelectTool: (toolId: string) => void;
  onChangeFile: () => void;
  children: React.ReactNode;
  controls: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}

/**
 * Shared ribbon-based editor chrome for single-track Audio modes.
 * Renders controls inside the horizontal ribbon shelf and places the primary
 * action on the extreme right of the bottom strip.
 */
export function AudioEditorFrame({
  file,
  activeTool,
  onSelectTool,
  onChangeFile,
  children,
  controls,
  action,
  className = '',
}: AudioEditorFrameProps) {
  const fileFormat = file.name.split('.').pop()?.toUpperCase() || 'AUDIO';

  return (
    <div className={`audio-editor-frame audio-editor-frame--ribbon flex flex-col flex-1 min-h-0 h-full overflow-hidden ${className}`}>
      {/* Hidden accessible mode nav for tests/keyboard while visual tabs sit in parent ribbon */}
      <div className="sr-only">
        <AudioModeNav activeId={activeTool} onChange={onSelectTool} />
      </div>

      {/* Horizontal Ribbon Controls Shelf */}
      <div className="workspace-shell__ribbon-shelf" role="toolbar" aria-label="Audio ribbon controls">
        <div className="audio-editor-frame__controls w-full">{controls}</div>
      </div>

      <main className="audio-editor-frame__main flex-1 min-h-0 flex flex-col overflow-y-auto p-6">
        <div className="audio-editor-frame__preview max-w-3xl w-full mx-auto">{children}</div>
      </main>

      <footer className="workspace-bottom-strip">
        <div className="workspace-bottom-strip__queue">
          <span className="text-xs font-mono font-bold text-white truncate max-w-[240px]" title={file.name}>{file.name}</span>
          <span className="text-[11px] font-mono text-zinc-400">{fileFormat} · {formatBytes(file.size)}</span>
          <button
            type="button"
            onClick={onChangeFile}
            className="ribbon-action-btn"
          >
            Change file
          </button>
        </div>
        {action ? (
          <div className="workspace-bottom-strip__actions">
            {action}
          </div>
        ) : null}
      </footer>
    </div>
  );
}
