import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import useShellPopoverReleases from '../hooks/useShellPopoverReleases.js';

const LIGHT = { sunrise: '08:30' };

function run(over) {
  const input = {
    origin: null, awayLight: null, light: LIGHT, isMobile: true, lightPopOpen: true, setLightPopOpen: vi.fn(),
    lensPopover: 'reach', setLensPopover: vi.fn(), lensPast: { hidden: false }, ...over,
  };
  const { result } = renderHook(() => useShellPopoverReleases(input));
  return { shown: result.current, ...input };
}

describe('useShellPopoverReleases', () => {
  it('leaves both popovers open while their buttons are drawn', () => {
    const { shown, setLightPopOpen, setLensPopover } = run();
    expect(shown).toBe(true);
    expect(setLightPopOpen).not.toHaveBeenCalled();
    expect(setLensPopover).not.toHaveBeenCalled();
  });

  it('lets both go past the phone width', () => {
    const { setLightPopOpen, setLensPopover } = run({ isMobile: false });
    expect(setLightPopOpen).toHaveBeenCalledWith(false);
    expect(setLensPopover).toHaveBeenCalledWith(null);
  });

  it.each([
    ['home with no light', { light: null, awayLight: LIGHT }, false],
    ['away with no light there', { origin: { id: 1 }, awayLight: null }, false],
    ['away with a light there', { origin: { id: 1 }, light: null, awayLight: LIGHT }, true],
  ])('%s: shows a light only where the reader\'s origin has one', (_, input, shown) => {
    const result = run(input);
    expect(result.shown).toBe(shown);
    expect(result.setLightPopOpen.mock.calls).toStrictEqual(shown ? [] : [[false]]);
  });

  it('lets the lens popover go once the lens has scrolled away', () => {
    const { setLensPopover, setLightPopOpen } = run({ lensPast: { hidden: true } });
    expect(setLensPopover).toHaveBeenCalledWith(null);
    expect(setLightPopOpen).not.toHaveBeenCalled();
  });

  it('sets nothing for popovers that are shut', () => {
    const { setLightPopOpen, setLensPopover } = run({ isMobile: false, lightPopOpen: false, lensPopover: null });
    expect(setLightPopOpen).not.toHaveBeenCalled();
    expect(setLensPopover).not.toHaveBeenCalled();
  });
});
