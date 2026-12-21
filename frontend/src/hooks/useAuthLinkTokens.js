import { useState, useEffect } from 'react';
import { takeLinkToken } from '../utils/oneTimeLinkToken.js';
import { takeInviteToken } from '../utils/inviteLinkToken.js';

/**
 * The sign-in gate's emailed-link state: the one-time tokens of the password-reset, email-verification and
 * waitlist-invitation links, and the effects that drop the two that a signed-in session makes moot.
 *
 * <p>Two emailed links arrive here with a one-time token (read, and stripped from the address,
 * once per page load by {@code takeLinkToken}), and they must not share state. A link
 * on {@code /reset} is a password reset ({@code resetToken}); a token on any other path
 * ({@code /verify}, or the legacy {@code /}) is an email verification ({@code verifyToken}). The
 * reset page is chosen BEFORE the token test, so a reader already signed in on this browser — the
 * usual case, the link is opened on the phone the account lives on — still gets it. The cleanup
 * effect below belongs to the verification token alone: the reset page clears its own token and
 * the URL itself, because an effect that cleared both whenever a stored token coexists with a URL
 * token would unmount the reset page before the reader could submit.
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
