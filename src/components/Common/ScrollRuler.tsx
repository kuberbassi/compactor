import { useEffect, useState } from 'react';

const SECTIONS = [
  { id: 'home-hero', label: 'COMPACTOR' },
  { id: 'quick-finder', label: 'FINDER' },
  { id: 'tool-library', label: 'LINEUP' },
  { id: 'privacy-principles', label: 'PRINCIPLES' },
] as const;

export function ScrollRuler() {
  const [activeId, setActiveId] = useState<string>('home-hero');
  const [scrollProgress, setScrollProgress] = useState(0);

  useEffect(() => {
    const onScroll = () => {
      const scrollY = window.scrollY;
      const docHeight = document.documentElement.scrollHeight - window.innerHeight;
      const progress = docHeight > 0 ? Math.min(1, Math.max(0, scrollY / docHeight)) : 0;
      setScrollProgress(progress);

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

    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const activeIndex = SECTIONS.findIndex((s) => s.id === activeId);
  const activeLabel = SECTIONS[activeIndex]?.label || 'COMPACTOR';

  return (
    <aside className="artcraft-ruler" aria-label="Page sections">
      {/* Dynamic Full Height Frame Ticks */}
      <div className="artcraft-ruler__ticks" aria-hidden="true">
        {Array.from({ length: 32 }).map((_, i) => {
          const tickPct = i / 31;
          const isPassed = tickPct <= scrollProgress;
          return (
            <span
              key={i}
              className={`${i % 8 === 0 ? 'is-major' : ''} ${isPassed ? 'is-passed' : ''}`}
            />
          );
        })}
      </div>

      {/* Right Fixed Frame Section Labels */}
      <nav className="artcraft-ruler__nav" aria-label="Section shortcuts">
        {SECTIONS.map((sec, idx) => {
          const active = activeId === sec.id;
          return (
            <button
              key={sec.id}
              type="button"
              onClick={() => document.getElementById(sec.id)?.scrollIntoView({ behavior: 'smooth' })}
              className={active ? 'is-active' : ''}
              aria-current={active ? 'true' : undefined}
            >
              <span className="artcraft-ruler__nav-num">0{idx + 1}</span>
              <span className="artcraft-ruler__nav-text">{sec.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Floating Active Section Indicator */}
      <div className="artcraft-ruler__active-indicator" aria-hidden="true">
        <span className="artcraft-ruler__active-index">0{activeIndex + 1}</span>
        <span className="artcraft-ruler__active-label">{activeLabel}</span>
      </div>
    </aside>
  );
}
