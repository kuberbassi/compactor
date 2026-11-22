import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

const SECTIONS = [
  { id: 'home-hero', label: 'COMPACTOR' },
  { id: 'quick-finder', label: 'FINDER' },
  { id: 'tool-library', label: 'LINEUP' },
  { id: 'privacy-principles', label: 'PRINCIPLES' },
  { id: 'site-footer', label: 'FOOTER' },
] as const;

export function ScrollRuler() {
  const [activeId, setActiveId] = useState<string>('home-hero');
  const [scrollProgress, setScrollProgress] = useState(0);
  const [sectionPositions, setSectionPositions] = useState<number[]>([0.02, 0.28, 0.52, 0.76, 0.98]);

  useEffect(() => {
    const computePositions = () => {
      const vh = window.innerHeight;
      const docHeight = Math.max(1, document.documentElement.scrollHeight - vh);
      const raw = SECTIONS.map((sec, idx) => {
        if (idx === 0) return 0.02;
        if (idx === SECTIONS.length - 1) return 0.98;
        const el = document.getElementById(sec.id);
        if (!el) return idx / (SECTIONS.length - 1);
        const rect = el.getBoundingClientRect();
        const elMid = rect.top + window.scrollY + rect.height * 0.5;
        const targetProgress = (elMid - vh * 0.5) / docHeight;
        return Math.min(0.9, Math.max(0.1, targetProgress));
      });
      // Keep badges strictly ordered with a minimum 6% separation
      for (let i = 1; i < raw.length - 1; i++) {
        if (raw[i] < raw[i - 1] + 0.06) raw[i] = Math.min(0.92, raw[i - 1] + 0.06);
      }
      setSectionPositions(raw);
    };

    const onScroll = () => {
      const vh = window.innerHeight;
      const scrollY = window.scrollY;
      const docHeight = document.documentElement.scrollHeight - vh;
      const progress = docHeight > 0 ? Math.min(1, Math.max(0, scrollY / docHeight)) : 0;
      setScrollProgress(progress);

      if (docHeight > 0 && scrollY >= docHeight - 48) {
        setActiveId('site-footer');
        return;
      }
      if (scrollY <= 48) {
        setActiveId('home-hero');
        return;
      }

      const marker = scrollY + vh * 0.5;
      let current: string = SECTIONS[0].id;
      let bestDist = Infinity;
      for (const sec of SECTIONS) {
        const el = document.getElementById(sec.id);
        if (el) {
          const rect = el.getBoundingClientRect();
          const elMid = rect.top + scrollY + rect.height * 0.5;
          const dist = Math.abs(elMid - marker);
          if (dist < bestDist) {
            bestDist = dist;
            current = sec.id;
          }
        }
      }
      setActiveId(current);
    };

    computePositions();
    onScroll();

    const resizeObserver = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
          computePositions();
          onScroll();
        })
      : null;
    resizeObserver?.observe(document.documentElement);

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', computePositions, { passive: true });
    return () => {
      resizeObserver?.disconnect();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', computePositions);
    };
  }, []);

  const scrollToSection = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const rulerNode = (
    <aside className="artcraft-ruler" aria-label="Page sections">
      <div className="artcraft-ruler__rail">
        <div className="artcraft-ruler__track" aria-hidden="true">
          <div
            className="artcraft-ruler__progress"
            style={{ height: `${(scrollProgress * 100).toFixed(2)}%` }}
          />
          <div
            className="artcraft-ruler__needle"
            style={{ top: `${(scrollProgress * 100).toFixed(2)}%` }}
          />
        </div>

        <div className="artcraft-ruler__ticks" aria-hidden="true">
          {Array.from({ length: 33 }).map((_, i) => {
            const tickPct = i / 32;
            const isMajor = i % 8 === 0;
            const isPassed = scrollProgress > 0.01 && tickPct <= scrollProgress;
            return (
              <span
                key={i}
                className={`${isMajor ? 'is-major' : ''} ${isPassed ? 'is-passed' : ''}`}
              />
            );
          })}
        </div>

        <nav className="artcraft-ruler__nav" aria-label="Section shortcuts">
          {SECTIONS.map((sec, idx) => {
            const active = activeId === sec.id;
            const posPct = ((sectionPositions[idx] ?? idx / (SECTIONS.length - 1)) * 100).toFixed(2);
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => scrollToSection(sec.id)}
                className={active ? 'is-active' : ''}
                style={{ top: `${posPct}%` }}
                aria-current={active ? 'true' : undefined}
              >
                <span className="artcraft-ruler__nav-text">{sec.label}</span>
                <span className="artcraft-ruler__nav-num">0{idx}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </aside>
  );

  return typeof document !== 'undefined' ? createPortal(rulerNode, document.body) : rulerNode;
}
