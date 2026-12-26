import { fireEvent, render, screen } from '@testing-library/react';
import { Bold, Square } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';
import {
  RibbonTabs,
  ToolbarColorPicker,
  ToolbarDropdown,
  ToolbarGroup,
  ToolbarIconButton,
  ToolbarOverflow,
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

    // Pressing Escape dismisses ONLY the innermost color picker, keeping the parent popover open.
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: /fill color menu/i })).not.toBeInTheDocument();
    expect(parentDialog).toBeVisible();

    // A second Escape closes the parent popover.
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Object Style' })).not.toBeInTheDocument();
  });

  it('supports RibbonTabs arrow/Home/End keyboard navigation skipping disabled tabs and ToolbarOverflow', () => {
    const onTab = vi.fn();
    render(
      <>
        <RibbonTabs
          ariaLabel="Editor tabs"
          activeId="compress"
          onChange={onTab}
          tabs={[
            { id: 'compress', label: 'Compress' },
            { id: 'trim', label: 'Trim', disabled: true },
            { id: 'format', label: 'Format' },
            { id: 'audio', label: 'Audio' },
          ]}
        />
        <ToolbarOverflow title="Overflow tools">
          <button type="button">Extra Action</button>
        </ToolbarOverflow>
      </>,
    );

    const compressTab = screen.getByRole('tab', { name: 'Compress' });
    expect(compressTab).toHaveAttribute('tabindex', '0');
    fireEvent.keyDown(compressTab, { key: 'ArrowRight' });
    expect(onTab).toHaveBeenCalledWith('format');
    fireEvent.keyDown(compressTab, { key: 'End' });
    expect(onTab).toHaveBeenCalledWith('audio');
    fireEvent.keyDown(compressTab, { key: 'Home' });
    expect(onTab).toHaveBeenCalledWith('compress');

    fireEvent.click(screen.getByRole('button', { name: 'Overflow tools' }));
    expect(screen.getByRole('dialog', { name: 'Overflow tools' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Extra Action' })).toBeVisible();
  });

  it('supports Home/End and ArrowDown open inside ToolbarDropdown', () => {
    render(
      <ToolbarDropdown
        label="Insert"
        ariaLabel="Insert menu"
        items={[
          { id: 'a', label: 'Alpha', onSelect: vi.fn() },
          { id: 'b', label: 'Beta', onSelect: vi.fn() },
          { id: 'c', label: 'Gamma', onSelect: vi.fn() },
        ]}
      />,
    );

    const trigger = screen.getByRole('button', { name: 'Insert menu' });
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    const alpha = screen.getByRole('menuitem', { name: 'Alpha' });
    const gamma = screen.getByRole('menuitem', { name: 'Gamma' });
    expect(alpha).toHaveFocus();
    fireEvent.keyDown(document, { key: 'End' });
    expect(gamma).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Home' });
    expect(alpha).toHaveFocus();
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
