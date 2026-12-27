import { useSyncExternalStore } from 'react';
import { getPreference, getTheme, subscribeAppearance } from '../utils/appearance.js';

/** What a server render (there is none) or a store-less environment sees. */
const SERVER_THEME = 'dark';

/**
 * The resolved theme, 'dark' or 'light' (Fell F4). Every paint site (a canvas, a Leaflet layer, a style built in JS)
 * calls this and puts `paletteFor(theme)` / `rampFor(theme)` in its effect or memo deps, so a theme change repaints it
 * with no prop chain.
 *
 * @returns {'dark'|'light'} the resolved theme
 */
export function useTheme() {
  return useSyncExternalStore(subscribeAppearance, getTheme, () => SERVER_THEME);
}

/**
 * The stored Appearance choice, 'system', 'dark' or 'light' (what the Settings control shows; the resolved theme is
 * {@link useTheme}).
 *
 * @returns {'system'|'dark'|'light'} the preference
 */
export function useAppearancePreference() {
  return useSyncExternalStore(subscribeAppearance, getPreference, () => 'system');
}
