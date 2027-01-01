/**
 * Every word a plan says (plan-a-shoot-plan.md §4), in one pure file. The server decides best, the rating and the reason;
 * nothing here re-derives one. A rating is told as its word, and what counts as a change is a change of state or of
 * word, a Standout gained or lost included (verdict-words-plan.md phase 4): a 1★ to 2★ is Poor both times. ⚠️ "No change" and "overnight" are said only with the facts behind them: a place is
 * {@code fresh} (a forecast newer than a baseline that has passed) and has a {@code before} to compare with.
 */
import { dayName, eventName } from './dayNames.js';
import { ukDateStr } from './mapDates.js';
import { isFar, movedFarSentence, movedSlightlySentence, standoutMovedSentence } from './moveSentences.js';
import { stampWords } from './dayWords.js';
import { ratingFace } from './ratingFace.js';
import { formatInstantUk } from './conversions.js';
import { VERDICT_WORDS } from './verdictWords.js';

const NUMBER_WORDS = ['none', 'one', 'two', 'three', 'four'];
/** A place rated under this, which is Poor, is not offered as a good one. */
export const GOOD_STARS = 3;

/** "Tomorrow sunrise": the page's heading and the switch between two plans. */
export const planEventName = (plan, today = null) => eventName(plan.date, plan.type, today);

/** "today's sunrise", "tomorrow's sunset", or for a later day "Tue 29 sunrise": only those two take the possessive. */
export function planWhen(plan, today = null) {
  const word = plan.type === 'SUNRISE' ? 'sunrise' : 'sunset';
  const anchor = today ?? ukDateStr();
  const day = dayName(plan.date, anchor);
  return day.word === 'Today' || day.word === 'Tomorrow'
    ? `${day.word.toLowerCase()}'s ${word}` : `${day.date} ${word}`;
}

/** "Tomorrow's sunrise plan" */
export function planTitle(plan, today = null) {
  const when = planWhen(plan, today);
  return `${when.charAt(0).toUpperCase()}${when.slice(1)} plan`;
}

/** "1 place", "3 places" */
export const placesWords = (n) => `${n} ${n === 1 ? 'place' : 'places'}`;

/** "05:10" on the UK clock. */
export function timeWords(ms) {
  return formatInstantUk(new Date(ms), { hour: '2-digit', minute: '2-digit', hour12: false });
}

/** The time, with its day where that is not the event's, as the card writes a departure: "20:40 (Mon)". */
function timeOn(ms, eventDate) {
  const date = ukDateStr(new Date(ms));
  return date === eventDate ? timeWords(ms) : `${timeWords(ms)} (${dayName(date).weekday})`;
}

/** "A", "A and B", "A, B and C". */
function andList(names) {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

export const nameOf = (place) => place.name ?? 'A place';

/** The toast after a press on the card. */
export function addedWords(on, date, type, today = null) {
  const when = planWhen({ date, type }, today);
  return on ? `Added to your plan for ${when}.` : `Removed from your plan for ${when}.`;
}

/** The card button's visible word and its accessible name, which starts with that word (label in name). */
export function planButtonWords(on, name, date, type, today = null) {
  const when = planWhen({ date, type }, today);
  return on
    ? { visible: 'Planned', name: `Planned: ${name} for ${when}. Remove from the plan.` }
    : { visible: 'Plan', name: `Plan ${name} for ${when}` };
}

/** A rating as one word, "Standout" for a 5, or null where there is none. */
const ratingWords = (stars) => (stars == null ? null : ratingFace(stars, true).text);

/** The word a state reads as: a ruled-out place is Poor, and an unrated one has no word. */
function stateWord({ state, stars }) {
  if (state === 'STOOD_DOWN') return VERDICT_WORDS.STAND_DOWN;
  return state === 'RATED' ? ratingWords(stars) : state;
}

/** Whether a place reads differently from the baseline. A move inside one word is not a change, rated or ruled out. */
export function changed(place) {
  const { before } = place;
  return before != null && stateWord(before) !== stateWord(place);
}

/** The served reason as its own sentence, or nothing. */
function reasonSentence(reason) {
  if (!reason) return '';
  return ` ${reason.charAt(0).toUpperCase()}${reason.slice(1).replace(/\.$/, '')}.`;
}

/** How a place stands now: its word, or "not rated". */
export function standing(place) {
  if (place.state === 'RATED') return ratingWords(place.stars);
  return place.state === 'STOOD_DOWN' ? VERDICT_WORDS.STAND_DOWN : 'not rated';
}

/** What follows a ruled-out place's word wherever it is said: the reason, always. */
export function ruledOutWhy(place) {
  return place.state === 'STOOD_DOWN' ? ' Ruled out by the weather.' : '';
}

/** The baseline a plan compares with: this morning's forecast for a sunset, last night's for a sunrise. */
function sinceBaseline(sunset) {
  return sunset ? 'since this morning' : 'overnight';
}

/**
 * A move from one rating to another whose words differ: gently for one star, plainly for more, and a Standout gained
 * or lost under the same word said as that. The baseline is this morning for a sunset, last night for a sunrise.
 */
function moveWords(from, to, sunset) {
  const [before, after] = [ratingFace(from, true), ratingFace(to, true)];
  if (before.word === after.word) return standoutMovedSentence(after.word, after.standout);
  const up = to > from;
  if (isFar({ from, to })) {
    return movedFarSentence(up, before.text, after.text, sinceBaseline(sunset));
  }
  return movedSlightlySentence(after.text, up, sunset ? 'this morning' : 'last night');
}

/**
 * The sentence for a fresh place that changed: its name, how it stands now, then what it was. The served reason is
 * given only where the word itself changed.
 *
 * @param {object} place
 * @param {boolean} sunset whether the plan is for a sunset
 * @returns {string}
 */
export function changedLine(place, sunset) {
  const name = nameOf(place);
  const head = `${name}: ${standing(place)}`;
  const before = place.before.stars;
  const was = place.before.state === 'STOOD_DOWN' ? VERDICT_WORDS.STAND_DOWN : (before != null ? ratingWords(before) : null);
  const previously = was == null ? '' : ` Previously ${was}.`;
  if (place.state === 'STOOD_DOWN') return `${head}.${ruledOutWhy(place)}${previously}`;
  if (place.state === 'NOT_RATED') {
    return place.tooChangeable ? `${head}. The weather was too changeable.` : `${head}.${previously}`;
  }
  if (place.before.state === 'STOOD_DOWN' && ratingWords(place.stars) !== VERDICT_WORDS.STAND_DOWN) {
    return `${head}, up from ${VERDICT_WORDS.STAND_DOWN}.${reasonSentence(place.reason)}`;
  }
  if (before == null) return `${name}: now rated ${ratingWords(place.stars)}.`;
  if (ratingWords(before) === ratingWords(place.stars)) return `${head}.`;
  const sameWord = ratingFace(before, true).word === ratingFace(place.stars, true).word;
  return `${name}: ${moveWords(before, place.stars, sunset)}${sameWord ? '' : reasonSentence(place.reason)}`;
}

/** "Example Castle: still Worth it. No change overnight." and its kin, for a plan of one place. */
function onePlace(place, { opened, sunset, since }) {
  const name = nameOf(place);
  if (place.state === 'UNAVAILABLE') return `${name} is no longer available.`;
  // Before it opens nothing is compared: a move or "no change overnight" said the evening before would be a claim too soon.
  if (!opened) return `${name}: ${standing(place)}.${ruledOutWhy(place)}`;
  if (place.state !== 'RATED') {
    return place.fresh && changed(place) ? changedLine(place, sunset) : `${name}: ${standing(place)}.${ruledOutWhy(place)}`;
  }
  return oneRatedPlace(place, { sunset, since });
}

/** {@link onePlace}'s line for a rated place, once the plan has opened. */
function oneRatedPlace(place, { sunset, since }) {
  const name = nameOf(place);
  const head = `${name}: ${standing(place)}`;
  if (since) return `${head}. No new forecast since ${since}.`;
  const before = place.before;
  if (before?.state === 'STOOD_DOWN' && place.fresh && changed(place)) return changedLine(place, sunset);
  if (before?.stars == null || !place.fresh) return `${head}.`;
  if (ratingWords(before.stars) !== standing(place)) return `${name}: ${moveWords(before.stars, place.stars, sunset)}`;
  if (before.state !== place.state) return `${head}.`;
  return `${name}: still ${standing(place)}. No change ${sinceBaseline(sunset)}.`;
}

/** Whether every place has a forecast newer than the baseline and reads the same as then. */
function nothingChanged(places) {
  return places.length > 0 && places.every((p) => p.fresh && p.before != null && !changed(p));
}

/** The headline for one best place that is Maybe or better. */
function bestHeadline(update, best, { opened, sunset, since }) {
  const name = nameOf(best);
  const word = standing(best);
  if (!opened) return { headline: `${name} looks best so far, ${word}.`, sub: null };
  if (since) return { headline: `No new forecast since ${since}.`, sub: `${name} looked best then, ${word}.` };
  const comparable = best.before != null && update.bestBefore.length > 0;
  const still = comparable && update.bestBefore.includes(best.locationId);
  const open = update.places.filter((p) => p.state !== 'UNAVAILABLE');
  if (still && nothingChanged(open)) {
    const headline = `No change ${sinceBaseline(sunset)}.`;
    const sub = `${name} still looks best, ${word}.`;
    // The strip has one line for both: without the second sentence it would not say which place.
    return { headline, sub, strip: `${headline} ${sub}` };
  }
  if (!comparable) return { headline: `${name} looks best, ${word}.`, sub: null };
  return { headline: `${name} ${still ? 'still' : 'now'} looks best, ${word}.`, sub: null };
}

/** "No new forecast since 21:10" only when no available place has one, and the update says when the last was. */
function staleSince(update, open, now) {
  return update.baselinePassed && open.length > 0 && open.every((p) => !p.fresh) && update.latestForecastAt
    ? stampWords(update.latestForecastAt, now) : null;
}

/** The headline where no place is best: none rated, or all the rated ones tied out of it. */
function noBestHeadline({ pair, count, ruledOut, anyRated }) {
  if (ruledOut && !anyRated) {
    return pair ? 'Neither place looks promising so far.' : `None of your ${count} looks promising so far.`;
  }
  return pair ? 'Neither place has a rating.' : `None of your ${count} has a rating.`;
}

/** The row of the plan's table the served update reads as, and the place it offers to drive to. */
function rowFor(update, { opened, sunset, since }) {
  const open = update.places.filter((p) => p.state !== 'UNAVAILABLE');
  const rated = open.filter((p) => p.state === 'RATED');
  if (update.places.length === 1) {
    const place = update.places[0];
    return {
      headline: onePlace(place, { opened, sunset, since }),
      sub: null,
      bestId: place.state === 'RATED' && place.stars >= GOOD_STARS ? place.locationId : null,
      namesTime: true,
    };
  }
  const none = { sub: null, bestId: null };
  const pair = update.places.length === 2;
  const count = NUMBER_WORDS[update.places.length] ?? update.places.length;
  const best = rated.filter((p) => update.best.includes(p.locationId));
  const ruledOut = open.some((p) => p.state === 'STOOD_DOWN');
  if (best.length === 0) {
    return { ...none, headline: noBestHeadline({ pair, count, ruledOut, anyRated: rated.length > 0 }) };
  }
  const word = standing(best[0]);
  if (best[0].stars < GOOD_STARS) {
    return {
      ...none,
      headline: pair ? 'Neither place looks promising.' : `None of your ${count} looks promising.`,
      // Not beside a ruled-out place: it is Poor too, and "highest rated" would rank one Poor above another.
      sub: ruledOut ? null : `${andList(best.map(nameOf))} ${best.length > 1 ? 'are' : 'is'} highest rated, ${word}.`,
    };
  }
  if (best.length > 1) {
    if (best.length === 2) return { ...none, headline: `${andList(best.map(nameOf))} both look best, ${word}.` };
    const many = NUMBER_WORDS[best.length] ?? String(best.length);
    return { ...none, headline: `${many.charAt(0).toUpperCase()}${many.slice(1)} places look best, ${word}.` };
  }
  return {
    ...bestHeadline(update, best[0], { opened, sunset, since }), bestId: best[0].locationId, namesTime: true,
  };
}

/**
 * The headline, the line under it and the best place to drive to. There is none before the opening time, nor for a tie,
 * all poor or none rated. With no place fresh, every row leads with the last forecast's time.
 *
 * @param {object} args
 * @param {object} args.update the served update
 * @param {boolean} args.opened the opening time has come
 * @param {Date} args.now
 * @returns {{headline: string, sub: ?string, bestId: ?number, strip: (string|undefined)}} {@code strip} is the strip's line
 *   one where the headline alone would not do
 */
export function headlineFor({ update, opened, now }) {
  const open = update.places.filter((p) => p.state !== 'UNAVAILABLE');
  const since = opened ? staleSince(update, open, now) : null;
  const row = rowFor(update, { opened, sunset: update.type === 'SUNSET', since });
  const bestId = opened ? row.bestId : null;
  if (since && !row.namesTime) {
    return { headline: `No new forecast since ${since}.`, sub: [row.headline, row.sub].filter(Boolean).join(' '), bestId };
  }
  return {
    headline: row.headline, sub: row.sub, bestId, ...(row.strip ? { strip: row.strip } : {}),
  };
}

/** "from about 05:10", with the day where that is not the event's: how the strip says an opening time. */
const aboutWords = (ms, eventDate) => `from about ${timeOn(ms, eventDate)}`;

/** The question the strip and the page ask after the event, and what the strip says under it. */
export function howWasWords(type) {
  return {
    question: `How was ${type === 'SUNRISE' ? "this morning's sunrise" : "this evening's sunset"}?`,
    hint: 'If you went, rate the place you chose',
    which: 'Which one did you go to?',
  };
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
 * @param {?number} args.openFrom when it opens by itself, epoch ms; null when that time has gone or it has opened
 * @param {?string} args.latest the served latest forecast time, already in words; its "today" is left off after "Today's"
 * @returns {{line1: string, line2: string}}
 */
export function stripLines({
  plan, next, today, opened, headline, openFrom, latest,
}) {
  const after = opened && headline;
  const also = next ? ` · and ${planWhen(next, today)}` : '';
  if (after) {
    // The same line opens "Today's …", so it does not say the day again.
    const stamp = plan.date === today ? latest?.replace(/ today$/, '') : latest;
    const forecast = stamp ? ` · latest forecast ${stamp}` : '';
    return { line1: headline, line2: `${planTitle(plan, today)}${forecast}${also}` };
  }
  const look = plan.locationIds.length === 1 ? 'See the latest forecast' : 'See how your places compare';
  const from = openFrom != null ? `Opens by itself ${aboutWords(openFrom, plan.date)}` : look;
  return {
    line1: `${planTitle(plan, today)} · ${placesWords(plan.locationIds.length)}`,
    line2: `${from}${also}`,
  };
}
