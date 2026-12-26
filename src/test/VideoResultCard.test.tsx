import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { VideoResultCard, type VideoResultData } from '../pages/VideoCompressor/components/VideoResultCard';

const makeResult = (name: string): VideoResultData => ({
  url: 'blob:video-export',
  name,
  originalSize: 2_000_000,
  newSize: 1_000_000,
  blob: new Blob(['export']),
});

describe('VideoResultCard', () => {
  it('renders a complete video export result and reset action', () => {
    const onReset = vi.fn();
    const { container } = render(
      <VideoResultCard
        file={new File(['source'], 'source.mp4', { type: 'video/mp4' })}
        result={makeResult('source-compressed.mp4')}
        mode="compress"
        createsGif={false}
        extractAudio={false}
        onReset={onReset}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Video ready' })).toBeVisible();
    expect(screen.getByText('source-compressed.mp4')).toBeVisible();
    expect(container.querySelector('video')).toHaveAttribute('src', 'blob:video-export');
    expect(screen.getByRole('button', { name: 'Skip back 10 seconds' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Skip forward 10 seconds' })).toBeVisible();
    expect(screen.getByRole('slider', { name: 'Volume' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Toggle fullscreen' })).toBeVisible();
    expect(screen.getByRole('button', { name: /download video/i })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: /another/i }));
    expect(onReset).toHaveBeenCalledOnce();
  });

  it('uses the shared CustomAudioPlayer and download label for audio exports', () => {
    const { container } = render(
      <VideoResultCard
        file={new File(['source'], 'source.mp4', { type: 'video/mp4' })}
        result={makeResult('source.mp3')}
        mode="audio"
        createsGif={false}
        extractAudio
        onReset={() => {}}
      />,
    );

    expect(container.querySelector('audio')).toHaveAttribute('src', 'blob:video-export');
    expect(screen.getByRole('button', { name: 'Skip back 10 seconds' })).toBeVisible();
    expect(screen.getByRole('slider', { name: 'Seek audio timeline' })).toBeVisible();
    expect(screen.getByRole('button', { name: /download audio/i })).toBeEnabled();
  });

  it('renders direct-to-disk status cleanly when savedFilePath is returned without a Blob URL', () => {
    const { container } = render(
      <VideoResultCard
        file={new File(['source'], 'huge.mp4', { type: 'video/mp4' })}
        result={{
          url: '',
          name: 'huge_optimized.mp4',
          originalSize: 2_000_000_000,
          newSize: 800_000_000,
          blob: new Blob([]),
          savedFilePath: 'C:\\Users\\me\\Videos\\huge_optimized.mp4',
        }}
        mode="compress"
        createsGif={false}
        extractAudio={false}
        onReset={() => {}}
      />,
    );

    expect(container.querySelector('video')).toBeNull();
    expect(screen.getByText(/C:\\Users\\me\\Videos\\huge_optimized\.mp4/)).toBeVisible();
    expect(screen.getByText('Saved to Disk')).toBeVisible();
  });
});
