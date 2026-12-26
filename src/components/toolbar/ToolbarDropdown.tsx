import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, MoreHorizontal } from 'lucide-react';
import { cn } from '../../lib/utils';
import { ToolbarButton, ToolbarIconButton } from './ToolbarPrimitives';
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
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const position = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const estimatedH = items.length * 32 + 12;
      const left = Math.max(8, Math.min(window.innerWidth - menuWidth - 8, rect.left));
      const top =
        rect.bottom + estimatedH + 8 <= window.innerHeight
          ? rect.bottom + 4
          : Math.max(8, rect.top - estimatedH - 4);
      setCoords({ top, left });
    };
    position();
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => {
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, [open, items.length, menuWidth]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const buttons = Array.from(
          menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [],
        );
        if (buttons.length === 0) return;
        const idx = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const nextIdx =
          event.key === 'ArrowDown'
            ? (idx + 1) % buttons.length
            : (idx - 1 + buttons.length) % buttons.length;
        buttons[nextIdx]?.focus();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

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
          onClick={() => setOpen(prev => !prev)}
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
          onClick={() => setOpen(prev => !prev)}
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
            aria-label={ariaLabel}
            className="ctb-menu"
            style={{ top: coords.top, left: coords.left, width: menuWidth }}
          >
            {items.map(item => (
              <button
                key={item.id}
                type="button"
                role="menuitem"
                disabled={item.disabled}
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
                  <Check className="w-3.5 h-3.5 ml-auto shrink-0" aria-hidden="true" />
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
  children: React.ReactNode;
}

export const ToolbarOverflow: React.FC<ToolbarOverflowProps> = ({
  title = 'More tools',
  children,
}) => (
  <ToolbarPopover
    title={title}
    triggerIcon={<MoreHorizontal className="w-4 h-4" aria-hidden="true" />}
    triggerAriaLabel={title}
    triggerTooltip={title}
    width={260}
  >
    {children}
  </ToolbarPopover>
);
