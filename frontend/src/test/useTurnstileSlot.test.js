import { act, renderHook } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import useTurnstileSlot from '../hooks/useTurnstileSlot.js';

describe('useTurnstileSlot', () => {
  it('starts with no token, the first widget and a script that has not failed', () => {
    const { result } = renderHook(() => useTurnstileSlot());

    expect(result.current).toMatchObject({ token: '', resetKey: 0, loadFailed: false });
  });

  it('reset spends the token and asks for a new widget each time', () => {
    const { result } = renderHook(() => useTurnstileSlot());
    act(() => result.current.setToken('tok'));
    expect(result.current.token).toBe('tok');

    act(() => result.current.reset());
    expect(result.current).toMatchObject({ token: '', resetKey: 1 });

    act(() => result.current.reset());
    expect(result.current.resetKey).toBe(2);
  });

  it('a load failure is not undone by a reset', () => {
    const { result } = renderHook(() => useTurnstileSlot());
    act(() => result.current.setLoadFailed(true));

    act(() => result.current.reset());

    expect(result.current.loadFailed).toBe(true);
  });

  it('keeps the same setters across renders', () => {
    const { result } = renderHook(() => useTurnstileSlot());
    const { setToken, setLoadFailed } = result.current;

    act(() => result.current.setToken('tok'));

    expect(result.current.setToken).toBe(setToken);
    expect(result.current.setLoadFailed).toBe(setLoadFailed);
  });
});
