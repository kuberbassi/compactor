import { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { FileAudio, FileImage, FileText, FileVideo, RefreshCw, ShieldCheck } from 'lucide-react';
import { prefersReducedMotion } from '../../utils/motion';

const ORBIT_BADGES = [
  { label: 'PDF', color: '#ff4d2e', glow: 'rgba(255, 77, 46, 0.35)', x: '14%', y: '20%', Icon: FileText },
  { label: 'IMAGE', color: '#3b82f6', glow: 'rgba(59, 130, 246, 0.35)', x: '84%', y: '18%', Icon: FileImage },
  { label: 'VIDEO', color: '#a855f7', glow: 'rgba(168, 85, 247, 0.35)', x: '8%', y: '68%', Icon: FileVideo },
  { label: 'AUDIO', color: '#2ce583', glow: 'rgba(44, 229, 131, 0.35)', x: '88%', y: '66%', Icon: FileAudio },
  { label: 'CONVERT', color: '#f5b82e', glow: 'rgba(245, 184, 46, 0.35)', x: '24%', y: '82%', Icon: RefreshCw },
  { label: 'HASH', color: '#06b6d4', glow: 'rgba(6, 182, 212, 0.35)', x: '74%', y: '82%', Icon: ShieldCheck },
] as const;

export function ArtcraftHeroOrbit() {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = rootRef.current;
    if (!el || prefersReducedMotion()) return;

    const ctx = gsap.context(() => {
      const rings = el.querySelectorAll('.artcraft-orbit__ring');
      rings.forEach((ring, idx) => {
        gsap.to(ring, {
          rotation: idx % 2 === 0 ? 360 : -360,
          duration: 38 + idx * 14,
          repeat: -1,
          ease: 'none',
          transformOrigin: '50% 50%',
        });
      });

      const badges = el.querySelectorAll('.artcraft-orbit__badge');
      gsap.fromTo(
        badges,
        { opacity: 0, scale: 0.84, y: 12 },
        {
          opacity: 1,
          scale: 1,
          y: 0,
          duration: 0.7,
          stagger: 0.08,
          ease: 'power3.out',
          clearProps: 'transform,opacity',
        },
      );
    }, el);

    return () => ctx.revert();
  }, []);

  return (
    <div ref={rootRef} className="artcraft-orbit" aria-hidden="true">
      <svg className="artcraft-orbit__svg" viewBox="0 0 1000 620" fill="none">
        <defs>
          <linearGradient id="ac-grad-1" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#ff4d2e" stopOpacity="0.65" />
            <stop offset="45%" stopColor="#f5b82e" stopOpacity="0.15" />
            <stop offset="100%" stopColor="#3b82f6" stopOpacity="0.6" />
          </linearGradient>
          <linearGradient id="ac-grad-2" x1="100%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#a855f7" stopOpacity="0.6" />
            <stop offset="50%" stopColor="#2ce583" stopOpacity="0.2" />
            <stop offset="100%" stopColor="#ff4d2e" stopOpacity="0.45" />
          </linearGradient>
        </defs>
        <g className="artcraft-orbit__ring">
          <circle cx="500" cy="310" r="245" stroke="url(#ac-grad-1)" strokeWidth="1.2" strokeDasharray="240 160 120 220" />
        </g>
        <g className="artcraft-orbit__ring">
          <circle cx="500" cy="310" r="340" stroke="url(#ac-grad-2)" strokeWidth="1.1" strokeDasharray="320 210 180 280" />
        </g>
        <g className="artcraft-orbit__ring">
          <circle cx="500" cy="310" r="435" stroke="rgba(255,255,255,0.08)" strokeWidth="1" strokeDasharray="160 280 200 320" />
        </g>
      </svg>

      {ORBIT_BADGES.map(({ label, color, glow, x, y, Icon }) => (
        <div
          key={label}
          className="artcraft-orbit__badge"
          style={{
            left: x,
            top: y,
            borderColor: color,
            boxShadow: `0 0 28px ${glow}`,
          }}
        >
          <span className="artcraft-orbit__badge-icon" style={{ backgroundColor: color }}>
            <Icon className="w-4 h-4 text-[#151615]" />
          </span>
          <span className="artcraft-orbit__badge-label">{label}</span>
        </div>
      ))}
    </div>
  );
}
