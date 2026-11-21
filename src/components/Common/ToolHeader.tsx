import React, { useEffect, useRef } from 'react';
import { Button } from '../ui/button';
import { ArrowLeft, Undo2, Redo2 } from 'lucide-react';
import { animateToolHeaderEntrance } from '../../utils/motion';

interface ToolHeaderProps {
  title: string;
  description: string;
  icon?: React.ComponentType<{ className?: string }>;
  onGoHome: () => void;
  badge?: string;
  actions?: React.ReactNode;
  fileName?: string;
  fileMeta?: string;
  backLabel?: string;
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
}

export const ToolHeader: React.FC<ToolHeaderProps> = ({
  title,
  description,
  icon: Icon,
  onGoHome,
  badge,
  actions,
  fileName,
  fileMeta,
  backLabel = 'Back to all tools',
  onUndo,
  onRedo,
  canUndo = false,
  canRedo = false,
}) => {
  const headerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    return animateToolHeaderEntrance(headerRef.current);
  }, [title]);

  return (
    <header ref={headerRef} className="tool-layout__header">
      <div className="tool-layout__identity">
        <div className="tool-layout__history-controls">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            className="workspace-icon-button"
            aria-label="Undo"
            title="Undo (Ctrl+Z)"
          >
            <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            className="workspace-icon-button"
            aria-label="Redo"
            title="Redo (Ctrl+Y)"
          >
            <Redo2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        {Icon && (
          <div className="tool-layout__icon">
            <Icon aria-hidden="true" />
          </div>
        )}
        <div className="tool-layout__copy">
          <div className="tool-layout__title-row">
            <h1>{title}</h1>
            {fileName && (
              <span className="tool-layout__doc-meta">
                <strong>{fileName}</strong>
                {fileMeta && <small>{fileMeta}</small>}
              </span>
            )}
            {badge && (
              <span className="tool-layout__badge">
                {badge}
              </span>
            )}
          </div>
          <p>{description}</p>
        </div>
      </div>

      <div className="tool-layout__center-title" aria-hidden="true">
        <span>{title}</span>
      </div>

      <div className="tool-layout__actions">
        {actions}
        <Button
          variant="outline" 
          size="sm" 
          onClick={onGoHome} 
          className="tool-layout__back"
          aria-label={backLabel}
          title={backLabel}
        >
          <ArrowLeft aria-hidden="true" />
        </Button>
      </div>
    </header>
  );
};
