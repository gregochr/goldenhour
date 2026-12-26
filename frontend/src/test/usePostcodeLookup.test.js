import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { usePostcodeLookup } from '../hooks/usePostcodeCapture.js';

vi.mock('../api/settingsApi.js', () => ({
  lookupPostcode: vi.fn(() => Promise.reject({ response: { status: 400 } })),
  saveHome: vi.fn(),
}));

// The form cannot raise both sentences at once, so the location hook is stood in for.
vi.mock('../hooks/useGeolocationPostcode.js', () => ({
  default: () => ({
    available: true, locating: false, error: 'the location sentence',
    locate: vi.fn(), cancel: vi.fn(), clearError: vi.fn(),
  }),
}));

describe('usePostcodeLookup', () => {
  it('shows the location sentence ahead of the lookup one, and only the lookup one marks the field', async () => {
    const inputRef = { current: null };
    const { result } = renderHook(() => usePostcodeLookup({ setResult: vi.fn(), inputRef, writing: false }));
    act(() => { result.current.setPostcode('zz'); });

    await act(async () => { await result.current.lookUp(); });

    expect(result.current.lookupError).toBe('Invalid postcode');
    expect(result.current.error).toBe('the location sentence');
  });
});
