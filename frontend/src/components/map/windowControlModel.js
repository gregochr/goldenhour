import { verdictRegionLabel } from '../../utils/mapVerdict.js';
import { verdictScopeSpoken, verdictScopeText } from '../../utils/reachLens.js';
import { VERDICT_LABEL, badgeChannel } from '../../utils/windowFirstCards.js';
import { calDow } from '../../utils/windowFirstStrip.js';
import { noStoredForecast } from './outcomeRatingCopy.js';

/**
 * The window control's view-model steps, React-free: each takes what the component was handed and
 * returns what it draws, so every branch is a pure function with one case per test. Nothing here
 * derives a score, a tier or a pick; every figure it names was served (CLAUDE.md "Backend-heavy").
 */

/** Breathing room kept above/below the active row when the opened menu scrolls it into view. */
export const MENU_SCROLL_PAD_PX = 6;

/** The words a row's event type is drawn with, in the kind chip and in a night pill's name. */
export const KIND_TEXT = {
  SUNRISE: 'Sunrise', SUNSET: 'Sunset', ASTRO: 'Astro', AURORA: 'Aurora', HIGH_WATER: 'High water',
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

/** The selector for the two doors inside the menu that own their own arrow keys. */
const OWN_KEYS_SELECTOR = '.wf-win-aurora-door, .wf-win-guide';

/** The kind chip's words: the table's entry, or the raw event type for one it lacks. */
export function kindText(row) {
  return KIND_TEXT[row.eventType] || row.eventType;
}

/**
 * am / pm / night / aurora / hw — the CSS colour-class key. Astro is `night` (violet), Aurora its own green;
 * the daylight High-water row has its own, in the tide light (hot-topics-by-day-plan §3 M3).
 */
export function kindClass(row) {
  if (row.kind === 'solar') return row.eventType === 'SUNRISE' ? 'am' : 'pm';
  if (row.kind === 'hw') return 'hw';
  return row.eventType === 'AURORA' ? 'aurora' : 'night';
}

/** "SAT 12" — the dropdown's day heading, from the app's own weekday abbreviation. */
export function dayHeading(dateStr) {
  const dayNum = Number(dateStr.split('-')[2]);
  return `${calDow(dateStr)} ${dayNum}`.toUpperCase();
}

/** The row at {@code index}, or null when the index is outside the list. */
export function rowAt(events, index) {
  return index >= 0 && index < events.length ? events[index] : null;
}

/** One row's served verdict, or null: a PAST row has none whatever the map holds. */
export function verdictOfRow(row, verdicts) {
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

/** A night pill's best-star clause, or the not-scored words (left out entirely on a shaped body). */
function bestStarsClause(bestRating, shaped) {
  if (Number.isFinite(bestRating)) return `best ${bestRating} star${bestRating === 1 ? '' : 's'}`;
  return shaped ? null : 'not scored yet';
}

/**
 * A NIGHT row's accessible name, or undefined for a row whose content already names it (a solar row,
 * the High-water row, a past row, no row at all).
 */
export function nightPillName(row, shaped) {
  if (!row || row.kind === 'solar' || row.kind === 'hw' || row.past === true) return undefined;
  return [kindText(row), row.dayLabel ?? row.label, row.time || null, bestStarsClause(row.bestRating, shaped)]
    .filter(Boolean).join(', ');
}

/** A stepper's accessible name carrying the neighbour's verdict word (and its scope) when there is one. */
export function stepLabel(base, verdict) {
  const word = verdict ? VERDICT_LABEL[verdict.tier] : null;
  const scope = word ? verdictScopeSpoken(verdict.scope) : null;
  return word ? `${base}, ${word}${scope ? `, ${scope}` : ''}` : base;
}

/** One stepper's name for the neighbour at {@code index}: bare when disabled, "past" for a past window. */
export function stepName(base, index, disabled, events, verdicts) {
  if (disabled) return base;
  const row = rowAt(events, index);
  return row?.past === true ? `${base}, past` : stepLabel(base, verdictOfRow(row, verdicts));
}

/**
 * The list's position terms: the active row, whether one more day can be fetched, whether it is being
 * fetched, and which ends the steppers are disabled at.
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

/** True when {@code target} sits inside one of the menu's doors that own their own arrow keys. */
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

/** The status region's text: the fetch in flight, else the empty-day line, else nothing. */
export function statusText(loading, olderDayLoadingLabel, noStoredLine) {
  return loading ? `Loading ${olderDayLoadingLabel}…` : (noStoredLine ?? '');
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

/** Where the opened menu's scrollTop must go to show the active row, or null to leave it as it was. */
export function menuScrollTarget({ top, bottom, scrollTop, clientHeight }) {
  if (bottom > scrollTop + clientHeight) return bottom - clientHeight + MENU_SCROLL_PAD_PX;
  if (top < scrollTop) return Math.max(top - MENU_SCROLL_PAD_PX, 0);
  return null;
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

/** The ` · today` tail, drawn only when the same date also heads an EARLIER sub-header. */
export function todaySuffix(group, earlierDates) {
  return earlierDates.has(group.date) && group.rows.some((row) => row.dayLabel === 'Today')
    ? ' · today' : '';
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

/** Whether the row draws the big-seas bolt: served alignment, or the High-water row itself. */
export function drawsBigSeas(row) {
  return Boolean(row.bigSeasAligned || row.kind === 'hw');
}

/**
 * What a window row's score cell holds: `'scored'` (stars), `'blank'` (a shaped body carries no served
 * best star for a window that has a verdict, or for a night) or `'unscored'` (the dash).
 */
export function scoreCellKind(row, shaped, verdict) {
  if (row.scored) return 'scored';
  return shaped && row.kind !== 'hw' && (row.kind !== 'solar' || verdict) ? 'blank' : 'unscored';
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
    betterNext: null,
    auroraDoor: null,
    shaped: false,
    auroraAlertNight: null,
    auroraAlertLevel: null,
    flashKey: 0,
  };
  const out = { ...props };
  for (const key of Object.keys(defaults)) {
    if (out[key] === undefined) out[key] = defaults[key];
  }
  return out;
}
