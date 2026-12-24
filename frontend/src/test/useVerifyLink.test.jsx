import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import useVerifyLink from '../hooks/useVerifyLink.js';
import { verifyEmail } from '../api/authApi.js';

vi.mock('../api/authApi.js', () => ({ verifyEmail: vi.fn() }));

const page = (over = {}) => ({
  verifyToken: 'tok', setStep: vi.fn(), setError: vi.fn(), setLoading: vi.fn(), ...over,
});
const mount = (props = page(), options = undefined) => renderHook((p) => useVerifyLink(p), {
  initialProps: props, ...options,
});

describe('useVerifyLink', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    verifyEmail.mockResolvedValue({ setupToken: 'setup', username: 'newuser' });
  });

  it('does nothing without a link', () => {
    const props = page({ verifyToken: null });
    const { result } = mount(props);

    expect(verifyEmail).not.toHaveBeenCalled();
    expect(props.setStep).not.toHaveBeenCalled();
    expect(result.current).toEqual({ setupToken: null, verifiedUsername: null });
  });

  it('verifies the link, keeps what came back and opens the password step', async () => {
    const props = page();
    const { result } = mount(props);

    await waitFor(() => expect(result.current.setupToken).toBe('setup'));

    expect(verifyEmail).toHaveBeenCalledWith('tok');
    expect(result.current.verifiedUsername).toBe('newuser');
    expect(props.setStep.mock.calls).toEqual([['VERIFY'], ['SET_PASSWORD']]);
    expect(props.setError.mock.calls).toEqual([[''], ['']]);
    expect(props.setLoading.mock.calls).toEqual([[true], [false]]);
  });

  it('carries on with nothing when the server sends nothing', async () => {
    verifyEmail.mockResolvedValue(undefined);
    const props = page();
    const { result } = mount(props);

    await waitFor(() => expect(props.setStep).toHaveBeenLastCalledWith('SET_PASSWORD'));

    expect(result.current).toEqual({ setupToken: null, verifiedUsername: null });
  });

  it('verifies once across re-renders that keep the same setters', async () => {
    const props = page();
    const { rerender } = mount(props);
    await waitFor(() => expect(props.setStep).toHaveBeenLastCalledWith('SET_PASSWORD'));

    rerender({ ...props });
    rerender({ ...props });

    expect(verifyEmail).toHaveBeenCalledTimes(1);
  });

  it.each(['setStep', 'setError', 'setLoading'])('lists %s as a dependency of the verify', async (setter) => {
    const props = page();
    const { rerender } = mount(props);
    await waitFor(() => expect(props.setStep).toHaveBeenLastCalledWith('SET_PASSWORD'));
    const next = vi.fn();

    await act(async () => { rerender({ ...props, [setter]: next }); });

    expect(next).toHaveBeenCalled();
  });

  it.each([
    [{ response: { data: { error: 'Expired.' } } }, 'Expired.'],
    [{ response: {} }, 'Verification failed. The link may be invalid or expired.'],
    [{}, 'Verification failed. The link may be invalid or expired.'],
    [undefined, 'Verification failed. The link may be invalid or expired.'],
  ])('on a refusal stays on the verify step and says why (%#)', async (failure, sentence) => {
    verifyEmail.mockRejectedValue(failure);
    const props = page();
    mount(props);

    await waitFor(() => expect(props.setLoading).toHaveBeenLastCalledWith(false));

    expect(props.setError).toHaveBeenLastCalledWith(sentence);
    expect(props.setStep.mock.calls).toEqual([['VERIFY']]);
  });

  it('ignores a duplicate verify refused after the first succeeded', async () => {
    verifyEmail
      .mockResolvedValueOnce({ setupToken: 'setup' })
      .mockRejectedValueOnce({ response: { data: { error: 'already used' } } });
    const props = page();
    const { result } = mount(props, { wrapper: React.StrictMode });

    await waitFor(() => expect(result.current.setupToken).toBe('setup'));
    await waitFor(() => expect(props.setLoading).toHaveBeenCalledTimes(3));

    expect(verifyEmail).toHaveBeenCalledTimes(2);
    // The refused duplicate leaves the page's busy flag alone: the password step may be using it.
    expect(props.setLoading.mock.calls).toEqual([[true], [true], [false]]);
    expect(props.setError).not.toHaveBeenCalledWith('already used');
  });

  describe('a second link', () => {
    const refused = { response: { data: { error: 'Spent.' } } };

    it('says why it was refused, even after the first link verified', async () => {
      const props = page();
      const { result, rerender } = mount(props);
      await waitFor(() => expect(result.current.setupToken).toBe('setup'));
      verifyEmail.mockRejectedValueOnce(refused);

      rerender({ ...props, verifyToken: 'other' });

      await waitFor(() => expect(props.setError).toHaveBeenLastCalledWith('Spent.'));
      expect(props.setLoading).toHaveBeenLastCalledWith(false);
    });

    it.each([
      ['succeeds', (answer) => answer.resolve({ setupToken: 'stale' })],
      ['fails', (answer) => answer.reject(refused)],
    ])('is the one that counts when the first answers late and %s', async (_how, settle) => {
      const answer = {};
      verifyEmail.mockReturnValueOnce(new Promise((resolve, reject) => Object.assign(answer, { resolve, reject })));
      verifyEmail.mockReturnValueOnce(new Promise(() => {}));
      const props = page();
      const { result, rerender } = mount(props);
      rerender({ ...props, verifyToken: 'other' });

      await act(async () => settle(answer));

      expect(result.current.setupToken).toBeNull();
      expect(props.setLoading).toHaveBeenLastCalledWith(true);
      expect(props.setError).toHaveBeenLastCalledWith('');
      expect(props.setStep).toHaveBeenLastCalledWith('VERIFY');
    });
  });

  describe('a link seen before', () => {
    const spent = { response: { data: { error: 'Spent.' } } };
    const paste = async (rerender, props, verifyToken) => {
      await act(async () => rerender({ ...props, verifyToken }));
    };

    it('shows its password step again after a dead link, without sending it twice', async () => {
      const props = page();
      const { result, rerender } = mount(props);
      await waitFor(() => expect(result.current.setupToken).toBe('setup'));
      verifyEmail.mockRejectedValueOnce(spent);
      await paste(rerender, props, 'dead');

      await paste(rerender, props, 'tok');

      expect(verifyEmail).toHaveBeenCalledTimes(2);
      expect(props.setStep).toHaveBeenLastCalledWith('SET_PASSWORD');
      expect(props.setError).toHaveBeenLastCalledWith('');
      expect(props.setLoading).toHaveBeenLastCalledWith(false);
    });

    it('keeps an answer that landed while another link was being asked about', async () => {
      let land;
      verifyEmail.mockReturnValueOnce(new Promise((resolve) => { land = resolve; })).mockRejectedValueOnce(spent);
      const props = page();
      const { result, rerender } = mount(props);
      await paste(rerender, props, 'dead');
      await act(async () => land({ setupToken: 'late', username: 'first' }));
      expect(result.current.setupToken).toBeNull();

      await paste(rerender, props, 'tok');

      expect(result.current).toEqual({ setupToken: 'late', verifiedUsername: 'first' });
      expect(props.setStep).toHaveBeenLastCalledWith('SET_PASSWORD');
      expect(verifyEmail).toHaveBeenCalledTimes(2);
    });

    it('leaves the password button held while the save is still in flight', async () => {
      const props = page({ savingRef: { current: false } });
      const { result, rerender } = mount(props);
      await waitFor(() => expect(result.current.setupToken).toBe('setup'));
      props.savingRef.current = true;
      props.setLoading.mockClear();
      verifyEmail.mockRejectedValueOnce(spent);
      await paste(rerender, props, 'dead');

      await paste(rerender, props, 'tok');

      expect(props.setStep).toHaveBeenLastCalledWith('SET_PASSWORD');
      expect(props.setLoading).toHaveBeenLastCalledWith(true);
    });
  });

  it.each([
    ['the link is taken away', ({ rerender, props }) => rerender({ ...props, verifyToken: null })],
    ['the page unmounts', ({ unmount }) => unmount()],
  ])('ignores an answer that arrives after %s', async (_when, leave) => {
    let land;
    verifyEmail.mockReturnValueOnce(new Promise((resolve) => { land = resolve; }));
    const props = page();
    const hook = mount(props);
    await act(async () => leave({ ...hook, props }));

    await act(async () => land({ setupToken: 'late' }));

    expect(props.setStep.mock.calls).toEqual([['VERIFY']]);
  });
});
