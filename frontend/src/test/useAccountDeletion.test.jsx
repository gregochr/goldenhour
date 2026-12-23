import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import useAccountDeletion from '../hooks/useAccountDeletion.js';
import { deleteAccount } from '../api/accountApi.js';

vi.mock('../api/accountApi.js', () => ({ deleteAccount: vi.fn() }));

beforeEach(() => { deleteAccount.mockReset(); });

const draw = () => {
  const setFocusRequest = vi.fn();
  const onSignOut = vi.fn();
  const view = renderHook(() => useAccountDeletion({ setFocusRequest, onSignOut }));
  return { ...view, setFocusRequest, onSignOut };
};
const submit = () => ({ preventDefault: vi.fn() });
const refusal = (status, error) => ({ response: { status, data: error ? { error } : '' } });
const type = (result, value) => act(() => { result.current.setDeletePassword(value); });
const send = (result, event = submit()) => act(async () => { await result.current.handleDelete(event); });

describe('useAccountDeletion', () => {
  it('starts collapsed and idle, with three distinct ids', () => {
    const { result } = draw();
    expect(result.current).toMatchObject({
      deleteOpen: false, deletePassword: '', deleting: false, deleteError: null,
    });
    const { deleteHeadingId, deleteSentenceId, deleteErrorId } = result.current;
    expect(new Set([deleteHeadingId, deleteSentenceId, deleteErrorId]).size).toBe(3);
  });

  it('opens the region and sends the reader to the password field', () => {
    const { result, setFocusRequest } = draw();
    act(() => { result.current.openDelete(); });
    expect(result.current.deleteOpen).toBe(true);
    expect(setFocusRequest).toHaveBeenCalledTimes(1);
    expect(setFocusRequest.mock.calls[0][0]).toHaveLength(1);
    expect(setFocusRequest.mock.calls[0][0][0]).toBe(result.current.deletePasswordRef);
  });

  it('cancels: collapses, drops the password and the refusal, and returns the reader to the opener', async () => {
    deleteAccount.mockRejectedValue(refusal(403));
    const { result, setFocusRequest } = draw();
    act(() => { result.current.openDelete(); });
    type(result, 'pw');
    await send(result);
    expect(result.current.deleteError).not.toBeNull();

    act(() => { result.current.cancelDelete(); });

    expect(result.current).toMatchObject({ deleteOpen: false, deletePassword: '', deleteError: null });
    expect(setFocusRequest.mock.lastCall[0]).toHaveLength(1);
    expect(setFocusRequest.mock.lastCall[0][0]).toBe(result.current.deleteOpenerRef);
  });

  it('sends nothing without a password, and stops the form posting either way', async () => {
    const { result } = draw();
    const event = submit();
    await send(result, event);
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(deleteAccount).not.toHaveBeenCalled();
  });

  it('refuses a second send and a cancel while one is out', async () => {
    deleteAccount.mockReturnValue(new Promise(() => {}));
    const { result, setFocusRequest } = draw();
    act(() => { result.current.openDelete(); });
    type(result, 'pw');
    act(() => { result.current.handleDelete(submit()); });
    expect(result.current.deleting).toBe(true);

    act(() => { result.current.handleDelete(submit()); });
    act(() => { result.current.cancelDelete(); });

    expect(deleteAccount).toHaveBeenCalledExactlyOnceWith('pw');
    expect(result.current.deleteOpen).toBe(true);
    expect(setFocusRequest).toHaveBeenCalledTimes(1);
  });

  it('signs out on success and stays busy, so nothing can be sent in the gap', async () => {
    deleteAccount.mockResolvedValue(undefined);
    const { result, onSignOut } = draw();
    type(result, 'pw');
    const event = submit();
    await send(result, event);
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(onSignOut).toHaveBeenCalledTimes(1);
    expect(result.current).toMatchObject({ deleting: true, deleteError: null });
  });

  it('sends the password exactly as typed, spaces and all', async () => {
    deleteAccount.mockResolvedValue(undefined);
    const { result } = draw();
    type(result, '  pw  ');
    await send(result);
    expect(deleteAccount).toHaveBeenCalledExactlyOnceWith('  pw  ');
  });

  it('signs out on a 401 without a refusal line', async () => {
    deleteAccount.mockRejectedValue(refusal(401));
    const { result, onSignOut } = draw();
    type(result, 'pw');
    await send(result);
    expect(onSignOut).toHaveBeenCalledTimes(1);
    expect(result.current.deleteError).toBeNull();
    expect(result.current.deleting).toBe(true);
  });

  it.each([
    [403, 'Password is incorrect', true],
    [409, 'Admin accounts are deleted by another admin', false],
    [429, 'Too many attempts. Please wait a few minutes and try again.', false],
    [500, 'Couldn’t delete your account. Try again.', false],
  ])('on a %s shows “%s” and is ready again', async (status, text, passwordRefused) => {
    deleteAccount.mockRejectedValue(refusal(status));
    const { result, onSignOut } = draw();
    type(result, 'pw');
    const event = submit();
    await send(result, event);
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(result.current.deleteError).toEqual({ text, passwordRefused });
    expect(result.current.deleting).toBe(false);
    expect(onSignOut).not.toHaveBeenCalled();
  });

  it('prefers the server’s own sentence on a listed refusal', async () => {
    deleteAccount.mockRejectedValue(refusal(409, 'Ask another admin'));
    const { result } = draw();
    type(result, 'pw');
    await send(result);
    expect(result.current.deleteError.text).toBe('Ask another admin');
  });

  it('manages without an onSignOut', async () => {
    deleteAccount.mockResolvedValue(undefined);
    const { result } = renderHook(() => useAccountDeletion({ setFocusRequest: vi.fn() }));
    type(result, 'pw');
    await send(result);
    deleteAccount.mockRejectedValue(refusal(401));
    const second = renderHook(() => useAccountDeletion({ setFocusRequest: vi.fn() }));
    type(second.result, 'pw');
    await send(second.result);
    expect(second.result.current.deleteError).toBeNull();
  });
});
