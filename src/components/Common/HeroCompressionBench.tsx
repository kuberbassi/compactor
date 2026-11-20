import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ArrowUpRight, Cpu, ShieldCheck } from 'lucide-react';
import { prefersReducedMotion } from '../../utils/motion';

interface BenchPreset {
  id: 'pdf' | 'image' | 'video' | 'audio';
  label: string;
  toolId: string;
  toolLabel: string;
  sampleName: string;
  before: string;
  after: string;
  savedPct: number;
  engine: string;
  accent: string;
}

const PRESETS: BenchPreset[] = [
  {
    id: 'pdf',
    label: 'PDF',
    toolId: 'pdf-compress',
    toolLabel: 'Open PDF Compressor',
    sampleName: 'quarterly_report_scan.pdf',
    before: '14.8 MB',
    after: '1.6 MB',
    savedPct: 89,
    engine: 'RUST LOPDF + DPI ENGINE',
    accent: '#ff4d2e',
  },
  {
    id: 'image',
    label: 'IMAGE',
    toolId: 'image-optimizer',
    toolLabel: 'Open Image Compressor',
    sampleName: 'camera_raw_export.png',
    before: '6.4 MB',
    after: '780 KB',
    savedPct: 88,
    engine: 'RUST NEUQUANT + LANCZOS3',
    accent: '#3b82f6',
  },
  {
    id: 'video',
    label: 'VIDEO',
    toolId: 'video-compressor',
    toolLabel: 'Open Video Compressor',
    sampleName: 'screen_capture_4k.mp4',
    before: '420 MB',
    after: '64 MB',
    savedPct: 85,
    engine: 'NATIVE FFMPEG / WASM',
    accent: '#a855f7',
  },
  {
    id: 'audio',
    label: 'AUDIO',
    toolId: 'audio-optimizer',
    toolLabel: 'Open Audio Tools',
    sampleName: 'master_session_mix.wav',
    before: '48.2 MB',
    after: '4.1 MB',
    savedPct: 91,
    engine: 'ESSENTIA + FFMPEG CORE',
    accent: '#2ce583',
  },
];

export function HeroCompressionBench({
  onSelectTool,
}: {
  onSelectTool: (toolId: string) => void;
}) {
  const [activeIdx, setActiveIdx] = useState(0);
  const bodyRef = useRef<HTMLDivElement>(null);
  const preset = PRESETS[activeIdx];
  const remainingPct = Math.max(6, 100 - preset.savedPct);

  useEffect(() => {
    const el = bodyRef.current;
    if (!el || prefersReducedMotion()) return;
    gsap.fromTo(
      el,
      { opacity: 0.4, y: 6 },
      { opacity: 1, y: 0, duration: 0.24, ease: 'power2.out', clearProps: 'transform,opacity' },
    );
  }, [activeIdx]);

  return (
    <div className="hero-bench-container">
      <div className="hero-bench-heading-strip" aria-hidden="true">
        <h2 className="hero-bench-heading-title">COMPACTOR</h2>
        <span className="hero-bench-heading-tag">LOCAL PROCESSING BENCH</span>
      </div>
      <div className="hero-bench" aria-label="Interactive local compression preview">
      <div className="hero-bench__bar">
        <span className="hero-bench__title">
          <Cpu className="w-3.5 h-3.5" />
          COMPACTOR ENGINE BENCH
        </span>
        <span className="hero-bench__status">
          <i style={{ backgroundColor: preset.accent }} />
          LOCAL
        </span>
      </div>

      <div className="hero-bench__tabs" role="tablist" aria-label="Preview format">
        {PRESETS.map((item, idx) => {
          const isActive = idx === activeIdx;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveIdx(idx)}
              className={isActive ? 'is-active' : ''}
              style={isActive ? { borderBottomColor: item.accent } : undefined}
            >
              <span>0{idx + 1}</span>
              {item.label}
            </button>
          );
        })}
      </div>

      <div ref={bodyRef} className="hero-bench__body">
        <div className="hero-bench__file-row">
          <span className="hero-bench__filename">{preset.sampleName}</span>
          <span className="hero-bench__engine">{preset.engine}</span>
        </div>

        <div className="hero-bench__stats">
          <div>
            <small>ORIGINAL</small>
            <strong>{preset.before}</strong>
          </div>
          <div>
            <small>OPTIMIZED</small>
            <strong style={{ color: preset.accent }}>{preset.after}</strong>
          </div>
          <div>
            <small>REDUCTION</small>
            <strong>-{preset.savedPct}%</strong>
          </div>
        </div>

        <div className="hero-bench__gauge">
          <div
            className="hero-bench__gauge-fill"
            style={{ width: `${remainingPct}%`, backgroundColor: preset.accent }}
          />
        </div>

        <div className="hero-bench__footer">
          <span className="hero-bench__privacy">
            <ShieldCheck className="w-3.5 h-3.5" />
            Zero bytes leave your device
          </span>
          <button
            type="button"
            className="hero-bench__launch"
            onClick={() => onSelectTool(preset.toolId)}
          >
            {preset.toolLabel}
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
    </div>
  );
}
