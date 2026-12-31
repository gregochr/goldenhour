import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import useShellPopoverReleases from '../hooks/useShellPopoverReleases.js';

const LIGHT = { sunrise: '08:30' };

function run(over) {
  const input = {
    origin: null, awayLight: null, light: LIGHT, isMobile: true, lightPopOpen: true, setLightPopOpen: vi.fn(),
    lensSheetOpen: true, setLensSheetOpen: vi.fn(), ...over,
  };
  const { result } = renderHook(() => useShellPopoverReleases(input));
  return { shown: result.current, ...input };
}

describe('useShellPopoverReleases', () => {
  it('leaves both open while their buttons are drawn', () => {
    const { shown, setLightPopOpen, setLensSheetOpen } = run();
    expect(shown).toBe(true);
    expect(setLightPopOpen).not.toHaveBeenCalled();
    expect(setLensSheetOpen).not.toHaveBeenCalled();
  });

  it('lets both go past the phone width', () => {
    const { setLightPopOpen, setLensSheetOpen } = run({ isMobile: false });
    expect(setLightPopOpen).toHaveBeenCalledWith(false);
    expect(setLensSheetOpen).toHaveBeenCalledWith(false);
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

  it('sets nothing for what is shut', () => {
    const { setLightPopOpen, setLensSheetOpen } = run({ isMobile: false, lightPopOpen: false, lensSheetOpen: false });
    expect(setLightPopOpen).not.toHaveBeenCalled();
    expect(setLensSheetOpen).not.toHaveBeenCalled();
  });
});
