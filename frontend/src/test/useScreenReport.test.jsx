import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import useScreenReport from '../hooks/useScreenReport.js';

/**
 * The shell-to-App screen report (shell-app-split-plan.md W3): the screen on mount and on every change, a re-report
 * when the receiver itself changes, and `null` to the latest receiver on unmount.
 */
describe('useScreenReport', () => {
  it('reports the screen on mount', () => {
    const onScreenChange = vi.fn();
    renderHook(() => useScreenReport('plan', onScreenChange));
    expect(onScreenChange.mock.calls).toEqual([['plan']]);
  });

  it('reports each change once, and nothing for a rerender with the same screen', () => {
    const onScreenChange = vi.fn();
    const { rerender } = renderHook(({ screen }) => useScreenReport(screen, onScreenChange), {
      initialProps: { screen: 'plan' },
    });
    rerender({ screen: 'plan' });
    rerender({ screen: 'map' });
    rerender({ screen: 'operations' });
    expect(onScreenChange.mock.calls).toEqual([['plan'], ['map'], ['operations']]);
  });

  it('reports again to a new receiver, and the old one hears nothing more', () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = renderHook(({ cb }) => useScreenReport('map', cb), { initialProps: { cb: first } });
    rerender({ cb: second });
    expect(first.mock.calls).toEqual([['map']]);
    expect(second.mock.calls).toEqual([['map']]);
  });

  it('tells the latest receiver, not the first, that no screen remains on unmount', () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender, unmount } = renderHook(({ cb }) => useScreenReport('plan', cb), { initialProps: { cb: first } });
    rerender({ cb: second });
    unmount();
    expect(first.mock.calls).toEqual([['plan']]);
    expect(second.mock.calls).toEqual([['plan'], [null]]);
  });

  it('does not report on unmount until it has unmounted', () => {
    const onScreenChange = vi.fn();
    const { rerender } = renderHook(({ screen }) => useScreenReport(screen, onScreenChange), {
      initialProps: { screen: 'plan' },
    });
    rerender({ screen: 'map' });
    expect(onScreenChange.mock.calls).not.toContainEqual([null]);
  });

  it('does nothing, and does not throw, with no receiver', () => {
    const { rerender, unmount } = renderHook(({ screen }) => useScreenReport(screen, null), {
      initialProps: { screen: 'plan' },
    });
    rerender({ screen: 'map' });
    expect(() => unmount()).not.toThrow();
  });

  it('drops a receiver that goes null: the unmount report is skipped', () => {
    const first = vi.fn();
    const { rerender, unmount } = renderHook(({ cb }) => useScreenReport('plan', cb), { initialProps: { cb: first } });
    rerender({ cb: null });
    unmount();
    expect(first.mock.calls).toEqual([['plan']]);
  });
});
