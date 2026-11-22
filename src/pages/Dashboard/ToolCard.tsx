import type { CSSProperties } from 'react';
import { ArrowUpRight, FileAudio, FileImage, FileText, FileVideo, RefreshCw, ShieldCheck } from 'lucide-react';
import type { ToolItem } from './types';
import { pathForTool } from '../../config/toolRoutes';

const TOOL_ACCENT = '#f4f4f5';

function ToolIcon({ tool }: { tool: ToolItem }) {
  if (tool.id === 'metadata-editor' || tool.id === 'archive-hash-tool') return <ShieldCheck />;
  if (tool.id === 'universal-converter' || tool.id.startsWith('convert-')) return <RefreshCw />;
  if (tool.category === 'PDF') return <FileText />;
  if (tool.category === 'IMAGE') return <FileImage />;
  if (tool.category === 'VIDEO') return <FileVideo />;
  return <FileAudio />;
}

const CATEGORY_ACCENTS: Record<string, string> = {
  PDF: '#ff4d2e',
  IMAGE: '#3b82f6',
  VIDEO: '#a855f7',
  AUDIO: '#2ce583',
  CONVERT: '#f5b82e',
};

export function ToolCard({ tool, index = 0, onSelectTool }: { tool: ToolItem; onSelectTool: (toolId: string) => void; index?: number }) {
  const categoryLabel =
    tool.id === 'universal-converter' || tool.id.startsWith('convert-')
      ? 'CONVERT'
      : tool.id === 'archive-hash-tool' || tool.id === 'metadata-editor'
      ? 'UTILITY'
      : tool.category === 'AUDIO & CONVERT'
      ? 'AUDIO'
      : tool.category;
  const accent = CATEGORY_ACCENTS[categoryLabel] || CATEGORY_ACCENTS.CONVERT || TOOL_ACCENT;
  const padIndex = String(index + 1).padStart(2, '0');
  return <a
    href={pathForTool(tool.id)}
    onClick={event => { event.preventDefault(); onSelectTool(tool.id); }}
    onPointerMove={event => {
      const rect = event.currentTarget.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      event.currentTarget.style.setProperty('--mx', `${((event.clientX - rect.left) / rect.width) * 100}%`);
      event.currentTarget.style.setProperty('--my', `${((event.clientY - rect.top) / rect.height) * 100}%`);
    }}
    className="tool-card-v2"
    style={{ '--tool-accent': accent } as CSSProperties}
  >
    <div className="tool-card-v2__top"><div className="tool-card-v2__icon"><ToolIcon tool={tool} /></div><span><em className="hw-index" style={{ backgroundColor: accent }}>{padIndex}</em> {categoryLabel}</span><i className="hw-led" aria-hidden="true" /><ArrowUpRight className="tool-card-v2__arrow" /></div>
    <div className="tool-card-v2__body"><h3>{tool.title}</h3><p>{tool.description}</p></div>
    <div className="tool-card-v2__meta"><span>{tool.subtitle}</span><span>Open tool <ArrowUpRight /></span></div>
  </a>;
}
