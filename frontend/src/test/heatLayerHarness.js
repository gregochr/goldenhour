/**
 * Fixtures shared by the Leaflet heat host's suites: the fake map, a manual animation-frame queue and a recording 2d
 * context.
 */
/**
 * A Leaflet map stubbed down to what this layer touches, with a settable zoom.
 *
 * <p>⚠️ `offsetWidth` is defined explicitly because jsdom answers 0 for every element, and the
 * layer reads it to tell "the shell has hidden my panel" from "the map is small" — Leaflet's own
 * `getSize()` cannot, since it returns a cached box. Without the stub nothing here would ever paint.
 */
export function makeMap({ zoom = 9, size = { x: 800, y: 500 }, panes = null, onScreen = true } = {}) {
  const built = panes || {};
  const handlers = new Map();
  const container = document.createElement('div');
  Object.defineProperty(container, 'offsetWidth', { value: onScreen ? size.x : 0, configurable: true });
  document.body.appendChild(container);
  return {
    zoom,
    handlers,
    getZoom() { return this.zoom; },
    // The settle dedupes on the VIEW, so a map that cannot answer where it is settles once and then
    // never again — which is what these tests would otherwise be asserting.
    centre: { lat: 55, lng: -2 },
    getCenter() { return this.centre; },
    getSize: () => size,
    getContainer: () => container,
    // P4's land clip reads this for `clipDx`/`clipDy`. A fixed origin is a safe default for every
    // test that does not care about it; the land-clip describe block below overrides it per test
    // to assert the translation is actually threaded through.
    getPixelBounds: () => ({ min: { x: 0, y: 0 } }),
    // P8's reach rings read this for the home marker's screen position. Deterministic and
    // distinguishable from a raw lat/lng pair (unlike an identity stub), so a test can assert
    // exactly which point the rings were centred on.
    latLngToContainerPoint: ([lat, lng]) => ({ x: (lng + 3) * 10, y: (56 - lat) * 10 }),
    getPane: (name) => built[name] || null,
    createPane: (name) => {
      const el = document.createElement('div');
      built[name] = el;
      return el;
    },
    // Echoes its argument, so an assertion on the result can actually SEE which container point was
    // asked for. A stub returning a constant passes for `([0, 0])`, `([50, 50])` and `()` alike —
    // and the container ORIGIN is the entire rule under test.
    containerPointToLayerPoint(p) { return { x: p[0] - this.panePos.x, y: p[1] - this.panePos.y }; },
    // P4b: a SELF-CONSISTENT projection, so the gesture rule's round trip is real:
    //   layer = project(latlng) - origin;  container = layer + panePos.
    // A drag moves `panePos` (the corner's layer point is unchanged); a pinch or fly frame moves
    // `origin` (it is not). `project` scales with 2^(zoom - 9).
    panePos: { x: 40, y: 25 },
    origin: { x: 0, y: 0 },
    containerPointToLatLng(p) {
      const k = 10 * 2 ** (this.zoom - 9);
      const px = { x: p[0] - this.panePos.x + this.origin.x, y: p[1] - this.panePos.y + this.origin.y };
      return { lat: 56 - px.y / k, lng: px.x / k - 3 };
    },
    latLngToLayerPoint(ll) {
      const k = 10 * 2 ** (this.zoom - 9);
      return { x: (ll.lng + 3) * k - this.origin.x, y: (56 - ll.lat) * k - this.origin.y };
    },
    on(events, fn) { for (const e of events.split(' ')) handlers.set(e, [...(handlers.get(e) || []), fn]); },
    off(events, fn) {
      for (const e of events.split(' ')) {
        handlers.set(e, (handlers.get(e) || []).filter((h) => h !== fn));
      }
    },
    fire(event) { for (const fn of handlers.get(event) || []) fn(); },
    panes: built,
  };
}

/**
 * Replaces the frame functions with a queue the test drains, so "one paint per frame" can be counted.
 *
 * @returns {{pending: Function, run: Function, cancelled: Array<number>, restore: Function}} the queue
 */
export function installFrameQueue() {
  const original = [global.requestAnimationFrame, global.cancelAnimationFrame];
  const booked = new Map();
  const cancelled = [];
  let nextId = 0;
  global.requestAnimationFrame = (callback) => {
    nextId += 1;
    booked.set(nextId, callback);
    return nextId;
  };
  global.cancelAnimationFrame = (id) => {
    cancelled.push(id);
    booked.delete(id);
  };
  return {
    cancelled,
    pending: () => booked.size,
    run() {
      const due = [...booked.values()];
      booked.clear();
      due.forEach((callback) => callback());
    },
    restore() {
      [global.requestAnimationFrame, global.cancelAnimationFrame] = original;
    },
  };
}

/** The context methods the field's own drawing (not the mocked kernel) reaches. */
const DRAWING_CALLS = [
  'setTransform', 'clearRect', 'save', 'restore', 'translate', 'stroke', 'beginPath', 'arc', 'setLineDash',
];
const DRAWING_PROPS = ['strokeStyle', 'lineWidth'];

/**
 * A 2d context that writes every call and every style assignment into one log, in order.
 *
 * @param {Array<Array>} log where the entries go
 * @returns {object} the context
 */
export function recordingContext(log) {
  const context = {};
  DRAWING_CALLS.forEach((name) => {
    context[name] = (...args) => { log.push([name, ...args]); };
  });
  DRAWING_PROPS.forEach((name) => {
    Object.defineProperty(context, name, { set: (value) => { log.push([name, value]); } });
  });
  return context;
}
