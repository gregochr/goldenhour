/** The page keeps clear of the notices pinned at its head (`hooks/useClearOfNotices`). */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import useClearOfNotices, { NOTICES_FOOT, NOTICES_UP } from '../hooks/useClearOfNotices.js';

const root = () => document.documentElement;
const page = () => [
  root().style.scrollPaddingTop, root().style.getPropertyValue(NOTICES_FOOT), root().hasAttribute(NOTICES_UP),
];
const CLEAR = ['', '', false];

/** A pinned stack of the given height, 8px down, and what a resize observer is told about it. */
function stack(height, top = '8px') {
  const node = document.createElement('div');
  node.style.top = top;
  document.body.appendChild(node);
  let tall = height;
  Object.defineProperty(node, 'offsetHeight', { get: () => tall });
  const watch = { disconnect: vi.fn() };
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback) { watch.resize = (next) => { tall = next; callback(); }; }

    observe() {}

    disconnect() { watch.disconnect(); }
  });
  return { node, watch };
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('useClearOfNotices', () => {
  it('keeps the page to the foot of the stack, follows its height, and lets go when it leaves', () => {
    const { node, watch } = stack(56);
    const { unmount } = renderHook(() => useClearOfNotices(node, 'top-2'));
    expect(page()).toEqual(['64px', '64px', true]);
    watch.resize(184);
    expect(page()).toEqual(['192px', '192px', true]);
    unmount();
    expect(page()).toEqual(CLEAR);
    expect(watch.disconnect).toHaveBeenCalled();
  });

  it('lets go while the stack is hidden', () => {
    const { node, watch } = stack(56);
    const { unmount } = renderHook(() => useClearOfNotices(node, 'top-2'));
    watch.resize(0);
    expect(page()).toEqual(CLEAR);
    unmount();
  });

  it('counts the height alone when the stack has no top of its own', () => {
    const { node } = stack(56, '');
    const { unmount } = renderHook(() => useClearOfNotices(node, 'top-2'));
    expect(page()).toEqual(['56px', '56px', true]);
    unmount();
  });

  it('leaves the page alone when there are no notices', () => {
    renderHook(() => useClearOfNotices(null, 'top-2'));
    expect(page()).toEqual(CLEAR);
  });
});
