import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import useShellLens from '../hooks/useShellLens.js';
import { stubLensObservers } from './shellLensHarness.jsx';

/**
 * The lens's early half (shell-app-split-plan.md W6): the sentinel's callback ref and verdict, and the This week node's
 * state. The observer itself is `useStuckSentinel`'s own suite; here is what this hook hands back and wires.
 */
let observers;

beforeEach(() => {
  observers = [];
  stubLensObservers(observers);
});

afterEach(() => vi.unstubAllGlobals());

describe('useShellLens', () => {
  it('hands back a callback ref for the sentinel', () => {
    const { result } = renderHook(() => useShellLens());
    expect(result.current.lensSentinelRef).toBeInstanceOf(Function);
  });

  it('starts unstuck', () => {
    const { result } = renderHook(() => useShellLens());
    expect(result.current.lensStuck).toBe(false);
  });

  it('starts with no This week node', () => {
    const { result } = renderHook(() => useShellLens());
    expect(result.current.weekNode).toBeNull();
  });

  it('holds the This week node once its callback ref is called', () => {
    const { result } = renderHook(() => useShellLens());
    const section = document.createElement('section');
    act(() => result.current.setWeekNode(section));
    expect(result.current.weekNode).toBe(section);
  });

  it('clears the This week node when the callback ref is called with null', () => {
    const { result } = renderHook(() => useShellLens());
    act(() => result.current.setWeekNode(document.createElement('section')));
    act(() => result.current.setWeekNode(null));
    expect(result.current.weekNode).toBeNull();
  });

  it('keeps the sentinel ref across renders', () => {
    const { result, rerender } = renderHook(() => useShellLens());
    const { lensSentinelRef } = result.current;
    act(() => result.current.setWeekNode(document.createElement('section')));
    rerender();
    expect(result.current.lensSentinelRef).toBe(lensSentinelRef);
  });

  it('keeps the node setter across renders', () => {
    const { result, rerender } = renderHook(() => useShellLens());
    const { setWeekNode } = result.current;
    act(() => result.current.setWeekNode(document.createElement('section')));
    rerender();
    expect(result.current.setWeekNode).toBe(setWeekNode);
  });

  it('watches the sentinel once it is attached', () => {
    const { result } = renderHook(() => useShellLens());
    const sentinel = document.createElement('div');
    act(() => result.current.lensSentinelRef(sentinel));
    expect(observers).toHaveLength(1);
    expect(observers[0].element).toBe(sentinel);
  });

  it('watches with no offset, because the bar rests at the viewport top', () => {
    const { result } = renderHook(() => useShellLens());
    act(() => result.current.lensSentinelRef(document.createElement('div')));
    expect(observers[0].options).toEqual({ threshold: 0, rootMargin: '-0px 0px 0px 0px' });
  });

  it('reports stuck once the sentinel has left the observed area', () => {
    const { result } = renderHook(() => useShellLens());
    act(() => result.current.lensSentinelRef(document.createElement('div')));
    act(() => observers[0].callback([{ isIntersecting: false }]));
    expect(result.current.lensStuck).toBe(true);
  });

  it('reports unstuck once the sentinel is back in the observed area', () => {
    const { result } = renderHook(() => useShellLens());
    act(() => result.current.lensSentinelRef(document.createElement('div')));
    act(() => observers[0].callback([{ isIntersecting: false }]));
    act(() => observers[0].callback([{ isIntersecting: true }]));
    expect(result.current.lensStuck).toBe(false);
  });
});

describe('useShellLens: the shell root', () => {
  it('hands out one empty ref, kept across renders', () => {
    const { result, rerender } = renderHook(() => useShellLens());
    const { shellRef } = result.current;
    rerender();
    expect(result.current.shellRef).toBe(shellRef);
    expect(shellRef).toStrictEqual({ current: null });
  });
});
