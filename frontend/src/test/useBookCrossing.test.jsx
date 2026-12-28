import React from 'react';
import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import {
  act, cleanup, fireEvent, render, screen,
} from '@testing-library/react';
import { useBookCrossing } from '../hooks/useBookCrossing.js';
import { useMediaQuery } from '../hooks/useMediaQuery.js';
import { BOOK_QUERY } from '../utils/phoneLayout.js';
import { installViewport, resetViewport } from './askViewport.js';

/**
 * The plan page across the book's edge. jsdom has no layout and no scrolling, so the boxes are stated; the real
 * crossing is `foldable.spec.js`'s.
 */
function Page() {
  const book = useMediaQuery(BOOK_QUERY);
  const { onScrollCapture, leftProps, rightProps } = useBookCrossing(book, () => screen.getByRole('button'));
  return (
    <div>
      <button type="button">Close</button>
      <div data-testid="body" onScrollCapture={onScrollCapture}>
        <div data-testid="left" {...leftProps}><a href="#x">A link</a></div>
        <div data-testid="right" {...rightProps}>
          <p data-testid="trip-plan-card">One</p>
          <p data-testid="trip-plan-card">Two</p>
        </div>
      </div>
    </div>
  );
}

let viewport;
const open = (width, height) => {
  viewport = installViewport(width, height);
  render(<Page />);
};
const resize = (width, height) => act(() => { viewport.resize(width, undefined, height); });

/** The right half scrolled so that the first card is above its top. */
function scrolled(scrollTop = 100) {
  const right = screen.getByTestId('right');
  Object.defineProperty(right, 'scrollTop', { value: scrollTop, configurable: true });
  right.getBoundingClientRect = () => ({ top: 50 });
  const [one, two] = screen.getAllByTestId('trip-plan-card');
  one.getBoundingClientRect = () => ({ bottom: 20 });
  two.getBoundingClientRect = () => ({ bottom: 120 });
  one.scrollIntoView = vi.fn();
  two.scrollIntoView = vi.fn();
  fireEvent.scroll(right);
  return { one, two };
}

afterEach(() => {
  cleanup();
  resetViewport();
});

describe('useBookCrossing', () => {
  it('brings the topmost visible card back into view when the shape changes', () => {
    open(951, 585);
    const { one, two } = scrolled();
    resize(669, 867);
    expect(two.scrollIntoView).toHaveBeenCalledWith({ block: 'start' });
    expect(one.scrollIntoView).not.toHaveBeenCalled();
  });

  it('leaves a page at its top alone', () => {
    open(951, 585);
    const { one, two } = scrolled(0);
    resize(669, 867);
    expect(one.scrollIntoView).not.toHaveBeenCalled();
    expect(two.scrollIntoView).not.toHaveBeenCalled();
  });

  it('moves focus from the left half to the close button when it stops being focusable', () => {
    open(951, 585);
    act(() => { screen.getByTestId('left').focus(); });
    resize(669, 867);
    expect(document.activeElement).toBe(screen.getByRole('button'));
  });

  it('leaves focus alone once the reader has left the half, or was only inside it', () => {
    open(951, 585);
    act(() => { screen.getByTestId('left').focus(); });
    act(() => { screen.getByTestId('left').blur(); });
    resize(669, 867);
    expect(document.activeElement).toBe(document.body);
    resize(951, 585);
    act(() => { screen.getByRole('link').focus(); });
    resize(669, 867);
    expect(document.activeElement).toBe(screen.getByRole('link'));
  });

  it('marks both halves for touch controls only in the book on a coarse pointer', () => {
    viewport = installViewport(951, 585);
    const { matchMedia } = window;
    window.matchMedia = (query) => (query === '(pointer: coarse)'
      ? { matches: true, addEventListener() {}, removeEventListener() {} }
      : matchMedia(query));
    render(<Page />);
    expect(screen.getByTestId('left')).toHaveAttribute('data-touch', 'true');
    expect(screen.getByTestId('right')).toHaveAttribute('data-touch', 'true');
    resize(669, 867);
    expect(screen.getByTestId('right')).not.toHaveAttribute('data-touch');
    window.matchMedia = matchMedia;
  });
});
