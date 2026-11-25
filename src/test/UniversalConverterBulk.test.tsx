import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UniversalConverter } from '../pages/UniversalConverter/UniversalConverter';
import { convertUniversalFile } from '../utils/universalConversion';

vi.mock('../utils/universalConversion', () => ({
  convertUniversalFile: vi.fn(),
}));

describe('UniversalConverter bulk queue', () => {
  beforeEach(() => {
    vi.mocked(convertUniversalFile).mockImplementation(async (file, target, onProgress) => {
      onProgress(50, `Converting ${file.name}`);
      return {
        blob: new Blob([`converted:${file.name}`], { type: 'application/pdf' }),
        name: `${file.name.replace(/\.[^/.]+$/, '')}.${target}`,
      };
    });
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn((blob: Blob) => `blob:result-${blob.size}-${Math.random()}`),
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: vi.fn(),
    });
  });

  it('queues compatible mixed files and converts them sequentially', async () => {
    const onUploadSuccess = vi.fn();
    const { container } = render(
      <UniversalConverter onGoHome={vi.fn()} onUploadSuccess={onUploadSuccess} />,
    );
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const markdown = new File(['# First'], 'first.md', { type: 'text/markdown', lastModified: 1 });
    const text = new File(['Second'], 'second.txt', { type: 'text/plain', lastModified: 2 });

    fireEvent.change(input, { target: { files: [markdown, text] } });

    expect((await screen.findAllByText(/2 files · 13 Bytes/i)).length).toBeGreaterThanOrEqual(1);

    // Queue lives in the right-side aside panel, uses drag-and-drop without duplicate add/arrow buttons
    const rightAside = container.querySelector('aside');
    expect(rightAside).not.toBeNull();
    expect(rightAside!.querySelector('input[type="file"]')).toBeNull();
    const queueItems = rightAside!.querySelectorAll('.converter-queue-item');
    expect(queueItems).toHaveLength(2);
    expect(queueItems[0]).toHaveAttribute('draggable', 'true');
    expect(screen.queryByRole('button', { name: /Move first\.md up/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Move first\.md down/i })).not.toBeInTheDocument();

    // Global cross-category search is wide, positioned above the format matrix, and not restricted to the active ribbon tab
    const searchInput = screen.getByRole('textbox', { name: 'Search all supported formats' });
    fireEvent.change(searchInput, { target: { value: 'csv' } });
    expect(screen.getByRole('button', { name: /csv/i })).toBeInTheDocument();
    fireEvent.change(searchInput, { target: { value: '' } });

    fireEvent.dragStart(queueItems[1], { dataTransfer: { effectAllowed: 'move', setData: vi.fn(), getData: () => '1' } });
    fireEvent.dragOver(queueItems[0], { dataTransfer: { dropEffect: 'move' } });
    fireEvent.drop(queueItems[0], { dataTransfer: { getData: () => '1' } });

    const convertButton = screen.getByRole('button', { name: /Convert to PDF/i });
    expect(container.querySelector('footer.workspace-bottom-strip')).toContainElement(convertButton);
    fireEvent.click(convertButton);

    expect(await screen.findByText('Batch conversion complete')).toBeInTheDocument();
    expect(container.querySelector('.result-workbench-card')).not.toBeNull();
    await waitFor(() => expect(convertUniversalFile).toHaveBeenCalledTimes(2));
    expect(vi.mocked(convertUniversalFile).mock.calls.map(call => call[0].name)).toEqual(['second.txt', 'first.md']);
    expect(onUploadSuccess).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: 'Download all (2)' })).toBeInTheDocument();
  });
});
