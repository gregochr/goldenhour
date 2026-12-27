/**
 * What the admin Users reader panel draws for each kind of reader, how it reads their sub-regions, and what outlives
 * a change of mode (frontend debt plan, batch D6).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, fireEvent, act } from '@testing-library/react';
import { getUserSubRegions, resetUserPassword, saveUserSubRegions, updateUserEmail } from '../api/userApi.js';
import { makeUser, makeState, deferred, refusal } from './userViewKit.jsx';
import {
  renderReader, settle, outline, press, dialog, answer, actionError,
} from './readerPanelKit.jsx';

vi.mock('../api/userApi.js', async () => (await import('./userApiMock.js')).userApiMock());

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-27T12:00:00Z'));
  getUserSubRegions.mockResolvedValue(makeState());
});

afterEach(() => vi.useRealTimers());

const ACCOUNT = (role = 'Lite', email = 'tom@example.com', lastActive = 'Never') => [
  'h3 Account', 'button Edit', 'dt Email', `dd ${email}`, 'dt Role', `dd ${role}`, 'dt Last active', `dd ${lastActive}`,
];
const PREFS = [
  'h3 Preferences and legal', 'dt Home postcode', 'dd NE61 1AA', 'dt Marketing', 'dd No',
  'dt Terms', 'dd Accepted 19 Oct 2026 · April 2026',
];
const PICK_LINES = [
  'p Northumberland & Tyneside', 'li Berwick & Holy Island12', 'p The Lake District', 'li Keswick & Borrowdale10',
];
const DELETE = [
  'p Delete account', 'p Permanent. They get an email saying so.', 'button Delete',
];
const ACTIONS = (switching = ['p Disable account', "p They can't sign in until it's enabled again.", 'button Disable']) => [
  'h3 Account actions',
  'p Reset password', 'p Emails a temporary password. They set a new one at sign-in.', 'button Reset',
  ...switching, ...DELETE,
];
const TOP = (who = 'Lite · Active · joined 19 Oct 2026') => ['h2 tom_h', `p ${who}`, 'button '];
const LITE_SUBS = (standing, buttons = ['button Change picks'], note = []) => [
  'h3 Sub-regions', 'span 2 of 3', ...PICK_LINES, ...standing, ...buttons, ...note,
];

describe('the whole panel, for each kind of reader', () => {
  it.each([
    ['open', {}, {}, [
      ...TOP(), ...ACCOUNT(), ...LITE_SUBS(['p Can change now']), ...PREFS, ...ACTIONS(),
    ]],
    ['locked', {}, { status: 'LOCKED', nextChangeOn: '2026-11-14' }, [
      ...TOP(), ...ACCOUNT(),
      ...LITE_SUBS(['p Locked until 14 November', 'p They can next swap a pick on 14 November.'],
        ['button Change picks', 'button Clear lock']),
      ...PREFS, ...ACTIONS(),
    ]],
    ['in the free week', {}, { status: 'FREE_UNTIL', freeUntil: '2026-11-02' }, [
      ...TOP(), ...ACCOUNT(), ...LITE_SUBS(['p Free changes until 2 November']), ...PREFS, ...ACTIONS(),
    ]],
    ['over the limit while locked, with filtering off', {},
      { status: 'LOCKED', nextChangeOn: '2026-11-14', overLimit: true, limit: 1, enforced: false }, [
        ...TOP(), ...ACCOUNT(), 'h3 Sub-regions', 'span 2 of 1', ...PICK_LINES,
        'p Holds 2, the limit is now 1. They keep them until they next change.',
        'button Change picks', 'button Clear lock',
        "p Filtering is off. Picks are saved but don't limit this reader's ratings yet.",
        ...PREFS, ...ACTIONS(),
      ]],
    ['yet to choose', {}, { status: 'FIRST_CHOICE', picks: [] }, [
      ...TOP(), ...ACCOUNT(), 'h3 Sub-regions', 'span 0 of 3',
      'p None chosen yet', "p They'll be asked to choose at their next sign-in.", 'button Change picks',
      ...PREFS, ...ACTIONS(),
    ]],
    ['disabled', { enabled: false }, {}, [
      ...TOP('Lite · Disabled · joined 19 Oct 2026'), ...ACCOUNT(), ...LITE_SUBS(['p Can change now']), ...PREFS,
      ...ACTIONS(['p Enable account', 'p They can sign in again.', 'button Enable']),
    ]],
    ['awaiting verification', {
      enabled: false, awaitingVerification: true, verificationSentAt: '2026-10-27T08:02:00Z', termsVersion: null,
    }, { status: 'FIRST_CHOICE', picks: [], enforced: false }, [
      ...TOP('Lite · Awaiting verification · joined 19 Oct 2026'),
      "p Hasn't confirmed their email. The link was sent today at 08:02.", 'button Resend verification email',
      ...ACCOUNT(), 'h3 Sub-regions', 'span 0 of 3',
      'p None chosen yet', 'p They choose during sign-up, after verifying.',
      ...PREFS.slice(0, -1), 'dd Accepted 19 Oct 2026', 'h3 Account actions', ...DELETE,
    ]],
    ['awaiting with no address and no send time', {
      enabled: false, awaitingVerification: true, email: null, termsAcceptedAt: null, homePostcode: null,
    }, { status: 'FIRST_CHOICE', picks: [] }, [
      ...TOP('Lite · Awaiting verification · joined 19 Oct 2026'), "p Hasn't confirmed their email.",
      ...ACCOUNT('Lite', '—'), 'h3 Sub-regions', 'span 0 of 3',
      'p None chosen yet', 'p They choose during sign-up, after verifying.',
      'h3 Preferences and legal', 'dt Home postcode', 'dd Not set', 'dt Marketing', 'dd No', 'dt Terms', 'dd Not accepted',
      'h3 Account actions', ...DELETE,
    ]],
    ['a Pro reader with kept picks, opted in', {
      role: 'PRO_USER', marketingEmailOptIn: true, lastActiveAt: '2026-10-27T09:14:00', createdAt: '2026-10-27T01:00:00',
    }, { status: 'NOT_APPLICABLE' }, [
      ...TOP('Pro · Active · joined today'), ...ACCOUNT('Pro', 'tom@example.com', 'Today, 09:14'),
      'h3 Sub-regions', 'p Pro covers every sub-region.', 'p Kept from Lite, used again if they return to Lite',
      ...PICK_LINES,
      'h3 Preferences and legal', 'dt Home postcode', 'dd NE61 1AA', 'dt Marketing', 'dd YesOpt out', 'button Opt out',
      'dt Terms', 'dd Accepted 19 Oct 2026 · April 2026', ...ACTIONS(),
    ]],
    ['yourself, an Admin with none kept', { role: 'ADMIN', username: 'tom_h' }, { status: 'NOT_APPLICABLE', picks: [] }, [
      ...TOP('Admin · Active · joined 19 Oct 2026'), ...ACCOUNT('Admin'),
      'h3 Sub-regions', 'p Admin covers every sub-region.', ...PREFS, ...ACTIONS(),
    ]],
  ])('%s', async (_, userOver, stateOver, expected) => {
    getUserSubRegions.mockResolvedValue(makeState(stateOver));
    renderReader({ user: makeUser(userOver) });
    await settle();
    expect(outline()).toEqual(expected);
  });

  it.each([
    ['OPEN', {}, 'text-ink'],
    ['LOCKED', { status: 'LOCKED', nextChangeOn: '2026-11-14' }, 'text-caution'],
    ['FREE_UNTIL', { status: 'FREE_UNTIL', freeUntil: '2026-11-02' }, 'text-ok'],
    ['FIRST_CHOICE', { status: 'FIRST_CHOICE', picks: [] }, 'text-ink'],
    ['over the limit', { overLimit: true }, 'text-caution'],
  ])('colours the standing line for %s', async (_, stateOver, tone) => {
    getUserSubRegions.mockResolvedValue(makeState(stateOver));
    renderReader();
    await settle();
    expect(screen.getByTestId('panel-standing').firstChild).toHaveClass(tone, 'text-sm', 'font-medium', { exact: true });
  });

  it('draws no pick list for a Lite reader with no picks, and no count for a location the options lack', async () => {
    getUserSubRegions.mockResolvedValue(makeState({ picks: [], status: 'FIRST_CHOICE' }));
    const view = renderReader();
    await settle();
    expect(screen.queryByTestId('panel-picks')).toBeNull();
    getUserSubRegions.mockResolvedValue(makeState({ options: [] }));
    view.show({ policyVersion: 1 });
    await settle();
    expect(screen.getByTestId('panel-picks').textContent).toBe(
      'Northumberland & TynesideBerwick & Holy IslandThe Lake DistrictKeswick & Borrowdale');
  });

  it('offers Edit unless the phone page hides it, and Edit asks for the edit mode', async () => {
    const view = renderReader();
    await settle();
    press('edit-user-1');
    expect(view.log).toEqual([['mode', 'edit']]);
    view.show({ hideEdit: true });
    expect(screen.queryByTestId('edit-user-1')).toBeNull();
  });

  it('asks for the picks mode from Change picks, and closes from the ×', async () => {
    const view = renderReader();
    await settle();
    press('change-picks');
    press('user-panel-close');
    expect(view.log).toEqual([['mode', 'picks'], ['close']]);
  });
});

describe('reading the sub-regions', () => {
  const LOADING = 'Loading…';
  const FAILED = "Couldn't load this reader's sub-regions.";
  const subs = () => screen.getByTestId('panel-sub-regions').textContent;
  const reads = () => getUserSubRegions.mock.calls;

  it('says Loading until the first answer, with no count', async () => {
    const out = deferred();
    getUserSubRegions.mockReturnValue(out.promise);
    renderReader();
    expect(subs()).toBe(`Sub-regions${LOADING}`);
    out.resolve(makeState());
    await settle();
    expect(subs()).not.toContain(LOADING);
    expect(reads()).toEqual([[1]]);
  });

  it('says so when the first read fails, and draws the view even when picks were asked for', async () => {
    getUserSubRegions.mockRejectedValue(new Error('down'));
    renderReader({ mode: 'picks' });
    await settle();
    expect(subs()).toBe(`Sub-regions${FAILED}`);
    expect(screen.getByTestId('user-reader-panel')).toBeInTheDocument();
  });

  it('reads again when the picks version or the role changes, and at no other redraw', async () => {
    const view = renderReader();
    await settle();
    view.show({ mode: 'edit' });
    view.show({ mode: 'view', hideEdit: true, user: makeUser({ email: 'new@example.com' }) });
    await settle();
    expect(reads()).toEqual([[1]]);
    view.show({ policyVersion: 1 });
    view.show({ user: makeUser({ role: 'PRO_USER' }) });
    await settle();
    expect(reads()).toEqual([[1], [1], [1]]);
  });

  it('clears the failure when a later read succeeds', async () => {
    getUserSubRegions.mockRejectedValueOnce(new Error('down'));
    const view = renderReader();
    await settle();
    view.show({ policyVersion: 1 });
    expect(subs()).toContain(FAILED);
    await settle();
    expect(subs()).not.toContain(FAILED);
    expect(screen.getByTestId('panel-pick-count').textContent).toBe('2 of 3');
  });

  it('keeps what is loaded, beside the failure and without Loading, when a re-read fails', async () => {
    const view = renderReader();
    await settle();
    getUserSubRegions.mockRejectedValue(new Error('down'));
    view.show({ policyVersion: 1 });
    expect(subs()).not.toContain(LOADING);
    await settle();
    expect(subs()).toContain(FAILED);
    expect(screen.getByTestId('panel-pick-count').textContent).toBe('2 of 3');
    expect(screen.getByTestId('change-picks')).toBeInTheDocument();
  });

  it.each([
    ['success', (out) => out.resolve(makeState({ limit: 9 }))],
    ['failure', (out) => out.reject(new Error('late'))],
  ])('ignores a late %s of the read before the picks version changed', async (_, land) => {
    const first = deferred();
    getUserSubRegions.mockReturnValueOnce(first.promise);
    const view = renderReader();
    view.show({ policyVersion: 1 });
    await settle();
    land(first);
    await settle();
    expect(screen.getByTestId('panel-pick-count').textContent).toBe('2 of 3');
    expect(subs()).not.toContain(FAILED);
  });

  it('reads twice under StrictMode and takes the second answer', async () => {
    getUserSubRegions.mockResolvedValueOnce(makeState({ limit: 9 }));
    renderReader({ strict: true });
    await settle();
    expect(reads()).toEqual([[1], [1]]);
    expect(screen.getByTestId('panel-pick-count').textContent).toBe('2 of 3');
  });
});

describe('what the edit modes are given and hand back', () => {
  it('gives Edit account the pick count and limit for its role note', async () => {
    getUserSubRegions.mockResolvedValue(makeState({ limit: 5 }));
    renderReader({ user: makeUser({ role: 'PRO_USER' }), mode: 'edit' });
    await settle();
    fireEvent.change(screen.getByTestId('edit-role-1'), { target: { value: 'LITE_USER' } });
    expect(screen.getByTestId('role-change-note').textContent).toContain(
      "Lite readers choose up to 5 sub-regions. tom_h's 2 kept picks");
  });

  it('goes back to the view from Cancel, and closes from the × of Edit account', async () => {
    const view = renderReader({ mode: 'edit' });
    await settle();
    press('edit-cancel');
    press('user-panel-close');
    expect(view.log).toEqual([['mode', 'view'], ['close']]);
  });

  it.each([
    ['with a message from the server', { message: 'Old link void.' }, [['saveDone'], ['changed'], ['toast', 'Old link void.']]],
    ['with only Updated', { message: 'Updated' }, [['saveDone'], ['changed']]],
  ])('after Edit account saves %s, says the save is done, reads the list, then toasts', async (_, reply, order) => {
    updateUserEmail.mockResolvedValue(reply);
    const view = renderReader({ mode: 'edit' });
    await settle();
    fireEvent.change(screen.getByTestId('edit-email-1'), { target: { value: 'n@example.com' } });
    press('save-edit-1');
    await settle();
    expect(view.log).toEqual(order);
  });

  it('holds the saved picks, then says the save is done, reads the list and toasts', async () => {
    saveUserSubRegions.mockResolvedValue(makeState({ limit: 7 }));
    const view = renderReader({ mode: 'picks' });
    await settle();
    press('save-picks');
    await settle();
    expect(view.log).toEqual([['saveDone'], ['changed'], ['toast', "Saved tom_h's picks. Their lock is cleared."]]);
    view.show({ mode: 'view' });
    expect(screen.getByTestId('panel-pick-count').textContent).toBe('2 of 7');
    expect(getUserSubRegions).toHaveBeenCalledTimes(1);
  });

  it('goes back to the view from Change picks, and closes from its ×', async () => {
    const view = renderReader({ mode: 'picks' });
    await settle();
    press('change-picks-cancel');
    press('user-panel-close');
    expect(view.log).toEqual([['mode', 'view'], ['close']]);
  });
});

describe('what outlives a change of mode', () => {
  it.each(['edit', 'picks'])('keeps a refusal standing through %s and back', async (mode) => {
    resetUserPassword.mockRejectedValue(refusal('No mail.'));
    const view = renderReader();
    await settle();
    press('reset-password-1');
    answer('Reset password');
    await settle();
    view.show({ mode });
    view.show({ mode: 'view' });
    expect(actionError()).toBe('Failed to reset password for tom_h.');
  });

  it.each(['edit', 'picks'])('keeps a reset busy through %s and back, and takes its answer meanwhile', async (mode) => {
    const out = deferred();
    resetUserPassword.mockReturnValue(out.promise);
    const view = renderReader();
    await settle();
    press('reset-password-1');
    answer('Reset password');
    view.show({ mode });
    view.show({ mode: 'view' });
    expect(screen.getByTestId('reset-password-1')).toHaveAttribute('aria-disabled', 'true');
    view.show({ mode });
    out.resolve({ temporaryPassword: 'Tp-9' });
    await settle();
    view.show({ mode: 'view' });
    expect(screen.getByTestId('reset-password-1')).not.toHaveAttribute('aria-disabled');
    expect(view.log).toEqual([['temp', { username: 'tom_h', password: 'Tp-9' }]]);
  });

  it('hides an open dialog in an edit mode and draws it again on the view', async () => {
    const view = renderReader();
    await settle();
    press('disable-user-1');
    view.show({ mode: 'edit' });
    await act(async () => {});
    expect(dialog()).toBeNull();
    view.show({ mode: 'view' });
    expect(dialog()).toHaveAttribute('aria-label', 'Disable tom_h?');
  });
});

describe('nodes that stay put', () => {
  it('keeps the same buttons through a re-read and a busy action', async () => {
    resetUserPassword.mockReturnValue(deferred().promise);
    const view = renderReader();
    await settle();
    const ids = ['edit-user-1', 'change-picks', 'reset-password-1', 'disable-user-1', 'delete-user-1'];
    const before = ids.map((id) => screen.getByTestId(id));
    view.show({ policyVersion: 1 });
    await settle();
    press('reset-password-1');
    answer('Reset password');
    ids.forEach((id, i) => expect(screen.getByTestId(id)).toBe(before[i]));
  });
});
