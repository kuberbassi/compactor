import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../../lib/utils';
import ScrubField from '../ScrubField';
import ElasticSlider from '../ElasticSlider';
import { isInsideToolbarPortal, isTopmostToolbarPortal } from './portalUtils';
import { ToolbarButton } from './ToolbarPrimitives';

export interface ToolbarPopoverProps {
  title: string;
  triggerLabel?: string;
  triggerIcon?: React.ReactNode;
  triggerTooltip?: string;
  triggerAriaLabel?: string;
  triggerActive?: boolean;
  triggerClassName?: string;
  width?: number;
  preserveSelection?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: React.ReactNode | ((close: () => void) => React.ReactNode);
}

/**
 * Viewport-aware portal popover for secondary/advanced toolbar controls.
 * Preserves editor selection and ignores clicks inside nested color/select portals.
 */
export const ToolbarPopover: React.FC<ToolbarPopoverProps> = ({
  title,
  triggerLabel,
  triggerIcon,
  triggerTooltip,
  triggerAriaLabel,
  triggerActive,
  triggerClassName,
  width = 272,
  preserveSelection = true,
  open: controlledOpen,
  onOpenChange,
  children,
}) => {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;
  const setOpen = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      const value = typeof next === 'function' ? next(open) : next;
      if (controlledOpen === undefined) setInternalOpen(value);
      onOpenChange?.(value);
    },
    [controlledOpen, onOpenChange, open],
  );

  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const openedByKeyboardRef = useRef(false);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const panelId = useId();

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const reposition = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const actualW = Math.min(panelRef.current?.offsetWidth || width, window.innerWidth - 16);
      const actualH = panelRef.current?.offsetHeight || 220;
      const left = Math.max(8, Math.min(window.innerWidth - actualW - 8, rect.left));
      const fitsBelow = rect.bottom + actualH + 8 <= window.innerHeight;
      const top = fitsBelow ? rect.bottom + 6 : Math.max(8, rect.top - actualH - 6);
      setCoords({ top, left });
    };
    reposition();
    const resizeObserver =
      typeof ResizeObserver !== 'undefined' && panelRef.current
        ? new ResizeObserver(reposition)
        : null;
    if (resizeObserver && panelRef.current) resizeObserver.observe(panelRef.current);
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      resizeObserver?.disconnect();
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [open, width]);

  useEffect(() => {
    if (!open || !openedByKeyboardRef.current) return;
    openedByKeyboardRef.current = false;
    const firstFocusable = panelRef.current?.querySelector<HTMLElement>(
      'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
    );
    firstFocusable?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        panelRef.current?.contains(target) ||
        isInsideToolbarPortal(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (!isTopmostToolbarPortal(panelRef.current)) return;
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
  }, [open, setOpen]);

  return (
    <>
      <ToolbarButton
        ref={triggerRef}
        icon={triggerIcon}
        dropdown
        active={Boolean(triggerActive || open)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={triggerAriaLabel ?? triggerLabel ?? title}
        tooltip={triggerTooltip ?? title}
        preserveSelection={preserveSelection}
        onClick={event => {
          openedByKeyboardRef.current = event.detail === 0;
          setOpen(prev => !prev);
        }}
        className={triggerClassName}
      >
        {triggerLabel && <span>{triggerLabel}</span>}
      </ToolbarButton>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            id={panelId}
            ref={panelRef}
            role="dialog"
            data-toolbar-portal="true"
            aria-label={title}
            className="ctb-popover-panel"
            style={{ top: coords.top, left: coords.left, width }}
          >
            <div className="ctb-popover-panel__header">
              <span className="ctb-popover-panel__title">{title}</span>
            </div>
            <div className="ctb-popover-section">
              {typeof children === 'function' ? children(() => setOpen(false)) : children}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
};

export interface ToolbarSliderPopoverProps {
  label: string;
  valueLabel: string;
  title: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  hint?: string;
  icon?: React.ReactNode;
  tooltip?: string;
  onChange: (value: number) => void;
  className?: string;
}

export const ToolbarSliderPopover: React.FC<ToolbarSliderPopoverProps> = ({
  label,
  valueLabel,
  title,
  value,
  min,
  max,
  step = 1,
  suffix,
  hint,
  icon,
  tooltip,
  onChange,
  className,
}) => (
  <ToolbarPopover
    title={title}
    triggerLabel={valueLabel}
    triggerIcon={icon}
    triggerTooltip={tooltip ?? title}
    triggerAriaLabel={`${label}: ${valueLabel}`}
    triggerClassName={cn('tabular-nums', className)}
    width={244}
  >
    <div className="ctb-popover-section">
      <div className="ctb-popover-row">
        <span className="ctb-popover-row__label">{label}</span>
        <span className="font-mono text-xs text-white tabular-nums">
          {value}
          {suffix ?? ''}
        </span>
      </div>
      <ElasticSlider
        value={value}
        startingValue={min}
        maxValue={max}
        isStepped
        stepSize={step}
        onChange={onChange}
        leftIcon={null}
        rightIcon={null}
        thickness={5}
        activeThickness={8}
        trackColor="#2a2c2a"
        rangeColor="#ececed"
        valuePosition="none"
        thumb={false}
        ariaLabel={title}
        className="!w-full"
      />
      <ScrubField
        label="Exact"
        suffix={suffix ?? ''}
        value={value}
        min={min}
        max={max}
        step={step}
        size="sm"
        accent="#ececed"
        chipColor="#151615"
        onChange={onChange}
        className="w-full font-mono text-xs"
      />
      {hint && <p className="text-[11px] font-mono leading-snug text-zinc-400 m-0">{hint}</p>}
    </div>
  </ToolbarPopover>
);
