import { useEffect, useState } from 'react';

const SECTIONS = [
  { id: 'home-hero', label: 'COMPACTOR' },
  { id: 'quick-finder', label: 'FINDER' },
  { id: 'tool-library', label: 'LINEUP' },
  { id: 'privacy-principles', label: 'PRINCIPLES' },
] as const;

export function ScrollRuler() {
  const [activeId, setActiveId] = useState<string>('home-hero');

  useEffect(() => {
    const onScroll = () => {
      const marker = window.scrollY + window.innerHeight * 0.35;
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

  return (
    <aside className="artcraft-ruler" aria-label="Page sections">
      <div className="artcraft-ruler__ticks" aria-hidden="true">
        {Array.from({ length: 24 }).map((_, i) => (
          <span key={i} className={i % 6 === 0 ? 'is-major' : ''} />
        ))}
      </div>
      <nav className="artcraft-ruler__nav">
        {SECTIONS.map((sec) => {
          const active = activeId === sec.id;
          return (
            <button
              key={sec.id}
              type="button"
              onClick={() => document.getElementById(sec.id)?.scrollIntoView({ behavior: 'smooth' })}
              className={active ? 'is-active' : ''}
            >
              {sec.label}
            </button>
          );
        })}
      </nav>
    </aside>
  );
}
