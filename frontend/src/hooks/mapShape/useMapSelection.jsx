import { flushSync } from 'react-dom';

/** Prototype: lifted from MapView by the shape codemod. */
export function useMapSelection({
  lastAskNonce, mapPaneRef, placeOpenerRef, placeSlot, props, scopeOut, selectedLocationName,
  setSelectedLocationName, tappedOverAskNonce,
}) {
  const { locations } = props;
  const { setTappedMark } = scopeOut;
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
   * <p>A plain function, like {@code selectEvRow} above — NOT {@code useCallback}, which would be
   * a hook called after this component's own conditional early return a few screens up and so
   * break the Rules of Hooks.
   *
   * <p>It also notes which Ask choice the tap came after, so a choice still waiting for its row leaves this
   * place open (see the window-follow effect).
   */
  function selectMapLocation(name) {
    setTappedMark((n) => n + 1);
    tappedOverAskNonce.current = lastAskNonce.current;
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

  /** The visible selected chip, label or badges alone, or null. */
  function selectionFocusTarget() {
    // Only a VISIBLE match: a label the placer has hidden (`display: none`, or still off-screen
    // measuring) is not focusable, and focusing it would drop focus to <body>.
    const origin = [...(mapPaneRef.current?.querySelectorAll(
      '[data-testid="map-label-chip"][data-selected="true"], [data-testid="map-label-stood"][data-selected="true"], [data-testid="map-topic-alone"][data-selected="true"]',
    ) ?? [])].find((el) => el.style.display !== 'none' && el.style.visibility !== 'hidden');
    return origin instanceof HTMLElement && origin.isConnected ? origin : null;
  }

  /**
   * The name a pick's place is selected under: the location with the pick's id (the name `MapCallout` and
   * every chip key on), else the pick's own name. A plain function over `locations`, read at run time.
   */
  function askPlaceName(locationId, fallbackName) {
    const loc = locationId != null ? locations.find((l) => l.id === locationId) : null;
    return loc?.name ?? fallbackName ?? null;
  }

  return { askPlaceName, backToAsk, clearSelectionKeepingFocus, closeCallout, selectMapLocation };
}