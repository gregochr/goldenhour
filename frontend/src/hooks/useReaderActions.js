import { useRef, useState } from 'react';
import useConfirmDialog from './useConfirmDialog.js';
import useLateRefusal from './useLateRefusal.js';
import {
  clearUserSubRegionLock, deleteUser, optOutUserMarketing, resendVerification, resetUserPassword, updateUserEnabled,
} from '../api/userApi.js';
import { apiErrorMessage } from '../utils/apiError.js';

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
 * What each account action sends and does next, in order; the panel's words when it is refused; the verb of the toast
 * that says so once the panel has gone; and, where its button shows busy words, the busy flag it holds.
 */
const WRITES = {
  reset: {
    busyAs: 'reset',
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
      await onUsersChanged();
      onToast(`Enabled ${user.username}.`);
    },
  },
  delete: {
    verb: 'delete',
    refusal: (err, username) => failed(`delete ${username}`)(err),
    send: async ({ user, onDeleted }) => {
      await deleteUser(user.id);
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
    busyAs: 'resend',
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
 * The account actions of the admin Users reader panel: each one's confirm dialog, write, follow-up and refusal. A
 * refusal that lands after the panel has gone is said in a toast naming the reader.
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
  const [busy, setBusy] = useState(null);
  // Its own flag: a delete pressed while a reset is out must not free the Reset button.
  const [deletingNow, setDeletingNow] = useState(false);
  const report = useLateRefusal(onToast);
  // Set at once, so that two presses before the panel has redrawn send one delete.
  const deletingRef = useRef(false);
  const { openDialog, closeDialog, dialogElement } = useConfirmDialog();

  /**
   * Sends an action and does what follows it. A refusal is said by the panel's buttons while it is up, and in a toast
   * naming the reader once it has gone.
   */
  async function perform(action) {
    const { busyAs, verb, refusal, send } = WRITES[action];
    if (busyAs) setBusy(busyAs);
    setActionError('');
    try {
      await send({ user, loadSub, onUsersChanged, onTempPassword, onToast, onDeleted });
    } catch (err) {
      const toast = `Couldn't ${verb} ${user.username}: ${apiErrorMessage(err, 'try again.')}`;
      report(setActionError, refusal(err, user.username), toast);
    } finally {
      if (busyAs) setBusy(null);
    }
  }

  async function performDelete() {
    if (deletingRef.current) return;
    deletingRef.current = true;
    setDeletingNow(true);
    try {
      await perform('delete');
    } finally {
      deletingRef.current = false;
      setDeletingNow(false);
    }
  }

  /** Opens the action's dialog; its confirm closes the dialog and then runs the action. */
  function ask(action, run) {
    openDialog({
      ...DIALOGS[action](user.username),
      maxWidth: 'sm',
      onConfirm: () => {
        closeDialog();
        void run();
      },
    });
  }

  return {
    actionError,
    busy,
    deletingNow,
    dialogElement,
    resetPassword: () => ask('reset', () => perform('reset')),
    disable: () => ask('disable', () => perform('disable')),
    marketingOptOut: () => ask('optOut', () => perform('optOut')),
    enable: () => { void perform('enable'); },
    deleteAccount: () => {
      if (!deletingRef.current) ask('delete', performDelete);
    },
    clearLock: () => ask('clearLock', () => perform('clearLock')),
    resend: () => { void perform('resend'); },
  };
}
