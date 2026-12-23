import { describe, it, expect } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import useFindState from '../hooks/useFindState.js';

describe('useFindState', () => {
  it('starts closed, holds the seed it is given, and keeps one setter', () => {
    const { result } = renderHook(() => useFindState());
    const [seed, setSeed] = result.current;
    expect(seed).toBeNull();

    act(() => { setSeed(''); });
    expect(result.current[0]).toBe('');
    expect(result.current[1]).toBe(setSeed);
  });
});
