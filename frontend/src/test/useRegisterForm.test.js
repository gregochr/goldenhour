import { act, renderHook } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import useRegisterForm from '../hooks/useRegisterForm.js';
import { register } from '../api/authApi.js';

vi.mock('../api/authApi.js', () => ({ register: vi.fn() }));

const page = (over = {}) => ({
  email: 'a@b.co',
  error: '',
  loading: false,
  inviteToken: null,
  setStep: vi.fn(),
  setError: vi.fn(),
  setLoading: vi.fn(),
  openWaitlist: vi.fn(),
  ...over,
});

/** The hook with a form that passes every check, and the page props it was given. */
function filled(over = {}) {
  const props = page(over);
  const view = renderHook((p) => useRegisterForm(p), { initialProps: props });
  act(() => {
    view.result.current.setUsername('alice');
    view.result.current.setTermsAccepted(true);
    view.result.current.turnstile.setToken('tok');
  });
  return { ...view, props };
}

const submit = async (result) => {
  const event = { preventDefault: vi.fn() };
  await act(() => result.current.submit(event));
  expect(event.preventDefault).toHaveBeenCalled();
};

describe('useRegisterForm', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    register.mockResolvedValue({});
  });

  it('starts empty, with both ticks off', () => {
    const { result } = renderHook(() => useRegisterForm(page()));

    expect(result.current).toMatchObject({
      username: '', marketingOptIn: false, termsAccepted: false, usernameValid: false, held: false,
    });
  });

  it.each([
    ['ab', false],
    ['abc', true],
    ['a'.repeat(30), true],
    ['a'.repeat(31), false],
    ['has space', false],
    ['ok_na-me1', true],
    ['!abc', false],
    ['abc!', false],
  ])('judges the username %s', (username, valid) => {
    const { result } = renderHook(() => useRegisterForm(page()));
    act(() => result.current.setUsername(username));

    expect(result.current.usernameValid).toBe(valid);
  });

  it.each([
    ['a@b.co', true], ['ab@cd.ef', true], ['a@b', false], ['a b@c.co', false], ['@b.co', false], ['a@b.co x', false], [' a@b.co', false],
  ])('judges the address %s', (email, valid) => {
    const { result } = renderHook(() => useRegisterForm(page({ email })));

    expect(result.current.emailValid).toBe(valid);
  });

  it.each([
    [{ email: 'nope' }, () => {}, 'Please enter a valid email address.'],
    [{}, (form) => form.setUsername('x'), 'Username must be 3-30 characters: letters, numbers, hyphens, or underscores.'],
    [{}, (form) => form.turnstile.setToken(''), 'Please complete the verification challenge.'],
  ])('refuses with a sentence and sends nothing (%#)', async (over, spoil, sentence) => {
    const { result, props } = filled(over);
    act(() => spoil(result.current));

    await submit(result);

    expect(props.setError.mock.calls).toEqual([[sentence]]);
    expect(register).not.toHaveBeenCalled();
  });

  it('sends everything it holds and moves to check-email', async () => {
    const { result, props } = filled({ inviteToken: 'inv' });
    act(() => result.current.setMarketingOptIn(true));

    await submit(result);

    expect(register).toHaveBeenCalledWith('alice', 'a@b.co', 'tok', true, true, 'inv');
    expect(props.setError.mock.calls).toEqual([['']]);
    expect(props.setStep).toHaveBeenCalledWith('CHECK_EMAIL');
    expect(props.setLoading.mock.calls).toEqual([[true], [false]]);
  });

  it('a full early access opens the waitlist with the address and keeps the token', async () => {
    register.mockRejectedValue({ response: { status: 403 } });
    const { result, props } = filled();

    await submit(result);

    expect(props.openWaitlist).toHaveBeenCalledWith('a@b.co');
    expect(result.current.turnstile.resetKey).toBe(0);
    expect(props.setStep).not.toHaveBeenCalled();
  });

  it.each([
    [{ response: { status: 400, data: { error: 'Taken' } } }, 'Taken'],
    [{ response: {} }, 'Registration failed. Please try again.'],
    [new Error('network'), 'Registration failed. Please try again.'],
    [undefined, 'Registration failed. Please try again.'],
  ])('any other failure shows a sentence and asks for a new challenge (%#)', async (failure, sentence) => {
    register.mockRejectedValue(failure);
    const { result, props } = filled();

    await submit(result);

    expect(props.setError).toHaveBeenLastCalledWith(sentence);
    expect(result.current.turnstile).toMatchObject({ token: '', resetKey: 1 });
    expect(props.openWaitlist).not.toHaveBeenCalled();
  });

  it.each([
    [{ loading: true }, 'tok', true],
    [{ error: 'Refused' }, '', true],
    [{ error: 'Refused' }, 'tok', false],
    [{}, '', false],
  ])('is held while a request is out, or refused and waiting (%j, token "%s")', async (over, token, held) => {
    const { result, props } = filled(over);
    act(() => result.current.turnstile.setToken(token));
    expect(result.current.held).toBe(held);

    if (held) {
      await submit(result);
      expect(props.setError).not.toHaveBeenCalled();
      expect(register).not.toHaveBeenCalled();
    }
  });

  // The edges of the address check, kept as they were when the pattern was made to run in linear time.
  it.each([
    ['a@b.c', true],
    ['a@b..c', true],
    ['a@.b.c', true],
    ['a@b.c.d', true],
    ['a@b', false],
    ['a@.b', false],
    ['a@b.', false],
    ['a@@b.c', false],
    ['a b@c.d', false],
    ['@b.c', false],
  ])('keeps its answer for %s', (email, valid) => {
    const { result } = renderHook(() => useRegisterForm(page({ email })));

    expect(result.current.emailValid).toBe(valid);
  });
});
