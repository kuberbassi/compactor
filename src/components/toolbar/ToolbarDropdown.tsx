import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MoreHorizontal } from 'lucide-react';
import { HugeiconsIcon } from '@hugeicons/react';
import { Tick02Icon } from '@hugeicons/core-free-icons';
import { cn } from '../../lib/utils';
import { ToolbarButton, ToolbarIconButton } from './ToolbarPrimitives';
import { isTopmostToolbarPortal } from './portalUtils';
import { ToolbarPopover } from './ToolbarPopover';

export interface ToolbarDropdownItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  shortcut?: string;
  active?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

export interface ToolbarDropdownProps {
  label?: string;
  ariaLabel: string;
  icon?: React.ReactNode;
  tooltip?: string;
  items: readonly ToolbarDropdownItem[];
  active?: boolean;
  iconOnly?: boolean;
  preserveSelection?: boolean;
  className?: string;
  menuWidth?: number;
}

/**
 * Compact portal dropdown menu for grouped secondary actions (Headings, Lists, Shapes, Drawing, Export).
 * Supports ArrowUp/ArrowDown, Home/End, Enter/Space, Escape, and outside-click dismissal.
 */
export const ToolbarDropdown: React.FC<ToolbarDropdownProps> = ({
  label,
  ariaLabel,
  icon,
  tooltip,
  items,
  active = false,
  iconOnly = false,
  preserveSelection = true,
  className,
  menuWidth = 188,
}) => {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [side, setSide] = useState<'top' | 'bottom'>('bottom');
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLSpanElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const instantRef = useRef(true);
  const focusEdgeRef = useRef<'first' | 'last' | null>(null);
  const menuId = useId();

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const position = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const actualW = Math.min(menuRef.current?.offsetWidth || menuWidth, window.innerWidth - 16);
      const actualH = menuRef.current?.offsetHeight || items.length * 27 + 10;
      const left = Math.max(8, Math.min(window.innerWidth - actualW - 8, rect.left));
      const fitsBelow = rect.bottom + actualH + 8 <= window.innerHeight;
      const nextSide: 'top' | 'bottom' = fitsBelow ? 'bottom' : 'top';
      const top =
        nextSide === 'bottom'
          ? rect.bottom + 6
          : Math.max(8, rect.top - actualH - 6);
      setSide(nextSide);
      setCoords({ top, left });
    };
    position();
    const el = menuRef.current;
    if (el) {
      el.dataset.state = 'closed';
      void el.offsetHeight;
      el.dataset.state = 'open';
    }
    const p = pillRef.current;
    if (p) {
      p.style.transition = 'none';
      p.style.opacity = '0';
      void p.offsetHeight;
      p.style.transition = '';
    }
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => {
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, [open, items.length, menuWidth]);

  useLayoutEffect(() => {
    const p = pillRef.current;
    if (!p || !open) return;
    if (activeIndex === null) {
      p.style.opacity = '0';
      return;
    }
    const btn = itemRefs.current[activeIndex];
    if (!btn) {
      p.style.opacity = '0';
      return;
    }
    const jump = instantRef.current || p.style.opacity !== '1';
    p.style.transitionDuration = jump ? '0ms, 150ms' : '';
    p.style.height = `${btn.offsetHeight}px`;
    p.style.transform = `translateY(${btn.offsetTop}px)`;
    p.style.opacity = '1';
    instantRef.current = false;
  }, [activeIndex, open]);

  useEffect(() => {
    if (!open) {
      setActiveIndex(null);
      instantRef.current = true;
      return;
    }
    if (!focusEdgeRef.current) return;
    const edge = focusEdgeRef.current;
    focusEdgeRef.current = null;
    const enabled = items
      .map((item, idx) => (item.disabled ? -1 : idx))
      .filter(idx => idx >= 0);
    if (enabled.length === 0) return;
    const targetIdx = edge === 'last' ? enabled[enabled.length - 1] : enabled[0];
    instantRef.current = true;
    setActiveIndex(targetIdx);
    itemRefs.current[targetIdx]?.focus();
  }, [open, items]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isTopmostToolbarPortal(menuRef.current)) return;
      if (event.key === 'Escape') {
        if (event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      } else if (
        event.key === 'ArrowDown' ||
        event.key === 'ArrowUp' ||
        event.key === 'Home' ||
        event.key === 'End'
      ) {
        const enabled = items
          .map((item, idx) => (item.disabled ? -1 : idx))
          .filter(idx => idx >= 0);
        if (enabled.length === 0) return;
        event.preventDefault();
        const focusedIdx = itemRefs.current.indexOf(document.activeElement as HTMLButtonElement);
        const curPos = enabled.indexOf(focusedIdx >= 0 ? focusedIdx : (activeIndex ?? -1));
        let nextIdx = enabled[0];
        if (event.key === 'ArrowDown') nextIdx = enabled[(curPos + 1) % enabled.length];
        else if (event.key === 'ArrowUp') nextIdx = curPos <= 0 ? enabled[enabled.length - 1] : enabled[curPos - 1];
        else if (event.key === 'Home') nextIdx = enabled[0];
        else nextIdx = enabled[enabled.length - 1];
        instantRef.current = true;
        setActiveIndex(nextIdx);
        itemRefs.current[nextIdx]?.focus();
      } else if (event.key === 'Tab') {
        setOpen(false);
      } else if (event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
        const ch = event.key.toLowerCase();
        const n = items.length;
        const from = activeIndex ?? -1;
        for (let k = 1; k <= n; k++) {
          const i = (from + k) % n;
          if (!items[i].disabled && items[i].label.toLowerCase().startsWith(ch)) {
            event.preventDefault();
            instantRef.current = true;
            setActiveIndex(i);
            itemRefs.current[i]?.focus();
            break;
          }
        }
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, items, activeIndex]);

  const handleTriggerKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (!open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      focusEdgeRef.current = event.key === 'ArrowUp' ? 'last' : 'first';
      setOpen(true);
    }
  };

  const hasActiveChild = active || items.some(item => item.active);

  return (
    <>
      {iconOnly ? (
        <ToolbarIconButton
          ref={triggerRef}
          icon={icon}
          label={ariaLabel}
          tooltip={tooltip ?? ariaLabel}
          active={hasActiveChild || open}
          dropdown
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          preserveSelection={preserveSelection}
          onKeyDown={handleTriggerKeyDown}
          onClick={event => {
            focusEdgeRef.current = event.detail === 0 ? 'first' : null;
            setOpen(prev => !prev);
          }}
          className={className}
        />
      ) : (
        <ToolbarButton
          ref={triggerRef}
          icon={icon}
          tooltip={tooltip ?? ariaLabel}
          active={hasActiveChild || open}
          dropdown
          aria-label={ariaLabel}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          preserveSelection={preserveSelection}
          onKeyDown={handleTriggerKeyDown}
          onClick={event => {
            focusEdgeRef.current = event.detail === 0 ? 'first' : null;
            setOpen(prev => !prev);
          }}
          className={className}
        >
          <span>{label}</span>
        </ToolbarButton>
      )}

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            id={menuId}
            ref={menuRef}
            role="menu"
            data-toolbar-portal="true"
            data-state="open"
            data-side={side}
            data-live={activeIndex !== null ? '' : undefined}
            aria-label={ariaLabel}
            className="ctb-menu"
            style={{ top: coords.top, left: coords.left, width: menuWidth }}
            onPointerLeave={e => {
              if (e.pointerType !== 'touch') setActiveIndex(null);
            }}
          >
            <span ref={pillRef} className="ctb-menu__pill" aria-hidden="true" />
            {items.map((item, idx) => (
              <button
                key={item.id}
                ref={el => {
                  itemRefs.current[idx] = el;
                }}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                onPointerEnter={e => {
                  if (e.pointerType !== 'touch' && !item.disabled) setActiveIndex(idx);
                }}
                onFocus={() => {
                  if (!item.disabled) {
                    instantRef.current = true;
                    setActiveIndex(idx);
                  }
                }}
                onMouseDown={e => {
                  if (preserveSelection) e.preventDefault();
                }}
                onClick={() => {
                  setOpen(false);
                  item.onSelect();
                }}
                className={cn('ctb-menu__item', item.active && 'is-active')}
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
                {item.active ? (
                  <span className="ml-auto inline-flex shrink-0 text-[#ececed]" aria-hidden="true">
                    <HugeiconsIcon icon={Tick02Icon} size={13} strokeWidth={2.5} />
                  </span>
                ) : item.shortcut ? (
                  <span className="ctb-menu__shortcut">{item.shortcut}</span>
                ) : null}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
};

export interface ToolbarOverflowProps {
  title?: string;
  label?: string;
  badgeCount?: number;
  className?: string;
  children: React.ReactNode;
}

export const ToolbarOverflow: React.FC<ToolbarOverflowProps> = ({
  title = 'More tools',
  label,
  badgeCount,
  className,
  children,
}) => {
  const triggerAria =
    badgeCount && badgeCount > 0
      ? `${label ?? title} (${badgeCount} hidden ${badgeCount === 1 ? 'group' : 'groups'})`
      : label ?? title;

  return (
    <ToolbarPopover
      title={title}
      triggerLabel={label}
      triggerIcon={
        <span className="inline-flex items-center gap-1">
          <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
          {badgeCount && badgeCount > 0 ? (
            <span className="ctb-overflow-trigger__count" aria-hidden="true">
              {badgeCount}
            </span>
          ) : null}
        </span>
      }
      triggerAriaLabel={triggerAria}
      triggerTooltip={triggerAria}
      triggerClassName={className}
      width={308}
    >
      {children}
    </ToolbarPopover>
  );
};
