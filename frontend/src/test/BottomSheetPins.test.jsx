import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import BottomSheet from '../components/BottomSheet.jsx';

/**
 * What `BottomSheet` must still do after its pieces are cut out (frontend-debt-plan.md R1): one
 * sheet node whatever the caller changes, one reference-counted scroll lock, and an Escape that
 * calls whoever is in force now.
 */

afterEach(() => {
  document.body.style.overflow = '';
});

function sheet(props = {}) {
  return (
    <BottomSheet open onClose={props.onClose ?? vi.fn()} {...props}>
      <input data-testid="field" />
    </BottomSheet>
  );
}

describe('BottomSheet — the sheet is one node whatever its caller changes', () => {
  it('keeps the dialog, the scroller and what is typed in it as size, strip, header and footer change', () => {
    const { rerender } = render(sheet());
    const dialog = screen.getByTestId('bottom-sheet');
    const scroller = screen.getByTestId('bottom-sheet-scroller');
    const field = screen.getByTestId('field');
    fireEvent.change(field, { target: { value: 'typed' } });
    field.focus();

    const changes = [
      { size: 'tall' },
      { size: 'tall', reserveCloseStrip: true, header: <p>Title</p>, footer: <p>Foot</p> },
      { header: <p>Title</p>, flush: true },
      {},
    ];
    changes.forEach((change) => {
      rerender(sheet(change));
      expect(screen.getByTestId('bottom-sheet')).toBe(dialog);
      expect(screen.getByTestId('bottom-sheet-scroller')).toBe(scroller);
      expect(screen.getByTestId('field')).toBe(field);
      expect(field).toHaveValue('typed');
      expect(field).toHaveFocus();
    });
  });

  it('draws the strip, header, scroller and footer in that order below the handle and the ✕', () => {
    render(sheet({ reserveCloseStrip: true, header: <p>Title</p>, footer: <p data-testid="foot">Foot</p> }));
    const order = [...screen.getByTestId('bottom-sheet').children].slice(2).map((node) => node.dataset.testid);
    expect(order).toEqual(['bottom-sheet-strip', 'bottom-sheet-header', 'bottom-sheet-scroller', 'foot']);
  });

  it('marks a flush scroller, and describes the dialog only when told what with', () => {
    const { rerender } = render(sheet());
    expect(screen.getByTestId('bottom-sheet-scroller')).not.toHaveAttribute('data-flush');
    expect(screen.getByTestId('bottom-sheet')).not.toHaveAttribute('aria-describedby');
    rerender(sheet({ flush: true, describedBy: 'why' }));
    expect(screen.getByTestId('bottom-sheet-scroller')).toHaveAttribute('data-flush', '');
    expect(screen.getByTestId('bottom-sheet')).toHaveAttribute('aria-describedby', 'why');
  });
});

describe('BottomSheet — the scroll lock and Escape', () => {
  it('holds one lock between two sheets and gives back what was there when the last goes', () => {
    document.body.style.overflow = 'scroll';
    const both = (first, second) => (
      <>
        <BottomSheet open={first} onClose={vi.fn()} label="One"><p>One</p></BottomSheet>
        <BottomSheet open={second} onClose={vi.fn()} label="Two"><p>Two</p></BottomSheet>
      </>
    );
    const { rerender } = render(both(true, true));
    expect(document.body.style.overflow).toBe('hidden');
    rerender(both(false, true));
    expect(document.body.style.overflow).toBe('hidden');
    rerender(both(false, false));
    expect(document.body.style.overflow).toBe('scroll');
  });

  it('calls the onClose in force at the press, not the one it opened with', () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = render(sheet({ closeOnEscape: true, onClose: first }));
    rerender(sheet({ closeOnEscape: true, onClose: second }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });

  it('starts and stops answering Escape as closeOnEscape is turned on and off', () => {
    const onClose = vi.fn();
    const { rerender } = render(sheet({ onClose }));
    rerender(sheet({ onClose, closeOnEscape: true }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    rerender(sheet({ onClose }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
