import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Bold, Italic, Underline, Strikethrough, Code, Heading1, Heading2, Heading3, Heading4,
  List, ListOrdered, CheckSquare, Quote, Terminal, Table as TableIcon,
  Link as LinkIcon, Image as ImageIcon, Minus, Eraser, FileText,
  Eye, Columns2, Edit3, Copy, Check, Upload, Hash, ArrowLeftRight,
  WrapText, MessageSquareQuote, Keyboard
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { compileMarkdownPdf } from '../../utils/markdownPdf';
import { MarkdownPdfPreview } from './components/MarkdownPdfPreview';
import { MarkdownCodeEditor, type MarkdownCodeEditorHandle } from './components/MarkdownCodeEditor';
import '../../styles/markdown.css';
import { ErrorBanner } from '../../components/Common/ErrorBanner';
import { ExportNotice } from '../../components/Common/ExportNotice';
import { notifyExportSuccess } from '../../components/Common/ExportToastHost';
import { WorkspaceShell, type WorkspaceRibbonTab } from '../../components/Workspace/WorkspaceShell';
import { ToolModeSwitcher } from '../../components/Common/ToolModeSwitcher';
import { WorkspaceZoomControls } from '../../components/Workspace/WorkspaceControls';
import {
  AdaptiveToolbarRow,
  ToolbarButton,
  ToolbarDropdown,
  ToolbarIconButton,
  ToolbarPopover,
} from '../../components/toolbar';
import GlideSelect from '../../components/GlideSelect';
import SlideCommit from '../../components/SlideCommit';

interface MarkdownEditorProps {
  initialContent?: string;
  onGoHome?: () => void;
  onSelectTool?: (toolId: string) => void;
  onExportSuccess?: () => void;
}

type ViewMode = 'split' | 'edit' | 'preview';

function ViewModeButton({ mode, activeMode, label, Icon, onSelect }: {
  mode: ViewMode;
  activeMode: ViewMode;
  label: string;
  Icon: LucideIcon;
  onSelect: (mode: ViewMode) => void;
}) {
  const active = mode === activeMode;
  return (
    <button
      type="button"
      onClick={() => onSelect(mode)}
      aria-pressed={active}
      className={`markdown-view-button ${active ? 'is-active' : ''}`}
    >
      <Icon aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}

const TEMPLATES = [
  {
    name: 'GitHub README',
    content: `# Project Name

![License](https://img.shields.io/badge/license-MIT-blue.svg) ![Build](https://img.shields.io/badge/build-passing-brightgreen.svg)

A modern, high-performance web application built for everyday document workflows.

## Key Features
- **Instant Processing:** Fast client-side execution with zero latency.
- **Privacy First:** 100% local document handling on your machine.
- **Theme Parity:** Full dark/light mode charcoal design system.

## Quick Start

\`\`\`bash
# Clone the repository
git clone https://github.com/username/project-name.git

# Install dependencies
npm install

# Start local server
npm run dev
\`\`\`

## Usage Example

\`\`\`typescript
import { compileDocument } from './utils/processor';

const result = await compileDocument({
  title: 'My Project Document',
  exportPdf: true
});
\`\`\`

## License
Distributed under the MIT License. See \`LICENSE\` for details.
`,
  },
  {
    name: 'Blank',
    content: `# Document Title

Start typing your markdown content here...
`,
  },
  {
    name: 'Meeting Notes',
    content: `# Meeting Notes
**Date:** August 6, 2026 | **Attendees:** Product, Engineering, Design

## Agenda Topics
1. Review quarterly roadmap milestones
2. Finalize document editor feature set

## Key Decisions
- [x] Finalize PDF shape editor & redaction controls
- [x] Upgrade Markdown tool to rich interactive editor
- [ ] Schedule staging verification build

> **Note:** Follow-up sync scheduled for next Tuesday at 10 AM.
`,
  },
  {
    name: 'Project Proposal',
    content: `# Project Proposal

## Overview
Brief introduction to the proposed project goals, technical scope, and expected deliverables.

## Scope & Objectives
- **Objective 1:** Deliver high-performance document editing features.
- **Objective 2:** Ensure 100% color contrast and global theme compliance.

## Technical Architecture
\`\`\`typescript
const architecture = {
  editor: 'React + TypeScript',
  pdfEngine: 'pdf-lib & pdfjs-dist',
  theme: 'Global Charcoal Theme System'
};
\`\`\`

## Timeline & Deliverables
| Phase | Duration | Key Output |
| :--- | :--- | :--- |
| Phase 1 | 1 Week | Architecture & UI Specs |
| Phase 2 | 2 Weeks | Core Feature Implementation |
| Phase 3 | 1 Week | QA Verification & Release |
`,
  },
  {
    name: 'API Specification',
    content: `# API Specification

## Endpoint: Compile PDF
POST \`/api/v1/documents/compile\`

### Request Headers
| Header | Type | Description |
| :--- | :--- | :--- |
| \`Content-Type\` | \`application/json\` | JSON payload |
| \`Authorization\` | \`Bearer <token>\` | Bearer auth token |

### Request Body Example
\`\`\`json
{
  "title": "Quarterly Performance Report",
  "format": "pdf",
  "includeHeader": true
}
\`\`\`

### Response
\`\`\`json
{
  "status": "success",
  "documentId": "doc_9823471029",
  "downloadUrl": "https://example.com/exports/doc.pdf"
}
\`\`\`
`,
  }
];

export const MarkdownEditor: React.FC<MarkdownEditorProps> = ({
  initialContent,
  onGoHome,
  onSelectTool,
  onExportSuccess
}) => {
  const [selectedTemplateName, setSelectedTemplateName] = useState<string>('GitHub README');
  const [documentTitle, setDocumentTitle] = useState<string>('README.md');
  const initialMd = initialContent ?? TEMPLATES[0].content;
  const [markdown, setMarkdownState] = useState<string>(initialMd);
  const [canUndo, setCanUndo] = useState<boolean>(false);
  const [canRedo, setCanRedo] = useState<boolean>(false);

  const [activeRibbonTab, setActiveRibbonTab] = useState<string>('format');
  const [viewMode, setViewMode] = useState<ViewMode>(() => window.matchMedia?.('(max-width: 767px)').matches ? 'edit' : 'split');
  const [showLineNumbers, setShowLineNumbers] = useState<boolean>(true);
  const [syncScrollEnabled, setSyncScrollEnabled] = useState<boolean>(true);
  const [wordWrapEnabled, setWordWrapEnabled] = useState<boolean>(true);
  const [swapPanes, setSwapPanes] = useState<boolean>(false);
  const [isDragActive, setIsDragActive] = useState<boolean>(false);
  const [cursorPos, setCursorPos] = useState<{ line: number; col: number }>({ line: 1, col: 1 });

  const [copied, setCopied] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [exportedFileName, setExportedFileName] = useState<string | null>(null);

  const codeEditorRef = useRef<MarkdownCodeEditorHandle>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const [retry, setRetry] = useState(0);
  const [previewZoom, setPreviewZoom] = useState(100);
  const [splitScrollProgress, setSplitScrollProgress] = useState(0);
  const [compiled, setCompiled] = useState<{ key: string; blob: Blob; warnings: string[] } | null>(null);
  const [compileError, setCompileError] = useState<{ key: string; message: string } | null>(null);
  const compileQueue = useRef<Promise<unknown>>(Promise.resolve());
  const documentKey = JSON.stringify([markdown, selectedTemplateName]);
  const ready = compiled?.key === documentKey;
  const failed = compileError?.key === documentKey;

  const commitMarkdown = useCallback((nextValue: string) => {
    setMarkdownState(nextValue);
  }, []);

  const handleUndo = useCallback(() => {
    codeEditorRef.current?.undo();
  }, []);

  const handleRedo = useCallback(() => {
    codeEditorRef.current?.redo();
  }, []);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      compileQueue.current = compileQueue.current.catch(() => undefined).then(async () => {
        if (cancelled) return;
        try {
          const result = await compileMarkdownPdf(markdown, selectedTemplateName);
          if (!cancelled) { setCompiled({ key: documentKey, ...result }); setCompileError(null); }
        } catch (error) {
          if (!cancelled) setCompileError({ key: documentKey, message: error instanceof Error ? error.message : 'Could not compile PDF.' });
        }
      });
    }, 450);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [markdown, selectedTemplateName, documentKey, retry]);

  const insertFormatting = useCallback((prefix: string, suffix: string = '', defaultText: string = '') => {
    codeEditorRef.current?.wrapSelection(prefix, suffix, defaultText);
  }, []);

  const insertLinePrefix = useCallback((prefix: string) => {
    codeEditorRef.current?.prefixLines(prefix);
  }, []);

  const insertTable = useCallback(() => {
    const tableMd = `\n| Header 1 | Header 2 | Header 3 |\n| :--- | :---: | ---: |\n| Cell 1 | Cell 2 | Cell 3 |\n| Cell 4 | Cell 5 | Cell 6 |\n\n`;
    codeEditorRef.current?.insertSnippet(tableMd);
  }, []);

  const handleLoadMarkdownFile = useCallback(async (file: File) => {
    if (!/\.(md|markdown|txt)$/i.test(file.name) && !file.type.startsWith('text/')) {
      setErrorMessage('Select a .md, .markdown, or plain text file.');
      return;
    }
    try {
      const content = await file.text();
      setDocumentTitle(file.name);
      commitMarkdown(content);
      setErrorMessage(null);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not read Markdown file.');
    }
  }, [commitMarkdown]);

  const handleCopyMarkdown = async () => {
    try {
      await navigator.clipboard.writeText(markdown);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not copy Markdown.');
    }
  };

  const handleDownloadMdFile = useCallback(() => {
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const base = (documentTitle.replace(/\.(md|markdown|txt)$/i, '') || selectedTemplateName || 'document')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '_')
      .replace(/_+/g, '_');
    a.download = `${base}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    notifyExportSuccess(`Saved ${a.download}`, 'Markdown file saved locally on this device.');
  }, [documentTitle, markdown, selectedTemplateName]);

  const handleExportPdf = useCallback(async () => {
    setIsExporting(true);
    try {
      if (!ready || !compiled) throw new Error('Wait for the updated PDF preview before downloading.');
      const pdfBlob = compiled.blob;
      const url = URL.createObjectURL(pdfBlob);
      const a = document.createElement('a');
      a.href = url;
      const cleanName = (documentTitle.replace(/\.(md|markdown|txt)$/i, '') || selectedTemplateName || 'document')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '_')
        .replace(/_+/g, '_');
      a.download = `${cleanName}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setExportedFileName(a.download);
      notifyExportSuccess(`Saved ${a.download}`, 'PDF exported locally on this device.');
      if (onExportSuccess) onExportSuccess();
    } catch (err) {
      console.error('Failed exporting MD to PDF:', err);
      setErrorMessage(err instanceof Error ? err.message : 'Could not export the Markdown preview.');
    } finally {
      setIsExporting(false);
    }
  }, [compiled, documentTitle, onExportSuccess, ready, selectedTemplateName]);

  useEffect(() => {
    const handlePrintOrSaveShortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      if (!editorRef.current?.contains(document.activeElement)) return;
      const k = event.key.toLowerCase();
      if (k === 'p' && !event.shiftKey) {
        event.preventDefault();
        void handleExportPdf();
      } else if (k === 's' && !event.shiftKey) {
        event.preventDefault();
        handleDownloadMdFile();
      }
    };
    window.addEventListener('keydown', handlePrintOrSaveShortcut);
    return () => window.removeEventListener('keydown', handlePrintOrSaveShortcut);
  }, [handleDownloadMdFile, handleExportPdf]);

  // Document metrics
  const wordsCount = markdown.trim() ? markdown.trim().split(/\s+/).length : 0;
  const charsCount = markdown.length;
  const linesCount = markdown.split('\n').length;
  const readTimeMin = Math.max(1, Math.ceil(wordsCount / 200));

  const syncEditorScroll = useCallback((progress: number) => {
    if (viewMode !== 'split' || !syncScrollEnabled) return;
    codeEditorRef.current?.scrollToProgress(progress);
  }, [syncScrollEnabled, viewMode]);

  const ribbonTabs: WorkspaceRibbonTab[] = [
    {
      id: 'format',
      label: 'Format & Insert',
      content: (
        <AdaptiveToolbarRow
          ariaLabel="Markdown formatting toolbar"
          overflowTitle="More formatting"
          sections={[
            {
              id: 'text',
              label: 'Text',
              priority: 100,
              overflowEligible: false,
              minWidth: 210,
              content: (
                <>
                  <ToolbarIconButton preserveSelection label="Bold" shortcut="Ctrl+B" icon={<Bold className="w-3.5 h-3.5" aria-hidden="true" />} onClick={() => insertFormatting('**', '**', 'bold text')} />
                  <ToolbarIconButton preserveSelection label="Italic" shortcut="Ctrl+I" icon={<Italic className="w-3.5 h-3.5" aria-hidden="true" />} onClick={() => insertFormatting('*', '*', 'italic text')} />
                  <ToolbarIconButton preserveSelection label="Underline" shortcut="Ctrl+U" icon={<Underline className="w-3.5 h-3.5" aria-hidden="true" />} onClick={() => insertFormatting('<u>', '</u>', 'underlined text')} />
                  <ToolbarIconButton preserveSelection label="Strikethrough" shortcut="Ctrl+Shift+S" icon={<Strikethrough className="w-3.5 h-3.5" aria-hidden="true" />} onClick={() => insertFormatting('~~', '~~', 'strikethrough')} />
                  <ToolbarIconButton preserveSelection label="Inline code" shortcut="`" icon={<Code className="w-3.5 h-3.5" aria-hidden="true" />} onClick={() => insertFormatting('`', '`', 'code')} />
                </>
              ),
            },
            {
              id: 'headings',
              label: 'Headings',
              priority: 90,
              minWidth: 145,
              content: (
                <ToolbarDropdown
                  label="Heading"
                  ariaLabel="Insert heading"
                  icon={<Heading1 className="w-3.5 h-3.5" aria-hidden="true" />}
                  preserveSelection
                  items={[
                    { id: 'h1', label: 'Heading 1', icon: <Heading1 className="w-3.5 h-3.5" aria-hidden="true" />, shortcut: '# ', onSelect: () => insertLinePrefix('# ') },
                    { id: 'h2', label: 'Heading 2', icon: <Heading2 className="w-3.5 h-3.5" aria-hidden="true" />, shortcut: '## ', onSelect: () => insertLinePrefix('## ') },
                    { id: 'h3', label: 'Heading 3', icon: <Heading3 className="w-3.5 h-3.5" aria-hidden="true" />, shortcut: '### ', onSelect: () => insertLinePrefix('### ') },
                    { id: 'h4', label: 'Heading 4', icon: <Heading4 className="w-3.5 h-3.5" aria-hidden="true" />, shortcut: '#### ', onSelect: () => insertLinePrefix('#### ') },
                  ]}
                />
              ),
            },
            {
              id: 'lists',
              label: 'Lists',
              priority: 85,
              minWidth: 120,
              content: (
                <ToolbarDropdown
                  label="List"
                  ariaLabel="Insert list"
                  icon={<List className="w-3.5 h-3.5" aria-hidden="true" />}
                  preserveSelection
                  items={[
                    { id: 'bullet', label: 'Bulleted list', icon: <List className="w-3.5 h-3.5" aria-hidden="true" />, shortcut: '- ', onSelect: () => insertLinePrefix('- ') },
                    { id: 'ordered', label: 'Numbered list', icon: <ListOrdered className="w-3.5 h-3.5" aria-hidden="true" />, shortcut: '1. ', onSelect: () => insertLinePrefix('1. ') },
                    { id: 'task', label: 'Task checklist', icon: <CheckSquare className="w-3.5 h-3.5" aria-hidden="true" />, shortcut: '- [ ] ', onSelect: () => insertLinePrefix('- [ ] ') },
                  ]}
                />
              ),
            },
            {
              id: 'blocks',
              label: 'Blocks',
              priority: 65,
              minWidth: 210,
              content: (
                <>
                  <ToolbarIconButton preserveSelection label="Blockquote" shortcut="> " icon={<Quote className="w-3.5 h-3.5" aria-hidden="true" />} onClick={() => insertLinePrefix('> ')} />
                  <ToolbarIconButton preserveSelection label="Code block" shortcut="```" icon={<Terminal className="w-3.5 h-3.5" aria-hidden="true" />} onClick={() => insertFormatting('\n```typescript\n', '\n```\n', '// code here')} />
                  <ToolbarDropdown
                    label="Callout"
                    ariaLabel="Insert callout"
                    icon={<MessageSquareQuote className="w-3.5 h-3.5" aria-hidden="true" />}
                    preserveSelection
                    items={[
                      { id: 'note', label: 'Note', onSelect: () => insertFormatting('\n> **Note:** ', '\n', 'Important highlight') },
                      { id: 'tip', label: 'Tip', onSelect: () => insertFormatting('\n> **Tip:** ', '\n', 'Helpful guidance') },
                      { id: 'warning', label: 'Warning', onSelect: () => insertFormatting('\n> **Warning:** ', '\n', 'Caution details') },
                    ]}
                  />
                </>
              ),
            },
            {
              id: 'insert',
              label: 'Insert',
              priority: 75,
              minWidth: 185,
              content: (
                <>
                  <ToolbarIconButton preserveSelection label="Table" icon={<TableIcon className="w-3.5 h-3.5" aria-hidden="true" />} onClick={insertTable} />
                  <ToolbarIconButton preserveSelection label="Link" shortcut="Ctrl+K" icon={<LinkIcon className="w-3.5 h-3.5" aria-hidden="true" />} onClick={() => insertFormatting('[', '](https://example.com)', 'link text')} />
                  <ToolbarIconButton preserveSelection label="Image" icon={<ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />} onClick={() => insertFormatting('![', '](https://example.com/image.png)', 'alt text')} />
                  <ToolbarIconButton preserveSelection label="Horizontal rule" shortcut="---" icon={<Minus className="w-3.5 h-3.5" aria-hidden="true" />} onClick={() => insertFormatting('\n---\n')} />
                </>
              ),
            },
            {
              id: 'template',
              label: 'Template',
              priority: 30,
              minWidth: 235,
              content: (
                <>
                  <GlideSelect
                    value={selectedTemplateName}
                    ariaLabel="Markdown starter template"
                    onChange={(tName) => {
                      if (!tName) return;
                      setSelectedTemplateName(tName);
                      const found = TEMPLATES.find(t => t.name === tName);
                      if (found) {
                        setDocumentTitle(`${tName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.md`);
                        commitMarkdown(found.content);
                      }
                    }}
                    options={TEMPLATES.map(t => ({ value: t.name, label: t.name }))}
                    surfaceColor="#151615"
                    highlightColor="#242624"
                    accentColor="#ececed"
                    textColor="#ececed"
                    size="sm"
                    radius={0}
                    className="font-mono text-xs"
                  />
                  <ToolbarIconButton
                    label="Clear Markdown"
                    icon={<Eraser className="w-3.5 h-3.5" aria-hidden="true" />}
                    danger
                    onClick={() => commitMarkdown('')}
                  />
                </>
              ),
            },
          ]}
        />
      ),
    },
    {
      id: 'view',
      label: 'Document & View',
      content: (
        <AdaptiveToolbarRow
          ariaLabel="Document and view controls"
          overflowTitle="More view options"
          sections={[
            {
              id: 'editor',
              label: 'Editor',
              priority: 100,
              overflowEligible: false,
              minWidth: 360,
              content: (
                <>
                  <ToolbarButton
                    active={showLineNumbers}
                    tooltip="Show or hide gutter line numbers"
                    icon={<Hash className="w-3.5 h-3.5" aria-hidden="true" />}
                    onClick={() => setShowLineNumbers(prev => !prev)}
                  >
                    <span>Line Numbers</span>
                  </ToolbarButton>
                  <ToolbarButton
                    active={syncScrollEnabled}
                    tooltip="Lock scrolling between editor and PDF preview"
                    icon={<Columns2 className="w-3.5 h-3.5" aria-hidden="true" />}
                    onClick={() => setSyncScrollEnabled(prev => !prev)}
                  >
                    <span>Sync Scroll</span>
                  </ToolbarButton>
                  <ToolbarButton
                    active={wordWrapEnabled}
                    tooltip="Wrap long lines cleanly inside editor pane"
                    icon={<WrapText className="w-3.5 h-3.5" aria-hidden="true" />}
                    onClick={() => setWordWrapEnabled(prev => !prev)}
                  >
                    <span>Word Wrap</span>
                  </ToolbarButton>
                  {viewMode === 'split' && (
                    <ToolbarButton
                      active={swapPanes}
                      tooltip="Swap write and preview pane sides"
                      icon={<ArrowLeftRight className="w-3.5 h-3.5" aria-hidden="true" />}
                      onClick={() => setSwapPanes(prev => !prev)}
                    >
                      <span>Swap Panes</span>
                    </ToolbarButton>
                  )}
                </>
              ),
            },
            {
              id: 'file',
              label: 'File',
              priority: 75,
              minWidth: 130,
              content: (
                <ToolbarButton
                  tooltip="Import an existing Markdown file"
                  icon={<Upload className="w-3.5 h-3.5" aria-hidden="true" />}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <span>Open .MD</span>
                </ToolbarButton>
              ),
            },
            {
              id: 'zoom',
              label: 'Zoom',
              priority: 60,
              minWidth: 120,
              content: (
                <GlideSelect
                  value={String(previewZoom)}
                  ariaLabel="Preview zoom level"
                  options={Array.from(new Set([40, 60, 75, 100, 125, 150, 200, 250, 300, 400, previewZoom]))
                    .sort((a, b) => a - b)
                    .map(pct => ({
                      value: String(pct),
                      label: `${pct}%`,
                    }))}
                  onChange={v => {
                    const n = Number(v);
                    if (Number.isFinite(n) && n > 0) setPreviewZoom(n);
                  }}
                  surfaceColor="#151615"
                  highlightColor="#242624"
                  accentColor="#ececed"
                  textColor="#ececed"
                  size="sm"
                  radius={0}
                  menuWidth={128}
                  className="font-mono text-xs"
                />
              ),
            },
            {
              id: 'help',
              label: 'Help',
              priority: 30,
              minWidth: 145,
              content: (
                <ToolbarPopover
                  title="Keyboard Shortcuts"
                  triggerLabel="Shortcuts"
                  triggerAriaLabel="Markdown keyboard shortcuts"
                  triggerTooltip="View Markdown editor keyboard shortcuts"
                  triggerIcon={<Keyboard className="w-3.5 h-3.5" aria-hidden="true" />}
                  width={320}
                >
                  <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 font-mono text-[11px] items-center">
                    <span className="text-zinc-200"><kbd className="ctb-kbd">###</kbd> <kbd className="ctb-kbd">Tab</kbd></span><span className="text-zinc-400">Expand heading</span>
                    <span className="text-zinc-200"><kbd className="ctb-kbd">Ctrl+Space</kbd></span><span className="text-zinc-400">Helper menu</span>
                    <span className="text-zinc-200"><kbd className="ctb-kbd">Alt+↑/↓</kbd></span><span className="text-zinc-400">Move line</span>
                    <span className="text-zinc-200"><kbd className="ctb-kbd">Alt+Shift+↑/↓</kbd></span><span className="text-zinc-400">Duplicate line</span>
                    <span className="text-zinc-200"><kbd className="ctb-kbd">Ctrl+Shift+K</kbd></span><span className="text-zinc-400">Delete line</span>
                    <span className="text-zinc-200"><kbd className="ctb-kbd">Ctrl+/</kbd></span><span className="text-zinc-400">Toggle comment</span>
                    <span className="text-zinc-200"><kbd className="ctb-kbd">Ctrl+B/I/U/K</kbd></span><span className="text-zinc-400">Format / link</span>
                    <span className="text-zinc-200"><kbd className="ctb-kbd">Ctrl+F/H/D</kbd></span><span className="text-zinc-400">Find &amp; select</span>
                  </div>
                </ToolbarPopover>
              ),
            },
          ]}
        />
      ),
    },
  ];

  return (
    <div ref={editorRef} className="w-full h-full flex-1 flex flex-col min-h-0">
      <input
        ref={fileInputRef}
        type="file"
        accept=".md,.markdown,.txt,text/markdown,text/plain"
        className="sr-only"
        onChange={e => {
          const picked = e.target.files?.[0];
          if (picked) void handleLoadMarkdownFile(picked);
          e.target.value = '';
        }}
      />
      <WorkspaceShell
        className="workspace-shell--embedded markdown-editor-shell"
        title="Markdown Studio"
        fileName={documentTitle}
        fileMeta={`${linesCount} lines · ${wordsCount} words`}
        onExit={onGoHome ?? (() => {})}
        onUndo={handleUndo}
        onRedo={handleRedo}
        canUndo={canUndo}
        canRedo={canRedo}
        onQuickSave={handleDownloadMdFile}
        modeSwitcher={
          onSelectTool ? (
            <ToolModeSwitcher
              label="PDF sections"
              activeId="pdf-word-to-pdf"
              options={[
                { id: 'pdf-edit', label: 'Edit' },
                { id: 'pdf-organize', label: 'Tools' },
                { id: 'pdf-word-to-pdf', label: 'Markdown' },
              ]}
              onSelect={onSelectTool}
            />
          ) : undefined
        }
        ribbonTabs={ribbonTabs}
        activeRibbonTab={activeRibbonTab}
        onRibbonTabChange={setActiveRibbonTab}
      >
        {exportedFileName && <ExportNotice fileName={exportedFileName} onDismiss={() => setExportedFileName(null)} />}
        {errorMessage && (
          <div className="p-3 bg-[#151615] border-b border-[var(--hw-border)] shrink-0">
            <ErrorBanner
              message={errorMessage}
              onDismiss={() => setErrorMessage(null)}
              onRetry={handleExportPdf}
            />
          </div>
        )}

        {/* Main Workspace Stage + Centered View Mode Notch */}
        <div className="markdown-editor__stage-wrap">
          <div
            className={`markdown-editor__workspace markdown-editor__workspace--${viewMode} ${swapPanes && viewMode === 'split' ? 'is-swapped' : ''}`}
            onDragOver={e => {
              e.preventDefault();
              setIsDragActive(true);
            }}
            onDragLeave={e => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                setIsDragActive(false);
              }
            }}
            onDrop={e => {
              e.preventDefault();
              setIsDragActive(false);
              const dropped = e.dataTransfer.files?.[0];
              if (dropped) void handleLoadMarkdownFile(dropped);
            }}
          >
            {isDragActive && (
              <div className="markdown-drop-overlay" role="status">
                <div className="px-6 py-4 bg-[#151615] border border-[#ececed] font-mono text-xs uppercase tracking-widest text-white">
                  Drop .MD or .TXT file to load
                </div>
              </div>
            )}

            {/* CodeMirror 6 Source Editor (VS Code Keybindings + Markdown Tab-Complete) */}
            {(viewMode === 'split' || viewMode === 'edit') && (
              <div className="markdown-source-pane">
                <MarkdownCodeEditor
                  ref={codeEditorRef}
                  value={markdown}
                  onChange={commitMarkdown}
                  onCursorChange={(line, col) => setCursorPos({ line, col })}
                  onHistoryChange={(nextUndo, nextRedo) => {
                    setCanUndo(nextUndo);
                    setCanRedo(nextRedo);
                  }}
                  onScrollProgress={
                    viewMode === 'split' && syncScrollEnabled
                      ? progress => setSplitScrollProgress(progress)
                      : undefined
                  }
                  onQuickSave={handleDownloadMdFile}
                  showLineNumbers={showLineNumbers}
                  wordWrap={wordWrapEnabled}
                />
              </div>
            )}

            {/* Live PDF Sheet Preview (Optimized zero-flash + Copyable TextLayer) */}
            {viewMode !== 'edit' && (
              <div className="markdown-pdf-preview" aria-busy={!ready && !failed}>
                {(!ready || failed || Boolean(compiled?.warnings.length)) && (
                  <div className={`markdown-pdf-notice ${failed ? 'is-error' : ''}`} role="status">
                    {failed ? compileError.message : !ready ? 'Updating PDF preview...' : null}
                    {failed && <button type="button" className="underline ml-2 cursor-pointer" onClick={() => setRetry(value => value + 1)}>Retry</button>}
                    {ready && compiled?.warnings.map(warning => <p key={warning}>{warning}</p>)}
                  </div>
                )}
                {compiled && (
                  <MarkdownPdfPreview
                    blob={compiled.blob}
                    zoom={previewZoom}
                    onZoomChange={setPreviewZoom}
                    scrollProgress={viewMode === 'split' && syncScrollEnabled ? splitScrollProgress : undefined}
                    onScrollProgress={viewMode === 'split' && syncScrollEnabled ? syncEditorScroll : undefined}
                  />
                )}
                <div className="workspace-floating-zoom">
                  <WorkspaceZoomControls
                    value={previewZoom}
                    onChange={setPreviewZoom}
                    min={40}
                    max={400}
                    step={10}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Center-Bottom Notch View Switcher: Write (left) · Split (middle) · Preview (right) */}
          <div className="markdown-view-notch" role="group" aria-label="Workspace view">
            <ViewModeButton mode="edit" activeMode={viewMode} label="Write" Icon={Edit3} onSelect={setViewMode} />
            <ViewModeButton mode="split" activeMode={viewMode} label="Split" Icon={Columns2} onSelect={setViewMode} />
            <ViewModeButton mode="preview" activeMode={viewMode} label="Preview" Icon={Eye} onSelect={setViewMode} />
          </div>
        </div>

        {/* Unified Bottom Hardware Action Strip */}
        <footer className="workspace-bottom-strip">
          <div className="flex items-center gap-3 font-mono text-[11px] text-zinc-400 min-w-0">
            <span className="inline-flex items-center gap-2 text-zinc-200 shrink-0">
              <i
                className={`w-1.5 h-1.5 inline-block ${failed ? 'bg-[#ff4d2e]' : ready ? 'bg-[#2ce583]' : 'bg-[#f5b82e]'}`}
                aria-hidden="true"
              />
              <span>{failed ? 'Preview error' : ready ? 'Ready to download' : 'Compiling PDF...'}</span>
            </span>
            <span className="text-zinc-600 hidden sm:inline">|</span>
            <span className="hidden sm:inline shrink-0">Ln {cursorPos.line}, Col {cursorPos.col}</span>
            <span className="text-zinc-600 hidden md:inline">·</span>
            <span className="hidden md:inline shrink-0"><strong>{wordsCount}</strong> words</span>
            <span className="hidden lg:inline shrink-0"><strong>{charsCount}</strong> chars</span>
            <span className="hidden lg:inline shrink-0">~{readTimeMin} min read</span>
          </div>

          <div className="workspace-bottom-strip__actions">
            <button
              type="button"
              aria-label="Copy Markdown"
              onClick={handleCopyMarkdown}
              className={`h-8 px-3 border font-mono text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                copied
                  ? 'bg-[#2ce583] text-[#151615] border-[#2ce583]'
                  : 'bg-[#151615] text-zinc-200 border-[var(--hw-border)] hover:text-white hover:border-[var(--hw-border-strong)]'
              }`}
              title="Copy Markdown"
            >
              {copied ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>

            <button
              type="button"
              aria-label="Download Markdown"
              onClick={handleDownloadMdFile}
              className="h-8 px-3 border border-[var(--hw-border)] bg-[#151615] hover:border-[var(--hw-border-strong)] hover:text-white text-zinc-200 font-mono text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              title="Download Markdown"
            >
              <FileText className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Markdown</span>
            </button>

            <SlideCommit
              label="Slide to Export PDF"
              doneLabel="Building PDF..."
              processing={isExporting}
              disabled={isExporting || !ready}
              onConfirm={() => handleExportPdf()}
              trackColor="#151615"
              handleColor="#ececed"
              successColor="#2ce583"
              radius={0}
              className="font-mono text-xs"
            />
          </div>
        </footer>
      </WorkspaceShell>
    </div>
  );
};
