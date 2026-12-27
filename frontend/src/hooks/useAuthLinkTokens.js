import { useState, useEffect } from 'react';
import { takeLinkToken, takeNewLinkToken } from '../utils/oneTimeLinkToken.js';
import { takeInviteToken, takeNewInviteToken } from '../utils/inviteLinkToken.js';
import followAddress from '../utils/followAddress.js';

/**
 * The sign-in gate's emailed-link state: the one-time tokens of the password-reset, email-verification and
 * waitlist-invitation links, and the effects that drop the two that a signed-in session makes moot.
 *
 * <p>Two emailed links arrive here with a one-time token (read, and stripped from the address,
 * by {@code takeLinkToken} on load), and they must not share state. A link
 * on {@code /reset} is a password reset ({@code resetToken}); a token on any other path
 * ({@code /verify}, or the legacy {@code /}) is an email verification ({@code verifyToken}). A third,
 * the waitlist invitation ({@code inviteToken}), is read by {@code takeInviteToken}.
 *
 * <p>A link opened in a tab already on its path changes only the fragment, so nothing reloads; the hook follows the
 * address and reads it ({@code takeNewLinkToken}, {@code takeNewInviteToken}). A reset link is taken signed in or
 * out, a verification or invitation link only when signed out (the address is cleaned either way). The two clearing
 * effects below belong to the verification and invitation tokens alone: the reset page clears its own token
 * and the URL itself, because an effect that cleared it whenever a stored token coexists with a URL
 * token would unmount the reset page before the reader could submit. Routing on these tokens, and
 * choosing the reset page ahead of the signed-in test, stay in {@code AuthGate}.
 *
 * @param {string|null} token the signed-in session's access token (from {@code useAuth}), or null when signed out
 * @param {function} [onNewLink] called when a reset or invitation link opened in this tab has been taken, so that
 *     the gate can leave whatever page it had chosen; keep its identity stable
 * @returns {{
 *   resetToken: string|null, setResetToken: function,
 *   verifyToken: string|null, setVerifyToken: function,
 *   inviteToken: string|null, setInviteToken: function
 * }} the three link tokens, each with its setter
 */
export function useAuthLinkTokens(token, onNewLink) {
  // /reset#token= is a reset link (the query form, `?token=`, is still read for links mailed
  // before the fragment form); read once, from the pathname it was opened on.
  const [resetToken, setResetToken] = useState(() => (
    window.location.pathname === '/reset' ? takeLinkToken() : null
  ));

  // Any other path with a token (the /verify#token= link, the older /verify?token= form, or the
  // legacy /?token=) is email verification; cleared once consumed.
  const [verifyToken, setVerifyToken] = useState(() => (
    window.location.pathname === '/reset' ? null : takeLinkToken()
  ));

  // A waitlist invitation (`/register#invite=`, lifted from the address once per page load) opens the
  // registration form with the token. A signed-in browser ignores it (cleared below).
  const [inviteToken, setInviteToken] = useState(() => takeInviteToken());

  // The hash as first rendered, so that a move made before the listening starts is still followed.
  const [seenHash] = useState(() => window.location.hash);

  // A link opened in a tab already on its path changes only the fragment, so nothing reloads. The address is
  // stripped whoever is reading.
  useEffect(() => {
    function takeReset() {
      const next = takeNewLinkToken();
      if (!next) return;
      setResetToken(next);
      onNewLink?.();
    }
    function takeVerify() {
      const next = takeNewLinkToken();
      if (next && !token) setVerifyToken(next);
    }
    // Signed in (registration's HOME and Welcome steps included) an invitation is ignored.
    function takeInvite() {
      const next = takeNewInviteToken();
      if (!next || token) return;
      setInviteToken(next);
      onNewLink?.();
    }
    const readers = { '/reset': takeReset, '/verify': takeVerify, '/register': takeInvite };
    function onHashChange() {
      readers[window.location.pathname]?.();
    }
    return followAddress(seenHash, onHashChange);
  }, [token, seenHash, onNewLink]);

  // Once authenticated, clear any leftover verify token from URL and state.
  // RegisterPage unmounts before its own cleanup can run, so we handle it here.
  useEffect(() => {
    if (token && verifyToken) {
      window.history.replaceState({}, '', '/');
      // One-time cleanup coupled to the history side effect above: clear the
      // consumed verify token so RegisterPage stops rendering in verify mode.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setVerifyToken(null);
    }
  }, [token, verifyToken]);

  useEffect(() => {
    if (token && inviteToken) {
      // An invitation is for a signed-out reader: once a session exists it must not resurface at sign-out.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setInviteToken(null);
    }
  }, [token, inviteToken]);

  return { resetToken, setResetToken, verifyToken, setVerifyToken, inviteToken, setInviteToken };
}
