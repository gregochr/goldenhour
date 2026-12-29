/**
 * The words only the plan page says, apart from {@code tripPlanWords.js} so that they arrive with the page's chunk and
 * not on the first load. The same rules hold: nothing is re-derived, and no "no change" without the facts behind it.
 */
import { dayName } from './dayNames.js';
import { dayWord, stampWords } from './dayWords.js';
import { ukDateStr } from './mapDates.js';
import { ratingFace } from './ratingFace.js';
import {
  changed, changedLine, nameOf, ruledOutWhy, standing, timeWords,
} from './tripPlanWords.js';
import { steadyWordParts } from './verdictSentences.js';
import { VERDICT_WORDS } from './verdictWords.js';

/** One place's line, or null where there is nothing true to say about it. */
function placeLine(place, { anyFresh, now, sunset }) {
  if (place.state === 'UNAVAILABLE') return { id: place.locationId, changed: true, text: `${nameOf(place)} is no longer available.` };
  if (!place.fresh) {
    if (!anyFresh || !place.latestAt) return null;
    const since = stampWords(place.latestAt, now);
    return {
      id: place.locationId, changed: false,
      text: `${nameOf(place)}: ${standing(place)}.${ruledOutWhy(place)} No new forecast since ${since}.`,
    };
  }
  if (!place.before) return null;
  if (!changed(place)) {
    return { id: place.locationId, changed: false, text: `${nameOf(place)}: still ${standing(place)}.${ruledOutWhy(place)}` };
  }
  return { id: place.locationId, changed: true, text: changedLine(place, sunset) };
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
  const sunset = update.type === 'SUNSET';
  const lines = places.map((p) => placeLine(p, { anyFresh, now, sunset })).filter(Boolean);
  return [...lines.filter((l) => l.changed), ...lines.filter((l) => !l.changed)];
}

/** The tier each verdict word means, which its colour is keyed on; a Standout is Worth it. */
const TIER_BY_WORD = Object.fromEntries(Object.entries(VERDICT_WORDS).map(([tier, word]) => [word, tier]));

/**
 * What a place's card shows of its forecast's history: nothing without two points and a rating among them; one sentence
 * where every point is the same rating (in parts, with the word's tier); else the graph. The sentence is dropped, with nothing in its place, where the
 * baseline has passed and the place has no newer forecast, as "Steady" would sit against "No new forecast since".
 *
 * @param {?object} fact the served update's place
 * @param {object} args
 * @param {boolean} args.baselinePassed the served update's
 * @param {Date} args.now
 * @returns {?({line: {before: string, word: string, after: string, tier: string}}|{graph: true})}
 */
export function cardHistory(fact, { baselinePassed, now }) {
  const points = fact?.history?.points ?? [];
  if (points.length < 2 || !points.some((p) => p.state === 'RATED')) return null;
  const [first] = points;
  if (!points.every((p) => p.state === 'RATED' && p.stars === first.stars)) return { graph: true };
  if (baselinePassed && !fact.fresh) return null;
  const face = ratingFace(first.stars, true);
  return { line: { ...steadyWordParts(face.text, dayWord(first.at, now).word), tier: TIER_BY_WORD[face.word] } };
}

/** "today", "tomorrow" or "on Wed": the UK civil day of the instant, always said. */
function onWhichDay(ms, now) {
  const { word, weekday } = dayName(ukDateStr(new Date(ms)), ukDateStr(now));
  return word === 'Today' || word === 'Tomorrow' ? word.toLowerCase() : `on ${weekday}`;
}

/** The line under the page's headline before the plan opens by itself: when to look again. */
export const checkBackWords = (ms, now) => `Check back from about ${timeWords(ms)} ${onWhichDay(ms, now)} for the latest forecast before you set off.`;
