import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
} from 'react';
import {
  Compartment,
  EditorSelection,
  EditorState,
  Prec,
} from '@codemirror/state';
import {
  crosshairCursor,
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  placeholder as cmPlaceholder,
  rectangularSelection,
} from '@codemirror/view';
import {
  copyLineDown,
  copyLineUp,
  defaultKeymap,
  deleteLine,
  history,
  historyKeymap,
  indentLess,
  indentMore,
  insertBlankLine,
  moveLineDown,
  moveLineUp,
  redo as cmRedo,
  redoDepth,
  selectLine,
  toggleComment,
  undo as cmUndo,
  undoDepth,
} from '@codemirror/commands';
import { markdown, markdownKeymap, markdownLanguage } from '@codemirror/lang-markdown';
import {
  bracketMatching,
  HighlightStyle,
  indentUnit,
  syntaxHighlighting,
} from '@codemirror/language';
import { tags } from '@lezer/highlight';
import {
  acceptCompletion,
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
  completionStatus,
  hasNextSnippetField,
  hasPrevSnippetField,
  moveCompletionSelection,
  nextSnippetField,
  prevSnippetField,
  snippetCompletion,
  startCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete';
import { highlightSelectionMatches, openSearchPanel, search, searchKeymap } from '@codemirror/search';
import { vscodeKeymap } from '@replit/codemirror-vscode-keymap';

export interface MarkdownCodeEditorHandle {
  focus: () => void;
  wrapSelection: (prefix: string, suffix?: string, fallback?: string) => void;
  prefixLines: (prefix: string) => void;
  insertSnippet: (snippet: string) => void;
  undo: () => void;
  redo: () => void;
  canUndo: () => boolean;
  canRedo: () => boolean;
  scrollToProgress: (progress: number) => void;
  selectRangeForTest: (from: number, to: number) => void;
  triggerKeyForTest: (opts: { key: string; ctrlKey?: boolean; shiftKey?: boolean; altKey?: boolean }) => void;
  openCompletionForTest: () => boolean;
}

interface MarkdownCodeEditorProps {
  value: string;
  onChange: (nextValue: string) => void;
  onCursorChange?: (line: number, col: number) => void;
  onHistoryChange?: (canUndo: boolean, canRedo: boolean) => void;
  onScrollProgress?: (progress: number) => void;
  onQuickSave?: () => void;
  showLineNumbers: boolean;
  wordWrap: boolean;
  placeholder?: string;
}

const MARKDOWN_COMPLETIONS: Completion[] = [
  snippetCompletion('# ${Title}', { label: '# Heading 1', detail: 'Top-level section title', type: 'keyword' }),
  snippetCompletion('## ${Section}', { label: '## Heading 2', detail: 'Major section header', type: 'keyword' }),
  snippetCompletion('### ${Subsection}', { label: '### Heading 3', detail: 'Subsection header', type: 'keyword' }),
  snippetCompletion('#### ${Detail}', { label: '#### Heading 4', detail: 'Small heading', type: 'keyword' }),
  snippetCompletion('<u>${underlined text}</u>', { label: '/underline', detail: 'Underlined text span', type: 'text' }),
  snippetCompletion('- [ ] ${Task item}\n- [x] ${Completed task}', { label: '- [ ] checklist', detail: 'Task list item', type: 'keyword' }),
  snippetCompletion('> **Note:** ${Important callout}', { label: '> callout', detail: 'Highlighted note callout', type: 'text' }),
  snippetCompletion('```${typescript}\n${// code}\n```', { label: '``` codeblock', detail: 'Fenced code block', type: 'snippet' }),
  snippetCompletion(
    '| ${Column 1} | ${Column 2} | ${Column 3} |\n| :--- | :---: | ---: |\n| ${Cell 1} | ${Cell 2} | ${Cell 3} |\n',
    { label: '| table', detail: '3-column GFM table', type: 'snippet' },
  ),
  snippetCompletion('---\n', { label: '--- hr', detail: 'Horizontal divider rule', type: 'keyword' }),
  snippetCompletion('[${link text}](${https://example.com})', { label: '/link', detail: 'Hyperlink', type: 'text' }),
  snippetCompletion('![${alt text}](${https://example.com/image.png})', { label: '/image', detail: 'Embedded image', type: 'text' }),
];

function markdownAutocompleteSource(context: CompletionContext): CompletionResult | null {
  const match = context.matchBefore(/(?:^|\s)(?:#{1,6}|\/[a-z0-9]*|```|---|-?\s*\[|\|)$/i);
  if (!match && !context.explicit) return null;
  const trimmed = match ? match.text.trimStart() : '';
  const from = match ? match.to - trimmed.length : context.pos;
  const query = trimmed.toLowerCase();

  const filtered = query
    ? MARKDOWN_COMPLETIONS.filter(item => item.label.toLowerCase().includes(query) || (item.detail?.toLowerCase().includes(query) ?? false))
    : MARKDOWN_COMPLETIONS;

  if (filtered.length === 0) return null;
  return {
    from,
    options: filtered,
    filter: false,
  };
}

const PREFIX_TAB_EXPANSIONS: Array<{ pattern: RegExp; build: (m: RegExpMatchArray) => { text: string; cursorOffsetFromStart?: number } }> = [
  { pattern: /^(#{1,6})$/, build: (m) => ({ text: `${m[1]} ` }) },
  { pattern: /^([-*+])$/, build: (m) => ({ text: `${m[1]} ` }) },
  { pattern: /^(\d+\.)$/, build: (m) => ({ text: `${m[1]} ` }) },
  { pattern: /^(>)$/, build: () => ({ text: '> ' }) },
  { pattern: /^(?:-?\s*\[\s*\]|todo)$/i, build: () => ({ text: '- [ ] ' }) },
  { pattern: /^(?:callout|note)$/i, build: () => ({ text: '> **Note:** ' }) },
  { pattern: /^(?:hr|---)$/i, build: () => ({ text: '---\n' }) },
  { pattern: /^table$/i, build: () => ({ text: '| Header 1 | Header 2 | Header 3 |\n| :--- | :---: | ---: |\n| Cell 1 | Cell 2 | Cell 3 |\n', cursorOffsetFromStart: 2 }) },
  { pattern: /^(?:```|code)$/i, build: () => ({ text: '```typescript\n\n```', cursorOffsetFromStart: 14 }) },
  { pattern: /^link$/i, build: () => ({ text: '[link text](https://example.com)', cursorOffsetFromStart: 1 }) },
  { pattern: /^img$/i, build: () => ({ text: '![alt text](https://example.com/image.png)', cursorOffsetFromStart: 2 }) },
];

function handleMarkdownSmartTab(view: EditorView): boolean {
  if (completionStatus(view.state) === 'active') {
    moveCompletionSelection(true)(view);
    return true;
  }

  if (hasNextSnippetField(view.state)) {
    return nextSnippetField(view);
  }

  const sel = view.state.selection.main;
  if (sel.empty) {
    const line = view.state.doc.lineAt(sel.head);
    const beforeCursor = line.text.slice(0, sel.head - line.from);
    for (const rule of PREFIX_TAB_EXPANSIONS) {
      const m = beforeCursor.match(rule.pattern);
      if (m) {
        const replacement = rule.build(m);
        const anchor =
          replacement.cursorOffsetFromStart !== undefined
            ? line.from + replacement.cursorOffsetFromStart
            : line.from + replacement.text.length;
        view.dispatch({
          changes: { from: line.from, to: sel.head, insert: replacement.text },
          selection: EditorSelection.cursor(anchor),
          scrollIntoView: true,
        });
        return true;
      }
    }
  }

  return indentMore(view);
}

function handleMarkdownShiftTab(view: EditorView): boolean {
  if (completionStatus(view.state) === 'active') {
    moveCompletionSelection(false)(view);
    return true;
  }
  if (hasPrevSnippetField(view.state)) {
    return prevSnippetField(view);
  }
  return indentLess(view);
}

function insertLineAbove(view: EditorView): boolean {
  const sel = view.state.selection.main;
  const line = view.state.doc.lineAt(sel.head);
  const indentMatch = line.text.match(/^\s*/)?.[0] ?? '';
  view.dispatch({
    changes: { from: line.from, to: line.from, insert: `${indentMatch}\n` },
    selection: EditorSelection.cursor(line.from + indentMatch.length),
    scrollIntoView: true,
  });
  return true;
}

function openReplacePanel(view: EditorView): boolean {
  openSearchPanel(view);
  const focusReplace = () => {
    const replaceInput = view.dom.querySelector<HTMLInputElement>('.cm-search input[name="replace"]');
    if (replaceInput) {
      replaceInput.focus();
      replaceInput.select();
    }
  };
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(focusReplace);
  } else {
    focusReplace();
  }
  return true;
}

// Strip multi-stroke `Mod-k Mod-*` chords from vscodeKeymap so `Mod-k` (Insert Link)
// never triggers CodeMirror's fatal prefix/binding conflict inside `buildKeymap`.
const filteredVscodeKeymap = vscodeKeymap.filter(
  (binding) => !binding.key?.startsWith('Mod-k '),
);

function toggleInlineWrap(view: EditorView, prefix: string, suffix: string, fallback: string): boolean {
  const tr = view.state.changeByRange((range) => {
    const selected = view.state.sliceDoc(range.from, range.to);
    if (!range.empty && selected.startsWith(prefix) && selected.endsWith(suffix) && selected.length >= prefix.length + suffix.length) {
      const inner = selected.slice(prefix.length, selected.length - suffix.length);
      return {
        changes: { from: range.from, to: range.to, insert: inner },
        range: EditorSelection.range(range.from, range.from + inner.length),
      };
    }

    const beforeDoc = view.state.sliceDoc(Math.max(0, range.from - prefix.length), range.from);
    const afterDoc = view.state.sliceDoc(range.to, Math.min(view.state.doc.length, range.to + suffix.length));
    if (beforeDoc === prefix && afterDoc === suffix) {
      return {
        changes: [
          { from: range.from - prefix.length, to: range.from, insert: '' },
          { from: range.to, to: range.to + suffix.length, insert: '' },
        ],
        range: EditorSelection.range(range.from - prefix.length, range.to - prefix.length),
      };
    }

    const content = selected || fallback;
    const inserted = `${prefix}${content}${suffix}`;
    return {
      changes: { from: range.from, to: range.to, insert: inserted },
      range: EditorSelection.range(range.from + prefix.length, range.from + prefix.length + content.length),
    };
  });

  view.dispatch(tr, { scrollIntoView: true });
  return true;
}

const compactorMarkdownTheme = EditorView.theme(
  {
    '&': {
      height: '100%',
      width: '100%',
      backgroundColor: '#141514',
      color: '#ececed',
      fontFamily: 'var(--font-mono)',
      fontSize: '0.86rem',
    },
    '.cm-scroller': {
      overflow: 'auto',
      fontFamily: 'var(--font-mono)',
      lineHeight: '1.65',
      scrollbarWidth: 'thin',
      scrollbarColor: '#363936 transparent',
    },
    '.cm-content': {
      padding: '1.15rem 1.25rem',
      caretColor: '#ffffff',
      minHeight: '100%',
    },
    '.cm-cursor, .cm-dropCursor': {
      borderLeftColor: '#ffffff',
      borderLeftWidth: '2px',
    },
    '&.cm-focused': {
      outline: 'none',
    },
    '.cm-selectionBackground, ::selection': {
      backgroundColor: 'rgba(44, 229, 131, 0.22) !important',
    },
    '.cm-activeLine': {
      backgroundColor: 'rgba(255, 255, 255, 0.03)',
    },
    '.cm-gutters': {
      backgroundColor: '#121312',
      color: '#5a5e5a',
      borderRight: '1px solid var(--hw-border)',
      fontFamily: 'var(--font-mono)',
      fontSize: '0.76rem',
      userSelect: 'none',
    },
    '.cm-lineNumbers .cm-gutterElement': {
      padding: '0 0.6rem 0 0.55rem',
      minWidth: '2.9rem',
    },
    '.cm-activeLineGutter': {
      backgroundColor: '#181918',
      color: '#ececed',
      fontWeight: '700',
    },
    '.cm-tooltip': {
      backgroundColor: '#181918',
      border: '1px solid var(--hw-border-strong)',
      borderRadius: '0',
      color: '#ececed',
      fontFamily: 'var(--font-mono)',
      fontSize: '0.75rem',
      boxShadow: '0 14px 36px rgba(0, 0, 0, 0.55)',
    },
    '.cm-tooltip-autocomplete ul li[aria-selected]': {
      backgroundColor: '#ececed',
      color: '#151615',
    },
    '.cm-completionDetail': {
      opacity: '0.72',
      marginLeft: '0.75rem',
    },
    '.cm-panels': {
      backgroundColor: '#181918',
      color: '#ececed',
      borderTop: '1px solid var(--hw-border)',
      borderBottom: '1px solid var(--hw-border)',
    },
    '.cm-panel.cm-search input, .cm-panel.cm-search button': {
      backgroundColor: '#141514',
      color: '#ececed',
      border: '1px solid var(--hw-border)',
      fontFamily: 'var(--font-mono)',
      fontSize: '0.75rem',
    },
    '.cm-matchingBracket': {
      backgroundColor: 'rgba(255, 255, 255, 0.12)',
      outline: '1px solid rgba(255, 255, 255, 0.3)',
    },
    '.cm-selectionMatch': {
      backgroundColor: 'rgba(255, 77, 46, 0.16)',
    },
  },
  { dark: true },
);

const compactorMarkdownHighlight = HighlightStyle.define([
  { tag: tags.heading1, color: '#ffffff', fontWeight: '700', fontSize: '1.18em' },
  { tag: tags.heading2, color: '#f4f4f5', fontWeight: '700', fontSize: '1.1em' },
  { tag: [tags.heading3, tags.heading4, tags.heading5, tags.heading6], color: '#e4e4e7', fontWeight: '700' },
  { tag: tags.strong, color: '#ffffff', fontWeight: '700' },
  { tag: tags.emphasis, color: '#e4e4e7', fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through', color: '#9ca3af' },
  { tag: [tags.link, tags.url], color: '#7dd3fc', textDecoration: 'underline' },
  { tag: [tags.monospace, tags.processingInstruction], color: '#2ce583' },
  { tag: [tags.quote, tags.meta], color: '#a1a1aa', fontStyle: 'italic' },
  { tag: [tags.list, tags.punctuation], color: '#ff6b4a' },
  { tag: tags.tagName, color: '#fbbf24' },
]);

export const MarkdownCodeEditor = forwardRef<MarkdownCodeEditorHandle, MarkdownCodeEditorProps>(
  (
    {
      value,
      onChange,
      onCursorChange,
      onHistoryChange,
      onScrollProgress,
      onQuickSave,
      showLineNumbers,
      wordWrap,
      placeholder = 'Start writing Markdown...',
    },
    ref,
  ) => {
    const hostRef = useRef<HTMLDivElement>(null);
    const viewRef = useRef<EditorView | null>(null);
    const lineNumbersComp = useRef(new Compartment()).current;
    const wordWrapComp = useRef(new Compartment()).current;
    const suppressExternalSyncRef = useRef(false);
    const suppressScrollReportRef = useRef(false);

    const callbacksRef = useRef({
      onChange,
      onCursorChange,
      onHistoryChange,
      onScrollProgress,
      onQuickSave,
    });
    callbacksRef.current = {
      onChange,
      onCursorChange,
      onHistoryChange,
      onScrollProgress,
      onQuickSave,
    };

    const emitMetrics = (view: EditorView) => {
      const pos = view.state.selection.main.head;
      const line = view.state.doc.lineAt(pos);
      callbacksRef.current.onCursorChange?.(line.number, pos - line.from + 1);
      callbacksRef.current.onHistoryChange?.(undoDepth(view.state) > 0, redoDepth(view.state) > 0);
    };

    useEffect(() => {
      const host = hostRef.current;
      if (!host) return;

      const shortcutKeymap = Prec.highest(
        keymap.of([
          {
            key: 'Mod-b',
            preventDefault: true,
            run: (view) => toggleInlineWrap(view, '**', '**', 'bold text'),
          },
          {
            key: 'Mod-i',
            preventDefault: true,
            run: (view) => toggleInlineWrap(view, '*', '*', 'italic text'),
          },
          {
            key: 'Mod-u',
            preventDefault: true,
            run: (view) => toggleInlineWrap(view, '<u>', '</u>', 'underlined text'),
          },
          {
            key: 'Mod-Shift-s',
            preventDefault: true,
            stopPropagation: true,
            run: (view) => toggleInlineWrap(view, '~~', '~~', 'strikethrough'),
          },
          {
            key: 'Mod-k',
            preventDefault: true,
            stopPropagation: true,
            run: (view) => toggleInlineWrap(view, '[', '](https://example.com)', 'link text'),
          },
          {
            key: 'Mod-`',
            preventDefault: true,
            run: (view) => toggleInlineWrap(view, '`', '`', 'code'),
          },
          {
            key: 'Mod-s',
            preventDefault: true,
            stopPropagation: true,
            run: () => {
              callbacksRef.current.onQuickSave?.();
              return true;
            },
          },
          {
            key: 'Mod-h',
            scope: 'editor search-panel',
            preventDefault: true,
            stopPropagation: true,
            run: openReplacePanel,
          },
          {
            key: 'Alt-ArrowUp',
            preventDefault: true,
            stopPropagation: true,
            run: moveLineUp,
          },
          {
            key: 'Alt-ArrowDown',
            preventDefault: true,
            stopPropagation: true,
            run: moveLineDown,
          },
          {
            key: 'Shift-Alt-ArrowUp',
            preventDefault: true,
            stopPropagation: true,
            run: copyLineUp,
          },
          {
            key: 'Shift-Alt-ArrowDown',
            preventDefault: true,
            stopPropagation: true,
            run: copyLineDown,
          },
          {
            key: 'Mod-Shift-k',
            preventDefault: true,
            stopPropagation: true,
            run: deleteLine,
          },
          {
            key: 'Mod-l',
            preventDefault: true,
            run: selectLine,
          },
          {
            key: 'Mod-Enter',
            preventDefault: true,
            run: insertBlankLine,
          },
          {
            key: 'Mod-Shift-Enter',
            preventDefault: true,
            run: insertLineAbove,
          },
          {
            key: 'Mod-/',
            preventDefault: true,
            run: toggleComment,
          },
          {
            key: 'Ctrl-Space',
            preventDefault: true,
            run: startCompletion,
          },
          {
            key: 'Enter',
            run: (view) => (completionStatus(view.state) === 'active' ? acceptCompletion(view) : false),
          },
          {
            key: 'Tab',
            preventDefault: true,
            run: handleMarkdownSmartTab,
          },
          {
            key: 'Shift-Tab',
            preventDefault: true,
            run: handleMarkdownShiftTab,
          },
        ]),
      );

      const startState = EditorState.create({
        doc: value,
        extensions: [
          EditorView.contentAttributes.of({
            'aria-label': 'Markdown source',
            spellcheck: 'false',
          }),
          cmPlaceholder(placeholder),
          lineNumbersComp.of(showLineNumbers ? [lineNumbers(), highlightActiveLineGutter()] : []),
          wordWrapComp.of(wordWrap ? EditorView.lineWrapping : []),
          history(),
          drawSelection(),
          dropCursor(),
          EditorState.allowMultipleSelections.of(true),
          indentUnit.of('  '),
          bracketMatching(),
          closeBrackets(),
          highlightActiveLine(),
          highlightSelectionMatches(),
          rectangularSelection(),
          crosshairCursor(),
          search({ top: true }),
          markdown({ base: markdownLanguage }),
          markdownLanguage.data.of({ commentTokens: { block: { open: '<!--', close: '-->' } } }),
          syntaxHighlighting(compactorMarkdownHighlight),
          compactorMarkdownTheme,
          autocompletion({
            override: [markdownAutocompleteSource],
            activateOnTyping: true,
            defaultKeymap: true,
            interactionDelay: 0,
          }),
          shortcutKeymap,
          keymap.of([
            ...closeBracketsKeymap,
            ...completionKeymap,
            ...markdownKeymap,
            ...filteredVscodeKeymap,
            ...searchKeymap,
            ...historyKeymap,
            ...defaultKeymap,
          ]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              const nextDoc = update.state.doc.toString();
              suppressExternalSyncRef.current = true;
              callbacksRef.current.onChange(nextDoc);
              queueMicrotask(() => {
                suppressExternalSyncRef.current = false;
              });
            }
            if (update.docChanged || update.selectionSet) {
              emitMetrics(update.view);
            }
          }),
        ],
      });

      const view = new EditorView({
        state: startState,
        parent: host,
      });
      viewRef.current = view;
      emitMetrics(view);

      const scroller = view.scrollDOM;
      const handleScroll = () => {
        if (suppressScrollReportRef.current) return;
        const maxScroll = scroller.scrollHeight - scroller.clientHeight;
        callbacksRef.current.onScrollProgress?.(maxScroll > 0 ? scroller.scrollTop / maxScroll : 0);
      };
      scroller.addEventListener('scroll', handleScroll, { passive: true });

      return () => {
        scroller.removeEventListener('scroll', handleScroll);
        view.destroy();
        viewRef.current = null;
      };
      // Mount once cleanly; dynamic props sync via Compartments and dispatch
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Sync external value mutations (template change, file load, clear button) without blowing away cursor unnecessarily
    useEffect(() => {
      const view = viewRef.current;
      if (!view || suppressExternalSyncRef.current) return;
      const current = view.state.doc.toString();
      if (current === value) return;
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
      });
      emitMetrics(view);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [value]);

    // Live reconfigure line numbers gutter
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({
        effects: lineNumbersComp.reconfigure(
          showLineNumbers ? [lineNumbers(), highlightActiveLineGutter()] : [],
        ),
      });
    }, [lineNumbersComp, showLineNumbers]);

    // Live reconfigure word wrapping
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({
        effects: wordWrapComp.reconfigure(wordWrap ? EditorView.lineWrapping : []),
      });
    }, [wordWrap, wordWrapComp]);

    useImperativeHandle(ref, () => ({
      focus: () => viewRef.current?.focus(),

      wrapSelection: (prefix, suffix = '', fallback = '') => {
        const view = viewRef.current;
        if (!view) return;
        toggleInlineWrap(view, prefix, suffix, fallback);
        view.focus();
      },

      prefixLines: (prefix) => {
        const view = viewRef.current;
        if (!view) return;
        const sel = view.state.selection.main;
        const startLine = view.state.doc.lineAt(sel.from).number;
        const endLine = view.state.doc.lineAt(sel.to).number;
        const changes: Array<{ from: number; to: number; insert: string }> = [];
        for (let ln = startLine; ln <= endLine; ln++) {
          const line = view.state.doc.line(ln);
          changes.push({ from: line.from, to: line.from, insert: prefix });
        }
        view.dispatch({ changes, scrollIntoView: true });
        view.focus();
      },

      insertSnippet: (snippet) => {
        const view = viewRef.current;
        if (!view) return;
        const sel = view.state.selection.main;
        view.dispatch({
          changes: { from: sel.from, to: sel.to, insert: snippet },
          selection: EditorSelection.cursor(sel.from + snippet.length),
          scrollIntoView: true,
        });
        view.focus();
      },

      undo: () => {
        const view = viewRef.current;
        if (!view) return;
        cmUndo(view);
        emitMetrics(view);
      },

      redo: () => {
        const view = viewRef.current;
        if (!view) return;
        cmRedo(view);
        emitMetrics(view);
      },

      canUndo: () => (viewRef.current ? undoDepth(viewRef.current.state) > 0 : false),
      canRedo: () => (viewRef.current ? redoDepth(viewRef.current.state) > 0 : false),

      scrollToProgress: (progress: number) => {
        const view = viewRef.current;
        if (!view) return;
        const scroller = view.scrollDOM;
        const maxScroll = scroller.scrollHeight - scroller.clientHeight;
        if (maxScroll <= 0) return;
        const target = maxScroll * progress;
        if (Math.abs(scroller.scrollTop - target) <= 1) return;
        suppressScrollReportRef.current = true;
        scroller.scrollTop = target;
        requestAnimationFrame(() => {
          suppressScrollReportRef.current = false;
        });
      },

      selectRangeForTest: (from: number, to: number) => {
        const view = viewRef.current;
        if (!view) return;
        view.dispatch({ selection: EditorSelection.range(from, to) });
      },

      triggerKeyForTest: ({ key, ctrlKey, shiftKey, altKey }) => {
        const view = viewRef.current;
        if (!view) return;
        const normalizedKey =
          key.length === 1 && /^[a-z]$/i.test(key)
            ? shiftKey
              ? key.toUpperCase()
              : key.toLowerCase()
            : key;
        const keyCode =
          key === 'ArrowUp' ? 38
          : key === 'ArrowDown' ? 40
          : key === 'Enter' ? 13
          : key === 'Tab' ? 9
          : key === 'Escape' ? 27
          : key === ' ' ? 32
          : key === '/' ? 191
          : key === '`' ? 192
          : normalizedKey.length === 1 ? normalizedKey.toUpperCase().charCodeAt(0) : 0;
        view.contentDOM.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: normalizedKey,
            keyCode,
            which: keyCode,
            ctrlKey: Boolean(ctrlKey),
            shiftKey: Boolean(shiftKey),
            altKey: Boolean(altKey),
            bubbles: true,
            cancelable: true,
          }),
        );
      },

      openCompletionForTest: () => {
        const view = viewRef.current;
        return view ? startCompletion(view) : false;
      },
    }));

    return <div ref={hostRef} className="markdown-codemirror-host" />;
  },
);

MarkdownCodeEditor.displayName = 'MarkdownCodeEditor';
