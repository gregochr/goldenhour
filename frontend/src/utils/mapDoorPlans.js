/**
 * The decisions inside MapView's effects that read only their arguments (code-quality-plan.md §4, MapView phase 1):
 * what a plan door lands on, what a Find pick relaxes, whether a topic door is spent, and where the warning lens
 * frames the camera. Each returns a plain value; MapView applies the writes (state setters, refs, the camera) in the
 * same order the effects always did, so nothing here sets state or touches a ref.
 */
import { floorLabel } from './ratingFace.js';
import { clampPadding } from './askCamera.js';
import { isDarkSkyLocation } from './locationPredicates.js';
import { EMPTY_POINTS } from './mapViewModel.js';
import { windowKey } from './windowKeys.js';
import { filterRankOf } from './standDown.js';

// ── A plan door's lens ────────────────────────────────────────────────────────────────────────────────────────

/**
 * The temporary lens a door applies: its subject filter, its dark-sky toggle and the record of what it applied.
 *
 * <p>The previous door's lens is undone to what the reader had first ({@code base}), and THAT is the base this
 * door's own lens (if any) goes on top of and is snapshotted against. The two {@code Set}s of a door's subject filter
 * are distinct instances, as they always were: one is live filter state, the other the record's.
 *
 * @param {object} door the plan handoff
 * @param {{types: Set<string>, dark: boolean}} base the reader's own filters, or the previous door's restored ones
 * @returns {{types: Set<string>, dark: boolean, applied: object}} the filter values to write and the record
 */
export function doorLensPlan(door, base) {
  // Every named place must be seen: no subject chip and no dark-sky filter, both put back when the lens is cleared.
  if (door.showAll) {
    return {
      types: new Set(),
      dark: false,
      applied: {
        active: true, before: base, doorTypes: new Set(), doorDark: base.dark === true,
      },
    };
  }
  const nextDark = door.darkSky === true;
  const nextAction = door.filterAction ?? null;
  return {
    types: nextAction ? new Set([nextAction]) : base.types,
    dark: nextDark ? true : base.dark,
    applied: {
      active: nextDark || nextAction != null,
      before: base,
      doorTypes: nextAction ? new Set([nextAction]) : new Set(),
      doorDark: nextDark,
    },
  };
}

/**
 * The spot-set lens a door names: {@code focusNames} (an intersection with the reader's filters) as a set, or null.
 *
 * @param {object} door the plan handoff
 * @returns {?Set<string>} the names, or null when the door named none
 */
export function doorFocusNames(door) {
  return door.focusNames?.length ? new Set(door.focusNames) : null;
}

/**
 * Whether the named-spot lens on screen is still that of a door whose places must all be seen.
 *
 * @param {?object} door the plan handoff
 * @param {?Set<string>} lensNames the lens in force
 * @returns {boolean} true while it is, so the reader's drive tier stands aside
 */
export function showsAllNamed(door, lensNames) {
  if (!door?.showAll || !lensNames) return false;
  return lensNames.size === door.focusNames.length && door.focusNames.every((name) => lensNames.has(name));
}

/**
 * The incoming lens as a selection test needs it: the spot-set names, else (for a multi-pin door with no names) its
 * pin coordinates, else neither.
 *
 * @param {object} door the plan handoff
 * @returns {{lensNames: ?Set<string>, lensPoints: ?Array<Array<number>>}} at most one is non-null
 */
export function doorLensScope(door) {
  const lensNames = doorFocusNames(door);
  const lensPoints = !lensNames && door.focusPoints?.length ? door.focusPoints : null;
  return { lensNames, lensPoints };
}

/**
 * The selection after a door's lens lands: a selection outside the incoming lens is cleared (the callout leaves by
 * its existing route), one INSIDE survives, and no selection stays none. A lens of spot names is checked by name; a
 * lens of pin coordinates by the selected location's own coordinates.
 *
 * @param {?string} prev the selected location's name
 * @param {{lensNames: ?Set<string>, lensPoints: ?Array<Array<number>>}} scope the incoming lens
 * @param {Array<object>} locations the full roster
 * @returns {?string} the name to keep, or null
 */
export function selectionAfterDoorLens(prev, scope, locations) {
  if (prev == null) return prev;
  if (scope.lensNames) return scope.lensNames.has(prev) ? prev : null;
  const sel = locations.find((l) => l.name === prev);
  const inFit = sel && scope.lensPoints.some(([lat, lon]) => lat === sel.lat && lon === sel.lon);
  return inFit ? prev : null;
}

/**
 * Whether a plan door arrives with a subject of its own: a place, a region, a spot set, a night, a warning, a topic or a
 * lens. Only a door that names none (a plain window door) leaves the map free to open the window's best place on arrival.
 *
 * @param {object} door the plan handoff
 * @returns {boolean} true when the door names a subject
 */
function doorNamesSubject(door) {
  return Boolean(door.locationName || door.region || door.night || door.warnFilter || door.topicType
    || door.filterAction || door.darkSky || door.focusNames?.length);
}

/**
 * Whether the door's own live solar window is the one on screen.
 *
 * @param {?object} activeMapEvent the active EV row
 * @param {object} door the plan handoff
 * @returns {boolean} true when it has landed
 */
function doorWindowLanded(activeMapEvent, door) {
  return activeMapEvent?.kind === 'solar' && !activeMapEvent.past && activeMapEvent.served !== false
    && activeMapEvent.date === door.date && activeMapEvent.eventType === door.eventType;
}

/**
 * The best bet on arrival (Fell F5g, tablet and desktop): what a plain window door should do with the place panel. A
 * door that names a subject of its own, or a map that already has a selection, leaves it alone (spent); a door whose
 * window or card has not landed yet waits; otherwise the window card's SERVED pick opens, when it names an enabled place
 * the roster holds. Nothing is picked here: no pick (a Lite reader, an away origin that scoped it out, a region-only pick
 * under the neighbour guard) opens nothing.
 *
 * @param {object} args
 * @param {object} args.door the plan handoff
 * @param {?string} args.selectedName the place already selected, or null
 * @param {?object} args.activeMapEvent the active EV row
 * @param {?Map} args.windowCardsByKey the shell's live window cards, by window key
 * @param {Array<object>} args.locations the roster
 * @param {boolean} [args.wasLanded] whether the door's own window has been on screen before (it is spent once it leaves)
 * @returns {{wait: boolean, name: ?string, landed: boolean}} {@code wait} to look again later; else the place to select,
 *          or null for none; {@code landed} whether the door's window has been on screen
 */
export function bestBetArrival({
  door, selectedName, activeMapEvent, windowCardsByKey, locations, wasLanded = false,
}) {
  if (arrivalBarred(door, selectedName)) return { wait: false, name: null, landed: wasLanded };
  if (!doorWindowLanded(activeMapEvent, door)) {
    // The window landed once and has since moved on: the chance is gone, so a return minutes later never pops it open.
    return { wait: !wasLanded, name: null, landed: wasLanded };
  }
  const card = windowCardsByKey?.get(windowKey(door.date, door.eventType));
  if (!card) return { wait: true, name: null, landed: true };
  const placed = placedPick(card, locations);
  return { wait: false, name: placed ? placed.name : null, landed: true };
}

/** The enabled place a window card's served pick names (id first), or nothing. */
function placedPick(card, locations) {
  const pick = card?.pick ?? null;
  return pick && locations.find((l) => l.enabled !== false
    && (pick.locationId != null ? l.id === pick.locationId : pick.locationName != null && l.name === pick.locationName));
}

/** A door with a subject of its own, or a map that already has a selection, gets no best bet. */
function arrivalBarred(door, selectedName) {
  return doorNamesSubject(door) || selectedName != null;
}

/**
 * Whether a door's arrival will open the best bet, asked as the door applies: the camera fit reads this rather than the
 * open panel, because the selection can open the panel after the fit has run. A door naming its own place is not asked:
 * it selects in the same batch as its fit.
 *
 * @param {object} door the plan handoff
 * @param {object} ctx {@code windowCardsByKey}, {@code locations} and {@code selectedName} (selected as the door applies)
 * @returns {boolean} true when a place will be selected after the fit
 */
export function doorOpensPlace(door, { windowCardsByKey, locations, selectedName = null }) {
  if (arrivalBarred(door, selectedName)) return false;
  return Boolean(placedPick(windowCardsByKey?.get(windowKey(door.date, door.eventType)), locations));
}

// ── A plan door's place ───────────────────────────────────────────────────────────────────────────────────────

/**
 * How the camera frames a door's selected place: {@code 'fit'} (the reader's home and the place together),
 * {@code 'fly'} (to the place alone) or {@code 'none'} (a region door already framed the region, so a second move
 * would race it).
 *
 * <p>A REGION door frames the region ({@code jumpToRegion}) AND selects its spot, only when the jump actually framed
 * something (a region the heat catalogue holds spots for). A WINDOW door ({@code frame: 'home-and-place'}) frames the
 * reader's home and the place; without a home coordinate (none saved, or an away origin, which draws none) it flies
 * to the place as every other door does.
 *
 * @param {object} door the plan handoff
 * @param {object} ctx {@code heat}, {@code origin} (an away origin, or null) and {@code homeCoords}
 * @returns {'fit'|'fly'|'none'} the framing
 */
export function doorPlaceFraming(door, { heat, origin, homeCoords }) {
  const regionFramed = door.source !== 'map' && door.region
    && (heat?.spots || EMPTY_POINTS).some((sp) => sp?.regionName === door.region);
  const home = origin ? null : homeCoords;
  const frameHome = door.frame === 'home-and-place' && !regionFramed
    && home?.lat != null && home?.lon != null;
  if (frameHome) return 'fit';
  return regionFramed ? 'none' : 'fly';
}

/**
 * A plan door with its place's region added when that place lies outside the reader's area, so the map's scope widens
 * to it as Find over the map does, instead of resetting to My area and leaving the place out of scope
 * (one-place-card-plan.md §6). A door that already names a region, names no place, or is a window door (its own
 * {@code frame} camera) comes back as it was. A {@code source: 'map'} handoff never moves the scope.
 *
 * @param {object} door the plan handoff
 * @param {Array<object>} locations the roster
 * @param {?object} heat the heat roster
 * @returns {object} the door, or a copy carrying {@code region}
 */
export function withOutsideRegion(door, locations, heat) {
  if (door.source !== 'plan' || door.region || door.frame || !door.locationName) return door;
  const loc = locations.find((l) => l.name === door.locationName && l.enabled !== false);
  return loc && outsideAreaOf(loc, true, heat) ? { ...door, region: loc.regionName } : door;
}

// ── A Find pick ───────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The place a Find pick names, id first and name second; null when the catalogue holds none or it has no finite
 * coordinates (there is nowhere to go).
 *
 * @param {object} pick the Find pick
 * @param {Array<object>} locations the catalogue
 * @returns {?object} the location
 */
export function findPickLocation(pick, locations) {
  const loc = (pick.id != null ? locations.find((l) => l.id === pick.id) : null)
    ?? locations.find((l) => l.name === pick.name);
  if (!loc || !Number.isFinite(loc.lat) || !Number.isFinite(loc.lon)) return null;
  return loc;
}

/**
 * Whether the drive-time filter hides a place: a tier is set and the place has no drive time or is beyond it.
 *
 * @param {object} loc the location
 * @param {number} tier the drive-time filter in minutes
 * @param {function(*): ?number} driveMinutesFor the drive-time lookup, asked only when a tier is set
 * @returns {boolean} true when the filter would hide it
 */
function driveFilterHides(loc, tier, driveMinutesFor) {
  if (!(tier > 0)) return false;
  const mins = driveMinutesFor(loc.id);
  return mins == null || mins > tier;
}

/**
 * Whether a place lies outside the area the map is framed to: it has a region the heat catalogue holds spots for,
 * and none of the area's spots is in that region.
 *
 * @param {object} loc the location
 * @param {boolean} heatArea whether the map is framed to the reader's area
 * @param {?object} heat the heat roster
 * @returns {boolean} true when outside
 */
export function outsideAreaOf(loc, heatArea, heat) {
  return Boolean(heatArea && heat?.enabled && Boolean(loc.regionName)
    && !(heat.areaSpots || EMPTY_POINTS).some((s) => s?.regionName === loc.regionName)
    && (heat.spots || EMPTY_POINTS).some((s) => s?.regionName === loc.regionName));
}

/**
 * What a Find pick relaxes so the place is not hidden by the reader's own filters, in the order it is told to the
 * reader: the star floor (only for a place rated below it, or one the weather ruled out, which filters as Poor; a place not
 * rated is never hidden by the floor), the
 * place-type filter, dark sky, the drive-time filter and the My area scope.
 *
 * @param {object} loc the picked place
 * @param {object} ctx {@code rating}, {@code ruledOut}, {@code minStars}, {@code words} (the window speaks words), {@code activeTypeFilters}, {@code darkSkyFilter},
 *     {@code effectiveDriveTimeFilter}, {@code driveMinutesFor},
 *     {@code heatArea} and {@code heat}
 * @returns {{floorTo: ?number, typesToAdd: Array<string>, toggleDark: boolean, driveRelaxed: boolean,
 *     outsideArea: boolean, relaxed: Array<string>}} the writes to make and the clauses to say
 */
export function findPickRelaxation(loc, ctx) {
  const { minStars } = ctx;
  // A place the weather ruled out relaxes the floor as a rated Poor one does.
  const rating = filterRankOf(ctx.rating, ctx.ruledOut);
  const relaxed = [];
  const floorTo = rating != null && rating < minStars ? rating : null;
  if (floorTo != null) relaxed.push(ctx.words ? `the ${floorLabel(minStars, true)} filter` : `the ${minStars}★ floor`);
  const types = loc.locationType ?? [];
  const typeHidden = ctx.activeTypeFilters.size > 0 && types.length > 0
    && !types.some((t) => ctx.activeTypeFilters.has(t));
  if (typeHidden) relaxed.push('the place-type filter');
  const toggleDark = Boolean(ctx.darkSkyFilter) && !isDarkSkyLocation(loc);
  if (toggleDark) relaxed.push('dark sky');
  const driveRelaxed = driveFilterHides(loc, ctx.effectiveDriveTimeFilter, ctx.driveMinutesFor);
  if (driveRelaxed) relaxed.push('the drive-time filter');
  const outsideArea = outsideAreaOf(loc, ctx.heatArea, ctx.heat);
  if (outsideArea) relaxed.push('the My area scope');
  return {
    floorTo, typesToAdd: typeHidden ? [types[0]] : [], toggleDark, driveRelaxed, outsideArea, relaxed,
  };
}

// ── A topic door ──────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Whether the door's own window is the one on screen.
 *
 * @param {?object} activeMapEvent the active EV row
 * @param {object} door the plan handoff
 * @returns {boolean} true when it has landed
 */
function topicDoorLanded(activeMapEvent, door) {
  return activeMapEvent != null
    && activeMapEvent.eventType === door.eventType && activeMapEvent.date === door.date;
}

/**
 * Where a topic door stands (T3, `coming-up-glance-plan.md`): a Coming up weather chip opens the Map at its window
 * with that topic's chip selected, and gets ONE chance, keyed on the handoff nonce.
 *
 * <ul>
 *   <li>{@code 'skip'} — nothing to judge yet (no topic door, already spent, the door's event is not the map's yet,
 *       or the topic data has not been served): the door waits;</li>
 *   <li>{@code 'spend'} — rows loaded and none is the door's window: spent, no selection;</li>
 *   <li>{@code 'decide'} — landed and loaded: spent, and the chip is picked if it is there.</li>
 * </ul>
 *
 * @param {object} ctx {@code planHandoff}, {@code appliedNonce}, {@code eventType}, {@code activeMapEvent},
 *     {@code mapEventCount}, {@code hotTopics}, {@code noHotTopics} (the shared empty default) and
 *     {@code topicRosterCount}
 * @returns {'skip'|'spend'|'decide'} the step
 */
export function topicDoorStep(ctx) {
  const { planHandoff, activeMapEvent } = ctx;
  const type = planHandoff?.source === 'plan' ? planHandoff.topicType : null;
  if (!type || ctx.appliedNonce === planHandoff.nonce) return 'skip';
  // The landing effect sets the door's event a tick after the handoff arrives; judge nothing before it has.
  if (ctx.eventType !== planHandoff.eventType) return 'skip';
  if (!topicDoorLanded(activeMapEvent, planHandoff)) {
    // Rows loaded and none is the door's window (or a different one is showing): the door is spent.
    return activeMapEvent != null || ctx.mapEventCount > 0 ? 'spend' : 'skip';
  }
  // The topic data has not been served yet (an absent list reads as the shared empty default): wait for it.
  if (!Array.isArray(ctx.hotTopics) || ctx.hotTopics === ctx.noHotTopics || ctx.topicRosterCount === 0) {
    return 'skip';
  }
  return 'decide';
}

// ── The warning lens's camera ─────────────────────────────────────────────────────────────────────────────────

/**
 * Whether the warning lens leaves the camera alone: there is no covered coverage or it does not apply to the window,
 * the open place is itself covered, or a region panel or jump holds the camera.
 *
 * @param {object} ctx {@code warnCoverage}, {@code warnApplies}, {@code selectedLoc}, {@code panelRegion} and
 *     {@code jumpFitOverride}
 * @returns {boolean} true when the camera is not the lens's to move
 */
function warnFitHeld(ctx) {
  if (!ctx.warnCoverage || !ctx.warnApplies) return true;
  if (ctx.selectedLoc && ctx.warnCoverage.names.has(ctx.selectedLoc.name)) return true;
  return ctx.panelRegion != null || ctx.jumpFitOverride != null;
}

/**
 * The covered places the warning lens frames on entry, and ONLY when no covered place is in view: the covered places
 * the reader's filters leave drawn (else every covered place). Null when the camera is held, nothing is covered and
 * located, or one is already in view.
 *
 * @param {object} ctx {@code warnCoverage}, {@code warnApplies}, {@code selectedLoc}, {@code panelRegion},
 *     {@code jumpFitOverride}, {@code visibleLocations}, {@code locations} and {@code bounds} (the viewport, or null)
 * @returns {?Array<object>} the places to frame, or null
 */
export function warnFitPool(ctx) {
  if (warnFitHeld(ctx)) return null;
  const located = (loc) => ctx.warnCoverage.names.has(loc.name)
    && Number.isFinite(loc.lat) && Number.isFinite(loc.lon);
  const drawn = ctx.visibleLocations.filter(located);
  const pool = drawn.length > 0 ? drawn : ctx.locations.filter(located);
  if (pool.length === 0) return null;
  const { bounds } = ctx;
  if (bounds?.contains && pool.some((loc) => bounds.contains([loc.lat, loc.lon]))) return null;
  return pool;
}

/**
 * The camera frame for the warning lens: the places' points with the door variant's zoom cap and insets (the chrome
 * group's height, and on a phone the peek sheet's).
 *
 * @param {Array<object>} pool the places to frame
 * @param {boolean} isMobile whether the viewport is a phone
 * @param {number|undefined} chromeHeight the top-left chrome's {@code offsetHeight}, if it is mounted
 * @param {number|undefined} peekHeight the phone peek sheet's {@code offsetHeight}, if it is mounted
 * @param {number} maxZoom the zoom cap
 * @returns {{points: Array<Array<number>>, maxZoom: number, paddingTopLeft: Array<number>,
 *     paddingBottomRight: Array<number>}} the frame
 */
export function warnFitFrame(pool, isMobile, chromeHeight, peekHeight, maxZoom) {
  const side = isMobile ? 24 : 60;
  return {
    points: pool.map((loc) => [loc.lat, loc.lon]),
    maxZoom,
    paddingTopLeft: [side, (chromeHeight ?? 40) + 16],
    paddingBottomRight: [side, isMobile ? Math.max(peekHeight ?? 0, 74) + 16 : 60],
  };
}

/**
 * A fit's padding kept within its frame: with the phone's place sheet up the top and bottom insets can together exceed
 * the map, and Leaflet then fits the whole world (or jumps to maximum zoom). Scaled as Ask's fit is, so room is always
 * left for the places. A frame already within the cap, or with no size, is returned unchanged.
 *
 * @param {object} fit {@link warnFitFrame}'s result
 * @param {?{x: number, y: number}} size the map's size in px
 * @returns {object} the fit, its padding clamped
 */
export function fitWithinFrame(fit, size) {
  if (!(size?.x > 0) || !(size?.y > 0)) return fit;
  const [left, top] = fit.paddingTopLeft;
  const [right, bottom] = fit.paddingBottomRight;
  const pad = clampPadding(size, {
    top, right, bottom, left,
  });
  return { ...fit, paddingTopLeft: [pad.left, pad.top], paddingBottomRight: [pad.right, pad.bottom] };
}
