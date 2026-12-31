/**
 * The week's best, as This week's line names it (docs/engineering/screen-spec.md D3): "Best: tomorrow sunset · Hasty
 * Bank 4★" (the day named by `dayNames.js`). The window is the served Best bet; the place is that card's own.
 *
 * <p>Nothing here ranks. The window is the card whose served {@code pick.kind} is {@code best} (the server serves
 * at most one, and withholds it from a Lite reader and from an origin that has scoped its region away), found by that
 * flag. The place and its stars are the card's {@code bestReach}, so the line and the card name one place. With none
 * (withheld, or nothing in reach) no place is named: the line carries the pick's region and the verdict word the card
 * itself prints, since a place's rating is stars and a word only ever describes a window or an area.
 */

import { eventName } from './dayNames.js';
import { shortVerdictLabel } from './windowFirstCards.js';

/** A target type's word in the line. */
const EVENT_WORD = { SUNRISE: 'sunrise', SUNSET: 'sunset' };

/** The leading day words that read in lower case mid-line ("Best: tomorrow sunset"); a date ("Thu 31") keeps its own. */
const RELATIVE_LEAD = /^(Today|Tomorrow|Tonight)\b/;

/**
 * The week's best window, by the served flag.
 *
 * @param {Array<object>} cards the strip's descriptors (`buildHeatStripCards`)
 * @param {?Array<string>} forecastDates the days the screen shows; null leaves every card eligible
 * @param {?string} todayStr the UK civil today, for the day name
 * @returns {?{date: string, eventType: string, locationId: ?number, place: ?string, rating: ?number,
 *   region: ?string, word: ?string, name: string}} {@code place} with its {@code rating}, else {@code region} with the
 *   card's {@code word}; null when no served Best pick sits in the four days (Lite, scoped away, none served) or there is
 *   neither a place nor a region to name
 */
export function weekBestOf(cards, forecastDates, todayStr = null) {
  const pool = Array.isArray(forecastDates)
    ? (cards || []).filter((card) => forecastDates.includes(card.date))
    : (cards || []);
  // The server serves exactly one BEST pick. Should a stale cached briefing ever carry two, the EARLIEST wins: the cards
  // arrive chronologically (no ranking happens here), so the first flagged card is the soonest window to act on.
  const card = pool.find((c) => c?.pickKind === 'best' && !c.away);
  const eventWord = card ? EVENT_WORD[card.targetType] : null;
  if (!card || !eventWord) return null;
  const subject = subjectOf(card);
  if (!subject) return null;
  // The window's own card label ("Tonight sunset", "Tomorrow sunrise", "Thu 17 sunset"): one name per window.
  const label = card.label || eventName(card.date, eventWord, todayStr);
  return {
    date: card.date,
    eventType: card.targetType,
    ...subject,
    name: label.replace(RELATIVE_LEAD, (word) => word.toLowerCase()),
  };
}

/**
 * What the line names on that card: its own best place with its stars, else the pick's region with the word the card
 * prints, else nothing.
 *
 * @param {object} card the served Best bet's card
 * @returns {?{locationId: ?number, place: ?string, rating: ?number, region: ?string, word: ?string}}
 */
function subjectOf(card) {
  const spot = card.bestReach;
  if (spot) {
    return {
      locationId: spot.locationId ?? null, place: spot.locationName, rating: spot.rating, region: null, word: null,
    };
  }
  if (!card.pickRegion) return null;
  return {
    locationId: null,
    place: null,
    rating: null,
    region: card.pickRegion,
    word: shortVerdictLabel(card.verdict, card.verdictLabel) ?? null,
  };
}
