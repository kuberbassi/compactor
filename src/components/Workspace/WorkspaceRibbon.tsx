import React, { useState } from 'react';
import { 
  Save, 
  RotateCw, 
  ShieldCheck, 
  FileText
} from 'lucide-react';
import { cn } from '../../lib/utils';
import { isTauriDesktop } from '../../utils/desktopBridge';

export interface RibbonTab {
  id: string;
  label: string;
  content: React.ReactNode;
}

export interface WorkspaceRibbonProps {
  documentName?: string;
  documentMeta?: string;
  activeTab?: string;
  onTabChange?: (tabId: string) => void;
  tabs?: RibbonTab[];
  actions?: React.ReactNode;
  statusInfo?: React.ReactNode;
  onQuickSave?: () => void;
  onQuickReset?: () => void;
  className?: string;
}

export const WorkspaceRibbon: React.FC<WorkspaceRibbonProps> = ({
  documentName = 'Untitled Document',
  documentMeta = 'Local memory · Zero uploads',
  activeTab: controlledTab,
  onTabChange,
  tabs = [],
  actions,
  statusInfo: _statusInfo,
  onQuickSave,
  onQuickReset,
  className,
}) => {
  const isDesktop = isTauriDesktop();
  const [internalTab, setInternalTab] = useState(tabs[0]?.id || 'home');
  const activeTab = controlledTab ?? internalTab;

  const handleTabSelect = (tabId: string) => {
    setInternalTab(tabId);
    onTabChange?.(tabId);
  };

  const activeContent = tabs.find(t => t.id === activeTab)?.content;

  return (
    <div className={cn('workspace-ribbon-bar border-b border-[var(--hw-border)] bg-[#181918] select-none', className)}>
      {/* ── 1. Top Title & Quick Access Bar (MS Word / Acrobat native style) ── */}
      <div className="workspace-ribbon-titlebar h-8 px-3 flex items-center justify-between border-b border-[rgba(255,255,255,0.06)] bg-[#141514] text-xs">
        {/* Left Quick Access Icons */}
        <div className="flex items-center gap-1">
          {onQuickSave && (
            <button
              type="button"
              onClick={onQuickSave}
              className="p-1 hover:bg-white/10 rounded text-zinc-400 hover:text-white transition-colors cursor-pointer"
              title="Quick Save (Ctrl+S)"
              aria-label="Quick Save"
            >
              <Save className="w-3.5 h-3.5" />
            </button>
          )}
          {onQuickReset && (
            <button
              type="button"
              onClick={onQuickReset}
              className="p-1 hover:bg-white/10 rounded text-zinc-400 hover:text-white transition-colors cursor-pointer"
              title="Reset changes"
              aria-label="Reset changes"
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>
          )}
          <span className="w-px h-3.5 bg-white/10 mx-1" />
          <div className="flex items-center gap-1.5 text-zinc-400 font-mono text-[11px] truncate max-w-sm">
            <FileText className="w-3.5 h-3.5 text-zinc-300 shrink-0" />
            <strong className="text-zinc-200 truncate">{documentName}</strong>
            <span className="text-[10px] text-zinc-400 hidden sm:inline truncate">· {documentMeta}</span>
          </div>
        </div>

        {/* Center / Right Status & Window Info */}
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono tracking-wider bg-white/5 border border-white/10 text-emerald-300">
            <ShieldCheck className="w-3 h-3 text-emerald-300" />
            {isDesktop ? 'DESKTOP NATIVE' : 'LOCAL BROWSER'}
          </span>
          {actions}
        </div>
      </div>

      {/* ── 2. Ribbon Tabs Strip (File, Home, Edit, View, Export, Help) ── */}
      {tabs.length > 0 && (
        <div className="workspace-ribbon-tabs h-7 px-2 flex items-center gap-0.5 bg-[#171817] border-b border-[rgba(255,255,255,0.06)] overflow-x-auto scrollbar-none">
          {tabs.map((tab) => {
            const isSelected = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleTabSelect(tab.id)}
                aria-selected={isSelected}
                className={cn(
                  'h-6 px-3 text-xs font-semibold rounded-t transition-all cursor-pointer flex items-center gap-1.5',
                  isSelected
                    ? 'bg-[#1b1c1b] text-white border-t border-x border-[rgba(255,255,255,0.12)] font-bold shadow-xs'
                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/5 border-transparent'
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      )}

      {/* ── 3. Ribbon Content Shelf (Tool buttons, inputs, controls) ── */}
      {activeContent && (
        <div className="workspace-ribbon-shelf min-h-[42px] px-3 py-1.5 flex items-center gap-3 overflow-x-auto scrollbar-thin bg-[#1b1c1b]">
          {activeContent}
        </div>
      )}
    </div>
  );
};
