import { useSyncExternalStore } from 'react';
import { getMapsApp, subscribeMapsApp } from '../utils/mapsApp.js';

/**
 * The maps app in force, 'apple' or 'google'. Anything that draws a `directionsUrl` or `directionsLink` link calls this, so that a change
 * in Settings redraws links already on screen.
 *
 * @returns {'apple'|'google'}
 */
export function useMapsApp() {
  return useSyncExternalStore(subscribeMapsApp, getMapsApp, () => 'google');
}
