/**
 * The words only the plan page says, apart from {@code tripPlanWords.js} so that they arrive with the page's chunk and
 * not on the first load. The same rules hold: nothing is re-derived, and no "no change" without the facts behind it.
 */
import { stampWords } from './movedWords.js';
import {
  aboutWords, changed, changedLine, nameOf, standing,
} from './tripPlanWords.js';

/** One place's line, or null where there is nothing true to say about it. */
function placeLine(place, { anyFresh, now, sunset }) {
  if (place.state === 'UNAVAILABLE') return { id: place.locationId, changed: true, text: `${nameOf(place)} is no longer available.` };
  if (!place.fresh) {
    if (!anyFresh || !place.latestAt) return null;
    const since = stampWords(place.latestAt, now);
    return { id: place.locationId, changed: false, text: `${nameOf(place)}: ${standing(place)}. No new forecast since ${since}.` };
  }
  if (!place.before) return null;
  if (!changed(place)) {
    return { id: place.locationId, changed: false, text: `${nameOf(place)}: still ${standing(place)}.` };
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

/** The line under the page's headline before it opens by itself. */
export const opensByItselfWords = (ms, eventDate) => `Your plan opens by itself ${aboutWords(ms, eventDate)}.`;
