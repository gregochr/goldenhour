import { useRef, useState } from 'react';
import useConfirmDialog from './useConfirmDialog.js';
import useLateRefusal from './useLateRefusal.js';
import { dropUserRefusal, dropUserRefusalsOf } from '../utils/userRefusals.js';
import {
  clearUserSubRegionLock, deleteUser, optOutUserMarketing, resendVerification, resetUserPassword, updateUserEnabled,
} from '../api/userApi.js';
import { apiErrorMessage } from '../utils/apiError.js';
import { noAnswer } from '../utils/placeSentences.js';
import { unansweredAct } from '../utils/userAdmin.js';

/** The words of each account action that asks first, given the reader's username. */
const DIALOGS = {
  reset: (username) => ({
    title: `Reset ${username}'s password?`,
    message: "We'll email a temporary password. They'll set a new one when they next sign in.",
    confirmLabel: 'Reset password',
  }),
  disable: (username) => ({
    title: `Disable ${username}?`,
    message: "They won't be able to sign in until you enable the account again.",
    confirmLabel: 'Disable',
  }),
  optOut: (username) => ({
    title: `Stop marketing emails to ${username}?`,
    message: 'Only they can opt back in, from their own Settings.',
    confirmLabel: 'Opt out',
  }),
  delete: (username) => ({
    title: `Delete ${username}?`,
    message: 'This removes the account for good and emails them to say so.',
    confirmLabel: 'Delete account',
    destructive: true,
  }),
  clearLock: (username) => ({
    title: `Clear ${username}'s lock?`,
    message: "They'll be able to change their sub-regions straight away. Their next change starts a new 30-day lock.",
    confirmLabel: 'Clear lock',
  }),
};

/** The server's words for a refusal, or "Failed to {what}." when it sent none. */
const failed = (what) => (err) => apiErrorMessage(err, `Failed to ${what}.`);

/**
 * What each account action sends and does next, in order; the panel's words when it is refused; and the verb of the
 * toast that says so once the panel has gone.
 */
const WRITES = {
  reset: {
    verb: 'reset',
    // A reset words its own refusal and never shows the server's.
    refusal: (err, username) => `Failed to reset password for ${username}.`,
    send: async ({ user, onTempPassword }) => {
      const data = await resetUserPassword(user.id);
      onTempPassword({ username: user.username, password: data.temporaryPassword });
    },
  },
  disable: {
    verb: 'disable',
    refusal: (err, username) => failed(`disable ${username}`)(err),
    send: async ({ user, onUsersChanged }) => {
      await updateUserEnabled(user.id, false);
      dropUserRefusal(`enable:${user.id}`);
      await onUsersChanged();
    },
  },
  optOut: {
    verb: 'opt out',
    refusal: (err, username) => failed(`opt ${username} out of marketing emails`)(err),
    send: async ({ user, onUsersChanged, onToast }) => {
      await optOutUserMarketing(user.id);
      await onUsersChanged();
      onToast(`Opted ${user.username} out of marketing emails.`);
    },
  },
  enable: {
    verb: 'enable',
    refusal: (err, username) => failed(`enable ${username}`)(err),
    send: async ({ user, onUsersChanged, onToast }) => {
      await updateUserEnabled(user.id, true);
      dropUserRefusal(`disable:${user.id}`);
      await onUsersChanged();
      onToast(`Enabled ${user.username}.`);
    },
  },
  delete: {
    verb: 'delete',
    refusal: (err, username) => failed(`delete ${username}`)(err),
    send: async ({ user, onDeleted }) => {
      await deleteUser(user.id);
      dropUserRefusalsOf(user.id);
      await onDeleted(user.id);
    },
  },
  clearLock: {
    verb: 'clear the lock of',
    refusal: (err, username) => failed(`clear ${username}'s lock`)(err),
    send: async ({ user, loadSub, onUsersChanged, onToast }) => {
      await clearUserSubRegionLock(user.id);
      await loadSub();
      await onUsersChanged();
      onToast(`Cleared ${user.username}'s lock.`);
    },
  },
  resend: {
    verb: 'resend to',
    refusal: (err, username) => failed(`resend verification for ${username}`)(err),
    send: async ({ user, onUsersChanged, onToast }) => {
      await resendVerification(user.id);
      await onUsersChanged();
      onToast(`Verification email sent to ${user.email}.`);
    },
  },
};

/**
 * The account actions of the admin Users reader panel: each one's confirm dialog, write, follow-up and refusal. While
 * one is out its button is busy and a second press sends nothing. A refusal that lands after the panel has gone is said
 * in a toast naming the reader, or in the Users screen's notices once that has gone too.
 *
 * @param {object} args
 * @param {object} args.user the reader
 * @param {() => Promise<void>} args.loadSub reads their sub-region standing again
 * @param {() => Promise<void>} args.onUsersChanged refetches the list
 * @param {(info: {username: string, password: string}) => void} args.onTempPassword shows the temporary password
 * @param {(message: string) => void} args.onToast shows a one-line confirmation
 * @param {(id: number) => Promise<void>|void} args.onDeleted told after the account is gone
 * @returns {object} the actions, what is busy, the last refusal and the dialog to draw
 */
export default function useReaderActions({ user, loadSub, onUsersChanged, onTempPassword, onToast, onDeleted }) {
  const [actionError, setActionError] = useState('');
  // The actions that are out, each with its own flag, so that answering one does not free another.
  const [busy, setBusy] = useState(() => new Set());
  const begin = useLateRefusal(onToast);
  // Set at once, so that two presses before the panel has redrawn send one request.
  const sending = useRef(new Set());
  const { openDialog, closeDialog, dialogElement } = useConfirmDialog();

  /**
   * Sends an action and does what follows it. A refusal is said by the panel's buttons while it is up.
   */
  async function perform(action) {
    if (sending.current.has(action)) return;
    sending.current.add(action);
    const { verb, refusal, send } = WRITES[action];
    setBusy(new Set(sending.current));
    setActionError('');
    const refused = begin(`${action}:${user.id}`);
    try {
      await send({ user, loadSub, onUsersChanged, onTempPassword, onToast, onDeleted });
    } catch (err) {
      const toast = noAnswer(err) ? unansweredAct(`${verb} ${user.username}`)
        : `Couldn't ${verb} ${user.username}: ${apiErrorMessage(err, 'try again.')}`;
      refused(setActionError, refusal(err, user.username), toast, user.username);
    } finally {
      sending.current.delete(action);
      setBusy(new Set(sending.current));
    }
  }

  /** Opens the action's dialog, unless the action is out; its confirm closes the dialog and then runs the action. */
  function ask(action) {
    if (sending.current.has(action)) return;
    openDialog({
      ...DIALOGS[action](user.username),
      maxWidth: 'sm',
      onConfirm: () => {
        closeDialog();
        void perform(action);
      },
    });
  }

  return {
    actionError,
    busy,
    dialogElement,
    resetPassword: () => ask('reset'),
    disable: () => ask('disable'),
    marketingOptOut: () => ask('optOut'),
    enable: () => { void perform('enable'); },
    deleteAccount: () => ask('delete'),
    clearLock: () => ask('clearLock'),
    resend: () => { void perform('resend'); },
  };
}
