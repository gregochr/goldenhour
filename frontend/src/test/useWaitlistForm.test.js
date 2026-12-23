import { act, renderHook } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import useWaitlistForm from '../hooks/useWaitlistForm.js';
import { submitWaitlist } from '../api/authApi.js';

vi.mock('../api/authApi.js', () => ({ submitWaitlist: vi.fn() }));

const page = (over = {}) => ({
  error: '', loading: false, setStep: vi.fn(), setError: vi.fn(), setLoading: vi.fn(), ...over,
});
const mount = (props = page()) => renderHook((p) => useWaitlistForm(p), { initialProps: props });
const submitted = async (result) => {
  const event = { preventDefault: vi.fn() };
  await act(() => result.current.submit(event));
  return event;
};

describe('useWaitlistForm', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    submitWaitlist.mockResolvedValue({});
  });

  it('open carries the address over, drops any token and shows the step', () => {
    const props = page();
    const { result } = mount(props);
    act(() => result.current.turnstile.setToken('old'));

    act(() => result.current.open('a@b.co'));

    expect(result.current.email).toBe('a@b.co');
    expect(result.current.turnstile.token).toBe('');
    expect(props.setStep).toHaveBeenCalledWith('WAITLIST');
  });

  it('sends nothing without a token, or while a request is out', async () => {
    const { result, rerender } = mount();
    const event = await submitted(result);
    expect(event.preventDefault).toHaveBeenCalled();

    act(() => result.current.turnstile.setToken('tok'));
    rerender(page({ loading: true }));
    await submitted(result);

    expect(submitWaitlist).not.toHaveBeenCalled();
  });

  it('sends the address with the token and says it is on the list', async () => {
    const props = page();
    const { result } = mount(props);
    act(() => { result.current.setEmail('a@b.co'); result.current.turnstile.setToken('tok'); });

    await submitted(result);

    expect(submitWaitlist).toHaveBeenCalledWith('a@b.co', 'tok');
    expect(result.current.submitted).toBe(true);
    expect(props.setError.mock.calls).toEqual([['']]);
    expect(props.setLoading.mock.calls).toEqual([[true], [false]]);
  });

  it.each([
    [{ response: { data: { error: 'Not just now.' } } }, 'Not just now.'],
    [new Error('network'), 'Something went wrong. Please try again.'],
    [{ response: {} }, 'Something went wrong. Please try again.'],
    [undefined, 'Something went wrong. Please try again.'],
  ])('on a failure shows the sentence and asks for a new challenge (%#)', async (failure, sentence) => {
    submitWaitlist.mockRejectedValue(failure);
    const props = page();
    const { result } = mount(props);
    act(() => result.current.turnstile.setToken('tok'));

    await submitted(result);

    expect(props.setError).toHaveBeenLastCalledWith(sentence);
    expect(result.current.turnstile).toMatchObject({ token: '', resetKey: 1 });
    expect(result.current.submitted).toBe(false);
    expect(props.setLoading).toHaveBeenLastCalledWith(false);
  });

  it.each([
    [{}, '', false],
    [{ loading: true }, 'tok', true],
    [{ error: 'Refused' }, '', true],
    [{ error: 'Refused' }, 'tok', false],
  ])('the button is held while a request is out, or refused and waiting (%j, token "%s")', (over, token, held) => {
    const { result } = mount(page(over));
    act(() => result.current.turnstile.setToken(token));

    expect(result.current.held).toBe(held);
  });
});
