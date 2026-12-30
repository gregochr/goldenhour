/**
 * The suites' one viewport: a `matchMedia` that evaluates the queries the app uses (`(max-width: Npx)`,
 * `(min-width: Npx)`, the height forms, `(orientation: …)`, joined with `and` and, as the phone layout's is, with a comma) against a window a
 * test sets and moves. A width below 640 is given a phone's portrait height unless a test says otherwise; from 640 a
 * landscape one, so orientation only changes an answer when a test names a height.
 *
 * <p>jsdom has no layout, so a breakpoint can only be tested by what the code DOES at a width — and
 * that needs a `matchMedia` that answers by width. `setup.js`'s default answers "no match" to
 * everything (the desktop branch); this replaces it for one test and {@link resetViewport} puts it
 * back. Queries it does not understand answer "no match", which is the same fail-quiet direction.
 */

const original = typeof window === 'undefined' ? null : window.matchMedia;

/** The height a window gets when a test names none. */
const defaultHeight = (width) => (width < 640 ? 844 : Math.min(768, Math.round(width * 0.6)));

/** Whether one `(min|max-width|height: Npx)` or `(orientation: …)` clause holds. */
function clauseMatches(clause, width, height) {
  const orientation = /\(\s*orientation:\s*(portrait|landscape)\s*\)/.exec(clause);
  if (orientation) return (height >= width) === (orientation[1] === 'portrait');
  const m = /\(\s*(min|max)-(width|height):\s*(\d+(?:\.\d+)?)px\s*\)/.exec(clause);
  if (!m) return false;
  const size = m[2] === 'width' ? width : height;
  const limit = Number(m[3]);
  return m[1] === 'min' ? size >= limit : size <= limit;
}

/** Whether a whole query holds in the window: comma-separated alternatives, each clauses joined by `and`. */
function queryMatches(query, width, height) {
  // Blank runs are collapsed first: splitting on "blanks, and, blanks" in one regex is quadratic in a long run.
  return query.split(',').some((alternative) => alternative.trim().split(/\s+/).join(' ').split(' and ')
    .every((clause) => clauseMatches(clause, width, height)));
}

/**
 * Installs the window-aware `matchMedia` and returns a handle to move the window.
 *
 * @param {number} width the starting width in CSS px
 * @param {number} [height] the starting height; see {@link defaultHeight}
 * @returns {{resize: function(number, function=, number=): void, width: number, height: number}}
 */
export function installViewport(width, height = defaultHeight(width)) {
  const handle = { width, height };
  const lists = new Set();
  window.innerWidth = width;
  window.innerHeight = height;
  window.matchMedia = (query) => {
    const list = {
      media: query,
      get matches() { return queryMatches(query, handle.width, handle.height); },
      onchange: null,
      lastMatches: queryMatches(query, handle.width, handle.height),
      handlers: new Set(),
      addEventListener(type, fn) { if (type === 'change') list.handlers.add(fn); },
      removeEventListener(type, fn) { if (type === 'change') list.handlers.delete(fn); },
      addListener() {},
      removeListener() {},
      dispatchEvent() { return false; },
    };
    lists.add(list);
    return list;
  };
  // `deliver` wraps each list's notification. A browser renders between two lists' `change` events, so a
  // test crossing two breakpoints at once passes `act` here to see the renders in between.
  handle.resize = (next, deliver = (notify) => notify(), nextHeight = defaultHeight(next)) => {
    handle.width = next;
    handle.height = nextHeight;
    window.innerWidth = next;
    window.innerHeight = nextHeight;
    lists.forEach((list) => {
      // A real MediaQueryList fires `change` only when `matches` changes; so does this.
      const before = list.lastMatches;
      const matches = queryMatches(list.media, next, nextHeight);
      list.lastMatches = matches;
      if (matches !== before) {
        deliver(() => list.handlers.forEach((fn) => fn({ matches, media: list.media })));
      }
    });
  };
  return handle;
}

/** Puts back the `matchMedia` that was there before the first {@link installViewport}. */
export function resetViewport() {
  if (original) window.matchMedia = original;
  window.innerWidth = 1024;
  window.innerHeight = 768;
}
