import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';

/**
 * The map's one selected place, and what remembers how it was chosen. Called where `MapView`'s selection state always
 * was, early, because the camera, the reach facts and the doors read it.
 */
export function useMapSelectionState() {
  const [selectedLocationName, setSelectedLocationName] = useState(null);
  /** The element that opened the stacked panel (a pick card in the dock), so Back to Ask can return focus to it. */
  const placeOpenerRef = useRef(null);
  /** The place a Pick ‹ › step is moving to: the window-follow effect reads it as a fresh choice, not a stale one. */
  const stepPlaceRef = useRef(null);
  return {
    selectedLocationName, setSelectedLocationName, placeOpenerRef, stepPlaceRef,
  };
}

/**
 * What selects and deselects a place, and where focus goes then. A plain function, not a hook: `MapView` calls it
 * below its early return. Everything it hands back is new on every render, as these were inside the component.
 * `selectionFocusTarget` stays in `MapView` (`MapLabelsBigSeas.test.jsx` reads its selector there).
 */
export function mapSelectionActions({
  setTappedMark, tappedOverAskNonceRef, lastAskNonceRef, selectedLocationName, setSelectedLocationName,
  placeOpenerRef, mapPaneRef, placeSlot, setOpenMapMenu, selectionFocusTarget,
}) {
  /**
   * A chip click (map-tab-v2-plan.md §3 P8) — wired to the EXACT SAME path a marker click already
   * takes on this tab, never a new one: {@code setSelectedLocationName} plus, on desktop, revealing
   * that marker if it is currently folded into a cluster bubble.
   *
   * <p>⚠️ Through P8 this also opened the marker's own Leaflet popup. P9 replaces the popup with
   * the anchored callout on this tab (map-tab-v2-plan.md §3 P9 — "the tab stops mounting Leaflet
   * `Popup`/`BottomSheet` for markers"), so there is no popup left to open here.
   *
   * <p>⚠️ It also used to call {@code zoomToShowLayer} on the clicked marker, to pan or zoom to a
   * target that was off-screen or folded into a cluster bubble. Clustering is gone, so that is gone
   * with it — and good riddance: {@code disableClusteringAtZoom} was 13, so below street level
   * EVERY marker was clustered and every chip click jumped the camera, to reveal a marker the tab
   * does not even paint. It was never a ring-anchoring prerequisite either, whatever the comment
   * here used to claim: {@code MapCallout} anchors off the location's own coordinates
   * ({@code latLngToContainerPoint}), never a marker ref. Selecting now selects, and the camera
   * stays where the reader put it. Both callers (`MapLabels`' chips) only offer
   * in-view locations anyway, so there is nothing off-screen left to chase.
   *
   * <p>A plain function, like {@code selectEvRow} (`hooks/useMapWindow.js`) — NOT {@code useCallback}, which would be
   * a hook called after `MapView`'s own conditional early return and so break the Rules of
   * Hooks.
   *
   * <p>It also notes which Ask choice the tap came after, so a choice still waiting for its row leaves this
   * place open (see `followAskChoice`, `useMapAsk.js`).
   */
  function selectMapLocation(name) {
    setTappedMark((n) => n + 1);
    tappedOverAskNonceRef.current = lastAskNonceRef.current;
    setSelectedLocationName(name);
  }

  /**
   * The callout's ✕: close it and keep focus somewhere the pane's Escape rule can still hear. The ✕ unmounts
   * with the callout, which would drop focus to {@code <body>} — and this pane's `onKeyDown` fires only
   * while focus is inside it (the defect this tab has had five times). So focus goes to the chip or pin that
   * is ringed as the selection (it carries `data-selected`; the answer's own cards carry it too, hence the
   * narrower selector), else to the pane's own node ({@code tabIndex -1},
   * a programmatic-only target). Before the state clears, while the ✕ still holds focus; harmless when the
   * ✕ was not the focused control.
   */
  function closeCallout() {
    placeOpenerRef.current = null;
    clearSelectionKeepingFocus();
  }

  /**
   * Focus to the selected marker, then the selection goes. A chip drawn only for being selected leaves with it, a
   * label paint later, taking the focus to the page's body: the pane takes it back, so Escape still works.
   */
  function clearSelectionKeepingFocus() {
    returnFocusToSelection();
    setSelectedLocationName(null);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (document.activeElement === document.body) mapPaneRef.current?.focus({ preventScroll: true });
    }));
  }

  /**
   * "‹ Back to Ask" (and Escape, and `/` and the masthead field) on a panel stacked over Ask: clears the selection the
   * way the ✕ does, so the ring goes and the map does not move, and Ask shows. Focus goes where the reader came from: the
   * pick card that opened the panel, else the marker that did, else Ask's scroller. The clear is flushed first, so the
   * Ask body is no longer inert when focus is put back into it (a node under `inert` takes none).
   */
  function backToAsk() {
    // The opener only counts for the place it opened: a pick card that opened another place is not where this one came from.
    const held = placeOpenerRef.current;
    const opener = held?.place === selectedLocationName ? held.opener : null;
    placeOpenerRef.current = null;
    const marker = selectionFocusTarget();
    flushSync(() => setSelectedLocationName(null));
    const dockScroller = placeSlot?.node?.parentElement?.querySelector('[data-testid="ask-dock-scroller"]') ?? null;
    const target = [opener, marker, dockScroller].find((el) => el instanceof HTMLElement && el.isConnected
      && !el.closest('[inert]'));
    target?.focus({ preventScroll: true });
  }

  /**
   * Moves focus to the visible selected chip, label or pin, else the pane's own node. Shared by the callout's ✕ and
   * by Escape, so both leave focus on the marker the panel was about (map-place-panel-plan.md section 6 #11).
   */
  function returnFocusToSelection() {
    const origin = selectionFocusTarget();
    const target = origin ?? mapPaneRef.current;
    target?.focus({ preventScroll: true });
  }

  /**
   * A peek button (or the phone pill override) was pressed — the ONE toggle rule both routes share
   * (map-mobile-sheet-plan.md §3 M2 task 4). Pressing the ACTIVE section's own button collapses it;
   * pressing a different one switches without collapsing (README rule 2).
   *
   * <p>⚠️ **Clears the selection FIRST** (§5 D-7's reverse-order clause, task 8) — the callout and
   * an open sheet must never coexist on the phone in EITHER order: every callout-opening route is a
   * map tap, which `SheetDismissOnMapTouch` already collapses the sheet for, and this is the
   * reverse route — growing the sheet while a callout is up would otherwise place a card for the
   * RESTING sheet underneath an open one a beat later. Harmless to call with nothing selected.
   */
  function handlePeekPress(section) {
    setSelectedLocationName(null);
    setOpenMapMenu((cur) => (cur === `peek:${section}` ? null : `peek:${section}`));
  }

  return {
    selectMapLocation, closeCallout, clearSelectionKeepingFocus, backToAsk, handlePeekPress,
  };
}
