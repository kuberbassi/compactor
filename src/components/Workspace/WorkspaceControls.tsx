import { ArrowLeft, Maximize2, MoveHorizontal, ZoomIn, ZoomOut } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import WarmTooltip, { WarmTooltipGroup } from '../WarmTooltip';

interface WorkspaceZoomControlsProps {
  value: number;
  onChange: (value: number) => void;
  onReset?: () => void;
  onFitWidth?: () => void;
  onFitScreen?: () => void;
  min?: number;
  max?: number;
  step?: number;
  className?: string;
}

export function WorkspaceZoomControls({
  value,
  onChange,
  onReset,
  onFitWidth,
  onFitScreen,
  min = 10,
  max = 1600,
  step = 10,
  className = '',
}: WorkspaceZoomControlsProps) {
  return (
    <WarmTooltipGroup delay={240} warmWindow={500}>
      <div className={`workspace-zoom-controls ${className}`} role="group" aria-label="Zoom controls">
        <WarmTooltip content="Zoom out" side="top" size="sm" radius={0} surfaceColor="#1b1c1b" inkColor="#ececed">
          <button type="button" onClick={() => onChange(Math.max(min, value - step))} disabled={value <= min} aria-label="Zoom out">
            <ZoomOut aria-hidden="true" />
          </button>
        </WarmTooltip>
        <WarmTooltip content="Reset zoom to 100%" side="top" size="sm" radius={0} surfaceColor="#1b1c1b" inkColor="#ececed">
          <button
            type="button"
            onClick={() => {
              onChange(100);
              onReset?.();
            }}
            className="workspace-zoom-controls__value"
            aria-label={`Reset zoom to 100%, current zoom ${value}%`}
          >
            {value}%
          </button>
        </WarmTooltip>
        <WarmTooltip content="Zoom in" side="top" size="sm" radius={0} surfaceColor="#1b1c1b" inkColor="#ececed">
          <button type="button" onClick={() => onChange(Math.min(max, value + step))} disabled={value >= max} aria-label="Zoom in">
            <ZoomIn aria-hidden="true" />
          </button>
        </WarmTooltip>
        {onFitWidth && (
          <WarmTooltip content="Fit to width" side="top" size="sm" radius={0} surfaceColor="#1b1c1b" inkColor="#ececed">
            <button type="button" onClick={onFitWidth} aria-label="Fit to width">
              <MoveHorizontal aria-hidden="true" />
            </button>
          </WarmTooltip>
        )}
        {onFitScreen && (
          <WarmTooltip content="Fit to screen" side="top" size="sm" radius={0} surfaceColor="#1b1c1b" inkColor="#ececed">
            <button type="button" onClick={onFitScreen} aria-label="Fit to screen">
              <Maximize2 aria-hidden="true" />
            </button>
          </WarmTooltip>
        )}
      </div>
    </WarmTooltipGroup>
  );
}

interface WorkspaceSidebarHeaderProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
}

export function WorkspaceSidebarHeader({ title, subtitle, onBack }: WorkspaceSidebarHeaderProps) {
  return (
    <header className="workspace-sidebar-header">
      {onBack ? (
        <button type="button" onClick={onBack} className="workspace-sidebar-header__back" aria-label="Go back">
          <ArrowLeft aria-hidden="true" />
        </button>
      ) : null}
      <span className="workspace-sidebar-header__copy">
        <strong>{title}</strong>
        {subtitle ? <small>{subtitle}</small> : null}
      </span>
    </header>
  );
}

export interface WorkspaceToolItem<T extends string> {
  id: T;
  label: string;
  Icon: LucideIcon;
}

interface WorkspaceToolNavProps<T extends string> {
  items: readonly WorkspaceToolItem<T>[];
  activeId: T;
  onChange: (id: T) => void;
  label?: string;
  disabledIds?: readonly T[];
}

export function WorkspaceToolNav<T extends string>({ items, activeId, onChange, label = 'Workspace tools', disabledIds = [] }: WorkspaceToolNavProps<T>) {
  return (
    <nav className="workspace-tool-nav" aria-label={label}>
      {items.map(({ id, label: itemLabel, Icon }) => {
        const disabled = disabledIds.includes(id);
        return (
          <button
            key={id}
            type="button"
            onClick={() => onChange(id)}
            aria-current={activeId === id ? 'page' : undefined}
            disabled={disabled}
            title={disabled ? `${itemLabel} is unavailable for audio-only export` : itemLabel}
          >
            <Icon aria-hidden="true" />
            <span>{itemLabel}</span>
          </button>
        );
      })}
    </nav>
  );
}
