import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { AudioBpmPanel } from '../pages/AudioTools/components/AudioBpmPanel';
import { AudioPitchSpeedPanel } from '../pages/AudioTools/components/AudioPitchSpeedPanel';
import { CustomAudioPlayer } from '../components/Common/CustomAudioPlayer';
import { TrimTimeline } from '../components/Common/TrimTimeline';
import { transposeKeyAndBpm } from '../utils/audioAnalysis';

const sourceFile = new File(['audio'], 'source.opus', { type: 'audio/opus' });

function PitchHarness({ onRun = vi.fn(), onMode = vi.fn() }) {
  const [pitch, setPitch] = useState(0);
  const [speed, setSpeed] = useState(1);
  const live = transposeKeyAndBpm('C Major', 120, pitch, speed);
  return (
    <AudioPitchSpeedPanel
      file={sourceFile}
      pitchSemitones={pitch}
      setPitchSemitones={setPitch}
      speedRatio={speed}
      setSpeedRatio={setSpeed}
      analyzingBpm={false}
      transposedKey={{ root: live.root, mode: live.mode, camelot: live.camelot, baseCamelot: live.baseCamelot }}
      currentBpm={live.currentBpm}
      baseKey="C Major"
      baseBpm={120}
      previewUrl={null}
      onReset={vi.fn()}
      onRunProcess={onRun}
      activeTool="audio-pitch-speed"
      onSelectTool={onMode}
    />
  );
}

describe('Audio editor panels', () => {
  it('hides timeline fades for Audio and emits no duplicate fade flags', () => {
    const onChange = vi.fn();
    render(
      <TrimTimeline
        duration={60}
        currentTime={0}
        onSeek={vi.fn()}
        onChange={onChange}
        showFadeControls={false}
      />,
    );

    expect(screen.queryByRole('group', { name: 'Audio fade controls' })).not.toBeInTheDocument();
    const [segments] = onChange.mock.calls.at(-1) ?? [];
    expect(segments?.[0]).not.toHaveProperty('fadeIn');
    expect(segments?.[0]).not.toHaveProperty('fadeOut');
  });

  it('updates and resets pitch and speed controls with accurate live Key, Camelot, and BPM preview', () => {
    render(<PitchHarness />);

    // Initial state: C Major (8B) at 120 BPM
    expect(screen.getAllByText('C Major').length).toBeGreaterThan(0);
    expect(screen.getByText('Camelot 8B')).toBeInTheDocument();
    expect(screen.getAllByText('120 BPM').length).toBeGreaterThan(0);

    // Raise pitch via rotary CometDial & steppers -> +2 semitones -> D Major (10B)
    const pitchDial = screen.getByRole('slider', { name: 'Pitch shift in semitones' });
    const speedDial = screen.getByRole('slider', { name: 'Playback speed ratio' });
    expect(pitchDial).toHaveAttribute('aria-valuenow', '0');
    expect(speedDial).toHaveAttribute('aria-valuenow', '1.00');
    expect(screen.getByRole('group', { name: 'Pitch presets' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Speed presets' })).toBeInTheDocument();

    fireEvent.keyDown(pitchDial, { key: 'ArrowUp' });
    fireEvent.click(screen.getByRole('button', { name: 'Raise pitch' }));
    expect(screen.getAllByText('+2 st').length).toBeGreaterThan(0);
    expect(screen.getByText('C Major → D Major')).toBeInTheDocument();
    expect(screen.getByText('Camelot 8B → 10B')).toBeInTheDocument();

    // Also test fine stepper + Speed preset snippet 1.25x -> 150 BPM
    fireEvent.click(screen.getByRole('button', { name: '1.25×' }));
    expect(screen.getAllByText('1.25×').length).toBeGreaterThan(0);
    expect(screen.getByText('120 → 150 BPM')).toBeInTheDocument();
    expect(screen.getAllByText('150 BPM').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: 'Reset adjustments' }));
    expect(screen.getAllByText('0 st').length).toBeGreaterThan(0);
    expect(screen.getAllByText('1.00×').length).toBeGreaterThan(0);
    expect(screen.getAllByText('120 BPM').length).toBeGreaterThan(0);
  });

  it('runs processing and switches modes from the shared navigation', () => {
    const onRun = vi.fn();
    const onMode = vi.fn();
    render(<PitchHarness onRun={onRun} onMode={onMode} />);

    fireEvent.click(screen.getByRole('button', { name: /Apply changes/i }));
    expect(onRun).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole('button', { name: 'Key & BPM' }));
    expect(onMode).toHaveBeenCalledWith('audio-bpm-finder');
  });

  it('shows a compact ready status and analysis results', () => {
    render(
      <AudioBpmPanel
        file={sourceFile}
        analyzingBpm={false}
        analysisResult={{ bpm: 120, key: 'C Major', camelot: '8B', confidence: 94, mode: 'Major', sampleRate: 48000, duration: 60 }}
        previewUrl={null}
        onReset={vi.fn()}
        activeTool="audio-bpm-finder"
        onSelectTool={vi.fn()}
      />,
    );

    expect(screen.getByText('Ready')).toBeInTheDocument();
    expect(screen.getByText('C Major')).toBeInTheDocument();
    expect(screen.getByText('120')).toBeInTheDocument();
    expect(screen.getByText('8B')).toBeInTheDocument();
    expect(screen.getByText('Camelot')).toBeInTheDocument();
    expect(screen.queryByText('Confidence')).not.toBeInTheDocument();
    expect(screen.queryByText('Size')).not.toBeInTheDocument();
  });

  it('reorders queued tracks via drag-and-drop without arrow buttons and pins Change file to the extreme left of the bottom strip', async () => {
    const { AudioJoinerPanel } = await import('../pages/AudioTools/components/AudioJoinerPanel');
    const trackA = new File(['a'], 'intro.mp3', { type: 'audio/mpeg' });
    const trackB = new File(['b'], 'verse.mp3', { type: 'audio/mpeg' });
    let current = [trackA, trackB];
    const setJoinFiles = vi.fn((updater) => {
      current = typeof updater === 'function' ? updater(current) : updater;
    });

    const { container, rerender } = render(
      <AudioJoinerPanel
        file={trackA}
        joinFiles={current}
        setJoinFiles={setJoinFiles}
        onFilesSelected={vi.fn()}
        onRunJoin={vi.fn()}
        onReset={vi.fn()}
        activeTool="audio-joiner"
        onSelectTool={vi.fn()}
      />,
    );

    const queueStrip = container.querySelector('footer.workspace-bottom-strip .workspace-bottom-strip__queue');
    expect(queueStrip).not.toBeNull();
    const changeFileBtn = screen.getByRole('button', { name: 'Change file' });
    expect(queueStrip!.firstElementChild).toBe(changeFileBtn);

    expect(screen.queryByRole('button', { name: /Move intro\.mp3 up/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Move intro\.mp3 down/i })).not.toBeInTheDocument();

    const rows = screen.getAllByRole('article');
    expect(rows[0]).toHaveAttribute('draggable', 'true');
    fireEvent.dragStart(rows[1], { dataTransfer: { effectAllowed: 'move', setData: vi.fn(), getData: () => '1' } });
    fireEvent.dragOver(rows[0], { dataTransfer: { dropEffect: 'move' } });
    fireEvent.drop(rows[0], { dataTransfer: { getData: () => '1' } });

    expect(current[0].name).toBe('verse.mp3');
    rerender(
      <AudioJoinerPanel
        file={current[0]}
        joinFiles={current}
        setJoinFiles={setJoinFiles}
        onFilesSelected={vi.fn()}
        onRunJoin={vi.fn()}
        onReset={vi.fn()}
        activeTool="audio-joiner"
        onSelectTool={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Reverse order' }));
    expect(current[0].name).toBe('intro.mp3');
  });

  it('renders animated visualizer bars without a disc icon when no cover artwork is embedded, and displays APIC artwork when present', async () => {
    const plainFile = new File(['plain-audio'], 'plain.mp3', { type: 'audio/mpeg' });
    const { container, unmount } = render(
      <CustomAudioPlayer src="blob:plain" file={plainFile} title="plain.mp3" subtitle="MP3" />,
    );

    const visualizer = screen.getByTestId('audio-visualizer-bars');
    expect(visualizer.querySelectorAll('span')).toHaveLength(14);
    expect(container.querySelector('.animate-spin')).toBeNull();
    unmount();

    // Build minimal ID3v2.3 header with an APIC PNG payload
    const pngBytes = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
      0x00, 0x00, 0x00, 0x01,
    ]);
    const apicHeader = new Uint8Array([
      0x00, // encoding
      0x69, 0x6d, 0x61, 0x67, 0x65, 0x2f, 0x70, 0x6e, 0x67, 0x00, // image/png\0
      0x03, // cover (front)
      0x00, // empty description\0
    ]);
    const apicSize = apicHeader.length + pngBytes.length;
    const tagBodySize = 10 + apicSize;
    const id3 = new Uint8Array(10 + tagBodySize);
    id3.set([0x49, 0x44, 0x33, 0x03, 0x00, 0x00]); // ID3v2.3
    id3[6] = (tagBodySize >> 21) & 0x7f;
    id3[7] = (tagBodySize >> 14) & 0x7f;
    id3[8] = (tagBodySize >> 7) & 0x7f;
    id3[9] = tagBodySize & 0x7f;
    id3.set([0x41, 0x50, 0x49, 0x43], 10); // APIC
    id3[14] = (apicSize >>> 24) & 0xff;
    id3[15] = (apicSize >>> 16) & 0xff;
    id3[16] = (apicSize >>> 8) & 0xff;
    id3[17] = apicSize & 0xff;
    id3.set(apicHeader, 20);
    id3.set(pngBytes, 20 + apicHeader.length);

    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:cover-art') });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });

    try {
      const taggedFile = new File([id3], 'cover.mp3', { type: 'audio/mpeg' });
      render(<CustomAudioPlayer src="blob:tagged" file={taggedFile} title="cover.mp3" subtitle="MP3" />);
      const artworkImg = await screen.findByAltText('cover.mp3 artwork');
      expect(artworkImg).toHaveAttribute('src', 'blob:cover-art');
      await waitFor(() => expect(screen.queryByTestId('audio-visualizer-bars')).not.toBeInTheDocument());
    } finally {
      Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: origCreate });
      Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: origRevoke });
    }
  });

  it('stops playback head cleanly at single-cut Out limit', () => {
    const onSeek = vi.fn();
    const onTogglePlay = vi.fn();
    const { rerender } = render(
      <TrimTimeline
        duration={30}
        currentTime={10}
        isPlaying={false}
        onTogglePlay={onTogglePlay}
        onSeek={onSeek}
        onChange={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Out ]' }));

    rerender(
      <TrimTimeline
        duration={30}
        currentTime={5}
        isPlaying={true}
        onTogglePlay={onTogglePlay}
        onSeek={onSeek}
        onChange={vi.fn()}
      />,
    );

    rerender(
      <TrimTimeline
        duration={30}
        currentTime={10.1}
        isPlaying={true}
        onTogglePlay={onTogglePlay}
        onSeek={onSeek}
        onChange={vi.fn()}
      />,
    );

    expect(onSeek).toHaveBeenCalledWith(10);
    expect(onTogglePlay).toHaveBeenCalledOnce();
  });
});

