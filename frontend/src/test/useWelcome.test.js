import { renderHook } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import useWelcome from '../hooks/useWelcome.js';

const mount = (step, finishRegistration = vi.fn()) => ({
  finishRegistration,
  ...renderHook((p) => useWelcome(p), { initialProps: { step, finishRegistration } }),
});

describe('useWelcome', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.history.pushState({}, '', '/verify?token=spent#top');
  });

  afterEach(() => {
    vi.useRealTimers();
    window.history.pushState({}, '', '/');
  });

  it('does nothing before the Welcome', () => {
    const { finishRegistration } = mount('HOME');

    vi.advanceTimersByTime(5000);

    expect(window.location.search).toBe('?token=spent');
    expect(finishRegistration).not.toHaveBeenCalled();
  });

  it('clears the address and ends the registration after two seconds, not before', () => {
    const entries = window.history.length;
    const { finishRegistration } = mount('SUCCESS');
    // Replaced, not pushed: the spent token is not one Back away.
    expect(window.history.length).toBe(entries);
    expect(window.location.pathname).toBe('/verify');
    expect(window.location.search).toBe('');
    expect(window.location.hash).toBe('');

    vi.advanceTimersByTime(1999);
    expect(finishRegistration).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);

    expect(finishRegistration).toHaveBeenCalledTimes(1);
  });

  it('cancels the ending if the page goes first', () => {
    const { finishRegistration, unmount } = mount('SUCCESS');

    unmount();
    vi.advanceTimersByTime(5000);

    expect(finishRegistration).not.toHaveBeenCalled();
  });

  it('ends with whichever finisher it was last given', () => {
    const { finishRegistration, rerender } = mount('SUCCESS');
    const next = vi.fn();

    rerender({ step: 'SUCCESS', finishRegistration: next });
    vi.advanceTimersByTime(2000);

    expect(finishRegistration).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
  });
});
