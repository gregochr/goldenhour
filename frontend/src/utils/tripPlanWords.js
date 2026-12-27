/**
 * Every word a plan says (plan-a-shoot-plan.md §4), in one pure file. The server decides best, the stars and the reason;
 * nothing here re-derives one. ⚠️ "No change" and "overnight" are said only with the facts behind them: a place is
 * {@code fresh} (a forecast newer than a baseline that has passed) and has a {@code before} to compare with.
 */
import { eventName } from './dayNames.js';
import { stampWords } from './movedWords.js';
import { formatInstantUk } from './conversions.js';

const NUMBER_WORDS = ['none', 'one', 'two', 'three', 'four'];
/** A place under this many stars is not offered as a good one. */
export const GOOD_STARS = 3;

/** "Tomorrow sunrise" */
export const planEventName = (plan, today = null) => eventName(plan.date, plan.type, today);

/** "Tomorrow sunrise plan" */
export const planTitle = (plan, today) => `${planEventName(plan, today)} plan`;

/** "1 place", "3 places" */
export const placesWords = (n) => `${n} ${n === 1 ? 'place' : 'places'}`;

/** "05:10" on the UK clock. */
export function timeWords(ms) {
  return formatInstantUk(new Date(ms), { hour: '2-digit', minute: '2-digit', hour12: false });
}

/** "A", "A and B", "A, B and C". */
function andList(names) {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

const nameOf = (place) => place.name ?? 'A place';

/** The toast after a press on the card. */
export function addedWords(on, date, type, today = null) {
  const what = `${planEventName({ date, type }, today)} plan`;
  return on ? `Added to your ${what}.` : `Removed from your ${what}.`;
}

/** The card button's visible word and its accessible name, which starts with that word (label in name). */
export function planButtonWords(on, name, date, type, today = null) {
  const when = planEventName({ date, type }, today);
  return on
    ? { visible: 'Planned', name: `Planned: ${name} for ${when}. Remove from the plan.` }
    : { visible: 'Plan', name: `Plan ${name} for ${when}` };
}

/** Where a place's move says something other than "no change": whether its state or star differs from the baseline's. */
function changed(place) {
  return place.before != null && (place.before.state !== place.state || place.before.stars !== place.stars);
}

/** A reason as the end of a sentence: ": more low cloud expected on the horizon." */
function because(reason) {
  return reason ? `: ${reason.replace(/\.$/, '')}.` : '.';
}

/** The sentence for a fresh place that changed. */
function changedLine(place) {
  const name = nameOf(place);
  const before = place.before.stars;
  const previously = before == null ? '' : ` Previously ${before}★.`;
  if (place.state === 'STOOD_DOWN') return `${name} was stood down: the weather looked poor.${previously}`;
  if (place.state === 'NOT_RATED') {
    return place.tooChangeable
      ? `${name} wasn't rated: the weather was too changeable.`
      : `${name} wasn't rated.${previously}`;
  }
  if (before == null) return `${name} is now rated ${place.stars}★.`;
  const way = place.stars > before ? 'up to' : 'down to';
  return `${name} is ${way} ${place.stars}★, previously ${before}★${because(place.reason)}`;
}

/** One place's line, or null where there is nothing true to say about it. */
function placeLine(place, { anyFresh, now }) {
  if (place.state === 'UNAVAILABLE') return { id: place.locationId, changed: true, text: `${nameOf(place)} is no longer available.` };
  if (!place.fresh) {
    if (!anyFresh || !place.latestAt) return null;
    return { id: place.locationId, changed: false, text: `${nameOf(place)}: no new forecast since ${stampWords(place.latestAt, now)}.` };
  }
  if (!place.before) return null;
  if (!changed(place)) return { id: place.locationId, changed: false, text: `${nameOf(place)}: no change.` };
  return { id: place.locationId, changed: true, text: changedLine(place) };
}

/**
 * The lines under the headline: the places that changed, then those that did not. A one-place plan's headline is its line.
 *
 * @param {object} update the served update
 * @param {Date} now
 * @returns {Array<{id: number, changed: boolean, text: string}>}
 */
export function changeLines(update, now) {
  const places = update.places;
  if (places.length === 1) return [];
  const anyFresh = places.some((p) => p.fresh);
  const lines = places.map((p) => placeLine(p, { anyFresh, now })).filter(Boolean);
  return [...lines.filter((l) => l.changed), ...lines.filter((l) => !l.changed)];
}

/** "Example Castle: 4★, no change overnight." and its kin, for a plan of one place. */
function onePlace(place, { sunset, since }) {
  const name = nameOf(place);
  if (place.state === 'UNAVAILABLE') return `${name} is no longer available.`;
  if (place.state !== 'RATED') {
    return place.fresh && place.before && changed(place) ? changedLine(place) : `${name} could not be rated.`;
  }
  const head = `${name}: ${place.stars}★`;
  if (since) return `${head}. No new forecast since ${since}.`;
  const before = place.before;
  if (before?.stars == null || !place.fresh) return `${head}.`;
  if (before.stars !== place.stars) return `${head}, ${place.stars > before.stars ? 'up' : 'down'} from ${before.stars}★.`;
  if (before.state !== place.state) return `${head}.`;
  return sunset ? `${head}, no change since this morning.` : `${head}, no change overnight.`;
}

/** Whether every place has a forecast newer than the baseline and reads the same as then. */
function nothingChanged(places) {
  return places.length > 0 && places.every((p) => p.fresh && p.before != null && !changed(p));
}

/** The headline for one best place at three stars or more. */
function bestHeadline(update, best, { opened, sunset, since }) {
  const name = nameOf(best);
  const stars = `${best.stars}★`;
  if (!opened) return { headline: `${name} looks best so far, ${stars}.`, sub: null };
  if (since) return { headline: `No new forecast since ${since}.`, sub: `${name} looked best then, ${stars}.` };
  const comparable = best.before != null && update.bestBefore.length > 0;
  const still = comparable && update.bestBefore.includes(best.locationId);
  const open = update.places.filter((p) => p.state !== 'UNAVAILABLE');
  if (still && nothingChanged(open)) {
    return {
      headline: sunset ? 'No change since this morning.' : 'No change overnight.',
      sub: `${name} still looks best, ${stars}.`,
    };
  }
  if (!comparable) return { headline: `${name} looks best, ${stars}.`, sub: null };
  return { headline: `${name} ${still ? 'still' : 'now'} looks best, ${stars}.`, sub: null };
}

/** "No new forecast since 21:10" only when no available place has one, and the update says when the last was. */
function staleSince(update, open, now) {
  return update.baselinePassed && open.length > 0 && open.every((p) => !p.fresh) && update.latestForecastAt
    ? stampWords(update.latestForecastAt, now) : null;
}

/**
 * The headline, the line under it and the best place to drive to (null when none is offered: a tie, all poor, none rated).
 *
 * @param {object} args
 * @param {object} args.update the served update
 * @param {boolean} args.opened the opening time has come
 * @param {Date} args.now
 * @returns {{headline: string, sub: ?string, bestId: ?number}}
 */
export function headlineFor({ update, opened, now }) {
  const open = update.places.filter((p) => p.state !== 'UNAVAILABLE');
  const rated = open.filter((p) => p.state === 'RATED');
  const sunset = update.type === 'SUNSET';
  const since = opened ? staleSince(update, open, now) : null;
  const none = { sub: null, bestId: null };
  if (update.places.length === 1) {
    const place = update.places[0];
    return {
      headline: onePlace(place, { sunset, since }),
      sub: null,
      bestId: place.state === 'RATED' && place.stars >= GOOD_STARS ? place.locationId : null,
    };
  }
  const count = NUMBER_WORDS[update.places.length] ?? update.places.length;
  const best = rated.filter((p) => update.best.includes(p.locationId));
  if (best.length === 0) return { ...none, headline: `None of your ${count} could be rated.` };
  const top = best[0].stars;
  if (top < GOOD_STARS) {
    return {
      ...none,
      headline: `None of your ${count} looks good.`,
      sub: `The best is ${andList(best.map(nameOf))}, at ${top}★.`,
    };
  }
  if (best.length > 1) {
    const all = best.length === 2 ? 'both' : 'all';
    return { ...none, headline: `A tie: ${andList(best.map(nameOf))}, ${all} ${top}★.` };
  }
  return { ...bestHeadline(update, best[0], { opened, sunset, since }), bestId: best[0].locationId };
}

/**
 * The strip's two lines. Before the opening time (or before the update is read) line one names the plan; after it line one
 * is the page's headline.
 *
 * @param {object} args
 * @param {object} args.plan
 * @param {?object} args.next the second plan, mentioned on line two
 * @param {string} args.today
 * @param {boolean} args.opened
 * @param {?string} args.headline the page's headline, once read
 * @param {?number} args.openFrom the time the update is from, epoch ms
 * @param {?string} args.latest the served latest forecast time, already in words
 * @returns {{line1: string, line2: string}}
 */
export function stripLines({
  plan, next, today, opened, headline, openFrom, latest,
}) {
  const after = opened && headline;
  const also = next ? ` · and ${planEventName(next, today)}` : '';
  if (after) {
    const forecast = latest ? ` · latest forecast ${latest}` : '';
    return { line1: headline, line2: `${planTitle(plan, today)}${next ? also : forecast}` };
  }
  const from = openFrom != null ? `Update from about ${timeWords(openFrom)}` : 'Your plan';
  return {
    line1: `${planTitle(plan, today)} · ${placesWords(plan.locationIds.length)}`,
    line2: `${from}${also}`,
  };
}
