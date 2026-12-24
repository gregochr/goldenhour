import { useEffect, useRef } from 'react';
import { fitWithinFrame, warnFitFrame, warnFitPool } from '../../utils/mapDoorPlans.js';
import { HOME_AND_PLACE_MAX_ZOOM } from '../../components/map/camera/cameraGeometry.js';
import { fitBoundsKey } from '../../utils/fitBoundsKey.js';
import { entryWindow, lensStripModel } from '../../utils/warningLens.js';
import { findEvIndex } from '../../utils/mapEvents.js';

/** Prototype: lifted from MapView by the shape codemod. */
export function useWarningLens({
  bounds_Out, clearedForRow, dialogsOut, eventsOut, isMobile, mapPaneRef, menusOut, pendingTopicAnnounce,
  placeSheetHeight, props, ratingsOut, rowWritersOut, scopeOut, setTopicAnnounce, viewOpen, warningsOut,
}) {
  const { activeEvIndex, activeMapEvent, mapEvents } = eventsOut;
  const { followWindowRow } = rowWritersOut;
  const { jumpFitOverride, mountDoorNonce, setFitBoundsTarget } = scopeOut;
  const { lensWarning, mapServed, warnApplies, warnCoverage } = warningsOut;
  const { locations, planHandoff, scoreIndex, slotIndex } = props;
  const { panelRegion } = dialogsOut;
  const { selectedLoc, visibleLocations } = ratingsOut;
  const { setOpenWarningId, setWarnFilter, warnFilter, warnFocusRef, warnStripRef } = menusOut;
  const { tideBoundsRef } = bounds_Out;
  // ── The warning lens's lifetime (weather-warnings-plan.md section 16.6) ─────────────────────────────────────
  // It ends when the view closes (one Back closes the map and the lens together: the lens has no history entry of
  // its own), and when its warning leaves the polled list (an id that no longer resolves clears silently).
  useEffect(() => {
    if (warnFilter == null) return;
    // An id the answered list does not hold clears, an `enabled: false` answer included; before the first reply at all the
    // list is simply not here yet, and a door that arrived with the pane waits for it.
    if ((lensWarning == null && mapServed.answered === true) || !viewOpen) void (async () => { setWarnFilter(null); })();
  }, [warnFilter, lensWarning, viewOpen, mapServed.answered]);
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
    if (!pool) return;
    const pane = mapPaneRef.current;
    const chrome = pane?.querySelector('[data-testid="wf-map-chrome-tl"]');
    const peek = isMobile ? pane?.querySelector('[data-testid="wf-map-peek"]') : null;
    warnFitNonce.current += 1;
    const mapBox = pane?.querySelector('.leaflet-container');
    const fit = warnFitFrame(
      // With a place open the phone's sheet covers more than the peek bar.
      pool, isMobile, chrome?.offsetHeight,
      (peek?.offsetHeight ?? 0) + (isMobile && selectedLoc ? placeSheetHeight : 0), HOME_AND_PLACE_MAX_ZOOM,
    );
    const { points, ...frame } = isMobile
      ? fitWithinFrame(fit, { x: mapBox?.clientWidth, y: mapBox?.clientHeight }) : fit;
    const instant = doorNonce != null && doorNonce === mountDoorNonce;
    // A door's entry carries its nonce; a press has none, and is the reader's own move.
    const readerPick = doorNonce == null;
    setFitBoundsTarget({ points, key: fitBoundsKey('warn', warnFitNonce.current), ...frame, instant, readerPick });
  }
  /** The entry is over: the window is where it will stay, so the camera frames the places and the lens is announced. */
  function finishWarnEntry(entry) {
    setWarnFilter((cur) => (cur && cur.warningId === entry.warningId ? { ...cur, pending: false } : cur));
    fitToWarningPlaces(entry.doorNonce);
    if (lensWarning) {
      const sentence = lensStripModel({ warning: lensWarning, regionId: entry.regionId, applies: true }).announcement;
      // An entry that stepped the window finishes in the commit whose row-change clear would wipe the sentence.
      if (clearedForRow.current !== (activeMapEvent?.id ?? null)) pendingTopicAnnounce.current = sentence;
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
  /** Turns the lens on from the Map's own warning row: closes the open row and moves focus to the strip. */
  function pickOutWarning(warningId, regionId = null) {
    if (!mapServed.warnings.some((w) => w.warningId === warningId)) return;
    setOpenWarningId(null);
    warnFocusRef.current = true;
    setWarnFilter({ warningId, regionId: regionId ?? null, pending: true });
  }
  /**
   * The Where row's toggle (WG2): one press turns the lens on for the whole warning, the same press turns it off, and a
   * press on another warning's toggle replaces it. Unlike {@link pickOutWarning} it neither collapses the open row nor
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
  useEffect(() => {
    if (!warnFocusRef.current || !warnStripRef.current) return;
    warnFocusRef.current = false;
    warnStripRef.current.focus({ preventScroll: true });
  });

  return { clearWarnLens, pickOutWarning, toggleWarnLens };
}