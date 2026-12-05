/**
 * The one screen's shell: the pure bodies of its `useMemo` calls.
 *
 * <p>Moved out of {@code WindowFirstShell.jsx} unchanged (code-quality plan, Phase 3, shell PR 1). The shell keeps
 * each `useMemo` and its dependency array; only the body is a call into here, so memoisation and identity are exactly
 * what they were.
 */
import { originAction } from './planOrigin.js';
import { windowTopics } from './windowFirstTopics.js';

/** The matrix's Ask highlight when there is none to show: one shared, empty map, so nothing re-renders for it. */
export const NO_HIGHLIGHT = new Map();

/**
 * What the strip's key and note need on a body shaped by the reader's sub-region picks (S5b-1): the places the picks
 * cover and the roster size. Null for every other reader.
 *
 * @param {*} allowedLocationIds the served list of allowed ids, an array only for a picks-shaped body
 * @param {number} total the roster size
 * @returns {?{allowed: number, total: number}}
 */
export function picksFactsOf(allowedLocationIds, total) {
  return Array.isArray(allowedLocationIds) ? { allowed: allowedLocationIds.length, total } : null;
}

/**
 * The ids Coming up lists under its All filter: every served entry, but only while the feed is READY (a stale
 * `events` while a retry loads, or after a failure, names rows that are not on screen).
 *
 * @param {string} status the feed's status
 * @param {?{entries?: Array<{id: *}>}} events the served feed
 * @returns {Set}
 */
export function comingUpEntryIdsOf(status, events) {
  return status === 'ready' ? new Set((events?.entries ?? []).map((entry) => entry.id)) : new Set();
}

/**
 * The roster location a sheet's spot names: by id first, then by name; null with no spot or no roster.
 *
 * @param {?{id: *, name: string}} sheetSpot
 * @param {*} locations the enabled roster
 * @returns {?object}
 */
export function sheetLocationOf(sheetSpot, locations) {
  if (!sheetSpot || !Array.isArray(locations)) return null;
  return locations.find((l) => (sheetSpot.id != null && l?.id === sheetSpot.id))
    || locations.find((l) => l?.name === sheetSpot.name)
    || null;
}

/**
 * The matrix's Ask highlight: the card the conversation's selected pick joins to, as a one-entry map of window key to
 * rank. Off the moment Ask is: a server that answered 404 hides every surface but keeps the conversation, and a ring
 * with no surface left to clear it would be stuck on the card for the session. A NIGHT pick highlights no card: the
 * matrix is a grid of solar windows (`docs/engineering/ask-night-plan.md` §2.6).
 *
 * @param {object} state
 * @param {boolean} state.askAvailable
 * @param {boolean} state.operationsShown
 * @param {boolean} state.mapOpen
 * @param {boolean} state.askSheetShown
 * @param {?number} state.askActiveRank
 * @param {Array<{rank: number, windowKey: string, night?: boolean}>} state.pickCards
 * @returns {Map}
 */
export function askHighlightOf({
  askAvailable, operationsShown, mapOpen, askSheetShown, askActiveRank, pickCards,
}) {
  if (!askAvailable || operationsShown || mapOpen || askSheetShown || askActiveRank == null) return NO_HIGHLIGHT;
  const card = pickCards.find((c) => c.rank === askActiveRank);
  return card && !card.night ? new Map([[card.windowKey, card.rank]]) : NO_HIGHLIGHT;
}

/**
 * What the location sheet's "Plan from here" offer says: the sheet's own words naming the region, never the search
 * dropdown's (that box's subject is a region; this dialog's is a place). Precedence, not subsumption: a region can be
 * off, baseless and current at once, and this order is the one `originAction` documents. Carries the RECORD, not an
 * origin descriptor.
 *
 * @param {?{regionName?: string}} sheetSpot
 * @param {?Array<object>} regions the region roster
 * @param {?{id?: *}} origin the plan's origin
 * @returns {?{name: string, reason: ?string, region: ?object}}
 */
export function sheetPlanFromOf(sheetSpot, regions, origin) {
  const name = sheetSpot?.regionName || null;
  if (!name) return null;
  const record = (regions || []).find((r) => r?.name === name) || null;
  if (!record) return null;
  const { can, off, based, current } = originAction(record, origin?.id ?? null);
  let reason = null;
  if (off) reason = `${name} is switched off`;
  else if (!based) reason = `${name} has no base town to plan from`;
  else if (current) reason = `Already planning from ${name}`;
  return { name, reason, region: can ? record : null };
}

/**
 * The windows Find offers on the Map: only those the map's own window control can reach (all of them while the
 * forecast dates are not known).
 *
 * @param {Array<{date: string}>} heatStripCards
 * @param {?Array<string>} forecastDates
 * @returns {Array<object>}
 */
export function mapFindWindowsOf(heatStripCards, forecastDates) {
  return Array.isArray(forecastDates)
    ? heatStripCards.filter((card) => forecastDates.includes(card.date))
    : heatStripCards;
}

/**
 * The safety warning a topic on this plan carries, and the window it is about. Through the SAME A8 filter the cards
 * and the window popup use, not over the raw badge list: a region-scoped hazard the scope drops shows on no card.
 *
 * @param {Array<object>} windowCards
 * @param {*} topicIndex
 * @param {*} planScopeNames
 * @returns {?{note: string, window: string}}
 */
export function planSafetyOf(windowCards, topicIndex, planScopeNames) {
  const hit = windowCards
    .flatMap((card) => windowTopics(card.key, card.allBadges, topicIndex, planScopeNames)
      .map((row) => ({ card, badge: row.badge })))
    .find((pair) => pair.badge?.safetyNote);
  return hit == null ? null : {
    note: hit.badge.safetyNote,
    window: [hit.card.kicker, hit.card.when].filter(Boolean).join(' '),
  };
}
