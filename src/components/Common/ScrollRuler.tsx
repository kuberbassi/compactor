import { useEffect, useState } from 'react';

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
  const [sectionPositions, setSectionPositions] = useState<number[]>([0, 0.28, 0.52, 0.78, 0.98]);

  useEffect(() => {
    const computePositions = () => {
      const docHeight = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const positions = SECTIONS.map((sec, idx) => {
        if (idx === 0) return 0;
        if (idx === SECTIONS.length - 1) return 0.985;
        const el = document.getElementById(sec.id);
        if (!el) return idx / (SECTIONS.length - 1);
        return Math.min(0.88, Math.max(0.08, (el.offsetTop - window.innerHeight * 0.22) / docHeight));
      });
      setSectionPositions(positions);
    };

    const onScroll = () => {
      const scrollY = window.scrollY;
      const docHeight = document.documentElement.scrollHeight - window.innerHeight;
      const progress = docHeight > 0 ? Math.min(1, Math.max(0, scrollY / docHeight)) : 0;
      setScrollProgress(progress);

      if (docHeight > 0 && scrollY >= docHeight - 36) {
        setActiveId('site-footer');
        return;
      }

      const marker = scrollY + window.innerHeight * 0.35;
      let current: string = SECTIONS[0].id;
      for (const sec of SECTIONS) {
        const el = document.getElementById(sec.id);
        if (el && el.offsetTop <= marker) {
          current = sec.id;
        }
      }
      setActiveId(current);
    };

    computePositions();
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', computePositions, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', computePositions);
    };
  }, []);

  const scrollToSection = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <aside className="artcraft-ruler" aria-label="Page sections">
      <div className="artcraft-ruler__rail">
        {/* Vertical track + active progress fill */}
        <div className="artcraft-ruler__track" aria-hidden="true">
          <div
            className="artcraft-ruler__progress"
            style={{ height: `${Math.round(scrollProgress * 100)}%` }}
          />
          <div
            className="artcraft-ruler__needle"
            style={{ top: `${Math.round(scrollProgress * 100)}%` }}
          />
        </div>

        {/* Precision graduated ticks */}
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

        {/* Section markers aligned to actual scroll positions */}
        <nav className="artcraft-ruler__nav" aria-label="Section shortcuts">
          {SECTIONS.map((sec, idx) => {
            const active = activeId === sec.id;
            const posPct = Math.round((sectionPositions[idx] ?? idx / (SECTIONS.length - 1)) * 100);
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
                <span className="artcraft-ruler__nav-num">0{idx + 1}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </aside>
  );
}
