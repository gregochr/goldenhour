/**
 * The one way an emailed link's `key=value` pair is found in a query or fragment body, shared by the two token
 * readers (`oneTimeLinkToken.js`, `inviteLinkToken.js`). It works on text: a fragment is never round-tripped through
 * {@code URLSearchParams}, which would mangle the app's own {@code #manage/<tab>} and {@code #map/...} routes.
 */

/**
 * Finds `pair` values in a `&`-separated string.
 *
 * @param {string} raw a query or fragment body, without its leading `?` or `#`
 * @param {string} pair the key and its `=`, such as `token=`
 * @param {(value: string) => string} [prepare] applied to the value before it is percent-decoded
 * @returns {{found: boolean, value: string|null, rest: string}} whether a pair was present, the decoded value of the
 *     first (null when empty) and the text with every such pair removed
 */
export default function splitLinkPair(raw, pair, prepare = (value) => value) {
  const parts = raw.split('&');
  const first = parts.find((p) => p.startsWith(pair));
  if (first === undefined) {
    return { found: false, value: null, rest: raw };
  }
  let value = first.slice(pair.length);
  try {
    value = decodeURIComponent(prepare(value));
  } catch {
    // A malformed escape: keep the raw text rather than lose the token.
  }
  return { found: true, value: value || null, rest: parts.filter((p) => !p.startsWith(pair)).join('&') };
}
