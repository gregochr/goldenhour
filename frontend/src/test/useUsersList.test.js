import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { getUsers } from '../api/userApi.js';
import useUsersList from '../hooks/useUsersList.js';
import { deferred, fixtureUsers } from './userViewKit.jsx';

vi.mock('../api/userApi.js', () => ({ getUsers: vi.fn() }));

const users = fixtureUsers();

beforeEach(() => {
  getUsers.mockReset();
});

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
