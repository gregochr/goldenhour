import React, { useLayoutEffect } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import DialogFallback from '../../components/shared/DialogFallback.jsx';

const escape = (init = {}) => document.dispatchEvent(
  new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, ...init }),
);

/**
 * Presses Escape from a parent's layout effect: the same commit as the stand-in mounts, before any passive effect.
 * The child's layout effects run first, so only a layout-effect listener hears it.
 */
function EscapeInMountCommit(props) {
  useLayoutEffect(() => { escape(); }, []);
  return <DialogFallback label="Loading" {...props} />;
}

describe('DialogFallback', () => {
  it('is a named modal dialog carrying its test id', () => {
    render(<DialogFallback label="Loading" onClose={vi.fn()} data-testid="stand-in" />);

    expect(screen.getByRole('dialog', { name: 'Loading' })).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByTestId('stand-in')).toBe(screen.getByRole('dialog'));
  });

  it('answers an Escape pressed as it is committed, before passive effects run', () => {
    const onClose = vi.fn();
    render(<EscapeInMountCommit onClose={onClose} />);

    expect(onClose).toHaveBeenCalledOnce();
  });

  it('ignores an Escape that is cancelling an IME composition', () => {
    const onClose = vi.fn();
    render(<DialogFallback label="Loading" onClose={onClose} />);

    escape({ isComposing: true });
    expect(onClose).not.toHaveBeenCalled();

    escape();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('⚠️ stacked under another layer it drops aria-modal and leaves Escape alone', () => {
    const onClose = vi.fn();
    render(<DialogFallback label="Loading" onClose={onClose} stacked />);

    escape();

    expect(screen.getByRole('dialog', { name: 'Loading' })).not.toHaveAttribute('aria-modal');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('⚠️ does not close on a press of the scrim, single or double', () => {
    const onClose = vi.fn();
    render(<DialogFallback label="Loading" onClose={onClose} />);
    const node = screen.getByRole('dialog');

    fireEvent.click(node);
    fireEvent.doubleClick(node);
    fireEvent.pointerDown(node);
    fireEvent.mouseDown(node);

    expect(onClose).not.toHaveBeenCalled();
  });

  it('⚠️ takes no focus: the opener keeps it for the real dialog to record', () => {
    const tree = (open) => (
      <>
        <button type="button">Opener</button>
        {open && <DialogFallback label="Loading" onClose={vi.fn()} />}
      </>
    );
    const { rerender } = render(tree(false));
    screen.getByRole('button', { name: 'Opener' }).focus();

    rerender(tree(true));

    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Opener' }));
  });

  it('stops listening once it has gone', () => {
    const onClose = vi.fn();
    const { unmount } = render(<DialogFallback label="Loading" onClose={onClose} />);

    unmount();
    escape();

    expect(onClose).not.toHaveBeenCalled();
  });

  it('with portal set it is drawn under <body>, outside its parent', () => {
    const { container } = render(<DialogFallback label="Loading" onClose={vi.fn()} portal />);

    expect(container).toBeEmptyDOMElement();
    expect(screen.getByRole('dialog', { name: 'Loading' }).parentElement).toBe(document.body);
  });
});

describe('DialogFallback restoreFocus, as the stand-in goes', () => {
  /** An opener beside the stand-in; `open` mounts the stand-in, `other` a second modal that outlives it. */
  const tree = ({ open, restoreFocus, other = false }) => (
    <>
      <button type="button">Opener</button>
      <button type="button">Elsewhere</button>
      {open && <DialogFallback label="Loading" onClose={vi.fn()} restoreFocus={restoreFocus} />}
      {other && <div role="dialog" aria-modal="true" aria-label="Real" />}
    </>
  );
  const opener = () => screen.getByRole('button', { name: 'Opener' });

  it('focuses what it names when focus is nowhere, with the latest function', () => {
    const stale = vi.fn(() => null);
    const latest = vi.fn(() => opener());
    const { rerender } = render(tree({ open: true, restoreFocus: stale }));
    rerender(tree({ open: true, restoreFocus: latest }));

    rerender(tree({ open: false }));

    expect(document.activeElement).toBe(opener());
    expect(stale).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledOnce();
  });

  it('⚠️ leaves a reader who is somewhere else where they are', () => {
    const restoreFocus = vi.fn(() => opener());
    const { rerender } = render(tree({ open: true, restoreFocus }));
    screen.getByRole('button', { name: 'Elsewhere' }).focus();

    rerender(tree({ open: false, restoreFocus }));

    expect(restoreFocus).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Elsewhere' }));
  });

  it('⚠️ does nothing when a modal dialog has taken its place', () => {
    const restoreFocus = vi.fn(() => opener());
    const { rerender } = render(tree({ open: true, restoreFocus }));

    rerender(tree({ open: false, restoreFocus, other: true }));

    expect(restoreFocus).not.toHaveBeenCalled();
  });
});
