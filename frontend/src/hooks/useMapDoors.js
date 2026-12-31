import { useEffect, useRef, useState } from 'react';
import { warmStackedChunks } from '../components/shell/shellChunks.js';
import { normalizeMapTrigger } from '../utils/mapDoor.js';
import { openMapDoor } from '../utils/mapDoors.js';
import { closeWithMotion, openWithMotion, thumbnailOf } from '../utils/mapMotion.js';
import {
  decorateDoor, doorFromRequest, mapRouteOfOpen, withDefaults,
} from '../utils/mapOpenRequest.js';

/**
 * The element a door was pressed on, for focus to return to when the view closes. Safari and Firefox on macOS do
 * not focus a button on a click, so a door passes its own node when it has one; otherwise the focused element.
 * (Module scope: it reads no state, and the hook's counted lines stay under the function limit.)
 */
const resolveFrom = (from) => {
  if (from instanceof HTMLElement || typeof from === 'function') return from;
  const active = document.activeElement;
  return active instanceof HTMLElement && active !== document.body && active !== document.documentElement
    ? active : null;
};

/**
 * The map view's doors in `WindowFirstShell` (`shell-app-split-plan.md` W7b): {@code openMap} (the ONE function behind
 * every door onto the map) and the body it runs, {@code closeMap}, the animated close, the ref that hands the latest of
 * the two to a registration made once, {@code showOnMap}, and the registration with `App`. Called by the shell at the
 * slot {@code resolveFrom} (the first of the moved code) sat at. It carries no layout effect. Its two passive effects,
 * the doors-ref refresh and then the registration, keep that order; the registration now also runs ahead of the shell's
 * {@code mapFromRef} copy, its {@code closeOwnDialogs} refresh and {@code registerCloseDialogs}, which is harmless:
 * each writes its own ref, and the refs are read only from click handlers. The map view's own state and refs come in
 * from {@code useMapViewState}.
 *
 * <p>{@code openMap}, {@code closeMap} and {@code closeMapAnimated} are re-created every render, as they always were;
 * {@code showOnMap} is stable (a lazy state initialiser) or undefined with no Map door.
 *
 * @param {object} inputs
 * @param {boolean} inputs.hasMapPane whether the shell was handed a map pane
 * @param {boolean} inputs.mapOpen whether the view is open on this render
 * @param {{current: boolean}} inputs.mapOpenRef whether the view is open, readable from an older render's closure
 * @param {{current: ?Element}} inputs.mapFromRef the element focus returns to when the view closes
 * @param {{current: string}} inputs.mapFocusReturnRef 'skip' when the closer places focus itself, else 'restore'
 * @param {{current: ?Element}} inputs.mapTitleRef the view's title, the focus fallback after a morph
 * @param {function} inputs.setMapView sets the view (null closes it)
 * @param {function} inputs.setMapRoute sets the pane's route, the layer's address
 * @param {function} inputs.setMapNote sets the line under the view's header
 * @param {Array} inputs.locations the roster a request's place is resolved against
 * @param {?Set<string>} inputs.outlierKeys the briefing's neighbour-outlier marks
 * @param {?object} inputs.ratingLens the page-wide rating lens
 * @param {?object} inputs.reachLens the page-wide reach lens
 * @param {?function} inputs.onOpenMapTab `App`'s door, or null when there is nothing to map
 * @param {function} inputs.closeShellLayers the shell's one list of what a dialog is
 * @param {?function} inputs.registerOpenMap `App`'s registration of the shell's doors
 * @returns {{openMap: function, closeMap: function, closeMapAnimated: function, showOnMap: ?function}} the doors the
 *   shell hands on (the view's two closers, the one opener and the Plan producers' entry)
 */
export default function useMapDoors({
  hasMapPane, mapOpen, mapOpenRef, mapFromRef, mapFocusReturnRef, mapTitleRef, setMapView, setMapRoute, setMapNote,
  locations, outlierKeys, ratingLens, reachLens, onOpenMapTab, closeShellLayers, registerOpenMap,
}) {
  /**
   * After a morph, focus is never on `<body>`: the pane was hidden while it ran, so a focus move into it (a door that
   * focuses inside the callout) could not land. The view's title is the one target outside the pane.
   */
  const keepFocusInView = () => {
    if (!mapOpenRef.current) return;
    const active = document.activeElement;
    if (!active || active === document.body || active === document.documentElement) {
      mapTitleRef.current?.focus({ preventScroll: true });
    }
  };
  /**
   * Opens the map view, or re-targets it when it is already open: the ONE function behind every door onto the map
   * (`docs/engineering/one-screen-plan.md` D2) — a Glance card or lane, a Coming up card or chip, a Find pick, a spot
   * sheet row, a place row, the area sheet's foot, Ask's "Show on map", the aurora banner
   * and the page's own address at load.
   *
   * <p>Underneath it keeps today's handoff (`mapTabHandoff` → `planHandoff` → `MapView`'s `planDoor`), so the landing,
   * lens, scope and camera are exactly what a door has always done. {@code window} and {@code focus} describe the
   * request in the plan's terms; {@code trigger} is the older normalised trigger (`utils/mapDoor.js`), which the
   * existing producers still hand over and which wins when both are given.
   *
   * <p>⚠️ <b>Takes the layers down first</b> ({@link closeShellLayers}): a sheet or Find unwinds and its Back entry
   * goes before the view's is taken, so the same commit swaps one for the other (the engine's same-depth swap).
   * Already open is {@code inPlace}: the window moves and the lens, scope and camera stay (`App`'s `source: 'map'`
   * branch), and no layer is added, so no history entry is pushed.
   *
   * @param {object} [request]
   * @param {?{date: string, eventType: string}} [request.window] null opens on the map's own window
   * @param {?object} [request.focus] `{kind: 'location', id|name}`, `{kind: 'region', name}`,
   *        `{kind: 'names', focusNames}`, `{kind: 'warning', warningId, regionId}`, `{kind: 'aurora'}` or null
   * @param {?(Element|function(): ?Element)} [request.from] the element focus returns to (or a lookup for it, run when the view closes); the focused element when omitted
   * @param {?object} [request.trigger] a normalised trigger from `normalizeMapTrigger`
   * @param {boolean} [request.loadTime] the open came from the page's own address, not a press
   * @param {?string} [request.note] a line the view shows under its header
   * @param {?string} [request.frame] `'home-and-place'` for a window door: the camera frames home and its best place
   * @param {boolean} [request.noBestBet] the press named no place, so no best bet opens on arrival
   */
  const openMap = (request = {}) => {
    // The element the open was pressed on, read NOW: the body below may run a frame later, inside a view transition.
    const pressed = resolveFrom(request.from ?? null);
    const body = () => openMapBody({ ...request, from: pressed });
    // A card thumbnail morphs into the view (screen-spec.md D4); every other door, and every browser without View
    // Transitions, runs the body plainly. `inPlace` is decided again inside the body, at the moment it runs.
    openWithMotion({
      source: thumbnailOf(pressed),
      update: body,
      inPlace: mapOpen || mapOpenRef.current,
      loadTime: request.loadTime === true,
      onDone: keepFocusInView,
    });
  };
  /** The whole open: the layers, the door, the route and the note. */
  const openMapBody = (request) => {
    const {
      win, focus, from, trigger, loadTime, note, frame, noBestBet,
    } = withDefaults(request);
    // Read at the moment the body runs (a morph defers it): a press that finds the view already open re-targets it.
    const inPlace = mapOpen || mapOpenRef.current;
    const door = decorateDoor(doorFromRequest({ win, focus, trigger }, locations), outlierKeys, frame, noBestBet);
    if (door && onOpenMapTab) {
      openMapDoor({
        // Every map door takes the layers under it down too, the area sheet included (it can sit under a place sheet).
        openSheetLayer: () => closeShellLayers(),
        onOpenMapTab,
        ratingLens,
        reachLens,
        // ⚠️ `inPlace`: a door pressed while the view is ALREADY open is not a door. `App`'s in-place branch explains
        // what a full door payload would silently undo there (the map's own rating floor, its reach tier, its scope
        // and its camera).
        door: { ...door, inPlace },
      });
    } else {
      closeShellLayers();
    }
    // With no map pane (nothing to map) the door's handoff still goes out and the layers still close, but there is no
    // view to show: a control onto nothing is withheld upstream, so this is only reached by a caller that had none.
    if (!inPlace && hasMapPane) {
      setMapView({ loadTime, from: resolveFrom(from) });
      // The layer's address, seeded from the request so it is right from the first commit; the pane publishes the
      // live route from then on (`MapScreenContext.publishRoute`).
      const { routePlaceId, routeEventType } = mapRouteOfOpen({ win, focus }, door, locations);
      const routeDate = win?.date ?? door?.date ?? null;
      setMapRoute(routeDate ? { date: routeDate, eventType: routeEventType, locationId: routePlaceId } : null);
      warmStackedChunks();
    }
    setMapNote(note);
  };
  /**
   * Closes the map view. {@code restoreFocus: false} is for a route that places focus itself (a route that opens a sheet on
   * the screen and returns focus there when it closes). Scroll is untouched: the screen
   * never unmounts under the view, it only goes inert, and the view locks the body's scroll while it stands (D11).
   */
  const closeMap = ({ restoreFocus = true } = {}) => {
    mapFocusReturnRef.current = restoreFocus ? 'restore' : 'skip';
    setMapView(null);
    setMapNote(null);
  };
  /**
   * ✕ and Escape: the view morphs back into the card it was opened from when that card is still on screen. Back, the
   * scrim and every other close call {@link closeMap} and stay instant. Focus returns to the card through
   * {@link closeMap}'s own layout effect, in the commit that closes the view.
   */
  const closeMapAnimated = () => {
    closeWithMotion({
      source: thumbnailOf(mapFromRef.current),
      frame: document.querySelector('[data-map-screen]'),
      update: () => closeMap(),
    });
  };
  /** The latest {@link openMap} and {@link closeMap}, for the registration made once on mount. */
  const mapDoorsRef = useRef(null);
  useEffect(() => { mapDoorsRef.current = { open: openMap, close: closeMap }; });
  /**
   * The Plan tab's "show this on the map" producers' ONE entry — the spot sheet's rows and the Coming up cards and
   * day chips: {@link normalizeMapTrigger} turns whatever the producer sends into the one trigger shape and
   * {@link openMap} does the rest. `undefined` when `App` offers no Map door (no forecast), so each producer's own
   * `onShowOnMap && ...` gate withholds its control.
   *
   * @param {*}       dateOrHandoff either a plain date string or a handoff object naming its `kind`
   * @param {?string} eventType     SUNRISE/SUNSET for the plain-date call shapes
   * @param {?string} locationName  a specific location, for the location call shape
   */
  // Stable across renders: `openMap` is rebuilt every render, so the latest one is reached through the doors ref. Built
  // once in a lazy state initialiser (not `useCallback`): the React Compiler lint rejects a callback that reads a ref
  // when it is handed to JSX, and the initialiser's closure is the one place that read is invisible to it.
  const [showOnMapStable] = useState(() => (dateOrHandoff, eventType, locationName = null) => mapDoorsRef.current?.open({
    trigger: normalizeMapTrigger(dateOrHandoff, eventType, locationName),
  }));
  const showOnMap = onOpenMapTab ? showOnMapStable : undefined;
  /**
   * Registers {@code openMap} with `App` (one-screen-plan.md D2): the aurora banner sits OUTSIDE the shell, hands the
   * map its own handoff, and then asks the shell to show the view. Through the ref, so the registration is made once
   * and always reaches this render's closures.
   */
  useEffect(() => {
    registerOpenMap?.({
      open: (request) => mapDoorsRef.current?.open(request),
      close: (options) => mapDoorsRef.current?.close(options),
    });
    return () => registerOpenMap?.(null);
  }, [registerOpenMap]);
  return {
    openMap,
    closeMap,
    closeMapAnimated,
    showOnMap,
  };
}
