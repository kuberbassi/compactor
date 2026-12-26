import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { PosterSettingsPanel } from '../pages/Rasterbator/components/PosterSettingsPanel';
import { VideoSettingsPanel } from '../pages/VideoCompressor/components/VideoSettingsPanel';
import { computeViewportPanAxis } from '../hooks/useViewportPan';

describe('PosterSettingsPanel compact icon transform controls', () => {
  it('uses compact icon-only Rotate and Flip controls with accessible labels', () => {
    render(
      <PosterSettingsPanel
        activeTab="style"
        pageSize="A4"
        orientation="Portrait"
        columns={4}
        rows={3}
        styleMode="color"
        lockAspect={true}
        showCropMarks={true}
        showSheetNumbers={true}
        rotation={0}
        flipH={false}
        flipV={false}
        dotSize={10}
        invertHalftone={false}
        onPageSizeChange={vi.fn()}
        onOrientationChange={vi.fn()}
        onColumnsChange={vi.fn()}
        onRowsChange={vi.fn()}
        onSwapGrid={vi.fn()}
        setStyleMode={vi.fn()}
        setLockAspect={vi.fn()}
        setShowCropMarks={vi.fn()}
        setShowSheetNumbers={vi.fn()}
        onRotateCW={vi.fn()}
        onRotateCCW={vi.fn()}
        onToggleFlipH={vi.fn()}
        onToggleFlipV={vi.fn()}
        onResetTransforms={vi.fn()}
        setDotSize={vi.fn()}
        setInvertHalftone={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: 'Rotate left' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rotate right' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Flip horizontally' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Flip vertically' })).toBeInTheDocument();
  });
});

describe('computeViewportPanAxis', () => {
  it('translates directly when there is no scroll overflow', () => {
    expect(
      computeViewportPanAxis({ initPan: 0, initScroll: 0, delta: 80, maxScroll: 0, maxPan: 300 }),
    ).toEqual({ scroll: 0, pan: 80 });
  });

  it('consumes available scroll bounds before spilling into free pan', () => {
    expect(
      computeViewportPanAxis({ initPan: 0, initScroll: 200, delta: 100, maxScroll: 400, maxPan: 300 }),
    ).toEqual({ scroll: 100, pan: 0 });
    expect(
      computeViewportPanAxis({ initPan: 0, initScroll: 200, delta: 260, maxScroll: 400, maxPan: 300 }),
    ).toEqual({ scroll: 0, pan: 60 });
  });
});

describe('VideoSettingsPanel unified controls', () => {
  it('renders Rotate L/R, Flip H/V, and Reset transform actions matching Poster', () => {
    const setRotation = vi.fn();
    const setFlipH = vi.fn();
    const setFlipV = vi.fn();
    render(
      <VideoSettingsPanel
        activeTab="format"
        file={new File(['video'], 'clip.mp4', { type: 'video/mp4' })}
        mode="compress"
        currentMode="compress"
        sourceIsGif={false}
        createsGif={false}
        videoDuration={10}
        enableTrim={false}
        setEnableTrim={vi.fn()}
        compressionPreset="balanced"
        applyCompressionPreset={vi.fn()}
        removeMetadata={false}
        setRemoveMetadata={vi.fn()}
        audioFormat="mp3"
        setAudioFormat={vi.fn()}
        audioBitrate="192k"
        setAudioBitrate={vi.fn()}
        gifFps={15}
        setGifFps={vi.fn()}
        scale="no-scale"
        setScale={vi.fn()}
        format="mp4"
        setFormat={vi.fn()}
        targetPreset="general"
        setTargetPreset={vi.fn()}
        crf={24}
        setCrf={vi.fn()}
        showAdvanced={false}
        setShowAdvanced={vi.fn()}
        preset="fast"
        setPreset={vi.fn()}
        removeAudio={false}
        setRemoveAudio={vi.fn()}
        extractAudio={false}
        setExtractAudio={vi.fn()}
        rotation={90}
        setRotation={setRotation}
        flipH={true}
        setFlipH={setFlipH}
        flipV={false}
        setFlipV={setFlipV}
        exceedsBrowserProcessingLimit={false}
        browserProcessingLimitLabel="512 MB"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Rotate right' }));
    expect(setRotation).toHaveBeenCalledWith(180);
    expect(screen.getByRole('button', { name: 'Rotate left' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Flip horizontally' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Flip vertically' })).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(screen.getByRole('button', { name: 'Reset (90°)' }));
    expect(setRotation).toHaveBeenCalledWith(0);
    expect(setFlipH).toHaveBeenCalledWith(false);
    expect(setFlipV).toHaveBeenCalledWith(false);
  });
});
