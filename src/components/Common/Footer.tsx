import type { MouseEvent } from 'react';
import { ArrowUp, ArrowUpRight, LockKeyhole, ShieldCheck } from 'lucide-react';
import { BrandMark } from './BrandMark';
import StrokeText from '../StrokeText';

interface FooterProps { onNavigate?: (href: string) => void }

export function Footer({ onNavigate }: FooterProps) {
  const navigate = (event: MouseEvent<HTMLAnchorElement>, id: string) => {
    event.preventDefault();
    onNavigate?.(id);
  };

  const scrollToSection = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <footer id="site-footer" className="footer-v2 footer-v2--bench">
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
              <span>BACK TO TOP</span>
              <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Spacious Editorial Manifesto + Essential Navigation */}
        <div className="footer-v2__editorial-band">
          <div className="footer-v2__manifesto-col">
            <span className="footer-v2__kicker">
              <em className="hw-index">/ 04</em> ARCHITECTURE
            </span>
            <h2 className="footer-v2__headline">
              Private by design.<br />
              <span>Fast by default.</span>
            </h2>
            <p className="footer-v2__manifesto-copy">
              Every PDF, image, video, and audio pipeline runs directly inside your local sandbox—no upload queues, no accounts, and zero server retention.
            </p>
            <div className="footer-v2__spec-row">
              <div>
                <LockKeyhole className="w-3.5 h-3.5" aria-hidden="true" />
                <span>0 B UPLOADED</span>
              </div>
              <div>
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span>LOCAL SANDBOX</span>
              </div>
            </div>
          </div>

          <div className="footer-v2__essentials-col">
            <div className="footer-v2__nav-group">
              <h3>SECTIONS</h3>
              <button type="button" onClick={() => scrollToSection('home-hero')}>Overview</button>
              <button type="button" onClick={() => scrollToSection('quick-finder')}>Quick Finder</button>
              <button type="button" onClick={() => scrollToSection('tool-library')}>Toolkit</button>
              <button type="button" onClick={() => scrollToSection('privacy-principles')}>Privacy</button>
            </div>

            <div className="footer-v2__nav-group">
              <h3>LEGAL &amp; AUTHOR</h3>
              <a href="/privacy" onClick={event => navigate(event, 'privacy')}>
                <span>Privacy Policy</span>
                <ArrowUpRight aria-hidden="true" />
              </a>
              <a href="/terms" onClick={event => navigate(event, 'terms')}>
                <span>Terms of Use</span>
                <ArrowUpRight aria-hidden="true" />
              </a>
              <a href="https://kuberbassi.com" target="_blank" rel="noopener noreferrer">
                <span>Kuber Bassi</span>
                <ArrowUpRight aria-hidden="true" />
              </a>
            </div>
          </div>
        </div>

        {/* Meta Strip */}
        <div className="footer-v2__meta-strip">
          <span>© {new Date().getFullYear()} COMPACTOR · ALL PROCESSING LOCAL</span>
          <span>MATTE WORKBENCH EDITION</span>
        </div>
      </div>

      {/* Monumental Half-Visible COMPACTOR Wordmark flush at bottom */}
      <div className="footer-v2__giant-watermark" aria-hidden="true">
        <StrokeText
          text="COMPACTOR"
          strokeColor="rgba(255, 255, 255, 0.14)"
          fillColor="rgba(255, 255, 255, 0.035)"
          strokeWidth={2}
          drawDuration={1.8}
          fillDelay={0.45}
          fontSize={280}
          fontWeight={900}
          fontFamily="Inter, system-ui, sans-serif"
          letterSpacing={-8}
          trigger="scroll"
          fillMode="wipe"
          className="footer-v2__giant-stroke"
        />
      </div>
    </footer>
  );
}
