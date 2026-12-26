import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ImageTools } from '../pages/ImageTools/ImageTools';
import { processImage } from '../utils/image';

vi.mock('../utils/image', async importOriginal => {
  const actual = await importOriginal<typeof import('../utils/image')>();
  return {
    ...actual,
    loadImage: vi.fn(async () => ({ naturalWidth: 100, naturalHeight: 80 })),
    processImage: vi.fn(),
  };
});

const processed = (name: string, url: string) => ({
  blob: new Blob(['optimized']), url, name, originalSize: 100, newSize: 50, width: 100, height: 80,
});

describe('ImageTools workflow', () => {
  beforeEach(() => {
    vi.mocked(processImage)
      .mockResolvedValueOnce(processed('first.webp', 'blob:image-result-1'))
      .mockRejectedValueOnce(new Error('decode failed'))
      .mockResolvedValueOnce(processed('second.webp', 'blob:image-result-2'));
    let previewIndex = 0;
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:image-preview-${++previewIndex}`);
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  });

  it('selects a multi-file queue, retries a partial failure, and retains successful output', async () => {
    const onUploadSuccess = vi.fn();
    const { container, unmount } = render(
      <ImageTools initialTab="compress" onGoHome={vi.fn()} onSelectTool={vi.fn()} onUploadSuccess={onUploadSuccess} />,
    );
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const first = new File(['first'], 'first.png', { type: 'image/png' });
    const second = new File(['second'], 'second.png', { type: 'image/png' });

    fireEvent.change(input, { target: { files: [first, second] } });
    expect(await screen.findByRole('button', { name: 'Select image 2: second.png' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Select image 2: second.png' }));
    expect(screen.getByRole('button', { name: 'Select image 2: second.png' })).toHaveAttribute('aria-current', 'true');
    fireEvent.click(screen.getAllByRole('button', { name: /compress \(2\)/i })[0]);

    expect(await screen.findByRole('button', { name: /retry 1 failed/i })).toBeVisible();
    expect(screen.getByText('first.webp')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /retry 1 failed/i }));

    await waitFor(() => expect(processImage).toHaveBeenCalledTimes(3));
    expect(await screen.findByText('second.webp')).toBeVisible();
    expect(URL.revokeObjectURL).not.toHaveBeenCalledWith('blob:image-result-1');
    expect(onUploadSuccess).toHaveBeenCalledTimes(2);

    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:image-result-1');
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:image-result-2');
  });

  it('keeps Edit highlighted in To PDF, reorders queue via drag across all tabs, and pans fit-to-view previews', async () => {
    const { container } = render(
      <ImageTools initialTab="compress" onGoHome={vi.fn()} onSelectTool={vi.fn()} onUploadSuccess={vi.fn()} />,
    );
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const first = new File(['first'], 'first.png', { type: 'image/png' });
    const second = new File(['second'], 'second.png', { type: 'image/png' });

    fireEvent.change(input, { target: { files: [first, second] } });
    expect(await screen.findByRole('button', { name: 'Select image 2: second.png' })).toBeVisible();

    // Queue items can be dragged and reordered directly inside standard editing tabs (Compress).
    const listItems = container.querySelectorAll('.image-queue-strip__item');
    expect(listItems).toHaveLength(2);
    expect(listItems[0]).toHaveAttribute('draggable', 'true');
    expect(listItems[1]).toHaveAttribute('draggable', 'true');

    const dataTransfer = {
      effectAllowed: 'move',
      dropEffect: 'move',
      setData: vi.fn(),
      getData: vi.fn(() => '0'),
    };
    fireEvent.dragStart(listItems[0], { dataTransfer });
    fireEvent.dragOver(listItems[1], { dataTransfer });
    fireEvent.drop(listItems[1], { dataTransfer });

    const reorderedLabels = Array.from(container.querySelectorAll('.image-queue-strip__thumb')).map((el) =>
      el.getAttribute('aria-label'),
    );
    expect(reorderedLabels).toEqual(['Select image 1: second.png', 'Select image 2: first.png']);

    // Preview viewport pans freely even when image fits inside the viewport without scroll overflow.
    const viewport = container.querySelector('.image-preview-viewport') as HTMLDivElement;
    const panSpace = container.querySelector('.image-preview-pan-space') as HTMLDivElement;
    fireEvent.mouseDown(viewport, { button: 0, clientX: 100, clientY: 100 });
    fireEvent.mouseMove(document, { clientX: 165, clientY: 145 });
    fireEvent.mouseUp(document);
    expect(panSpace.style.transform).toBe('translate3d(65px, 45px, 0)');

    fireEvent.doubleClick(viewport);
    expect(panSpace.style.transform).toBe('');

    // Switching to To PDF keeps the Edit mode button highlighted in the mode switcher.
    fireEvent.click(screen.getByRole('tab', { name: 'To PDF' }));
    const editButtons = screen.getAllByRole('button', { name: 'Edit' });
    expect(editButtons.every((button) => button.getAttribute('aria-pressed') === 'true')).toBe(true);
  });

  it('supports Annotate tab with Text, Image overlay upload, shapes, and typography controls', async () => {
    const { container } = render(
      <ImageTools initialTab="compress" onGoHome={vi.fn()} onSelectTool={vi.fn()} onUploadSuccess={vi.fn()} />,
    );
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const first = new File(['first'], 'photo.png', { type: 'image/png' });
    fireEvent.change(input, { target: { files: [first] } });

    const annotateTab = await screen.findByRole('tab', { name: 'Annotate' });
    fireEvent.click(annotateTab);

    expect(screen.getByRole('button', { name: 'Add Text' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Upload Image' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Rectangle tool' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Circle tool' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Arrow tool' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Annotation stroke color' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Annotation text formatting' }));
    expect(screen.getByRole('dialog', { name: 'Text Formatting' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Bold text' })).toBeVisible();
    fireEvent.keyDown(document, { key: 'Escape' });

    fireEvent.click(screen.getByRole('button', { name: 'Add Text' }));
    expect(await screen.findByText('Objects (1)')).toBeVisible();
  });
});
