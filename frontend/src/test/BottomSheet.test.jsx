import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import BottomSheet from '../components/BottomSheet.jsx';

describe('BottomSheet', () => {
  it('renders nothing when open is false', () => {
    const { container } = render(
      <BottomSheet open={false} onClose={() => {}}>
        <p>Content</p>
      </BottomSheet>,
    );
    expect(container.firstChild).toBeNull();
  });

  it('renders overlay and sheet content when open is true', () => {
    render(
      <BottomSheet open onClose={() => {}}>
        <p>Sheet content</p>
      </BottomSheet>,
    );
    expect(screen.getByTestId('bottom-sheet-overlay')).toBeInTheDocument();
    expect(screen.getByTestId('bottom-sheet')).toBeInTheDocument();
    expect(screen.getByText('Sheet content')).toBeInTheDocument();
  });

  it('calls onClose when overlay is clicked', () => {
    const onClose = vi.fn();
    render(
      <BottomSheet open onClose={onClose}>
        <p>Content</p>
      </BottomSheet>,
    );
    fireEvent.click(screen.getByTestId('bottom-sheet-overlay'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('calls onClose when close button is clicked', () => {
    const onClose = vi.fn();
    render(
      <BottomSheet open onClose={onClose}>
        <p>Content</p>
      </BottomSheet>,
    );
    fireEvent.click(screen.getByTestId('bottom-sheet-close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('names its ✕ for the sheet, and the scrim is a pointer-only surface: hidden from assistive tech, not a button', () => {
    render(
      <BottomSheet open label="Ask PhotoCast" onClose={() => {}}>
        <p>Content</p>
      </BottomSheet>,
    );
    expect(screen.getByRole('button', { name: 'Close Ask PhotoCast' })).toBe(screen.getByTestId('bottom-sheet-close'));
    expect(screen.getByTestId('bottom-sheet-close')).toHaveClass('wf-close', 'wf-sheet-close');
    const scrim = screen.getByTestId('bottom-sheet-overlay');
    expect(scrim).toHaveAttribute('aria-hidden', 'true');
    expect(scrim).not.toHaveAttribute('role');
    expect(scrim).not.toHaveAttribute('tabindex');
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('announces Escape on its ✕ only when the sheet closes on Escape', () => {
    const { rerender } = render(<BottomSheet open onClose={() => {}}><p>x</p></BottomSheet>);
    expect(screen.getByTestId('bottom-sheet-close')).not.toHaveAttribute('aria-keyshortcuts');
    expect(screen.getByTestId('bottom-sheet-close')).not.toHaveAttribute('title');
    rerender(<BottomSheet open closeOnEscape onClose={() => {}}><p>x</p></BottomSheet>);
    expect(screen.getByTestId('bottom-sheet-close')).toHaveAttribute('aria-keyshortcuts', 'Escape');
    expect(screen.getByTestId('bottom-sheet-close')).toHaveAttribute('title', 'Close (Esc)');
  });

  it('names its ✕ from the default label when none is given', () => {
    render(
      <BottomSheet open onClose={() => {}}>
        <p>Content</p>
      </BottomSheet>,
    );
    expect(screen.getByRole('button', { name: 'Close Details' })).toBe(screen.getByTestId('bottom-sheet-close'));
  });

  it('has dialog role and aria-modal on the sheet', () => {
    render(
      <BottomSheet open onClose={() => {}}>
        <p>Content</p>
      </BottomSheet>,
    );
    const sheet = screen.getByTestId('bottom-sheet');
    expect(sheet).toHaveAttribute('role', 'dialog');
    expect(sheet).toHaveAttribute('aria-modal', 'true');
  });

  it('drops aria-modal when modal={false} — a disclosure widget standing in for a dialog (map-tab-v2-plan.md §3 P12)', () => {
    render(
      <BottomSheet open onClose={() => {}} modal={false}>
        <p>Content</p>
      </BottomSheet>,
    );
    const sheet = screen.getByTestId('bottom-sheet');
    expect(sheet).toHaveAttribute('role', 'dialog');
    expect(sheet).not.toHaveAttribute('aria-modal');
  });

  it('names itself, so a screen reader says more than "dialog"', () => {
    // It carried role="dialog" with no accessible name at all: a user was told something had
    // opened but not what it was.
    render(<BottomSheet open onClose={vi.fn()} label="Bamburgh Beach"><p>Body</p></BottomSheet>);
    expect(screen.getByRole('dialog', { name: 'Bamburgh Beach' })).toBeInTheDocument();
  });

  it('takes focus when it opens', async () => {
    render(<BottomSheet open onClose={vi.fn()}><p>Body</p></BottomSheet>);
    await waitFor(() => expect(screen.getByTestId('bottom-sheet')).toHaveFocus());
  });

  it('applies slide-up animation class', () => {
    render(
      <BottomSheet open onClose={() => {}}>
        <p>Content</p>
      </BottomSheet>,
    );
    expect(screen.getByTestId('bottom-sheet')).toHaveClass('animate-slide-up');
  });

  it('prevents body scroll when open', () => {
    const { unmount } = render(
      <BottomSheet open onClose={() => {}}>
        <p>Content</p>
      </BottomSheet>,
    );
    expect(document.body.style.overflow).toBe('hidden');
    unmount();
    expect(document.body.style.overflow).toBe('');
  });
});
