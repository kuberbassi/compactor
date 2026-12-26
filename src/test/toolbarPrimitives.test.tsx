import { fireEvent, render, screen } from '@testing-library/react';
import { Bold, Square } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';
import {
  ToolbarColorPicker,
  ToolbarDropdown,
  ToolbarGroup,
  ToolbarIconButton,
  ToolbarPopover,
  ToolbarRow,
  ToolbarSegmented,
  ToolbarSeparator,
  ToolbarSliderPopover,
} from '../components/toolbar';

describe('Global toolbar design system', () => {
  it('renders accessible icon buttons and segmented controls', () => {
    const onBold = vi.fn();
    const onMode = vi.fn();
    render(
      <ToolbarRow>
        <ToolbarGroup label="Format">
          <ToolbarIconButton icon={<Bold />} label="Bold" active onClick={onBold} />
        </ToolbarGroup>
        <ToolbarSeparator />
        <ToolbarSegmented
          ariaLabel="View mode"
          value="write"
          onChange={onMode}
          options={[
            { value: 'write', label: 'Write' },
            { value: 'split', label: 'Split' },
            { value: 'preview', label: 'Preview' },
          ]}
        />
      </ToolbarRow>,
    );

    const bold = screen.getByRole('button', { name: 'Bold' });
    expect(bold).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(bold);
    expect(onBold).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole('button', { name: 'Split' }));
    expect(onMode).toHaveBeenCalledWith('split');
  });

  it('opens ToolbarDropdown, navigates with keyboard, selects item, and closes on Escape', () => {
    const onRect = vi.fn();
    render(
      <ToolbarDropdown
        label="Shapes"
        ariaLabel="Shapes menu"
        items={[
          { id: 'rect', label: 'Rectangle', icon: <Square />, onSelect: onRect },
          { id: 'circle', label: 'Circle', onSelect: vi.fn() },
        ]}
      />,
    );

    const trigger = screen.getByRole('button', { name: 'Shapes menu' });
    fireEvent.click(trigger);
    expect(screen.getByRole('menu', { name: 'Shapes menu' })).toBeVisible();

    fireEvent.keyDown(document, { key: 'ArrowDown' });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rectangle' }));
    expect(onRect).toHaveBeenCalledOnce();
    expect(screen.queryByRole('menu', { name: 'Shapes menu' })).not.toBeInTheDocument();

    fireEvent.click(trigger);
    expect(screen.getByRole('menu', { name: 'Shapes menu' })).toBeVisible();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu', { name: 'Shapes menu' })).not.toBeInTheDocument();
  });

  it('keeps parent ToolbarPopover open when interacting with nested ToolbarColorPicker', () => {
    const onColor = vi.fn();
    render(
      <ToolbarPopover title="Object Style" triggerLabel="Style" triggerAriaLabel="Object style">
        <ToolbarColorPicker label="Fill" value="#111827" allowTransparent onChange={onColor} />
      </ToolbarPopover>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Object style' }));
    const parentDialog = screen.getByRole('dialog', { name: 'Object Style' });
    expect(parentDialog).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: /fill color/i }));
    const colorDialog = screen.getByRole('dialog', { name: /fill color menu/i });
    expect(colorDialog).toBeVisible();

    // Selecting a swatch inside the nested portal must NOT dismiss the parent popover.
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Select color #22c55e' }));
    fireEvent.click(screen.getByRole('button', { name: 'Select color #22c55e' }));
    expect(onColor).toHaveBeenCalledWith('#22c55e');
    expect(parentDialog).toBeVisible();
  });

  it('updates numeric values via ToolbarSliderPopover', () => {
    const onChange = vi.fn();
    render(
      <ToolbarSliderPopover
        label="CRF"
        valueLabel="CRF 28"
        title="Advanced Quality (CRF)"
        value={28}
        min={18}
        max={38}
        onChange={onChange}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'CRF: CRF 28' }));
    const slider = screen.getByRole('slider', { name: 'Advanced Quality (CRF)' });
    fireEvent.change(slider, { target: { value: '22' } });
    expect(onChange).toHaveBeenCalledWith(22);
  });
});
