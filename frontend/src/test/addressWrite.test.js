import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { replaceAddress, onAddressReplaced } from '../utils/addressWrite.js';

beforeEach(() => {
  window.history.replaceState({ kept: true }, '', '#manage/users/1');
});

afterEach(() => {
  window.history.replaceState(null, '', '/');
});

describe('replaceAddress', () => {
  it('rewrites the current entry and keeps its state, adding no entry', () => {
    const entries = window.history.length;

    replaceAddress('#manage/users');

    expect(window.location.hash).toBe('#manage/users');
    expect(window.history.state).toEqual({ kept: true });
    expect(window.history.length).toBe(entries);
  });

  it('tells a listener the address before and after, until it stops listening', () => {
    const listener = vi.fn();
    const stop = onAddressReplaced(listener);

    replaceAddress('#manage/users');
    stop();
    replaceAddress('#manage/regions');

    expect(listener.mock.calls).toEqual([['#manage/users/1', '#manage/users']]);
  });
});
