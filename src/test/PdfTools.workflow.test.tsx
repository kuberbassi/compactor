import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PdfTools } from '../pages/PdfTools/PdfTools';
import { checkPdfEncryptionStatus, compressPdf, getPdfPageCount, mergePdfs } from '../utils/pdf';
import { errorMessage } from '../pages/PdfTools/pdfResultTask';

vi.mock('../utils/pdf', () => ({
  mergePdfs: vi.fn(), extractPdfPages: vi.fn(), imagesToPdf: vi.fn(),
  getPdfPageCount: vi.fn(), compressPdf: vi.fn(), watermarkPdfAdvanced: vi.fn(),
  addPageNumbersToPdf: vi.fn(), cropPdfMargins: vi.fn(), signPdfDocumentAdvanced: vi.fn(),
  protectPdfWithPassword: vi.fn(), unlockPdfWithPassword: vi.fn(), checkPdfEncryptionStatus: vi.fn(),
  extractPdfMarkdown: vi.fn(), reorganizePdfPages: vi.fn(), flattenPdfForm: vi.fn(),
  flattenPdfCompletely: vi.fn(), addVectorStampToPdf: vi.fn(), annotateOrRedactPdf: vi.fn(),
  removePdfMetadata: vi.fn(), applyDocumentScanFilter: vi.fn(),
}));

vi.mock('../utils/pdfRenderer', () => ({
  hasSelectablePdfText: vi.fn(async () => true),
  renderPdfThumbnails: vi.fn(async () => []),
  renderPdfPagesToImages: vi.fn(async () => []),
}));

vi.mock('../utils/pdfOcr', () => ({ createSearchableOcrPdf: vi.fn() }));

describe('PdfTools workflow', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    vi.mocked(getPdfPageCount).mockResolvedValue(1);
    vi.mocked(compressPdf)
      .mockResolvedValueOnce(new Blob(['small'], { type: 'application/pdf' }))
      .mockRejectedValueOnce(new Error('damaged input'))
      .mockResolvedValueOnce(new Blob(['retry'], { type: 'application/pdf' }));
    let resultIndex = 0;
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:pdf-${++resultIndex}`);
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  });

  it('normalizes Error and non-Error failures', () => {
    expect(errorMessage(new Error('broken'))).toBe('broken');
    expect(errorMessage('plain failure')).toBe('plain failure');
    expect(errorMessage(new Error(''), 'Try the password again.')).toBe('Try the password again.');
    expect(errorMessage(undefined, 'Try the password again.')).toBe('Try the password again.');
  });

  it('runs and finalizes the shared single-result lifecycle on success and failure', async () => {
    vi.mocked(mergePdfs)
      .mockResolvedValueOnce(new Blob(['merged'], { type: 'application/pdf' }))
      .mockRejectedValueOnce('plain failure');
    const onUploadSuccess = vi.fn();
    const { container } = render(
      <PdfTools toolId="pdf-merge" onGoHome={vi.fn()} onUploadSuccess={onUploadSuccess} />,
    );
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const files = [
      new File(['a'], 'a.pdf', { type: 'application/pdf' }),
      new File(['b'], 'b.pdf', { type: 'application/pdf' }),
    ];
    fireEvent.change(input, { target: { files } });
    expect((await screen.findAllByText('a.pdf')).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Merge PDF' }));
    expect(await screen.findByText('merged_document.pdf')).toBeVisible();
    expect(onUploadSuccess).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole('button', { name: /start again/i }));
    const resetInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(resetInput, { target: { files } });
    expect((await screen.findAllByText('a.pdf')).length).toBeGreaterThan(0);
    const mergeButton = screen.getByRole('button', { name: 'Merge PDF' });
    fireEvent.click(mergeButton);
    expect(await screen.findByText(/Merge failed: plain failure/i)).toBeVisible();
    await waitFor(() => expect(mergeButton).toBeEnabled());
  });

  it('keeps successful batch output through a partial failure, retries, and cleans reset results', async () => {
    const onUploadSuccess = vi.fn();
    const { container } = render(
      <PdfTools toolId="pdf-compress" onGoHome={vi.fn()} onUploadSuccess={onUploadSuccess} />,
    );
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const first = new File(['first-pdf'], 'first.pdf', { type: 'application/pdf' });
    const second = new File(['second-pdf'], 'second.pdf', { type: 'application/pdf' });

    fireEvent.change(input, { target: { files: [first, second] } });
    fireEvent.click(await screen.findByRole('button', { name: /compress 2 pdfs/i }));

    expect(await screen.findByText('PDF optimization complete')).toBeVisible();
    expect(screen.getByText(/Failed: damaged input/i)).toBeVisible();
    expect(screen.getByText('first_compressed.pdf')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Download' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /retry this file/i }));

    await waitFor(() => expect(compressPdf).toHaveBeenCalledTimes(3));
    expect(await screen.findByText('second_compressed.pdf')).toBeVisible();
    expect(URL.revokeObjectURL).not.toHaveBeenCalledWith('blob:pdf-1');
    expect(onUploadSuccess).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole('button', { name: /new batch/i }));
    expect(await screen.findByRole('button', { name: /upload pdf files to compress/i })).toBeVisible();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:pdf-1');
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:pdf-2');
  });

  it('orders organizer ribbon above workspace and places Slide to Export PDF in bottom strip', async () => {
    vi.mocked(checkPdfEncryptionStatus).mockResolvedValueOnce({ isEncrypted: false, pageCount: 1 } as never);
    const { container } = render(
      <PdfTools toolId="pdf-organize" onGoHome={vi.fn()} onUploadSuccess={vi.fn()} />,
    );
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const docFile = new File(['pdf'], 'slides.pdf', { type: 'application/pdf' });
    fireEvent.change(input, { target: { files: [docFile] } });

    const organizer = await waitFor(() => {
      const el = container.querySelector('.pdf-organizer');
      expect(el).toBeTruthy();
      return el!;
    });

    const children = Array.from(organizer.children).map(el => el.tagName.toLowerCase() + (el.className ? `.${el.className.split(' ')[0]}` : ''));
    const shelfIdx = children.findIndex(c => c.includes('workspace-shell__ribbon-shelf'));
    const wsIdx = children.findIndex(c => c.includes('pdf-organizer__workspace'));
    const footerIdx = children.findIndex(c => c.startsWith('footer.workspace-bottom-strip'));

    expect(container.querySelector('.pdf-organizer__commandbar')).not.toBeInTheDocument();
    expect(container.querySelector('.pdf-organizer__ribbon-tabs')).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Layout & Margins' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Choose PDF tool' })).not.toBeInTheDocument();
    expect(shelfIdx).toBeGreaterThanOrEqual(0);
    expect(wsIdx).toBeGreaterThan(shelfIdx);
    expect(footerIdx).toBeGreaterThan(wsIdx);

    // Stage comes first, followed by right-side ordering panel
    const workspaceEl = organizer.querySelector('.pdf-organizer__workspace')!;
    const wsChildren = Array.from(workspaceEl.children);
    expect(wsChildren[0].className).toContain('pdf-organizer__stage');
    expect(wsChildren[1].className).toContain('pdf-organizer__pages');

    const footer = organizer.querySelector('footer.workspace-bottom-strip')!;
    expect(footer.textContent).toContain('Slide to Export PDF');
    expect(footer.textContent).toContain('Change file');

    // Grouped PDF tools tabs (7 categories) + Stamp & Sign ribbon controls
    const toolsTablist = screen.getByRole('tablist', { name: 'PDF tools ribbon' });
    const tabLabels = Array.from(toolsTablist.querySelectorAll('[role="tab"]')).map(el => el.textContent?.trim());
    expect(tabLabels).toEqual(['Organize', 'Split', 'Merge', 'Compress', 'Stamp & Sign', 'Security', 'Convert']);

    fireEvent.click(screen.getByRole('tab', { name: 'Stamp & Sign' }));
    expect(await screen.findByRole('navigation', { name: 'PDF stamp and signature tools' })).toBeVisible();

    fireEvent.click(screen.getByRole('tab', { name: 'Split' }));
    expect(await screen.findByLabelText('Split pages panel')).toBeVisible();
    expect(screen.getByRole('textbox', { name: 'Pages to split' })).toBeVisible();
  });
});
