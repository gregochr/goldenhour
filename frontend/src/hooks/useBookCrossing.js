import { useLayoutEffect, useRef } from 'react';
import { matchesNow, useMediaQuery } from './useMediaQuery.js';
import { BOOK_QUERY } from '../utils/phoneLayout.js';

const CARD = '[data-testid="trip-plan-card"]';

/**
 * Carries the plan page across the book's edge (a folding phone folded or opened): the box that scrolls changes, so the
 * topmost visible place card is brought back into view, and focus on the left half, which stops being focusable, moves to
 * the ✕. On a coarse pointer the two halves are marked for 44px controls. Card and focus are noted only while the window still matches the drawn shape: the browser's own scroll reset and blur at
 * the crossing come before React hears of it.
 *
 * @param {boolean} book the book shape is drawn
 * @param {function(): ?HTMLElement} closeButton the page's ✕
 * @returns {{onScrollCapture: function, leftProps: object, rightProps: object}} for the body and its two halves
 */
export function useBookCrossing(book, closeButton) {
  const coarse = useMediaQuery('(pointer: coarse)');
  const touch = book && coarse ? true : undefined;
  const bookRef = useRef(book);
  const cardRef = useRef(null);
  const leftFocusedRef = useRef(false);
  const steady = () => matchesNow(BOOK_QUERY) === bookRef.current;

  useLayoutEffect(() => {
    if (bookRef.current === book) return;
    bookRef.current = book;
    if (cardRef.current?.isConnected) cardRef.current.scrollIntoView?.({ block: 'start' });
    if (!book && leftFocusedRef.current) closeButton()?.focus({ preventScroll: true });
    leftFocusedRef.current = false;
  }, [book, closeButton]);

  const onScrollCapture = ({ target }) => {
    if (!steady() || !target.querySelector?.(CARD)) return;
    const { top } = target.getBoundingClientRect();
    cardRef.current = target.scrollTop > 0
      ? [...target.querySelectorAll(CARD)].find((card) => card.getBoundingClientRect().bottom > top + 1) ?? null
      : null;
  };
  const leftProps = book ? {
    tabIndex: 0,
    role: 'group',
    'aria-label': 'Your plan',
    'data-touch': touch,
    onFocus: (e) => { leftFocusedRef.current = e.target === e.currentTarget; },
    onBlur: () => { if (steady()) leftFocusedRef.current = false; },
  } : {};
  return { onScrollCapture, leftProps, rightProps: { 'data-touch': touch } };
}
