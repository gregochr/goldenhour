// The decisions inside `openMapBody` (`hooks/useMapDoors.js`, formerly in `WindowFirstShell`) (`docs/engineering/shell-app-split-plan.md` W1): what door a
// request becomes and what address the view is seeded with. Pure; no React. The body keeps every setter call, the
// door hand-off, `closeShellLayers`, the chunk warm and the call order.
import { normalizeMapTrigger } from './mapDoor.js';
import { NIGHT_KIND_TYPE } from './shellTables.js';

/**
 * The request with its seven defaults applied. A default applies when the value is `undefined`, never for `null`.
 *
 * @param {object} request `openMap`'s request
 * @returns {{win: ?object, focus: ?object, from: ?Element, trigger: ?object, loadTime: boolean, note: ?string,
 *   frame: ?string}} the request's fields, `window` renamed `win`
 */
export function withDefaults(request) {
  const {
    window: win = null, focus = null, from = null, trigger = null, loadTime = false, note = null, frame = null,
    noBestBet = false,
  } = request;
  return {
    win, focus, from, trigger, loadTime, note, frame, noBestBet,
  };
}

/**
 * The name of the place a `location` focus points at: its own name, else the roster's name for its id, else null.
 * Any other kind of focus names no place.
 *
 * @param {?object} focus the request's focus
 * @param {*} locations the roster (an array, or anything else when it has not loaded)
 * @returns {?string} the place's name
 */
export function focusPlaceName(focus, locations) {
  if (focus?.kind !== 'location') return null;
  return focus.name ?? (Array.isArray(locations) ? locations.find((l) => l?.id === focus.id)?.name : null) ?? null;
}

/** The door each focus kind opens, keyed by `focus.kind`. The kinds are exclusive, so the table's order is not read. */
const FOCUS_DOORS = {
  names: (win, focus) => ({
    date: win.date,
    targetType: win.eventType,
    region: null,
    locationName: null,
    focusNames: focus.focusNames,
    ...(focus.showAll ? { showAll: true, focusPoints: focus.focusPoints } : {}),
  }),
  aurora: (win) => normalizeMapTrigger({ kind: 'aurora', date: win.date }),
  warning: (win, focus) => normalizeMapTrigger({
    kind: 'warning',
    date: win.date,
    eventType: win.eventType,
    warningId: focus.warningId,
    regionId: focus.regionId ?? null,
  }),
  astro: (win) => normalizeMapTrigger({ kind: 'astro', date: win.date }),
  region: (win, focus) => normalizeMapTrigger({ date: win.date, eventType: win.eventType, region: focus.name }),
};

/**
 * The door a request becomes. A normalised trigger wins and is returned as it came. With no trigger and a window that
 * has a date, the focus decides: its kind's door, else a named place's, else the event door. With no date, a named
 * place still gets a door, marked {@code keepWindow}: the map opens (or stays) on its own window with that place
 * selected (a place with nothing rated to open on; one-place-card-plan.md §6). Anything else with no date has no door.
 *
 * @param {{win: ?object, focus: ?object, trigger: ?object}} request the request, defaults applied
 * @param {*} locations the roster
 * @returns {*} the door, or the (falsy) trigger when there is none
 */
export function doorFromRequest({ win, focus, trigger }, locations) {
  if (trigger) return trigger;
  if (!win?.date) {
    const named = focusPlaceName(focus, locations);
    return named ? { ...normalizeMapTrigger(undefined, undefined, named), keepWindow: true } : trigger;
  }
  const kind = focus?.kind;
  const make = typeof kind === 'string' && Object.hasOwn(FOCUS_DOORS, kind) ? FOCUS_DOORS[kind] : null;
  if (make) return make(win, focus);
  const place = focusPlaceName(focus, locations);
  if (place) return normalizeMapTrigger(win.date, win.eventType, place);
  return normalizeMapTrigger({ kind: 'event', date: win.date, eventType: win.eventType });
}

/**
 * The door as the map receives it: the outlier keys on it, and the camera frame when the request named one. A WINDOW
 * door's camera (`'home-and-place'`), set only by the callers that open a window (a Glance card, a lane, a Your places
 * chip); a door about a place (a place row, Find, Ask, the area sheet) never passes one.
 *
 * @param {*} door the door, or a falsy value for none
 * @param {Set<string>} outlierKeys the served briefing's outlier slots
 * @param {?string} frame the request's frame
 * @param {boolean} [noBestBet] the press named no place, so the map opens none on arrival
 * @returns {*} the decorated door, or the falsy value it was given
 */
export function decorateDoor(door, outlierKeys, frame, noBestBet = false) {
  return door
    ? { ...door, outlierKeys, ...(frame ? { frame } : {}), ...(noBestBet ? { noBestBet } : {}) }
    : door;
}

/** The name of the place the view's address points at: the focus's own, else the door's, else none. */
function routePlaceName(focus, door) {
  if (focus?.kind === 'location') return focus.name;
  return door?.kind === 'location' ? door.locationName : null;
}

/** The place's id: the focus's own when it has one, else the roster's id for the name, else null. */
function routePlaceIdOf(focus, placeName, locations) {
  if (focus?.kind === 'location' && focus.id != null) return focus.id;
  return placeName && Array.isArray(locations) ? locations.find((l) => l?.name === placeName)?.id ?? null : null;
}

/**
 * What the view's address is seeded with besides its date: the place and the event.
 *
 * @param {{win: ?object, focus: ?object}} request the request, defaults applied
 * @param {*} door the decorated door, or a falsy value for none
 * @param {*} locations the roster
 * @returns {{routePlaceId: ?(number|string), routeEventType: ?string}} the place's id and the window's event type
 */
export function mapRouteOfOpen({ win, focus }, door, locations) {
  const routePlaceId = routePlaceIdOf(focus, routePlaceName(focus, door), locations);
  const routeEventType = win?.eventType ?? NIGHT_KIND_TYPE[door?.kind] ?? door?.eventType ?? door?.targetType ?? null;
  return { routePlaceId, routeEventType };
}
