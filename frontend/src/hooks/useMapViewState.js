import {
  useCallback, useLayoutEffect, useRef, useState,
} from 'react';
import { THIS_WEEK_HEADING_ID } from '../utils/screenSections.js';

/**
 * The map view's state in `WindowFirstShell` (`shell-app-split-plan.md` W7a): whether the view is open, the pane's
 * route and note, the three refs focus is placed with, the render-phase release of a view whose pane was withdrawn,
 * the two layout effects that keep {@code mapOpenRef} current and return focus when the view closes, and the screen's
 * two focus targets. Called by the shell at the slot the state block held, so the render-phase release is still the
 * first adjustment and the two layout effects are still the shell's first two, ahead of Operations' focus effect.
 *
 * @param {object} inputs
 * @param {boolean} inputs.hasMapPane whether the shell was handed a map pane
 * @param {boolean} inputs.operationsShown whether Operations is showing (it covers the view)
 * @returns {{mapView: ?{loadTime: boolean, from: ?Element}, setMapView: function, mapMounted: boolean,
 *   mapRoute: ?{date: string, eventType: string, locationId: ?number}, setMapRoute: function, mapNote: ?string,
 *   setMapNote: function, mapOpen: boolean, mapOpenRef: {current: boolean}, mapFromRef: {current: ?Element},
 *   mapFocusReturnRef: {current: string}, mapTitleRef: {current: ?Element}, screenHeadingNode: function,
 *   screenFocusNode: function}} the state, its setters, the refs and the two focus targets
 */
export default function useMapViewState({ hasMapPane, operationsShown }) {
  /**
   * The map VIEW (`docs/engineering/one-screen-plan.md` D1, D2, D3): {@code null} while closed, otherwise
   * {@code {loadTime}}, where {@code loadTime} says the open came from the page's own address
   * rather than a press (its Back layer is then activation-gated, so the first gesture pushes the
   * entry). A view that is open while the shell has no map pane is let go during render, below.
   */
  const [mapView, setMapView] = useState(null);
  /** Latched the first time the view opens: the pane mounts then, visible from its first commit (D10). */
  const [mapMounted, setMapMounted] = useState(false);
  /** The pane's current `{date, eventType, locationId}`, published through `MapScreenContext`; the layer's url. */
  const [mapRoute, setMapRoute] = useState(null);
  /** A one-line note under the view's header (a load-time window that has passed), or null. */
  const [mapNote, setMapNote] = useState(null);
  /** The element focus returns to when the view closes (a card, a button), kept out of state: nothing renders it. */
  const mapFromRef = useRef(null);
  /** 'skip' when the closer places focus itself (a route into a sheet on the screen); otherwise 'restore'. */
  const mapFocusReturnRef = useRef('restore');
  /** The view's title: initial focus on open, and the focus fallback for every surface that names the map. */
  const mapTitleRef = useRef(null);
  /** Whether the map view is showing. A view left open when its pane is withdrawn (an aurora alert clearing) goes. */
  const mapOpen = mapView != null && hasMapPane && !operationsShown;
  if (mapView != null && (!hasMapPane || operationsShown)) setMapView(null);
  if (mapOpen && !mapMounted) setMapMounted(true);
  /** Whether the map view is open, readable from a callback that was made on an earlier render. */
  const mapOpenRef = useRef(false);
  // A layout effect, so a close's own layout effect (below) and any cleanup that runs after it read the new value.
  useLayoutEffect(() => { mapOpenRef.current = mapOpen; });
  /**
   * The screen's focus target, for every focus fallback: the map view's title while the view is open, otherwise This
   * week's heading (which carries {@code tabIndex=-1}). Read from the DOM and a ref, because it runs in a close's own
   * cleanup, before a ref would have caught up.
   */
  const screenHeadingNode = useCallback(() => document.getElementById(THIS_WEEK_HEADING_ID), []);
  const screenFocusNode = useCallback(() => {
    const title = mapTitleRef.current;
    // Only a title that is still on screen: a view that is closing has `hidden` set in the same commit.
    const titleShown = mapOpenRef.current && title?.isConnected && !title.closest('[hidden]');
    return titleShown ? title : screenHeadingNode();
  }, [screenHeadingNode]);
  /**
   * Focus, when the view closes: back to the element that opened it if it is still on screen, otherwise the screen's
   * target. A layout effect, so it runs in the commit that removes `inert` and sets `hidden`, before anything paints.
   */
  const mapWasOpen = useRef(false);
  useLayoutEffect(() => {
    if (mapWasOpen.current && !mapOpen) {
      const mode = mapFocusReturnRef.current;
      mapFocusReturnRef.current = 'restore';
      if (mode !== 'skip') {
        // A door whose control is re-rendered while the view is open hands a lookup instead of an element.
        const from = typeof mapFromRef.current === 'function' ? mapFromRef.current() : mapFromRef.current;
        const usable = from?.isConnected && !from.closest('[inert]') && !from.closest('[hidden]');
        // This week's heading, never the view's own (now hidden) title: this runs in the commit that hides it.
        (usable ? from : screenHeadingNode())?.focus({ preventScroll: true });
        // Ask's dock stays under the place panel's cover for this commit, so its pressed control is inert here and not
        // for long: give focus back a frame later, unless the reader has moved it on from the heading.
        if (!usable && from?.isConnected && !from.closest('[hidden]')) {
          requestAnimationFrame(() => {
            if (document.activeElement === screenHeadingNode() && from.isConnected && !from.closest('[inert]')) {
              from.focus({ preventScroll: true });
            }
          });
        }
      }
      mapFromRef.current = null;
    }
    mapWasOpen.current = mapOpen;
  }, [mapOpen, screenHeadingNode]);
  return {
    mapView,
    setMapView,
    mapMounted,
    mapRoute,
    setMapRoute,
    mapNote,
    setMapNote,
    mapOpen,
    mapOpenRef,
    mapFromRef,
    mapFocusReturnRef,
    mapTitleRef,
    screenHeadingNode,
    screenFocusNode,
  };
}
