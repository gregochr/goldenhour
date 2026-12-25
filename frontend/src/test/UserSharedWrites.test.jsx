/**
 * The writes of the admin Users screen that must not go out twice, driven through the real `userApi` with only the
 * HTTP client mocked: a request still out is shared with a second press, from a reopened panel or a screen left and
 * come back to, and a list left stale by it is read again.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import apiClient from '../api/axiosClient.js';
import UserManagementView from '../components/UserManagementView.jsx';
import { createUser, resetUserPassword } from '../api/userApi.js';
import { forgetSharedWrites } from '../api/sharedWrites.js';
import { useIsMobile } from '../hooks/useIsMobile.js';
import { useIsSplitLayout } from '../hooks/useIsSplitLayout.js';
import {
  POLICY, SECRET, makeState, fixtureUsers, rowFor, deferred, refusal, openAdd, fillAdd, pressCreate, confirm,
} from './userViewKit.jsx';

vi.mock('../api/axiosClient.js', () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: vi.fn() }));
vi.mock('../hooks/useIsSplitLayout.js', () => ({ useIsSplitLayout: vi.fn() }));

let users;

beforeEach(() => {
  vi.clearAllMocks();
  forgetSharedWrites();
  window.location.hash = '';
  useIsMobile.mockReturnValue(false);
  useIsSplitLayout.mockReturnValue(false);
  users = fixtureUsers();
  apiClient.get.mockImplementation(async (url) => {
    if (url === '/api/users') return { data: users };
    return { data: url.endsWith('/sub-regions') ? makeState() : POLICY };
  });
});

async function showScreen() {
  const view = render(<UserManagementView />);
  await screen.findByTestId('users');
  return view;
}

async function open(username) {
  fireEvent.click(rowFor(username));
  await screen.findByTestId('user-reader-panel');
}

/** To another reader and back: the same reader, in a panel made again. */
async function reopen(username) {
  await open('bea.holy');
  await open(username);
}

async function addJane() {
  openAdd();
  fillAdd();
  pressCreate();
}

const resetAnna = () => confirm('reset-password-1', 'Reset password');
const deleteAnna = () => confirm('delete-user-1', 'Delete account');

describe('a second press while the first request is out', () => {
  it('sends one reset, and shows its password once', async () => {
    const put = deferred();
    apiClient.put.mockReturnValue(put.promise);
    await showScreen();
    await open('anna_r');
    await resetAnna();
    await reopen('anna_r');
    await resetAnna();

    await act(async () => put.resolve({ data: { temporaryPassword: SECRET } }));

    expect(apiClient.put).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('close-temp-password-modal'));
    expect(screen.queryByTestId('temp-password-modal')).toBeNull();
  });

  it('sends one delete from a panel reopened', async () => {
    apiClient.delete.mockReturnValue(deferred().promise);
    await showScreen();
    await open('anna_r');
    await deleteAnna();
    await reopen('anna_r');
    await deleteAnna();

    expect(apiClient.delete).toHaveBeenCalledTimes(1);
  });

  it('sends one delete after leaving the screen and coming back', async () => {
    apiClient.delete.mockReturnValue(deferred().promise);
    const view = await showScreen();
    await open('anna_r');
    await deleteAnna();
    view.unmount();
    await showScreen();
    await screen.findByTestId('user-reader-panel');
    await deleteAnna();

    expect(apiClient.delete).toHaveBeenCalledTimes(1);
  });

  it('sends one add for the same form filled in again', async () => {
    apiClient.post.mockReturnValue(deferred().promise);
    await showScreen();
    await addJane();
    fireEvent.click(screen.getByRole('button', { name: /^Close / }));
    await addJane();

    expect(apiClient.post).toHaveBeenCalledTimes(1);
  });
});

describe('once a request has been answered', () => {
  const jane = { username: 'jane', password: SECRET, email: 'jane@example.com', role: 'PRO_USER' };

  it.each([
    ['answered', () => Promise.resolve({ data: {} })],
    ['refused', () => Promise.reject(refusal('No'))],
  ])('sends the next one again when the last was %s', async (_name, answer) => {
    apiClient.post.mockImplementation(answer);

    await createUser(jane).catch(() => {});
    await createUser(jane).catch(() => {});

    expect(apiClient.post).toHaveBeenCalledTimes(2);
  });

  it('forgets what was out at sign-out', () => {
    apiClient.put.mockReturnValue(deferred().promise);
    void resetUserPassword(1);

    forgetSharedWrites();
    void resetUserPassword(1);

    expect(apiClient.put).toHaveBeenCalledTimes(2);
  });
});

describe('an answer to a request forgotten at sign-out', () => {
  it('leaves the newer request shared', async () => {
    const old = deferred();
    apiClient.put.mockReturnValueOnce(old.promise).mockReturnValue(deferred().promise);
    const first = resetUserPassword(1);
    forgetSharedWrites();
    void resetUserPassword(1);

    old.resolve({ data: {} });
    await first;
    void resetUserPassword(1);

    expect(apiClient.put).toHaveBeenCalledTimes(2);
  });
});

describe('a screen come back to while a write is out', () => {
  it('reads the list again when the delete lands, and drops the deleted reader', async () => {
    const del = deferred();
    apiClient.delete.mockReturnValue(del.promise);
    const view = await showScreen();
    await open('anna_r');
    await deleteAnna();
    view.unmount();
    await showScreen();
    await screen.findByTestId('user-reader-panel');
    users = users.filter((u) => u.id !== 1);

    await act(async () => del.resolve({ data: {} }));

    expect(screen.queryByTestId('user-reader-panel')).toBeNull();
    expect(screen.queryByTestId('users-row-1')).toBeNull();
    expect(window.location.hash).toBe('#manage/users');
  });

  it('reads the list again when the add lands', async () => {
    const post = deferred();
    apiClient.post.mockReturnValue(post.promise);
    const view = await showScreen();
    await addJane();
    view.unmount();
    await showScreen();
    users = [...users, { ...users[0], id: 8, username: 'jane' }];

    await act(async () => post.resolve({ data: { id: 8 } }));

    expect(screen.getByTestId('users-row-8')).toBeInTheDocument();
  });
});
