import { act } from '@testing-library/react';
import { expect, vi } from 'vitest';

/** Spies for the registration page's raw setters, which its hooks are handed. */
export function pageSetters() {
  return { setStep: vi.fn(), setError: vi.fn(), setLoading: vi.fn() };
}

/** Submits a registration hook's form the way the browser would, and checks the reload was stopped. */
export async function submitHook(result) {
  const event = { preventDefault: vi.fn() };
  await act(() => result.current.submit(event));
  expect(event.preventDefault).toHaveBeenCalled();
}
