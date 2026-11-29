import { SETUP_MINUTES, arrivalTime, leaveByParts } from './leaveBy.js';
import { shortDow } from './locationSheet.js';
import { formatDriveDuration } from './briefingDisplay.js';
import { DARK_SKY_THRESHOLD } from './darkSky.js';

/**
 * The Map tab's selection callout — pure logic only (map-tab-v2-plan.md §3 P9,
 * `docs/design/map-tab-v2/README.md` §7 "Selection — on the map, not in a popup").
 *
 * <p>Everything here is DOM-free: the maths take already-measured pixel rects, exactly the split
 * {@code utils/mapLabels.js} draws for the same reason — a caller ({@code components/map/MapPlacePanel.jsx}, or
 * {@code MapCallout.jsx} for the phone card) does the Leaflet projection and the DOM measurement, and hands this
 * module the numbers. The PHONE card's own placement maths (band and anchor) live in `mapCalloutPhone.js`.
 */

/** The docked place panel's widest width, px (K1 of `docs/engineering/map-place-panel-plan.md`). */
export const PLACE_PANEL_MAX_WIDTH = 384;

/** How close to a map edge a selected place may sit before the map pans it clear, px. */
export const PLACE_PANEL_EDGE = 60;

/** How far an obstacle is inflated before the "is the place under it" test: the ring's radius plus a gap, px. */
export const PLACE_PANEL_OBSTACLE_MARGIN = 24;

/**
 * The docked panel's width on a map pane of the given width: 384px, never more than half the pane, so a 640px tablet
 * keeps half its map. The same figure the stylesheet's {@code min(384px, 50%)} resolves to.
 *
 * @param {number} containerWidth the map container's width, px
 * @returns {number}
 */
export function placePanelWidth(containerWidth) {
  return Math.min(PLACE_PANEL_MAX_WIDTH, containerWidth / 2);
}

/**
 * Whether the docked panel leaves too little room for the map's top-left group beside the top-right controls: the
 * top-left group is bounded at {@code 100% - 308px - panel}, never under 240px, and when that bound has run out the
 * two clusters would overlap, so the top-right one drops below the other (section 6 B of the review).
 *
 * @param {number} containerWidth the map container's width, px
 * @returns {boolean}
 */
export function placePanelNarrow(containerWidth) {
  return containerWidth - 308 - placePanelWidth(containerWidth) < 240;
}

/** The Ask dock's width on each docked band, px (the stylesheet's {@code --wf-dock-w}). */
export const ASK_DOCK_WIDTHS = { desktop: 360, wide: 380 };

/** The map width both columns must still leave for the panel to sit BESIDE Ask rather than over it, px. */
export const PLACE_BESIDE_MIN_MAP = 900;

/** How far under the threshold a side-by-side layout is kept before it stacks again, px (no flicker at the edge). */
export const PLACE_BESIDE_HYSTERESIS = 24;

/**
 * Whether the place panel docks BESIDE Ask (at the map's edge, Ask visible to its right) instead of stacking over it
 * (map-place-panel-plan.md section 3 and section 6 #22): when the viewport, less Ask's column and the panel's own 384px,
 * still leaves the map at least 900px. Decided from the document's measured width (not a breakpoint, not the animating
 * map pane), so zoom and window resizes behave. Once beside, it stays beside until the map would drop 24px below the
 * threshold.
 *
 * @param {object} args
 * @param {number} args.viewportWidth {@code document.documentElement.clientWidth}, px
 * @param {?string} args.band {@code 'desktop'} or {@code 'wide'}; anything else (no dock) is never beside
 * @param {boolean} [args.wasBeside] the answer the last decision gave, for the hysteresis
 * @param {number} [args.mapWidth] the map pane's measured, settled width, px; 0 while unknown (the viewport estimate is used)
 * @returns {boolean}
 */
export function placePanelBesideAsk({
  viewportWidth, band, wasBeside = false, mapWidth = 0,
}) {
  const dock = ASK_DOCK_WIDTHS[band];
  if (!dock) return false;
  // The map pane's real, settled width wins when it is known (it already has the dock and the shell's gutters taken
  // out); until it is, the viewport less the dock is the estimate.
  const frame = mapWidth > 0 ? mapWidth : viewportWidth - dock;
  const clear = frame - PLACE_PANEL_MAX_WIDTH;
  return clear >= PLACE_BESIDE_MIN_MAP - (wasBeside ? PLACE_BESIDE_HYSTERESIS : 0);
}

/**
 * A camera fit's padding with the docked place panel's width added to the right: {@code fitBounds} then frames its
 * box in the part of the map the panel leaves clear (map-place-panel-plan.md section 6 #8). With no panel open it is
 * the plain symmetric {@code padding} the fit always used.
 *
 * @param {[number, number]} padding the fit's usual {@code [x, y]} padding
 * @param {number} panelPx the panel's width, or 0 with none open
 * @returns {{padding: [number, number]}|{paddingTopLeft: number[], paddingBottomRight: number[]}}
 */
export function panelFitPadding(padding, panelPx) {
  if (!(panelPx > 0)) return { padding };
  return {
    paddingTopLeft: [padding[0], padding[1]],
    paddingBottomRight: [padding[0] + panelPx, padding[1]],
  };
}

/**
 * The pan that brings a newly selected place clear of the docked panel, or none (K1 "keep the view; pan only if
 * needed"). The clear area is the map container less {@code edge} on every side and less the panel on the right.
 * A point already inside it, and not under any obstacle, leaves the map where it is; otherwise the result is the offset
 * to pass to {@code map.panBy}, after which the point sits at the centre of the clear area.
 *
 * @param {object} args
 * @param {{x: number, y: number}} args.point the place's container-relative pixel position
 * @param {{x: number, y: number}} args.size the map container's size, px
 * @param {number} args.panelWidth the panel's width, px
 * @param {Array<{left: number, top: number, right: number, bottom: number}>} [args.obstacles] rects (container
 *        pixels, in their FINAL positions) the point must not sit under: the right-hand controls
 * @param {number} [args.edge] the margin kept clear on every side, px
 * @param {number} [args.obstacleMargin] how far each obstacle is inflated before the test (the ring's radius and a gap,
 *        so a ring never sits against a control), px
 * @returns {?[number, number]} the offset to pass to {@code map.panBy} (the view moves by it, so the content moves by
 *          its negative), or null when the map should not move
 */
export function placePanelPan({
  point, size, panelWidth, obstacles = [], edge = PLACE_PANEL_EDGE, obstacleMargin = PLACE_PANEL_OBSTACLE_MARGIN,
}) {
  const left = edge;
  const top = edge;
  const right = size.x - panelWidth - edge;
  const bottom = size.y - edge;
  const inClear = point.x >= left && point.x <= right && point.y >= top && point.y <= bottom;
  const underObstacle = (Array.isArray(obstacles) ? obstacles : []).some((o) => o
    && point.x >= o.left - obstacleMargin && point.x <= o.right + obstacleMargin
    && point.y >= o.top - obstacleMargin && point.y <= o.bottom + obstacleMargin);
  if (inClear && !underObstacle) return null;
  // Leaflet's `panBy(offset)` moves the VIEW by `offset`, so the content moves by the opposite: the offset that brings
  // `point` to the centre is `point - centre`.
  return [point.x - (left + right) / 2, point.y - (top + bottom) / 2];
}

/**
 * What the Map tab says of a night whose own scores request has failed and is being asked again
 * (`MapView.jsx`'s `ratingRetrying`) — the callout's null-rating headline and Heat view's key slot
 * both print it, so one string keeps the two from ever saying it differently. The typographic
 * apostrophe the tab's other copy uses. "Trying again" names the retry loop, not a request: between
 * a long outage's asks none is in flight, but the asking has not stopped.
 */
export const NIGHT_RETRY_LINE = 'Couldn’t load — trying again';

/**
 * The leave-by fact, with the midnight-crossing guard §3 P9 requires — "a leave-by that crosses
 * midnight is either marked or suppressed" (the prototype's {@code m2hm} silently wraps and is NOT
 * ported, plan §4.12). This MARKS rather than suppresses, the same choice {@code LocationFourDaySheet}
 * already made for the identical rule (plan-matrix superset P2) — a departure the reader is meant to
 * act on should not vanish just because it lands the evening before.
 *
 * @param {?string} eventTimeIso  the window's event instant, UTC as served
 * @param {?number} driveMinutes  this user's drive to the spot; null/unmeasured yields no fact at all
 * @returns {?{time: string, dayWord: ?string, arrive: ?string}} the clock time, plus a short weekday
 *          word ONLY when the departure falls on a different UK day than the event, plus the UK
 *          arrival time ({@code SETUP_MINUTES} before the event) — null when the drive or the event
 *          time is unknown
 */
export function calloutLeaveBy(eventTimeIso, driveMinutes) {
  const parts = leaveByParts(eventTimeIso, driveMinutes);
  if (!parts) return null;
  return {
    time: parts.time,
    dayWord: parts.sameDay ? null : shortDow(parts.date),
    arrive: arrivalTime(eventTimeIso),
  };
}

/** The word the leave-by detail uses for each solar event type. */
const EVENT_WORDS = { SUNRISE: 'sunrise', SUNSET: 'sunset' };

/**
 * The facts row — Drive, Leave by, Dark sky — each one honouring the {@code reachMeasured}
 * discipline (plan §1.12/§5.2): a fact derived from an unmeasured drive is OMITTED, never rendered
 * as "unknown" or a dash. Miles are the caller's to gate (home-origin only — see the module's own
 * caller, {@code MapCallout.jsx}, for why: an away origin's drive comes from the shared region
 * matrix, which carries no {@code distanceMiles} by design, `utils/planOrigin.js`'s own rule).
 *
 * @param {object} args
 * @param {?number} args.driveMinutes  measured drive time, or null/undefined when unmeasured
 * @param {?number} [args.distanceMiles] straight-line miles — HOME origin only; the caller passes
 *        null for an away origin so this never prints a distance measured from the wrong place
 * @param {?string} [args.driveTo] the place's drive point name when the minutes are measured to one; the line then
 *        reads "1h 20min to Glenridding" and prints no miles
 * @param {?string} [args.eventTimeIso] the window's event instant, for the leave-by fact
 * @param {?number} [args.bortleClass] the location's Bortle class, or null when unknown
 * @param {boolean} [args.past] whether the window has gone (outcome-rating-plan.md §2 #2) — Drive
 *        and Leave by are about a trip still to make, so a past window hides both (the design: "Past
 *        windows hide Drive / Leave by"); Dark sky is a fact of the place and stays
 * @param {?string} [args.eventType] {@code 'SUNRISE'} or {@code 'SUNSET'} for a solar window; names the
 *        event in the leave-by fact's arrival detail (anything else yields no detail)
 * @param {boolean} [args.compactArrive] the docked panel's form (K4): the detail is just {@code arrive 07:38}, and the
 *        full sentence ({@code arrive 07:38, 20 min before sunrise}) moves to the fact's {@code title}. The phone
 *        card keeps the full detail
 * @returns {Array<{key: string, label: string, value: string, detail: ?string, title: ?string}>} the facts to render, in
 *          order; the leave fact alone may carry {@code detail} ("arrive 15:42, 20 min before sunset", or
 *          {@code arrive 15:42} with {@code compactArrive}, whose full sentence is {@code title})
 */
export function calloutFacts({
  driveMinutes, distanceMiles = null, driveTo = null, eventTimeIso = null, bortleClass = null, past = false,
  eventType = null, compactArrive = false,
}) {
  const facts = [];
  if (!past && Number.isFinite(driveMinutes)) {
    let driveValue;
    if (driveTo) {
      // "1h 20min to Glenridding": the minutes are to the drive point, not the pin, so say where. Miles are
      // dropped here because they are measured to the pin (a summit), which would sit beside minutes to a village
      // (reach-scoped-card-plan R1c).
      driveValue = `${formatDriveDuration(driveMinutes)} to ${driveTo}`;
    } else if (Number.isFinite(distanceMiles)) {
      driveValue = `${formatDriveDuration(driveMinutes)} · ${distanceMiles} mi`;
    } else {
      driveValue = formatDriveDuration(driveMinutes);
    }
    facts.push({ key: 'drive', label: 'Drive', value: driveValue });
    const leave = calloutLeaveBy(eventTimeIso, driveMinutes);
    if (leave) {
      const eventWord = EVENT_WORDS[eventType];
      const fact = {
        key: 'leave',
        label: 'Leave by',
        value: leave.dayWord ? `${leave.time} (${leave.dayWord})` : leave.time,
      };
      if (eventWord && leave.arrive) {
        const full = `arrive ${leave.arrive}, ${SETUP_MINUTES} min before ${eventWord}`;
        if (compactArrive) {
          fact.detail = `arrive ${leave.arrive}`;
          fact.title = `Leave by ${fact.value}, ${full}`;
        } else {
          fact.detail = full;
        }
      }
      facts.push(fact);
    }
  }
  if (bortleClass != null) {
    facts.push({
      key: 'dark',
      label: 'Dark sky',
      value: bortleClass <= DARK_SKY_THRESHOLD ? `${bortleClass} · dark` : `${bortleClass}`,
    });
  }
  return facts;
}

/**
 * Whether a location is coastal-and-tidal — the same test the since-deleted {@code MarkerPopupContent} applied
 * ({@code (location.tideType ?? []).filter(...)}): a location with no {@code tideType} preference at
 * all has no tide to align with, so a tide topic on its window is not about it.
 *
 * @param {?{tideType: ?Array<string>}} location
 * @returns {boolean}
 */
export function isCoastalTidalLocation(location) {
  return Array.isArray(location?.tideType) && location.tideType.length > 0;
}

/**
 * Topic tags filtered to the location.
 *
 * <p>⚠️ <b>Moved, not copied.</b> The location sheet's meta row needs the identical rule (increment
 * §2), and `locationSheet.js` importing THIS module would close a cycle — `mapCallout` already
 * imports `shortDow` from it. The implementation moved to `windowFirstTopics.js`, beside the
 * {@code DAY_SCOPED_TOPIC_TYPES} set it has always read, which is where it belonged anyway. This
 * re-export keeps the callout arm's own vocabulary and its existing importers intact.
 */
export { filterCalloutTopics } from './windowFirstTopics.js';

/**
 * The briefing's per-window region glosses.
 *
 * <p>⚠️ <b>Moved, not copied</b> — the third such move in this file, and for the third time the same
 * reason: the location sheet needs this index too (it is the callout's prose FALLBACK, and without
 * it the sheet can show less prose than the callout that routes into it), and `locationSheet.js`
 * importing THIS module would close a cycle. The implementation lives in `utils/regionGloss.js`;
 * these re-exports keep the callout arm's own vocabulary and its existing importers intact.
 */
// ⚠️ `regionGlossEntry` is deliberately NOT re-exported here, and L6 added it before L7's sweep took
// it out. This line's own doc says the re-exports exist to keep "existing importers" intact —
// `regionGlossEntry` is new and has none: production imports it straight from `regionGloss.js`
// (`MapView.jsx`), so adding it here created a name whose only importer was the test written
// beside it. A re-export with one test reader is an orphan wearing a module's vocabulary.
export { buildRegionGlossIndex, regionGlossFor } from './regionGloss.js';
