import { aspect, clamp } from './heatField.js';
import { buildFourDayTiles, buildGlanceLanes } from './fourDayTiles.js';
import { bestReachLine } from './bestReachLine.js';
import { commonSky, showsClearLine } from './skyCondition.js';
import { chipClock, windowTopics } from './windowFirstTopics.js';
import { isQuietDay } from './quietDays.js';
import { buildWarningLanes, warningsForCard } from './warnings.js';
import { buildWatchedLanes, watchedWithoutPlan } from './watchedDates.js';
import { heatSpotKey } from './heatSpots.js';

/**
 * The pure derivations behind {@code WindowFirstHeatStrip}'s model hook ({@code useHeatStripModel}): the strip's lanes,
 * its watched dates, its warnings, its quiet days and the per-card facts. Each is a function of its arguments alone, so
 * the hook is only memoisation and the rules are testable by exact value.
 */

/**
 * The thumbnail frame's aspect clamps.
 *
 * <p>Not kernel behaviour — {@code aspect()} has no clamps of its own — so they are this component's constants and this
 * component's boundary tests.
 *
 * <p><b>0.78–1.0, tightened from P2's 0.85–1.22 by the v3 design.</b> The strip's six cards sat in
 * one row and could afford to be tall; the matrix stacks two rows of them, and every pixel of
 * thumbnail height is paid for twice down the column and again by the four value rows beneath each
 * canvas. Capping at 1.0 means a card's picture is never taller than it is wide, which is what
 * keeps two rows of cards plus the legend, change and beyond lines inside one screen.
 */
export const THUMB_ASPECT_MIN = 0.78;
/** @see THUMB_ASPECT_MIN */
export const THUMB_ASPECT_MAX = 1.0;

/**
 * The frame every thumbnail is projected into, clamped.
 *
 * <p>Exported for its boundary tests: the clamps are this component's, not the kernel's, and a
 * frame outside them is exactly what a coverage change produces.
 *
 * @param {object} fitTo a corner MultiPoint from {@code bbox}
 * @returns {number} height / width for the thumbnail canvases
 */
export function thumbAspect(fitTo) {
  return clamp(aspect(fitTo), THUMB_ASPECT_MIN, THUMB_ASPECT_MAX);
}

/**
 * Whether any live card in the strip has a sky: the sky row is reserved on every live card only while some card has one,
 * so a briefing with no sky anywhere renders exactly as it did before.
 *
 * @param {Array<object>} cards the window cards
 * @returns {boolean} true when at least one non-away card's pool has a common sky
 */
export function anySkyIn(cards) {
  return cards.some((card) => !card.away && commonSky(card.pool || []) != null);
}

/**
 * The day lanes (days-ahead-lanes-plan.md): the licensed `buildFourDayTiles` model over the SAME
 * `hotTopics`, re-bucketed by `buildGlanceLanes` into one lane per run of a topic on this matrix's columns.
 * UNSCOPED, as the Coming up block it replaced was, while the cards' own topic rows are scope-filtered — the
 * design's stated source, and intended. No `onShowOnMap` means no Map door and no window route without
 * `onOpenLaneOnMap`, so a lane's spoken destination and its tap cannot disagree (the model builds only the
 * routes the caller can honour).
 *
 * @param {object} inputs
 * @param {string} inputs.todayStr the UK civil date
 * @param {?Array<object>} inputs.hotTopics the served hot topics
 * @param {?Array<object>} inputs.comingUpEntries the served almanac entries
 * @param {*} inputs.renderedEntryIds the entries Further ahead lists
 * @param {?Set<string>} inputs.openableKeys the windows a pill can open
 * @param {?Array<string>} inputs.forecastDates the dates the reader holds a colour forecast for
 * @param {boolean} inputs.hasMapDoor whether the strip can open the map
 * @param {?Function} inputs.onOpenLaneOnMap the window-route handler, when the strip has one
 * @param {object} inputs.palette the theme's palette (`paletteFor(theme)`): the lanes' topic colours
 * @param {{days: Array<object>}} inputs.matrix the window matrix
 * @returns {Array<object>} the lanes, one per run of a topic on the matrix's columns
 */
export function glanceLanesFor({
  todayStr, hotTopics, comingUpEntries, renderedEntryIds, openableKeys, forecastDates, hasMapDoor, onOpenLaneOnMap,
  matrix, palette,
}) {
  const { days } = buildFourDayTiles({
    todayStr,
    hotTopics,
    palette,
    entries: comingUpEntries,
    renderedEntryIds,
    openableKeys: onOpenLaneOnMap ? openableKeys : null,
    forecastDates,
    hasMapDoor,
  });
  // A column whose every card is a travel day is not live (the cards drop their topics when `away`, and the
  // lanes must agree): it breaks a run but keeps its grid track, so a lane's columns are the matrix index + 1.
  const columns = matrix.days.map((day) => ({
    date: day.date,
    live: [day.am, day.pm].some((card) => card && !card.away),
  }));
  return buildGlanceLanes(days, columns, hotTopics);
}

/**
 * The reader's watched dates that have reached the forecast (screen-spec.md D2). Each is its day's lane here: a topic
 * lane that already carries the entry's jump that day is DECORATED with the mark and the plan (a topic or warning lane
 * is never removed, the two-question rule), otherwise a watched lane of its own is added in that day's column. Either
 * way the entry is reported, so Further ahead does not list it a second time, except a run (the NEVER_GRADUATES
 * types), which stays listed there as well.
 *
 * @param {object} inputs
 * @param {{status: string, dates: Array<object>}} inputs.favourites the favourites context value
 * @param {?Array<object>} inputs.comingUpEntries the served almanac entries
 * @param {Array<object>} inputs.cards the window cards
 * @param {?Array<object>} inputs.hotTopics the served hot topics
 * @param {string} inputs.todayStr the UK civil date
 * @param {{days: Array<object>}} inputs.matrix the window matrix
 * @param {Array<object>} inputs.glanceLanes the topic lanes
 * @param {?Function} inputs.onOpenWatched the watched-lane handler; a window lane is tappable only with one
 * @returns {{decorations: Map<string, object>, added: Array<object>, entryIds: Array<string>}} the marks on topic
 *          lanes (by lane key), the lanes of their own, and the almanac entries the lanes here carry
 */
export function watchedPlacement({
  favourites, comingUpEntries, cards, hotTopics, todayStr, matrix, glanceLanes, onOpenWatched,
}) {
  const decorations = new Map();
  const added = [];
  if (favourites.status !== 'ready') return { decorations, added, entryIds: [] };
  const columnOf = new Map(matrix.days.map((day, index) => [day.date, index + 1]));
  const rowsInColumn = new Map();
  const entryIds = [];
  const args = {
    dates: favourites.dates, entries: comingUpEntries, windows: cards, hotTopics, todayStr,
  };
  buildWatchedLanes(args).forEach((lane) => {
    const column = columnOf.get(lane.date);
    if (column === undefined) {
      // The plan's day has no column here: the topic lane that graduates the entry still wears the mark (no plan), so
      // the date still shows; an entry no lane carries is not graduated and stays listed in Further ahead.
      glanceLanes.filter((topic) => topic.jump?.entryId === lane.entryId && !decorations.has(topic.key))
        .forEach((topic) => decorations.set(topic.key, { date: null, plan: null, window: null, bestSpot: null }));
      return;
    }
    entryIds.push(lane.entryId);
    const host = glanceLanes.find((topic) => topic.jump?.entryId === lane.entryId && topic.dates.includes(lane.date));
    if (host) {
      decorations.set(host.key, {
        date: lane.date, plan: lane.plan, window: lane.window, bestSpot: lane.bestSpot,
      });
      return;
    }
    const row = (rowsInColumn.get(column) ?? 0) + 1;
    rowsInColumn.set(column, row);
    added.push({
      ...lane, startCol: column, endCol: column, row, dates: [lane.date],
      tappable: lane.kind === 'window' && typeof onOpenWatched === 'function',
    });
  });
  // A watched entry with no plan window that a topic lane carries still shows: the mark on that lane, no plan, so the date
  // still shows (an entry no lane carries stays listed in Further ahead).
  watchedWithoutPlan(args).forEach(({ entryId }) => {
    glanceLanes.filter((topic) => topic.jump?.entryId === entryId && !decorations.has(topic.key))
      .forEach((topic) => decorations.set(topic.key, { date: null, plan: null, window: null, bestSpot: null }));
  });
  return { decorations, added, entryIds };
}

/**
 * The topic lanes with each watched date's mark and plan laid on the lane that carries it.
 *
 * @param {Array<object>} glanceLanes the topic lanes
 * @param {{decorations: Map<string, object>}} watched {@link watchedPlacement}'s answer
 * @returns {Array<object>} the same lanes, the very same array when nothing is decorated
 */
export function decorateLanes(glanceLanes, watched) {
  if (watched.decorations.size === 0) return glanceLanes;
  return glanceLanes.map((lane) => (watched.decorations.has(lane.key)
    ? { ...lane, watched: watched.decorations.get(lane.key) } : lane));
}

/**
 * Met Office weather warnings (weather-warnings-plan.md W3): per window card, matched against the polled served list
 * (never a stored row), so a withdrawn or changed warning changes within the poll. Display only: a warning never
 * reads or changes a rating, verdict or count. Empty while the feature is off, so every surface is today's.
 *
 * @param {{enabled: boolean}} servedWarnings the shared warnings (the context value)
 * @param {Array<object>} cards the window cards
 * @returns {Map<string, Array<object>>} the warnings of each card, by card key; empty while the feature is off
 */
export function cardWarningsFor(servedWarnings, cards) {
  if (!servedWarnings.enabled) return new Map();
  return new Map(cards.map((card) => [card.key, warningsForCard(servedWarnings, card)]));
}

/**
 * The warning lanes of the matrix, each marked tappable only when the strip can open its first window.
 *
 * @param {{days: Array<object>}} matrix the window matrix
 * @param {Map<string, Array<object>>} cardWarnings {@link cardWarningsFor}'s answer
 * @param {?Function} onOpenLaneOnMap the window-route handler, when the strip has one
 * @param {*} openableKeys the windows a lane can open: a Set, or anything else for "all of them"
 * @returns {Array<object>} the lanes
 */
export function warningLanesFor(matrix, cardWarnings, onOpenLaneOnMap, openableKeys) {
  return buildWarningLanes(matrix.days, (card) => cardWarnings.get(card.key) ?? [])
    .map((lane) => ({
      ...lane,
      tappable: typeof onOpenLaneOnMap === 'function'
        && (openableKeys instanceof Set ? openableKeys.has(lane.firstCardKey) : true),
    }));
}

/**
 * Quiet days (screen-spec.md D5): a day on which every window it shows is served and at most 2★, and which carries no
 * warning and no watched date, folds to one line the reader can open in place. A topic lane never decides it (it is
 * counted in the folded line on a phone, and stays in the shared lanes grid on desktop); a null rating never folds.
 *
 * @param {{days: Array<object>}} matrix the window matrix
 * @param {Array<object>} warningLanes the warning lanes
 * @param {{added: Array<object>}} watched {@link watchedPlacement}'s answer
 * @param {Array<object>} topicLanes the (decorated) topic lanes
 * @returns {Set<string>} the quiet dates
 */
export function quietDatesOf(matrix, warningLanes, watched, topicLanes) {
  return new Set(matrix.days
    .filter((day) => isQuietDay(day, {
      warningLanes, watchedLanes: watched.added, topicLanes,
    }))
    .map((day) => day.date));
}

/**
 * The almanac entries the lanes carry the jump of (one-screen-plan.md D5), as one sorted key, so a re-render that draws
 * the same lanes reports nothing new upstream. Further ahead drops these, except runs (the NEVER_GRADUATES types),
 * which stay listed: otherwise a date shows once, here as a lane, or there as an entry. Only lanes that are DRAWN carry an entry: the strip withdraws entirely with no cards or no
 * spots, and then nothing shows the entry, so Further ahead must keep listing it.
 *
 * @param {boolean} lanesDrawn whether the strip draws at all
 * @param {Array<object>} glanceLanes the topic lanes
 * @param {{entryIds: Array<string>}} watched {@link watchedPlacement}'s answer
 * @returns {string} the entry ids, de-duplicated, sorted and newline-joined; empty when none
 */
export function laneEntryKeyOf(lanesDrawn, glanceLanes, watched) {
  if (!lanesDrawn) return '';
  return [...new Set([
    ...glanceLanes.filter((lane) => lane.jump).map((lane) => lane.jump.entryId), ...watched.entryIds,
  ])].sort((a, b) => a.localeCompare(b)).join('\n');
}

/**
 * Everything each card derives from its own pool, computed once per render rather than inline.
 *
 * <p>The sky, the best place and the clear line all read ONE list ({@code card.pool}), so the picture, the place and the
 * sentence can never describe different populations. (The spread histogram, its counts and the tide chip that
 * also read it left the card: strip-back-plan.md SB1.)
 *
 * @param {Array<object>} cards the window cards
 * @param {*} topicIndex {@code buildTopicIndex}'s answer over the served hot topics
 * @param {Array<string>} scopeNames the scope region names
 * @returns {Map<string, {best: *, sky: *, clearLine: boolean, topics: Array<object>}>} each card's facts, by card key
 */
export function derivedFor(cards, topicIndex, scopeNames) {
  const byKey = new Map();
  for (const card of cards) {
    const pool = card.pool || [];
    const sky = commonSky(pool);
    // The window's scope-filtered topics, every one: the rest line (rest-line-plan.md) yields to any topic but a tide.
    const windowRows = windowTopics(card.key, card.badges, topicIndex, scopeNames);
    byKey.set(card.key, {
      best: bestReachLine(card, windowRows),
      // The most common sky across the pool, and whether the card closes with the friendly clear-morning line
      // (sky-symbols-plan.md, SK2). Null when no place has a sky.
      sky,
      clearLine: showsClearLine(card, sky, pool),
      // ⚠️ ONLY the clocked topics (an eclipse: `chipClock(badge)` non-null). A plain topic name is now said once
      // per day in the header's pills (glance-topic-strip-plan.md), so the card no longer repeats it; a clocked
      // one stays because its instant is this window's own fact, which the day header cannot carry. The visible
      // chips and the spoken sentence both read THIS list, so they lose exactly the same clauses.
      topics: windowRows.filter(({ badge }) => chipClock(badge)),
    });
  }
  return byKey;
}

/**
 * The windows the payload says carry no rating at all.
 *
 * <p>{@code bestRating} and nothing else — the strip's class comment records why the point set was the
 * wrong evidence and what it cost. The descriptor carries it straight off the window card, so
 * the cell and the row it opens answer one question from one field and cannot contradict one
 * another.
 *
 * <p><b>An away window is excluded, because it already has a truer word.</b> It carries no
 * rating either — nothing is evaluated on a travel day — but "Not forecast" is the more specific
 * claim and the one the payload supports: the weather was never run for it, whereas an unscored
 * live window has a real verdict and only lacks a rating.
 *
 * @param {Array<object>} cards the window cards
 * @param {boolean} shaped whether the body is shaped by the reader's sub-region picks
 * @param {?Map} groundSets the per-window grounds of a shaped body
 * @returns {Set<string>} the keys of the unscored windows
 */
export function unscoredKeys(cards, shaped, groundSets) {
  const keys = new Set();
  for (const card of cards) {
    if (card.away) continue;
    // ⚠️ A shaped (Lite) body's windows ALL carry a null `bestRating` (the server strips it), so the served best
    // cannot say "not scored" there (S5b-1, B1). The question goes to the place states, as the Map's does: a window
    // is not scored when the reader holds places in it and none of them is rated. Unknown (scores not loaded, or
    // no states) is silence, never "not scored"; and a reader with no pick has nothing the forecast failed to score.
    if (shaped) {
      const ground = groundSets?.get?.(card.key);
      if (ground && ground.rated === false && ground.allowed.length > 0) keys.add(card.key);
    } else if (card.bestRating == null) {
      keys.add(card.key);
    }
  }
  return keys;
}

/**
 * A window's stood places inside the thumbnail's frame: the thumbnails crop to the scope regions,
 * so a stand-down in a region cropped out is painted (the list is handed over whole) but is
 * neither counted, spoken, nor named by the legend. A shaped body's stood ground is also limited to the
 * reader's own places (`groundSets` `allowed`; unknown is silence), so ground outside the picks never makes
 * a card say "stood down". Everything that DESCRIBES the picture (the sentence, the count, the legend, the
 * visible words, `unratedFor`) reads this; only the canvas reads the full list.
 *
 * @param {?Map} stoodSets the stood places, by window key
 * @param {Array<string>} scopeNames the scope region names
 * @param {boolean} shaped whether the body is shaped by the reader's sub-region picks
 * @param {?Map} groundSets the per-window grounds of a shaped body
 * @param {string} key the window key
 * @returns {Array<object>} the stood places the frame shows
 */
export function stoodInFrameOf(stoodSets, scopeNames, shaped, groundSets, key) {
  const inFrame = (stoodSets?.get?.(key) ?? []).filter((p) => scopeNames.includes(p.rid));
  if (!shaped) return inFrame;
  const own = new Set((groundSets?.get?.(key)?.allowed ?? []).map(heatSpotKey));
  return inFrame.filter((p) => own.has(p.key));
}

/**
 * The places a card's canvas hatches as "not rated yet": the window's own unrated list, and on a SHAPED window
 * that is not scored (and stood nothing down) the reader's own unrated places, since a window with no rated
 * place has no evidence for the general list. Never a place outside the picks.
 *
 * @param {object} inputs
 * @param {boolean} inputs.shaped whether the body is shaped by the reader's sub-region picks
 * @param {Set<string>} inputs.unscored {@link unscoredKeys}'s answer
 * @param {Function} inputs.stoodInFrame a window's stood places inside the frame
 * @param {?Map} inputs.groundSets the per-window grounds of a shaped body
 * @param {?Map} inputs.unratedSets the window's own unrated places, by window key
 * @param {{key: string}} card the window card
 * @returns {?Array<object>} the unrated places, or null when there are none to hatch
 */
export function unratedPlacesFor({
  shaped, unscored, stoodInFrame, groundSets, unratedSets,
}, card) {
  if (shaped && unscored.has(card.key) && stoodInFrame(card.key).length === 0) {
    return groundSets?.get?.(card.key)?.unrated ?? null;
  }
  return unratedSets?.get?.(card.key) ?? null;
}

/**
 * Whether a card's plate is hatched whole as "not rated yet". Never over a shaped body's plate: its hatch would also
 * cover ground outside the picks, which is not "not rated yet" but outside them. A shaped unscored window hatches
 * around the reader's own unrated places instead.
 *
 * @param {boolean} shaped whether the body is shaped by the reader's sub-region picks
 * @param {Set<string>} unscored {@link unscoredKeys}'s answer
 * @param {Function} stoodInFrame a window's stood places inside the frame
 * @param {{key: string}} card the window card
 * @returns {boolean} true when the whole plate is hatched
 */
export function plateHatchedFor(shaped, unscored, stoodInFrame, card) {
  return !shaped && unscored.has(card.key) && stoodInFrame(card.key).length === 0;
}

/**
 * The sunrise time the "this morning has gone" note prints: the shell's own `light.sunrise`, verbatim, and only for
 * home. The light is home's, so under an away origin (or with no light yet) the note says the word alone rather than
 * another place's sunrise.
 *
 * @param {?object} origin the away origin, or null at home
 * @param {?{sunrise?: string}} light today's light at home
 * @returns {?string} the time, or null
 */
export function goneSunrise(origin, light) {
  return !origin && typeof light?.sunrise === 'string' ? light.sunrise : null;
}

/**
 * The id of a quiet day's body (phone), or of one of its two cells (desktop: `am` / `pm`).
 *
 * @param {string} foldBase the strip's own id prefix
 * @param {string} date the ISO date
 * @param {?('am'|'pm')} [slot] the desktop row, or null for the phone's single body
 * @returns {string} the element id
 */
export function quietBodyId(foldBase, date, slot = null) {
  return `${foldBase}-${date}${slot ? `-${slot}` : ''}`;
}

/**
 * What the lanes' presses do, as closures over the handlers the strip was given.
 *
 * <p>{@code laneRoute} is where a lane's press goes: the Map door, else this strip's own window, else nowhere. Nothing
 * opens Coming up any more (the tab folded into Further ahead, and a lane's entry is, by the graduation rule, not listed
 * there unless it is a run), so a lane with neither route is plain text and its spoken name says no destination (D5: "openMap on its
 * window, or nothing when it has none").
 *
 * @param {object} handlers
 * @param {?Function} handlers.onOpenWatched `({window, focus, from})` a watched lane's press
 * @param {?Function} handlers.onShowOnMap `({kind, date, eventType, topicType})` the Map door
 * @param {?Function} handlers.onOpenLaneOnMap `(windowKey, topicType)` the window route
 * @returns {{tapWatched: Function, tapTopic: Function, tapWarning: Function, laneRoute: Function}} the closures
 */
export function laneActions({ onOpenWatched, onShowOnMap, onOpenLaneOnMap }) {
  const tapWatched = (lane, from) => onOpenWatched({
    window: lane.window,
    focus: lane.bestSpot ? { kind: 'location', id: lane.bestSpot.id, name: lane.bestSpot.name } : null,
    from,
  });
  const tapWarning = (lane) => onOpenLaneOnMap?.(lane.firstCardKey);
  const laneRoute = (lane, cellDate = null) => {
    // A topic lane wearing a watched date's plan opens that plan's window and best place, like the watched lane would, but
    // only where it is decorated: the whole lane on the desktop, only the plan's own day on the phone. Other days keep
    // their own route.
    if (lane.watched?.window && typeof onOpenWatched === 'function'
      && (cellDate == null || lane.watched.date === cellDate)) return 'watched';
    if (lane.mapDoor) return 'map';
    return lane.target && onOpenLaneOnMap ? 'window' : null;
  };
  const tapTopic = (lane, from, cellDate = null) => {
    const route = laneRoute(lane, cellDate);
    if (route === 'watched') {
      tapWatched(lane.watched, from);
    } else if (route === 'map') {
      onShowOnMap({
        kind: 'event', date: lane.mapDoor.date, eventType: lane.mapDoor.eventType, topicType: lane.type,
      });
    } else onOpenLaneOnMap(lane.target, lane.type);
  };
  return {
    tapWatched, tapTopic, tapWarning, laneRoute,
  };
}

/**
 * The source line for the warning lanes: for the whole lane grid (desktop, {@code dayDate} null), or for one day's cell
 * (phone: the stale line on day one only).
 *
 * @param {{enabled: boolean, stale: boolean, lastCheckedAt: *, attribution: string, metOfficeUrl: string}} served the
 *        shared warnings
 * @param {Array<object>} warningLanes the warning lanes
 * @param {?string} firstMatrixDate the matrix's first date
 * @param {?string} dayDate the day the line is for, or null for the whole grid
 * @returns {?{showAttribution: boolean, stale: boolean, lastCheckedAt: *, attribution: string, href: string}} the line,
 *          or null while the feature is off
 */
export function warningFooterFor(served, warningLanes, firstMatrixDate, dayDate) {
  if (!served.enabled) return null;
  const lanesHere = dayDate == null ? warningLanes : warningLanes.filter((lane) => lane.dates.includes(dayDate));
  const showStale = served.stale && (dayDate == null || dayDate === firstMatrixDate);
  return {
    showAttribution: lanesHere.length > 0,
    stale: showStale,
    lastCheckedAt: served.lastCheckedAt,
    attribution: served.attribution,
    href: served.metOfficeUrl,
  };
}
