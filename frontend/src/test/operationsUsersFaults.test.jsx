/**
 * Faults fixed on Operations → Users: a confirmation that Escape did not close, refusals nobody was told of or that a
 * screen reader did not hear, focus lost with the button that held it, a failed list with no Retry and a slow read
 * over a newer number.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import {
  getUsers, getUserSubRegions, createUser, resetUserPassword, updateUserEmail, updateUserRole, updateUserEnabled, optOutUserMarketing,
  deleteUser, resendVerification, clearUserSubRegionLock, saveUserSubRegions,
} from '../api/userApi.js';
import { getSubRegionPolicy, saveSubRegionPolicy } from '../api/subRegionPolicyApi.js';
import UserManagementView from '../components/UserManagementView.jsx';
import LiteLimitButton from '../components/users/LiteLimitButton.jsx';
import ConfirmDialog from '../components/shared/ConfirmDialog.jsx';
import { useIsMobile } from '../hooks/useIsMobile.js';
import { useIsSplitLayout } from '../hooks/useIsSplitLayout.js';
import { AuthProvider, useAuth } from '../context/AuthContext.jsx';
import { beginUserWrite, forgetUserRefusals, keepUserRefusal, userRefusals } from '../utils/userRefusals.js';
import { forgetSharedWrites, shareWhileOut } from '../api/sharedWrites.js';
import {
  POLICY, makeUser, makeState, deferred, refusal, renderList, openReader, openAdd, fillAdd, pressCreate, confirm,
} from './userViewKit.jsx';

vi.mock('../api/userApi.js', async () => (await import('./userApiMock.js')).userApiMock());
vi.mock('../api/subRegionPolicyApi.js', async () => (await import('./userApiMock.js')).policyApiMock());
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: vi.fn() }));
vi.mock('../hooks/useIsSplitLayout.js', () => ({ useIsSplitLayout: vi.fn() }));

const settle = () => act(async () => {});
const press = async (testId) => { fireEvent.click(await screen.findByTestId(testId)); };
const notices = () => screen.queryAllByTestId('users-notice').map((node) => node.textContent);
const LOCKED = makeState({ status: 'LOCKED', nextChangeOn: '2026-11-14' });
/** The start of the key each shared write goes under. */
const KEYS = new Map([
  [updateUserEnabled, 'enabled:'], [optOutUserMarketing, 'optOut:'], [clearUserSubRegionLock, 'lock:'],
]);

beforeEach(() => {
  vi.clearAllMocks();
  forgetUserRefusals();
  forgetSharedWrites();
  window.location.hash = '';
  useIsMobile.mockReturnValue(false);
  useIsSplitLayout.mockReturnValue(false);
  getSubRegionPolicy.mockResolvedValue(POLICY);
  getUserSubRegions.mockResolvedValue(makeState());
});

async function onReader(user = {}, state = makeState()) {
  await renderList([makeUser(user)]);
  await openReader(user.username ?? 'tom_h', state);
  await settle();
}

/** Leaves the Users screen with the write still out, then has the server refuse it. */
async function leaveThenRefuse(out) {
  cleanup();
  await act(async () => { out.reject(refusal('Not now')); });
}

/** Every write of the screen: how it is sent, and what a refusal that nobody saw says on return. */
const WRITES = [
  ['reset', {}, makeState(), resetUserPassword, () => confirm('reset-password-1', 'Reset password'), "Couldn't reset tom_h: Not now"],
  ['disable', {}, makeState(), updateUserEnabled, () => confirm('disable-user-1', 'Disable'), "Couldn't disable tom_h: Not now"],
  ['enable', { enabled: false }, makeState(), updateUserEnabled, () => press('enable-user-1'), "Couldn't enable tom_h: Not now"],
  ['opt out', { marketingEmailOptIn: true }, makeState(), optOutUserMarketing, () => confirm('marketing-opt-out-1', 'Opt out'), "Couldn't opt out tom_h: Not now"],
  ['delete', {}, makeState(), deleteUser, () => confirm('delete-user-1', 'Delete account'), "Couldn't delete tom_h: Not now"],
  ['clear lock', {}, LOCKED, clearUserSubRegionLock, () => confirm('clear-lock', 'Clear lock'), "Couldn't clear the lock of tom_h: Not now"],
  ['resend', { enabled: false, awaitingVerification: true }, makeState(), resendVerification, () => press('resend-verify-1'), "Couldn't resend to tom_h: Not now"],
];

describe('a refusal that answers after the Users screen was left', () => {
  it.each(WRITES)('is told on return, announced, for %s', async (...[, user, state, api, send, told]) => {
    await onReader(user, state);
    const out = deferred();
    api.mockReturnValueOnce(out.promise);
    await send();
    await leaveThenRefuse(out);

    await renderList([makeUser(user)]);

    expect(notices()).toEqual([told]);
    expect(screen.getByRole('alert')).toContainElement(screen.getByTestId('users-notice'));
  });

  it('is told once for each account refused the same act', async () => {
    const two = [makeUser(), makeUser({ id: 2, username: 'bea' })];
    const outs = [deferred(), deferred()];
    updateUserEnabled.mockReturnValueOnce(outs[0].promise).mockReturnValueOnce(outs[1].promise);
    await renderList(two);
    await openReader('tom_h');
    await confirm('disable-user-1', 'Disable');
    await openReader('bea');
    await confirm('disable-user-2', 'Disable');
    cleanup();
    await act(async () => outs.forEach((out) => out.reject(refusal('Not now'))));

    await renderList(two);

    expect(notices()).toEqual(["Couldn't disable tom_h: Not now", "Couldn't disable bea: Not now"]);
  });

  it('is told on a Users screen that was already back when it answered, and goes when the act is tried again', async () => {
    await onReader();
    const out = deferred();
    updateUserEnabled.mockReturnValueOnce(out.promise).mockReturnValue(deferred().promise);
    await confirm('disable-user-1', 'Disable');
    cleanup();
    await onReader();
    await act(async () => { out.reject(refusal('Not now')); });
    expect(notices()).toEqual(["Couldn't disable tom_h: Not now"]);

    await confirm('disable-user-1', 'Disable');

    expect(notices()).toEqual([]);
  });

  it('is told for an added account', async () => {
    await renderList([makeUser()]);
    const out = deferred();
    createUser.mockReturnValueOnce(out.promise);
    openAdd();
    fillAdd();
    pressCreate();
    await leaveThenRefuse(out);

    await renderList([makeUser()]);

    expect(notices()).toEqual(["Couldn't add jane: Not now"]);
  });

  it('is told for a saved email', async () => {
    await onReader();
    const out = deferred();
    updateUserEmail.mockReturnValueOnce(out.promise);
    fireEvent.click(screen.getByTestId('edit-user-1'));
    fireEvent.change(screen.getByTestId('edit-email-1'), { target: { value: 'new@example.com' } });
    fireEvent.click(screen.getByTestId('save-edit-1'));
    await leaveThenRefuse(out);

    await renderList([makeUser()]);

    expect(notices()).toHaveLength(1);
    expect(notices()[0]).toContain('tom_h');
  });

  it('is told for changed picks', async () => {
    await onReader();
    const out = deferred();
    saveUserSubRegions.mockReturnValueOnce(out.promise);
    fireEvent.click(screen.getByRole('button', { name: /^Change/ }));
    fireEvent.click(screen.getByTestId('save-picks'));
    await leaveThenRefuse(out);

    await renderList([makeUser()]);

    expect(notices()).toHaveLength(1);
    expect(notices()[0]).toContain('tom_h');
  });

  it('is told for the Lite limit, saved from a dialog since closed', async () => {
    await renderList([makeUser()]);
    const out = deferred();
    saveSubRegionPolicy.mockReturnValueOnce(out.promise);
    fireEvent.click(screen.getByTestId('lite-limit-btn'));
    fireEvent.change(await screen.findByLabelText('Picks per Lite reader'), { target: { value: '5' } });
    await settle();
    fireEvent.click(screen.getByRole('button', { name: /^Save/ }));
    fireEvent.click(screen.getByTestId('lite-limit-close'));

    await act(async () => { out.reject(refusal('Not now')); });

    expect(notices()).toEqual(["Couldn't save the Lite limit: Not now"]);
  });

  it('is dropped at sign-out, along with one still to answer', async () => {
    await onReader();
    const kept = deferred();
    const out = deferred();
    updateUserEnabled.mockReturnValueOnce(kept.promise);
    deleteUser.mockReturnValueOnce(out.promise);
    await confirm('disable-user-1', 'Disable');
    await confirm('delete-user-1', 'Delete account');
    await leaveThenRefuse(kept);
    expect(userRefusals()).toHaveLength(1);

    function Out() {
      const { logout } = useAuth();
      return <button type="button" onClick={logout}>out</button>;
    }
    render(<AuthProvider><Out /></AuthProvider>);
    await act(async () => { fireEvent.click(screen.getByText('out')); });
    await act(async () => { out.reject(refusal('Not now')); });

    expect(userRefusals()).toEqual([]);
  });
});

describe('a kept refusal that is out of date', () => {
  const kept = () => userRefusals().map((one) => one.key);
  const keep = (key) => keepUserRefusal(beginUserWrite(key), 'Not now');
  const never = () => deferred().promise;

  it.each([
    ['edit-email:1', async () => {
      await onReader();
      updateUserEmail.mockReturnValue(never());
      fireEvent.click(screen.getByTestId('edit-user-1'));
      fireEvent.change(screen.getByTestId('edit-email-1'), { target: { value: 'new@example.com' } });
      fireEvent.click(screen.getByTestId('save-edit-1'));
    }],
    ['picks:1', async () => {
      await onReader();
      saveUserSubRegions.mockReturnValue(never());
      fireEvent.click(screen.getByRole('button', { name: /^Change/ }));
      fireEvent.click(screen.getByTestId('save-picks'));
    }],
    ['add:jane', async () => {
      await renderList([makeUser()]);
      createUser.mockReturnValue(never());
      openAdd();
      fillAdd();
      pressCreate();
    }],
    ['limit', async () => {
      await renderList([makeUser()]);
      saveSubRegionPolicy.mockReturnValue(never());
      fireEvent.click(screen.getByTestId('lite-limit-btn'));
      fireEvent.change(await screen.findByLabelText('Picks per Lite reader'), { target: { value: '5' } });
      await settle();
      fireEvent.click(screen.getByRole('button', { name: /^Save/ }));
    }],
  ])('goes when %s is sent again', async (key, send) => {
    keep(key);
    keep('disable:2');
    await send();
    expect(kept()).toEqual(['disable:2']);
  });

  it.each([
    ['an enable, once a disable is sent', {}, updateUserEnabled, () => confirm('disable-user-1', 'Disable'), 'enabled:1'],
    ['a disable, once an enable is sent', { enabled: false }, updateUserEnabled, () => press('enable-user-1'), 'enabled:1'],
    ['anything about an account, once it is deleted', {}, deleteUser, () => confirm('delete-user-1', 'Delete account'), 'optOut:1'],
  ])('goes: %s', async (_, user, api, send, key) => {
    await onReader(user);
    api.mockResolvedValue({});
    keep(key);
    await send();
    await settle();
    expect(kept()).toEqual([]);
  });

  it('is not replaced by the refusal of an older try', async () => {
    await renderList([makeUser()]);
    const slow = deferred();
    saveSubRegionPolicy.mockReturnValueOnce(slow.promise).mockResolvedValue({ ...POLICY, liteLimit: 6 });
    const save = async (value) => {
      fireEvent.click(screen.getByTestId('lite-limit-btn'));
      fireEvent.change(await screen.findByLabelText('Picks per Lite reader'), { target: { value } });
      await settle();
      fireEvent.click(screen.getByRole('button', { name: /^Save/ }));
      await settle();
      fireEvent.click(screen.getByTestId('lite-limit-close'));
    };
    await save('5');
    await save('6');

    await act(async () => { slow.reject(refusal('Not now')); });

    expect(notices()).toEqual([]);
  });
});

describe('a refusal in the panel', () => {
  it('is announced', async () => {
    await onReader({ enabled: false });
    updateUserEnabled.mockRejectedValueOnce(refusal('Not now'));
    await press('enable-user-1');
    await settle();
    expect(screen.getByRole('alert')).toContainElement(screen.getByTestId('panel-action-error'));
  });

  it('is announced for changed picks', async () => {
    await onReader();
    saveUserSubRegions.mockRejectedValueOnce(refusal('Not now'));
    fireEvent.click(screen.getByRole('button', { name: /^Change/ }));
    fireEvent.click(screen.getByTestId('save-picks'));
    await settle();
    expect(screen.getByRole('alert')).toContainElement(screen.getByTestId('change-picks-error'));
  });
});

describe('focus, when the button that held it goes', () => {
  it.each([
    {
      name: 'Opt out', user: { marketingEmailOptIn: true }, state: makeState(), api: optOutUserMarketing,
      button: 'marketing-opt-out-1', after: makeUser(), stateAfter: makeState(),
    },
    {
      name: 'Clear lock', user: {}, state: LOCKED, api: clearUserSubRegionLock,
      button: 'clear-lock', after: makeUser(), stateAfter: makeState(),
    },
  ])('goes to the panel title after $name', async ({ name, user, state, api, button, after, stateAfter }) => {
    await onReader(user, state);
    api.mockResolvedValue({});
    getUsers.mockResolvedValue([after]);
    getUserSubRegions.mockResolvedValue(stateAfter);
    screen.getByTestId(button).focus();

    await confirm(button, name);
    await settle();

    expect(screen.queryByTestId(button)).toBeNull();
    const title = screen.getByTestId('user-reader-panel').querySelector('[data-panel-title]');
    expect(document.activeElement).toBe(title);
  });
});

describe('the list that could not load', () => {
  const failed = async () => {
    getUsers.mockRejectedValueOnce(new Error('down'));
    render(<UserManagementView />);
    await settle();
    return screen.getByRole('button', { name: 'Retry' });
  };

  it('is read again by Retry, with focus moved to the search when the error goes', async () => {
    const retry = await failed();
    getUsers.mockResolvedValue([makeUser()]);
    retry.focus();
    fireEvent.click(retry);
    fireEvent.click(retry);
    await settle();

    expect(getUsers).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId('users-load-error')).toBeNull();
    expect(screen.getByTestId('users')).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByRole('searchbox'));
  });

  it('keeps its Retry when the read fails again', async () => {
    const retry = await failed();
    getUsers.mockRejectedValueOnce(new Error('down'));
    fireEvent.click(retry);
    await settle();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });
});

describe('a change still out when the panel or the screen is come back to', () => {
  it.each([
    ['disable', () => confirm('disable-user-1', 'Disable'), updateUserEnabled, {}],
    ['opt out', () => confirm('marketing-opt-out-1', 'Opt out'), optOutUserMarketing, { marketingEmailOptIn: true }],
    ['lock clear', () => confirm('clear-lock', 'Clear lock'), clearUserSubRegionLock, {}],
  ])('has the list read again once a %s lands', async (_, send, api, user) => {
    await onReader(user, LOCKED);
    // The real API shares the request while it is out; the mock is put in the same place.
    const out = deferred();
    api.mockImplementationOnce((id) => shareWhileOut(`${KEYS.get(api)}${id}`, () => out.promise));
    await send();
    cleanup();
    await renderList([makeUser(user)]);
    getUsers.mockResolvedValue([makeUser({ ...user, email: 'after@example.com' })]);

    await act(async () => { out.resolve({}); });

    expect(screen.queryAllByText('after@example.com')).not.toHaveLength(0);
  });

  it('reads a reader again once their lock clear lands, so Clear lock goes', async () => {
    await renderList([makeUser(), makeUser({ id: 2, username: 'bea' })]);
    await openReader('tom_h', LOCKED);
    await settle();
    const out = deferred();
    clearUserSubRegionLock.mockImplementationOnce((id) => shareWhileOut(`lock:${id}`, () => out.promise));
    await confirm('clear-lock', 'Clear lock');
    await openReader('bea');
    await openReader('tom_h', LOCKED);
    await settle();
    expect(screen.getByTestId('clear-lock')).toBeInTheDocument();
    getUserSubRegions.mockResolvedValue(makeState());

    await act(async () => { out.resolve({}); });

    expect(screen.queryByTestId('clear-lock')).toBeNull();
  });

  it('does not read for a panel closed before the lock clear lands', async () => {
    const out = deferred();
    shareWhileOut('lock:1', () => out.promise);
    await onReader({}, LOCKED);
    cleanup();
    const reads = getUserSubRegions.mock.calls.length;

    await act(async () => { out.resolve({}); });

    expect(getUserSubRegions.mock.calls.length).toBe(reads);
  });
});

describe('the Lite limit button', () => {
  it('announces a refused save', async () => {
    saveSubRegionPolicy.mockRejectedValue(refusal('Not now'));
    render(<LiteLimitButton />);
    fireEvent.click(screen.getByTestId('lite-limit-btn'));
    fireEvent.change(await screen.findByLabelText('Picks per Lite reader'), { target: { value: '5' } });
    await settle();
    fireEvent.click(screen.getByRole('button', { name: /^Save/ }));
    await settle();
    expect(screen.getByRole('alert')).toContainElement(screen.getByTestId('sub-region-policy-save-error'));
  });

  it('keeps a saved limit when the read made on opening fails late', async () => {
    const mountRead = deferred();
    getSubRegionPolicy.mockReturnValueOnce(mountRead.promise);
    saveSubRegionPolicy.mockResolvedValue({ ...POLICY, liteLimit: 5 });
    render(<LiteLimitButton />);
    fireEvent.click(screen.getByTestId('lite-limit-btn'));
    fireEvent.change(await screen.findByLabelText('Picks per Lite reader'), { target: { value: '5' } });
    await settle();
    fireEvent.click(screen.getByRole('button', { name: /^Save/ }));
    await settle();

    await act(async () => { mountRead.reject(new Error('down')); });

    expect(screen.getByTestId('lite-limit-btn')).toHaveTextContent('Lite limit: 5');
  });

  it('keeps a saved limit when the read made on opening answers late', async () => {
    const mountRead = deferred();
    getSubRegionPolicy.mockReturnValueOnce(mountRead.promise);
    saveSubRegionPolicy.mockResolvedValue({ ...POLICY, liteLimit: 5 });
    render(<LiteLimitButton />);
    fireEvent.click(screen.getByTestId('lite-limit-btn'));
    fireEvent.change(await screen.findByLabelText('Picks per Lite reader'), { target: { value: '5' } });
    await settle();
    fireEvent.click(screen.getByRole('button', { name: /^Save/ }));
    await settle();

    await act(async () => { mountRead.resolve(POLICY); });

    expect(screen.getByTestId('lite-limit-btn')).toHaveTextContent('Lite limit: 5');
  });
});

describe('a confirmation and Escape', () => {
  it.each([
    ['closes an idle one', false, 1],
    ['leaves one whose write is out', true, 0],
  ])('%s', (_, busy, times) => {
    const onCancel = vi.fn();
    render(<ConfirmDialog title="Sure?" message="m" confirmLabel="Yes" busy={busy} onConfirm={vi.fn()} onCancel={onCancel} />);
    fireEvent.keyDown(document.activeElement, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(times);
  });
});

describe('refusals that answer while the Users screen is up', () => {
  const two = [makeUser(), makeUser({ id: 2, username: 'bea' })];
  const toast = () => screen.queryByTestId('sub-region-toast')?.textContent ?? '';

  it('are both said in the toast', async () => {
    const outs = [deferred(), deferred()];
    updateUserEnabled.mockReturnValueOnce(outs[0].promise).mockReturnValueOnce(outs[1].promise);
    await renderList(two);
    await openReader('tom_h');
    await confirm('disable-user-1', 'Disable');
    await openReader('bea');
    await confirm('disable-user-2', 'Disable');
    await openReader('tom_h');

    await act(async () => outs.forEach((out) => out.reject(refusal('Not now'))));

    expect(toast()).toBe("Couldn't disable tom_h: Not now Couldn't disable bea: Not now");
  });

  it('say nothing of an older try once a newer one has worked', async () => {
    const older = deferred();
    updateUserEmail.mockReturnValueOnce(older.promise).mockResolvedValue({});
    const save = () => {
      fireEvent.click(screen.getByTestId('edit-user-1'));
      fireEvent.change(screen.getByTestId('edit-email-1'), { target: { value: 'new@example.com' } });
      fireEvent.click(screen.getByTestId('save-edit-1'));
    };
    await renderList(two);
    await openReader('tom_h');
    save();
    await openReader('bea');
    await openReader('tom_h');
    save();
    await settle();
    const said = toast();

    await act(async () => { older.reject(refusal('Not now')); });

    expect(updateUserEmail).toHaveBeenCalledTimes(2);
    expect(toast()).toBe(said);
  });
});

it('does not read a reader again for another reader\'s lock clear', async () => {
  const out = deferred();
  shareWhileOut('lock:2', () => out.promise);
  await onReader({}, LOCKED);
  const reads = getUserSubRegions.mock.calls.length;

  await act(async () => { out.resolve({}); });

  expect(getUserSubRegions.mock.calls.length).toBe(reads);
});

describe('the notices', () => {
  const lost = () => Object.assign(new Error('Network Error'), { request: {}, code: 'ERR_NETWORK' });
  const alerts = () => screen.queryAllByRole('alert').map((node) => node.textContent);
  const keep = () => keepUserRefusal(beginUserWrite('disable:1'), "Couldn't disable tom_h: Not now", 'tom_h');

  it('is announced once, and stays until dismissed', async () => {
    keep();
    await renderList([makeUser()]);
    expect(alerts()).toEqual(["Couldn't disable tom_h: Not now"]);
    cleanup();

    await renderList([makeUser()]);

    expect(notices()).toEqual(["Couldn't disable tom_h: Not now"]);
    expect(alerts()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss the message about tom_h' }));
    expect(notices()).toEqual([]);
    expect(userRefusals()).toEqual([]);
  });

  it('says no answer came back when the connection was lost, rather than that it could not', async () => {
    const out = deferred();
    updateUserEnabled.mockReturnValue(out.promise);
    await onReader();
    await confirm('disable-user-1', 'Disable');
    cleanup();
    await act(async () => { out.reject(lost()); });

    await renderList([makeUser()]);

    expect(notices()).toEqual(['No answer came back to “disable tom_h”, so it may have gone through. Check before trying again.']);
  });
});

describe('a lost connection, from each form', () => {
  it.each([
    ["save tom_h's picks", saveUserSubRegions, async () => {
      await onReader();
      fireEvent.click(screen.getByRole('button', { name: /^Change/ }));
      fireEvent.click(screen.getByTestId('save-picks'));
    }],
    ['save tom_h', updateUserEmail, async () => {
      await onReader();
      fireEvent.click(screen.getByTestId('edit-user-1'));
      fireEvent.change(screen.getByTestId('edit-email-1'), { target: { value: 'new@example.com' } });
      fireEvent.click(screen.getByTestId('save-edit-1'));
    }],
    ['add jane', createUser, async () => {
      await renderList([makeUser()]);
      openAdd();
      fillAdd();
      pressCreate();
    }],
    ['save the Lite limit', saveSubRegionPolicy, async () => {
      await renderList([makeUser()]);
      fireEvent.click(screen.getByTestId('lite-limit-btn'));
      fireEvent.change(await screen.findByLabelText('Picks per Lite reader'), { target: { value: '5' } });
      await settle();
      fireEvent.click(screen.getByRole('button', { name: /^Save/ }));
    }],
  ])('says no answer came back to "%s"', async (act_, api, send) => {
    const out = deferred();
    api.mockReturnValue(out.promise);
    await send();
    cleanup();

    await act(async () => {
      out.reject(Object.assign(new Error('Network Error'), { request: {}, code: 'ERR_NETWORK' }));
    });

    expect(userRefusals().map((one) => one.message)).toEqual([
      `No answer came back to “${act_}”, so it may have gone through. Check before trying again.`,
    ]);
  });
});

describe('a reader read that lands late', () => {
  it('does not undo what the read after a lock clear has shown', async () => {
    const first = deferred();
    const clear = deferred();
    shareWhileOut('lock:1', () => clear.promise);
    await renderList([makeUser()]);
    getUserSubRegions.mockReturnValueOnce(first.promise);
    await openReader('tom_h', makeState());
    await act(async () => { clear.resolve({}); });

    await act(async () => { first.resolve(LOCKED); });

    expect(screen.queryByTestId('clear-lock')).toBeNull();
  });

  it('does not put old picks back over a save', async () => {
    const reread = deferred();
    const clear = deferred();
    shareWhileOut('lock:1', () => clear.promise);
    await onReader();
    getUserSubRegions.mockReturnValue(reread.promise);
    await act(async () => { clear.resolve({}); });
    const empty = makeState({ picks: [] });
    saveUserSubRegions.mockResolvedValue(empty);
    fireEvent.click(screen.getByRole('button', { name: /^Change/ }));
    fireEvent.click(screen.getByTestId('save-picks'));
    await settle();
    expect(screen.queryByTestId('clear-lock')).toBeNull();

    await act(async () => { reread.resolve(LOCKED); });

    expect(screen.queryByTestId('clear-lock')).toBeNull();
  });
});

describe('a true refusal that nothing else may silence', () => {
  const toast = () => screen.queryByTestId('sub-region-toast')?.textContent ?? '';
  const two = [makeUser(), makeUser({ id: 2, username: 'bea' })];
  const openForm = () => fireEvent.click(screen.getByTestId('edit-user-1'));
  const type = (value) => fireEvent.change(screen.getByTestId('edit-email-1'), { target: { value } });
  const saveForm = () => fireEvent.click(screen.getByTestId('save-edit-1'));

  it('is an email change\'s, after a later save of the role alone', async () => {
    const slow = deferred();
    updateUserEmail.mockReturnValueOnce(slow.promise);
    updateUserRole.mockResolvedValue({});
    await renderList(two);
    await openReader('tom_h');
    openForm();
    type('new@example.com');
    saveForm();
    await openReader('bea');
    await openReader('tom_h');
    openForm();
    fireEvent.change(screen.getByTestId('edit-role-1'), { target: { value: 'PRO_USER' } });
    saveForm();
    await settle();
    expect(updateUserRole).toHaveBeenCalledTimes(1);

    await act(async () => { slow.reject(refusal('Not now')); });

    expect(toast()).toBe("Couldn't save tom_h: Not now");
  });

  it('is an Enable\'s, when the Disable pressed before it succeeds after it', async () => {
    const disable = deferred();
    const enable = deferred();
    updateUserEnabled.mockReturnValueOnce(disable.promise).mockReturnValueOnce(enable.promise);
    await onReader();
    await confirm('disable-user-1', 'Disable');
    cleanup();
    await renderList([makeUser({ enabled: false }), two[1]]);
    await openReader('tom_h');
    await press('enable-user-1');
    await openReader('bea');
    await act(async () => { disable.resolve({}); });

    await act(async () => { enable.reject(refusal('Not now')); });

    expect(toast()).toBe("Couldn't enable tom_h: Not now");
  });

  it('is a new notice\'s, announced beside an old one that is not', async () => {
    const keep = (key, message) => keepUserRefusal(beginUserWrite(key), message, 'tom_h');
    keep('delete:1', 'Old.');
    await renderList([makeUser()]);
    cleanup();
    await renderList([makeUser()]);

    await act(async () => { keep('delete:2', 'New.'); });

    expect(notices()).toEqual(['Old.', 'New.']);
    expect(screen.getAllByRole('alert').map((node) => node.textContent)).toEqual(['New.']);
  });

  it('is not joined onto a success message', async () => {
    const slow = deferred();
    updateUserEnabled.mockReturnValueOnce(slow.promise);
    optOutUserMarketing.mockResolvedValue({});
    await renderList([makeUser(), makeUser({ id: 2, username: 'bea', marketingEmailOptIn: true })]);
    await openReader('tom_h');
    await confirm('disable-user-1', 'Disable');
    await openReader('bea');
    await confirm('marketing-opt-out-2', 'Opt out');
    await settle();
    expect(toast()).toContain('Opted bea out');

    await act(async () => { slow.reject(refusal('Not now')); });

    expect(toast()).toBe("Couldn't disable tom_h: Not now");
  });
});
