/**
 * The pure steps behind `useOutcomeRatings`: key building, entry shaping, and the merge / rollback of the
 * `mine` map. None of them touches React, a ref or the network; each takes the map (or set) it works on
 * and returns the next one, never changing its input except where a function says so.
 */

/**
 * The key a rating lives under: `"<locationId>|<date>|<SUNRISE|SUNSET>"`.
 *
 * @param {number|string} locationId
 * @param {string} date `YYYY-MM-DD`
 * @param {string} eventType
 * @returns {string}
 */
export function rowKey(locationId, date, eventType) {
  return `${locationId}|${date}|${eventType}`;
}

/**
 * A `mine` entry. The `seen` tag is carried only when there is one, so an untagged rating is exactly
 * the `{rating, updatedAt}` it has always been.
 *
 * @param {?number} rating
 * @param {?string} updatedAt
 * @param {?string} seen
 * @returns {{rating: ?number, updatedAt: ?string, seen?: string}}
 */
export function entry(rating, updatedAt, seen) {
  return seen ? { rating, updatedAt, seen } : { rating, updatedAt };
}

/**
 * The tag the server will hold after a write, so the optimistic value matches what comes back:
 * a tag sent (or an explicit null) is taken as it stands; with none sent the earlier tag is KEPT, unless
 * it cannot stand beside the new rating (`NOT_SEEN` goes with a null rating only, a sighting with a star
 * only), in which case it goes. The same rule as `OutcomeRatingService`.
 *
 * @param {?string} previous the tag held before
 * @param {?number} rating the rating being written
 * @param {string|null|undefined} requested the tag sent: undefined = not sent
 * @returns {?string}
 */
export function settledSeen(previous, rating, requested) {
  if (requested !== undefined) return requested;
  if (!previous) return null;
  return (previous === 'NOT_SEEN') === (rating == null) ? previous : null;
}

/**
 * The `mine` map a read's rows describe.
 *
 * @param {*} rows the response body; anything but an array reads as no rows
 * @returns {Map<string, {rating: ?number, updatedAt: ?string, seen?: string}>}
 */
export function entriesFromRows(rows) {
  const fresh = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    fresh.set(
      rowKey(row.locationId, row.eventDate, row.eventType),
      entry(row.rating ?? null, row.updatedAt ?? null, row.seen),
    );
  }
  return fresh;
}

/**
 * Lets a key written since a read began keep what the writes decided: for each key touched after the
 * read started (or still being written), the local entry replaces the read's, or the read's is dropped
 * when there is no local one. CHANGES {@code fresh} in place and returns it.
 *
 * @param {Map} fresh the map the read built
 * @param {Map<string, number>} touchedAt per key, the clock of its last touch
 * @param {Map<string, number>} latestWrite per key, the sequence of its newest write still in flight
 * @param {number} startedAt the touch clock when the read began
 * @param {Map} local the `mine` map as it stands now
 * @returns {Map}
 */
export function keepLocalWrites(fresh, touchedAt, latestWrite, startedAt, local) {
  for (const [key, at] of touchedAt) {
    if (at <= startedAt && !latestWrite.has(key)) continue;
    const held = local.get(key);
    if (held) fresh.set(key, held); else fresh.delete(key);
  }
  return fresh;
}

/** Whether two records say the same thing. */
function sameEntry(a, b) {
  return a?.rating === b?.rating && a?.updatedAt === b?.updatedAt && a?.seen === b?.seen;
}

/**
 * The failed keys a landed read leaves standing: one whose record it changed did save after all (the write landed and
 * its answer was lost). The SAME set comes back when nothing is dropped.
 *
 * @param {Set<string>} failed
 * @param {Map} before `mine` as it stood
 * @param {Map} after `mine` as the read leaves it
 * @returns {Set<string>}
 */
export function stillFailed(failed, before, after) {
  const kept = [...failed].filter((key) => sameEntry(before.get(key), after.get(key)));
  return kept.length === failed.size ? failed : new Set(kept);
}

/**
 * A copy of {@code mine} with one key set.
 *
 * @param {Map} mine
 * @param {string} key
 * @param {object} value
 * @returns {Map}
 */
function withEntry(mine, key, value) {
  const next = new Map(mine);
  next.set(key, value);
  return next;
}

/**
 * The `mine` map the instant a write starts: the key holds the new rating, the old `updatedAt`, and the
 * tag the server will settle on.
 *
 * @param {Map} mine
 * @param {string} key
 * @param {?object} before the entry the key held when the write began
 * @param {?number} value the rating being written
 * @param {string|null|undefined} seen the tag sent
 * @returns {Map}
 */
export function optimisticMine(mine, key, before, value, seen) {
  return withEntry(mine, key, entry(
    value,
    before?.updatedAt ?? null,
    settledSeen(before?.seen ?? null, value, seen),
  ));
}

/**
 * The `mine` map once the server has answered a write. A response carrying a rating is the server's word
 * on the rating, `updatedAt` and tag; a response that carries none (an older server, a test double)
 * falls back to what the write meant.
 *
 * @param {Map} mine
 * @param {string} key
 * @param {?object} before the entry the key held when the write began
 * @param {object} written `{dto, value, seen}`: the response body, the rating written, the tag sent
 * @returns {Map}
 */
export function storedMine(mine, key, before, { dto, value, seen }) {
  const answered = dto && 'rating' in dto;
  return withEntry(mine, key, entry(
    answered ? (dto.rating ?? null) : value,
    dto?.updatedAt ?? null,
    answered ? dto.seen : settledSeen(before?.seen ?? null, value, seen),
  ));
}

/**
 * The `mine` map after a failed write: the value the key held before the first in-flight write, or no
 * key at all when there was none.
 *
 * @param {Map} mine
 * @param {string} key
 * @param {?object} previous the entry to restore, or null for none
 * @returns {Map}
 */
export function rolledBackMine(mine, key, previous) {
  if (previous) return withEntry(mine, key, previous);
  const next = new Map(mine);
  next.delete(key);
  return next;
}

/**
 * The set with {@code key} in or out. The SAME set comes back when nothing changes, so a state setter
 * given it does not re-render.
 *
 * @param {Set<string>} current
 * @param {string} key
 * @param {boolean} on
 * @returns {Set<string>}
 */
export function toggledSet(current, key, on) {
  if (current.has(key) === on) return current;
  const next = new Set(current);
  if (on) next.add(key); else next.delete(key);
  return next;
}

/**
 * The tag a star save sends: "didn't see it" (a null rating) with no tag given carries NOT_SEEN; anything
 * else is passed as it stands (undefined keeps the earlier tag).
 *
 * @param {?number} value
 * @param {string|null|undefined} seen
 * @returns {string|null|undefined}
 */
export function starSeen(value, seen) {
  return seen === undefined && value == null ? 'NOT_SEEN' : seen;
}

/**
 * Whether {@code date} lies in the range a read has landed for.
 *
 * @param {{from: string, to: string}} range
 * @param {string} date
 * @returns {boolean}
 */
function inRange(range, date) {
  return date >= range.from && date <= range.to;
}

/**
 * Whether a block may be offered for an event date: a rewound or never-read hook covers nothing, a LITE
 * reader (who cannot write and re-reads nothing) is covered everywhere after the first read, anyone
 * else only inside the range read.
 *
 * @param {boolean} rewound
 * @param {boolean} isLite
 * @param {?{from: string, to: string}} loadedRange
 * @param {string} date
 * @returns {boolean}
 */
export function coversDate(rewound, isLite, loadedRange, date) {
  if (rewound || loadedRange == null) return false;
  if (isLite) return true;
  return inRange(loadedRange, date);
}

/**
 * Whether the server was actually asked about an event date: the date lies in the range a read has
 * landed for, for every role.
 *
 * @param {boolean} rewound
 * @param {?{from: string, to: string}} loadedRange
 * @param {string} date
 * @returns {boolean}
 */
export function wasReadDate(rewound, loadedRange, date) {
  if (rewound || loadedRange == null) return false;
  return inRange(loadedRange, date);
}
