/**
 * The one screen's shell: small lookup tables and the two pure rules that read them.
 *
 * <p>Moved out of {@code WindowFirstShell.jsx} unchanged (code-quality plan, Phase 3, shell PR 1); the shell
 * imports them and keeps its own comments about where each is used.
 */

/**
 * What the view chip says, and what the question is sent with, by tab. Map reads "all regions" here
 * because the shell cannot see the Map's own scope segment or window (they are `MapView` state): the
 * chip names what is SENT, and until F3/F4 carry the Map's scope to a surface, a question from the
 * sheet OR the dock is sent with no region and no window.
 */
export const ASK_VIEW = {
  plan: { view: 'plan', label: 'This week · all regions' },
  map: { view: 'map', label: 'Map · all regions' },
};

/** What the dock's header says it is beside: the screen, or the map view. */
export const ASK_DOCK_CONTEXT = {
  plan: 'on This week',
  map: 'on Map',
};

/**
 * The field's width by band: 340px with the `/` hint from 1180px, 260px from 1024 to 1179 where the
 * dock (360px) leaves the masthead too little room for more, and the tablet's 260px below it.
 */
export const ASK_FIELD_WIDTH = { tablet: 260, desktop: 260, wide: 340 };

/** The served `targetType` a night trigger's `kind` stands for (a seed for the layer's address until the pane's own). */
export const NIGHT_KIND_TYPE = { aurora: 'AURORA', astro: 'ASTRO' };

/** The word a load-time route's event type is spoken as in "That sunrise has passed". */
export const LOAD_WORD = { SUNRISE: 'sunrise', SUNSET: 'sunset', ASTRO: 'night', AURORA: 'aurora' };

/**
 * The one-line note a map view opened from the page's address carries, or null when the window is fine.
 *
 * @param {string} status {@code routeWindowStatus}'s verdict: 'ok', 'past' or 'unforecast'
 * @param {?string} eventType the address's event type
 * @returns {?string}
 */
export function loadRouteNote(status, eventType) {
  if (status === 'past') return `That ${LOAD_WORD[eventType] ?? 'window'} has passed`;
  if (status === 'unforecast') return 'Not forecast yet';
  return null;
}

/**
 * The focus a load-time route opens the map view with. A night's address names the night, not a place: the aurora
 * door and the astro night door reopen it; any other window focuses the named place, or nothing.
 *
 * @param {?{eventType: string}} win the judged window, or null
 * @param {?{id: *, name: string}} place the address's resolved place, or null
 * @returns {?object}
 */
export function loadRouteFocus(win, place) {
  if (win?.eventType === 'AURORA') return { kind: 'aurora' };
  if (win?.eventType === 'ASTRO') return { kind: 'astro' };
  return place ? { kind: 'location', id: place.id, name: place.name } : null;
}

/** The value each optional `WindowFirstShell` prop takes when it is `undefined`, applied by `withDefaults`. */
export const SHELL_DEFAULTS = Object.freeze({
  operationsOpen: false,
  onOpenOperations: null,
  onCloseOperations: null,
  healthDot: null,
  healthStatusLine: null,
  homeCoords: null,
  onScreenChange: null,
  mapHandoff: null,
  onOpenMapTab: null,
  settingsOpen: false,
  forecastDates: null,
  registerCloseDialogs: null,
  onFindOnMap: null,
  onFindOpenChange: null,
  registerOpenMap: null,
  loadMapRoute: null,
  onLoadMapRouteHandled: null,
  placesHintDue: false,
  onDismissPlacesHint: null,
  onSettlePlacesHint: null,
  placesPending: false,
});

/** The camera a door that names a place in a window asks of the map: the reader's home and that place together. */
export const HOME_AND_PLACE = 'home-and-place';

/**
 * The Coming up pane's `onShowOnMap` when the shell was handed no Map door (no forecast to map). The
 * pane REQUIRES a function, so this fills the prop; it is never called, because the shell then hands
 * the pane `forecastDates={[]}` ("known empty"), which withholds every map door the pane would draw
 * (a card becomes a plain card, a chip is dimmed) - a control that opens nothing is banned.
 */
export const NO_MAP_DOOR = () => {};
/** "Known empty": the Coming up pane's way of withholding every map door. */
export const NO_FORECAST_DATES = Object.freeze([]);
