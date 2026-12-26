import React from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '../../lib/utils';
import { WarmTooltip } from '../WarmTooltip';
import ScrubField from '../ScrubField';
import SquishSwitch from '../SquishSwitch';
import './toolbar.css';

export interface ToolbarRowProps {
  children: React.ReactNode;
  className?: string;
  ariaLabel?: string;
}

export const ToolbarRow: React.FC<ToolbarRowProps> = ({ children, className, ariaLabel }) => (
  <div className={cn('ctb-row', className)} aria-label={ariaLabel}>
    {children}
  </div>
);

export interface ToolbarGroupProps {
  label?: string;
  children: React.ReactNode;
  alignEnd?: boolean;
  muted?: boolean;
  className?: string;
}

export const ToolbarGroup: React.FC<ToolbarGroupProps> = ({
  label,
  children,
  alignEnd = false,
  muted = false,
  className,
}) => (
  <div
    className={cn('ctb-group', alignEnd && 'ctb-group--end', muted && 'ctb-group--muted', className)}
    role="group"
    aria-label={label}
  >
    {label && <span className="ctb-group__label">{label}</span>}
    {children}
  </div>
);

export const ToolbarSeparator: React.FC<{ className?: string }> = ({ className }) => (
  <span className={cn('ctb-separator', className)} aria-hidden="true" />
);

export interface ToolbarIconButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  icon: React.ReactNode;
  label: string;
  tooltip?: string;
  shortcut?: string;
  active?: boolean;
  danger?: boolean;
  bordered?: boolean;
  dropdown?: boolean;
  preserveSelection?: boolean;
}

export const ToolbarIconButton = React.forwardRef<HTMLButtonElement, ToolbarIconButtonProps>(
  (
    {
      icon,
      label,
      tooltip,
      shortcut,
      active,
      danger = false,
      bordered = true,
      dropdown = false,
      preserveSelection = false,
      className,
      onMouseDown,
      type = 'button',
      ...props
    },
    ref,
  ) => {
    const button = (
      <button
        ref={ref}
        type={type}
        aria-label={label}
        aria-pressed={typeof active === 'boolean' && !dropdown ? active : undefined}
        onMouseDown={e => {
          if (preserveSelection) e.preventDefault();
          onMouseDown?.(e);
        }}
        className={cn(
          'ctb-icon-btn',
          bordered && 'ctb-icon-btn--bordered',
          active && 'is-active',
          danger && 'is-danger',
          className,
        )}
        {...props}
      >
        {icon}
        {dropdown && <ChevronDown className="ctb-btn__chevron" aria-hidden="true" />}
      </button>
    );

    if (!tooltip && !label) return button;
    return (
      <WarmTooltip
        content={tooltip ?? label}
        shortcut={shortcut}
        side="bottom"
        size="sm"
        radius={0}
        surfaceColor="#1b1c1b"
        inkColor="#ececed"
      >
        {button}
      </WarmTooltip>
    );
  },
);
ToolbarIconButton.displayName = 'ToolbarIconButton';

export interface ToolbarButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  icon?: React.ReactNode;
  tooltip?: string;
  shortcut?: string;
  active?: boolean;
  danger?: boolean;
  dropdown?: boolean;
  preserveSelection?: boolean;
}

export const ToolbarButton = React.forwardRef<HTMLButtonElement, ToolbarButtonProps>(
  (
    {
      icon,
      tooltip,
      shortcut,
      active,
      danger = false,
      dropdown = false,
      preserveSelection = false,
      className,
      children,
      onMouseDown,
      type = 'button',
      ...props
    },
    ref,
  ) => {
    const button = (
      <button
        ref={ref}
        type={type}
        aria-pressed={typeof active === 'boolean' && !dropdown ? active : undefined}
        onMouseDown={e => {
          if (preserveSelection) e.preventDefault();
          onMouseDown?.(e);
        }}
        className={cn('ctb-btn', active && 'is-active', danger && 'is-danger', className)}
        {...props}
      >
        {icon}
        {children}
        {dropdown && <ChevronDown className="ctb-btn__chevron" aria-hidden="true" />}
      </button>
    );

    if (!tooltip) return button;
    return (
      <WarmTooltip
        content={tooltip}
        shortcut={shortcut}
        side="bottom"
        size="sm"
        radius={0}
        surfaceColor="#1b1c1b"
        inkColor="#ececed"
      >
        {button}
      </WarmTooltip>
    );
  },
);
ToolbarButton.displayName = 'ToolbarButton';

export interface ToolbarSegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: React.ReactNode;
  disabled?: boolean;
  tooltip?: string;
}

export interface ToolbarSegmentedProps<T extends string> {
  value: T;
  options: readonly ToolbarSegmentedOption<T>[];
  onChange: (value: T) => void;
  ariaLabel: string;
  className?: string;
}

export function ToolbarSegmented<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  className,
}: ToolbarSegmentedProps<T>) {
  return (
    <div className={cn('ctb-segmented', className)} role="group" aria-label={ariaLabel}>
      {options.map(option => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            disabled={option.disabled}
            aria-pressed={selected}
            title={option.tooltip}
            onClick={() => onChange(option.value)}
            className={cn('ctb-segmented__item', selected && 'is-active')}
          >
            {option.icon}
            <span>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export interface ToolbarToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  icon?: React.ReactNode;
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
}

export const ToolbarToggle: React.FC<ToolbarToggleProps> = ({
  checked,
  onChange,
  label,
  icon,
  ariaLabel,
  disabled = false,
  className,
}) => (
  <div className={cn('ctb-toggle', disabled && 'is-disabled', className)}>
    {icon}
    <SquishSwitch
      checked={checked}
      onChange={onChange}
      disabled={disabled}
      ariaLabel={ariaLabel ?? label}
      width={34}
      height={17}
      radius={9}
      trackColor="#27272a"
      trackOnColor="#f5f5f5"
      thumbColor="#71717a"
      thumbOnColor="#151615"
    />
    <span>{label}</span>
  </div>
);

export interface ToolbarNumberInputProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  tooltip?: string;
  onChange: (value: number) => void;
  className?: string;
}

export const ToolbarNumberInput: React.FC<ToolbarNumberInputProps> = ({
  label,
  value,
  min,
  max,
  step = 1,
  suffix,
  tooltip,
  onChange,
  className,
}) => {
  const field = (
    <div className={className}>
      <ScrubField
        label={label}
        suffix={suffix}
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
    </div>
  );
  if (!tooltip) return field;
  return (
    <WarmTooltip
      content={tooltip}
      side="bottom"
      size="sm"
      radius={0}
      surfaceColor="#1b1c1b"
      inkColor="#ececed"
    >
      {field}
    </WarmTooltip>
  );
};

export interface RibbonTabsProps {
  tabs: ReadonlyArray<{ id: string; label: string; icon?: React.ReactNode }>;
  activeId: string;
  onChange: (id: string) => void;
  ariaLabel: string;
  className?: string;
}

export const RibbonTabs: React.FC<RibbonTabsProps> = ({
  tabs,
  activeId,
  onChange,
  ariaLabel,
  className,
}) => (
  <div className={cn('workspace-shell__ribbon-tabs-bar', className)} role="tablist" aria-label={ariaLabel}>
    {tabs.map(tab => {
      const selected = tab.id === activeId;
      return (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={selected}
          onClick={() => onChange(tab.id)}
          className={cn('workspace-shell__ribbon-tab inline-flex items-center gap-1.5', selected && 'is-active')}
        >
          {tab.icon}
          <span>{tab.label}</span>
        </button>
      );
    })}
  </div>
);
