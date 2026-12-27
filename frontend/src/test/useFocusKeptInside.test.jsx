/**
 * {@code useFocusKeptInside} on a card of its own: which control takes over from one the card's change took out, how
 * focus is given to it, and that a closed card leaves nothing listening.
 */
import React, { useRef } from 'react';
import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { useFocusKeptInside } from '../hooks/useFocusKeptInside.js';

function Card({ version = 1, stars = 0 }) {
  const fallback = useRef(null);
  const { ref } = useFocusKeptInside(fallback);
  return (
    <div>
      <div ref={ref}>
        <button type="button" ref={fallback}>Close</button>
        <button type="button" key={`only-${version}`} data-testid="only">Only</button>
        {Array.from({ length: stars }, (_, i) => (
          <button type="button" key={`${version}-${i}`} data-testid="star">{`${i + 1} stars`}</button>
        ))}
      </div>
    </div>
  );
}

const change = async (rerender, props) => act(async () => { rerender(<Card {...props} />); });
const button = (name) => screen.getByRole('button', { name });

afterEach(() => { vi.restoreAllMocks(); });

describe('useFocusKeptInside', () => {
  it('gives focus to the control with the same id where it is the only one, without scrolling to it', async () => {
    const { rerender } = render(<Card />);
    button('Only').focus();
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');

    await change(rerender, { version: 2 });

    expect(button('Only')).toHaveFocus();
    expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
  });

  it('never picks one of several with the same id: the fallback takes it, without scrolling to it', async () => {
    const { rerender } = render(<Card stars={5} />);
    button('4 stars').focus();
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');

    await change(rerender, { version: 2, stars: 5 });

    expect(button('Close')).toHaveFocus();
    expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
  });

  it('leaves no document listener and no observer behind', () => {
    const added = vi.spyOn(document, 'addEventListener');
    const removed = vi.spyOn(document, 'removeEventListener');
    const disconnected = vi.spyOn(MutationObserver.prototype, 'disconnect');
    const { unmount } = render(<Card />);
    const ours = added.mock.calls.filter(([type]) => type === 'focusin' || type === 'pointerdown');
    expect(ours).toHaveLength(2);

    unmount();

    ours.forEach(([type, listener, capture]) => {
      expect(removed).toHaveBeenCalledWith(type, listener, capture);
    });
    expect(disconnected).toHaveBeenCalled();
  });
});
