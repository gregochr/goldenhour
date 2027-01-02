import { dayName } from '../../utils/dayNames.js';
import { ukDateStr } from '../../utils/mapDates.js';
import { verdictRegionLabel } from '../../utils/mapVerdict.js';
import { verdictScopeSpoken, verdictScopeText } from '../../utils/reachLens.js';
import { VERDICT_LABEL, badgeChannel } from '../../utils/windowFirstCards.js';
import { noStoredForecast } from './outcomeRatingCopy.js';
import { ratingFace } from '../../utils/ratingFace.js';

/**
 * The window control's view-model steps, React-free: each takes what the component was handed and
 * returns what it draws, so every branch is a pure function with one case per test. Nothing here
 * derives a score, a tier or a pick; every figure it names was served (CLAUDE.md "Backend-heavy").
 */

/** Breathing room kept above/below the active row when the opened menu scrolls it into view. */
export const MENU_SCROLL_PAD_PX = 6;

/** The least the open menu's scrolling body is given: about three option rows (a row is about 48px). */
export const MENU_BODY_MIN_PX = 144;

/** The open menu box's own vertical padding (4px above and below), which the head and body share the rest of. */
export const MENU_BOX_PAD_PX = 8;

/** The words a row's event type is drawn with, in a Sun row's chip and in a night pill's name. */
export const KIND_TEXT = {
  SUNRISE: 'Sunrise', SUNSET: 'Sunset', ASTRO: 'Dark sky', AURORA: 'Aurora', HIGH_WATER: 'High water',
};

/** A handful of topic channels get a glyph in the dropdown; anything else is a plain dot. */
export const CHANNEL_ICON = {
  tide: '\u{1F30A}',
  aurora: '\u{1F30C}',
  nlc: '✨',
  snow: '❄️',
  eclipse: '●',
  plain: '•',
};

/** The selector for what inside the control owns its own arrow keys: the switch and the menu's doors. */
const OWN_KEYS_SELECTOR = '.wf-sun-night, .wf-win-guide, .wf-pulldown';

/** The kind chip's words: the table's entry, or the raw event type for one it lacks. */
export function kindText(row) {
  return KIND_TEXT[row.eventType] || row.eventType;
}

/**
 * am / pm / hw — a Sun row chip's colour-class key; the daylight High-water row has its own, in the tide light
 * (hot-topics-by-day-plan §3 M3).
 */
export function kindClass(row) {
  if (row.kind === 'hw') return 'hw';
  return row.eventType === 'SUNRISE' ? 'am' : 'pm';
}

/**
 * A night row's words in the list: "Tonight · Aurora · Maybe", "Sun 3 · Quadrantids · Worth it",
 * "Sat 2 · Not scored yet". A meteor night is named by the served {@code showerName}, else "Meteors".
 *
 * @param {object} row a night row
 * @param {?string} showerName the served shower of the row's date
 * @param {?string} [todayStr] the map's clock; absent reads the app clock
 * @returns {string}
 */
export function nightRowWords(row, showerName, todayStr = null) {
  const today = todayStr ?? ukDateStr();
  const day = row.date === today ? 'Tonight' : dayName(row.date, today).date;
  if (!row.scored) {
    return row.eventType === 'AURORA' ? `${day} · ${KIND_TEXT.AURORA} · Not rated yet` : `${day} · Not scored yet`;
  }
  let layer = KIND_TEXT.ASTRO;
  if (row.eventType === 'AURORA') layer = KIND_TEXT.AURORA;
  else if (row.nightEvent?.kind === 'METEOR') layer = showerName || 'Meteors';
  return [day, layer, VERDICT_LABEL[row.verdict]].filter(Boolean).join(' · ');
}

/**
 * A FUTURE group's heading name. A group dated yesterday that is not past (the night still running before dawn) is
 * headed by its date ("Tue 15"), never "Yesterday", which is for past windows.
 *
 * @param {{date: string}} group
 * @param {?string} todayStr the map's clock, so the heading and the rows' labels share one
 * @returns {object} a {@code dayName} result
 */
export function dayHeadingName(group, todayStr) {
  const name = dayName(group.date, todayStr);
  return name.word === 'Yesterday' ? { ...name, word: null, label: name.date, spoken: name.date } : name;
}

/** The row at {@code index}, or null when the index is outside the list. */
export function rowAt(events, index) {
  return index >= 0 && index < events.length ? events[index] : null;
}

/**
 * One EV row's tier, or null — the stepper ticks' whole source, and the pill's.
 *
 * <p>A miss is the honest answer for three different rows and this control draws all three the
 * same way (no tick, no word): a NIGHT row, which has no per-region rollup at all
 * (map-tab-v2-plan.md O-16, and §6 Q1 decided its cell renders empty); an unscored solar row; and
 * a row beyond the briefing's horizon. Telling them apart is `row.kind`'s job, not this map's —
 * see `utils/mapVerdict.js`'s own note on how overloaded a null is here.
 */
export function verdictOfRow(row, verdicts) {
  // A PAST row has no verdict whatever the map holds (outcome-rating-plan.md §2 #2): no tint, no tick.
  return row && !row.past ? (verdicts?.get(row.id) ?? null) : null;
}

/** The served verdict of the row at {@code index}, or null (a miss, a past row, no map). */
export function verdictAt(events, verdicts, index) {
  return verdictOfRow(rowAt(events, index), verdicts);
}

/** The flash's phase on the control: `'true'` while lit, `'fading'` during the fade, else undefined. */
export function flashPhaseOf(flashKey, flashDoneKey, fadeDoneKey) {
  if (flashKey !== 0 && flashKey !== flashDoneKey) return 'true';
  if (flashKey !== 0 && flashKey !== fadeDoneKey) return 'fading';
  return undefined;
}

function bestClause(row, shaped) {
  if (Number.isFinite(row.bestRating)) return `best ${ratingFace(row.bestRating, true, row.eventType).spoken}`;
  // A scored night with no best place is still scored. On a shaped body (sub-regions S5a-2) a night with no best
  // may be one whose places lie outside the reader's sub-regions, so the phrase is simply left out.
  if (row.scored || shaped) return null;
  return row.eventType === 'AURORA' ? 'not rated yet' : 'not scored yet';
}

/**
 * A NIGHT row's accessible name. The pill's content gives a solar row its name (kind, day, time,
 * verdict), but a night row has no verdict cell, so by content alone it reads "Aurora Tonight" with
 * neither a rating nor a time - and on the aurora-only tab this is the only control there is. So a
 * night row states its best rating as a word (or that it is not scored) and its time when one is known. Solar
 * rows keep the name computed from their content, untouched.
 */
export function nightPillName(row, shaped) {
  // The daylight High-water row has its own words in its content (kind, day, time, "Big seas"): it
  // is neither a night row ("not scored yet" would be a false claim) nor a solar one.
  if (!row || row.kind === 'solar' || row.kind === 'hw' || row.past === true) return undefined;
  return [kindText(row), row.dayLabel ?? row.label, row.time || null, bestClause(row, shaped)]
    .filter(Boolean).join(', ');
}

/**
 * A stepper's accessible name, carrying the neighbour's verdict when there is one.
 *
 * <p>⚠️ Without this the tick is a colour-only channel with NO text alternative: it is
 * {@code aria-hidden}, and `aria-label` REPLACES a button's subtree, so nothing about the
 * neighbouring window reached a screen reader at all. The whole point of the tick — "`‹ ›` stop
 * being blind", so the reader can see whether the night either side is better before spending a
 * tap — was delivered to sighted users only, and at 11×3px the three tier colours are also the
 * canonical red/green confusion for a dichromat (WCAG 1.4.1). The word is the second channel.
 */
export function stepLabel(base, verdict) {
  const word = verdict ? VERDICT_LABEL[verdict.tier] : null;
  // A scoped word is spoken with its scope, as the pill's name is (reach-scoped-card-plan R3, D6).
  const scope = word ? verdictScopeSpoken(verdict.scope) : null;
  return word ? `${base}, ${word}${scope ? `, ${scope}` : ''}` : base;
}

/**
 * One stepper's accessible name for the neighbour at {@code index}: the bare base when the
 * stepper is disabled, the neighbour's verdict word when it has one, and "past" when it is a
 * PAST window — which has no verdict (it is `served: false`) and whose word, on the pill and
 * here, is the same one (outcome-rating-plan.md §2 #2).
 */
export function stepName(base, index, disabled, events, verdicts) {
  if (disabled) return base;
  const row = rowAt(events, index);
  return row?.past === true ? `${base}, past` : stepLabel(base, verdictOfRow(row, verdicts));
}

/**
 * The list's position terms. Stepping from "nowhere" is ambiguous — the map is on a date/event the list has no row for.
 * The retired `wf-map-window` `<select>` this control absorbed put it best in its own comment:
 * "a real state and not an error", since `GET /api/forecast` reaches further than the
 * briefing's rendered horizon. Both ends are disabled rather than guessing which direction
 * "next" means.
 *
 * <p>⚠️ Three more terms since the older-day fetch (outcome-rating-plan.md §2 #2, O3b). `loadable` is
 * "one more stored day can be fetched": while it is true the control is NOT at its start even on
 * the oldest window, because `‹` there fetches rather than stepping. `loading` is the fetch in
 * flight — the pill says so, and both steppers (and the Load row) are disabled for it (§4 #10: the
 * prototype's silently swallowed press is replaced by a visible state).
 *
 * <p>`onlyOneWindow`:
 * One window and nothing to load: both steppers are disabled, and a disabled button says nothing
 * about WHY. They point at a shared sr-only reason (C3: the aurora-only tab holds exactly one row,
 * so its two dead steppers would otherwise be unexplained).
 *
 * <p>`prevLoads`:
 * `‹` on the oldest window fetches the next older day instead of stepping.
 */
export function windowPosition({ events, activeIndex, canLoadOlder, onLoadOlderDay, olderDayLabel, olderDayLoadingLabel }) {
  const active = rowAt(events, activeIndex);
  const loadable = Boolean(canLoadOlder && onLoadOlderDay && olderDayLabel);
  const loading = Boolean(olderDayLoadingLabel);
  return {
    active,
    loadable,
    loading,
    atStart: !active || loading || (activeIndex <= 0 && !loadable),
    atEnd: !active || loading || activeIndex >= events.length - 1,
    onlyOneWindow: events.length === 1 && !loadable && !loading,
    prevLoads: loadable && !loading && Boolean(active) && activeIndex <= 0,
  };
}

/** The index a step of {@code delta} lands on, or null when it would leave the list. */
export function stepTarget(activeIndex, delta, length) {
  const next = activeIndex + delta;
  return next < 0 || next >= length ? null : next;
}

/** True when {@code target} sits inside something that owns its own arrow keys. */
export function isInsideOwnKeys(target) {
  return Boolean(target?.closest?.(OWN_KEYS_SELECTOR));
}

/** What a key does on the control: `'prev'`, `'next'`, `'close'`, or null (nothing, or a door's own key). */
export function keyAction(key, target, open) {
  const arrow = key === 'ArrowLeft' || key === 'ArrowRight';
  if (arrow && isInsideOwnKeys(target)) return null;
  if (key === 'ArrowLeft') return 'prev';
  if (key === 'ArrowRight') return 'next';
  return key === 'Escape' && open ? 'close' : null;
}

/** The status region's text: the fetch in flight, else a failed load, else the empty-day line, else nothing. */
export function statusText(loading, olderDayLoadingLabel, noStoredLine, failedLine = null) {
  return loading ? `Loading ${olderDayLoadingLabel}…` : (failedLine ?? noStoredLine ?? '');
}

/** The `‹` stepper's accessible name: the fetch it will do on the oldest window, else the neighbour's. */
export function prevLabel({ prevLoads, olderDayLabel, activeIndex, atStart, events, verdicts }) {
  return prevLoads ? `Load ${olderDayLabel}` : stepName('Previous event', activeIndex - 1, atStart, events, verdicts);
}

/** What the `‹` stepper's `aria-describedby` names: the status line at the T-4 floor, else the one-window reason. */
export function prevDescribedBy({ atStart, noStoredLine, loading, onlyOneWindow }) {
  if (atStart && noStoredLine && !loading) return 'wf-win-status';
  return onlyOneWindow ? 'wf-win-only' : undefined;
}

/** The pill's popup semantics: the phone's peek-sheet override, or the dropdown's own listbox claims. */
export function pillPopupProps(pillOverride, open, setOpen) {
  if (pillOverride) {
    return {
      'aria-expanded': pillOverride.expanded,
      'aria-controls': pillOverride.controlsId,
      onClick: pillOverride.onPress,
    };
  }
  return {
    'aria-haspopup': 'listbox',
    'aria-expanded': open,
    // ⚠️ Names the LISTBOX, not the popup box around it. The popup holds rows that choose no
    // window (the EARLIER header and Load row, the drilldown row) beside the listbox, so
    // `role="listbox"` sits on an inner element — and a trigger declaring `aria-haspopup="listbox"` while `aria-controls` pointed at a generic
    // container left JAWS's "move to controlled element" landing on an unnamed div. The id and
    // the role belong on one element.
    'aria-controls': 'wf-win-listbox',
    onClick: () => setOpen((v) => !v),
  };
}

/**
 * The "is better" line's fit signature: what the pill SHOWS (tier, region wording, scope, pick, thin
 * count, loading), so the same window and width with different content is a different key.
 */
export function fitSignature({ activeVerdict, scopeIsArea, active, thinCounts, loading }) {
  return [
    activeVerdict?.tier, activeVerdict ? verdictRegionLabel(activeVerdict, { scopeIsArea }) : '',
    verdictScopeText(activeVerdict?.scope) ?? '',
    active?.pickKind, thinCounts?.get(active?.id), loading, scopeIsArea,
  ].join('~');
}

/** The fit key, or null when there is no line: window, sentence, width, fonts and the signature. */
export function fitKeyOf({ betterNext, active, controlWidth, fontsReady, fitSig }) {
  return betterNext
    ? `${active?.id}|${betterNext.text}|${controlWidth}|${fontsReady}|${fitSig}` : null;
}

/** True when a node's content is wider than its box by more than the one pixel of rounding. */
export function overflows(node) {
  return node != null && node.scrollWidth > node.clientWidth + 1;
}

/**
 * Where a scroller's scrollTop must go to show the active row by the least movement, or null to leave it as it was: the
 * short fit's outer box and the phone's one scroll box (the split body opens by {@link menuOpenTarget}).
 */
export function menuScrollTarget({ top, bottom, scrollTop, clientHeight }) {
  if (bottom > scrollTop + clientHeight) return bottom - clientHeight + MENU_SCROLL_PAD_PX;
  if (top < scrollTop) return Math.max(top - MENU_SCROLL_PAD_PX, 0);
  return null;
}

/**
 * Where the split menu's body opens (`useMenuScroll`, owner 2027-01-02: it opens ON the current window): the active
 * row's DAY HEADING at the top, so what is next reads below it and the past days sit just above. Further only when the
 * row would not be wholly in view that way (a tall day group). The first group in the listbox opens at 0, keeping the
 * Earlier head, Load row and scope note above it in view, unless the row would then be out of view. All figures are in
 * the body's content coordinates; the browser clamps the result at the end of the list.
 *
 * @returns {number} the scrollTop to set
 */
export function menuOpenTarget({
  headingTop, rowBottom, clientHeight, firstGroup,
}) {
  if (firstGroup && rowBottom <= clientHeight) return 0;
  if (rowBottom > headingTop + clientHeight) return rowBottom - clientHeight + MENU_SCROLL_PAD_PX;
  return headingTop;
}

/**
 * Which of the open menu's two shapes the room allows. `split`: a head (the pull-down) that never scrolls over a body
 * that does, the normal case. `short`: the room the frame leaves cannot hold the head and about three rows
 * ({@link MENU_BODY_MIN_PX}), so the head would starve the list; the body stops scrolling and the OUTER box scrolls
 * the whole thing, so there is never a scroll box inside a scroll box. A room that cannot be read (jsdom, which has no
 * layout, reads NaN) is `split`.
 */
export function menuFitMode({ maxHeight, headHeight }) {
  if (!Number.isFinite(maxHeight)) return 'split';
  return maxHeight < headHeight + MENU_BODY_MIN_PX + MENU_BOX_PAD_PX ? 'short' : 'split';
}

/** Rows grouped by date, each group in the list's own (chronological) order. */
export function groupByDate(rows) {
  const out = [];
  let lastDate = null;
  for (const row of rows) {
    if (row.date !== lastDate) {
      out.push({ date: row.date, rows: [] });
      lastDate = row.date;
    }
    out[out.length - 1].rows.push(row);
  }
  return out;
}

/** The EARLIER group (every PAST row) and the future groups (everything else), one date possibly in both. */
export function splitDayGroups(events) {
  return {
    earlierGroups: groupByDate(events.filter((row) => row.past === true)),
    laterGroups: groupByDate(events.filter((row) => row.past !== true)),
  };
}

/** Whether the EARLIER header is drawn: a past row, a day to fetch, or an empty day's line. */
export function showEarlierGroup(earlierGroups, loadable, noStoredLine) {
  return earlierGroups.length > 0 || loadable || Boolean(noStoredLine);
}

/** The class on a future day's heading: the first one under an EARLIER group wears the extra rule. */
export function dayHeadingClass(index, earlierCount) {
  return `wf-win-day${index === 0 && earlierCount > 0 ? ' wf-win-day-after-earlier' : ''}`;
}

/** The topic glyphs of a row's badges: one per channel, in badge order, a plain dot for an unknown channel. */
export function rowTopicIcons(badges) {
  const seen = new Set();
  const out = [];
  for (const badge of badges || []) {
    const channel = badgeChannel(badge?.type);
    if (seen.has(channel)) continue;
    seen.add(channel);
    out.push(CHANNEL_ICON[channel] || CHANNEL_ICON.plain);
  }
  return out;
}

/**
 * The widest topics cell any of these rows draws, counted in icons (the big-seas wave is one). The window menu gives
 * every row this one column width, so the score column cannot move with a row's own icon count (ux-findings F8).
 * A past row draws none.
 */
export function topicSlotCount(groups) {
  let max = 0;
  for (const group of groups) {
    for (const row of group.rows) {
      if (row.past) continue;
      max = Math.max(max, rowTopicIcons(row.badges).length + (drawsBigSeas(row) ? 1 : 0));
    }
  }
  return max;
}

/** Whether the row draws the big-seas bolt: served alignment, or the High-water row itself. */
export function drawsBigSeas(row) {
  return Boolean(row.bigSeasAligned || row.kind === 'hw');
}

/**
 * What a Sun row's score cell holds: `'scored'` (a best rating), `'blank'` (a shaped body carries no served best
 * rating for a window that has a verdict) or `'unscored'` (the dash).
 */
export function scoreCellKind(row, shaped, verdict) {
  if (row.scored) return 'scored';
  return shaped && row.kind !== 'hw' && verdict ? 'blank' : 'unscored';
}

/** The empty-older-day line ("No stored forecast for Fri 16"), or null when no day loaded empty. */
export function noStoredLineOf(emptyOlderDayLabel) {
  return emptyOlderDayLabel ? noStoredForecast(emptyOlderDayLabel) : null;
}

/**
 * The props' defaults, applied to `undefined` only (a `null` is kept), exactly as the destructuring
 * defaults they replace did. Built in a function so each call reads a fresh table.
 */
export function withPropDefaults(props) {
  const defaults = {
    onOpenChange: null,
    verdicts: null,
    scopeIsArea: true,
    onOpenWindowPanel: null,
    pillRef: null,
    pillOverride: null,
    registerStep: null,
    canLoadOlder: false,
    olderDayLabel: null,
    olderDayLoadingLabel: null,
    onLoadOlderDay: null,
    emptyOlderDayLabel: null,
    ratedCounts: null,
    thinCounts: null,
    todayStr: null,
    betterNext: null,
    shaped: false,
    nightNav: null,
    flashKey: 0,
    pulldown: null,
  };
  const out = { ...props };
  for (const key of Object.keys(defaults)) {
    if (out[key] === undefined) out[key] = defaults[key];
  }
  return out;
}
