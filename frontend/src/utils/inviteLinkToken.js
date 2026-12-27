/**
 * Reads the waitlist-invitation token of an emailed link (`<app>/register#invite=<token>`) from the page's
 * URL and removes it from the address bar: once when the page loads, and again for a link opened in a tab already on
 * its page.
 *
 * <p>Modelled on `oneTimeLinkToken.js`: the token is a credential, so it is lifted into memory before React
 * renders and the address is rewritten without it. It is its own reader, not a mode of `takeLinkToken`,
 * because that one's `token=` pair is an email-verification or password-reset link and the app routes those
 * differently. Only the fragment form is read (the backend mails nothing else), and only `invite=` pairs are
 * removed, as text, so a neighbouring `#manage/<tab>` route is never mangled.
 */

import splitLinkPair from './linkPair.js';

/** The newest token read, kept for the life of the page; `undefined` until first read. */
let memo;

const PAIR = 'invite=';

/**
 * Returns the invitation token, reading and stripping it from the URL on the first call only.
 *
 * @returns {string|null} the token, or null when the URL carried none
 */
export function takeInviteToken() {
  if (memo === undefined) {
    memo = liftToken();
  }
  return memo;
}

/**
 * Reads and strips an invitation that arrived after the page loaded (opened in a tab already on its path, so only the
 * fragment changed). A URL with no token leaves the remembered one alone.
 *
 * @returns {string|null} the new token, or null when the URL carried none
 */
export function takeNewInviteToken() {
  const token = liftToken();
  if (token) {
    memo = token;
  }
  return token;
}

/** The invitation in the address, which is rewritten without it. */
function liftToken() {
  const { pathname, search, hash } = window.location;
  const { found, value, rest } = splitLinkPair(hash.slice(1), PAIR);
  if (found) {
    window.history.replaceState(window.history.state, '', `${pathname}${search}${rest ? `#${rest}` : ''}`);
  }
  return value;
}

/** Test-only: forgets the memo so the next {@link takeInviteToken} reads the URL again. */
export function resetInviteTokenForTests() {
  memo = undefined;
}
