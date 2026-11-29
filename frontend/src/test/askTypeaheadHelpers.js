import { fireEvent } from '@testing-library/react';

/**
 * Types {@code text} one keydown at a time at {@code target} and returns the events, so a test can read
 * {@code defaultPrevented} on each: a swallowed key is one the Ask typeahead buffer kept.
 */
export function typeKeys(text, target = document.body) {
  return [...text].map((key) => {
    const press = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    fireEvent(target, press);
    return press;
  });
}

/** True when every event was prevented. */
export const allSwallowed = (events) => events.every((e) => e.defaultPrevented);
/** True when none was. */
export const noneSwallowed = (events) => events.every((e) => !e.defaultPrevented);
