import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import { LANDING_TARGET, isFocusOrphaned } from '../utils/settingsLanding.js';

describe('LANDING_TARGET', () => {
  it('draws a keyboard landing as a gold outline, with room that does not move the text', () => {
    expect(LANDING_TARGET.split(' ')).toEqual([
      '-mx-1', 'px-1', 'rounded-sm', 'focus-visible:outline-2', 'focus-visible:outline-focus',
    ]);
  });
});

describe('isFocusOrphaned', () => {
  let nodes = [];
  const add = () => {
    const el = document.body.appendChild(document.createElement('button'));
    nodes.push(el);
    return el;
  };
  afterEach(() => {
    vi.restoreAllMocks();
    nodes.forEach((n) => n.remove());
    nodes = [];
  });

  it('is true on <body>', () => {
    expect(isFocusOrphaned(add())).toBe(true);
  });

  it.each([
    ['nothing', () => null],
    ['the document element', () => document.documentElement],
  ])('is true when focus is on %s', (_name, focused) => {
    vi.spyOn(document, 'activeElement', 'get').mockReturnValue(focused());
    expect(isFocusOrphaned(add())).toBe(true);
  });

  it('is true on the dialog root itself', () => {
    const dialog = add();
    dialog.focus();
    expect(isFocusOrphaned(dialog)).toBe(true);
  });

  it('is false on any other element, dialog or no dialog', () => {
    const dialog = add();
    add().focus();
    expect(isFocusOrphaned(dialog)).toBe(false);
    expect(isFocusOrphaned(null)).toBe(false);
  });
});
