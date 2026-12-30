import { originAction } from './planOrigin.js';
import { lookupForWindow, outsideLabel } from './locationSheet.js';
import { isRuledOut } from './standDown.js';
import { formatDriveDuration } from './briefingDisplay.js';
import { verdictScopeText } from './reachLens.js';
import { favouriteFirst, YOUR_PLACES } from './favourites.js';
import { formatDate } from './intlFormat.js';

/**
 * The Plan tab's search — one box over three kinds of thing (plan §4.8).
 *
 * <h2>The resting list is windows only, and that is a decision rather than a gap</h2>
 *
 * <p>The prototype rests on a "Recent locations" group; this app has no recency store and none is
 * planned (§9.11, shipped windows-only). Regions are absent at rest on the prototype's own
 * reasoning — the map is the region picker now — but match the moment they are typed. So the
 * resting list is the rendered windows (up to eight), which are the one group that is both small and complete: every
 * row is somewhere the reader can already see, so the list is a shortcut rather than a catalogue.
 *
 * <h2>Ranking: exact first, one typo forgiven after (F2)</h2>
 *
 * <p>Each group runs an exact pass (the substring match below), then a fuzzy pass over only the rows the exact
 * pass rejected: every query word is found exactly or, when it has 5+ letters, one slip away (a swapped pair, a
 * missing, an extra or a wrong letter), and at least one word needed the slip. Fuzzy rows follow the exact ones,
 * carry no {@code <mark>} (a typed word is not in the label), and the cap of eight is applied AFTER the merge so a
 * typo never displaces an exact match. Words under 5 letters stay exact ({@code st}, {@code bay}). Areas match on
 * their name and on the aliases the directory serves, so {@code roman wall} finds Hadrian's Wall.
 *
 * <h2>Matching is a plain substring over a folded string, on purpose</h2>
 *
 * <p>The catalogue is ~200 locations and ~10 regions and the box re-filters on every keystroke, so
 * anything cleverer would be optimising a list that fits on one screen. What it does buy is stated
 * in each builder: a window is searchable by every word a reader might use for it (the weekday, the
 * event, and the relative day words the card itself prints), because "thursday sunset", "tonight"
 * and "tomorrow" are all things the design's own copy says out loud.
 *
 * <h2>Folding, and the reversal M3 made to it</h2>
 *
 * <p>This module used to fold with {@code toLowerCase} and whitespace collapse and nothing else, on
 * the argument that "stripping punctuation would make 'stmarys' match, which nobody types". The
 * design bundle disagrees by name — it lists {@code st marys}, {@code stmarys} and the accented and
 * ampersanded forms as queries that must find their places — and the argument's own premise was
 * wrong: a reader typing a place from memory is exactly the reader who leaves the apostrophe out.
 * So {@link fold} now also strips accents, turns {@code &} into {@code and}, folds {@code saint} to
 * {@code st}, and treats {@code ' - . ,} as spaces; a second, whitespace-blind pass catches
 * {@code stmarys}. A PLACE's aliases ({@code bait island} → St Mary's) are still NOT here: they need
 * a store the client does not hold, and inventing a client-side list would put a roster fact in the frontend.
 * An AREA's aliases are served with the directory, so they are matched (see above).
 *
 * <p><b>Highlighting runs on a different, narrower fold</b> — {@code foldPlain}, which is 1:1 or
 * 1:0 <em>per source character</em> and therefore can carry an index map back to the original
 * string. (It shortens strings — an apostrophe and a run of spaces both collapse — but it never
 * emits a character that came from more than one source character, which is the property the map
 * needs.) The wide fold has no such property: {@code &} → {@code and} and {@code saint} → {@code st}
 * each emit from nothing and from two characters respectively, so a match position in the folded
 * text names no single span of the label. A row matched only by the wide fold is shown with no
 * {@code <mark>} rather than with a guessed one — the row is still the answer, and a mark in the
 * wrong place is worse than none.
 */

/** How many rows of one kind the dropdown will offer. Enough to choose from, not to browse. */
export const MAX_RESULTS_PER_GROUP = 8;

/**
 * Punctuation this treats as a word break rather than as a character.
 *
 * <p>Apostrophes (both kinds — a roster typed on a Mac has {@code ’}), hyphens (all three widths),
 * full stops, commas and slashes. Everything else survives: a digit or a letter is something a
 * reader meant to type.
 */
const BREAKS = /['’.,/\u2010\u2011\u2012\u2013\u2014-]/;

/**
 * The narrow fold, with a map from each output character back to its source index.
 *
 * <p>Every rule here is 1:1 or 1:0 on characters, which is what makes the map possible: lower-case,
 * strip combining marks (per character, so the index stays aligned — normalising the WHOLE string
 * to NFD first would shift every index after the first accent), turn a break character or run of
 * whitespace into one space, and drop leading and trailing spaces.
 *
 * @param {*} value anything printable
 * @returns {{text: string, map: number[]}} the folded text, and per output char its source index
 */
function foldPlain(value) {
  const src = String(value ?? '');
  const out = [];
  const map = [];
  let pendingSpace = false;
  for (let i = 0; i < src.length; i += 1) {
    // Per character, so one accented letter cannot move every index after it.
    const bare = src[i].normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (bare === '' ) continue;
    if (/\s/.test(bare) || BREAKS.test(bare)) {
      // Never leading: `pendingSpace` is only honoured once something real follows it, which is
      // what makes this a trim as well as a collapse.
      if (out.length > 0) pendingSpace = true;
      continue;
    }
    if (pendingSpace) { out.push(' '); map.push(i); pendingSpace = false; }
    for (const ch of bare) { out.push(ch); map.push(i); }
  }
  return { text: out.join(''), map };
}

/**
 * The wide fold — what MATCHING runs on. Narrow fold, plus the two length-changing rewrites.
 *
 * <p>{@code saint} is bounded by {@code \b} so "Saintfield" is untouched; the narrow fold has
 * already reduced every separator to a single space, so the boundary is unambiguous here in a way
 * it would not be on the raw string.
 *
 * @param {*} value anything printable
 * @returns {string} the folded text
 */
export function fold(value) {
  return foldPlain(value).text
    .replace(/&/g, 'and')
    .replace(/\bsaint\b/g, 'st');
}

/** The same string with no spaces at all — the pass that lets `stmarys` find `St Mary's`. */
const compact = (value) => value.replace(/ /g, '');

/**
 * Whether a folded haystack answers a folded needle, by either pass.
 *
 * @param {string} hay   a {@link fold}ed candidate
 * @param {string} q     a {@link fold}ed query; empty matches everything
 * @returns {boolean} true when the query is found
 */
export function matches(hay, q) {
  if (q === '') return true;
  return hay.includes(q) || compact(hay).includes(compact(q));
}

/**
 * Where a query lands inside a label, as a range into the ORIGINAL string — or null.
 *
 * <p>Null for the two cases a mark would be a lie: an empty query, and a row that only matched
 * under the wide fold's rewrites (see the module comment). The end is exclusive and is taken from
 * the LAST matched character's source index plus one rather than from the next character's,
 * because the next character may be a break the fold dropped — {@code mary} against
 * {@code St Mary's} would otherwise swallow the apostrophe.
 *
 * <p>⚠️ The end then walks FORWARD over any combining marks. {@code foldPlain} strips them, so on a
 * name stored decomposed — {@code e} + {@code U+0301} rather than {@code é}, which is what a name
 * typed on a Mac and round-tripped through some pipelines looks like — the accent occupies its own
 * source index and appears in no map entry. Without the walk the mark would end on the base letter
 * and the acute would render outside the {@code <mark>}, orphaned onto the boundary.
 *
 * @param {string} label the string as rendered
 * @param {string} query what the reader typed, unfolded
 * @returns {?[number, number]} start and end indices into {@code label}
 */
export function matchRange(label, query) {
  const needle = foldPlain(query).text;
  if (needle === '') return null;
  const { text, map } = foldPlain(label);
  const at = text.indexOf(needle);
  if (at < 0) return null;
  let end = map[at + needle.length - 1] + 1;
  while (end < label.length && /[\u0300-\u036f]/.test(label[end])) end += 1;
  return [map[at], end];
}

/**
 * The glyph column, by kind. The bundle's own three characters, and they are decorative: every row
 * announces its kind through its group heading, so these are `aria-hidden` at the render.
 */
const GLYPH = { location: '◇', region: '◎', window: '◷', area: '▦' };

/** A window's caption: its printed label, else its weekday and event ("Thu sunset"). */
function windowCaption(card) {
  return card.label || `${card.dow} ${card.sunrise ? 'sunrise' : 'sunset'}`;
}

/**
 * One place's rating for one window, or null when there is nothing to show.
 *
 * <p>An away day's slots are collected and never evaluated, so even a stale row for one must not
 * become a forecast for a night nobody forecast — the sheet's own rule, restated here because
 * this walk does not go through it.
 *
 * @param {object}  spot       a heat spot
 * @param {?object} card       a strip descriptor
 * @param {object}  scoreIndex from {@code buildScoreIndex}
 * @returns {?number} the rating, or null for an empty or away card or an unrated window
 */
function windowRatingFor(spot, card, scoreIndex) {
  if (!card || card.away) return null;
  const hit = lookupForWindow(scoreIndex, spot?.id ?? null, spot?.name ?? '', card.date, card.targetType);
  return hit?.rating ?? null;
}

/**
 * The best rated window this ONE location has, and which window it is.
 *
 * <p>⚠️ It aggregates nothing across locations, which is what keeps it inside P8's recorded licence
 * rather than reopening Rule 1: it is a max over one place's own windows, the same shape
 * the place card shows for the window this row opens. Ties break earliest, because
 * the walk is in render order and the comparison is strict.
 *
 * <p>⚠️ <b>The sky-subject gate fronts it</b> (ground rule 12). {@code buildHeatSpots} keeps a
 * waterfall or a wood in the catalogue and nulls only its {@code scores}, carrying
 * {@code skySubject: false} to say why — but this walk reads the RAW score rows, so without the
 * check a waterfall would name a window in the box beside a field that refuses to paint
 * it. A spot that predates the flag (undefined) is treated as a sky subject, which is what the rest
 * of the arm does with an unset boolean.
 *
 * <p>It deliberately does NOT apply the sheet's "a max over one is not a comparison" rule, and the
 * difference is that the sheet labels its row "best" while this one names the window. With a single
 * rated window, naming it is simply true; "best" would claim a ranking that never ran.
 *
 * @param {object}  spot       a heat spot
 * @param {Array}   windows    the strip's descriptors, in render order
 * @param {?object} scoreIndex from {@code buildScoreIndex} — id-first, name-fallback
 * @returns {?{rating: number, label: string, date: string, targetType: string}} the figure, its caption and the
 *          window it belongs to (Your places opens the map on it), or null
 */
export function topWindowFor(spot, windows, scoreIndex) {
  if (!scoreIndex || spot?.skySubject === false) return null;
  let best = null;
  for (const card of windows || []) {
    const rating = windowRatingFor(spot, card, scoreIndex);
    if (rating == null) continue;
    if (!best || rating > best.rating) {
      best = {
        rating,
        label: windowCaption(card),
        date: card.date,
        targetType: card.targetType,
      };
    }
  }
  return best;
}

/**
 * Whether the weather ruled this place out in every window it has an answer for: at least one ruled out and none
 * unrated (a rated window means it has a figure to say instead). Away days are not forecast, so they do not count.
 *
 * @param {object}  spot       a heat spot
 * @param {?Array}  windows    the strip's descriptors
 * @param {?object} scoreIndex from {@code buildScoreIndex}
 * @returns {boolean}
 */
export function onlyRuledOut(spot, windows, scoreIndex) {
  if (!scoreIndex || spot?.skySubject === false) return false;
  const answers = (windows || []).filter((card) => card && !card.away)
    .map((card) => lookupForWindow(scoreIndex, spot?.id ?? null, spot?.name ?? '', card.date, card.targetType));
  return answers.length > 0 && answers.every(isRuledOut);
}

/**
 * A sub-line's clauses, dropping the unknown ones and normalising a bare string to a toneless part.
 *
 * @param {Array<?(string|{text: string, tone: string})>} parts the clauses, in the order they read
 * @returns {Array<{text: string, tone: ?string}>} what the renderer draws
 */
const clauses = (parts) => parts
  .filter(Boolean)
  .map((part) => (typeof part === 'string' ? { text: part, tone: null } : { tone: null, ...part }));

/** A query word needs at least this many letters before one slip is forgiven: `st` and `bay` stay exact. */
const MIN_FUZZY_LETTERS = 5;

/**
 * Whether two strings differ by at most one slip: an adjacent pair swapped, a letter missing, an extra letter, or
 * a wrong letter. Equal strings are within one slip.
 *
 * @param {string} a the query word
 * @param {string} b a candidate fragment
 * @returns {boolean} true when at most one slip separates them
 */
export function withinOneSlip(a, b) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
  if (a.length === b.length) {
    // One wrong letter, or an adjacent pair swapped.
    return a.slice(i + 1) === b.slice(i + 1)
      || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
  }
  const [longer, shorter] = a.length > b.length ? [a, b] : [b, a];
  return longer.slice(i + 1) === shorter.slice(i);
}

/** Whether a word of 5+ letters is one slip away from some stretch of one word of the haystack. */
function fuzzyWordHits(word, hay) {
  return hay.split(' ').some((token) => {
    for (let len = word.length - 1; len <= word.length + 1; len += 1) {
      for (let at = 0; at + len <= token.length; at += 1) {
        if (withinOneSlip(word, token.slice(at, at + len))) return true;
      }
    }
    return false;
  });
}

/**
 * Whether a folded haystack answers a folded query only once a typo is forgiven: every query word is found
 * exactly or (when it has 5+ letters) one slip away, and at least one needed the slip. A query that matched
 * exactly never lands here (the exact pass already took it), and a word under 5 letters never slips.
 *
 * @param {string} hay a {@link fold}ed candidate
 * @param {string} q   a {@link fold}ed, non-empty query
 * @returns {boolean} true when the row is a fuzzy match
 */
export function fuzzyMatches(hay, q) {
  let slipped = false;
  for (const word of q.split(' ').filter(Boolean)) {
    if (hay.includes(word)) continue;
    if (word.length >= MIN_FUZZY_LETTERS && fuzzyWordHits(word, hay)) {
      slipped = true;
    } else {
      return false;
    }
  }
  return slipped;
}

/**
 * Orders one group's candidates: the exact matches in catalogue order, then the fuzzy matches the exact pass
 * rejected, and only THEN the cap. Capping after the merge is what lets neither pass drop the other, and a typo
 * can never push an exact match out of the group.
 *
 * @param {Array}    items   the group's candidates, in catalogue order
 * @param {string}   q       the folded query ('' matches everything and is never fuzzy)
 * @param {Function} textsOf the folded strings an item answers to (its name, its aliases, ...)
 * @param {?Function} [isFavourite] whether an item is one the reader bookmarked; a tie-break inside each tier only
 * @returns {Array<{item: *, fuzzy: boolean}>} at most {@link MAX_RESULTS_PER_GROUP} rows
 */
function rankMatches(items, q, textsOf, isFavourite = null) {
  const exact = [];
  const rest = [];
  for (const item of items) {
    (textsOf(item).some((text) => matches(text, q)) ? exact : rest).push(item);
  }
  const fuzzy = q === '' ? [] : rest.filter((item) => textsOf(item).some((text) => fuzzyMatches(text, q)));
  // Your places (F4, D4): a bookmarked row goes first WITHIN its own tier, and only rows that already matched are here.
  // Exact rows stay ahead of fuzzy ones whatever is bookmarked, and it all happens before the cap of eight.
  return [
    ...favouriteFirst(exact, isFavourite).map((item) => ({ item, fuzzy: false })),
    ...favouriteFirst(fuzzy, isFavourite).map((item) => ({ item, fuzzy: true })),
  ].slice(0, MAX_RESULTS_PER_GROUP);
}

/** What an area row reads as: the kind the directory names, never a verdict. */
const AREA_KIND_LABEL = { SUB_REGION: 'Sub-region', NAMED: 'Named area' };

/**
 * One area's figure for the windows the strip shows: the window with the highest top rating (the first in render
 * order on a tie), else the first window that has any member rated or gated.
 *
 * <p>Never a verdict and never "the best of the area": it is the served per-reader outlook
 * ({@code GET /api/areas/outlook}), a count and a top figure with the window it belongs to. Away days and
 * windows the strip does not show are skipped; a window past what has been scored has no outlook entry at all.
 *
 * @param {?Array} outlookWindows the area's {@code windows} from the outlook, or null when not loaded
 * @param {?Array} cards          the strip's window descriptors, in render order
 * @returns {?{label: string, topRating: ?number, ratedMembers: number, gatedMembers: number, totalMembers: number}}
 */
export function areaFigure(outlookWindows, cards) {
  if (!Array.isArray(outlookWindows) || outlookWindows.length === 0) return null;
  const byKey = new Map(outlookWindows.map((w) => [`${w.date}:${w.targetType}`, w]));
  let best = null;
  let first = null;
  for (const card of cards || []) {
    const hit = card && !card.away ? byKey.get(card.key) : null;
    if (!hit) continue;
    const candidate = { ...hit, label: windowCaption(card) };
    if (!first) first = candidate;
    if (hit.topRating != null && (!best || hit.topRating > best.topRating)) best = candidate;
  }
  return best ?? first;
}

/** Every word a window answers to: its printed label, its weekday, and its event. */
function windowTerms(card) {
  const terms = [card.label, card.dow, card.time];
  const event = card.targetType === 'SUNRISE' ? 'sunrise' : 'sunset';
  terms.push(event);
  // The full weekday as well as the strip's three-letter abbreviation: the design's own example
  // query is "thursday sunset", and `card.dow` is "Thu". It stays a MATCH term only (Fell F5a): the printed caption
  // is "Thu 17 sunset" (`dayNames.js`), so the phrase the caption used to spell is indexed whole, or "thursday
  // sunset" would stop being one contiguous run of the folded string.
  if (card.date) {
    const weekday = formatDate(new Date(`${card.date}T12:00:00Z`), 'en-GB', { weekday: 'long', timeZone: 'UTC' });
    terms.push(weekday, `${weekday} ${event}`);
    terms.push(card.date);
  }
  // "tonight" is the card's own kicker word and is already inside `label` when it applies; it is
  // NOT added here for every sunset, because a sunset three days out is not tonight and a search
  // that says otherwise is the kind of small lie this arm has removed elsewhere.
  return fold(terms.filter(Boolean).join(' '));
}

/**
 * Whether any drive time exists at all — see {@link windowFigure} for why.
 *
 * <p>Asked of the reach map the PAGE plans from, which is the same map the sub-lines read, so the
 * box cannot caption a figure "in reach" on a row whose own sub-line has no drive to show.
 *
 * <p>Already the reader-level answer (the whole effective map, the very definition of
 * {@code reachIsMeasured} in reach-scoped-card-plan D2), so unthreaded by decision: a window row's
 * {@code bestReach} comes from the card's pool, which the gate has already made unroutable-free.
 *
 * @param {?Map} reachById the reach map the page plans from
 * @returns {boolean} true when at least one entry has a drive time
 */
function reachIsMeasured(reachById) {
  return Boolean(reachById)
    && Array.from(reachById.values()).some((entry) => entry?.driveMinutes != null);
}

/** The word under a window figure: "in reach" only where the reach axis can have acted. */
function reachCaption(reachMeasured) {
  return reachMeasured ? 'in reach' : null;
}

/**
 * A window row's figure column.
 *
 * <p>⚠️ The descriptor's OWN `bestReach`, which `buildHeatStripCards` already folds on from the
 * matching card — not a second channel keyed back to `windowCards`. Null on an away row: there is no
 * card for a travel day, so there is no pool and no head.
 *
 * <p>⚠️ The caption drops where the reach axis cannot have acted — §6 clause 7. `bestReach` is the head of a pool
 * gated by a tier that an unknown drive time passes (plan §2.5), so for a reader with no home postcode it is simply
 * the best rated place in scope and "in reach" names a filter that never ran. The FIGURE is unchanged; only the
 * word about how it was chosen goes.
 *
 * <p>The neighbour guard's withheld state (neighbour-guard-plan.md §4 G3) is a figure of its own
 * ("no clear pick"), not silence: rated places exist and the card behind the box says so.
 *
 * @param {object}  card          a strip descriptor
 * @param {boolean} reachMeasured whether any drive time exists
 * @returns {?{rating: (number|undefined), value: (string|undefined), caption: ?string, reason: (string|undefined)}}
 *   the figure, or null: a rating, or words where none is named
 */
function windowFigure(card, reachMeasured) {
  if (card.bestReach) {
    // The rating is one place's, not the window's word in the sub-line beside it, so the caption says whose.
    return { rating: card.bestReach.rating ?? null, caption: reachMeasured ? 'best in reach' : 'best place' };
  }
  if (card.bestReachWithheld !== true) return null;
  return {
    value: 'no clear pick',
    caption: reachCaption(reachMeasured),
    // Spoken only: the reason, with the reach rule the title takes.
    reason: `: the top rating ${reachMeasured ? 'within reach' : 'here'} is well above the places around it`,
  };
}

/**
 * A window row's sub-line clauses, unfiltered.
 *
 * <p>A tier-scoped word is printed with its scope (reach-scoped-card-plan D6): "Poor · within 45m" says what
 * the word is about, in the same spelling as the card, so the row never claims the roster-wide word.
 *
 * @param {object} card a strip descriptor
 * @returns {Array} time, verdict (or "Not forecast") and verdict scope, any of which may be falsy
 */
function windowSubClauses(card) {
  return [card.time, card.away ? 'Not forecast' : card.verdictLabel,
    card.away ? null : verdictScopeText(card.verdictScope)];
}

/**
 * One window's search row.
 *
 * <p>⚠️ An away window is SHOWN and not choosable, the same treatment a baseless region gets.
 * It has no card — `buildWindowCards` drops travel days, because a "Poor" card under a tile
 * reading "Not forecast" is a contradiction — so choosing one would close the dialog having
 * silently done nothing. The strip already draws it as a non-interactive cell; hiding it here
 * instead would make the search's windows a different set from the strip's.
 *
 * @param {object}  card  a strip descriptor
 * @param {boolean} fuzzy whether the row matched only by forgiving a typo
 * @param {object}  ctx   the query and sources {@link buildSearchGroups} gathered
 * @returns {object} the row
 */
function windowRow(card, fuzzy, ctx) {
  const clauseList = windowSubClauses(card);
  return {
    kind: 'window',
    key: `window:${card.key}`,
    windowKey: card.key,
    label: card.label,
    glyph: GLYPH.window,
    marks: fuzzy ? null : matchRange(card.label, ctx.query),
    figure: windowFigure(card, ctx.reachMeasured),
    action: card.away ? null : (ctx.onMap ? 'Show' : 'Open'),
    subParts: clauses(clauseList),
    sub: clauseList.filter(Boolean).join(' · '),
    disabled: Boolean(card.away),
    reason: card.away ? 'Not forecast — away this day' : null,
  };
}

/** The windows group's rows — the resting list, and matched when typed. */
function windowRowsFor(windows, ctx) {
  return rankMatches((windows || []).filter(Boolean), ctx.q, (card) => [windowTerms(card)])
    .map(({ item: card, fuzzy }) => windowRow(card, fuzzy, ctx));
}

/**
 * A region row on the Map: a pan and a frame, never `setOrigin`.
 *
 * <p>⚠️ An origin move reaches the rings and every drive time (find-and-favourites-plan.md F1), so "no base
 * town" and "already the origin" are not reasons to refuse it here. A switched-off region has no places on the map
 * to frame.
 *
 * @param {object}  region a region record
 * @param {boolean} off    whether the region is switched off
 * @param {?Array}  marks  the label highlight range, or null
 * @returns {object} the row
 */
function mapRegionRow(region, off, marks) {
  const sub = off ? 'Switched off' : 'Frame on the map';
  return {
    kind: 'region',
    key: `region:${region.id}`,
    region,
    label: region.name,
    glyph: GLYPH.region,
    marks,
    figure: null,
    action: off ? null : 'Show',
    subParts: clauses([sub]),
    sub,
    disabled: off,
    reason: off ? 'This region is switched off' : null,
  };
}

/** Why a region cannot be planned from, or null when it can. */
function regionRefusal({ based, current, off }) {
  if (off) return 'This region is switched off';
  if (!based) return 'This region has no base town to plan from';
  if (current) return "You're already planning from here";
  return null;
}

/** The sub-line of a region row on the screen. */
function regionSubLine(region, { based, current, off }) {
  if (current) return 'Planning from here';
  if (based && !off) return `Plan from ${region.baseName.trim()}`;
  return off ? 'Switched off' : 'No base town set';
}

/**
 * A region row on the screen: choosing it moves the origin.
 *
 * <p>No figure — "the best in this region" is a claim nobody owns (see {@link buildSearchGroups}). The
 * shared verdict itself drives {@code disabled}, so a fourth disqualifier added to `originAction` reaches this
 * row without an edit here — the drift its extraction exists to make impossible.
 *
 * @param {object} region  the region record
 * @param {object} verdict {@code originAction}'s answer for it
 * @param {?Array} marks   the label highlight range, or null
 * @returns {object} the row
 */
function screenRegionRow(region, verdict, marks) {
  const sub = regionSubLine(region, verdict);
  return {
    kind: 'region',
    key: `region:${region.id}`,
    region,
    label: region.name,
    glyph: GLYPH.region,
    marks,
    figure: null,
    action: verdict.current ? 'Planning now' : (verdict.can ? 'Plan from here' : null),
    subParts: clauses([sub]),
    sub,
    disabled: !verdict.can,
    reason: regionRefusal(verdict),
  };
}

/**
 * The regions group's rows — never at rest (an empty query returns none).
 *
 * <p>⚠️ ONE eligibility TEST, shared with the other surfaces that offer a region as an origin. A disabled region is switched off across the whole app, so the briefing carries no event
 * summaries for it: made an origin, every window would land on the away empty state. Shown rather than hidden,
 * for the same reason a baseless one is — the reason is the useful part.
 *
 * @param {?Array} regions the region records
 * @param {object} ctx     the query and sources {@link buildSearchGroups} gathered
 * @returns {Array} the rows
 */
function regionRowsFor(regions, ctx) {
  if (ctx.q === '') return [];
  return rankMatches((regions || []).filter(Boolean), ctx.q, (region) => [fold(region.name)])
    .map(({ item: region, fuzzy }) => {
      const verdict = originAction(region, ctx.originId);
      const marks = fuzzy ? null : matchRange(region.name, ctx.query);
      return ctx.onMap ? mapRegionRow(region, verdict.off, marks) : screenRegionRow(region, verdict, marks);
    });
}

/**
 * The alias an area row names: only when it, and not the name, is what the query found.
 *
 * @param {object}  area  the directory entry
 * @param {boolean} fuzzy whether the row is a fuzzy match
 * @param {string}  q     the folded query
 * @returns {?string} the alias, or null
 */
function matchedAlias(area, fuzzy, q) {
  const hit = (text) => (fuzzy ? fuzzyMatches(fold(text), q) : matches(fold(text), q));
  return hit(area.name) ? null : (area.aliases || []).find(hit) ?? null;
}

/** An area row's sub-line clauses: kind, spot count, rated count, the outside-your-picks note and the alias. */
function areaSubParts(area, figure, alias) {
  const spots = (area.locationIds || []).length;
  return clauses([
    AREA_KIND_LABEL[area.kind] || AREA_KIND_LABEL.NAMED,
    `${spots} ${spots === 1 ? 'spot' : 'spots'}`,
    figure ? `${figure.ratedMembers} rated` : null,
    figure?.gatedMembers > 0 ? { text: `${figure.gatedMembers} outside your picks`, tone: 'outside' } : null,
    alias ? `also ${alias}` : null,
  ]);
}

/** An area row's figure column: the word of its served top rating with its window, never the area's verdict. */
function areaFigureColumn(figure) {
  if (figure?.topRating == null) return null;
  return {
    rating: figure.topRating,
    caption: figure.label,
    reason: `: the top of ${figure.ratedMembers} rated spots, not a verdict on the area`,
  };
}

/**
 * One area's search row. The sub-line says what the area is and how many of its spots are rated, and the figure is
 * the served per-reader outlook with its window, never a verdict.
 *
 * @param {{item: object, fuzzy: boolean}} ranked an area and whether it matched only fuzzily
 * @param {object} ctx the query and sources {@link buildSearchGroups} gathered
 * @returns {object} the row
 */
function areaRow({ item: area, fuzzy }, ctx) {
  const figure = areaFigure(ctx.areaOutlook?.get(area.id), ctx.windows);
  const subParts = areaSubParts(area, figure, matchedAlias(area, fuzzy, ctx.q));
  return {
    kind: 'area',
    key: `area:${area.id}`,
    area,
    label: area.name,
    glyph: GLYPH.area,
    marks: fuzzy ? null : matchRange(area.name, ctx.query),
    figure: areaFigureColumn(figure),
    action: ctx.onMap ? 'Show' : 'Its spots',
    subParts,
    sub: subParts.map((part) => part.text).join(' · '),
    bookmarked: ctx.bookmarkedArea ? ctx.bookmarkedArea(area) : false,
  };
}

/**
 * The areas group's rows — never at rest. Matched on the name and every alias.
 *
 * @param {?Array} areas the area directory
 * @param {object} ctx   the query and sources {@link buildSearchGroups} gathered
 * @returns {Array} the rows
 */
function areaRowsFor(areas, ctx) {
  if (ctx.q === '') return [];
  return rankMatches((areas || []).filter(Boolean), ctx.q,
    (area) => [fold(area.name), ...(area.aliases || []).map(fold)], ctx.bookmarkedArea)
    .map((ranked) => areaRow(ranked, ctx));
}

/**
 * Whether a place is outside the plan's regions.
 *
 * <p>⚠️ An EMPTY scope array is unknown, not "outside everything" — the badge
 * here makes the identical claim. At home `scopeRegions` folds to `areaRegions`, which is empty whenever the
 * catalogue is, and an unloaded planning area is no evidence that a place is out of the plan.
 *
 * @param {object} spot             a heat spot
 * @param {?Array} scopeRegionNames region names in scope
 * @returns {boolean} true when the scope is known and the place's region is not in it
 */
function isOutsideScope(spot, scopeRegionNames) {
  const scopeKnown = Array.isArray(scopeRegionNames) && scopeRegionNames.length > 0;
  return scopeKnown && Boolean(spot.regionName) && !scopeRegionNames.includes(spot.regionName);
}

/**
 * A location row's sub-line clauses, unfiltered: region, then the drive, then the out-of-plan note — the bundle's
 * own order, and each clause is omitted rather than filled when its source is unknown (Rule 6).
 *
 * @param {object}  spot        a heat spot
 * @param {?number} drive       the drive minutes, or null
 * @param {?string} outsideText the out-of-plan wording, or null when the place is inside
 * @returns {Array} three entries, any of which may be null
 */
function locationClauses(spot, drive, outsideText) {
  return [
    spot.regionName || null,
    drive == null ? null : formatDriveDuration(drive),
    outsideText,
  ];
}

/**
 * One place's search row.
 *
 * @param {{item: object, fuzzy: boolean}} ranked a heat spot and whether it matched only fuzzily
 * @param {object} ctx the query and sources {@link buildSearchGroups} gathered
 * @returns {object} the row
 */
function locationRow({ item: spot, fuzzy }, ctx) {
  const top = topWindowFor(spot, ctx.windows, ctx.scoreIndex);
  const drive = (spot?.id == null ? null : ctx.reachById?.get(spot.id)?.driveMinutes) ?? null;
  const outside = isOutsideScope(spot, ctx.scopeRegionNames);
  const parts = locationClauses(spot, drive, outside ? outsideLabel(ctx.origin) : null);
  return {
    kind: 'location',
    key: `location:${spot.id}`,
    spot,
    label: spot.name,
    glyph: GLYPH.location,
    marks: fuzzy ? null : matchRange(spot.name, ctx.query),
    figure: top ? { rating: top.rating, caption: top.label } : null,
    // ⚠️ NOT the bundle's `4 DAYS`. The sheet this opens derives its own span, so a fixed 4 in the chip above it
    // would be a number we never measured sitting beside the same number measured. The chip names the surface
    // instead, which is true at every span.
    action: ctx.onMap ? 'Show on map' : 'Next few days',
    // The third clause carries a tone: it is the clause that changes what the row means, and the bundle colours
    // it for the same reason.
    subParts: clauses([parts[0], parts[1], outside ? { text: parts[2], tone: 'outside' } : null]),
    sub: parts.filter(Boolean).join(' · '),
    bookmarked: ctx.bookmarkedPlace ? ctx.bookmarkedPlace(spot) : false,
  };
}

/**
 * The locations group's rows — never at rest either; the strip and the map are how a reader browses.
 *
 * @param {?Array} locations the heat spots
 * @param {object} ctx       the query and sources {@link buildSearchGroups} gathered
 * @returns {Array} the rows
 */
function locationRowsFor(locations, ctx) {
  if (ctx.q === '') return [];
  return rankMatches((locations || []).filter(Boolean), ctx.q, (spot) => [fold(spot.name)], ctx.bookmarkedPlace)
    .map((ranked) => locationRow(ranked, ctx));
}

/**
 * Your places, at rest only (F4): the reader's own bookmarked areas then places, a separate labelled section and
 * not a rank position, above the windows. Typing replaces it with the ordinary groups, so a favourite never appears
 * for a query it does not match. Capped like every group; the areas come first.
 *
 * @param {?Array}  areas      the area directory
 * @param {?Array}  locations  the heat spots
 * @param {?object} favourites the reader's bookmarks, or null
 * @param {object}  ctx        the query and sources {@link buildSearchGroups} gathered
 * @returns {Array} the rows, empty when typing or with no favourites provider
 */
function favouriteRowsFor(areas, locations, favourites, ctx) {
  if (ctx.q !== '' || !favourites) return [];
  return [
    ...(areas || []).filter((area) => area && favourites.areaIds.has(area.id))
      .map((item) => areaRow({ item, fuzzy: false }, ctx)),
    ...(locations || []).filter((spot) => spot && favourites.placeIds.has(spot.id))
      .map((item) => locationRow({ item, fuzzy: false }, ctx)),
  ].slice(0, MAX_RESULTS_PER_GROUP).map((row) => ({ ...row, key: `fav:${row.key}`, marks: null }));
}

/**
 * The sources with their defaults filled in. An omitted source takes its default; an explicit {@code null} stays
 * {@code null}, which every builder below tolerates (the group builders re-check with {@code || []}).
 *
 * @param {object} [sources] the sources {@link buildSearchGroups} documents
 * @returns {object} the same keys, defaulted, with {@code context} still the raw word
 */
function withSourceDefaults({
  windows = [], regions = [], locations = [], originId = null,
  reachById = null, scoreIndex = null, scopeRegionNames = null, origin = null, context = 'screen',
  areas = null, areaOutlook = null, favourites = null,
} = {}) {
  return {
    windows, regions, locations, originId, reachById, scoreIndex, scopeRegionNames, origin, context,
    areas, areaOutlook, favourites,
  };
}

/**
 * Everything the row builders read, gathered once: the query (raw and folded), the defaulted sources, and the
 * derived switches ({@code onMap}, {@code reachMeasured}, the bookmark tests).
 *
 * @param {string} query   the raw query
 * @param {object} sources the sources {@link buildSearchGroups} documents
 * @returns {object} the context
 */
function searchContext(query, sources) {
  const { context, ...rest } = withSourceDefaults(sources);
  const { favourites } = rest;
  return {
    ...rest,
    query,
    q: fold(query),
    onMap: context === 'map',
    reachMeasured: reachIsMeasured(rest.reachById),
    bookmarkedArea: favourites ? (area) => favourites.areaIds.has(area.id) : null,
    bookmarkedPlace: favourites ? (spot) => spot?.id != null && favourites.placeIds.has(spot.id) : null,
  };
}

/**
 * The three result groups for a query.
 *
 * <p>Every row carries {@code kind}, a stable {@code key}, the {@code label} it renders, its
 * sub-line as both a joined {@code sub} string and a {@code subParts} list of
 * {@code {text, tone}} clauses, a decorative {@code glyph}, the {@code marks} range the label
 * highlights, an {@code action} chip naming what Enter does, and — where one exists — a
 * {@code figure}. The clause list exists because the sub-line's last clause is the one that
 * changes what the row MEANS ("outside your 3h area") and a single truncating string is exactly
 * where it dies; the renderer wraps the clauses and tones that one. Region
 * rows additionally carry {@code disabled} and a {@code reason}: a region with no base town is
 * <b>found but not choosable</b>, because hiding it would make the search look broken for a region
 * the reader can see on the map.
 *
 * <h2>The figure column, and why two kinds of row answer it differently</h2>
 *
 * <p>A window row's figure is the descriptor's own {@code bestReach} — the head of its reach-gated
 * pool, already derived at M1 and already drawn on the card behind the dialog, so the box and the
 * matrix cannot disagree. A location row's is that place's own top rated window. A <b>region</b> row has
 * none, deliberately: "the best in this region" is a cross-location max the server owns (Rule 1),
 * and the two figures above are per-user reach joins the server cannot answer (Rule 4, A10/A11) —
 * a region's best is neither, so it would be a new claim rather than a relocated one.
 *
 * @param {string} query        what the reader typed
 * @param {object} sources
 * @param {Array}  [sources.windows]   heat strip descriptors (key, label, dow, time, date, ...)
 * @param {Array}  [sources.regions]   region records from {@code GET /api/regions}
 * @param {Array}  [sources.locations] heat spots (id, name, regionName)
 * @param {*}      [sources.originId]  the current origin's region id, marked as "planning from"
 * @param {?Map}   [sources.reachById] the reach map the PAGE plans from, for the drive sub-clause
 * @param {?object} [sources.scoreIndex] from {@code buildScoreIndex}, for the location figures
 * @param {?Array} [sources.scopeRegionNames] region names in scope; absent OR EMPTY marks nothing
 * @param {?object} [sources.origin]   the origin descriptor, for the "outside" clause's wording
 * @param {?Array} [sources.areas]     the area directory ({@code GET /api/areas/directory}): matched on the name and
 *        every alias, and listed after the regions and before the places
 * @param {?Map}   [sources.areaOutlook] the reader's outlook by area id ({@code GET /api/areas/outlook}), for each
 *        area row's figure
 * @param {?{areaIds: Set<number>, placeIds: Set<number>}} [sources.favourites] the Pro reader's bookmarked areas and
 *        places (null for Lite and for no provider). It adds the resting {@code Your places} group (drawn with the bookmark mark), marks bookmarked
 *        rows, and breaks ties inside a tier of rows that already matched: it never lets a row match, and it never
 *        touches the windows
 * @param {string} [sources.context]   where Find is open (one-screen-plan.md D13): {@code 'screen'} (the default,
 *        the page the reader plans from) words a region as "plan from here"; {@code 'map'} words a region, a place and
 *        a window as something the map will show — a region pick in the map view frames it and never moves the
 *        origin, so the origin-based refusals (no base town, already the origin) do not apply there
 * @returns {Array<{id: string, title: string, rows: Array}>} groups, empty ones omitted
 */
export function buildSearchGroups(query, sources = {}) {
  const ctx = searchContext(query, sources);
  const groups = [];
  const add = (id, title, rows) => {
    if (rows.length > 0) groups.push({ id, title, rows });
  };
  add('windows', 'Sunrises & sunsets', windowRowsFor(ctx.windows, ctx));
  add('regions', ctx.onMap ? 'Regions' : 'Plan from here', regionRowsFor(ctx.regions, ctx));
  add('areas', 'Areas', areaRowsFor(ctx.areas, ctx));
  add('locations', 'Locations', locationRowsFor(ctx.locations, ctx));
  const mine = favouriteRowsFor(ctx.areas, ctx.locations, ctx.favourites, ctx);
  if (mine.length > 0) groups.unshift({ id: 'favourites', title: YOUR_PLACES, mark: true, rows: mine });
  return groups;
}

/**
 * The groups flattened to the order the arrow keys move through.
 *
 * <p>One flat list rather than a per-group cursor: {@code ↑↓} crosses group boundaries in every
 * search box a reader has used, and a cursor that stopped at a heading would be a control that
 * appears stuck.
 *
 * @param {Array} groups from {@link buildSearchGroups}
 * @returns {Array} every row, in visual order
 */
export function flattenRows(groups) {
  return (groups || []).flatMap((group) => group.rows || []);
}

/**
 * The next selectable index for an arrow key — skipping rows that cannot be chosen.
 *
 * <p>Wraps at both ends, and returns the current index unchanged when <b>nothing</b> in the list is
 * selectable, so the loop cannot spin on a list of disabled region rows. An empty list answers
 * {@code -1}, matching {@link firstSelectable}'s "no active row" sentinel.
 *
 * @param {Array}  rows    the flattened rows
 * @param {number} current the active index
 * @param {number} step    +1 for down, -1 for up
 * @returns {number} the next index
 */
export function nextSelectable(rows, current, step) {
  const list = rows || [];
  if (list.length === 0) return -1;
  // From -1 ("nothing active"), a step forward has to land on 0 rather than on the modulo of a
  // negative — which is why the walk starts from a normalised base rather than from `current`.
  const from = current < 0 ? (step > 0 ? -1 : 0) : current;
  for (let i = 1; i <= list.length; i += 1) {
    const index = ((from + step * i) % list.length + list.length) % list.length;
    if (!list[index]?.disabled) return index;
  }
  return current;
}

/**
 * The first selectable index, for a fresh query — or {@code -1} when nothing can be chosen.
 *
 * <p>⚠️ {@code -1} rather than 0, and the difference is a claim rather than a convention. Collapsing
 * "none" onto index 0 put the cursor on a <em>disabled</em> row whenever every match was one — a
 * query matching only baseless regions — so the row read {@code aria-selected="true"}, Enter
 * silently refused it and both arrow keys refused to move. Three controls doing nothing with no
 * announcement is indistinguishable from a hung dialog. At {@code -1} the component renders no
 * active row and no {@code aria-activedescendant}, which is the honest picture of a result set with
 * nothing in it to open.
 *
 * @param {Array} rows the flattened rows
 * @returns {number} the index to start on, or -1
 */
export function firstSelectable(rows) {
  return (rows || []).findIndex((row) => !row.disabled);
}
