import { useEffect } from 'react';
import { computeAutoSelection } from '../utils/conversions.js';
import { fitBoundsKey } from '../utils/fitBoundsKey.js';
import { appNow } from '../utils/rewind.js';
import { findWindowRow } from '../utils/mapSequences.js';
import {
  doorLensScope, doorPlaceFraming, withOutsideRegion,
} from '../utils/mapDoorPlans.js';
import {
  HOME_AND_PLACE_MAX_ZOOM, homeAndPlacePadding, showAllFrame,
} from '../components/map/camera/cameraGeometry.js';
import { sheetCover } from '../utils/placeSheet.js';
import { sheetShape } from '../utils/sheetShape.js';
import { peekRestingHeight } from '../utils/askPeek.js';
import { restingPeek } from './useSheetPan.js';

/**
 * Whether a door drops the place already selected: one from This week that names no place (a forecast card over the
 * last card read). A card's `focusPoints` is only its camera fit, so it drops too; a named-spot lens
 * (`focusNames`, the area sheet's foot) keeps a selection inside it (`selectionAfterDoorLens`).
 *
 * @param {object} door the plan handoff
 * @returns {boolean} true when the selection goes
 */
function doorDropsSelection(door) {
  // A show-all door closes an open card too: it would cover the places the press asked to see.
  return door.source !== 'map' && !door.locationName && (door.showAll || !doorLensScope(door).lensNames);
}

/**
 * What a door does to the window on screen. Plain functions made each render, so they read the render the door arrived
 * in.
 *
 * @param {object} args the window's state and setters, and the parent's date
 * @returns {function(object): void} `applyDoorWindow(door)`
 */
function doorWindowWriter({
  eventType, setEventType, setLocalNightDate, setUserHasOverriddenEvent, autoEventType, activeWindowPast, date,
  mapTodayStr, locations, onSelectDate,
}) {
  /**
   * A door's window: a NIGHT door (`door.night`) does not set its event here: its row may
   * not exist yet (the astro/aurora rows come from fetches still in flight on a freshly mounted Map), and setting
   * `AURORA` first would point the map at a night with no row. `useNightDoor` applies it once the row
   * exists, exactly as `followAskChoice` does for a night. Every solar door - and any door that names an event - is applied.
   *
   * <p>⚠️ THE RULE: a door locks the window it NAMES; a door that names none hands the choice back to
   * auto-selection for its date. A solar door that names an event (the structured door the contract was built for)
   * sets it and locks it as the reader's own choice, so the auto-select effect (`useMapWindowResets`) cannot replace
   * it a tick later. One that names NONE (a Coming up card never named a window) must not lock whatever stale window
   * the persistent map was left on (a night row, or the other solar event): it clears any kept-local night, unlocks,
   * and applies the auto-selected event directly (flipping the flag alone would do nothing when it was already false,
   * since that effect re-runs only when a dependency changes).
   *
   * @param {object} door the plan handoff
   */
  function applyDoorWindow(door) {
    // A place door with no window of its own (`keepWindow`) leaves the map on the window it has, unless that window is
    // over or is not a sunrise or sunset. A door pressed on the map itself (`source: 'map'`) never moves it.
    if (door.keepWindow) {
      if (door.source !== 'map') leaveStaleWindow();
      return;
    }
    if (door.night) return;
    if (door.eventType) {
      setEventType(door.eventType);
      setLocalNightDate(null);
      setUserHasOverriddenEvent(true);
    } else {
      setLocalNightDate(null);
      setUserHasOverriddenEvent(false);
      if (autoEventType) setEventType(autoEventType);
    }
  }
  /**
   * A place with nothing rated must not open on a window the reader stepped back to, on a night, or on the High-water
   * row: the map takes its automatic next window instead, worked out now rather than at load. An upcoming sunrise or
   * sunset is kept.
   */
  function leaveStaleWindow() {
    const light = eventType === 'SUNRISE' || eventType === 'SUNSET';
    if (light && !activeWindowPast && date >= mapTodayStr) return;
    const next = computeAutoSelection(locations, appNow());
    if (!next) return;
    setLocalNightDate(null);
    setEventType(next.eventType);
    // Left to auto-follow only when it agrees; otherwise the auto effect would put the load-time window back.
    setUserHasOverriddenEvent(next.eventType !== autoEventType);
    onSelectDate?.(next.date);
  }
  return applyDoorWindow;
}

/**
 * The one pin a door would fit with nothing selected to explain it (a sunrise or sunset with a single rated place), or
 * null: fitting it would slam the camera to the zoom cap on that spot. A named lens, a region, a warning and "See on
 * the map" frame for their own reasons.
 */
const lonePin = (door) => (
  door.focusPoints?.length === 1 && !door.focusNames && !door.region && !door.warnFilter && !door.showAll
    ? door.focusPoints[0] : null);

/**
 * Where a door's camera goes. {@code points} are fitted; {@code spots} are framed by {@code fitToSpots}, widening the
 * scope so they are drawn; neither leaves the area's own frame. A lone pin takes the area's frame where that holds it,
 * else home and the pin (the whole catalogue with no home). With no heat roster its own fit is capped.
 *
 * @returns {{points?: number[][], cap?: object, spots?: object[]}}
 */
function doorCamera(door, heat, home) {
  const points = door.focusPoints?.length ? door.focusPoints : null;
  const pin = lonePin(door);
  if (!pin) return { points };
  if (!heat?.areaBounds) return { points, cap: { maxZoom: HOME_AND_PLACE_MAX_ZOOM } };
  const [lat, lng] = pin;
  if (heat.areaSpots.some((s) => s.lat === lat && s.lng === lng)) return {};
  return {
    spots: home?.lat != null && home?.lon != null ? [{ lat: home.lat, lng: home.lon }, { lat, lng }] : heat.spots,
  };
}

/** The map frame's height, 0 while unmeasured. */
const mapHeight = (mapPaneRef) => mapPaneRef.current
  ?.querySelector('[data-testid="map-container"]')?.offsetHeight ?? 0;

/**
 * What a door does to the floor, the scope, the warning filter and the camera fit over its points.
 *
 * @param {object} args the filters, the scope's calls and the camera's fit
 * @returns {function(object): void} `applyDoorScope(door)`
 */
function doorScopeWriter({
  filters, jumpToRegion, resetToMyArea, dropRegionJumpInPlace, forgetReaderFit, setWarnFilter, setFitBoundsTarget,
  mountDoorNonce, isMobile, mapPaneRef, heat, origin, homeCoords, fitToSpots,
}) {
  /**
   * A door's floor, scope and camera (a map-sourced handoff takes none of it).
   *
   * <p>The drive tier is NOT copied from the door any more (reach-scoped-card-plan R3): the Map and the Plan bar
   * share one tier, so there is nothing to carry. `focusPoints` is the multi-pin door's camera: it fits those pins
   * through the same `FitBoundsController` (the retired overlay's `focus.points` camera), so a scope reset (which
   * refits to the planning area) would race it for the camera. A standing region jump is dropped without a refit;
   * the reader's scope segment is otherwise left as it was (the one a jump widened is put back, with the camera left
   * where it is).
   * A warning door (Further ahead's "These N places on the
   * map") frames its own places once its window is on screen (the warning lens's entry), so it too leaves the scope
   * reset's refit out of the camera's way.
   *
   * @param {object} door the plan handoff
   */
  function applyDoorScope(door) {
    // A door about one place that carries no floor leaves the reader's saved one alone: the selected place is drawn
    // whatever the floor says. Any other door sets the floor it names, or 1.
    // Every named place must be seen (a plan's "See on the map"): the floor drops in memory, the saved one is untouched.
    if (door.showAll) filters.setMinStarsInMemory(1);
    else if (door.minRating != null || !door.locationName) filters.setMinStarsPersisted(door.minRating ?? 1);
    const camera = doorCamera(door, heat, origin ? null : homeCoords);
    if (door.region) jumpToRegion(door.region, false);
    else if (camera.spots) fitToSpots(camera.spots, null, false, false);
    else if (camera.points || door.warnFilter) {
      dropRegionJumpInPlace();
      forgetReaderFit();
    } else resetToMyArea(false);
    setWarnFilter(door.warnFilter
      ? {
        warningId: door.warnFilter.warningId,
        regionId: door.warnFilter.regionId ?? null,
        pending: true,
        doorNonce: door.nonce,
      } : null);
    if (camera.points) {
      setFitBoundsTarget({
        // Every named place must be seen, on a short screen too.
        ...(door.showAll ? { ...showAllFrame(isMobile, mapHeight(mapPaneRef)), clearChrome: isMobile } : {}),
        ...camera.cap,
        points: camera.points, key: fitBoundsKey('door', door.nonce), instant: door.nonce === mountDoorNonce,
      });
    }
  }
  return applyDoorScope;
}

/**
 * What a door does about a place: drops the one selected, or selects its own and moves the camera to it.
 *
 * @param {object} args the roster, the selection, the camera's calls and what measures the phone's sheet
 * @returns {function(object): void} `applyDoorPlace(door)`
 */
function doorPlaceWriter({
  locations, heat, origin, homeCoords, setSelectedLocationName,
  setFitBoundsTarget, setFlyTarget, mountDoorNonce, isMobile, mapPaneRef, placeSheetHeight,
}) {
  /**
   * The door's own place: resolved off the FULL roster (a location the carried floor would filter out of the
   * visible pool still gets its callout, because this is a direct state write, not a filtered lookup). A REGION door
   * frames the region (`applyDoorScope`'s `jumpToRegion`, which also switches an away region's scope) AND selects its spot, so the
   * camera is the region's fit, not a fly to the one place: the two would race, and the callout needs the spot in the
   * frame either way. A WINDOW door (`frame: 'home-and-place'`, used only where the door names a place: Your places,
   * the week line) frames the reader's home and that place together, so the map is not left zoomed in on one spot away
   * from home; without a home coordinate it flies to the place as every other door does.
   *
   * @param {object} door the plan handoff
   */
  function applyDoorPlace(door) {
    if (!door.locationName) {
      if (doorDropsSelection(door)) setSelectedLocationName(null);
      return;
    }
    const loc = locations.find((l) => l.name === door.locationName && l.enabled !== false);
    if (!loc) return;
    setSelectedLocationName(loc.name);
    const framing = doorPlaceFraming(door, { heat, origin, homeCoords });
    if (framing === 'fit') {
      setFitBoundsTarget({
        points: [[homeCoords.lat, homeCoords.lon], [loc.lat, loc.lon]],
        key: fitBoundsKey('door', door.nonce),
        instant: door.nonce === mountDoorNonce,
        maxZoom: HOME_AND_PLACE_MAX_ZOOM,
        ...homeAndPlacePadding(isMobile, phoneSheetCover(), mapFrameHeight()),
      });
    } else if (framing === 'fly') {
      setFlyTarget({ lat: loc.lat, lon: loc.lon });
    }
  }

  /** The map frame's height, px: 0 while the pane is hidden or unmounted. */
  function mapFrameHeight() {
    return mapPaneRef.current?.querySelector('[data-testid="map-container"]')?.offsetHeight ?? 0;
  }
  /** The peek bar's published height (`--psh`), which stands higher by the Met Office credit while a warning shows. */
  function publishedPeek() {
    return mapPaneRef.current ? restingPeek(mapPaneRef.current) : peekRestingHeight();
  }
  /** What the phone's place sheet covers of the frame's bottom, peek bar included: measured, else its cap. 0 off the phone. */
  function phoneSheetCover() {
    return isMobile ? sheetCover(
      mapFrameHeight(), publishedPeek(), placeSheetHeight,
      sheetShape(window.innerWidth, window.innerHeight) === 'split' ? window.innerHeight : 0,
    ) : 0;
  }

  return applyDoorPlace;
}

/**
 * The plan door's landing: one nonce-keyed effect applying a whole payload. The call sits where the effect sat in
 * `MapView`, so the effects keep their order. The door's filter lens is applied by `applyDoorFilterLens`
 * (`useDoorLens`).
 *
 * @param {object} args the handoff, what the three writers read and write (see them), and `applyDoorFilterLens`
 */
export function usePlanDoor(args) {
  const { planHandoff, locations, heat, applyDoorFilterLens } = args;
  const applyDoorWindow = doorWindowWriter(args);
  const applyDoorScope = doorScopeWriter(args);
  const applyDoorPlace = doorPlaceWriter(args);

  /**
   * A door landing (D2, `plan-to-map-doors-plan.md` §3 D2 task 2) — ONE nonce-keyed effect applying
   * the WHOLE payload, not field by field: applying fields independently went stale (plan §2), so a
   * door's payload is applied as one atomic write.
   *
   * <ul>
   *   <li><b>Event</b> — {@code setEventType} and {@code setLocalNightDate(null)}, with
   *       {@code setUserHasOverriddenEvent(TRUE)} — deliberately. The auto-event effect
   *       ({@code useMapWindowResets}) re-applies {@code autoEventType} whenever the flag is false and EITHER of its
   *       two deps changes. (The retired overlay hatch's per-field effect set it false because
   *       that handoff only inherited the card's own event, which auto-follow was still free to
   *       override later.) A door is the opposite: the reader NAMED this window, so it must read
   *       as their own explicit choice, exactly like a manual press of the window control
   *       ({@code selectEvRow}, which also sets this true). Found by review: with the flag copied
   *       as {@code false}, a reader who had EVER touched the window control before opening a door
   *       (flag already true) saw that press flip the flag true→false, and since the flag itself
   *       is one of the auto-effect's two dependencies, the CHANGE re-ran it on the very next
   *       commit and silently moved the door back onto {@code autoEventType} — the door landed on
   *       today's default window, not the one the reader tapped through from. A reader who had
   *       never touched the control (flag already false) saw no change and therefore no re-run,
   *       which is why this shipped past review and browser verification once already.</li>
   *   <li><b>Floor</b> — {@code minRating ?? 1}, NEVER {@code null}: the map has no Any state and
   *       must not grow one for this (plan §1 #6, §5 decision 2). A Plan lens at Any (rated spots
   *       only, {@code showUnrated} untouched) is exactly the map's 1★+ with {@code showUnrated}
   *       left alone — so this effect never touches {@code showUnrated}.</li>
   *   <li><b>Tier</b> — not copied: the map and the Plan bar share one tier (reach-scoped-card-plan R3).</li>
   *   <li><b>Region</b> — {@code jumpToRegion}, or {@code resetToMyArea} for a door with no region,
   *       the tab's own scope-flip semantics, NEVER {@code FitBoundsController} for the region (which
   *       only fits bounds and never touches scope). A THIRD branch, overlay convergence C1: a door carrying {@code focusPoints} and no
   *       region drops any standing jump ({@code setJumpFitOverride(null)}) and leaves scope alone,
   *       because a scope reset refits the camera and would race the points' fit.</li>
   *   <li><b>focusPoints</b> — fit the camera to those pins through {@code FitBoundsController}
   *       (key {@code door:<nonce>}).</li>
   *   <li><b>Night</b> — {@code night: {date, layer}} sets NO event here and does not mark the window
   *       the reader's own: {@code useNightDoor}'s effect applies it ({@code followWindowRow}) once the
   *       night's row exists, and only then is the choice explicit.</li>
   *   <li><b>Lens</b> — {@code focusNames} (a named spot set, an intersection with the reader's
   *       filters), {@code filterAction} and {@code darkSky}, all absent unless the door asked. The
   *       reader's own subject/dark-sky filters are snapshotted first and restored, with anything
   *       they added since, by the next door and by {@code clear}. A lens lives exactly as long as
   *       its plan door: a {@code source: 'map'} handoff leaves it standing, and any other handoff that is not a
   *       {@code source: 'plan'} one, or none at all, ends it (the lens-lifetime effect,
   *       {@code useDoorLensLifetime}).</li>
   *   <li><b>Location</b> — resolved off the FULL roster: a location the carried floor would filter
   *       out of the visible pool still gets its callout, because this is a direct state write, not
   *       a filtered lookup.</li>
   * </ul>
   *
   * <p>The date needs no write here — {@code selectedDate} arrived through {@code App} before this
   * component ever saw the door, and {@code findEvIndex} derives the active row from it in {@code MapView}.
   *
   * <p>{@code jumpToRegion}/{@code resetToMyArea} come from {@code useMapScope}. They are
   * plain functions, not {@code useCallback}s, so the effect reads the ones its own render made.
   */
  useEffect(() => {
    if (!planHandoff) return;
    void (async () => {
      applyDoorWindow(planHandoff);
      // A night door marks the window as the reader's own only once its row is actually followed
      // (`followWindowRow`): marking it here, before the row exists, would suppress the
      // auto-selection that corrects the interim window while the night's rows are still loading.
      // ⚠️ EVERYTHING BELOW IS THE DOOR'S, and a map-sourced handoff takes none of it. `source:
      // 'map'` is a door pressed while the map is already on screen (the aurora banner)
      // — the reader never left, so there is no lens to import and nothing was carried: applying
      // this block would overwrite the floor they set on this very map (and PERSIST it), overwrite
      // their reach tier, snap scope back to My area and refit the camera, all from a press that
      // asked only to change the window.
      //
      // ⚠️ It rides THIS effect rather than the retired overlay hatch's per-field ones: only here is the
      // handed-over event marked as an EXPLICIT selection (`applyDoorWindow`). The hatch's
      // event arm sets `userHasOverriddenEvent` FALSE, which re-runs the auto-selection effect and
      // replaces the named window with `autoEventType` a tick later — the first cut of this route
      // did exactly that, and `Show on map → Monday sunrise` landed on tonight's sunset (Codex
      // review, P1). The same true-to-false reset is what this effect's own existence records.
      const door = withOutsideRegion(planHandoff, locations, heat);
      if (door.source !== 'map') {
        applyDoorScope(door);
        applyDoorFilterLens(door);
      }
      applyDoorPlace(door);
    })();
    // locations/jumpToRegion/resetToMyArea intentionally omitted — the nonce IS the trigger
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planHandoff?.nonce]);
}

/**
 * Follows a door that names a night ({@code planHandoff.night}, {@code {date, layer}}; an older caller's
 * {@code {date, kind}} too): enter Night on that date, under that layer. The night is matched by date alone against
 * every served night, whatever the reader's interests, and an aurora request falls back to dark sky where the night
 * has none (`utils/mapSequences.findWindowRow`).
 *
 * @param {object} args the handoff, all rows, the row writers, what builds a row, and the nights' load state
 */
export function useNightDoor({
  planHandoff, mapEvents, followWindowRow, appliedPlanNightNonceRef, rowEnv, nightsStatus, openNightUnloaded,
  isLite = false,
}) {
  const door = planHandoff?.night ?? null;
  const layer = door ? (door.layer ?? 'ASTRO').toUpperCase() : null;
  const eventType = layer === 'AURORA' ? 'AURORA' : 'ASTRO';
  /**
   * Whether the list holds the night the door named. A plain value read at render so the effect below can WAIT for
   * the row and run the moment it arrives.
   */
  const planNightRowFound = door != null && findWindowRow(mapEvents, eventType, door.date, rowEnv) != null;

  /**
   * ⚠️ Not spent until the row exists: the served nights come from a fetch of their own, so on a Map that has only
   * just mounted the row is not there when the handoff fires, and marking the nonce applied first consumed the door
   * with nothing to apply it to. While the nights load the door is held; if they failed, the night opens anyway with
   * the retry note, and the door stays unspent so the retry's row is followed. Once they are ready, a date they do
   * not carry is spent. The door moves no date of its own: {@code followWindowRow} does, as a night,
   * once the row is here.
   */
  useEffect(() => {
    // A map-sourced handoff may name a night too: the aurora banner pressed on the Map tab itself (C4).
    if (!door || appliedPlanNightNonceRef.current === planHandoff.nonce) return;
    if (!planNightRowFound) {
      // LITE has no aurora answer to ask for: the unloaded night opens on dark sky.
      if (nightsStatus === 'failed') {
        void (async () => openNightUnloaded(door.date, isLite ? 'ASTRO' : eventType))();
      } else if (nightsStatus === 'ready') {
        // The nights have answered and none is that date: spent, so it cannot pull the reader out of Sun later.
        appliedPlanNightNonceRef.current = planHandoff.nonce;
      }
      return;
    }
    appliedPlanNightNonceRef.current = planHandoff.nonce;
    void (async () => {
      followWindowRow(findWindowRow(mapEvents, eventType, door.date, rowEnv));
    })();
    // The nonce IS the trigger, the row's arrival and a failed load the others; the rest are read when it fires.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planHandoff?.nonce, planNightRowFound, nightsStatus]);
}
