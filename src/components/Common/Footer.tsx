import type { MouseEvent } from 'react';
import { ArrowUp, ArrowUpRight, LockKeyhole, ShieldCheck } from 'lucide-react';
import { BrandMark } from './BrandMark';
import { pathForTool } from '../../config/toolRoutes';
import { TOOLS } from '../../pages/Dashboard/data';
import StrokeText from '../StrokeText';

interface FooterProps { onNavigate?: (href: string) => void }

const FOOTER_GROUPS = [
  { index: '01', title: 'PDF ENGINE', toolIds: ['pdf-edit', 'pdf-compress', 'pdf-organize', 'pdf-protect'] },
  { index: '02', title: 'CREATE & CONVERT', toolIds: ['pdf-jpg-to-pdf', 'pdf-word-to-pdf', 'rasterbator', 'universal-converter'] },
  { index: '03', title: 'MEDIA BENCH', toolIds: ['image-optimizer', 'video-compressor', 'audio-optimizer', 'metadata-editor'] },
] as const;

export function Footer({ onNavigate }: FooterProps) {
  const navigate = (event: MouseEvent<HTMLAnchorElement>, id: string) => {
    event.preventDefault();
    onNavigate?.(id);
  };

  return (
    <footer className="footer-v2 footer-v2--bench">
      <div className="footer-v2__shell">
        {/* Top Hardware Header Strip */}
        <div className="footer-v2__topbar">
          <div className="footer-v2__brand-group">
            <div className="footer-v2__logo">
              <BrandMark />
              <strong>compactor</strong>
            </div>
            <span className="footer-v2__divider" aria-hidden="true" />
            <span className="footer-v2__tagline">LOCAL PROCESSING BENCH · ZERO SERVER UPLOADS</span>
          </div>

          <div className="footer-v2__status-group">
            <span className="footer-v2__led-pill">
              <i aria-hidden="true" />
              <span>ON-DEVICE READY</span>
            </span>
            <button
              type="button"
              onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
              className="footer-v2__top-btn"
              aria-label="Scroll back to top"
            >
              <span>TOP</span>
              <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* 1px Hairline Architectural Grid */}
        <div className="footer-v2__bench-grid">
          {FOOTER_GROUPS.map(group => (
            <div key={group.title} className="footer-v2__cell">
              <div className="footer-v2__cell-head">
                <span className="footer-v2__cell-index">{group.index}</span>
                <h3>{group.title}</h3>
              </div>
              <div className="footer-v2__cell-links">
                {group.toolIds
                  .map(id => TOOLS.find(tool => tool.id === id))
                  .filter((tool): tool is (typeof TOOLS)[number] => Boolean(tool))
                  .map(tool => (
                    <a
                      key={tool.id}
                      href={pathForTool(tool.id)}
                      onClick={event => navigate(event, tool.id)}
                    >
                      <span>{tool.title}</span>
                      <ArrowUpRight aria-hidden="true" />
                    </a>
                  ))}
              </div>
            </div>
          ))}

          {/* 4th Cell: Hardware Telemetry & Legal */}
          <div className="footer-v2__cell footer-v2__cell--manifesto">
            <div className="footer-v2__cell-head">
              <span className="footer-v2__cell-index">04</span>
              <h3>ARCHITECTURE</h3>
            </div>
            <p className="footer-v2__manifesto-copy">
              Built for fast, private file work. PDF, image, video, and audio pipelines execute inside your local sandbox.
            </p>
            <div className="footer-v2__spec-row">
              <div>
                <LockKeyhole className="w-3.5 h-3.5" aria-hidden="true" />
                <span>0 B UPLOADED</span>
              </div>
              <div>
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span>NO ACCOUNT</span>
              </div>
            </div>
            <nav className="footer-v2__legal-links" aria-label="Legal">
              <a href="/privacy" onClick={event => navigate(event, 'privacy')}>Privacy</a>
              <a href="/terms" onClick={event => navigate(event, 'terms')}>Terms</a>
              <a href="https://kuberbassi.com" target="_blank" rel="noopener noreferrer">
                Kuber Bassi <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
              </a>
            </nav>
          </div>
        </div>

        {/* Meta Strip */}
        <div className="footer-v2__meta-strip">
          <span>© {new Date().getFullYear()} COMPACTOR</span>
          <span>MATTE WORKBENCH EDITION</span>
        </div>
      </div>

      {/* Half-clipped Giant COMPACTOR Wordmark flush at bottom */}
      <div className="footer-v2__giant-watermark" aria-hidden="true">
        <StrokeText
          text="COMPACTOR"
          strokeColor="rgba(255, 255, 255, 0.1)"
          fillColor="rgba(255, 255, 255, 0.025)"
          strokeWidth={2}
          drawDuration={1.8}
          fillDelay={0.5}
          fontSize={250}
          fontWeight={900}
          fontFamily="Inter, system-ui, sans-serif"
          letterSpacing={-7}
          trigger="scroll"
          fillMode="wipe"
          className="footer-v2__giant-stroke"
        />
      </div>
    </footer>
  );
}
