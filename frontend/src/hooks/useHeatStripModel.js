import { useCallback, useMemo } from 'react';
import { paletteFor } from '../utils/palette.js';
import { useTheme } from './useTheme.js';
import { bbox } from '../utils/heatField.js';
import { beyondRegions } from '../utils/planningArea.js';
import { scopeRegions, scopeSpots } from '../utils/planOrigin.js';
import { topMovers } from '../utils/movement.js';
import { buildWindowMatrix } from '../utils/windowFirstMatrix.js';
import { buildTopicIndex } from '../utils/windowFirstTopics.js';
import {
  anySkyIn, cardWarningsFor, decorateLanes, derivedFor, glanceLanesFor, laneEntryKeyOf, plateHatchedFor,
  quietDatesOf, stoodInFrameOf, thumbAspect, unratedPlacesFor, unscoredKeys, warningLanesFor, watchedPlacement,
} from '../utils/heatStripModel.js';

/**
 * What each card says about the stood-down and not-yet-rated ground of its thumbnail, as callbacks over the strip's
 * lookups. Each keeps the dependency list it had in the strip, so a callback changes identity exactly when it did before.
 *
 * @param {object} inputs
 * @param {boolean} inputs.shaped whether the body is shaped by the reader's sub-region picks
 * @param {Set<string>} inputs.unscored the windows the payload says carry no rating
 * @param {Array<string>} inputs.scopeNames the scope region names
 * @param {?Map} inputs.groundSets the per-window grounds of a shaped body
 * @param {?Map} inputs.stoodSets the weather-stood places, by window key
 * @param {?Map} inputs.unratedSets the unrated places, by window key
 * @returns {{stoodInFrame: Function, plateHatched: Function, unratedFor: Function}} a window's stood places inside the
 *          frame, whether a card's plate is hatched whole, and the places a card's canvas hatches as "not rated yet"
 */
function useCardGrounds({
  shaped, unscored, scopeNames, groundSets, stoodSets, unratedSets,
}) {
  const stoodInFrame = useCallback(
    (key) => stoodInFrameOf(stoodSets, scopeNames, shaped, groundSets, key),
    [stoodSets, scopeNames, shaped, groundSets],
  );
  /**
   * Whether ANY card on screen has stood-down ground drawn on its thumbnail (big-seas plan F4): the
   * legend's third swatch shows only then. The same predicate the paint pass uses (a non-away card
   * with a non-empty stood list), so the key never names a mark that is not on screen.
   */
  const plateHatched = useCallback(
    (card) => plateHatchedFor(shaped, unscored, stoodInFrame, card),
    [shaped, unscored, stoodInFrame],
  );
  const unratedFor = useCallback(
    (card) => unratedPlacesFor({
      shaped, unscored, stoodInFrame, groundSets, unratedSets,
    }, card),
    [shaped, unscored, stoodInFrame, groundSets, unratedSets],
  );
  return { stoodInFrame, plateHatched, unratedFor };
}

/**
 * Everything the heat strip derives from its props, as memos: the framing, the matrix, the lanes, the watched dates, the
 * warnings, the quiet days and each card's own facts.
 *
 * <p>Called from {@code WindowFirstHeatStrip} ahead of its first effect, so every effect reads the same values it
 * always did. Each memo keeps the dependency list it had in the component, so a value changes identity exactly when it
 * did before; the rules themselves live in {@code utils/heatStripModel.js}.
 *
 * @param {object} inputs
 * @param {Array<object>} inputs.cards the window cards, chronological
 * @param {Array<object>} inputs.spots the whole heat catalogue
 * @param {?Map} inputs.reachById per-user reach, keyed by location id
 * @param {?object} inputs.origin the away origin, or null at home
 * @param {string} inputs.todayStr the UK civil date
 * @param {?Array<object>} inputs.hotTopics the served hot topics
 * @param {?Array<object>} inputs.comingUpEntries the served almanac entries
 * @param {*} inputs.renderedEntryIds the entries Further ahead lists
 * @param {?Set<string>} inputs.openableKeys the windows a pill can open
 * @param {?Array<string>} inputs.forecastDates the dates the reader holds a colour forecast for
 * @param {?Function} inputs.onShowOnMap the Map door; its presence is what lets a lane name one
 * @param {?Function} inputs.onOpenLaneOnMap the window route a lane can take
 * @param {?Function} inputs.onOpenWatched a watched lane's press
 * @param {object} inputs.favourites the favourites context value
 * @param {object} inputs.servedWarnings the shared warnings (the context value)
 * @param {boolean} inputs.shaped whether the body is shaped by the reader's sub-region picks
 * @param {?Map} inputs.groundSets the per-window grounds of a shaped body
 * @param {?Map} inputs.stoodSets the weather-stood places, by window key
 * @param {?Map} inputs.unratedSets the unrated places, by window key
 * @returns {object} the framing ({@code framed}, {@code scopeNames}, {@code beyond}, {@code fitTo},
 *          {@code frameAspect}), the grid ({@code movers}, {@code matrix}, {@code anySky}), the lanes
 *          ({@code glanceLanes}, {@code watched}, {@code decoratedLanes}, {@code lanesDrawn}, {@code laneEntryKey}),
 *          the warnings ({@code cardWarnings}, {@code warningLanes}), the folds ({@code quietDates}), and the per-card
 *          facts ({@code derived}, {@code unscored}, {@code stoodInFrame}, {@code plateHatched}, {@code unratedFor})
 */
export function useHeatStripModel({
  cards, spots, reachById, origin, todayStr, hotTopics, comingUpEntries, renderedEntryIds, openableKeys, forecastDates,
  onShowOnMap, onOpenLaneOnMap, onOpenWatched, favourites, servedWarnings, shaped, groundSets, stoodSets, unratedSets,
}) {
  // Framing is the ONE thing scope is allowed to decide about the field: which regions are in shot.
  // It must never become the point set — handing the scoped list to the kernel would turn the
  // framing into the reach filter plan §3 forbids, and the footer's own caption promises it does
  // not. `scopeSpots` is the planning area at home and the origin's own region when away, which is
  // what makes every thumbnail re-frame together on an origin move (plan §4.8's headline state).
  const framed = useMemo(() => scopeSpots(spots, reachById, origin), [spots, reachById, origin]);
  // The same scope, NAMED — the topic filter's other operand. Read from `scopeRegions` rather than
  // reduced out of `framed` so the two arms cannot drift: `scopeSpots` is itself defined in terms
  // of this function, and calling it directly is one call rather than a second derivation.
  const scopeNames = useMemo(() => scopeRegions(spots, reachById, origin), [spots, reachById, origin]);
  const beyond = useMemo(
    // Away the line is withheld entirely rather than recomputed from the base: "beyond 3h from
    // home" is a statement about the home planning area, and the shared matrix carries no such
    // threshold. A wrong frame of reference on a line whose whole job is to name distances is
    // worse than the line's absence, and the origin chip already says where you are.
    () => (origin ? [] : beyondRegions(spots, reachById)),
    [spots, reachById, origin],
  );
  const fitTo = useMemo(() => bbox(framed), [framed]);
  const frameAspect = useMemo(() => thumbAspect(fitTo), [fitTo]);
  // Only the windows that actually moved — see `topMovers`. Empty is the ordinary state on the
  // first serve after a deploy (no previous build recorded) and whenever nothing changed, and the
  // line is withheld entirely rather than printing an age with nothing attached to it.
  const movers = useMemo(() => topMovers(cards), [cards]);
  // The grid itself. Days, their holes and the column count all fall out of the rendered windows.
  const matrix = useMemo(() => buildWindowMatrix(cards, todayStr), [cards, todayStr]);
  // The sky row is reserved on every live card only while some card in the strip has a sky: a
  // briefing with no sky anywhere renders exactly as it did before.
  const anySky = useMemo(() => anySkyIn(cards), [cards]);
  // Indexed once for the whole matrix rather than scanned per card — `buildTopicIndex` records why.
  const topicIndex = useMemo(() => buildTopicIndex(hotTopics), [hotTopics]);
  const hasMapDoor = typeof onShowOnMap === 'function';
  // The lanes' topic colours follow the theme (F4a), so the palette is a dependency of the model that carries them.
  const palette = paletteFor(useTheme());
  const glanceLanes = useMemo(() => glanceLanesFor({
    todayStr, hotTopics, comingUpEntries, renderedEntryIds, openableKeys, forecastDates, hasMapDoor, onOpenLaneOnMap,
    matrix, palette,
  }), [
    todayStr, hotTopics, comingUpEntries, renderedEntryIds, openableKeys, forecastDates, hasMapDoor,
    onOpenLaneOnMap, matrix, palette,
  ]);
  // Only lanes that are DRAWN carry an entry: the strip withdraws entirely with no cards or no spots (the early return
  // in the component), and then nothing shows the entry, so Further ahead must keep listing it, and no toast may promise
  // a lane.
  const lanesDrawn = cards.length > 0 && spots.length > 0;
  const { status: favouritesStatus, dates: favouriteDates } = favourites;
  const watched = useMemo(() => watchedPlacement({
    favourites: { status: favouritesStatus, dates: favouriteDates },
    comingUpEntries, cards, hotTopics, todayStr, matrix, glanceLanes, onOpenWatched,
  }), [
    favouritesStatus, favouriteDates, comingUpEntries, cards, hotTopics, todayStr, matrix, glanceLanes,
    onOpenWatched,
  ]);
  const decoratedLanes = useMemo(() => decorateLanes(glanceLanes, watched), [glanceLanes, watched]);
  const cardWarnings = useMemo(() => cardWarningsFor(servedWarnings, cards), [cards, servedWarnings]);
  const warningLanes = useMemo(
    () => warningLanesFor(matrix, cardWarnings, onOpenLaneOnMap, openableKeys),
    [matrix, cardWarnings, onOpenLaneOnMap, openableKeys],
  );
  const quietDates = useMemo(
    () => quietDatesOf(matrix, warningLanes, watched, decoratedLanes), [matrix, warningLanes, watched, decoratedLanes],
  );
  const laneEntryKey = useMemo(
    () => laneEntryKeyOf(lanesDrawn, glanceLanes, watched), [glanceLanes, watched, lanesDrawn],
  );
  const derived = useMemo(() => derivedFor(cards, topicIndex, scopeNames), [cards, topicIndex, scopeNames]);
  const unscored = useMemo(() => unscoredKeys(cards, shaped, groundSets), [cards, shaped, groundSets]);
  const { stoodInFrame, plateHatched, unratedFor } = useCardGrounds({
    shaped, unscored, scopeNames, groundSets, stoodSets, unratedSets,
  });
  return {
    framed,
    scopeNames,
    beyond,
    fitTo,
    frameAspect,
    movers,
    matrix,
    anySky,
    glanceLanes,
    watched,
    decoratedLanes,
    lanesDrawn,
    cardWarnings,
    warningLanes,
    quietDates,
    laneEntryKey,
    derived,
    unscored,
    stoodInFrame,
    plateHatched,
    unratedFor,
  };
}
