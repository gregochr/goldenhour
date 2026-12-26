import { describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useIsWide } from '../hooks/useIsWide.js';
import { itFollowsItsMediaQuery } from './mediaQueryHookKit.js';

describe('useIsWide', () => {
  itFollowsItsMediaQuery(useIsWide, { matching: 'wide', other: 'narrow' });

  // The Operations sidebar switch rides this query; the rest of this file stubs `matchMedia`
  // and cannot see it.
  it('asks for exactly "(min-width: 1280px)"', () => {
    renderHook(() => useIsWide());
    expect(globalThis.matchMedia).toHaveBeenCalledWith('(min-width: 1280px)');
  });
});
