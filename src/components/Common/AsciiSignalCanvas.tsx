import { useEffect, useRef } from 'react';
import { prefersReducedMotion } from '../../utils/motion';

const GLYPHS = ['.', ':', '+', '*', '=', '#', '/', '\\', '0', '1', '_'];

export function AsciiSignalCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || prefersReducedMotion()) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let width = 0;
    let height = 0;
    const pointer = { x: -9999, y: -9999, active: false };

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = parent.clientWidth;
      height = parent.clientHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    const parent = canvas.parentElement;
    const onMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      pointer.x = e.clientX - rect.left;
      pointer.y = e.clientY - rect.top;
      pointer.active = true;
    };
    const onLeave = () => {
      pointer.active = false;
    };

    parent?.addEventListener('pointermove', onMove);
    parent?.addEventListener('pointerleave', onLeave);

    const cellW = 24;
    const cellH = 26;
    let startTime = performance.now();

    const render = (now: number) => {
      const t = (now - startTime) * 0.001;
      ctx.clearRect(0, 0, width, height);
      ctx.font = '500 11px "IBM Plex Mono", ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const cols = Math.ceil(width / cellW);
      const rows = Math.ceil(height / cellH);

      for (let r = 0; r < rows; r += 1) {
        const y = r * cellH + cellH * 0.5;
        for (let c = 0; c < cols; c += 1) {
          const x = c * cellW + cellW * 0.5;

          // Sequencer wave across grid
          const wave =
            Math.sin(c * 0.28 - t * 1.9 + Math.cos(r * 0.35 + t * 0.8)) * 0.5 + 0.5;

          let hoverBoost = 0;
          if (pointer.active) {
            const dx = x - pointer.x;
            const dy = y - pointer.y;
            const dist = Math.hypot(dx, dy);
            if (dist < 170) {
              hoverBoost = 1 - dist / 170;
            }
          }

          const intensity = Math.min(1, wave * 0.42 + hoverBoost * 0.9);
          if (intensity < 0.18) continue;

          const glyphIdx =
            Math.floor((wave * 7 + hoverBoost * 6 + Math.sin(c * 13.7 + r * 7.3) * 2 + t * 1.4)) %
            GLYPHS.length;
          const glyph = GLYPHS[Math.abs(glyphIdx)];

          if (hoverBoost > 0.62) {
            ctx.fillStyle = `rgba(255, 77, 46, ${(0.35 + hoverBoost * 0.55).toFixed(2)})`;
          } else if (hoverBoost > 0.25) {
            ctx.fillStyle = `rgba(245, 184, 46, ${(0.25 + hoverBoost * 0.4).toFixed(2)})`;
          } else if (wave > 0.94 && (c + r) % 7 === 0) {
            ctx.fillStyle = 'rgba(44, 229, 131, 0.32)';
          } else {
            ctx.fillStyle = `rgba(242, 242, 243, ${(intensity * 0.22).toFixed(3)})`;
          }

          ctx.fillText(glyph, x, y);
        }
      }

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      parent?.removeEventListener('pointermove', onMove);
      parent?.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="dashboard-v2__ascii-canvas"
    />
  );
}
