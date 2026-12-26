import { StrictMode } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import useLateRefusal from '../hooks/useLateRefusal.js';

describe('useLateRefusal', () => {
  it('says a refusal beside the form under StrictMode, which runs its effects twice', () => {
    const show = vi.fn();
    const onToast = vi.fn();
    const { result } = renderHook(() => useLateRefusal(onToast), { wrapper: StrictMode });

    result.current('edit:1')(show, 'Refused', 'Refused for anna_r');

    expect(show).toHaveBeenCalledWith('Refused');
    expect(onToast).not.toHaveBeenCalled();
  });
});
