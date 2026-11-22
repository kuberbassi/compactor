import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { VideoCompressor } from '../pages/VideoCompressor/VideoCompressor';
import { compressVideo } from '../utils/ffmpeg';

vi.mock('../utils/ffmpeg', () => ({
  getFFmpeg: vi.fn(async () => undefined),
  compressVideo: vi.fn(() => new Promise(() => undefined)),
  terminateFFmpeg: vi.fn(async () => undefined),
}));

describe('VideoCompressor processing state', () => {
  beforeEach(() => {
    vi.mocked(compressVideo).mockImplementation(() => new Promise(() => undefined));
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn(() => 'blob:source-video'),
      revokeObjectURL: vi.fn(),
    });
  });

  it('keeps the workspace mounted and shows progress while encoding', async () => {
    const { container } = render(
      <VideoCompressor
        mode="compress"
        onGoHome={() => {}}
        onSelectTool={() => {}}
        onUploadSuccess={() => {}}
      />,
    );

    const input = container.querySelector('input[type="file"]');
    expect(input).not.toBeNull();
    fireEvent.change(input!, {
      target: { files: [new File(['video'], 'clip.mp4', { type: 'video/mp4' })] },
    });

    const commitSlider = await screen.findByRole('slider', { name: /start compression/i });
    fireEvent.keyDown(commitSlider, { key: 'End' });

    await waitFor(() => {
      expect(screen.getByText('ffmpeg')).toBeVisible();
    });
    const statusChip = screen.getByRole('status');
    expect(statusChip.style.width).toBe('396px');
    expect(statusChip.style.minWidth).toBe('396px');
    expect(screen.queryByRole('slider', { name: /start compression/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /cancel processing/i })).toBeVisible();
    expect(container.querySelector('.image-workbench')).toHaveClass('is-processing');
  });
});
