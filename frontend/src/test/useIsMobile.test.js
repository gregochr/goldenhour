import { describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useIsMobile } from '../hooks/useIsMobile.js';
import { PHONE_QUERY } from '../utils/phoneLayout.js';
import { installViewport, resetViewport } from './askViewport.js';
import { itFollowsItsMediaQuery } from './mediaQueryHookKit.js';

describe('useIsMobile', () => {
  itFollowsItsMediaQuery(useIsMobile, { matching: 'mobile-sized', other: 'desktop-sized' });

  // The aurora banner's strip-below / card-above switch and every other phone gate ride this query:
  // a wrong query here moves them all, and the rest of this file stubs `matchMedia` and cannot see it.
  it('asks for exactly the phone layout query', () => {
    renderHook(() => useIsMobile());
    expect(globalThis.matchMedia).toHaveBeenCalledWith(PHONE_QUERY);
    expect(PHONE_QUERY).toBe('(max-width: 639px), (orientation: portrait) and (max-width: 759px)');
  });

  it.each([
    ['a phone held upright', 390, 844, true],
    ['a folding phone open upright', 669, 867, true],
    ['an iPad mini upright', 744, 1133, true],
    ['exactly 639px wide', 639, 400, true],
    ['the last width of the band', 759, 1000, true],
    ['one wider, upright', 760, 1000, false],
    ['a phone held sideways', 700, 500, false],
    ['a tablet upright', 768, 1024, false],
    ['a laptop', 1280, 800, false],
  ])('%s', (_name, width, height, expected) => {
    installViewport(width, height);
    try {
      expect(renderHook(() => useIsMobile()).result.current).toBe(expected);
    } finally {
      resetViewport();
    }
  });
});
