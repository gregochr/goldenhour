import { useMemo } from 'react';
import { buildWindowCards } from '../utils/windowFirstCards.js';
import { withBaseTimes } from '../utils/baseLight.js';
import { buildHeatStripCards } from '../utils/windowFirstStrip.js';
import { buildPaneItems } from '../utils/windowFirstAway.js';

/**
 * The window cards, and the two views folded from them: the heat strip's thumbnails and the pane's items.
 *
 * <p>{@code reach} and {@code frame} group inputs for the call only. The memos depend on their members: the
 * objects are new on every render.
 *
 * @param {object} inputs
 * @param {?object} inputs.briefing the briefing the page is drawn from
 * @param {Array} inputs.upcomingEvents the events rendered, in order
 * @param {Set} inputs.travelDayDates the dates the operator is away
 * @param {string} inputs.todayStr today, UK civil date
 * @param {string} inputs.tomorrowStr tomorrow, UK civil date
 * @param {{map: Map, measured: boolean, tier: object, defaultTier: object}} inputs.reach the drive times
 *        planned from and the lens over them
 * @param {{origin: ?object, allowedIds: ?Set, locations: Array, baseLight: object}} inputs.frame what the
 *        cards are about and the light their times come from
 * @param {?number} inputs.minRating the rating lens's floor
 * @param {?object} inputs.reachVerdicts the server's headline per tier, or null
 * @param {boolean} inputs.picksLocked a Lite reader: no best bets
 * @returns {{windowCards: Array, heatStripCards: Array, paneItems: Array}}
 */
export default function useWindowCards({
  briefing, upcomingEvents, travelDayDates, todayStr, tomorrowStr, reach, frame, minRating, reachVerdicts,
  picksLocked,
}) {
  const { map, measured, tier, defaultTier } = reach;
  const { origin, allowedIds, locations, baseLight } = frame;
  const { limitMinutes } = tier;
  const defaultLimitMinutes = defaultTier.limitMinutes;

  const windowCards = useMemo(
    () => (briefing
      ? buildWindowCards(
        upcomingEvents, briefing.days, todayStr, tomorrowStr, travelDayDates, map,
        {
          limitMinutes,
          reachMeasured: measured,
          // The lens's own default, which the origin has already moved — so the gate's starting
          // point and the far mark's meaning stay one judgement (`reachLens.js`'s module rule).
          defaultLimitMinutes,
          minRating,
          // The origin's scope, applied before either gate: away, a window is about ONE region,
          // and the lens then chooses within it. Null is home and changes nothing.
          origin,
          // Outside the reader's sub-regions (S5b-1): null unless the body is shaped.
          allowedIds,
          // Whether the reader holds a place in the origin's scope, for an emptied pool's line.
          locations,
          // The time each card prints: the base's, or a fallback (F1). Display only.
          base: baseLight,
          // The server's headline for each tier (R2), or null until a matching answer is held.
          reachVerdicts,
        },
        picksLocked,
      )
      : []),
    [briefing, upcomingEvents, travelDayDates, todayStr, tomorrowStr, map, measured,
      limitMinutes, defaultLimitMinutes,
      minRating, origin, picksLocked, allowedIds, reachVerdicts, locations, baseLight],
  );

  /**
   * The heat strip's thumbnails (up to eight), chronological and travel days included.
   *
   * <p>Derived after the cards and FROM them, because every word a thumbnail prints about a window
   * is already on that window's card — deriving them independently would give the strip and the
   * row it opens two chances to disagree about one night. Away days have no card and keep their
   * slot here, which is why the event list is the spine rather than the card list.
   *
   * <p>It replaces {@code railTiles} outright (plan D1, owner-confirmed 2026-08-18): the strip is
   * the rail's job done at the window list's own grain.
   */
  const heatStripCards = useMemo(
    () => (briefing
      ? withBaseTimes(buildHeatStripCards(
        upcomingEvents, windowCards, travelDayDates, briefing.days, todayStr,
      ), baseLight)
      : []),
    [briefing, upcomingEvents, windowCards, travelDayDates, todayStr, baseLight],
  );

  // The pane's ordered contents — the cards with the away days folded back in where they fall. It
  // is derived HERE rather than in the shell for the same reason the cards are: the away days and
  // the cards are two views of one event array, and a second evaluation of the travel filter is a
  // second chance for them to disagree about which days exist. Since M5 its one reader is the
  // empty-state line, which is a question about the pane and not about the cards: a travel day has
  // no card, so the card list alone cannot say whether the pane holds anything.
  const paneItems = useMemo(
    () => buildPaneItems(upcomingEvents, windowCards, travelDayDates),
    [upcomingEvents, windowCards, travelDayDates],
  );

  return { windowCards, heatStripCards, paneItems };
}
