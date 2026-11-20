import React, { useEffect, useRef } from 'react';
import { Button } from '../ui/button';
import { ArrowLeft } from 'lucide-react';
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
}

export const ToolHeader: React.FC<ToolHeaderProps> = ({
  title,
  description,
  icon: Icon,
  onGoHome,
  badge,
  actions,
  backLabel = 'Back to all tools',
}) => {
  const headerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    return animateToolHeaderEntrance(headerRef.current);
  }, [title]);

  return (
    <header ref={headerRef} className="tool-layout__header">
      <div className="tool-layout__identity">
        {Icon && (
          <div className="tool-layout__icon">
            <Icon aria-hidden="true" />
          </div>
        )}
        <div className="tool-layout__copy">
          <div className="tool-layout__title-row">
            <h1>{title}</h1>
            {badge && (
              <span className="tool-layout__badge">
                {badge}
              </span>
            )}
          </div>
          <p>{description}</p>
        </div>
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
