/**
 * Reads the one-time token of an emailed link (verification, password reset) from the page's URL
 * and removes it from the address bar: once when the page loads, and again for a link opened in a tab already on its page.
 *
 * <p>The token is a credential. Left in the address it rides in every `Referer` the page sends and
 * in browser history, so it is lifted into memory before React renders and the address is rewritten
 * without it (docs/engineering/token-log-redaction-plan.md, step 2).
 *
 * <p>The fragment (`#token=`) is read first and the query (`?token=`) second, so links mailed in
 * either form work. The backend mails the fragment form; the query is still read for links mailed before that release.
 * Like the query form, `#token=` is accepted on any path (the legacy `/?token=` verification link
 * relies on that).
 */

import splitLinkPair from './linkPair.js';

/** The newest token read, kept for the life of the page; `undefined` until first read. */
let memo;

const PAIR = 'token=';

/**
 * Returns the link token, reading and stripping it from the URL on the first call only.
 *
 * <p>History is touched only when a token pair was present, and only `token=` pairs are removed (all of
 * them, so a duplicate cannot linger), as text: the fragment is never round-tripped through {@code URLSearchParams}, which would mangle
 * the app's own {@code #manage/<tab>} routes. An emptied query or fragment drops its `?` / `#`.
 *
 * @returns {string|null} the token, or null when the URL carried none
 */
export function takeLinkToken() {
  if (memo === undefined) {
    memo = liftToken();
  }
  return memo;
}

/**
 * Reads and strips a token that arrived after the page loaded: an emailed link opened in a tab already on its path
 * changes only the fragment, so no load reads it. A URL with no token leaves the remembered one alone.
 *
 * @returns {string|null} the new token, or null when the URL carried none
 */
export function takeNewLinkToken() {
  const token = liftToken();
  if (token) {
    memo = token;
  }
  return token;
}

/** A `+` in a token pair is a space, as in a query string. */
const plusAsSpace = (value) => value.replace(/\+/g, ' ');

/** The token in the address, which is rewritten without it. */
function liftToken() {
  const { pathname, search, hash } = window.location;
  const fromHash = splitLinkPair(hash.slice(1), PAIR, plusAsSpace);
  const fromQuery = splitLinkPair(search.slice(1), PAIR, plusAsSpace);
  const token = fromHash.value || fromQuery.value || null;

  if (fromHash.found || fromQuery.found) {
    // Strip every token= pair present, whichever form won, so none is left in the address.
    const newSearch = fromQuery.found ? (fromQuery.rest ? `?${fromQuery.rest}` : '') : search;
    const newHash = fromHash.found ? (fromHash.rest ? `#${fromHash.rest}` : '') : hash;
    window.history.replaceState(window.history.state, '', `${pathname}${newSearch}${newHash}`);
  }
  return token;
}

/** Test-only: forgets the memo so the next {@link takeLinkToken} reads the URL again. */
export function resetLinkTokenForTests() {
  memo = undefined;
}
