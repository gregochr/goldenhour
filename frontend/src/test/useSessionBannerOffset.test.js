import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useSessionBannerOffset } from '../hooks/useSessionBannerOffset.js';

const PROPERTY = '--wf-session-banner-h';
const rootValue = () => document.documentElement.style.getPropertyValue(PROPERTY);

/** A slot whose measured height the test controls through `slot.height`. */
function makeSlot(height) {
  const slot = document.createElement('div');
  slot.height = height;
  Object.defineProperty(slot, 'offsetHeight', { get: () => slot.height });
  return slot;
}

/** Mounts the hook closed, hands it `slot` (as React would on commit) and returns helpers to flip the view. */
function mount(slot) {
  const hook = renderHook(({ open }) => useSessionBannerOffset(open), { initialProps: { open: false } });
  hook.result.current.current = slot;
  return hook;
}

/** A ResizeObserver stand-in that records its callback and what it observes and disconnects. */
function stubObserver() {
  const created = [];
  class FakeObserver {
    constructor(callback) {
      this.callback = callback;
      this.observe = vi.fn();
      this.disconnect = vi.fn();
      created.push(this);
    }
  }
  vi.stubGlobal('ResizeObserver', FakeObserver);
  return created;
}

describe('useSessionBannerOffset', () => {
  beforeEach(() => {
    document.documentElement.style.removeProperty(PROPERTY);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    document.documentElement.style.removeProperty(PROPERTY);
  });

  it('returns a stable ref that starts empty', () => {
    const { result, rerender } = renderHook(({ open }) => useSessionBannerOffset(open), {
      initialProps: { open: false },
    });
    const ref = result.current;

    rerender({ open: true });

    expect(ref.current).toBeNull();
    expect(result.current).toBe(ref);
  });

  it('writes the slot height on open and removes the property on close', () => {
    stubObserver();
    const { rerender } = mount(makeSlot(44));
    expect(rootValue()).toBe('');

    rerender({ open: true });
    expect(rootValue()).toBe('44px');

    rerender({ open: false });
    expect(rootValue()).toBe('');
  });

  it('writes nothing while the view is closed, whatever the slot measures', () => {
    stubObserver();
    mount(makeSlot(44));

    expect(rootValue()).toBe('');
  });

  it('writes nothing, and does not throw, when the view opens before the slot is mounted', () => {
    const created = stubObserver();
    const { rerender } = mount(null);

    rerender({ open: true });

    expect(rootValue()).toBe('');
    expect(created).toHaveLength(0);
  });

  it('observes the slot and rewrites the property when the observer fires', () => {
    const created = stubObserver();
    const slot = makeSlot(30);
    const { rerender } = mount(slot);

    rerender({ open: true });
    expect(created).toHaveLength(1);
    expect(created[0].observe).toHaveBeenCalledTimes(1);
    expect(created[0].observe).toHaveBeenCalledWith(slot);

    slot.height = 71;
    created[0].callback();
    expect(rootValue()).toBe('71px');
  });

  it('disconnects the observer and removes the property when the view closes', () => {
    const created = stubObserver();
    const { rerender } = mount(makeSlot(30));
    rerender({ open: true });

    rerender({ open: false });

    expect(created[0].disconnect).toHaveBeenCalledTimes(1);
    expect(rootValue()).toBe('');
  });

  it('disconnects and clears on unmount while open', () => {
    const created = stubObserver();
    const { rerender, unmount } = mount(makeSlot(30));
    rerender({ open: true });

    unmount();

    expect(created[0].disconnect).toHaveBeenCalledTimes(1);
    expect(rootValue()).toBe('');
  });

  it('opens again after a close with a fresh observer and the slot height at that moment', () => {
    const created = stubObserver();
    const slot = makeSlot(30);
    const { rerender } = mount(slot);

    rerender({ open: true });
    rerender({ open: false });
    slot.height = 55;
    rerender({ open: true });

    expect(created).toHaveLength(2);
    expect(created[1].observe).toHaveBeenCalledWith(slot);
    expect(rootValue()).toBe('55px');
  });

  it('does not re-measure or re-observe on a re-render that leaves the view as it was', () => {
    const created = stubObserver();
    const slot = makeSlot(30);
    const { rerender } = mount(slot);
    rerender({ open: true });

    slot.height = 99;
    rerender({ open: true });

    expect(created).toHaveLength(1);
    expect(rootValue()).toBe('30px');
  });

  it('still sets the property once and clears it when the browser has no ResizeObserver', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    const slot = makeSlot(48);
    const { rerender } = mount(slot);

    rerender({ open: true });
    expect(rootValue()).toBe('48px');

    rerender({ open: false });
    expect(rootValue()).toBe('');
  });
});
