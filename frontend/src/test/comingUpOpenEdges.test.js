import { describe, it, expect, afterEach } from 'vitest';
import {
  COMING_UP_OPEN_KEY, defaultEntryOpen, isEntryOpen, readOpenOverrides,
} from '../utils/comingUpOpen.js';

describe('defaultEntryOpen — only a watched row starts open (strip-back-plan.md, SB3)', () => {
  it('starts open when watched', () => {
    expect(defaultEntryOpen(true)).toBe(true);
  });

  it('starts closed when not watched, or when the flag is missing or not a boolean', () => {
    expect(defaultEntryOpen(false)).toBe(false);
    expect(defaultEntryOpen(undefined)).toBe(false);
    expect(defaultEntryOpen(null)).toBe(false);
    expect(defaultEntryOpen('true')).toBe(false);
  });
});

describe('isEntryOpen — the reader\'s own press wins', () => {
  const view = { id: 'e1' };

  it('works with no overrides object at all, falling back to the watched default', () => {
    expect(isEntryOpen(view, null, false)).toBe(false);
    expect(isEntryOpen(view, undefined, false)).toBe(false);
    expect(isEntryOpen(view, undefined, true)).toBe(true);
    expect(isEntryOpen(view, null, true)).toBe(true);
  });

  it('lets a press open an unwatched entry and close a watched one', () => {
    expect(isEntryOpen(view, { e1: true }, false)).toBe(true);
    expect(isEntryOpen(view, { e1: false }, true)).toBe(false);
  });

  it('keeps the default when the press is for another entry', () => {
    expect(isEntryOpen(view, { e2: true }, false)).toBe(false);
    expect(isEntryOpen(view, { e2: false }, true)).toBe(true);
  });

  it('ignores a stored value that is not a boolean', () => {
    expect(isEntryOpen(view, { e1: 'yes' }, false)).toBe(false);
    expect(isEntryOpen(view, { e1: 1 }, true)).toBe(true);
  });
});

describe('readOpenOverrides — anything that is not a map of presses is ignored', () => {
  afterEach(() => {
    sessionStorage.removeItem(COMING_UP_OPEN_KEY);
  });

  it.each([
    ['a number', '5'],
    ['a string', '"open"'],
    ['a list', '[true]'],
    ['nothing at all', 'null'],
  ])('reads %s as no presses', (_name, stored) => {
    sessionStorage.setItem(COMING_UP_OPEN_KEY, stored);

    expect(readOpenOverrides()).toEqual({});
  });
});
