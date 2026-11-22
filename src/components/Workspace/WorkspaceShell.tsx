import type { ReactNode } from 'react';
import { ArrowLeft, Undo2, Redo2, ShieldCheck, Save } from 'lucide-react';
import { Badge } from '../ui/badge';
import { isTauriDesktop } from '../../utils/desktopBridge';
import AnimatedContent from '../AnimatedContent';
import { WarmTooltip, WarmTooltipGroup } from '../WarmTooltip';

export interface WorkspaceRibbonTab {
  id: string;
  label: string;
  icon?: ReactNode;
  content?: ReactNode;
}

interface WorkspaceShellProps {
  title: string;
  fileName?: string;
  fileMeta?: string;
  status?: string;
  statusDetail?: string;
  onExit: () => void;
  exitLabel?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  ribbonTabs?: WorkspaceRibbonTab[];
  activeRibbonTab?: string;
  onRibbonTabChange?: (id: string) => void;
  onQuickSave?: () => void;
  onQuickReset?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  modeSwitcher?: ReactNode;
}

export function WorkspaceShell({
  title,
  fileName,
  fileMeta,
  onExit,
  exitLabel,
  actions,
  children,
  className = '',
  ribbonTabs,
  activeRibbonTab,
  onRibbonTabChange,
  onQuickSave,
  onUndo,
  onRedo,
  canUndo = false,
  canRedo = false,
  modeSwitcher,
}: WorkspaceShellProps) {
  const isDesktop = isTauriDesktop();
  const currentTab = activeRibbonTab ?? ribbonTabs?.[0]?.id;
  const activeContent = ribbonTabs?.find(tab => tab.id === currentTab)?.content;

  return (
    <section className={`workspace-shell ${className}`} aria-label={`${title} workspace`}>
      {/* ── Level 1: Super-Thin Application Window Title Bar (MS Word / Acrobat native) ── */}
      <header className="workspace-command-bar">
        <WarmTooltipGroup delay={240} warmWindow={500}>
          {/* Left Side: Undo / Redo Arrows and Document Title */}
          <div className="workspace-command-bar__identity">
            <WarmTooltip content="Undo last edit" shortcut="Ctrl Z" side="bottom" size="sm" radius={0} surfaceColor="#1b1c1b" inkColor="#ececed">
              <button
                type="button"
                onClick={onUndo}
                disabled={!canUndo}
                className="workspace-icon-button"
                aria-label="Undo"
              >
                <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </WarmTooltip>
            <WarmTooltip content="Redo edit" shortcut="Ctrl Y" side="bottom" size="sm" radius={0} surfaceColor="#1b1c1b" inkColor="#ececed">
              <button
                type="button"
                onClick={onRedo}
                disabled={!canRedo}
                className="workspace-icon-button"
                aria-label="Redo"
              >
                <Redo2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </WarmTooltip>
            {onQuickSave && (
              <WarmTooltip content="Quick save" side="bottom" size="sm" radius={0} surfaceColor="#1b1c1b" inkColor="#ececed">
                <button
                  type="button"
                  onClick={onQuickSave}
                  className="workspace-icon-button"
                  aria-label="Quick save"
                >
                  <Save className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </WarmTooltip>
            )}
            <div className="workspace-document-name">
              <strong>{fileName || title}</strong>
              <span>{fileMeta || 'Local workspace'}</span>
            </div>
          </div>

          {/* Center: Monospace Tool Identifier */}
          <div className="workspace-command-bar__title" aria-hidden="true">
            <span className="font-mono text-xs font-bold text-zinc-300 uppercase tracking-widest">{title}</span>
          </div>

          {/* Right Side: Mode Switcher (e.g. Image / Poster), Private Badge, actions, and extreme-right Exit Back Button */}
          <div className="workspace-command-bar__actions">
            {modeSwitcher && (
              <div className="workspace-command-bar__mode-switch">
                {modeSwitcher}
              </div>
            )}
            <WarmTooltip content="Files stay on this device" side="bottom" size="sm" radius={0} surfaceColor="#1b1c1b" inkColor="#ececed">
              <Badge variant="outline" className="workspace-private-badge font-mono text-[10px]">
                <ShieldCheck aria-hidden="true" /> {isDesktop ? 'DESKTOP · NO LIMITS' : 'Private'}
              </Badge>
            </WarmTooltip>
            {actions}
            <WarmTooltip content="Back to all tools" side="bottom" size="sm" radius={0} surfaceColor="#1b1c1b" inkColor="#ececed">
              <button
                type="button"
                onClick={onExit}
                className="workspace-icon-button workspace-icon-button--exit"
                aria-label={exitLabel ?? `Exit ${title}`}
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </WarmTooltip>
          </div>
        </WarmTooltipGroup>
      </header>

      {/* ── Level 2: Native Desktop Ribbon Tabs (File, Home, Edit, View, Export) ── */}
      {ribbonTabs && ribbonTabs.length > 0 && (
        <div className="workspace-shell__ribbon-tabs-bar" role="tablist" aria-label="Workspace ribbon tabs">
          {ribbonTabs.map(tab => {
            const isSelected = tab.id === currentTab;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => onRibbonTabChange?.(tab.id)}
                className={`workspace-shell__ribbon-tab inline-flex items-center gap-1.5 ${isSelected ? 'is-active' : ''}`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* ── Level 3: Active Ribbon Shelf / Tool Group Controls ── */}
      {activeContent && (
        <div className="workspace-shell__ribbon-shelf" role="toolbar" aria-label="Ribbon controls">
          <AnimatedContent key={currentTab} distance={8} direction="horizontal" duration={0.18} ease="power2.out" trigger="mount" animateOpacity>
            {activeContent}
          </AnimatedContent>
        </div>
      )}

      <div className="workspace-shell__content">{children}</div>
    </section>
  );
}
