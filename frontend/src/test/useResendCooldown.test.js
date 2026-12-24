import { act, renderHook } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import useResendCooldown from '../hooks/useResendCooldown.js';
import { resendVerification } from '../api/authApi.js';

vi.mock('../api/authApi.js', () => ({ resendVerification: vi.fn() }));

const mount = (setError = vi.fn()) => ({
  setError,
  ...renderHook(() => useResendCooldown({ email: 'a@b.co', setError })),
});
const press = (result) => act(() => result.current.resend());
const tick = (ms) => act(() => vi.advanceTimersByTimeAsync(ms));

describe('useResendCooldown', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    resendVerification.mockResolvedValue({});
  });

  afterEach(() => { vi.useRealTimers(); });

  it('starts ready', () => {
    const { result } = mount();

    expect(result.current).toMatchObject({ resending: false, cooldown: 0 });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('sends to the address, then counts a minute down to nothing', async () => {
    const { result, setError } = mount();

    await press(result);

    expect(resendVerification).toHaveBeenCalledWith('a@b.co');
    expect(setError.mock.calls).toEqual([['']]);
    expect(result.current).toMatchObject({ resending: false, cooldown: 60 });
    await tick(1000);
    expect(result.current.cooldown).toBe(59);
    for (let left = 58; left >= 0; left -= 1) await tick(1000);
    expect(result.current.cooldown).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('sends nothing more while one is out, or while it is counting down', async () => {
    let answer;
    resendVerification.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    const { result } = mount();

    act(() => { result.current.resend(); });
    expect(result.current.resending).toBe(true);
    await press(result);
    await act(async () => { answer({}); });
    await press(result);

    expect(resendVerification).toHaveBeenCalledTimes(1);
  });

  it('stops the clock when it goes', async () => {
    const { result, unmount } = mount();
    await press(result);

    unmount();

    expect(vi.getTimerCount()).toBe(0);
  });

  it('a 429 says to wait and starts the minute anyway', async () => {
    resendVerification.mockRejectedValue({ response: { status: 429 } });
    const { result, setError } = mount();

    await press(result);

    expect(setError).toHaveBeenLastCalledWith('Too many requests. Please wait before trying again.');
    expect(result.current).toMatchObject({ resending: false, cooldown: 60 });
  });

  it.each([
    [{ response: { status: 500, data: { error: 'Mail is down.' } } }, 'Mail is down.'],
    [{ response: {} }, 'We couldn\'t send the email. Please try again.'],
    [{}, 'We couldn\'t send the email. Please try again.'],
    [undefined, 'We couldn\'t send the email. Please try again.'],
  ])('any other failure says why and can be pressed again (%#)', async (failure, sentence) => {
    resendVerification.mockRejectedValue(failure);
    const { result, setError } = mount();

    await press(result);

    expect(setError).toHaveBeenLastCalledWith(sentence);
    expect(result.current).toMatchObject({ resending: false, cooldown: 0 });
  });

  it('with perAddress, counts the address it sent to as the same one whatever the spaces round it', async () => {
    const { result, rerender } = renderHook(
      ({ email }) => useResendCooldown({ email, setError: vi.fn(), perAddress: true }),
      { initialProps: { email: 'a@b.co ' } },
    );
    await press(result);

    rerender({ email: ' a@b.co' });
    expect(result.current.cooldown).toBe(60);
    rerender({ email: 'c@d.co' });
    expect(result.current.cooldown).toBe(0);
  });

  it('without perAddress, holds the minute whatever the address becomes', async () => {
    const { result, rerender } = renderHook(
      ({ email }) => useResendCooldown({ email, setError: vi.fn() }),
      { initialProps: { email: 'a@b.co' } },
    );
    await press(result);

    rerender({ email: 'c@d.co' });

    expect(result.current.cooldown).toBe(60);
  });
});
