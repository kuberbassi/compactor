import { useEffect, useState, type MouseEvent } from 'react';
import { ArrowUp, ArrowUpRight, Globe, LockKeyhole, Mail, ShieldCheck } from 'lucide-react';
import { BrandMark } from './BrandMark';
import StrokeText from '../StrokeText';
import { WarmTooltip, WarmTooltipGroup } from '../WarmTooltip';
import { getDesktopCapabilities, isTauriDesktop } from '../../utils/desktopBridge';

interface FooterProps { onNavigate?: (href: string) => void }

export function Footer({ onNavigate }: FooterProps) {
  const [isDesktop, setIsDesktop] = useState<boolean>(() => isTauriDesktop());

  useEffect(() => {
    if (!isTauriDesktop()) return;
    let active = true;
    getDesktopCapabilities().then(caps => {
      if (active && caps?.isDesktop) setIsDesktop(true);
    }).catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const navigate = (event: MouseEvent<HTMLAnchorElement>, id: string) => {
    event.preventDefault();
    onNavigate?.(id);
  };

  const scrollToSection = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <WarmTooltipGroup delay={240} warmWindow={600}>
      <footer id="site-footer" className="footer-v2 footer-v2--bench">
        <div className="footer-v2__shell">
          {/* Top Hardware Header Strip */}
          <div className="footer-v2__topbar">
            <div className="footer-v2__brand-group">
              <div className="footer-v2__logo">
                <span className="footer-v2__logo-icon-cell">
                  <BrandMark className="brand-mark" />
                </span>
                <span className="footer-v2__logo-wordmark-cell">
                  <strong>compactor</strong>
                  <small>{isDesktop ? 'DESKTOP · NO LIMITS' : 'FILE WORKSPACE'}</small>
                </span>
              </div>
              <span className="footer-v2__divider" aria-hidden="true" />
              <span className="footer-v2__tagline">LOCAL PROCESSING BENCH · ZERO SERVER UPLOADS</span>
            </div>

            <div className="footer-v2__status-group">
              <span className="footer-v2__led-pill">
                <i aria-hidden="true" />
                <span>ON-DEVICE READY</span>
              </span>
              <WarmTooltip content="Scroll back to top" side="top" size="sm" radius={0} surfaceColor="#1b1c1b" inkColor="#ececed">
                <button
                  type="button"
                  onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                  className="footer-v2__top-btn"
                  aria-label="Scroll back to top"
                >
                  <span>BACK TO TOP</span>
                  <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </WarmTooltip>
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
                <WarmTooltip content="Jump to Hero overview" side="left" size="sm" radius={0} surfaceColor="#1b1c1b" inkColor="#ececed">
                  <button type="button" onClick={() => scrollToSection('home-hero')}>Overview</button>
                </WarmTooltip>
                <WarmTooltip content="Jump to Quick Finder search" side="left" size="sm" radius={0} surfaceColor="#1b1c1b" inkColor="#ececed">
                  <button type="button" onClick={() => scrollToSection('quick-finder')}>Quick Finder</button>
                </WarmTooltip>
                <WarmTooltip content="Jump to full Toolkit grid" side="left" size="sm" radius={0} surfaceColor="#1b1c1b" inkColor="#ececed">
                  <button type="button" onClick={() => scrollToSection('tool-library')}>Toolkit</button>
                </WarmTooltip>
                <WarmTooltip content="Jump to Sandbox Principles" side="left" size="sm" radius={0} surfaceColor="#1b1c1b" inkColor="#ececed">
                  <button type="button" onClick={() => scrollToSection('privacy-principles')}>Privacy</button>
                </WarmTooltip>
              </div>

              <div className="footer-v2__nav-group">
                <h3>LEGAL &amp; AUTHOR</h3>
                <WarmTooltip content="Read local-first privacy policy" side="left" size="sm" radius={0} surfaceColor="#1b1c1b" inkColor="#ececed">
                  <a href="/privacy" onClick={event => navigate(event, 'privacy')}>
                    <span>Privacy Policy</span>
                    <ArrowUpRight aria-hidden="true" />
                  </a>
                </WarmTooltip>
                <WarmTooltip content="Read terms of use" side="left" size="sm" radius={0} surfaceColor="#1b1c1b" inkColor="#ececed">
                  <a href="/terms" onClick={event => navigate(event, 'terms')}>
                    <span>Terms of Use</span>
                    <ArrowUpRight aria-hidden="true" />
                  </a>
                </WarmTooltip>
                <WarmTooltip content="Visit kuberbassi.com" side="left" size="sm" radius={0} surfaceColor="#1b1c1b" inkColor="#ececed">
                  <a href="https://kuberbassi.com" target="_blank" rel="noopener noreferrer">
                    <span>Kuber Bassi</span>
                    <ArrowUpRight aria-hidden="true" />
                  </a>
                </WarmTooltip>
              </div>
            </div>
          </div>

          {/* Meta Strip */}
          <div className="footer-v2__meta-strip">
            <span>© {new Date().getFullYear() <= 2026 ? '2026' : `2026-${String(new Date().getFullYear()).slice(-2)}`} <a href="https://kuberbassi.com" target="_blank" rel="noopener noreferrer" style={{ color: "inherit", textDecoration: "none" }}>Kuber Bassi</a></span>
            <div className="footer-v2__meta-links">
              <span>{isDesktop ? 'DESKTOP EDITION' : 'WEB WORKSPACE'}</span>
              <nav aria-label="External links">
                <WarmTooltip content="GitHub repository" side="top" size="sm" radius={0} surfaceColor="#1b1c1b" inkColor="#ececed">
                  <a
                    href="https://github.com/kuberbassi/compactor"
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="GitHub repository"
                  >
                    <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                      <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z" />
                    </svg>
                  </a>
                </WarmTooltip>
                <WarmTooltip content="Email me@kuberbassi.com" side="top" size="sm" radius={0} surfaceColor="#1b1c1b" inkColor="#ececed">
                  <a
                    href="mailto:me@kuberbassi.com"
                    aria-label="Email me@kuberbassi.com"
                  >
                    <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                </WarmTooltip>
                <WarmTooltip content="Official site compactor.kuberbassi.com" side="top" size="sm" radius={0} surfaceColor="#1b1c1b" inkColor="#ececed">
                  <a
                    href="https://compactor.kuberbassi.com"
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Official website compactor.kuberbassi.com"
                  >
                    <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                </WarmTooltip>
              </nav>
            </div>
          </div>
        </div>

        {/* Monumental Half-Visible COMPACTOR Wordmark flush at bottom */}
        <div className="footer-v2__giant-watermark" aria-hidden="true">
          <StrokeText
            text="COMPACTOR"
            strokeColor="rgba(255, 255, 255, 0.16)"
            fillColor="rgba(255, 255, 255, 0.045)"
            strokeWidth={2}
            drawDuration={1.4}
            fillDelay={0.3}
            fontSize={280}
            fontWeight={900}
            fontFamily="Inter, system-ui, sans-serif"
            letterSpacing={-8}
            trigger="mount"
            fillMode="wipe"
            className="footer-v2__giant-stroke"
          />
        </div>
      </footer>
    </WarmTooltipGroup>
  );
}
