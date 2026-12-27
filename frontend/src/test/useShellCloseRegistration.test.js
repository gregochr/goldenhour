import {
  describe, it, expect, vi,
} from 'vitest';
import { renderHook } from '@testing-library/react';
import { useLayoutEffect } from 'react';
import useShellCloseRegistration from '../hooks/useShellCloseRegistration.js';

const inputs = (over = {}) => ({
  mapView: null,
  mapFromRef: { current: null },
  operationsShown: false,
  menuBtnRef: { current: { focus: vi.fn() } },
  screenHeadingNode: () => null,
  closeShellLayers: vi.fn(),
  registerCloseDialogs: vi.fn(),
  ...over,
});

const mount = (initial = inputs()) => {
  const view = renderHook((props) => useShellCloseRegistration(props), { initialProps: initial });
  return { ...view, initial };
};

describe('useShellCloseRegistration — the opener', () => {
  it('keeps where the map view was opened from, and keeps it after the view has gone', () => {
    const { rerender, initial } = mount();
    const from = {};

    rerender({ ...initial, mapView: { from } });
    rerender({ ...initial, mapView: null });

    expect(initial.mapFromRef.current).toBe(from);
  });
});

describe('useShellCloseRegistration — Operations closing', () => {
  it('focuses the ☰ button when Operations closes, and at no other time', () => {
    const { rerender, initial } = mount();
    const { focus } = initial.menuBtnRef.current;

    rerender({ ...initial, operationsShown: true });
    expect(focus).not.toHaveBeenCalled();
    rerender(initial);
    rerender(initial);

    expect(focus).toHaveBeenCalledTimes(1);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  });

  it('has moved focus by the time a later layout effect runs: it lands in the commit that shows the screen', () => {
    const { focus } = { focus: vi.fn() };
    const given = inputs({ menuBtnRef: { current: { focus } } });
    const seenAtLayout = [];
    const { rerender } = renderHook((props) => {
      useShellCloseRegistration(props);
      useLayoutEffect(() => { seenAtLayout.push(focus.mock.calls.length); });
    }, { initialProps: { ...given, operationsShown: true } });

    rerender(given);

    expect(seenAtLayout).toStrictEqual([0, 1]);
  });

  it('falls back to the screen heading when the button is gone', () => {
    const heading = { focus: vi.fn() };
    const { rerender, initial } = mount(inputs({ menuBtnRef: { current: null }, screenHeadingNode: () => heading }));

    rerender({ ...initial, operationsShown: true });
    rerender(initial);

    expect(heading.focus).toHaveBeenCalledTimes(1);
  });
});

describe('useShellCloseRegistration — the closer handed to App', () => {
  it('registers once, runs the closer of the latest render, and hands back null on the way out', () => {
    const { rerender, unmount, initial } = mount();
    const latest = vi.fn();

    rerender({ ...initial, closeShellLayers: latest });
    expect(initial.registerCloseDialogs).toHaveBeenCalledTimes(1);
    initial.registerCloseDialogs.mock.calls[0][0]();

    expect(latest).toHaveBeenCalledTimes(1);
    expect(initial.closeShellLayers).not.toHaveBeenCalled();
    unmount();
    expect(initial.registerCloseDialogs).toHaveBeenLastCalledWith(null);
  });

  it('moves to a new register, telling the old one there is no closer', () => {
    const { rerender, initial } = mount();
    const next = vi.fn();

    rerender({ ...initial, registerCloseDialogs: next });

    expect(initial.registerCloseDialogs).toHaveBeenLastCalledWith(null);
    expect(next).toHaveBeenCalledWith(expect.any(Function));
  });

  it('does without a register', () => {
    expect(() => mount(inputs({ registerCloseDialogs: undefined })).unmount()).not.toThrow();
  });
});
