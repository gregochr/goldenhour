import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { getUsers } from '../api/userApi.js';
import useUsersList from '../hooks/useUsersList.js';
import { shareWhileOut, forgetSharedWrites } from '../api/sharedWrites.js';
import { deferred, fixtureUsers } from './userViewKit.jsx';

vi.mock('../api/userApi.js', () => ({ getUsers: vi.fn() }));

const users = fixtureUsers();

beforeEach(() => {
  getUsers.mockReset();
  forgetSharedWrites();
});

const fewer = users.slice(1);

/** A write sent before the screen was opened, still out. */
function writeStillOut(key) {
  const write = deferred();
  void shareWhileOut(key, () => write.promise);
  return write;
}

describe('useUsersList', () => {
  it('reads once on mount and keeps the list when a refresh fails', async () => {
    getUsers.mockResolvedValue(users);
    const { result } = renderHook(() => useUsersList());
    expect(result.current).toMatchObject({ users: [], loading: true, loadError: '' });

    await act(async () => {});
    getUsers.mockRejectedValue(new Error('down'));
    await act(() => result.current.refreshUsers());

    expect(result.current).toMatchObject({ users, loading: false, loadError: '' });
    expect(getUsers).toHaveBeenCalledTimes(2);
  });

  it('keeps the newer list when an older read answers after it', async () => {
    const older = deferred();
    getUsers.mockReturnValueOnce(older.promise).mockResolvedValue(fewer);
    const { result } = renderHook(() => useUsersList());
    await act(() => result.current.refreshUsers());

    await act(async () => older.resolve(users));

    expect(result.current).toMatchObject({ users: fewer, loading: false });
  });

  it('does not report a first read that fails after a later one has shown the list', async () => {
    const older = deferred();
    getUsers.mockReturnValueOnce(older.promise).mockResolvedValue(users);
    const { result } = renderHook(() => useUsersList());
    await act(() => result.current.refreshUsers());

    await act(async () => older.reject(new Error('down')));

    expect(result.current).toMatchObject({ users, loadError: '' });
  });

  it('reads again when a delete sent earlier lands, and the first read cannot undo it', async () => {
    const write = writeStillOut('delete:1');
    const first = deferred();
    getUsers.mockReturnValueOnce(first.promise).mockResolvedValue(fewer);
    const { result } = renderHook(() => useUsersList());

    await act(async () => write.resolve({}));
    await act(async () => first.resolve(users));

    expect(result.current.users).toEqual(fewer);
  });

  it('reads once only when what is still out changes no list', async () => {
    const write = writeStillOut('reset:1');
    getUsers.mockResolvedValue(users);
    renderHook(() => useUsersList());

    await act(async () => write.resolve({}));

    expect(getUsers).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['list', (load) => load.resolve(users)],
    ['failure', (load) => load.reject(new Error('down'))],
  ])('ignores a first %s that arrives after the screen is left', async (_name, answer) => {
    const load = deferred();
    getUsers.mockReturnValue(load.promise);
    const { result, unmount } = renderHook(() => useUsersList());
    unmount();

    await act(async () => answer(load));

    expect(result.current).toMatchObject({ users: [], loading: true, loadError: '' });
  });
});
