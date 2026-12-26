import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, CornerDownLeft, FileAudio, FileImage, FileText, FileVideo, RefreshCw, Search, ShieldCheck, Tags, X } from 'lucide-react';
import { searchTools } from '../../utils/toolSearch';
import { TOOLS } from '../../pages/Dashboard/data';
import type { ToolItem } from '../../pages/Dashboard/types';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onSelectTool: (toolId: string) => void;
}

type PaletteFilter = 'ALL' | 'VIDEO' | 'PDF' | 'IMAGE' | 'AUDIO' | 'CONVERT';

const QUICK_PROMPTS = ['Lock PDF', 'Remove location', 'HEIC to JPG', 'Word to PDF', 'Compress MP4'];

function iconForTool(id: string) {
  if (id.startsWith('video-')) return FileVideo;
  if (id.startsWith('audio-')) return FileAudio;
  if (id.startsWith('image-') || id === 'rasterbator' || id === 'pdf-jpg-to-pdf') return FileImage;
  if (id === 'universal-converter' || id.startsWith('convert-')) return RefreshCw;
  if (id === 'metadata-editor' || id === 'archive-hash-tool') return ShieldCheck;
  if (id.startsWith('pdf-')) return FileText;
  return Tags;
}

function categoryTagForTool(tool: ToolItem): Exclude<PaletteFilter, 'ALL'> {
  if (tool.id.startsWith('video-')) return 'VIDEO';
  if (tool.id.startsWith('image-') || tool.id === 'rasterbator' || tool.id === 'pdf-jpg-to-pdf') return 'IMAGE';
  if (tool.id.startsWith('audio-')) return 'AUDIO';
  if (tool.id === 'universal-converter' || tool.id.startsWith('convert-') || tool.id === 'metadata-editor' || tool.id === 'archive-hash-tool') return 'CONVERT';
  return 'PDF';
}

export function CommandPalette({ open, onClose, onSelectTool }: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<PaletteFilter>('ALL');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const results = useMemo(() => {
    const base = query.trim() ? searchTools(TOOLS, query) : TOOLS;
    const filtered = filter === 'ALL' ? base : base.filter(t => categoryTagForTool(t) === filter);
    return filtered.slice(0, query.trim() ? 14 : 9);
  }, [query, filter]);

  useEffect(() => setActiveIndex(0), [query, filter]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setFilter('ALL');
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      if (query) { setQuery(''); inputRef.current?.focus(); } else onClose();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, query, onClose]);

  useEffect(() => {
    if (!open) return;
    const el = document.querySelector('.command-palette__results .is-primary-result');
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex, open]);

  if (!open) return null;

  return createPortal(
    <div className="command-palette-backdrop" role="presentation" onMouseDown={event => event.target === event.currentTarget && onClose()}>
      <section className="command-palette command-palette--bench" role="dialog" aria-modal="true" aria-labelledby="command-palette-title">
        <div className="command-palette__topbar">
          <span><i aria-hidden="true" /> 00 // COMMAND FINDER</span>
          <div className="flex items-center gap-3">
            <span>ON-DEVICE INDEX · {TOOLS.length} TOOLS</span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close tool search"
              title="Close (Esc)"
              className="command-palette__close"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
              <span>ESC</span>
            </button>
          </div>
        </div>

        <div className="command-palette__search">
          <span className="command-palette__prompt" aria-hidden="true">
            <Search className="w-4 h-4" />
          </span>
          <div>
            <span id="command-palette-title" className="sr-only">Find a Compactor tool</span>
            <input
              type="text"
              role="searchbox"
              ref={inputRef}
              value={query}
              onChange={event => setQuery(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'ArrowDown' && results.length) {
                  event.preventDefault();
                  setActiveIndex(index => (index + 1) % results.length);
                }
                if (event.key === 'ArrowUp' && results.length) {
                  event.preventDefault();
                  setActiveIndex(index => (index - 1 + results.length) % results.length);
                }
                if (event.key === 'Enter' && results[activeIndex]) {
                  onSelectTool(results[activeIndex].id);
                  onClose();
                }
              }}
              placeholder="Type an action, format, or file type..."
              aria-label="Search tools and actions"
            />
          </div>
          {query ? (
            <button
              type="button"
              onClick={() => { setQuery(''); inputRef.current?.focus(); }}
              className="command-palette__clear"
            >
              Clear
            </button>
          ) : null}
        </div>

        <div className="command-palette__controls">
          <div className="command-palette__cats" role="tablist" aria-label="Filter results by category">
            {(['ALL', 'VIDEO', 'PDF', 'IMAGE', 'AUDIO', 'CONVERT'] as const).map(cat => (
              <button
                key={cat}
                type="button"
                role="tab"
                aria-selected={filter === cat}
                onClick={() => setFilter(cat)}
                className={filter === cat ? 'is-active' : ''}
              >
                {cat}
              </button>
            ))}
          </div>

          {!query.trim() && (
            <div className="command-palette__suggestions" aria-label="Example searches">
              <span>TRY</span>
              {QUICK_PROMPTS.map(prompt => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => {
                    setQuery(prompt);
                    inputRef.current?.focus();
                  }}
                >
                  {prompt}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="command-palette__body">
          <div className="command-palette__section-label">
            <span>
              {query.trim()
                ? 'SEARCH RESULTS'
                : filter === 'ALL'
                ? 'RECOMMENDED TOOLS'
                : `${filter} TOOLS`}
            </span>
            {results.length > 0 && <span>{activeIndex + 1} / {results.length}</span>}
          </div>

          <div className="command-palette__results">
            {results.map((tool, index) => {
              const ToolIcon = iconForTool(tool.id);
              const tag = categoryTagForTool(tool);
              const isActive = index === activeIndex;
              return (
                <button
                  type="button"
                  key={tool.id}
                  onClick={() => { onSelectTool(tool.id); onClose(); }}
                  className={isActive ? 'is-primary-result' : ''}
                  onMouseEnter={() => setActiveIndex(index)}
                >
                  <span className={`command-palette__icon command-palette__icon--${tag.toLowerCase()}`}>
                    <ToolIcon aria-hidden="true" />
                  </span>
                  <span className="command-palette__copy">
                    <strong>{tool.title}</strong>
                    <small>{tool.description}</small>
                  </span>
                  <span className="command-palette__trail">
                    <em className={`command-palette__cat command-palette__cat--${tag.toLowerCase()}`}>{tag}</em>
                    {isActive ? <CornerDownLeft className="command-palette__enter-icon" aria-hidden="true" /> : <ArrowRight aria-hidden="true" />}
                  </span>
                </button>
              );
            })}
            {results.length === 0 ? (
              <div className="command-palette__empty">
                No exact match. Try a file extension (PDF, MP4, HEIC) or shorter action.
              </div>
            ) : null}
          </div>
        </div>

        <footer className="command-palette__footer">
          <span><ShieldCheck aria-hidden="true" /> 100% on-device · zero uploads</span>
          <span><kbd>↑↓</kbd> navigate <kbd>↵</kbd> launch <kbd>Esc</kbd> close</span>
        </footer>
      </section>
    </div>,
    document.body,
  );
}
