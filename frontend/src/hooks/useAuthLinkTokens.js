import { useState, useEffect } from 'react';
import { takeLinkToken, takeNewLinkToken } from '../utils/oneTimeLinkToken.js';
import { takeInviteToken } from '../utils/inviteLinkToken.js';
import followAddress from '../utils/followAddress.js';

/**
 * The sign-in gate's emailed-link state: the one-time tokens of the password-reset, email-verification and
 * waitlist-invitation links, and the effects that drop the two that a signed-in session makes moot.
 *
 * <p>Two emailed links arrive here with a one-time token (read, and stripped from the address,
 * by {@code takeLinkToken} on load, and a second verification link pasted into the tab by
 * {@code takeNewLinkToken}), and they must not share state. A link
 * on {@code /reset} is a password reset ({@code resetToken}); a token on any other path
 * ({@code /verify}, or the legacy {@code /}) is an email verification ({@code verifyToken}). A third,
 * the waitlist invitation ({@code inviteToken}), is read by {@code takeInviteToken}. The two clearing
 * effects below belong to the verification and invitation tokens alone: the reset page clears its own token
 * and the URL itself, because an effect that cleared it whenever a stored token coexists with a URL
 * token would unmount the reset page before the reader could submit. Routing on these tokens, and
 * choosing the reset page ahead of the signed-in test, stay in {@code AuthGate}.
 *
 * @param {string|null} token the signed-in session's access token (from {@code useAuth}), or null when signed out
 * @returns {{
 *   resetToken: string|null, setResetToken: function,
 *   verifyToken: string|null, setVerifyToken: function,
 *   inviteToken: string|null, setInviteToken: function
 * }} the three link tokens, each with its setter
 */
export function useAuthLinkTokens(token) {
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

  // A second link pasted into the tab already on /verify changes only the fragment, so nothing reloads. Strip
  // the address whoever is reading; only a signed-out reader has anything to verify.
  useEffect(() => {
    function onHashChange() {
      if (window.location.pathname !== '/verify') return;
      const next = takeNewLinkToken();
      if (next && !token) setVerifyToken(next);
    }
    return followAddress(seenHash, onHashChange);
  }, [token, seenHash]);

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
