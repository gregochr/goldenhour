/**
 * Which maps app the directions buttons open: the reader's choice on this device, else the device's own. Like the
 * Appearance choice (`appearance.js`) it lives in `localStorage`, never in the API or the database, and sign-out
 * keeps it. Holds nothing about the reader.
 */
import { readMapFilter, writeMapFilter } from './mapFilterStorage.js';

/** The localStorage key (the device's, so logout leaves it). */
export const MAPS_APP_KEY = 'photocast.mapsApp';
/** The choices, in the order Settings lists them. */
export const MAPS_APPS = Object.freeze(['apple', 'google']);

/**
 * The maps app a device starts with: Apple Maps on an iPhone, iPad or Mac (an iPad may report itself as a Mac),
 * Google Maps on anything else.
 *
 * @param {?string} userAgent the browser's user agent
 * @returns {'apple'|'google'}
 */
export function deviceMapsApp(userAgent) {
  return /iPhone|iPad|iPod|Macintosh/.test(userAgent ?? '') ? 'apple' : 'google';
}

const listeners = new Set();
/** A choice storage would not keep, held for this session. */
let unsaved = null;

/** @returns {'apple'|'google'} the choice in force (a string, so it is a stable `useSyncExternalStore` snapshot) */
export function getMapsApp() {
  if (unsaved) return unsaved;
  const stored = readMapFilter(MAPS_APP_KEY);
  return MAPS_APPS.includes(stored) ? stored : deviceMapsApp(globalThis.navigator?.userAgent);
}

/**
 * Stores the choice and tells subscribers. An unknown value is ignored.
 *
 * @param {'apple'|'google'} app
 */
export function setMapsApp(app) {
  if (!MAPS_APPS.includes(app)) return;
  writeMapFilter(MAPS_APP_KEY, app);
  unsaved = readMapFilter(MAPS_APP_KEY) === app ? null : app;
  listeners.forEach((listener) => listener());
}

/**
 * Subscribes to changes made here or in another tab.
 *
 * @param {Function} listener called after a change
 * @returns {Function} the unsubscribe
 */
export function subscribeMapsApp(listener) {
  const onStorage = (event) => {
    if (event.key === null || event.key === MAPS_APP_KEY) listener();
  };
  listeners.add(listener);
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

/** Test seam: forgets a choice held only in memory. */
export function resetMapsAppForTests() {
  unsaved = null;
}
