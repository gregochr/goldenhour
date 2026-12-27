/**
 * The seven account actions of the admin Users reader panel: each dialog's words, what goes out and in what order, the
 * busy words, a refusal, an answer that arrives after the panel has gone, and where focus lands (frontend debt plan,
 * batch D6). Some tests pin today's behaviour where it is not what one would choose; each says so.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, fireEvent, waitFor, act } from '@testing-library/react';
import {
  getUsers, getUserSubRegions, resetUserPassword, updateUserEnabled, optOutUserMarketing, deleteUser,
  resendVerification, clearUserSubRegionLock,
} from '../api/userApi.js';
import { getSubRegionPolicy } from '../api/subRegionPolicyApi.js';
import {
  POLICY, makeUser, makeState, deferred, refusal, renderList, openReader,
} from './userViewKit.jsx';
import {
  renderReader, settle, press, dialog, answer, dialogWords, actionError,
} from './readerPanelKit.jsx';
import { forgetUserRefusals, userRefusals } from '../utils/userRefusals.js';
import { installBackBrowser, uninstallBackBrowser } from './backTestKit.js';

vi.mock('../api/userApi.js', async () => (await import('./userApiMock.js')).userApiMock());
vi.mock('../api/subRegionPolicyApi.js', async () => (await import('./userApiMock.js')).policyApiMock());

const LOCKED = makeState({ status: 'LOCKED', nextChangeOn: '2026-11-14' });
const OPTED = { marketingEmailOptIn: true };
const AWAITING = { enabled: false, awaitingVerification: true };
const DISABLED = { enabled: false };
const TEMP = { temporaryPassword: 'Tp-9' };

/** One account action: its reader, button, dialog (null for none), write, and what a success does, in order. */
const ACTIONS = [
  {
    name: 'reset', user: {}, button: 'reset-password-1', api: resetUserPassword, args: [1], reply: TEMP,
    dialog: {
      name: "Reset tom_h's password?",
      lines: ["Reset tom_h's password?", "We'll email a temporary password. They'll set a new one when they next sign in."],
      confirm: 'Reset password', destructive: false,
    },
    after: [['temp', { username: 'tom_h', password: 'Tp-9' }]],
    fallback: 'Failed to reset password for tom_h.', panelSaysServer: false, late: 'reset',
  },
  {
    name: 'disable', user: {}, button: 'disable-user-1', api: updateUserEnabled, args: [1, false], reply: {},
    dialog: {
      name: 'Disable tom_h?',
      lines: ['Disable tom_h?', "They won't be able to sign in until you enable the account again."],
      confirm: 'Disable', destructive: false,
    },
    after: [['changed']], fallback: 'Failed to disable tom_h.', panelSaysServer: true, late: 'disable',
  },
  {
    name: 'opt out', user: OPTED, button: 'marketing-opt-out-1', api: optOutUserMarketing, args: [1], reply: {},
    dialog: {
      name: 'Stop marketing emails to tom_h?',
      lines: ['Stop marketing emails to tom_h?', 'Only they can opt back in, from their own Settings.'],
      confirm: 'Opt out', destructive: false,
    },
    after: [['changed'], ['toast', 'Opted tom_h out of marketing emails.']],
    fallback: 'Failed to opt tom_h out of marketing emails.', panelSaysServer: true, late: 'opt out',
  },
  {
    name: 'enable', user: DISABLED, button: 'enable-user-1', api: updateUserEnabled, args: [1, true], reply: {},
    dialog: null, after: [['changed'], ['toast', 'Enabled tom_h.']],
    fallback: 'Failed to enable tom_h.', panelSaysServer: true, late: 'enable',
  },
  {
    name: 'delete', user: {}, button: 'delete-user-1', api: deleteUser, args: [1], reply: {},
    dialog: {
      name: 'Delete tom_h?',
      lines: ['Delete tom_h?', 'This removes the account for good and emails them to say so.'],
      confirm: 'Delete account', destructive: true,
    },
    after: [['deleted', 1]], fallback: 'Failed to delete tom_h.', panelSaysServer: true, late: 'delete',
  },
  {
    name: 'clear lock', user: {}, state: LOCKED, button: 'clear-lock', api: clearUserSubRegionLock, args: [1], reply: undefined,
    dialog: {
      name: "Clear tom_h's lock?",
      lines: ["Clear tom_h's lock?",
        "They'll be able to change their sub-regions straight away. Their next change starts a new 30-day lock."],
      confirm: 'Clear lock', destructive: false,
    },
    after: [['read'], ['changed'], ['toast', "Cleared tom_h's lock."]],
    fallback: "Failed to clear tom_h's lock.", panelSaysServer: true, late: 'clear the lock of',
  },
  {
    name: 'resend', user: AWAITING, button: 'resend-verify-1', api: resendVerification, args: [1], reply: {},
    dialog: null, after: [['changed'], ['toast', 'Verification email sent to tom@example.com.']],
    fallback: 'Failed to resend verification for tom_h.', panelSaysServer: true, late: 'resend to',
  },
];
const BY_NAME = Object.fromEntries(ACTIONS.map((a) => [a.name, a]));
const TABLE = ACTIONS.map((a) => [a.name, a]);
const ASKING = TABLE.filter(([, a]) => a.dialog);

/** Presses the action's button and, where it has one, its dialog's confirm. */
function run(action) {
  press(action.button);
  if (action.dialog) answer(action.dialog.confirm);
}

/** The reader of an action, on screen, with every write and re-read recorded in order. */
async function open(action, props = {}) {
  const log = [];
  getUserSubRegions.mockResolvedValue(action.state ?? makeState());
  const view = renderReader({ user: makeUser(action.user), log, ...props });
  await settle();
  getUserSubRegions.mockImplementation(async () => { log.push(['read']); return makeState(); });
  return view;
}

beforeEach(() => {
  vi.clearAllMocks();
  window.location.hash = '';
  getSubRegionPolicy.mockResolvedValue(POLICY);
});

describe('asking first', () => {
  it.each(ASKING)('asks before %s, in these words', async (_, action) => {
    const view = await open(action);
    press(action.button);
    expect(dialogWords()).toEqual({
      name: action.dialog.name,
      lines: action.dialog.lines,
      buttons: ['Cancel', action.dialog.confirm],
      destructive: action.dialog.destructive,
      narrow: true,
    });
    expect(action.api).not.toHaveBeenCalled();
    expect(view.log).toEqual([]);
  });

  it.each(ASKING)('sends nothing when the %s dialog is cancelled, and focus returns to its button', async (_, action) => {
    const view = await open(action);
    screen.getByTestId(action.button).focus();
    press(action.button);
    answer('Cancel');
    await settle();
    expect(dialog()).toBeNull();
    expect(action.api).not.toHaveBeenCalled();
    expect(view.log).toEqual([]);
    await waitFor(() => expect(screen.getByTestId(action.button)).toHaveFocus());
  });
});

describe('a success', () => {
  it.each(TABLE)('sends one %s and then does what follows it, in order', async (_, action) => {
    const view = await open(action);
    action.api.mockResolvedValue(action.reply);
    run(action);
    expect(dialog()).toBeNull();
    await settle();
    expect(action.api.mock.calls).toEqual([action.args]);
    expect(view.log).toEqual(action.after);
    expect(actionError()).toBeNull();
  });

  it.each(['disable', 'opt out', 'enable', 'clear lock', 'resend'])(
    'waits for the list to be read before saying %s is done', async (name) => {
      const action = BY_NAME[name];
      const reread = deferred();
      const view = await open(action);
      view.handlers.onUsersChanged.mockReturnValue(reread.promise);
      action.api.mockResolvedValue(action.reply);
      run(action);
      await settle();
      expect(view.log.filter(([kind]) => kind === 'toast')).toEqual([]);
      reread.resolve();
      await settle();
      expect(view.log.filter(([kind]) => kind === 'toast')).toEqual(action.after.filter(([kind]) => kind === 'toast'));
    });

  it('waits for the lock to be cleared, then for the standing, before reading the list', async () => {
    const action = BY_NAME['clear lock'];
    const reading = deferred();
    const view = await open(action);
    getUserSubRegions.mockReturnValue(reading.promise);
    clearUserSubRegionLock.mockResolvedValue(undefined);
    run(action);
    await settle();
    expect(view.log).toEqual([]);
    reading.resolve(makeState({ limit: 8 }));
    await settle();
    expect(view.log).toEqual([['changed'], ['toast', "Cleared tom_h's lock."]]);
    expect(screen.getByTestId('panel-pick-count').textContent).toBe('2 of 8');
    expect(screen.queryByTestId('clear-lock')).toBeNull();
  });
});

describe('a refusal', () => {
  const kept = () => userRefusals().map((one) => one.message);
  beforeEach(forgetUserRefusals);

  it.each(TABLE)('keeps a refused %s in the panel, in its own words when the server says nothing', async (_, action) => {
    const view = await open(action);
    action.api.mockRejectedValue(new Error('boom'));
    run(action);
    await settle();
    expect(actionError()).toBe(action.fallback);
    expect(view.log).toEqual([]);
  });

  it.each(TABLE)('shows the server words for a refused %s only where it does today', async (_, action) => {
    await open(action);
    action.api.mockRejectedValue(refusal('Server says no.'));
    run(action);
    await settle();
    // A reset never shows them: the panel words the refusal itself.
    expect(actionError()).toBe(action.panelSaysServer ? 'Server says no.' : action.fallback);
  });

  it.each(TABLE)('clears the last refusal when %s is sent, not when it is asked about', async (_, action) => {
    await open(action);
    action.api.mockRejectedValueOnce(new Error('boom')).mockReturnValue(deferred().promise);
    run(action);
    await settle();
    press(action.button);
    if (action.dialog) {
      expect(actionError()).toBe(action.fallback);
      answer(action.dialog.confirm);
    }
    expect(actionError()).toBeNull();
  });

  it.each(TABLE)('says a %s refused after the panel has gone in a notice naming the reader', async (_, action) => {
    const view = await open(action);
    const out = deferred();
    action.api.mockReturnValue(out.promise);
    run(action);
    view.unmount();
    out.reject(refusal('Too late.'));
    await settle();
    expect(kept()).toEqual([`Couldn't ${action.late} tom_h: Too late.`]);
    expect(view.log).toEqual([]);
  });

  it('says "try again." in that notice when the server gave no words', async () => {
    const view = await open(BY_NAME.enable);
    const out = deferred();
    updateUserEnabled.mockReturnValue(out.promise);
    press('enable-user-1');
    view.unmount();
    out.reject(new Error('boom'));
    await settle();
    expect(kept()).toEqual(["Couldn't enable tom_h: try again."]);
  });
});

describe('a success that arrives after the panel has gone', () => {
  it.each(TABLE)('still follows %s through', async (_, action) => {
    const view = await open(action);
    const out = deferred();
    action.api.mockReturnValue(out.promise);
    run(action);
    view.unmount();
    out.resolve(action.reply);
    await settle();
    expect(view.log).toEqual(action.after);
  });
});

describe('under StrictMode', () => {
  it.each(TABLE)('sends one %s, and a refusal still lands in the panel', async (_, action) => {
    await open(action, { strict: true });
    action.api.mockRejectedValue(new Error('boom'));
    run(action);
    await settle();
    expect(action.api).toHaveBeenCalledTimes(1);
    expect(actionError()).toBe(action.fallback);
  });
});

describe('while the write is out', () => {
  it.each([
    ['reset', 'Reset', 'Resetting…'],
    ['resend', 'Resend verification email', 'Sending…'],
  ])('holds %s under its busy words until it answers, then frees it', async (name, idle, busy) => {
    const action = BY_NAME[name];
    const out = deferred();
    await open(action);
    action.api.mockReturnValue(out.promise);
    run(action);
    const button = screen.getByTestId(action.button);
    expect(button).toHaveTextContent(busy);
    expect(button).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(button);
    expect(dialog()).toBeNull();
    expect(action.api).toHaveBeenCalledTimes(1);
    out.resolve(action.reply);
    await settle();
    expect(screen.getByTestId(action.button)).toHaveTextContent(idle);
    expect(screen.getByTestId(action.button)).not.toHaveAttribute('aria-disabled');
    expect(screen.getByTestId(action.button)).toBe(button);
  });

  it('keeps Resend busy until the list has been read again', async () => {
    const reread = deferred();
    const view = await open(BY_NAME.resend);
    view.handlers.onUsersChanged.mockReturnValue(reread.promise);
    resendVerification.mockResolvedValue({});
    press('resend-verify-1');
    await settle();
    expect(screen.getByTestId('resend-verify-1')).toHaveAttribute('aria-disabled', 'true');
    reread.resolve();
    await settle();
    expect(screen.getByTestId('resend-verify-1')).not.toHaveAttribute('aria-disabled');
  });

  it('marks Delete busy without disabling it, ignores a second press, and frees it after a refusal', async () => {
    const out = deferred();
    await open(BY_NAME.delete);
    deleteUser.mockReturnValueOnce(out.promise).mockReturnValue(deferred().promise);
    const button = screen.getByTestId('delete-user-1');
    expect(button).not.toHaveAttribute('aria-disabled');
    button.focus();
    run(BY_NAME.delete);
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toBeEnabled();
    expect(button).toHaveTextContent('Deleting…');
    fireEvent.click(button);
    expect(dialog()).toBeNull();
    await waitFor(() => expect(button).toHaveFocus());
    out.reject(new Error('boom'));
    await settle();
    expect(button).not.toHaveAttribute('aria-disabled');
    expect(button).toHaveTextContent('Delete');
    run(BY_NAME.delete);
    expect(deleteUser).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['disable', 'Disabling…'], ['opt out', 'Opting out…'], ['clear lock', 'Clearing…'], ['enable', 'Enabling…'],
  ])('holds %s busy, with its button focusable, so a second go sends nothing', async (name, words) => {
    const action = BY_NAME[name];
    await open(action);
    const out = deferred();
    action.api.mockReturnValueOnce(out.promise).mockReturnValue(deferred().promise);
    const button = screen.getByTestId(action.button);
    run(action);
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toBeEnabled();
    expect(button).toHaveTextContent(words);
    fireEvent.click(button);
    expect(dialog()).toBeNull();
    expect(action.api).toHaveBeenCalledTimes(1);
    out.reject(new Error('boom'));
    await settle();
    expect(button).not.toHaveAttribute('aria-disabled');
    expect(button).not.toHaveTextContent(words);
    run(action);
    expect(action.api).toHaveBeenCalledTimes(2);
  });

  it('leaves Reset free while a delete is out, and Delete free while a reset is out', async () => {
    await open(BY_NAME.delete);
    deleteUser.mockReturnValue(deferred().promise);
    resetUserPassword.mockReturnValue(deferred().promise);
    run(BY_NAME.delete);
    expect(screen.getByTestId('reset-password-1')).not.toHaveAttribute('aria-disabled');
    run(BY_NAME.reset);
    expect(screen.getByTestId('reset-password-1')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByTestId('delete-user-1')).toHaveTextContent('Deleting…');
  });
});

describe('an action that finishes while a reset is out', () => {
  it.each(['disable', 'opt out', 'delete'])('leaves Reset busy when %s answers', async (name) => {
    const action = BY_NAME[name];
    await open(BY_NAME.reset, { user: makeUser(OPTED) });
    resetUserPassword.mockReturnValue(deferred().promise);
    action.api.mockResolvedValue({});
    run(BY_NAME.reset);
    run(action);
    await settle();
    expect(screen.getByTestId('reset-password-1')).toHaveAttribute('aria-disabled', 'true');
  });
});

describe('focus once a dialog is confirmed', () => {
  it.each(ASKING)('goes back to the button after %s', async (_, action) => {
    await open(action);
    action.api.mockReturnValue(deferred().promise);
    const button = screen.getByTestId(action.button);
    button.focus();
    press(action.button);
    answer(action.dialog.confirm);
    await act(async () => { await new Promise((done) => { requestAnimationFrame(() => done()); }); });
    expect(document.activeElement).toBe(button);
  });
});

describe('Escape and Back with a dialog open, on the Users screen', () => {
  let browser;
  beforeEach(() => { browser = installBackBrowser(); });
  afterEach(() => uninstallBackBrowser());

  const openDisable = async () => {
    await renderList([makeUser()]);
    await openReader('tom_h');
    press('disable-user-1');
    await browser.settle();
  };

  it('cancels the dialog on Escape, keeping the panel and sending nothing', async () => {
    await openDisable();
    fireEvent.keyDown(document.activeElement, { key: 'Escape' });
    expect(dialog()).toBeNull();
    expect(screen.getByTestId('user-reader-panel')).toBeInTheDocument();
    expect(updateUserEnabled).not.toHaveBeenCalled();
  });

  it('cancels the dialog on Back, keeping the panel and sending nothing', async () => {
    await openDisable();
    await browser.back();
    expect(dialog()).toBeNull();
    expect(screen.getByTestId('user-reader-panel')).toBeInTheDocument();
    expect(updateUserEnabled).not.toHaveBeenCalled();
    expect(getUsers).toHaveBeenCalledTimes(1);
  });
});
