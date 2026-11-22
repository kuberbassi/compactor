import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CommandPalette } from '../components/Common/CommandPalette';

describe('CommandPalette', () => {
  it('finds tools using plain-language aliases', () => {
    render(<CommandPalette open onClose={() => undefined} onSelectTool={() => undefined} />);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search tools and actions' }), { target: { value: 'make pdf uneditable' } });
    const matchingButtons = screen.getAllByRole('button', { name: /PDF Security/i });
    expect(matchingButtons.length).toBeGreaterThanOrEqual(1);
    expect(matchingButtons[0]).toBeInTheDocument();
  });

  it('finds real document conversion routes without inventing unsupported tools', () => {
    render(<CommandPalette open onClose={() => undefined} onSelectTool={() => undefined} />);
    const search = screen.getByRole('searchbox', { name: 'Search tools and actions' });
    fireEvent.change(search, { target: { value: 'pdf to word' } });
    expect(screen.getByText(/No exact match/i)).toBeInTheDocument();
    fireEvent.change(search, { target: { value: 'word to pdf' } });
    expect(screen.getByRole('button', { name: /Word to PDF Converter/i })).toBeInTheDocument();
    fireEvent.change(search, { target: { value: 'powerpoint to word' } });
    expect(screen.getByText(/No exact match/i)).toBeInTheDocument();
  });

  it('opens the first result with Enter', () => {
    const onSelectTool = vi.fn();
    const onClose = vi.fn();
    render(<CommandPalette open onClose={onClose} onSelectTool={onSelectTool} />);
    const search = screen.getByRole('searchbox', { name: 'Search tools and actions' });
    fireEvent.change(search, { target: { value: 'remove location' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(onSelectTool).toHaveBeenCalledWith('metadata-editor');
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('closes with Escape', () => {
    const onClose = vi.fn();
    render(<CommandPalette open onClose={onClose} onSelectTool={() => undefined} />);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('uses a single Clear button without a native browser search cancel icon', () => {
    render(<CommandPalette open onClose={() => undefined} onSelectTool={() => undefined} />);
    const search = screen.getByRole('searchbox', { name: 'Search tools and actions' });
    expect(search).toHaveAttribute('type', 'text');
    expect(screen.queryByRole('button', { name: /^clear$/i })).not.toBeInTheDocument();

    fireEvent.change(search, { target: { value: 'pdf' } });
    const clearButtons = screen.getAllByRole('button', { name: /^clear$/i });
    expect(clearButtons).toHaveLength(1);
    fireEvent.click(clearButtons[0]);
    expect(search).toHaveValue('');
  });
});
