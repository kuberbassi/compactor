import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MarkdownEditor } from '../pages/PdfTools/MarkdownEditor';
import { MarkdownCodeEditor, type MarkdownCodeEditorHandle } from '../pages/PdfTools/components/MarkdownCodeEditor';
import { nextPreviewZoom } from '../utils/markdownPreviewZoom';
import { compileMarkdownPdf, markdownPdfDefinition } from '../utils/markdownPdf';

vi.mock('../utils/markdownPdf', async importOriginal => {
  const actual = await importOriginal<typeof import('../utils/markdownPdf')>();
  return {
    ...actual,
    compileMarkdownPdf: vi.fn(),
  };
});
vi.mock('../pages/PdfTools/components/MarkdownPdfPreview', async importOriginal => {
  const actual = await importOriginal<typeof import('../pages/PdfTools/components/MarkdownPdfPreview')>();
  return { ...actual, MarkdownPdfPreview: ({ blob }: { blob: Blob }) => <output data-testid="pdf-preview">{blob.size}</output> };
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Markdown editor workflow', () => {
  it('keeps wheel zoom within 60% and 250%', () => {
    expect(nextPreviewZoom(1, 100_000)).toBe(0.6);
    expect(nextPreviewZoom(1, -100_000)).toBe(2.5);
    expect(nextPreviewZoom(1, -100)).toBeGreaterThan(1);
    expect(nextPreviewZoom(1, 100)).toBeLessThan(1);
  });

  it('previews, quick-saves .md, and downloads compiled PDF from button and shortcut', async () => {
    const pdfBlob = new Blob(['real-pdf-bytes'], { type: 'application/pdf' });
    vi.mocked(compileMarkdownPdf).mockResolvedValue({ blob: pdfBlob, warnings: [] });
    const createObjectURL = vi.fn((_obj: Blob | MediaSource) => 'blob:compiled-pdf');
    vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL: vi.fn() });
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    render(<MarkdownEditor initialContent="# Verified" onGoHome={vi.fn()} />);
    expect(await screen.findByTestId('pdf-preview')).toHaveTextContent(String(pdfBlob.size));

    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(screen.getByRole('button', { name: 'Reset zoom to 100%, current zoom 110%' })).toHaveTextContent('110%');

    // Quick Save exports .md instead of PDF
    fireEvent.click(screen.getByRole('button', { name: 'Quick save' }));
    const savedMdBlob = createObjectURL.mock.calls.at(-1)?.[0] as Blob;
    expect(savedMdBlob.type).toContain('text/markdown');

    const download = screen.getByRole('slider', { name: /slide to export pdf/i });
    await waitFor(() => expect(download).not.toHaveAttribute('aria-disabled', 'true'));
    fireEvent.keyDown(download, { key: 'End' });
    await waitFor(() => expect(createObjectURL).toHaveBeenLastCalledWith(pdfBlob));

    screen.getByRole('textbox', { name: 'Markdown source' }).focus();
    fireEvent.keyDown(window, { key: 'p', ctrlKey: true });
    expect(createObjectURL).toHaveBeenLastCalledWith(pdfBlob);
    expect(anchorClick).toHaveBeenCalledTimes(3);
  });

  it('renders centered Write · Split · Preview notch order and supports Underline + CodeMirror history & line numbers', async () => {
    const pdfBlob = new Blob(['real-pdf-bytes'], { type: 'application/pdf' });
    vi.mocked(compileMarkdownPdf).mockResolvedValue({ blob: pdfBlob, warnings: [] });

    const { container } = render(<MarkdownEditor initialContent="Hello" onGoHome={vi.fn()} />);
    expect(await screen.findByTestId('pdf-preview')).toBeInTheDocument();

    // Notch order: Write (left), Split (middle), Preview (right)
    const viewGroup = screen.getByRole('group', { name: 'Workspace view' });
    const viewLabels = Array.from(viewGroup.querySelectorAll('button')).map(b => b.textContent?.trim());
    expect(viewLabels).toEqual(['Write', 'Split', 'Preview']);
    expect(viewGroup.className).toContain('markdown-view-notch');

    // Bold wraps fallback text, then Underline wraps the active 'bold text' selection (IDE behavior)
    const boldBtn = screen.getByRole('button', { name: 'Bold' });
    const underlineBtn = screen.getByRole('button', { name: 'Underline' });
    fireEvent.click(boldBtn);
    const textbox = screen.getByRole('textbox', { name: 'Markdown source' });
    expect(textbox.textContent).toContain('**bold text**');
    fireEvent.click(underlineBtn);
    expect(textbox.textContent).toContain('**<u>bold text</u>**');

    // Undo / Redo via CodeMirror history
    const undoBtn = screen.getByRole('button', { name: 'Undo' });
    await waitFor(() => expect(undoBtn).toBeEnabled());
    fireEvent.click(undoBtn);
    expect(textbox.textContent).not.toContain('<u>');

    const redoBtn = screen.getByRole('button', { name: 'Redo' });
    await waitFor(() => expect(redoBtn).toBeEnabled());
    fireEvent.click(redoBtn);
    expect(textbox.textContent).toContain('**<u>bold text</u>**');

    // Line Numbers toggle + absence of duplicate Save .MD in ribbon
    fireEvent.click(screen.getByRole('tab', { name: /document & view/i }));
    expect(screen.queryByRole('button', { name: /save \.md/i })).not.toBeInTheDocument();
    const lineNumBtn = screen.getByRole('button', { name: /line numbers/i });
    expect(container.querySelector('.cm-lineNumbers')).toBeInTheDocument();
    fireEvent.click(lineNumBtn);
    expect(container.querySelector('.cm-lineNumbers')).not.toBeInTheDocument();
  });

  it('supports Markdown Tab-complete (###, table, todo) and VS Code formatting shortcuts', () => {
    const editorRef = createRef<MarkdownCodeEditorHandle>();
    let currentValue = '###';
    render(
      <MarkdownCodeEditor
        ref={editorRef}
        value={currentValue}
        onChange={val => {
          currentValue = val;
        }}
        showLineNumbers={true}
        wordWrap={true}
      />,
    );

    editorRef.current!.selectRangeForTest(3, 3);
    editorRef.current!.triggerKeyForTest({ key: 'Tab' });
    expect(currentValue).toBe('### ');

    // Toggle underline & bold around selected range via shortcuts
    editorRef.current!.insertSnippet('Heading');
    editorRef.current!.selectRangeForTest(4, 11);
    editorRef.current!.triggerKeyForTest({ key: 'u', ctrlKey: true });
    expect(currentValue).toBe('### <u>Heading</u>');
    editorRef.current!.triggerKeyForTest({ key: 'u', ctrlKey: true });
    expect(currentValue).toBe('### Heading');
  });

  it('supports VS Code line shortcuts (Alt+Up/Down, Shift+Alt+Up/Down, Ctrl+Shift+K, Ctrl+/, Ctrl+H) and Tab cycling in autocomplete helper', async () => {
    const editorRef = createRef<MarkdownCodeEditorHandle>();
    let currentValue = 'First\nSecond';
    const { container } = render(
      <MarkdownCodeEditor
        ref={editorRef}
        value={currentValue}
        onChange={val => {
          currentValue = val;
        }}
        showLineNumbers={true}
        wordWrap={true}
      />,
    );

    editorRef.current!.selectRangeForTest(1, 1);
    editorRef.current!.triggerKeyForTest({ key: 'ArrowDown', altKey: true });
    expect(currentValue).toBe('Second\nFirst');

    editorRef.current!.triggerKeyForTest({ key: 'ArrowUp', altKey: true });
    expect(currentValue).toBe('First\nSecond');

    editorRef.current!.triggerKeyForTest({ key: 'ArrowDown', altKey: true, shiftKey: true });
    expect(currentValue).toBe('First\nFirst\nSecond');

    editorRef.current!.triggerKeyForTest({ key: 'ArrowUp', altKey: true, shiftKey: true });
    expect(currentValue).toBe('First\nFirst\nFirst\nSecond');

    editorRef.current!.selectRangeForTest(1, 1);
    editorRef.current!.triggerKeyForTest({ key: 'k', ctrlKey: true, shiftKey: true });
    expect(currentValue).toBe('First\nFirst\nSecond');
    editorRef.current!.selectRangeForTest(1, 1);
    editorRef.current!.triggerKeyForTest({ key: 'k', ctrlKey: true, shiftKey: true });
    expect(currentValue).toBe('First\nSecond');

    // Ctrl+/ toggles Markdown block comments on the active line
    editorRef.current!.selectRangeForTest(1, 1);
    editorRef.current!.triggerKeyForTest({ key: '/', ctrlKey: true });
    expect(currentValue).toBe('<!-- First -->\nSecond');
    editorRef.current!.triggerKeyForTest({ key: '/', ctrlKey: true });
    expect(currentValue).toBe('First\nSecond');

    // Ctrl+H opens Find & Replace panel
    editorRef.current!.triggerKeyForTest({ key: 'h', ctrlKey: true });
    expect(container.querySelector('.cm-search input[name="replace"]')).toBeInTheDocument();

    // Ctrl+K inserts Markdown link & Ctrl+Shift+S toggles strikethrough
    editorRef.current!.selectRangeForTest(0, 5);
    editorRef.current!.triggerKeyForTest({ key: 'k', ctrlKey: true });
    expect(currentValue).toBe('[First](https://example.com)\nSecond');
    editorRef.current!.undo();
    expect(currentValue).toBe('First\nSecond');
    editorRef.current!.selectRangeForTest(0, 5);
    editorRef.current!.triggerKeyForTest({ key: 's', ctrlKey: true, shiftKey: true });
    expect(currentValue).toBe('~~First~~\nSecond');
    editorRef.current!.triggerKeyForTest({ key: 's', ctrlKey: true, shiftKey: true });
    expect(currentValue).toBe('First\nSecond');

    // Ctrl+Shift+Enter inserts blank line above
    editorRef.current!.selectRangeForTest(currentValue.length, currentValue.length);
    editorRef.current!.triggerKeyForTest({ key: 'Enter', ctrlKey: true, shiftKey: true });
    expect(currentValue).toBe('First\n\nSecond');
    editorRef.current!.undo();
    expect(currentValue).toBe('First\nSecond');

    // Tab / Shift+Tab cycle through open autocomplete helper menu rather than immediately accepting
    editorRef.current!.selectRangeForTest(currentValue.length, currentValue.length);
    editorRef.current!.insertSnippet('\n/');
    editorRef.current!.openCompletionForTest();
    const listbox = await screen.findByRole('listbox');
    const initialOptions = Array.from(listbox.querySelectorAll('li'));
    expect(initialOptions.length).toBeGreaterThan(1);
    expect(initialOptions[0]).toHaveAttribute('aria-selected', 'true');

    editorRef.current!.triggerKeyForTest({ key: 'Tab' });
    await waitFor(() => {
      const opts = Array.from(screen.getByRole('listbox').querySelectorAll('li'));
      expect(opts[1]).toHaveAttribute('aria-selected', 'true');
    });

    editorRef.current!.triggerKeyForTest({ key: 'Tab', shiftKey: true });
    await waitFor(() => {
      const opts = Array.from(screen.getByRole('listbox').querySelectorAll('li'));
      expect(opts[0]).toHaveAttribute('aria-selected', 'true');
    });

    editorRef.current!.triggerKeyForTest({ key: 'Enter' });
    expect(currentValue).toContain('<u>');
  });

  it('compiles inline <u>underline</u> spans into pdfmake underlined text runs', () => {
    const def = markdownPdfDefinition('Hello <u>world</u> **again**', 'Test');
    const firstBlock = (def.content as any[])[0];
    const runs = firstBlock.text as Array<{ text: string; decoration?: string }>;
    const worldRun = runs.find(r => r.text === 'world');
    expect(worldRun?.decoration).toBe('underline');
  });
});
