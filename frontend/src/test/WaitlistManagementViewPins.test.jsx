import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { getWaitlist, inviteWaitlistEntry, removeWaitlistEntry } from '../api/waitlistApi.js';
import { useIsMobile } from '../hooks/useIsMobile.js';
import WaitlistManagementView from '../components/WaitlistManagementView.jsx';
import { forgetWaitlistRequests } from '../hooks/useWaitlistPending.js';
import { deferred } from './askFixtures.js';
import { FIRST, INVITED, SECOND } from './waitlistPolicyFixtures.js';

vi.mock('../api/waitlistApi.js', () => ({
  getWaitlist: vi.fn(),
  inviteWaitlistEntry: vi.fn(),
  removeWaitlistEntry: vi.fn(),
}));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: vi.fn() }));

const byId = (id) => screen.getByTestId(id);
const gone = (id) => expect(screen.queryByTestId(id)).not.toBeInTheDocument();
const click = (id) => fireEvent.click(byId(id));

/** Loads the list and opens the first entry's panel. */
async function openFirst(entries = [FIRST, SECOND], onCountChange = vi.fn()) {
  getWaitlist.mockResolvedValue(entries);
  const view = render(<WaitlistManagementView onCountChange={onCountChange} />);
  await screen.findByTestId('waitlist');
  click(`waitlist-row-${entries[0].id}`);
  return { ...view, onCountChange };
}

/** Leaves a request unanswered so the test can act before it lands. */
function hold(mock) {
  const pending = deferred();
  mock.mockReturnValueOnce(pending.promise);
  return pending;
}

const settle = (run) => act(async () => { run(); });
const REFUSED = { response: { data: { error: 'That address has already registered.' } } };
const rowOf = (entry) => `waitlist-row-${entry.id}`;

/** A clock the test moves, for the rule about presses that start as the confirm button appears. */
function stubClock() {
  const clock = { now: 1000 };
  vi.spyOn(performance, 'now').mockImplementation(() => clock.now);
  return clock;
}

/** A pointer press on the confirm button, as a mouse or a finger makes one. */
function pressConfirm(detail) {
  fireEvent.pointerDown(byId('waitlist-remove-confirm'));
  fireEvent.click(byId('waitlist-remove-confirm'), { detail });
}

const askToRemove = () => {
  click('waitlist-remove');
  click('waitlist-remove-confirm');
};

describe('WaitlistManagementView pins', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-31T12:00:00Z'));
    useIsMobile.mockReturnValue(false);
    forgetWaitlistRequests();
    window.location.hash = '';
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    delete navigator.clipboard;
  });

  it('sends one invitation for two presses, and one deletion for two presses', async () => {
    const invite = hold(inviteWaitlistEntry);
    await openFirst();
    click('waitlist-invite');
    click('waitlist-invite');
    expect(inviteWaitlistEntry.mock.calls).toEqual([[42]]);
    await settle(() => invite.resolve({}));

    hold(removeWaitlistEntry);
    click('waitlist-remove');
    click('waitlist-remove-confirm');
    click('waitlist-remove-confirm');
    expect(removeWaitlistEntry.mock.calls).toEqual([[42]]);
  });

  it('re-reads the list only after the invitation has been answered', async () => {
    const invite = hold(inviteWaitlistEntry);
    await openFirst();
    click('waitlist-invite');
    expect(getWaitlist).toHaveBeenCalledTimes(1);

    await settle(() => invite.resolve({}));

    expect(getWaitlist).toHaveBeenCalledTimes(2);
    expect(byId('waitlist-notice')).toHaveAttribute('role', 'status');
  });

  it.each([
    ['refused', (p) => p.reject(new Error('no'))],
    ['accepted', (p) => p.resolve({})],
  ])('a late %s invitation marks only the row it was sent for', async (_name, answer) => {
    const invite = hold(inviteWaitlistEntry);
    await openFirst();
    click('waitlist-invite');
    click(`waitlist-row-${SECOND.id}`);
    expect(byId('waitlist-invite')).toBeEnabled();

    await settle(() => answer(invite));

    gone('waitlist-action-error');
    gone('waitlist-notice');
    expect(byId('waitlist-panel-shell-title')).toHaveTextContent(SECOND.email);
  });

  it('a late refused deletion says nothing on the row now open', async () => {
    const removal = hold(removeWaitlistEntry);
    await openFirst();
    click('waitlist-remove');
    click('waitlist-remove-confirm');
    click(`waitlist-row-${SECOND.id}`);

    await settle(() => removal.reject(new Error('no')));

    gone('waitlist-action-error');
    expect(byId('waitlist-remove')).toBeEnabled();
    expect(byId(`waitlist-row-${FIRST.id}`)).toBeInTheDocument();
  });

  it('keeps a removed entry out of a later invite re-read that still lists it', async () => {
    removeWaitlistEntry.mockResolvedValue(undefined);
    inviteWaitlistEntry.mockResolvedValue({});
    const { onCountChange } = await openFirst();
    click('waitlist-remove');
    await settle(() => click('waitlist-remove-confirm'));
    getWaitlist.mockResolvedValue([FIRST, SECOND]);

    click(`waitlist-row-${SECOND.id}`);
    await settle(() => click('waitlist-invite'));

    gone(`waitlist-row-${FIRST.id}`);
    expect(onCountChange).toHaveBeenLastCalledWith(1);
  });

  it('clears the last notice and error as the next attempt starts, not when it is answered', async () => {
    inviteWaitlistEntry.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('no'));
    await openFirst();
    await settle(() => click('waitlist-invite'));
    expect(byId('waitlist-notice')).toBeInTheDocument();

    await settle(() => click('waitlist-invite'));
    gone('waitlist-notice');
    expect(byId('waitlist-action-error')).toBeInTheDocument();

    const removal = hold(removeWaitlistEntry);
    click('waitlist-remove');
    click('waitlist-remove-confirm');
    gone('waitlist-action-error');
    await settle(() => removal.reject(new Error('no')));

    inviteWaitlistEntry.mockResolvedValueOnce({});
    await settle(() => click('waitlist-invite'));
    gone('waitlist-action-error');
    const second = hold(removeWaitlistEntry);
    click('waitlist-remove-confirm');
    gone('waitlist-notice');
    await settle(() => second.resolve());
  });

  it('greys the confirm step as well while an invitation is in flight', async () => {
    hold(inviteWaitlistEntry);
    await openFirst();
    click('waitlist-remove');
    click('waitlist-invite');
    expect(byId('waitlist-remove-confirm')).toBeDisabled();
    expect(byId('waitlist-remove-cancel')).toBeDisabled();
  });

  it('gives the confirm step and the Remove button their own nodes, and keeps Invite', async () => {
    await openFirst();
    const invite = byId('waitlist-invite');
    const remove = byId('waitlist-remove');
    click('waitlist-remove');
    expect(byId('waitlist-remove-confirm')).not.toBe(remove);
    expect(byId('waitlist-remove-cancel')).not.toBe(remove);
    click('waitlist-remove-cancel');
    expect(byId('waitlist-remove')).not.toBe(remove);
    expect(byId('waitlist-invite')).toBe(invite);
  });

  it('keeps the search field and the list pane through no-match, the panel and back', async () => {
    await openFirst();
    const search = byId('waitlist-search');
    const pane = byId('waitlist-list-pane');
    fireEvent.change(search, { target: { value: 'zzz' } });
    click('waitlist-no-match-clear');
    fireEvent.change(search, { target: { value: 'kirsty' } });
    click(`waitlist-row-${FIRST.id}`);
    click('waitlist-panel-shell-close');
    expect(byId('waitlist-search')).toBe(search);
    expect(byId('waitlist-list-pane')).toBe(pane);
    expect(search).toHaveValue('kirsty');
  });

  it('keeps the search text when a removal changes the size of the list', async () => {
    removeWaitlistEntry.mockResolvedValue(undefined);
    await openFirst();
    fireEvent.change(byId('waitlist-search'), { target: { value: '.co' } });
    click('waitlist-remove');

    await settle(() => click('waitlist-remove-confirm'));

    expect(byId('waitlist-search')).toHaveValue('.co');
  });

  it('ignores spaces around a search', async () => {
    await openFirst();
    fireEvent.change(byId('waitlist-search'), { target: { value: '  KIRSTY ' } });
    expect(byId(`waitlist-row-${FIRST.id}`)).toBeInTheDocument();
    gone(`waitlist-row-${SECOND.id}`);
  });

  it('reads the whole row out, invitation included', async () => {
    await openFirst([INVITED]);
    expect(byId(`waitlist-row-${INVITED.id}`)).toHaveAccessibleName(
      'hello@kirstyfoto.co.uk, number 1 in the queue, joined 2 Oct 2026, 08:14, waiting 29 days, '
      + 'invited 9 oct 2026 · expires 16 oct 2026',
    );
  });

  it('clears a copy error as the next copy starts, and keeps it while the panel opens', async () => {
    await openFirst();
    await settle(() => click('waitlist-copy'));
    click(`waitlist-row-${SECOND.id}`);
    expect(byId('waitlist-copy-error')).toHaveAttribute('role', 'alert');

    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: () => new Promise(() => {}) },
    });
    click('waitlist-copy');
    gone('waitlist-copy-error');
  });

  it.each([
    ['answers', (p) => p.resolve([FIRST])],
    ['fails', (p) => p.reject(new Error('no'))],
  ])('reports no count when the first read %s after the tab has gone', async (_name, answer) => {
    const read = hold(getWaitlist);
    const onCountChange = vi.fn();
    const { unmount } = render(<WaitlistManagementView onCountChange={onCountChange} />);
    unmount();

    await settle(() => answer(read));

    expect(onCountChange).not.toHaveBeenCalled();
  });

  it('does not delete on the second click of a double-click', async () => {
    removeWaitlistEntry.mockResolvedValue(undefined);
    await openFirst();
    click('waitlist-remove');
    fireEvent.click(byId('waitlist-remove-confirm'), { detail: 2 });
    expect(removeWaitlistEntry).not.toHaveBeenCalled();
    await settle(() => fireEvent.click(byId('waitlist-remove-confirm'), { detail: 1 }));
    expect(removeWaitlistEntry.mock.calls).toEqual([[42]]);
  });

  it('does not delete for a tap that starts as the confirm button appears, whatever its click count', async () => {
    const clock = stubClock();
    removeWaitlistEntry.mockResolvedValue(undefined);
    await openFirst();
    click('waitlist-remove');
    clock.now += 499;
    pressConfirm(1);
    expect(removeWaitlistEntry).not.toHaveBeenCalled();
    clock.now += 1;
    await settle(() => pressConfirm(1));
    expect(removeWaitlistEntry.mock.calls).toEqual([[42]]);
  });

  it('does not delete for a held or hurried Enter, and does for a later one', async () => {
    const clock = stubClock();
    removeWaitlistEntry.mockResolvedValue(undefined);
    await openFirst();
    click('waitlist-remove');
    const confirm = byId('waitlist-remove-confirm');
    expect(fireEvent.keyDown(confirm, { key: 'Enter', repeat: true })).toBe(false);
    fireEvent.keyDown(confirm, { key: 'Enter' });
    fireEvent.click(confirm);
    expect(removeWaitlistEntry).not.toHaveBeenCalled();
    clock.now += 500;
    expect(fireEvent.keyDown(confirm, { key: 'Enter' })).toBe(true);
    await settle(() => fireEvent.click(confirm));
    expect(removeWaitlistEntry.mock.calls).toEqual([[42]]);
  });

  it.each([
    ['closed and reopened', 'waitlist-panel-shell-close'],
    ['left for another row', rowOf(SECOND)],
  ])('sends nothing more from a panel %s while its request is out', async (_name, away) => {
    const invite = hold(inviteWaitlistEntry);
    await openFirst();
    click('waitlist-invite');
    click(away);
    click(rowOf(FIRST));
    expect(byId('waitlist-invite')).toBeDisabled();
    expect(byId('waitlist-remove')).toBeDisabled();

    await settle(() => invite.reject(REFUSED));
    expect(byId('waitlist-invite')).toBeEnabled();
  });

  it('sends no second deletion after the tab has been left and opened again', async () => {
    const removal = hold(removeWaitlistEntry);
    const { unmount } = await openFirst();
    askToRemove();
    unmount();

    await openFirst();
    expect(byId('waitlist-remove')).toBeDisabled();

    await settle(() => removal.reject(REFUSED));
    expect(byId('waitlist-remove')).toBeEnabled();
  });

  it('leaves the row now open, and its address, alone when an earlier removal succeeds', async () => {
    const removal = hold(removeWaitlistEntry);
    await openFirst();
    askToRemove();
    click(rowOf(SECOND));

    await settle(() => removal.resolve());

    gone(rowOf(FIRST));
    expect(byId('waitlist-panel-shell-title')).toHaveTextContent(SECOND.email);
    expect(window.location.hash).toBe(`#manage/waitlist/${SECOND.id}`);
  });

  it('leaves the address alone when a removal succeeds after the tab has gone', async () => {
    const removal = hold(removeWaitlistEntry);
    const { unmount } = await openFirst();
    askToRemove();
    unmount();
    window.location.hash = '#manage/users';

    await settle(() => removal.resolve());

    expect(window.location.hash).toBe('#manage/users');
  });

  it.each([
    ['invitation', inviteWaitlistEntry, () => click('waitlist-invite'), [rowOf(SECOND)]],
    ['removal', removeWaitlistEntry, askToRemove, [rowOf(SECOND)]],
    ['removal, the same row reopened,', removeWaitlistEntry, askToRemove, ['waitlist-panel-shell-close', rowOf(FIRST)]],
  ])('reports a refused %s by address once its panel has gone', async (_name, mock, send, away) => {
    const request = hold(mock);
    await openFirst();
    send();
    away.forEach(click);

    await settle(() => request.reject(REFUSED));

    expect(byId('sub-region-toast')).toHaveTextContent(`${FIRST.email}: That address has already registered.`);
  });

  it('keeps a refusal in the panel that sent it, with no toast', async () => {
    inviteWaitlistEntry.mockRejectedValue(REFUSED);
    await openFirst();
    await settle(() => click('waitlist-invite'));
    expect(byId('waitlist-action-error')).toHaveTextContent('That address has already registered.');
    gone('sub-region-toast');
  });
});
