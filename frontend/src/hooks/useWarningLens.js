import { useEffect, useMemo, useRef, useState } from 'react';
import { isGatedIn } from '../utils/pickScope.js';
import { hiddenByFilters, lensCoverage, lensStripModel, entryWindow } from '../utils/warningLens.js';
import { fitBoundsKey } from '../utils/fitBoundsKey.js';
import { findEvIndex } from '../utils/mapEvents.js';
import { HOME_AND_PLACE_MAX_ZOOM } from '../components/map/camera/cameraGeometry.js';
import { fitWithinFrame, warnFitFrame, warnFitPool } from '../utils/mapDoorPlans.js';

/**
 * The warning lens's own state (weather-warnings-plan.md section 16.6). Its readers are {@link useWarningLensFacts} and
 * {@link useWarningLens}, each called further down `MapView` where its code was.
 *
 * @returns {{warnFilter: ?object, setWarnFilter: function, warnFocusRef: {current: boolean},
 *     warnStripRef: {current: ?HTMLElement}}} the lens, its setter, and the strip's one-shot focus
 */
export function useWarningLensState() {
  /**
   * The warning lens (weather-warnings-plan.md section 16.6, WW3): the one Met Office warning whose places are picked out
   * on the map, as {@code {warningId, regionId, pending, targetId?, doorNonce?}}, or null. Its OWN state: never
   * {@code focusLensNames} (that lens narrows the heat field, unhides stand-down and unrated places, and is Find's),
   * and not a dialog (no Back layer, no url form, so one Back closes the map and the lens together). {@code pending}
   * holds the entry (the window step and the camera fit) until the window the warning applies to is on screen.
   */
  const [warnFilter, setWarnFilter] = useState(null);
  // Focus moves to the strip once, on the press that turned the lens on from the warning popover.
  const warnFocusRef = useRef(false);
  const warnStripRef = useRef(null);
  return { warnFilter, setWarnFilter, warnFocusRef, warnStripRef };
}

/**
 * What the lens says about the warning it picks out, read from the live polled warning on every render: the covered
 * places, whether it applies to the window on screen, and how many covered places the reader's own filters hide.
 *
 * @param {object} args the lens, the served and applying warnings, the roster, the places drawn and the three answers
 *     about a place (rating, stood down, gated)
 * @returns {{lensWarning: ?object, warnCoverage: ?object, warnApplies: boolean, warnCovered: ?Set<string>,
 *     warnHidden: number, warnHiddenById: Map}} the facts
 */
export function useWarningLensFacts({
  warnFilter, mapServed, mapWarnings, mapWarningsApply, locations, visibleLocations, getRatingForLocation,
  isRuledOutLocation, activeStates,
}) {
  // ── The warning lens, read from the LIVE polled warning on every render (never captured at entry) ──
  const lensWarning = warnFilter
    ? (mapServed.warnings.find((w) => w.warningId === warnFilter.warningId) ?? null) : null;
  const lensRegionId = warnFilter?.regionId;
  const warnCoverage = useMemo(
    () => (lensWarning ? lensCoverage({ warning: lensWarning, regionId: lensRegionId, locations }) : null),
    [lensWarning, lensRegionId, locations],
  );
  const warnApplies = lensWarning != null && mapWarningsApply
    && mapWarnings.some((w) => w.warningId === lensWarning.warningId);
  // The fade, the chips' `warnIn` and the List's split are only while the warning applies to the window on screen: a
  // warning "not in force at this sunrise or sunset" fades nothing and splits nothing, and the strip alone says so.
  const warnCovered = warnApplies ? (warnCoverage?.names ?? null) : null;
  // Covered places the reader's own filters hide (star floor, drive, dark sky, Find area, subject): the strip's
  // "M hidden by filters". Never a place held back for the role or not rated, and never named a filter.
  const warnHidden = useMemo(() => (warnCoverage
    ? hiddenByFilters({
      locations,
      coveredIds: warnCoverage.ids,
      drawnNames: new Set(visibleLocations.map((l) => l.name)),
      ratingOf: getRatingForLocation,
      isRuledOut: isRuledOutLocation,
      isGated: (loc) => isGatedIn(activeStates, loc),
    }) : 0), [warnCoverage, locations, visibleLocations, getRatingForLocation, isRuledOutLocation, activeStates]);
  // Every warning's own "hidden by filters" count, for the Where row's "23 places · 5 hidden" (WG2): the same function
  // the strip's number comes from, over the whole warning (a region-narrowed lens narrows the strip, never the row).
  const warnHiddenById = useMemo(() => {
    const byId = new Map();
    if (!mapWarningsApply) return byId;
    const drawnNames = new Set(visibleLocations.map((l) => l.name));
    for (const w of mapWarnings) {
      byId.set(w.warningId, hiddenByFilters({
        locations,
        coveredIds: lensCoverage({ warning: w, locations }).ids,
        drawnNames,
        ratingOf: getRatingForLocation,
        isRuledOut: isRuledOutLocation,
        isGated: (loc) => isGatedIn(activeStates, loc),
      }));
    }
    return byId;
  }, [mapWarningsApply, mapWarnings, locations, visibleLocations, getRatingForLocation, isRuledOutLocation, activeStates]);
  return { lensWarning, warnCoverage, warnApplies, warnCovered, warnHidden, warnHiddenById };
}

/** How far down the map is covered: the top-left group, or an open warning popover that reaches lower than it. */
function coveredTop(pane, chrome) {
  const popover = pane?.querySelector('.wf-warnpop');
  if (!popover || !chrome) return chrome?.offsetHeight;
  return Math.max(chrome.offsetHeight, popover.getBoundingClientRect().bottom - chrome.getBoundingClientRect().top);
}

/** The credit bar under a phone's peek sheet, while a warning shows. */
function footCredit(pane, isMobile) {
  return isMobile ? Number.parseFloat(pane?.style.getPropertyValue('--wf-credit-h')) || 0 : 0;
}

/** The camera's part of the lens's entry: {@code fitToWarningPlaces}. */
function useWarningFit({
  warnCoverage, warnApplies, selectedLoc, panelRegion, jumpFitOverride, visibleLocations, locations, tideBoundsRef,
  mapPaneRef, isMobile, placeSheetHeight, mountDoorNonce, setFitBoundsTarget,
}) {
  const warnFitNonce = useRef(0);
  /**
   * The camera, once, on entry and ONLY when no covered place is in view: the covered places the reader's filters
   * leave drawn (else every covered place), framed with the door variant's insets (the chrome group's height, and on a
   * phone the peek sheet's) and its zoom cap. Skipped when the open place is itself covered or a region panel or jump
   * holds the camera.
   */
  function fitToWarningPlaces(doorNonce) {
    const pool = warnFitPool({
      warnCoverage, warnApplies, selectedLoc, panelRegion, jumpFitOverride, visibleLocations, locations,
      bounds: tideBoundsRef.current,
    });
    if (!pool) {
      keepWarningPlaces(doorNonce);
      return;
    }
    const pane = mapPaneRef.current;
    const chrome = pane?.querySelector('[data-testid="wf-map-chrome-tl"]');
    const peek = isMobile ? pane?.querySelector('[data-testid="wf-map-peek"]') : null;
    warnFitNonce.current += 1;
    const mapBox = pane?.querySelector('.leaflet-container');
    const fit = warnFitFrame(
      // With a place open the phone's sheet covers more than the peek bar.
      pool, isMobile, coveredTop(pane, chrome),
      (peek?.offsetHeight ?? 0) + footCredit(pane, isMobile) + (isMobile && selectedLoc ? placeSheetHeight : 0),
      HOME_AND_PLACE_MAX_ZOOM,
    );
    const { points, ...frame } = isMobile
      ? fitWithinFrame(fit, { x: mapBox?.clientWidth, y: mapBox?.clientHeight }) : fit;
    const instant = doorNonce != null && doorNonce === mountDoorNonce;
    // A door's entry carries its nonce; a press has none, and is the reader's own move.
    const readerPick = doorNonce == null;
    setFitBoundsTarget({ points, key: fitBoundsKey('warn', warnFitNonce.current), ...frame, instant, readerPick });
  }
  /**
   * A warning door that keeps its places on screen has framed them as much as one that moves: drive times landing later
   * must not take the map off them.
   */
  function keepWarningPlaces(doorNonce) {
    if (doorNonce == null || !warnApplies) return;
    warnFitNonce.current += 1;
    setFitBoundsTarget({ keep: true, key: fitBoundsKey('warn', warnFitNonce.current) });
  }
  return fitToWarningPlaces;
}

/** The lens's entry: the window it needs, then the camera and the announcement. */
function useWarningEntry(lens, fitToWarningPlaces) {
  const {
    warnFilter, setWarnFilter, lensWarning, viewOpen, mapServed, mapEvents, activeEvIndex, activeMapEvent, planHandoff,
    locations, slotIndex, scoreIndex, followWindowRow, setTopicAnnounce, clearedForRowRef, pendingTopicAnnounceRef,
  } = lens;
  /** The entry is over: the window is where it will stay, so the camera frames the places and the lens is announced. */
  function finishWarnEntry(entry) {
    setWarnFilter((cur) => (cur && cur.warningId === entry.warningId ? { ...cur, pending: false } : cur));
    fitToWarningPlaces(entry.doorNonce);
    if (lensWarning) {
      const sentence = lensStripModel({ warning: lensWarning, regionId: entry.regionId, applies: true }).announcement;
      // An entry that stepped the window finishes in the commit whose row-change clear would wipe the sentence.
      if (clearedForRowRef.current !== (activeMapEvent?.id ?? null)) pendingTopicAnnounceRef.current = sentence;
      else setTopicAnnounce(sentence);
    }
  }
  // The entry: keep the window when the warning applies to it, else step to the first window it applies to (the very
  // test the warning row uses), WITHOUT `selectEvRow`'s light-type reset of the reader's star floor and toggles. A door
  // from Further ahead first waits for its own window to land. No window at all (a night-only warning) keeps the
  // window, and the strip says so.
  useEffect(() => {
    const entry = warnFilter;
    if (!entry?.pending || lensWarning == null || !viewOpen || mapEvents.length === 0) return;
    void (async () => {
      if (entry.targetId != null) {
        if (activeMapEvent?.id === entry.targetId) finishWarnEntry(entry);
        return;
      }
      if (entry.doorNonce != null && planHandoff?.nonce === entry.doorNonce && planHandoff.date) {
        const landed = findEvIndex(mapEvents, planHandoff.eventType, planHandoff.date);
        if (landed >= 0 && activeEvIndex !== landed) return;
      }
      const result = entryWindow({
        served: mapServed,
        warningId: entry.warningId,
        rows: mapEvents,
        activeIndex: activeEvIndex,
        locations,
        slotIndex,
        scoreIndex,
      });
      if (result.action === 'step' && followWindowRow(result.row)) {
        setWarnFilter({ ...entry, targetId: result.row.id });
        return;
      }
      finishWarnEntry(entry);
    })();
    // The lens, the window and the rows are the triggers; everything else is read at the moment it fires.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [warnFilter, lensWarning, viewOpen, mapEvents, activeEvIndex, activeMapEvent?.id]);
}

/** The reader's own ways in and out of the lens. Plain functions: each reads the render that made it. */
function warningLensActions({
  warnFilter, setWarnFilter, warnFocusRef, mapServed, setOpenWarningId, setTopicAnnounce, mapPaneRef,
}) {
  /** Turns the lens on from the popover: closes it and moves focus to the strip. */
  function pickOutWarning(warningId, regionId = null) {
    if (!mapServed.warnings.some((w) => w.warningId === warningId)) return;
    setOpenWarningId(null);
    warnFocusRef.current = true;
    setWarnFilter({ warningId, regionId: regionId ?? null, pending: true });
  }
  /**
   * The Where row's toggle (WG2): one press turns the lens on for the whole warning, the same press turns it off, and a
   * press on another warning's toggle replaces it. Unlike {@link pickOutWarning} it neither closes the popover nor
   * moves focus: the reader's finger stays on the toggle.
   */
  function toggleWarnLens(warningId) {
    if (warnFilter?.warningId === warningId) {
      warnFocusRef.current = false;
      setWarnFilter(null);
      setTopicAnnounce("Stopped picking out the warning's places.");
      return;
    }
    if (!mapServed.warnings.some((w) => w.warningId === warningId)) return;
    warnFocusRef.current = false;
    setWarnFilter({ warningId, regionId: null, pending: true });
  }
  /** Stops showing the warning's places (the strip's ✕, and Escape): focus stays in the pane when it was there. */
  function clearWarnLens() {
    if (mapPaneRef.current?.contains(document.activeElement)) mapPaneRef.current.focus({ preventScroll: true });
    warnFocusRef.current = false;
    setWarnFilter(null);
    setTopicAnnounce("Stopped picking out the warning's places.");
  }
  return { pickOutWarning, toggleWarnLens, clearWarnLens };
}

/**
 * The warning lens's lifetime, entry and actions. It ends when the map view closes (one Back closes the map and the
 * lens together) and when its warning leaves the polled list; a window step it does not apply to ends it in `MapView`,
 * and a door sets or clears it there. Call it below the facts, the window writers and the camera targets: its three
 * effects run in this order (lifetime, entry, strip focus) and keep the slot `MapView`'s own had.
 *
 * @param {object} lens the lens state and facts, the window on screen and its rows, the door, the roster, the writers
 *     for the window, the camera and the announcements, and the refs the camera fit reads
 * @returns {{pickOutWarning: function, toggleWarnLens: function, clearWarnLens: function}} the reader's actions
 */
export function useWarningLens(lens) {
  const { warnFilter, setWarnFilter, warnFocusRef, warnStripRef, lensWarning, viewOpen, mapServed } = lens;
  // ── The warning lens's lifetime (weather-warnings-plan.md section 16.6) ─────────────────────────────────────
  // It ends when the view closes (one Back closes the map and the lens together: the lens has no history entry of
  // its own), and when its warning leaves the polled list (an id that no longer resolves clears silently).
  useEffect(() => {
    if (warnFilter == null) return;
    // An id the answered list does not hold clears, an `enabled: false` answer included; before the first reply at all the
    // list is simply not here yet, and a door that arrived with the pane waits for it.
    if ((lensWarning == null && mapServed.answered === true) || !viewOpen) void (async () => { setWarnFilter(null); })();
  }, [warnFilter, lensWarning, viewOpen, mapServed.answered, setWarnFilter]);
  const fitToWarningPlaces = useWarningFit(lens);
  useWarningEntry(lens, fitToWarningPlaces);
  useEffect(() => {
    if (!warnFocusRef.current || !warnStripRef.current) return;
    warnFocusRef.current = false;
    warnStripRef.current.focus({ preventScroll: true });
  });
  return warningLensActions(lens);
}
