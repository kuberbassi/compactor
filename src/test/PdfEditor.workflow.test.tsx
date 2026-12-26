import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { PdfEditor } from '../pages/PdfTools/PdfEditor';

const getDocument = vi.fn();
vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: { workerSrc: '' },
  getDocument: (...args: unknown[]) => getDocument(...args),
  TextLayer: class { render = vi.fn(async () => undefined); cancel = vi.fn(); },
}));
vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({ default: 'pdf-worker.js' }));
vi.mock('pdf-lib', () => ({ PDFDocument: { load: vi.fn(), create: vi.fn() } }));

describe('PdfEditor workflow', () => {
  beforeEach(() => {
    const viewport = { width: 612, height: 792, clone: vi.fn() };
    viewport.clone.mockReturnValue(viewport);
    const sourcePage = {
      getViewport: vi.fn(() => viewport),
      render: vi.fn(() => ({ promise: Promise.resolve() })),
      getTextContent: vi.fn(async () => ({ items: [], styles: {}, lang: null })),
    };
    getDocument.mockReturnValue({
      promise: Promise.resolve({ numPages: 1, getPage: vi.fn(async () => sourcePage) }),
      destroy: vi.fn(async () => undefined),
    });
    const outputPage = { getSize: vi.fn(() => ({ width: 612, height: 792 })), drawImage: vi.fn() };
    vi.mocked(PDFDocument.load).mockResolvedValue({
      getPages: vi.fn(() => [outputPage]),
      embedPng: vi.fn(async () => ({})),
      save: vi.fn(async () => new Uint8Array([1, 2, 3])),
    } as never);
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:edited-pdf');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    Object.defineProperty(globalThis, 'ResizeObserver', {
      configurable: true,
      value: class { observe() {} disconnect() {} },
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(new Proxy({}, {
      get: (target, property) => property in target ? target[property as keyof typeof target] : vi.fn(),
      set: (target, property, value) => { Reflect.set(target, property, value); return true; },
    }) as never);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AAAA');
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(cb => {
      cb(new Blob(['png'], { type: 'image/png' }));
    });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  });

  it('loads a PDF, switches ribbon to Redact, inserts a signature, and exports it', async () => {
    const onSaveSuccess = vi.fn();
    const onSelectTool = vi.fn();
    const file = new File(['pdf'], 'source.pdf', { type: 'application/pdf' });
    Object.defineProperty(file, 'arrayBuffer', { value: vi.fn(async () => new ArrayBuffer(8)) });
    render(<PdfEditor file={file} onSaveSuccess={onSaveSuccess} onSelectTool={onSelectTool} />);

    expect(await screen.findByText('Page 1 of 1')).toBeVisible();
    await screen.findByRole('group', { name: 'Insert target pages' });

    // Redact lives in the ribbon tabs with a single Color popover button and adjacent Labeled toggle + input
    const redactTab = screen.getByRole('tab', { name: /^redact$/i });
    fireEvent.click(redactTab);
    expect(screen.queryByRole('button', { name: /draw redact box|ready — drag box/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /blackout/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /whiteout/i })).not.toBeInTheDocument();
    const redactColorBtn = screen.getByRole('button', { name: /redact box color/i });
    expect(redactColorBtn).toBeVisible();
    const labeledBtn = screen.getByRole('button', { name: /^labeled$/i });
    expect(labeledBtn).toBeVisible();
    expect(screen.getByRole('textbox', { name: 'Redaction label' })).toBeVisible();
    fireEvent.click(redactColorBtn);
    const redactColorMenu = screen.getByRole('dialog', { name: /redact box color menu/i });
    expect(redactColorMenu).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Select color #ffffff' }));
    expect(redactColorBtn).toHaveTextContent('#FFFFFF');

    // Top mode switcher navigates cleanly to Tools / Markdown
    fireEvent.click(screen.getByRole('button', { name: /^tools$/i }));
    expect(onSelectTool).toHaveBeenCalledWith('pdf-organize');

    fireEvent.click(screen.getByRole('tab', { name: /edit & format/i }));
    fireEvent.click(screen.getByRole('button', { name: /^signature$/i }));
    expect(screen.getByRole('dialog', { name: /signature menu/i })).toBeVisible();
    expect(screen.getByRole('textbox', { name: 'Signature signer name' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /add signature/i }));
    const download = screen.getByRole('slider', { name: /slide to export pdf/i });
    expect(download).not.toHaveAttribute('aria-disabled', 'true');
    fireEvent.keyDown(download, { key: 'End' });

    await waitFor(() => expect(onSaveSuccess).toHaveBeenCalledOnce());
    expect(await screen.findByText(/edited_source.pdf/i)).toBeVisible();
    expect(PDFDocument.load).toHaveBeenCalledOnce();
  });

  it('toggles Copy Text mode, Format & Style Figma color popover/typography, and bottom scope notch', async () => {
    const file = new File(['pdf'], 'selectable.pdf', { type: 'application/pdf' });
    Object.defineProperty(file, 'arrayBuffer', { value: vi.fn(async () => new ArrayBuffer(8)) });
    const { container } = render(<PdfEditor file={file} onSelectTool={vi.fn()} />);

    expect(await screen.findByText('Page 1 of 1')).toBeVisible();

    // Bottom center scope notch replaces inline Page 1 / All Pages in ribbon
    const scopeGroup = await screen.findByRole('group', { name: 'Insert target pages' });
    expect(scopeGroup.className).toContain('pdf-editor__scope-notch');
    const currentPageBtn = screen.getByRole('button', { name: 'Page 1' });
    const allPagesBtn = screen.getByRole('button', { name: 'All Pages' });
    expect(currentPageBtn).toHaveClass('whitespace-nowrap');
    expect(allPagesBtn).toHaveClass('whitespace-nowrap');

    const copyBtn = screen.getByRole('button', { name: /copy text/i });
    fireEvent.click(copyBtn);

    expect(container.querySelector('.pdf-editor__fabric-layer')).toHaveClass('is-copy-text');
    expect(container.querySelector('.pdf-editor__text-layer')).toHaveClass('is-copy-text');

    // Edit & Format uses a single contextual row; formatting lives cleanly in popovers until an object/tool is active
    const editFormatTab = screen.getByRole('tab', { name: /edit & format/i });
    expect(editFormatTab).toBeVisible();
    expect(screen.queryByRole('tab', { name: /format & style/i })).not.toBeInTheDocument();

    fireEvent.click(editFormatTab);
    fireEvent.click(screen.getByRole('button', { name: /text formatting/i }));
    expect(screen.getByRole('dialog', { name: 'Text Style' })).toBeVisible();
    expect(screen.getByRole('button', { name: /bold/i })).toBeVisible();
    expect(screen.getByRole('button', { name: /italic/i })).toBeVisible();
    expect(screen.getByRole('button', { name: /underline/i })).toBeVisible();
    expect(screen.getByRole('button', { name: /strikethrough/i })).toBeVisible();
    fireEvent.keyDown(document, { key: 'Escape' });

    fireEvent.click(screen.getByRole('button', { name: /paragraph settings/i }));
    expect(screen.getByRole('dialog', { name: 'Paragraph' })).toBeVisible();
    expect(screen.getByRole('button', { name: /align justify/i })).toBeVisible();
    expect(screen.getByText('Tracking')).toBeVisible();
    fireEvent.keyDown(document, { key: 'Escape' });

    // Stroke & Fill popover opens Fill color picker with transparent checkerboard swatch and hex input
    fireEvent.click(screen.getByRole('button', { name: /stroke and fill style/i }));
    expect(screen.getByRole('dialog', { name: 'Stroke & Fill' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /fill color/i }));
    expect(screen.getByRole('dialog', { name: /fill color menu/i })).toBeVisible();
    const transparentSwatch = screen.getByRole('button', { name: 'Transparent' });
    expect(transparentSwatch).toHaveClass('checker-swatch');
    const hexInput = screen.getByRole('textbox', { name: 'Fill hex color' });
    fireEvent.change(hexInput, { target: { value: '#22c55e' } });
    fireEvent.keyDown(hexInput, { key: 'Enter' });
    expect(screen.getByRole('button', { name: /fill color/i })).toHaveTextContent('#22C55E');
    fireEvent.click(transparentSwatch);
    expect(screen.getByRole('button', { name: /fill color/i })).toHaveTextContent(/clear/i);
    fireEvent.keyDown(document, { key: 'Escape' });

    // Shapes dropdown houses Rectangle / Circle / Line / Arrow
    fireEvent.click(screen.getByRole('button', { name: 'Shapes menu' }));
    expect(screen.getByRole('menuitem', { name: 'Rectangle' })).toBeVisible();
    fireEvent.keyDown(document, { key: 'Escape' });

    // Double-clicking Add text keeps Edit & Format active and surfaces text controls contextually
    fireEvent.doubleClick(screen.getByRole('button', { name: /add text/i }));
    expect(editFormatTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('button', { name: /bold/i })).toBeVisible();

    // View tab uses Zoom dropdown and Shortcuts popover
    fireEvent.click(screen.getByRole('tab', { name: /^view$/i }));
    expect(screen.queryByRole('button', { name: /show layers/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /keyboard shortcuts/i }));
    expect(screen.getByRole('dialog', { name: 'Keyboard Shortcuts' })).toBeVisible();
    expect(screen.getByText('Ctrl+Z/Y')).toBeVisible();

    expect(screen.getByRole('slider', { name: /slide to export pdf/i })).not.toHaveAttribute('aria-disabled', 'true');
  });
});
