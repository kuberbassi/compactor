import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ArchiveHashTool } from '../pages/ArchiveHashTool/ArchiveHashTool';
import * as archiveAndHash from '../utils/archiveAndHash';

describe('ArchiveHashTool workbench layout', () => {
  it('renders single-stage Audio-Joiner-style ribbon, gridded main stage, and bottom strip without right sidebar', async () => {
    const mockDigests: archiveAndHash.FileHashDigest = {
      name: 'installer.bin',
      size: 1024,
      sha256: 'a'.repeat(64),
      sha1: 'b'.repeat(40),
      sha512: 'c'.repeat(128),
    };
    vi.spyOn(archiveAndHash, 'computeFileHashes').mockResolvedValueOnce(mockDigests);

    const { container } = render(
      <ArchiveHashTool onGoHome={vi.fn()} onSelectTool={vi.fn()} onUploadSuccess={vi.fn()} />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Verify Hash' }));
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const sample = new File([new Uint8Array([1, 2, 3, 4])], 'installer.bin', { type: 'application/octet-stream' });
    fireEvent.change(fileInput, { target: { files: [sample] } });

    expect(await screen.findByText('01 // CRYPTOGRAPHIC DIGESTS')).toBeVisible();
    expect(container.querySelector('.archive-tool-layout')).toHaveClass('has-active-session');
    expect(container.querySelector('.workspace-shell__ribbon-tabs-bar')).toBeInTheDocument();
    expect(container.querySelector('.workspace-shell__ribbon-shelf')).toBeInTheDocument();
    expect(container.querySelector('main.hw-preview-grid-stage')).toBeInTheDocument();
    expect(container.querySelector('aside')).toBeNull();
    expect(container.querySelector('footer.workspace-bottom-strip')).toBeInTheDocument();

    const footer = container.querySelector('footer.workspace-bottom-strip')!;
    const queueStrip = footer.querySelector('.workspace-bottom-strip__queue')!;
    expect(queueStrip.textContent).toContain('SHA VERIFY');
    expect(screen.getByRole('button', { name: 'Check Another File' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Change file' })).not.toBeInTheDocument();
    expect(footer.textContent).toContain('Copy SHA-256');

    fireEvent.change(screen.getByLabelText(/compare against expected checksum/i), {
      target: { value: mockDigests.sha256 },
    });
    expect(screen.getByText(/Verified match \(SHA-256\)/i)).toBeVisible();

    // Create ZIP uses single-stage Audio-Joiner-style queue with drag reordering and compact append bar
    fireEvent.click(screen.getByRole('tab', { name: /create zip/i }));
    const zipUploaderInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const fileA = new File(['a'], 'track-a.mp3', { type: 'audio/mpeg', lastModified: 1 });
    const fileB = new File(['bb'], 'track-b.mp3', { type: 'audio/mpeg', lastModified: 2 });
    fireEvent.change(zipUploaderInput, { target: { files: [fileA, fileB] } });

    expect(await screen.findByLabelText('Queued files for ZIP archive')).toBeVisible();
    expect(container.querySelector('aside')).toBeNull();
    expect(screen.queryByRole('button', { name: /Add More/i })).not.toBeInTheDocument();
    expect(screen.getByText('Append more files to ZIP bundle')).toBeVisible();

    const rows = screen.getAllByRole('article');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveAttribute('draggable', 'true');
    fireEvent.dragStart(rows[1], { dataTransfer: { effectAllowed: 'move', setData: vi.fn(), getData: () => '1' } });
    fireEvent.dragOver(rows[0], { dataTransfer: { dropEffect: 'move' } });
    fireEvent.drop(rows[0], { dataTransfer: { getData: () => '1' } });
    expect(screen.getAllByRole('article')[0].textContent).toContain('track-b.mp3');
  });

  it('shows determinate percentage and processed bytes inside the hash progress box while computing digests', async () => {
    let resolveHash!: (digest: archiveAndHash.FileHashDigest) => void;
    vi.spyOn(archiveAndHash, 'computeFileHashes').mockImplementation((_input, _name, onProgress) => {
      onProgress?.({
        percent: 42,
        processedBytes: 420,
        totalBytes: 1000,
        detail: 'Streaming SHA-256 · SHA-1 · SHA-512...',
      });
      return new Promise<archiveAndHash.FileHashDigest>((resolve) => {
        resolveHash = resolve;
      });
    });

    const { container } = render(
      <ArchiveHashTool onGoHome={vi.fn()} onSelectTool={vi.fn()} onUploadSuccess={vi.fn()} />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Verify Hash' }));
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const sample = new File([new Uint8Array(1000)], 'JDownloader2Setup.exe', { type: 'application/octet-stream' });
    fireEvent.change(fileInput, { target: { files: [sample] } });

    expect(await screen.findByText(/00 \/\/ CRYPTOGRAPHIC HASHING · 42%/i)).toBeVisible();
    expect(screen.getByText('42%')).toBeVisible();
    expect(screen.getByText(/Streaming SHA-256/i)).toBeVisible();

    resolveHash({
      name: 'JDownloader2Setup.exe',
      size: 1000,
      sha256: 'd'.repeat(64),
      sha1: 'e'.repeat(40),
      sha512: 'f'.repeat(128),
    });

    expect(await screen.findByText('01 // CRYPTOGRAPHIC DIGESTS')).toBeVisible();
    expect(screen.getByRole('button', { name: /Save \.sha256/i })).toBeVisible();
  });

  it('exits via the header Back to all tools button even when another tab still holds files', async () => {
    const onGoHome = vi.fn();
    const { container } = render(
      <ArchiveHashTool onGoHome={onGoHome} onSelectTool={vi.fn()} onUploadSuccess={vi.fn()} />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Create ZIP' }));
    const zipUploaderInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(zipUploaderInput, {
      target: { files: [new File(['a'], 'track-a.mp3', { type: 'audio/mpeg' })] },
    });
    expect(await screen.findByLabelText('Queued files for ZIP archive')).toBeVisible();

    // Switch to an empty tab while Create ZIP still holds queued files
    fireEvent.click(screen.getByRole('tab', { name: /verify hash/i }));
    const backButton = screen.getByRole('button', { name: 'Back to all tools' });
    fireEvent.click(backButton);

    expect(onGoHome).toHaveBeenCalledOnce();
  });
});
