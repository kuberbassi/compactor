import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, MoreHorizontal } from 'lucide-react';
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
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const focusEdgeRef = useRef<'first' | 'last' | null>(null);
  const menuId = useId();

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const position = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const actualW = Math.min(menuRef.current?.offsetWidth || menuWidth, window.innerWidth - 16);
      const actualH = menuRef.current?.offsetHeight || items.length * 32 + 12;
      const left = Math.max(8, Math.min(window.innerWidth - actualW - 8, rect.left));
      const top =
        rect.bottom + actualH + 8 <= window.innerHeight
          ? rect.bottom + 4
          : Math.max(8, rect.top - actualH - 4);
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
    if (!open || !focusEdgeRef.current) return;
    const edge = focusEdgeRef.current;
    focusEdgeRef.current = null;
    const buttons = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [],
    );
    if (buttons.length === 0) return;
    (edge === 'last' ? buttons[buttons.length - 1] : buttons[0])?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (event.defaultPrevented || !isTopmostToolbarPortal(menuRef.current)) return;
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
        if (!isTopmostToolbarPortal(menuRef.current)) return;
        const buttons = Array.from(
          menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [],
        );
        if (buttons.length === 0) return;
        event.preventDefault();
        const idx = buttons.indexOf(document.activeElement as HTMLButtonElement);
        let nextIdx = 0;
        if (event.key === 'ArrowDown') nextIdx = (idx + 1) % buttons.length;
        else if (event.key === 'ArrowUp') nextIdx = idx <= 0 ? buttons.length - 1 : idx - 1;
        else if (event.key === 'Home') nextIdx = 0;
        else nextIdx = buttons.length - 1;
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
