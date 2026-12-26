import {
  afterEach, describe, expect, it, vi,
} from 'vitest';
import { closeWithMotion, openWithMotion } from '../utils/mapMotion.js';

/** What a close does while a morph is running: its return value and whether it closes. */
afterEach(() => {
  delete document.startViewTransition;
  vi.useRealTimers();
});

describe('closeWithMotion while busy', () => {
  it('ends a running open, closes plainly and answers false', () => {
    vi.useFakeTimers();
    const skipTransition = vi.fn();
    document.startViewTransition = () => ({ finished: new Promise(() => {}), skipTransition });
    const source = document.createElement('span');
    document.body.append(source);
    openWithMotion({ source, update: vi.fn() });
    const update = vi.fn();
    expect(closeWithMotion({ source, frame: null, update })).toBe(false);
    expect([skipTransition.mock.calls.length, update.mock.calls.length]).toEqual([1, 1]);
    vi.runAllTimers();
    source.remove();
  });
});
