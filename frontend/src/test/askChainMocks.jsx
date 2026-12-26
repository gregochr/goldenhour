/**
 * The harness of the real-chain Ask suites (AskMapLinkage, AskPeekChain, AskPeekPlanChain) and of WindowFirstMapPaneSelection: only Leaflet, the heat
 * canvas and the network are replaced. Import it FIRST, before anything that imports `askApi` or the Map pane.
 */
import './mapViewQuietMocks.jsx';
import React from 'react';
import { vi } from 'vitest';

const kit = vi.hoisted(() => ({
  /** The knobs: the phone flag, the real sheet, the briefing the pane reads and the map in use. */
  chain: { isMobile: false, realSheet: false, briefing: null, map: null },
}));

export const chain = kit.chain;

vi.mock('leaflet', () => {
  const icon = () => ({});
  const divIcon = (options) => ({ options });
  const point = (x, y) => ({ x, y });
  // A REAL implementation, not a no-op stub — this is the exact fix under test
  // (`MapLabels.jsx`'s `setRootRef`), so a stubbed-away no-op would make the fix invisible to this
  // file regardless of whether it is actually present in the source, which defeats the point of a
  // real-mount-chain test.
  //
  // ⚠️ The event list is copied VERBATIM from Leaflet's own source
  // (`node_modules/leaflet/dist/leaflet-src.js`'s `disableClickPropagation`) — deliberately NOT
  // `click`. Leaflet's own map-level 'click' is a SYNTHETIC event, fired only from inside
  // `Map._handleDOMEvent` after that method's own `_isClickDisabled(el)` walk finds no ancestor
  // carrying the `_leaflet_disable_click` flag — never a raw pass-through of the native DOM 'click',
  // and never something `stopPropagation()` on a native `click` listener could intercept (Leaflet's
  // own real code never attaches one). `disableClickPropagation` therefore does two DISTINCT things,
  // both required here: it stops the native `mousedown`/`touchstart`/`dblclick`/`contextmenu` from
  // bubbling (real `stopPropagation`, below), AND it sets `_leaflet_disable_click` on the element so
  // a later native 'click' — which is deliberately left alone and keeps bubbling all the way to
  // React's own delegation, since that is what a plain HTML `<button>`'s own `onClick` depends on —
  // can still be recognised and skipped by whatever plays `Map._handleDOMEvent`'s part (the
  // `react-leaflet` mock's own `useMapEvents`, below, which walks the SAME flag on its 'click'
  // entries). An earlier cut of this mock added `click` to `STOPPED_EVENTS` "for safety" and broke
  // the chip's OWN onClick as a result — the DOM has no way to stop an event for one listener
  // (Leaflet's container-level one) while letting it reach another (React's) once
  // `stopPropagation()` has been called on it; a SECOND earlier cut set the flag but never checked
  // it anywhere, which left the map's mocked background-click handler firing unconditionally and
  // wiping the very selection the chip's click had just set — the mock itself reproducing the bug
  // this file exists to catch, rather than proving the fix.
  const STOPPED_EVENTS = ['mousedown', 'touchstart', 'dblclick', 'contextmenu'];
  const DomEvent = {
    disableClickPropagation: (el) => {
      for (const type of STOPPED_EVENTS) el.addEventListener(type, (e) => e.stopPropagation());
      el._leaflet_disable_click = true;
    },
    disableScrollPropagation: () => {},
  };
  const DomUtil = { setPosition: () => {} };
  const latLngBounds = (points) => ({ points });
  const L = {
    icon, divIcon, point, DomEvent, DomUtil, latLngBounds,
  };
  return { default: L, ...L };
});
vi.mock('leaflet/dist/leaflet.css', () => ({}));

/*
 * (Why the map is built this way, from `WindowFirstMapPaneSelection`.) A Leaflet map stubbed to what the WHOLE tab-mode chain touches — `MapLabels`' own projection/
 * pane needs (`MapLabels.test.jsx`'s `makeFullMap`) plus `MapCallout`'s (`panInside`) plus
 * `MapView`'s own helper controllers (`fitBounds`/`flyTo`/`invalidateSize`/`once`/`eachLayer`). One
 * object, because `useMap()` is mocked to return the SAME instance to every consumer, exactly as
 * react-leaflet's real context does within one `MapContainer`.
 *
 * <p>⚠️ `container` is DELIBERATELY its own node, NOT RTL's own render root (`render(ui,
 * { container })`'s target) — the opposite of what an earlier cut of this file did, and reverted
 * for a proven reason. That earlier cut reused RTL's render root as `fakeMap.container` on the
 * theory that `createPane`'s `container.appendChild(el)` needed a node React itself had rendered
 * into for the portalled chip's own `onClick` to fire — mirroring `MapLabels.test.jsx`'s own
 * `makeMap()`/`makeFullMap()` (`wrap`+`container`, always two SEPARATE nodes) reads as though it
 * would break the exact thing this file exists to prove. It does not, and reusing the RTL root
 * broke something else instead: `MapLabels`' `useState(() => map.createPane(...))` initialiser
 * calls `container.appendChild` DURING THE RENDER PHASE — before React's own first commit for the
 * whole tree — and when `container` was RTL's own render root, React's reconciler (which fully
 * owns and reconciles that SPECIFIC node's children, unlike an ordinary host descendant) removed
 * the manually-appended pane on a LATER commit. Proven empirically, not hypothetically: a chip
 * that rendered and was clickable on the FIRST paint of one test in this file became silently
 * unfindable on the SECOND `it()` in the same run (a real `MutationObserver` traced the exact
 * removal to `container.removeChild(pane)`, moments after `MapLabels`' own `setFrame` triggered a
 * second render) — a regression THIS mock produced, not one the fix under test could ever cause.
 *
 * <p>The portalled chip's own `onClick` does not need `pane` to be a DOM descendant of RTL's render
 * root at all: `react-dom`'s `HostPortal` commit (`case 4` in the work-loop's `completeWork`, this
 * version's `react-dom-client.development.js`) calls `listenToAllSupportedEvents` on the PORTAL's
 * OWN target container the first time it mounts — i.e. on `pane` itself — precisely so a portal
 * needs no DOM-ancestry relationship with the app's root for React's delegated events to reach it.
 * `screen`, bound to `document.body`, likewise finds anything connected there regardless of which
 * branch it hangs off. What DOES need to be a real DOM ancestor of `pane` is `fakeMap.container`
 * itself — `useMapEvents`' mock below attaches a NATIVE `addEventListener` directly to it, and
 * native bubbling (unlike React's own tree-based portal bubbling) follows real DOM ancestry only —
 * satisfied here since `createPane` appends `pane` straight into it, regardless of where in the
 * document `container` sits.
 */
/**
 * A fresh fake map, which the react-leaflet mock then serves. `attribution` adds Leaflet's attribution control in its
 * corner, as `AttributionToggle` finds it (C2).
 */
function makeMap(withAttribution) {
  const handlers = new Map();
  const container = document.createElement('div');
  document.body.appendChild(container);
  Object.defineProperty(container, 'offsetWidth', { value: 800, configurable: true });
  const panes = {};
  const extra = {};
  if (withAttribution) {
    const corner = document.createElement('div');
    corner.className = 'leaflet-bottom leaflet-right';
    const attribution = document.createElement('div');
    attribution.className = 'leaflet-control-attribution leaflet-control';
    corner.appendChild(attribution);
    container.appendChild(corner);
    Object.assign(extra, { attribution, corner, attributionControl: { getContainer: () => attribution } });
  }
  return {
    ...extra,
    flyToBoundsCalls: [],
    flyToCalls: [],
    zoom: 9,
    container,
    getZoom() { return this.zoom; },
    getSize: () => ({ x: 800, y: 500 }),
    getContainer: () => container,
    getCenter: () => ({ lat: 55, lng: -2 }),
    getBounds: () => ({ contains: () => true }),
    latLngToContainerPoint: ([lat, lng]) => ({ x: (lng + 3) * 100, y: (56 - lat) * 100 }),
    containerPointToLayerPoint: (p) => ({ x: -40 + p[0], y: -25 + p[1] }),
    project: ([lat, lng]) => ({ add: ([dx, dy]) => ({ lat: lat + dy, lng: lng + dx }) }),
    unproject: (p) => p,
    createPane: (name) => {
      const el = document.createElement('div');
      panes[name] = el;
      container.appendChild(el);
      return el;
    },
    getPane: (name) => panes[name] || null,
    on(events, fn) { for (const e of events.split(' ')) handlers.set(e, [...(handlers.get(e) || []), fn]); },
    off(events, fn) {
      for (const e of events.split(' ')) handlers.set(e, (handlers.get(e) || []).filter((h) => h !== fn));
    },
    once: () => {},
    eachLayer: () => {},
    fitBounds: () => {},
    setView: () => {},
    invalidateSize: () => {},
    panInside: () => {},
    flyToBounds(bounds, options) { this.flyToBoundsCalls.push([bounds, options]); },
    flyTo(latlng, zoom) { this.flyToCalls.push([latlng, zoom]); },
  };
}

vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }) => <div>{children}</div>,
  TileLayer: () => null,
  Popup: ({ children }) => <div>{children}</div>,
  Polyline: () => null,
  // ⚠️ REAL native `addEventListener`s on `fakeMap.container` — not a no-op stub — because this is
  // the exact mechanism the regression this file exists to catch lived in: a plain HTML chip button
  // is a genuine DOM descendant of `fakeMap.container` (via `MapLabels`' own `createPane`, which
  // appends the pane element to the container below), so a REAL click on it genuinely bubbles here,
  // exactly as it bubbles into Leaflet's own container listener in the browser. A no-op mock (this
  // file's first cut) let a since-fixed regression pass silently, because nothing ever exercised
  // the bubble path the bug lived on. Re-subscribes every render (no dependency array) — the same
  // "always the freshest closure" behaviour react-leaflet's real `useMapEvents` gives its caller,
  // and MapView's own handlers here are fresh inline closures every render.
  //
  // ⚠️ The 'click' entry ALSO has to reproduce `Map._isClickDisabled`/`_handleDOMEvent` (leaflet-
  // src.js), not just re-dispatch the raw DOM event. `disableClickPropagation` (the `leaflet` mock
  // above) never stops the native 'click' from bubbling at all — Leaflet's own map only fires its
  // synthetic `click` for listeners AFTER walking from `e.target` up to its container checking for
  // `_leaflet_disable_click`, and bailing out if any element on that path carries it. A bare
  // `addEventListener('click', handler)`, with no such walk, would still fire the background-click
  // handler on every click reaching the container — reintroducing exactly the bug this file exists
  // to catch, but as a mock artefact rather than a real one. Every OTHER event type here (mousedown
  // included — the close-ordering snapshot in `MapViewSelectionOrdering.test.jsx` fires it directly
  // and needs no such gate) is dispatched as-is, since `disableClickPropagation` genuinely stops
  // THOSE from bubbling this far via real `stopPropagation()`.
  useMapEvents: (handlers) => {
    React.useEffect(() => {
      const target = kit.chain.map.container;
      const entries = Object.entries(handlers || {}).map(([eventName, handler]) => {
        if (eventName !== 'click') return [eventName, handler];
        const gated = (e) => {
          let el = e.target;
          while (el && el !== target) {
            if (el._leaflet_disable_click) return;
            el = el.parentNode;
          }
          handler(e);
        };
        return [eventName, gated];
      });
      for (const [eventName, handler] of entries) target.addEventListener(eventName, handler);
      return () => {
        for (const [eventName, handler] of entries) target.removeEventListener(eventName, handler);
      };
    });
    return kit.chain.map;
  },
  useMap: () => kit.chain.map,
}));

/** Makes the map a test drives, and hands it to the react-leaflet mock. */
export function newFakeMap({ attribution = false } = {}) {
  kit.chain.map = makeMap(attribution);
  return kit.chain.map;
}

vi.mock('../components/MapHeatLayer.jsx', () => ({
  default: ({ dim }) => <div data-testid="map-heat-layer" data-dim={dim} />,
}));
// `realSheet` mounts the real, modal `BottomSheet` (the tablet's Ask sheet holds the camera); otherwise a passthrough.
vi.mock('../components/BottomSheet.jsx', async (importOriginal) => {
  const { default: Sheet } = await importOriginal();
  return { default: (props) => (kit.chain.realSheet ? <Sheet {...props} /> : <div>{props.children}</div>) };
});
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ role: 'PRO_USER' }) }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => kit.chain.isMobile }));
vi.mock('../api/askApi.js', async (importOriginal) => ({
  ...(await importOriginal()),
  getReady: vi.fn(),
  ask: vi.fn(),
  getAskSettings: vi.fn(),
}));
vi.mock('../context/WindowFirstBriefingContext.jsx', () => ({
  useWindowFirstBriefing: () => kit.chain.briefing,
}));

/** Gives every element the size the chip layout measures; returns the undo. */
export function withMeasuredLayout(width, height) {
  const w = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
  const h = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get: () => width });
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => height });
  return () => {
    if (w) Object.defineProperty(HTMLElement.prototype, 'offsetWidth', w);
    else delete HTMLElement.prototype.offsetWidth;
    if (h) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', h);
    else delete HTMLElement.prototype.offsetHeight;
  };
}
