import {
  describe, it, expect,
} from 'vitest';
import { renderHook } from '@testing-library/react';
import useMapListDoorRef from '../hooks/useMapListDoorRef.js';

/**
 * The Map List door's ref refresh (shell-app-split-plan.md W7c): after every commit the ref holds this render's guard,
 * so the stable door the Map pane was handed reaches the latest render. The guard itself is the shell's.
 */
describe('useMapListDoorRef', () => {
  it('is empty during the render that mounts it', () => {
    const ref = { current: null };
    let seenDuringRender = 'unset';
    renderHook(({ guard }) => {
      seenDuringRender = ref.current;
      useMapListDoorRef(ref, guard);
    }, { initialProps: { guard: () => true } });
    expect(seenDuringRender).toBeNull();
  });

  it('holds the guard once the render has committed', () => {
    const ref = { current: null };
    const guard = () => true;
    renderHook(() => useMapListDoorRef(ref, guard));
    expect(ref.current).toBe(guard);
  });

  it('holds the new guard after a re-render with another one', () => {
    const ref = { current: null };
    const first = () => true;
    const second = () => false;
    const { rerender } = renderHook(({ guard }) => useMapListDoorRef(ref, guard), { initialProps: { guard: first } });
    rerender({ guard: second });
    expect(ref.current).toBe(second);
  });

  it('writes again after a commit even when the guard is the same function', () => {
    const ref = { current: null };
    const guard = () => true;
    const { rerender } = renderHook(() => useMapListDoorRef(ref, guard));
    ref.current = null;
    rerender();
    expect(ref.current).toBe(guard);
  });

  it('writes to the ref it is handed now when that ref is swapped', () => {
    const first = { current: null };
    const second = { current: null };
    const guard = () => true;
    const { rerender } = renderHook(({ ref }) => useMapListDoorRef(ref, guard), { initialProps: { ref: first } });
    rerender({ ref: second });
    expect(second.current).toBe(guard);
  });

  it('calls through to the latest guard with the request it is given', () => {
    const ref = { current: null };
    const { rerender } = renderHook(({ guard }) => useMapListDoorRef(ref, guard), {
      initialProps: { guard: (request) => `first:${request}` },
    });
    rerender({ guard: (request) => `second:${request}` });
    expect(ref.current('k')).toBe('second:k');
  });
});
