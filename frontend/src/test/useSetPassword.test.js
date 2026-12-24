import { act, renderHook } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import useSetPassword from '../hooks/useSetPassword.js';
import { setPasswordForNewUser } from '../api/authApi.js';
import { pageSetters, submitHook } from './registerHookFixtures.js';

vi.mock('../api/authApi.js', () => ({ setPasswordForNewUser: vi.fn() }));

const page = (over = {}) => ({
  setupToken: 'setup',
  loading: false,
  ...pageSetters(),
  completeRegistration: vi.fn(),
  savingRef: { current: false },
  ...over,
});

function typed(password, confirm = password, props = page()) {
  const view = renderHook((p) => useSetPassword(p), { initialProps: props });
  act(() => {
    view.result.current.setPassword(password);
    view.result.current.setConfirmPassword(confirm);
  });
  return { ...view, props };
}

const met = (result) => result.current.checks.filter((c) => c.ok).map((c) => c.label);

describe('useSetPassword', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setPasswordForNewUser.mockResolvedValue({ accessToken: 'a' });
  });

  it('starts with both fields empty and no rule met', () => {
    const { result } = renderHook(() => useSetPassword(page()));

    expect(result.current).toMatchObject({ password: '', confirmPassword: '', allPassed: false });
    expect(met(result)).toEqual([]);
  });

  it.each([
    ['abcdefgh', ['At least 8 characters', 'One lowercase letter', 'Passwords match']],
    ['abcdefg', ['One lowercase letter', 'Passwords match']],
    ['A', ['One uppercase letter', 'Passwords match']],
    ['1', ['One number', 'Passwords match']],
    ['!', ['One special character', 'Passwords match']],
  ])('judges %s rule by rule', (password, labels) => {
    const { result } = typed(password);

    expect(met(result)).toEqual(labels);
  });

  it('refuses two entries that differ only in case', () => {
    const { result } = typed('Abcdef1!', 'abcdef1!');

    expect(met(result)).not.toContain('Passwords match');
    expect(result.current.allPassed).toBe(false);
  });

  it('signs the account in before it leaves the step', async () => {
    const { result, props } = typed('Abcdef1!');

    await submitHook(result);

    expect(props.completeRegistration.mock.invocationCallOrder[0])
      .toBeLessThan(props.setStep.mock.invocationCallOrder[0]);
  });

  it.each([
    ['lands', () => Promise.resolve({ accessToken: 'a' })],
    ['is refused', () => Promise.reject(new Error('no'))],
  ])('marks the save as in flight until it %s', async (_how, answer) => {
    const during = [];
    const { result, props } = typed('Abcdef1!');
    setPasswordForNewUser.mockImplementation(() => {
      during.push(props.savingRef.current);
      return answer();
    });

    await submitHook(result);

    expect(during).toEqual([true]);
    expect(props.savingRef.current).toBe(false);
  });

  it('does not count two different entries as matching', () => {
    const { result } = typed('Abcdef1!', 'Abcdef1?');

    expect(met(result)).not.toContain('Passwords match');
    expect(result.current.allPassed).toBe(false);
  });

  it('sends nothing until every rule passes, or while a request is out', async () => {
    const weak = typed('weak');
    await submitHook(weak.result);
    const busy = typed('Abcdef1!', 'Abcdef1!', page({ loading: true }));
    expect(busy.result.current.allPassed).toBe(true);
    await submitHook(busy.result);

    expect(setPasswordForNewUser).not.toHaveBeenCalled();
    expect(weak.props.setError).not.toHaveBeenCalled();
    expect(busy.props.setError).not.toHaveBeenCalled();
  });

  it('sets the password with the setup token, signs in and moves to the postcode', async () => {
    const { result, props } = typed('Abcdef1!');

    await submitHook(result);

    expect(props.setError.mock.calls).toEqual([['']]);
    expect(props.setLoading.mock.calls).toEqual([[true], [false]]);
    expect(setPasswordForNewUser).toHaveBeenCalledWith('setup', 'Abcdef1!');
    expect(props.completeRegistration).toHaveBeenCalledWith({ accessToken: 'a' });
    expect(props.setStep).toHaveBeenCalledWith('HOME');
  });

  it.each([
    [{ response: { data: { error: 'Too common' } } }, 'Too common'],
    [{ response: {} }, 'Failed to set password. Please try again.'],
    [{}, 'Failed to set password. Please try again.'],
    [undefined, 'Failed to set password. Please try again.'],
  ])('on a failure says why and stays (%#)', async (failure, sentence) => {
    setPasswordForNewUser.mockRejectedValue(failure);
    const { result, props } = typed('Abcdef1!');

    await submitHook(result);

    expect(props.setError.mock.calls).toEqual([[''], [sentence]]);
    expect(props.setStep).not.toHaveBeenCalled();
    expect(props.completeRegistration).not.toHaveBeenCalled();
    expect(props.setLoading).toHaveBeenLastCalledWith(false);
  });
});
