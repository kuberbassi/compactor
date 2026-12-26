import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Pipette } from 'lucide-react';
import { isTopmostToolbarPortal } from '../toolbar/portalUtils';

const PRESET_SWATCHES = [
  '#111827',
  '#ffffff',
  '#ef4444',
  '#f97316',
  '#facc15',
  '#22c55e',
  '#06b6d4',
  '#3b82f6',
  '#8b5cf6',
  '#ec4899',
  '#64748b',
];

function clamp01(n: number) {
  return Math.max(0, Math.min(1, n));
}

function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-f]{6}$/i.test(clean)) return null;
  const num = parseInt(clean, 16);
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function rgbToHsv(r: number, g: number, b: number): { h: number; s: number; v: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const s = max === 0 ? 0 : d / max;
  return { h, s, v: max };
}

function hsvToHex(h: number, s: number, v: number): string {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let rp = 0;
  let gp = 0;
  let bp = 0;
  if (h < 60) [rp, gp, bp] = [c, x, 0];
  else if (h < 120) [rp, gp, bp] = [x, c, 0];
  else if (h < 180) [rp, gp, bp] = [0, c, x];
  else if (h < 240) [rp, gp, bp] = [0, x, c];
  else if (h < 300) [rp, gp, bp] = [x, 0, c];
  else [rp, gp, bp] = [c, 0, x];
  return rgbToHex((rp + m) * 255, (gp + m) * 255, (bp + m) * 255);
}

interface ColorPopoverButtonProps {
  label: string;
  value: string;
  onChange: (color: string) => void;
  allowTransparent?: boolean;
  ariaLabel?: string;
}

/**
 * Compact Figma-style single-swatch color button that opens a dark obsidian
 * mini-popover with SV spectrum, hue slider, presets, transparent checkerboard
 * option, and hex code entry.
 */
export function ColorPopoverButton({
  label,
  value,
  onChange,
  allowTransparent = false,
  ariaLabel,
}: ColorPopoverButtonProps) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const svBoxRef = useRef<HTMLDivElement>(null);
  const hueBarRef = useRef<HTMLDivElement>(null);
  const popoverId = useId();

  const isTransparent = value === 'transparent';
  const activeHex = isTransparent ? '#ffffff' : value;
  const rgb = hexToRgb(activeHex) ?? { r: 17, g: 24, b: 39 };
  const [hsv, setHsv] = useState(() => rgbToHsv(rgb.r, rgb.g, rgb.b));
  const [hexDraft, setHexDraft] = useState(isTransparent ? 'transparent' : activeHex);

  useEffect(() => {
    setHexDraft(value);
    if (value !== 'transparent') {
      const parsed = hexToRgb(value);
      if (parsed) {
        const nextHsv = rgbToHsv(parsed.r, parsed.g, parsed.b);
        setHsv(prev => ({
          h: parsed.r === parsed.g && parsed.g === parsed.b ? prev.h : nextHsv.h,
          s: nextHsv.s,
          v: nextHsv.v,
        }));
      }
    }
  }, [value]);

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const updatePos = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const popW = Math.min(popoverRef.current?.offsetWidth || 224, window.innerWidth - 16);
      const popH = popoverRef.current?.offsetHeight || 264;
      const left = Math.max(8, Math.min(window.innerWidth - popW - 8, rect.left));
      const top =
        rect.bottom + popH + 8 <= window.innerHeight
          ? rect.bottom + 6
          : Math.max(8, rect.top - popH - 6);
      setCoords({ top, left });
    };
    updatePos();
    window.addEventListener('resize', updatePos);
    window.addEventListener('scroll', updatePos, true);
    return () => {
      window.removeEventListener('resize', updatePos);
      window.removeEventListener('scroll', updatePos, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        popoverRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (!isTopmostToolbarPortal(popoverRef.current)) return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const updateFromSvPointer = (clientX: number, clientY: number) => {
    const rect = svBoxRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;
    const s = clamp01((clientX - rect.left) / rect.width);
    const v = clamp01(1 - (clientY - rect.top) / rect.height);
    const nextHsv = { ...hsv, s, v };
    setHsv(nextHsv);
    onChange(hsvToHex(nextHsv.h, nextHsv.s, nextHsv.v));
  };

  const updateFromHuePointer = (clientX: number) => {
    const rect = hueBarRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return;
    const ratio = clamp01((clientX - rect.left) / rect.width);
    const h = ratio * 359;
    const nextHsv = { ...hsv, h };
    setHsv(nextHsv);
    onChange(hsvToHex(nextHsv.h, nextHsv.s, nextHsv.v));
  };

  const startDrag = (onMove: (x: number, y: number) => void, e: React.MouseEvent) => {
    e.preventDefault();
    onMove(e.clientX, e.clientY);
    const handleMove = (mv: MouseEvent) => onMove(mv.clientX, mv.clientY);
    const handleUp = () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
  };

  const commitHexDraft = (raw: string) => {
    const cleaned = raw.trim().toLowerCase();
    if (allowTransparent && cleaned === 'transparent') {
      onChange('transparent');
      return;
    }
    const normalized = cleaned.startsWith('#') ? cleaned : `#${cleaned}`;
    if (/^#[0-9a-f]{6}$/i.test(normalized)) {
      onChange(normalized);
    } else {
      setHexDraft(value);
    }
  };

  const hasEyeDropper = typeof window !== 'undefined' && 'EyeDropper' in window;
  const pickFromScreen = async () => {
    try {
      const EyeDropperClass = (window as unknown as {
        EyeDropper: new () => { open: () => Promise<{ sRGBHex: string }> };
      }).EyeDropper;
      const result = await new EyeDropperClass().open();
      onChange(result.sRGBHex);
    } catch {
      // User cancelled eyedropper
    }
  };

  const huePureHex = hsvToHex(hsv.h, 1, 1);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen(prev => !prev)}
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        aria-label={ariaLabel ?? `${label} color: ${isTransparent ? 'Transparent' : value}`}
        title={`${label}: ${isTransparent ? 'Transparent' : value}`}
        className={`color-popover-trigger ${open ? 'is-open' : ''}`}
      >
        <span
          className={`color-popover-trigger__chip ${isTransparent ? 'checker-swatch' : ''}`}
          style={isTransparent ? undefined : { backgroundColor: value }}
          aria-hidden="true"
        />
        <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-200">
          {isTransparent ? 'Clear' : value.toUpperCase()}
        </span>
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            id={popoverId}
            ref={popoverRef}
            role="dialog"
            data-toolbar-portal="true"
            aria-label={`${label} color menu`}
            className="color-popover-panel"
            style={{ top: coords.top, left: coords.left }}
          >
            <div className="flex items-center justify-between mb-2">
              <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-zinc-400">
                {label} Color
              </span>
              <span className="font-mono text-[10px] text-zinc-300 uppercase">
                {isTransparent ? 'Transparent' : value}
              </span>
            </div>

            {/* 2D Saturation/Brightness Picker */}
            <div
              ref={svBoxRef}
              onMouseDown={e => startDrag(updateFromSvPointer, e)}
              className="relative w-full h-28 cursor-crosshair border border-[var(--hw-border)] mb-2 select-none"
              style={{
                backgroundColor: huePureHex,
                backgroundImage:
                  'linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent)',
              }}
            >
              <span
                className="absolute w-3 h-3 -ml-1.5 -mt-1.5 border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.8)] pointer-events-none"
                style={{
                  left: `${hsv.s * 100}%`,
                  top: `${(1 - hsv.v) * 100}%`,
                }}
              />
            </div>

            {/* Hue Slider + Screen Eyedropper */}
            <div className="flex items-center gap-2 mb-2.5">
              <div
                ref={hueBarRef}
                onMouseDown={e => startDrag(x => updateFromHuePointer(x), e)}
                className="relative flex-1 h-3 cursor-ew-resize border border-[var(--hw-border)] select-none"
                style={{
                  background:
                    'linear-gradient(to right, #f00 0%, #ff0 17%, #0f0 33%, #0ff 50%, #00f 67%, #f0f 83%, #f00 100%)',
                }}
              >
                <span
                  className="absolute top-[-2px] bottom-[-2px] w-1.5 -ml-[3px] bg-white border border-black pointer-events-none"
                  style={{ left: `${(hsv.h / 360) * 100}%` }}
                />
              </div>
              {hasEyeDropper && (
                <button
                  type="button"
                  onClick={() => void pickFromScreen()}
                  className="w-6 h-6 flex items-center justify-center border border-[var(--hw-border)] bg-[#141514] text-zinc-300 hover:text-white cursor-pointer"
                  title="Pick color from screen"
                  aria-label="Pick color from screen"
                >
                  <Pipette className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
            </div>

            {/* Saved Presets + Checkerboard Transparent Icon */}
            <div className="grid grid-cols-6 gap-1.5 mb-2.5">
              {allowTransparent && (
                <button
                  type="button"
                  onClick={() => {
                    onChange('transparent');
                    setOpen(false);
                  }}
                  title="Transparent"
                  aria-label="Transparent"
                  className={`w-full h-6 checker-swatch border cursor-pointer ${
                    isTransparent ? 'border-white ring-1 ring-white' : 'border-[var(--hw-border)]'
                  }`}
                />
              )}
              {PRESET_SWATCHES.map(swatch => (
                <button
                  key={swatch}
                  type="button"
                  onClick={() => onChange(swatch)}
                  aria-label={`Select color ${swatch}`}
                  title={swatch}
                  className={`w-full h-6 border cursor-pointer ${
                    value.toLowerCase() === swatch.toLowerCase()
                      ? 'border-white ring-1 ring-white'
                      : 'border-white/20'
                  }`}
                  style={{ backgroundColor: swatch }}
                />
              ))}
            </div>

            {/* Direct Hex Code Entry */}
            <div className="flex items-center gap-1.5">
              <span
                className={`w-6 h-6 border border-[var(--hw-border)] shrink-0 ${
                  isTransparent ? 'checker-swatch' : ''
                }`}
                style={isTransparent ? undefined : { backgroundColor: value }}
                aria-hidden="true"
              />
              <input
                type="text"
                value={hexDraft}
                onChange={e => setHexDraft(e.target.value)}
                onBlur={() => commitHexDraft(hexDraft)}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    commitHexDraft(hexDraft);
                  }
                }}
                aria-label={`${label} hex color`}
                placeholder="#111827"
                maxLength={16}
                className="flex-1 min-w-0 h-6 px-2 bg-[#141514] border border-[var(--hw-border)] font-mono text-[11px] text-zinc-100 uppercase focus:outline-none focus:border-zinc-400"
              />
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
